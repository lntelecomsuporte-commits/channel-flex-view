import type { EPGProgram } from "@/hooks/useEPG";
import { getEpgBaseUrl } from "@/lib/epgCache";

export const REVISTA_BASE_URL = "https://noar.revistaeletronica.com.br";
export const normalizeRevistaChannelId = (value: string): string => value.trim().toUpperCase();
export interface RevistaChannel { id: string; name: string }

export async function fetchRevistaChannelList(): Promise<RevistaChannel[]> {
  const res = await fetch(`${getEpgBaseUrl()}/epg/sources/revista-channels.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error("Lista da Revista Eletrônica indisponível. Execute o sincronismo no servidor.");
  const json = await res.json();
  const channels: RevistaChannel[] = Array.isArray(json?.channels) ? json.channels : [];
  if (!channels.length) throw new Error("A fonte ainda não liberou o catálogo de canais para o servidor.");
  return channels.filter((c) => typeof c.id === "string" && typeof c.name === "string")
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

export async function fetchRevistaPrograms(channelId: string): Promise<EPGProgram[]> {
  const id = normalizeRevistaChannelId(channelId);
  const res = await fetch(`${getEpgBaseUrl()}/epg/sources/revista-feed.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error("Grade da Revista Eletrônica ainda não sincronizada no servidor.");
  const feed = await res.json();
  const programs = feed?.byChannel?.[id];
  const now = Date.now();
  if (!Array.isArray(programs) || !programs.some((p) => Date.parse(p.end_date) > now)) {
    throw new Error(`Canal "${id}" sem grade atual da Revista Eletrônica. Salve o canal e execute o sincronismo; confira se a fonte permite o acesso.`);
  }
  return programs.filter((p) => typeof p.title === "string" && Number.isFinite(Date.parse(p.start_date)) && Date.parse(p.end_date) > now)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
}