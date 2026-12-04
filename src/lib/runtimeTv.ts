import type { EPGProgram } from "@/hooks/useEPG";
import { getEpgBaseUrl } from "@/lib/epgCache";

export const RUNTIME_BASE_URL = "https://www.runtime.tv";
export interface RuntimeChannel { id: string; name: string; detail?: string | null }

/** Source ID without the prefix that keeps it distinct from other sources' numeric IDs. */
export const runtimeNumericId = (value: string): string => value.trim().replace(/^runtime-/i, "");
/** ID stored on the channel and used as the key in the consolidated EPG. */
export const normalizeRuntimeChannelId = (value: string): string => {
  const id = runtimeNumericId(value);
  return id ? `runtime-${id}` : "";
};

export async function fetchRuntimeChannelList(): Promise<RuntimeChannel[]> {
  const res = await fetch(`${getEpgBaseUrl()}/epg/sources/runtime-channels.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error("Lista da Runtime TV indisponível. Execute o sincronismo no servidor.");
  const json = await res.json();
  const channels: RuntimeChannel[] = Array.isArray(json?.channels) ? json.channels : [];
  if (!channels.length) throw new Error("A Runtime TV ainda não entregou a lista de canais ao servidor.");
  return channels.filter((c) => typeof c.id === "string" && typeof c.name === "string");
}

export async function fetchRuntimePrograms(channelId: string): Promise<EPGProgram[]> {
  const id = runtimeNumericId(channelId);
  const res = await fetch(`${getEpgBaseUrl()}/epg/sources/runtime-feed.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error("Grade da Runtime TV ainda não sincronizada no servidor.");
  const feed = await res.json();
  const programs = feed?.byChannel?.[id];
  const now = Date.now();
  if (!Array.isArray(programs) || !programs.some((p) => Date.parse(p.end_date) > now)) {
    throw new Error(`Canal "${id}" ainda sem grade da Runtime TV. Salve o canal e execute o sincronismo no servidor.`);
  }
  return programs.filter((p) => typeof p.title === "string" && Number.isFinite(Date.parse(p.start_date)) && Date.parse(p.end_date) > now)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
}
