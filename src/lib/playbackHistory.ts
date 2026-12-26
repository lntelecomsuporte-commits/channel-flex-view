export type PlaybackSearch = { date: string; time: string; window: number };
export type PlaybackItem = {
  id: string;
  time: string;
  channel: string;
  source: "Sintonia" | "Sessão anterior";
  ip?: string;
  durationMinutes?: number;
};

// Interpret date/time in the same local timezone used by the admin's inputs/history.
export function playbackBounds(search: PlaybackSearch) {
  const start = new Date(`${search.date}T${search.time || "00:00"}`);
  if (!Number.isFinite(start.getTime())) throw new Error("Data ou horário inválido.");
  if (search.time) {
    const ms = search.window * 60_000;
    return { from: new Date(start.getTime() - ms).toISOString(), to: new Date(start.getTime() + ms).toISOString(), dayOnly: false };
  }
  const next = new Date(start);
  next.setDate(next.getDate() + 1);
  return { from: start.toISOString(), to: next.toISOString(), dayOnly: true };
}

export const HISTORY_SELECT = "id, session_id, channel_name, tuned_at, ip_address, client_ipv4, client_ipv6";
export const LEGACY_SELECT = "id, started_at, last_heartbeat_at, ended_at, current_channel_name, ip_address, client_ipv4, client_ipv6, user_channel_history(id)";

const playbackIp = (row: any) => [row.client_ipv4, row.client_ipv6].filter(Boolean).join(" · ") || row.ip_address;

export function playbackItems(tunes: any[], sessions: any[]): PlaybackItem[] {
  const items: PlaybackItem[] = tunes.map(r => ({
    id: `tune-${r.id}`, time: r.tuned_at, channel: r.channel_name, source: "Sintonia",
    ip: playbackIp(r),
  }));
  // Old sessions do not contain a full tune history; never invent previous channels.
  sessions.filter(r => r.current_channel_name && !r.user_channel_history?.length).forEach(r => {
    items.push({ id: `session-${r.id}`, time: r.started_at, channel: r.current_channel_name,
      source: "Sessão anterior", ip: playbackIp(r),
      durationMinutes: r.ended_at || r.last_heartbeat_at
        ? Math.max(1, Math.round((new Date(r.ended_at ?? r.last_heartbeat_at).getTime() - new Date(r.started_at).getTime()) / 60_000))
        : undefined });
  });
  return items.sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
}

// Fetch every matching page, even if the server's response cap is lower than ours.
export async function readPlaybackPages(makeQuery: () => any): Promise<any[]> {
  const rows: any[] = [];
  for (;;) {
    const { data, error } = await makeQuery().range(rows.length, rows.length + 499);
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
  }
}