import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { supabase } from "@/lib/supabaseLocal";
import { useAuth } from "./useAuth";
import { getDeviceId } from "@/plugins/device-info";

interface HeartbeatOptions {
  channelId?: string | null;
  channelName?: string | null;
  isWatching?: boolean;
}

const HEARTBEAT_INTERVAL_MS = 30_000;
const isNativeApp = Capacitor.isNativePlatform();

const isIPv4 = (ip: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(ip);
const isIPv6 = (ip: string) => ip.includes(":");

// Tenta múltiplos provedores em sequência até obter um IP válido
const fetchWithFallback = async (urls: { url: string; parse: (txt: string) => string | null }[]): Promise<string | null> => {
  for (const { url, parse } of urls) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3500);
      const r = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
      clearTimeout(t);
      if (!r.ok) continue;
      const txt = await r.text();
      const ip = parse(txt);
      if (ip) return ip.trim();
    } catch {
      // tenta o próximo
    }
  }
  return null;
};

const parseJsonIp = (txt: string) => {
  try { const j = JSON.parse(txt); return typeof j.ip === "string" ? j.ip : null; } catch { return null; }
};
const parsePlain = (txt: string) => txt.trim() || null;
const parseCfTrace = (txt: string) => {
  const m = txt.match(/^ip=(.+)$/m);
  return m ? m[1] : null;
};

const mergeDetectedIps = (
  previous: { ipv4: string | null; ipv6: string | null },
  detected: { ipv4: string | null; ipv6: string | null }
) => ({
  ipv4: detected.ipv4 ?? previous.ipv4,
  ipv6: detected.ipv6 ?? previous.ipv6,
});

// Detecta IPv4 e IPv6 do cliente com múltiplos provedores de fallback
const detectClientIps = async (): Promise<{ ipv4: string | null; ipv6: string | null }> => {
  const ipv4Providers = isNativeApp
    ? [
        { url: "https://api.ipify.org?format=json", parse: parseJsonIp },
        { url: "https://ipv4.icanhazip.com", parse: parsePlain },
        { url: "https://api.ipify.org", parse: parsePlain },
        { url: "https://1.1.1.1/cdn-cgi/trace", parse: parseCfTrace },
      ]
    : [
        { url: "https://1.1.1.1/cdn-cgi/trace", parse: parseCfTrace },
        { url: "https://api.ipify.org?format=json", parse: parseJsonIp },
        { url: "https://ipv4.icanhazip.com", parse: parsePlain },
        { url: "https://api.ipify.org", parse: parsePlain },
      ];

  const ipv6Providers = isNativeApp
    ? [
        { url: "https://api6.ipify.org?format=json", parse: parseJsonIp },
        { url: "https://api64.ipify.org?format=json", parse: parseJsonIp },
        { url: "https://ipv6.icanhazip.com", parse: parsePlain },
        { url: "https://[2606:4700:4700::1111]/cdn-cgi/trace", parse: parseCfTrace },
      ]
    : [
        { url: "https://[2606:4700:4700::1111]/cdn-cgi/trace", parse: parseCfTrace },
        { url: "https://api6.ipify.org?format=json", parse: parseJsonIp },
        { url: "https://ipv6.icanhazip.com", parse: parsePlain },
        { url: "https://api64.ipify.org?format=json", parse: parseJsonIp },
      ];

  const [v4, v6] = await Promise.all([
    fetchWithFallback(ipv4Providers),
    fetchWithFallback(ipv6Providers),
  ]);

  // Classifica corretamente: alguns endpoints "v6" podem retornar v4 se não houver IPv6
  let ipv4 = v4 && isIPv4(v4) ? v4 : null;
  let ipv6 = v6 && isIPv6(v6) ? v6 : null;

  // Se v6 endpoint devolveu v4 e ainda não temos v4, aproveita
  if (!ipv4 && v6 && isIPv4(v6)) ipv4 = v6;
  // Se v4 endpoint devolveu v6 (raro), aproveita
  if (!ipv6 && v4 && isIPv6(v4)) ipv6 = v4;

  return { ipv4, ipv6 };
};

/**
 * Mantém uma user_session ativa no banco enquanto o hook está montado.
 * Atualiza last_heartbeat_at a cada 30s. Ao desmontar, encerra a sessão.
 */
export const useSessionHeartbeat = ({ channelId, channelName, isWatching = false }: HeartbeatOptions) => {
  const { user } = useAuth();
  const sessionIdRef = useRef<string | null>(null);
  const tokenRef = useRef<string>(crypto.randomUUID());
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const channelInfoRef = useRef({ channelId, channelName, isWatching });
  const ipsRef = useRef<{ ipv4: string | null; ipv6: string | null }>({ ipv4: null, ipv6: null });
  const deviceRef = useRef<{ deviceId: string | null; platform: string; deviceName: string | null }>({
    deviceId: null,
    platform: isNativeApp ? "android" : (window.matchMedia?.("(display-mode: standalone)").matches ? "pwa" : "web"),
    deviceName: null,
  });

  useEffect(() => {
    channelInfoRef.current = { channelId, channelName, isWatching };
  }, [channelId, channelName, isWatching]);

  useEffect(() => {
    if (!user) return;

    let cancelled = false;
    let inFlight = false;
    let stopped = false;
    const userAgent = navigator.userAgent.slice(0, 500);
    const refreshClientIps = async () => {
      const detected = await detectClientIps();
      ipsRef.current = mergeDetectedIps(ipsRef.current, detected);
      return ipsRef.current;
    };

    const handleForceSignout = async () => {
      stopped = true;
      sessionIdRef.current = null;
      if (intervalRef.current) clearInterval(intervalRef.current);
      console.warn("[useSessionHeartbeat] Force signout recebido do servidor — deslogando");
      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.warn("[useSessionHeartbeat] signOut falhou", e);
      }
    };

    const startSession = async () => {
      // Coleta deviceId nativo (APK Android) — silencioso em outras plataformas
      try {
        const info = await getDeviceId();
        if (info) {
          deviceRef.current = {
            deviceId: info.deviceId,
            platform: info.platform || "android",
            deviceName: [info.manufacturer, info.model].filter(Boolean).join(" ") || null,
          };
        }
      } catch {/* noop */}
      if (cancelled || stopped) return;
      tokenRef.current = crypto.randomUUID();

      const { data, error } = await supabase.functions.invoke("session-heartbeat", {
        body: {
          action: "start",
          sessionToken: tokenRef.current,
          userAgent,
          channelId: channelInfoRef.current.channelId ?? null,
          channelName: channelInfoRef.current.channelName ?? null,
          isWatching: channelInfoRef.current.isWatching,
          clientIpv4: ipsRef.current.ipv4,
          clientIpv6: ipsRef.current.ipv6,
          deviceId: deviceRef.current.deviceId,
          platform: deviceRef.current.platform,
          deviceName: deviceRef.current.deviceName,
          appVersion: isNativeApp ? "apk" : null,
        },
      });

      if (cancelled) {
        if (data?.id) {
          void supabase.functions.invoke("session-heartbeat", {
            body: { action: "end", sessionId: data.id },
          });
        }
        return;
      }
      if (error) return;
      if (data?.forceSignout) {
        await handleForceSignout();
        return;
      }
      if (typeof data?.id === "string") sessionIdRef.current = data.id;
    };

    const refreshSession = async () => {
      if (cancelled || stopped || inFlight) return;
      inFlight = true;
      try {
        await refreshClientIps();
        if (cancelled || stopped) return;
        const sessionId = sessionIdRef.current;
        if (!sessionId) {
          await startSession();
          return;
        }
        const { data: hbData, error } = await supabase.functions.invoke("session-heartbeat", {
          body: {
            action: "heartbeat",
            sessionId,
            channelId: channelInfoRef.current.channelId ?? null,
            channelName: channelInfoRef.current.channelName ?? null,
            isWatching: channelInfoRef.current.isWatching,
            clientIpv4: ipsRef.current.ipv4,
            clientIpv6: ipsRef.current.ipv6,
            deviceId: deviceRef.current.deviceId,
            platform: deviceRef.current.platform,
          },
        });
        if (cancelled || sessionIdRef.current !== sessionId) return;
        if (hbData?.forceSignout) {
          await handleForceSignout();
        } else if (error) {
          // O SDK expõe o status HTTP na Response do FunctionsHttpError.
          const status = "context" in error ? error.context?.status : undefined;
          if (status === 404) {
            sessionIdRef.current = null;
            await startSession();
          }
        } else if (hbData?.command === "reload_channels" || hbData?.command === "force_close") {
          // Web/PWA: recarregar a página busca canais e planos novamente.
          window.location.reload();
        }
      } catch (error) {
        console.warn("[useSessionHeartbeat] Falha temporária de presença", error);
      } finally {
        inFlight = false;
      }
    };

    // O timer existe mesmo quando o primeiro start falha; não sobrepõe pedidos.
    intervalRef.current = setInterval(() => void refreshSession(), HEARTBEAT_INTERVAL_MS);
    void refreshSession();

    const endSession = () => {
      if (sessionIdRef.current) {
        const sessionId = sessionIdRef.current;
        sessionIdRef.current = null;
        supabase.functions
          .invoke("session-heartbeat", {
            body: {
              action: "end",
              sessionId,
            },
          })
          .then(() => {});
      }
    };

    const resumeSession = () => { void refreshSession(); };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") resumeSession();
    };
    const appListener = isNativeApp
      ? App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) resumeSession();
        })
      : null;

    window.addEventListener("beforeunload", endSession);
    window.addEventListener("pagehide", endSession);
    window.addEventListener("pageshow", resumeSession);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      if (intervalRef.current) clearInterval(intervalRef.current);
      window.removeEventListener("beforeunload", endSession);
      window.removeEventListener("pagehide", endSession);
      window.removeEventListener("pageshow", resumeSession);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (appListener) void appListener.then((listener) => listener.remove());
      endSession();
    };
  }, [user]);
};
