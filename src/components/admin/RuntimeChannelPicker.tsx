import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Search, Loader2 } from "lucide-react";
import { fetchRuntimeChannelList, type RuntimeChannel } from "@/lib/runtimeTv";

export default function RuntimeChannelPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [channels, setChannels] = useState<RuntimeChannel[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const key = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const filtered = useMemo(() => channels.filter((c) => key(`${c.name} ${c.detail ?? ""} ${c.id}`).includes(key(search.trim()))), [channels, search]);
  const load = async () => {
    if (loading || channels.length) return;
    setLoading(true); setError("");
    try { setChannels(await fetchRuntimeChannelList()); }
    catch (e) { setError(e instanceof Error ? e.message : "Falha ao carregar canais"); }
    finally { setLoading(false); }
  };
  return <div className="flex gap-2">
    <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Ex: 4675" aria-label="ID do canal na Runtime TV" className="min-w-0 flex-1" />
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (v) void load(); }}>
      <PopoverTrigger asChild><Button type="button" variant="outline" size="sm" className="shrink-0">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}<span className="ml-1">Buscar</span>
      </Button></PopoverTrigger>
      <PopoverContent className="w-[400px] max-w-[calc(100vw-2rem)] p-0" align="end">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar canal por nome ou ID…" value={search} onValueChange={setSearch} />
          <CommandList className="max-h-[300px]">
            <CommandEmpty>{loading ? "Carregando canais…" : error || "Nenhum canal encontrado"}</CommandEmpty>
            <CommandGroup heading={`${filtered.length} canais`}>
              {filtered.map((c) => <CommandItem key={c.id} value={c.id} onSelect={() => { onChange(c.id); setOpen(false); }}>
                <span className="min-w-0 flex-1 truncate">{c.name}{c.detail ? <span className="ml-2 text-xs text-muted-foreground">{c.detail}</span> : null}</span><span className="ml-2 shrink-0 text-xs text-muted-foreground">{c.id}</span>
              </CommandItem>)}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  </div>;
}