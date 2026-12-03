import { afterEach, describe, expect, it, vi } from "vitest";
import { collectRevistaFeed, fetchRevistaPage, parseRevistaChannels, parseRevistaPrograms } from "../../scripts/revista-eletronica.mjs";
import { fetchRevistaPrograms, normalizeRevistaChannelId } from "@/lib/revistaEletronica";
import { getCurrentAndNextPrograms, getEpgSource } from "@/hooks/useEPG";

vi.mock("@/lib/localBackend", () => ({ getLocalFunctionUrl: (name: string) => `http://localhost/functions/v1/${name}` }));

const html = `<script type="application/ld+json">${JSON.stringify({ "@graph": [{ "@type": "BroadcastEvent", name: "Missa do Santuário", startDate: "2026-12-03T06:55:00-03:00", endDate: "2026-12-03T07:45:00-03:00" }, { "@type": "BroadcastEvent", name: "Bom Dia Litoral", startDate: "2026-12-03T08:00:00-03:00", endDate: "2026-12-03T09:00:00-03:00" }] })}</script>`;
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe("Revista Eletrônica EPG", () => {
  it("reads and deduplicates only the source's channel codes", () => {
    expect(parseRevistaChannels('<a href="/canal/TCB"><span aria-hidden="true">TCB</span><span>TVCI</span></a><a href="/canal/TCB">TVCI</a><a href="https://other.example/canal/FAKE">Fake</a>')).toEqual([{ id: "TCB", name: "TVCI" }]);
    expect(normalizeRevistaChannelId(" tcb ")).toBe("TCB");
  });
  it("converts BroadcastEvent start and end times without inventing dates", () => {
    expect(parseRevistaPrograms(html)[0]).toMatchObject({ title: "Missa do Santuário", start_date: "2026-12-03T09:55:00.000Z", end_date: "2026-12-03T10:45:00.000Z" });
    expect(parseRevistaPrograms('<script type="application/ld+json">{"@type":"BroadcastEvent","name":"Invalid","startDate":"bad"}</script>')).toEqual([]);
  });
  it("keeps a channel's cached grade when source access fails", async () => {
    const cached = { channels: [{ id: "TCB", name: "TVCI" }], byChannel: { TCB: parseRevistaPrograms(html) } };
    const feed = await collectRevistaFeed({ cached, force: true, fetchPage: async () => { throw new Error("HTTP 403"); }, log: () => {} });
    expect(feed.byChannel.TCB).toEqual(cached.byChannel.TCB);
    expect(feed.channels).toEqual(cached.channels);
  });
  it("collects an unsaved catalog channel so it can be tested before saving", async () => {
    const feed = await collectRevistaFeed({ fetchPage: async (path: string) => path === "/canais" ? '<a href="/canal/TCB">TVCI</a>' : html, log: () => {} });
    expect(feed.channels).toEqual([{ id: "TCB", name: "TVCI" }]);
    expect(feed.byChannel.TCB).toHaveLength(2);
  });
  it("reports blocked access rather than returning an empty successful response", async () => {
    await expect(fetchRevistaPage("/canais", async () => new Response("Blocked", { status: 403 }))).rejects.toThrow("HTTP 403");
  });
  it("tests an unsaved TCB selection through the local raw feed", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ byChannel: { TCB: parseRevistaPrograms(html) } })));
    vi.stubGlobal("fetch", fetcher);
    expect(await fetchRevistaPrograms("tcb")).toHaveLength(2);
    expect(fetcher.mock.calls[0][0]).toContain("/epg/sources/revista-feed.json");
    expect(getEpgSource({ epg_type: "revista_eletronica", epg_url: "https://noar.revistaeletronica.com.br" })).toBeNull();
  });
  it("does not show an ended programme during an explicit schedule gap", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-03T10:50:00Z"));
    expect(getCurrentAndNextPrograms(parseRevistaPrograms(html)).current).toBeNull();
  });
  it("refuses expired cached schedules in the panel test", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-04T10:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ byChannel: { TCB: parseRevistaPrograms(html) } }))));
    await expect(fetchRevistaPrograms("TCB")).rejects.toThrow("sem grade atual");
  });
});