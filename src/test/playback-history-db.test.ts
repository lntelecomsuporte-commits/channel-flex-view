import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
const url = process.env.PLAYBACK_TEST_DATABASE_URL;
// Explicitly isolated local PostgreSQL only; never run fixtures on an app database.
if (url && !/^postgresql:\/\/nobody@127\.0\.0\.1:55439\/postgres$/.test(url)) throw new Error("Use the isolated playback test database");
const sql = (query: string) => execFileSync("psql", [url!, "-X", "-v", "ON_ERROR_STOP=1", "-At"], { input: query, encoding: "utf8", env: { ...process.env, PGSSLMODE: "disable" } }).trim();
const session = "00000000-0000-0000-0000-000000000001";
const channel1 = "00000000-0000-0000-0000-000000000011";
const channel2 = "00000000-0000-0000-0000-000000000012";

describe.skipIf(!url)("self-hosted tune recording", () => {
  beforeAll(() => {
    sql(`DROP TABLE IF EXISTS public.user_channel_history; DROP TABLE IF EXISTS public.user_sessions; DROP SCHEMA IF EXISTS auth CASCADE; DROP FUNCTION IF EXISTS public.has_admin_permission(uuid,text);
      DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role BYPASSRLS; END IF; END $$;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
      CREATE FUNCTION public.has_admin_permission(uuid, text) RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.admin', true) = 'yes' $$;
      CREATE TABLE public.user_sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, current_channel_id uuid, current_channel_name text, is_watching boolean NOT NULL DEFAULT false, started_at timestamptz NOT NULL DEFAULT now(), last_heartbeat_at timestamptz DEFAULT now(), ended_at timestamptz, ip_address text, client_ipv4 text, client_ipv6 text);
      GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;`);
    sql(readFileSync("scripts/playback-history.sql", "utf8"));
  });
  beforeEach(() => {
    sql("TRUNCATE user_sessions CASCADE;");
    sql(`INSERT INTO user_sessions(id,user_id,current_channel_id,current_channel_name,is_watching,started_at) VALUES ('${session}','${session}','${channel1}','Canal 01',true,'2026-11-26T22:00:00Z');`);
  });
  it("records the first tune at the session start", () => {
    expect(sql("SELECT channel_name || '|' || extract(epoch from tuned_at)::bigint FROM user_channel_history")).toBe(`Canal 01|${Date.parse("2026-11-26T22:00:00Z") / 1000}`);
  });
  it("does not duplicate tunes when heartbeats update the same channel", () => {
    sql(`UPDATE user_sessions SET current_channel_id='${channel1}', current_channel_name='Canal 01', is_watching=true,last_heartbeat_at=now() WHERE id='${session}';`);
    expect(sql("SELECT count(*) FROM user_channel_history")).toBe("1");
  });
  it("starts an already-running legacy session at its first observed update, not its old login time", () => {
    sql(`DELETE FROM user_channel_history; UPDATE user_sessions SET current_channel_id='${channel1}', current_channel_name='Canal 01', is_watching=true WHERE id='${session}';`);
    expect(sql("SELECT count(*) FROM user_channel_history")).toBe("1");
    expect(sql("SELECT tuned_at > '2026-11-26T22:00:00Z' FROM user_channel_history")).toBe("t");
  });
  it("records the next channel without overwriting the previous tune", () => {
    sql(`UPDATE user_sessions SET current_channel_id='${channel2}',current_channel_name='Canal 02' WHERE id='${session}';`);
    expect(sql("SELECT string_agg(channel_name, ',' ORDER BY tuned_at) FROM user_channel_history")).toBe("Canal 01,Canal 02");
  });
  it("records a return to the first channel and a restart after stopping", () => {
    sql(`UPDATE user_sessions SET current_channel_id='${channel2}',current_channel_name='Canal 02' WHERE id='${session}'; UPDATE user_sessions SET current_channel_id='${channel1}',current_channel_name='Canal 01' WHERE id='${session}'; UPDATE user_sessions SET is_watching=false WHERE id='${session}'; UPDATE user_sessions SET is_watching=true WHERE id='${session}';`);
    expect(sql("SELECT count(*) FROM user_channel_history")).toBe("4");
  });
  it("does not record ended or non-watching sessions", () => {
    sql(`UPDATE user_sessions SET ended_at=now(),current_channel_name='Ended' WHERE id='${session}';`);
    expect(sql("SELECT count(*) FROM user_channel_history")).toBe("1");
  });
  it("denies subscribers and anonymous readers but permits authorized admins", () => {
    expect(sql("SET ROLE authenticated; SELECT count(*) FROM user_channel_history;")).toContain("0");
    expect(sql("SET test.admin = 'yes'; SET ROLE authenticated; SELECT count(*) FROM user_channel_history;")).toContain("1");
    expect(() => sql("SET ROLE anon; SELECT * FROM user_channel_history;")).toThrow();
  });
  it("does not allow authenticated clients to manufacture or rewrite tune rows", () => {
    expect(() => sql(`SET ROLE authenticated; INSERT INTO user_channel_history(session_id,user_id,channel_name) VALUES ('${session}','${session}','Fake');`)).toThrow();
    expect(() => sql("SET ROLE authenticated; UPDATE user_channel_history SET channel_name='Fake';")).toThrow();
    expect(sql("SELECT channel_name FROM user_channel_history")).toBe("Canal 01");
  });
});
