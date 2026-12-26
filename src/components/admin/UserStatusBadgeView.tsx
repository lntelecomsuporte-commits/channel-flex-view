import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tv2, Clock, Globe, Search, X } from "lucide-react";
import { formatDistanceToNow, format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { HISTORY_SELECT, LEGACY_SELECT, playbackBounds, playbackItems, readPlaybackPages, type PlaybackSearch } from "@/lib/playbackHistory";

interface UserStatusProps {
  userId: string;
  client: { from: (table: string) => any };
}

type Session = {
  id: string;
  started_at: string;
  last_heartbeat_at: string;
  ended_at: string | null;
  current_channel_name: string | null;
  is_watching: boolean;
  ip_address: string | null;
  client_ipv4: string | null;
  client_ipv6: string | null;
};

const ACTIVE_WINDOW_MS = 90_000;

export const UserStatusBadgeView = ({ userId, client }: UserStatusProps) => {
  const [open, setOpen] = useState(false);
  const fieldId = useId();
  const [searchDate, setSearchDate] = useState("");
  const [searchTime, setSearchTime] = useState("");
  const [windowMin, setWindowMin] = useState<number>(15);
  const [activeQuery, setActiveQuery] = useState<PlaybackSearch | null>(null);
  // Self-hosted table is installed by scripts/playback-history.sql (not Cloud types).
  const history = () => client.from("user_channel_history");

  const { data: sessions } = useQuery({
    queryKey: ["user-sessions", userId],
    queryFn: async () => {
      const { data, error } = await client
        .from("user_sessions")
        .select("*")
        .eq("user_id", userId)
        .order("started_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as Session[];
    },
    refetchInterval: 15_000,
  });

  const { data: recentPlayback, error: historyError } = useQuery({
    queryKey: ["user-tune-history", userId],
    enabled: open,
    queryFn: async () => {
      const [tunes, legacy] = await Promise.all([
        history().select(HISTORY_SELECT).eq("user_id", userId).order("tuned_at", { ascending: false }).order("id", { ascending: false }).limit(20),
        client.from("user_sessions").select(LEGACY_SELECT).eq("user_id", userId).order("started_at", { ascending: false }).limit(20),
      ]);
      if (tunes.error) throw tunes.error;
      if (legacy.error) throw legacy.error;
      return playbackItems(tunes.data ?? [], legacy.data ?? []).reverse().slice(0, 20);
    },
    retry: false,
  });

  const { data: nearbyPlayback, isFetching: isSearching, error: searchError, refetch: repeatSearch } = useQuery({
    queryKey: ["user-playback-near", userId, activeQuery?.date, activeQuery?.time, activeQuery?.window],
    enabled: !!activeQuery,
    queryFn: async () => {
      if (!activeQuery) return [];
      const { from, to, dayOnly } = playbackBounds(activeQuery);
      const [tunes, legacy] = await Promise.all([
        readPlaybackPages(() => {
          const q = history().select(HISTORY_SELECT).eq("user_id", userId).gte("tuned_at", from);
          return (dayOnly ? q.lt("tuned_at", to) : q.lte("tuned_at", to)).order("tuned_at", { ascending: true }).order("id", { ascending: true });
        }),
        readPlaybackPages(() => {
          const q = client.from("user_sessions").select(LEGACY_SELECT).eq("user_id", userId).gte("started_at", from);
          return (dayOnly ? q.lt("started_at", to) : q.lte("started_at", to)).order("started_at", { ascending: true }).order("id", { ascending: true });
        }),
      ]);
      return playbackItems(tunes, legacy);
    },
    retry: false,
  });

  const runSearch = (date: string, time: string) => {
    if (!date) return;
    const next = { date, time, window: windowMin };
    if (JSON.stringify(next) === JSON.stringify(activeQuery)) void repeatSearch();
    else setActiveQuery(next);
  };
  const chooseHistory = (at: string) => {
    const date = format(new Date(at), "yyyy-MM-dd");
    const time = format(new Date(at), "HH:mm");
    setSearchDate(date);
    setSearchTime(time);
    runSearch(date, time);
  };

  const clearSearch = () => {
    setActiveQuery(null);
    setSearchDate("");
    setSearchTime("");
  };

  const now = Date.now();
  const latest = sessions?.[0];
  const isLoggedIn =
    !!latest &&
    !latest.ended_at &&
    now - new Date(latest.last_heartbeat_at).getTime() < ACTIVE_WINDOW_MS;
  const isWatching = isLoggedIn && latest?.is_watching;

  const status: "watching" | "online" | "offline" = isWatching
    ? "watching"
    : isLoggedIn
    ? "online"
    : "offline";

  const styles = {
    watching: "bg-green-600/20 text-green-500 border border-green-600/40 hover:bg-green-600/30",
    online: "bg-yellow-500/20 text-yellow-400 border border-yellow-500/40 hover:bg-yellow-500/30",
    offline: "bg-muted text-muted-foreground hover:bg-muted/80",
  }[status];

  const label = {
    watching: "Assistindo",
    online: "Online",
    offline: "Offline",
  }[status];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`text-xs px-2 py-0.5 rounded inline-flex items-center gap-1.5 transition-colors ${styles}`}
          title="Ver histórico de sessões"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              status === "watching" ? "bg-green-500 animate-pulse" : status === "online" ? "bg-yellow-400" : "bg-muted-foreground"
            }`}
          />
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-96 max-w-[calc(100vw-1rem)] p-3" align="end">
        <div className="space-y-3">
          <div>
            <p className="text-sm font-semibold text-foreground">
              {status === "watching" && "Assistindo agora"}
              {status === "online" && "Logado, sem player ativo"}
              {status === "offline" && "Offline"}
            </p>
            {isLoggedIn && latest && (
              <p className="text-xs text-muted-foreground mt-0.5">
                Sessão iniciada há{" "}
                {formatDistanceToNow(new Date(latest.started_at), { locale: ptBR })}
              </p>
            )}
            {!isLoggedIn && latest && (
              <p className="text-xs text-muted-foreground mt-0.5">
                Última atividade{" "}
                {formatDistanceToNow(new Date(latest.last_heartbeat_at), { addSuffix: true, locale: ptBR })}
              </p>
            )}
            {isWatching && latest?.current_channel_name && (
              <p className="text-xs text-foreground mt-1 flex items-center gap-1">
                <Tv2 className="h-3 w-3 text-primary" /> {latest.current_channel_name}
              </p>
            )}
            {isLoggedIn && latest && (latest.client_ipv4 || latest.client_ipv6) && (
              <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1 flex-wrap">
                <Globe className="h-3 w-3" />
                {latest.client_ipv4 && <span>IPv4: {latest.client_ipv4}</span>}
                {latest.client_ipv6 && <span className="ml-1">IPv6: {latest.client_ipv6}</span>}
              </p>
            )}
          </div>

          <div className="border-t border-border pt-2 space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">Buscar reprodução por data/hora</p>
            <p className="text-[10px] text-muted-foreground">Só a data mostra o dia inteiro. O horário refina pelo início da sintonia.</p>
            <div className="flex flex-wrap gap-2 items-end">
              <div className="min-w-0 flex-1 basis-32 space-y-1">
                <Label htmlFor={`${fieldId}-date`} className="text-[10px] text-muted-foreground">Data</Label>
                <Input
                  id={`${fieldId}-date`}
                  type="date"
                  value={searchDate}
                  onChange={(e) => setSearchDate(e.target.value)}
                  className="h-8 text-xs min-w-0"
                />
              </div>
              <div className="w-28 space-y-1">
                <Label htmlFor={`${fieldId}-time`} className="text-[10px] text-muted-foreground">Horário (opcional)</Label>
                <Input
                  id={`${fieldId}-time`}
                  type="time"
                  value={searchTime}
                  onChange={(e) => setSearchTime(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="w-20 space-y-1">
                <Label htmlFor={`${fieldId}-window`} className="text-[10px] text-muted-foreground">± min</Label>
                <Input
                  id={`${fieldId}-window`}
                  type="number"
                  min={1}
                  max={240}
                  value={windowMin}
                  onChange={(e) => setWindowMin(Math.min(240, Math.max(1, Number(e.target.value) || 15)))}
                  disabled={!searchTime}
                  className="h-8 text-xs"
                />
              </div>
              <Button size="sm" aria-label="Buscar reprodução" className="h-8" onClick={() => runSearch(searchDate, searchTime)} disabled={!searchDate || isSearching}>
                <Search className="h-3 w-3" />
              </Button>
              {activeQuery && (
                <Button size="sm" aria-label="Limpar busca" variant="ghost" className="h-8 px-2" onClick={clearSearch}>
                  <X className="h-3 w-3" />
                </Button>
              )}
            </div>
            {activeQuery && (
              <div role="region" aria-label="Resultado da busca" className="max-h-44 overflow-y-auto space-y-1.5 mt-2">
                {isSearching ? (
                  <p className="text-xs text-muted-foreground italic">Buscando...</p>
                ) : searchError ? (
                  <p role="alert" className="text-xs text-destructive">Não foi possível consultar o histórico. Verifique se a atualização do histórico foi aplicada no servidor e tente novamente.</p>
                ) : !nearbyPlayback?.length ? (
                  <p className="text-xs text-muted-foreground italic">
                    {activeQuery.time
                      ? `Nenhuma sintonia em ±${activeQuery.window} min de ${format(new Date(`${activeQuery.date}T${activeQuery.time}`), "dd/MM HH:mm")}.`
                      : `Nenhuma sintonia em ${format(new Date(`${activeQuery.date}T00:00`), "dd/MM/yyyy")}.`}
                  </p>
                ) : (
                  nearbyPlayback.map((it) => (
                    <div key={it.id} className="text-xs p-2 rounded bg-secondary">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-foreground flex items-center gap-1">
                          <Tv2 className="h-3 w-3 text-primary" /> {it.channel}
                        </span>
                        <span className="text-[10px] uppercase text-muted-foreground">{it.source}</span>
                      </div>
                      <div className="flex items-center justify-between mt-0.5 ml-4 text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {format(new Date(it.time), "dd/MM HH:mm", { locale: ptBR })}
                        </span>
                        {it.ip && <span>{it.ip}</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="border-t border-border pt-2">
            <p className="text-xs font-semibold text-muted-foreground mb-2">Histórico recente</p>
            <p className="text-[10px] text-muted-foreground mb-2">Toque para buscar; data e horário continuam editáveis. Sessões anteriores mostram o início da sessão e o último canal registrado, não todas as trocas.</p>
            {historyError && <p role="alert" className="text-xs text-destructive mb-2">Novas sintonias indisponíveis. Aplique a atualização do histórico no servidor.</p>}
            {!!recentPlayback?.length && (
              <div className="max-h-60 overflow-y-auto space-y-1.5">
                {recentPlayback.map(it => (
                  <button type="button" key={it.id} onClick={() => chooseHistory(it.time)}
                    aria-label={`Buscar ${it.channel} em ${format(new Date(it.time), "dd/MM/yyyy HH:mm")}`}
                    className="w-full text-left text-xs p-2 rounded bg-secondary hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                    <div className="flex justify-between gap-2"><span>{format(new Date(it.time), "dd/MM HH:mm")}</span><span className="text-muted-foreground">{it.source}</span></div>
                    <p className="mt-0.5">📺 {it.channel}</p>
                    {it.durationMinutes && <p className="text-muted-foreground">Duração da sessão: {it.durationMinutes} min</p>}
                    {it.ip && <p className="text-muted-foreground">{it.ip}</p>}
                  </button>
                ))}
              </div>
            )}
            {!recentPlayback?.length && (<>
            {!sessions?.length ? (
              <p className="text-xs text-muted-foreground italic">Sem sessões registradas.</p>
            ) : (
              <div className="max-h-60 overflow-y-auto space-y-1.5">
                {sessions.map((s) => {
                  const ended = s.ended_at ?? s.last_heartbeat_at;
                  const durMs = new Date(ended).getTime() - new Date(s.started_at).getTime();
                  const mins = Math.max(1, Math.round(durMs / 60000));
                  return (
                    <button type="button" key={s.id} onClick={() => chooseHistory(s.started_at)}
                      aria-label={`Buscar ${s.current_channel_name || "sessão"} em ${format(new Date(s.started_at), "dd/MM/yyyy HH:mm")}`}
                      className="w-full text-left text-xs p-2 rounded bg-secondary hover:bg-accent">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-foreground flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {format(new Date(s.started_at), "dd/MM HH:mm", { locale: ptBR })}
                        </span>
                        <span className="text-muted-foreground">{mins} min</span>
                      </div>
                      {s.current_channel_name && (
                        <p className="text-muted-foreground mt-0.5 ml-4">
                          📺 {s.current_channel_name}
                        </p>
                      )}
                      {(s.client_ipv4 || s.client_ipv6 || s.ip_address) && (
                        <p className="text-muted-foreground mt-0.5 ml-4 flex items-center gap-1 flex-wrap">
                          <Globe className="h-3 w-3" />
                          {s.client_ipv4 && <span>IPv4: {s.client_ipv4}</span>}
                          {s.client_ipv6 && <span>IPv6: {s.client_ipv6}</span>}
                          {!s.client_ipv4 && !s.client_ipv6 && s.ip_address && <span>{s.ip_address}</span>}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            </>)}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
