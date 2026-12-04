import { afterEach, describe, expect, it, vi } from "vitest";
import { collectRuntimeFeed, createRuntimeClient, parseRuntimeChannels, parseRuntimeSegments, parseRuntimeToken, runtimeNumericId } from "../../scripts/runtime-tv.mjs";
import { fetchRuntimePrograms, normalizeRuntimeChannelId } from "@/lib/runtimeTv";
import { getEpgSource } from "@/hooks/useEPG";

vi.mock("@/lib/localBackend", () => ({ getLocalFunctionUrl: (name: string) => `http://localhost/functions/v1/${name}` }));

const segments = { objects: [
  { name: "Os 800", segment_start_time: "1796353200", segment_end_time: "1796362200", long_description: "Sinopse longa", short_description: "Curta" },
  { name: "Torpedo: U-235", segment_start_time: "1796346000", segment_end_time: "1796353200", short_description: "Soldados sequestram submarino." },
  { name: "Sem horário", segment_start_time: "x", segment_end_time: "1796353200" },
] };
const programs = parseRuntimeSegments(segments);
const now = Date.parse("2026-12-04T02:00:00Z");
const client = (listSegments: (id: string) => Promise<unknown>) => ({
  listChannels: vi.fn(async () => [{ id: "4675", name: "Runtime Ação", detail: null }, { id: "6806", name: "Runtime Familia", detail: null }]),
  listSegments: vi.fn(listSegments),
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Runtime TV EPG", () => {
  it("converts segment timestamps to ordered programmes with explicit end times", () => {
    expect(programs).toEqual([
      { title: "Torpedo: U-235", start_date: "2026-12-04T01:00:00.000Z", end_date: "2026-12-04T03:00:00.000Z", desc: "Soldados sequestram submarino.", rating: null },
      { title: "Os 800", start_date: "2026-12-04T03:00:00.000Z", end_date: "2026-12-04T05:30:00.000Z", desc: "Sinopse longa", rating: null },
    ]);
  });
  it("lists channels by numeric ID and tells same-named channels apart", () => {
    expect(parseRuntimeChannels({ objects: [
      { id: "6806", linear_channel_id: "6806", name: "Runtime Familia", admin_name: "Runtime Family Brazil" },
      { id: "6814", linear_channel_id: "6814", name: "Runtime Familia", admin_name: "Runtime Family LATAM" },
      { id: "14529", name: "TV ZYN", admin_name: "TV ZYN (linear_channel/Entertainment:RT) (id: 14529)" },
      { id: "abc", name: "Inválido" },
    ] })).toEqual([
      { id: "6806", name: "Runtime Familia", detail: "Runtime Family Brazil" },
      { id: "6814", name: "Runtime Familia", detail: "Runtime Family LATAM" },
      { id: "14529", name: "TV ZYN", detail: null },
    ]);
  });
  it("stores a prefixed ID so it cannot collide with other sources' numeric IDs", () => {
    expect(normalizeRuntimeChannelId(" 4675 ")).toBe("runtime-4675");
    expect(normalizeRuntimeChannelId("runtime-4675")).toBe("runtime-4675");
    expect(normalizeRuntimeChannelId(" ")).toBe("");
    expect(runtimeNumericId("Runtime-4675")).toBe("4675");
  });
  it("fetches only registered channels even with force, keeping the search catalog", async () => {
    const c = client(async () => programs);
    const feed = await collectRuntimeFeed({ selectedIds: ["runtime-4675", "4675", "", "../x"], force: true, client: c, log: () => {}, now });
    expect(c.listSegments.mock.calls).toEqual([["4675"]]);
    expect(feed.channels).toHaveLength(2);
    expect(feed.byChannel["4675"]).toHaveLength(2);
    expect(feed.byChannel["6806"]).toBeUndefined();
  });
  it("fetches no schedules when no channel is registered", async () => {
    const c = client(async () => programs);
    await collectRuntimeFeed({ force: true, client: c, log: () => {}, now });
    expect(c.listSegments).not.toHaveBeenCalled();
  });
  it("reuses a fresh cached schedule", async () => {
    const c = client(async () => programs);
    const cached = { byChannel: { "4675": programs }, updated: { "4675": new Date(now - 60_000).toISOString() } };
    await collectRuntimeFeed({ cached, selectedIds: ["runtime-4675"], client: c, log: () => {}, now });
    expect(c.listSegments).not.toHaveBeenCalled();
  });
  it("stops at HTTP 429 before the next channel and keeps the cached schedule", async () => {
    const c = client(async () => { throw new Error("Runtime TV HTTP 429"); });
    const cached = { byChannel: { "4675": programs } };
    const feed = await collectRuntimeFeed({ cached, selectedIds: ["4675", "6806"], force: true, client: c, log: () => {}, now });
    expect(c.listSegments).toHaveBeenCalledTimes(1);
    expect(feed.byChannel["4675"]).toEqual(programs);
  });
  it("requests no schedule when the catalog is refused, keeping the cached catalog", async () => {
    const c = { listChannels: vi.fn(async () => { throw new Error("Runtime TV HTTP 403"); }), listSegments: vi.fn(async () => programs) };
    const cached = { channels: [{ id: "4675", name: "Runtime Ação" }] };
    const feed = await collectRuntimeFeed({ cached, selectedIds: ["4675"], force: true, client: c, log: () => {}, now });
    expect(c.listSegments).not.toHaveBeenCalled();
    expect(feed.channels).toEqual(cached.channels);
  });
  it("reads the site's public token once and reports refused requests", async () => {
    expect(() => parseRuntimeToken("<html></html>")).toThrow("chave pública");
    const fetcher = vi.fn(async (url: string, _init?: { headers: Record<string, string> }) => url.startsWith("https://www.runtime.tv")
      ? new Response('{"options":{"cs_auth_token":"public-token"}}')
      : url.includes("getobjects") ? new Response(JSON.stringify({ objects: [{ id: "4675", name: "Runtime Ação" }] })) : new Response("no", { status: 429 }));
    const c = createRuntimeClient({ fetcher });
    expect(await c.listChannels()).toEqual([{ id: "4675", name: "Runtime Ação", detail: null }]);
    await expect(c.listSegments("4675")).rejects.toThrow("HTTP 429");
    expect(fetcher.mock.calls.filter(([url]) => String(url).startsWith("https://www.runtime.tv"))).toHaveLength(1);
    expect(fetcher.mock.calls[1]?.[1]?.headers["ottera-cs-auth"]).toBe("public-token");
  });
  it("tests a channel from the published feed and never from the source", async () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ byChannel: { "4675": programs } })));
    vi.stubGlobal("fetch", fetcher);
    expect(await fetchRuntimePrograms("runtime-4675")).toHaveLength(2);
    expect(fetcher.mock.calls[0][0]).toContain("/epg/sources/runtime-feed.json");
    await expect(fetchRuntimePrograms("6806")).rejects.toThrow("Salve o canal");
    expect(getEpgSource({ epg_type: "runtime_tv", epg_url: "https://www.runtime.tv" })).toBeNull();
  });
});
