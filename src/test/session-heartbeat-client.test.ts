import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  signOut: vi.fn(),
  addListener: vi.fn(),
  remove: vi.fn(),
  getDeviceId: vi.fn(),
  user: { id: "viewer-1" },
}));

vi.mock("@/lib/supabaseLocal", () => ({ supabase: {
  functions: { invoke: mocks.invoke }, auth: { signOut: mocks.signOut },
} }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock("@capacitor/app", () => ({ App: { addListener: mocks.addListener } }));
vi.mock("@/plugins/device-info", () => ({ getDeviceId: mocks.getDeviceId }));

import { useSessionHeartbeat } from "@/hooks/useSessionHeartbeat";

const watching = { channelId: "711", channelName: "Radio Mundial HD", isWatching: true };
const starts = () => mocks.invoke.mock.calls.filter(([, options]) => options.body.action === "start");
const beats = () => mocks.invoke.mock.calls.filter(([, options]) => options.body.action === "heartbeat");
const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(30_000); }); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.getDeviceId.mockResolvedValue({ deviceId: "ANDROID-711", platform: "android", model: "TV Box" });
  mocks.addListener.mockResolvedValue({ remove: mocks.remove });
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.invoke.mockImplementation(async (_name, { body }) => ({
    data: body.action === "start" ? { id: `session-${starts().length}` } : { success: true }, error: null,
  }));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: async () => '{"ip":"192.0.2.1"}' }));
});

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Web/Android shell presence recovery", () => {
  it("recreates a 404 session immediately with a fresh token and the watched channel", async () => {
    renderHook(() => useSessionHeartbeat(watching));
    await flush();
    mocks.invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(null, { status: 404 }) } });
    await tick();
    expect(starts()).toHaveLength(2);
    expect(starts()[1]?.[1].body).toMatchObject({ ...watching, deviceId: "ANDROID-711", platform: "android" });
    expect(starts()[1]?.[1].body.sessionToken).not.toBe(starts()[0]?.[1].body.sessionToken);
    await tick();
    expect(beats().at(-1)?.[1].body.sessionId).toBe("session-2");
  });

  it("retries an unsuccessful start on the next 30 second tick", async () => {
    mocks.invoke.mockResolvedValueOnce({ data: null, error: new Error("offline") });
    renderHook(() => useSessionHeartbeat(watching));
    await flush();
    expect(starts()).toHaveLength(1);
    await tick();
    expect(starts()).toHaveLength(2);
    await tick();
    expect(beats()[0]?.[1].body.sessionId).toBe("session-2");
  });

  it("does not recreate a session on a temporary 500 error", async () => {
    renderHook(() => useSessionHeartbeat(watching));
    await flush();
    mocks.invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(null, { status: 500 }) } });
    await tick();
    await tick();
    expect(starts()).toHaveLength(1);
    expect(beats().at(-1)?.[1].body.sessionId).toBe("session-1");
  });

  it("starts presence again when a hidden page is reopened", async () => {
    renderHook(() => useSessionHeartbeat(watching));
    await flush();
    act(() => window.dispatchEvent(new Event("pagehide")));
    expect(mocks.invoke).toHaveBeenCalledWith("session-heartbeat", { body: { action: "end", sessionId: "session-1" } });
    act(() => window.dispatchEvent(new Event("pageshow")));
    await flush();
    expect(starts()).toHaveLength(2);
  });

  it("refreshes immediately when Android becomes active", async () => {
    renderHook(() => useSessionHeartbeat(watching));
    await flush();
    const listener = mocks.addListener.mock.calls[0]?.[1];
    act(() => listener({ isActive: true }));
    await flush();
    expect(beats()).toHaveLength(1);
  });

  it("serializes timer and resume requests while a heartbeat is pending", async () => {
    renderHook(() => useSessionHeartbeat(watching));
    await flush();
    let resolve: ((value: unknown) => void) | undefined;
    mocks.invoke.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await tick();
    act(() => window.dispatchEvent(new Event("pageshow")));
    await tick();
    expect(beats()).toHaveLength(1);
    await act(async () => resolve?.({ data: { success: true }, error: null }));
    await tick();
    expect(beats()).toHaveLength(2);
  });

  it("never recovers after server forced signout", async () => {
    renderHook(() => useSessionHeartbeat(watching));
    await flush();
    mocks.invoke.mockResolvedValueOnce({ data: { forceSignout: true, command: "force_close" }, error: null });
    await tick();
    act(() => window.dispatchEvent(new Event("pageshow")));
    await tick();
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(starts()).toHaveLength(1);
    expect(beats()).toHaveLength(1);
  });

  it("does not recover a 404 response arriving after unmount", async () => {
    const { unmount } = renderHook(() => useSessionHeartbeat(watching));
    await flush();
    let resolve: ((value: unknown) => void) | undefined;
    mocks.invoke.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await tick();
    unmount();
    await act(async () => resolve?.({ data: null, error: { context: new Response(null, { status: 404 }) } }));
    expect(starts()).toHaveLength(1);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });
});