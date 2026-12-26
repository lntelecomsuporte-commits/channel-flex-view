import { describe, expect, it, vi } from "vitest";
import { playbackBounds, playbackItems, readPlaybackPages } from "@/lib/playbackHistory";

describe("playback search rules", () => {
  it("searches the full local date, ending exclusively at the next midnight", () => {
    const bounds = playbackBounds({ date: "2026-11-26", time: "", window: 15 });
    expect(bounds).toEqual({ from: new Date(2026, 10, 26).toISOString(), to: new Date(2026, 10, 27).toISOString(), dayOnly: true });
  });
  it("refines a supplied tune time by 15 minutes on either side", () => {
    const center = new Date(2026, 10, 26, 19).getTime();
    expect(playbackBounds({ date: "2026-11-26", time: "19:00", window: 15 })).toEqual({ from: new Date(center - 900_000).toISOString(), to: new Date(center + 900_000).toISOString(), dayOnly: false });
  });
  it("includes midnight as a real optional time, and allows crossing a day boundary", () => {
    const center = new Date(2026, 10, 26).getTime();
    expect(playbackBounds({ date: "2026-11-26", time: "00:00", window: 15 }).from).toBe(new Date(center - 900_000).toISOString());
  });
  it("uses tune timestamps, not the heartbeat or how long the channel played", () => {
    expect(playbackItems([{ id: "a", channel_name: "Canal 01", tuned_at: "2026-11-26T22:00:00Z", last_heartbeat_at: "2026-11-30T22:00:00Z" }], [])[0].time).toBe("2026-11-26T22:00:00Z");
  });
  it("keeps legacy session starts even after watching stops, and labels them honestly", () => {
    expect(playbackItems([], [{ id: "old", started_at: "2026-11-26T17:00:00Z", current_channel_name: "Canal Gov", is_watching: false, last_heartbeat_at: "2026-11-30T16:00:00Z", user_channel_history: [] }])).toMatchObject([{ time: "2026-11-26T17:00:00Z", channel: "Canal Gov", source: "Sessão anterior" }]);
  });
  it("does not pretend a session start was a tune if that session has actual tune history", () => {
    expect(playbackItems([], [{ id: "new", started_at: "2026-11-26T17:00:00Z", current_channel_name: "Outro canal", user_channel_history: [{ id: "tune" }] }])).toEqual([]);
  });
  it("reads every matching row even with a smaller server cap", async () => {
    const range = vi.fn().mockResolvedValueOnce({ data: [{ id: 1 }, { id: 2 }] }).mockResolvedValueOnce({ data: [{ id: 3 }] }).mockResolvedValueOnce({ data: [] });
    expect(await readPlaybackPages(() => ({ range }))).toHaveLength(3);
    expect(range.mock.calls).toEqual([[0, 499], [2, 501], [3, 502]]);
  });
  it("surfaces query failures instead of returning a misleading empty day", async () => {
    await expect(readPlaybackPages(() => ({ range: async () => ({ error: new Error("denied") }) }))).rejects.toThrow("denied");
  });
});
