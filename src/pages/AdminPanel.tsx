import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useAllChannels, useCategories } from "@/hooks/useChannels";
import { normalizeGithubUrl as normalizeGithub } from "@/hooks/useEPG";
import { supabase } from "@/lib/supabaseLocal";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Plus, Trash2, LogOut, Tv, Layers, Users, Link, Activity, Download, Shield, FileCode, RefreshCw, Power } from "lucide-react";
import { sendAppCommand } from "@/lib/appCommands";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import UserManagement from "@/components/admin/UserManagement";
import HubsoftIntegration from "@/components/admin/HubsoftIntegration";
import ProxyMonitoring from "@/components/admin/ProxyMonitoring";
import FirewallManager from "@/components/admin/FirewallManager";
import EpgChannelPicker from "@/components/admin/EpgChannelPicker";
import EpgUrlPresetSelector from "@/components/admin/EpgUrlPresetSelector";
import { getLocalFunctionUrl, LOCAL_SUPABASE_PUBLISHABLE_KEY } from "@/lib/localBackend";
import { INNOVATV_BASE_URL, fetchInnovaTvPrograms } from "@/lib/innovatv";
import { NXTV_BASE_URL, fetchNxtvPrograms } from "@/lib/nxtv";
import NxtvChannelPicker from "@/components/admin/NxtvChannelPicker";
import InnovaChannelPicker from "@/components/admin/InnovaChannelPicker";
import RevistaChannelPicker from "@/components/admin/RevistaChannelPicker";
import { REVISTA_BASE_URL, fetchRevistaPrograms, normalizeRevistaChannelId } from "@/lib/revistaEletronica";
import RuntimeChannelPicker from "@/components/admin/RuntimeChannelPicker";
import { RUNTIME_BASE_URL, fetchRuntimePrograms, normalizeRuntimeChannelId } from "@/lib/runtimeTv";
import ChannelConfigEditor from "@/components/admin/ChannelConfigEditor";
import ChannelSourceSwitcher from "@/components/admin/ChannelSourceSwitcher";
import AdminPermissionsManager from "@/components/admin/AdminPermissionsManager";
import { useAdminPermissions } from "@/hooks/useAdminPermissions";


import { getCurrentAndNextPrograms } from "@/hooks/useEPG";
import { resolveLogoUrl } from "@/lib/logoUrl";

const emptyChannelForm = {
  name: "", channel_number: "", stream_url: "", backup_stream_urls: "", logo_url: "", category_id: "", is_active: true,
  epg_type: "", epg_url: "", epg_alt_text: "", epg_channel_id: "", epg_grab_logo: false, epg_show_synopsis: false,
  use_proxy_token: false, force_proxy_native: false, prefer_sw_decoder: false, is_adult: false,
};

const AdminPanel = () => {
  const { user, isAdmin, loading: authLoading, signOut } = useAuth();
  const { can, isMaster } = useAdminPermissions(user, isAdmin);
  const { data: channels, isLoading: channelsLoading } = useAllChannels();
  const { data: categories, isLoading: categoriesLoading } = useCategories();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [channelForm, setChannelForm] = useState({ ...emptyChannelForm });
  const [channelsView, setChannelsView] = useState<"list" | "config">("list");

  const [extraEpgUrls, setExtraEpgUrls] = useState<string[]>([]);
  const [categoryForm, setCategoryForm] = useState({ name: "", position: "", includedCategoryIds: [] as string[], requiresPin: false });
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name?: string } | null>(null);
  const [innovaTesting, setInnovaTesting] = useState(false);
  const [nxtvTesting, setNxtvTesting] = useState(false);
  const [revistaTesting, setRevistaTesting] = useState(false);
  const [runtimeTesting, setRuntimeTesting] = useState(false);
  
  const channelFormRef = useRef<HTMLDivElement>(null);
  const categoryFormRef = useRef<HTMLDivElement>(null);

  // (removido) busca global de presets — agora o EpgUrlPresetSelector lista
  // todas as URLs salvas do tipo "xmltv" e o usuário escolhe quais buscar.

  // Fetch category includes
  const { data: categoryIncludes } = useQuery({
    queryKey: ["category-includes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("category_includes").select("*");
      if (error) throw error;
      return data;
    },
  });

  const { data: hubsoftConfigCategories } = useQuery({
    queryKey: ["hubsoft-config-categories"],
    queryFn: async () => {
      const { data, error } = await supabase.from("hubsoft_config_categories").select("*");
      if (error) throw error;
      return data;
    },
  });

  const { data: hubsoftConfigs } = useQuery({
    queryKey: ["hubsoft-configs"],
    queryFn: async () => {
      const { data, error } = await supabase.from("hubsoft_config").select("*");
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!authLoading && !user) navigate("/admin/login");
  }, [authLoading, user, navigate]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!user) return null;

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Card>
          <CardContent className="p-8 text-center">
            <p className="text-foreground text-lg font-semibold">Acesso negado</p>
            <p className="text-muted-foreground mt-2">Você não tem permissão de administrador.</p>
            <Button variant="outline" className="mt-4" onClick={signOut}>Sair</Button>
          </CardContent>
        </Card>
      </div>
    );
  }


  const handleTestInnovatv = async () => {
    const id = channelForm.epg_channel_id.trim();
    if (!id) return;
    setInnovaTesting(true);
    try {
      const programs = await fetchInnovaTvPrograms(id);
      if (programs.length === 0) {
        toast.error("Nenhum programa encontrado para esse ID");
        return;
      }
      const { current, next } = getCurrentAndNextPrograms(programs);
      const fmt = (p: { title: string; start_date: string } | null) =>
        p ? `${new Date(p.start_date).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} ${p.title}` : "—";
      toast.success(`${programs.length} programas encontrados`, {
        description: `Agora: ${fmt(current)}\nDepois: ${fmt(next)}`,
      });
    } catch (e) {
      toast.error("Falha ao consultar a InnovaTV", { description: (e as Error).message });
    } finally {
      setInnovaTesting(false);
    }
  };

  const handleTestNxtv = async () => {
    const id = channelForm.epg_channel_id.trim();
    if (!id) return;
    setNxtvTesting(true);
    try {
      const programs = await fetchNxtvPrograms(id, channelForm.epg_url);
      if (programs.length === 0) {
        toast.error("Nenhum programa encontrado para esse ID");
        return;
      }
      const { current, next } = getCurrentAndNextPrograms(programs);
      const fmt = (p: { title: string; start_date: string } | null) =>
        p ? `${new Date(p.start_date).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} ${p.title}` : "—";
      toast.success(`${programs.length} programas encontrados`, {
        description: `Agora: ${fmt(current)}\nDepois: ${fmt(next)}`,
      });
    } catch (e) {
      toast.error("Falha ao consultar a NXTV", { description: (e as Error).message });
    } finally {
      setNxtvTesting(false);
    }
  };


  const handleTestRevista = async () => {
    const id = channelForm.epg_channel_id.trim();
    if (!id) return;
    setRevistaTesting(true);
    try {
      const programs = await fetchRevistaPrograms(id);
      const { current, next } = getCurrentAndNextPrograms(programs);
      const fmt = (p: { title: string; start_date: string } | null) => p
        ? `${new Date(p.start_date).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} ${p.title}` : "—";
      toast.success(`${programs.length} programas encontrados`, { description: `Agora: ${fmt(current)}\nDepois: ${fmt(next)}` });
    } catch (e) {
      toast.error("Falha ao consultar a Revista Eletrônica", { description: e instanceof Error ? e.message : "Falha ao consultar a grade" });
    } finally { setRevistaTesting(false); }
  };

  const handleTestRuntime = async () => {
    const id = channelForm.epg_channel_id.trim();
    if (!id) return;
    setRuntimeTesting(true);
    try {
      const programs = await fetchRuntimePrograms(id);
      const { current, next } = getCurrentAndNextPrograms(programs);
      const fmt = (p: { title: string; start_date: string } | null) => p
        ? `${new Date(p.start_date).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} ${p.title}` : "—";
      toast.success(`${programs.length} programas encontrados`, { description: `Agora: ${fmt(current)}\nDepois: ${fmt(next)}` });
    } catch (e) {
      toast.error("Falha ao consultar a Runtime TV", { description: e instanceof Error ? e.message : "Falha ao consultar a grade" });
    } finally { setRuntimeTesting(false); }
  };

  const handleSaveChannel = async () => {
    if (!channelForm.name || !channelForm.stream_url || !channelForm.channel_number) {
      toast.error("Preencha nome, número e URL do stream");
      return;
    }
    setSaving(true);

    // Se epg_grab_logo está marcado, busca logo do XML EPG
    let logoUrl = channelForm.logo_url || null;
    if (channelForm.epg_type === "xmltv" && channelForm.epg_grab_logo && channelForm.epg_channel_id && channelForm.epg_url) {
      try {
        const epgUrl = normalizeGithub(channelForm.epg_url);
        const proxyUrl = `${getLocalFunctionUrl("epg-proxy")}?url=${encodeURIComponent(epgUrl)}`;
        const res = await fetch(proxyUrl);
        if (res.ok) {
          const text = await res.text();
          const parser = new DOMParser();
          const doc = parser.parseFromString(text, "text/xml");
          const channel = doc.querySelector(`channel[id="${channelForm.epg_channel_id}"]`);
          const icon = channel?.querySelector("icon");
          const grabLogo = icon?.getAttribute("src") || null;
          if (grabLogo) {
            logoUrl = grabLogo;
            toast.info("Logo do EPG obtido com sucesso!");
          }
        }
      } catch (e) {
        console.warn("Falha ao buscar logo do EPG:", e);
      }
    }

    const isXmltv = channelForm.epg_type === "xmltv";
    const isInnova = channelForm.epg_type === "innovatv";
    const isNxtv = channelForm.epg_type === "nxtv";
    const isRevista = channelForm.epg_type === "revista_eletronica";
    const isRuntime = channelForm.epg_type === "runtime_tv";
    
    const backupList = (channelForm.backup_stream_urls || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    // Mantém a URL fonte (original) sempre que o admin informa uma URL externa.
    // Assim, quando o sync baixa e troca logo_url para /logos/N.png, ainda
    // sabemos onde re-baixar quando precisar atualizar.
    const isExternalLogo = !!logoUrl && !logoUrl.startsWith("/logos/");
    const payload: Record<string, unknown> = {
      name: channelForm.name, channel_number: parseInt(channelForm.channel_number),
      stream_url: channelForm.stream_url,
      backup_stream_urls: backupList,
      logo_url: logoUrl,
      category_id: channelForm.category_id || null, is_active: channelForm.is_active,
      epg_type: channelForm.epg_type || null,
      epg_url: isXmltv
        ? (normalizeGithub(channelForm.epg_url) || null)
        : isInnova
          ? INNOVATV_BASE_URL
          : isNxtv
            ? (channelForm.epg_url?.trim() || NXTV_BASE_URL)
            : isRevista ? REVISTA_BASE_URL : isRuntime ? RUNTIME_BASE_URL : null,
      epg_alt_text: channelForm.epg_type === "alt_text" ? (channelForm.epg_alt_text || null) : null,
      epg_channel_id: isRevista ? (normalizeRevistaChannelId(channelForm.epg_channel_id) || null)
        : isRuntime ? (normalizeRuntimeChannelId(channelForm.epg_channel_id) || null)
        : (isXmltv || isInnova || isNxtv) ? (channelForm.epg_channel_id?.trim() || null) : null,
      epg_grab_logo: isXmltv ? channelForm.epg_grab_logo : false,
      epg_show_synopsis: channelForm.epg_show_synopsis,
      use_proxy_token: channelForm.use_proxy_token,
      force_proxy_native: channelForm.force_proxy_native,
      prefer_sw_decoder: channelForm.prefer_sw_decoder,
      is_adult: channelForm.is_adult,
    };
    if (isExternalLogo) {
      payload.logo_source_url = logoUrl;
    } else if (!logoUrl) {
      payload.logo_source_url = null;
    }
    // Se for /logos/... (local), NÃO sobrescreve logo_source_url — preserva a fonte salva no banco.

    // Edição sem mexer na logo: preserva a logo servida localmente (/logos/N.png)
    // e a fonte salva — não regrava a URL externa nem apaga a logo.
    if (editingChannelId) {
      const orig = channels?.find((c) => c.id === editingChannelId) as any;
      if (orig) {
        const origSrc = (orig.logo_source_url as string | null) || "";
        const origLu = (orig.logo_url as string | null) ?? "";
        const origFormValue = origSrc || (origLu.startsWith("/logos/") ? "" : origLu);
        const grabbedFromEpg = logoUrl !== (channelForm.logo_url || null);
        if (!grabbedFromEpg && (channelForm.logo_url || "").trim() === origFormValue.trim()) {
          delete payload.logo_url;
          delete payload.logo_source_url;
        }
      }
    }

    let error;
    if (editingChannelId) {
      ({ error } = await supabase.from("channels").update(payload as any).eq("id", editingChannelId));
    } else {
      ({ error } = await supabase.from("channels").insert(payload as any));
    }
    setSaving(false);
    if (error) {
      toast.error("Erro ao salvar canal: " + error.message);
    } else {
      toast.success(editingChannelId ? "Canal atualizado!" : "Canal adicionado!");
      setChannelForm({ ...emptyChannelForm });
      setEditingChannelId(null);
      queryClient.invalidateQueries({ queryKey: ["channels-all"] });
      queryClient.invalidateQueries({ queryKey: ["channels"] });
    }
  };

  const canDeleteChannels = can("channels.delete");

  

  const handleDeleteChannel = (id: string, name?: string) => {
    if (!canDeleteChannels) {
      toast.error("Você não tem permissão para remover canais.");
      return;
    }
    setDeleteTarget({ id, name });
  };

  const confirmDeleteChannel = async () => {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    setDeleteTarget(null);
    const { error } = await supabase.from("channels").delete().eq("id", id);
    if (error) { toast.error("Erro ao excluir: " + error.message); }
    else { toast.success("Canal excluído"); queryClient.invalidateQueries({ queryKey: ["channels-all"] }); queryClient.invalidateQueries({ queryKey: ["channels"] }); }
  };

  const handleEditChannel = (ch: NonNullable<typeof channels>[0]) => {
    setEditingChannelId(ch.id);
    setChannelForm({
      name: ch.name, channel_number: String(ch.channel_number), stream_url: ch.stream_url,
      backup_stream_urls: (((ch as any).backup_stream_urls ?? []) as string[]).join("\n"),
      // Mostra a fonte (URL original) se existir; senão cai pra logo_url.
      // Se logo_url for /logos/... (local) e não houver fonte, deixa vazio
      // pra evitar reescrever caminho local no campo.
      logo_url: (() => {
        const src = (ch as any).logo_source_url as string | null | undefined;
        if (src) return src;
        const lu = ch.logo_url ?? "";
        return lu.startsWith("/logos/") ? "" : lu;
      })(),
      category_id: ch.category_id ?? "", is_active: ch.is_active,
      epg_type: (() => {
        const t = (ch as any).epg_type ?? "";
        // Migra valores legados para o novo "xmltv"
        if (["iptv_epg_org", "open_epg", "github_xml", "epg_pw"].includes(t)) return "xmltv";
        return t;
      })(),
      epg_url: (ch as any).epg_url ?? "",
      epg_alt_text: (ch as any).epg_alt_text ?? "",
      epg_channel_id: (ch as any).epg_channel_id ?? "",
      epg_grab_logo: (ch as any).epg_grab_logo ?? false,
      epg_show_synopsis: (ch as any).epg_show_synopsis ?? false,
      use_proxy_token: (ch as any).use_proxy_token ?? false,
      force_proxy_native: (ch as any).force_proxy_native ?? false,
      prefer_sw_decoder: (ch as any).prefer_sw_decoder ?? false,
      is_adult: (ch as any).is_adult ?? false,
    });
    requestAnimationFrame(() => {
      channelFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const resetCategoryForm = () => setCategoryForm({ name: "", position: "", includedCategoryIds: [], requiresPin: false });

  const isRequiresPinSchemaCacheError = (error: { code?: string; message?: string } | null | undefined) =>
    error?.code === "PGRST204" || !!error?.message?.includes("'requires_pin'");

  const handleSaveCategory = async () => {
    if (!categoryForm.name) { toast.error("Informe o nome da categoria"); return; }
    setSaving(true);
    let categoryId = editingCategoryId;
    const baseCategoryPayload = { name: categoryForm.name, position: parseInt(categoryForm.position) || 0 };
    const fullCategoryPayload = { ...baseCategoryPayload, requires_pin: categoryForm.requiresPin };

    if (editingCategoryId) {
      let { error } = await supabase.from("categories").update(fullCategoryPayload as any).eq("id", editingCategoryId);
      if (isRequiresPinSchemaCacheError(error)) {
        ({ error } = await supabase.from("categories").update(baseCategoryPayload as any).eq("id", editingCategoryId));
        if (!error) toast.warning("Categoria salva, mas o banco ainda precisa atualizar a coluna requires_pin.");
      }
      if (error) { toast.error("Erro: " + error.message); setSaving(false); return; }
    } else {
      let { data, error } = await supabase.from("categories").insert(fullCategoryPayload as any).select("id").single();
      if (isRequiresPinSchemaCacheError(error)) {
        const fallback = await supabase.from("categories").insert(baseCategoryPayload as any).select("id").single();
        data = fallback.data;
        error = fallback.error;
        if (!error) toast.warning("Categoria criada, mas o banco ainda precisa atualizar a coluna requires_pin.");
      }
      if (error) { toast.error("Erro ao salvar categoria: " + error.message); setSaving(false); return; }
      if (!data?.id) { toast.error("Erro ao salvar categoria: ID não retornado pelo banco"); setSaving(false); return; }
      categoryId = data.id;
    }

    if (categoryId) {
      await supabase.from("category_includes").delete().eq("category_id", categoryId);
      if (categoryForm.includedCategoryIds.length > 0) {
        const rows = categoryForm.includedCategoryIds.map((incId) => ({
          category_id: categoryId!,
          included_category_id: incId,
        }));
        await supabase.from("category_includes").insert(rows);
      }
    }

    setSaving(false);
    toast.success(editingCategoryId ? "Categoria atualizada!" : "Categoria criada!");
    resetCategoryForm();
    setEditingCategoryId(null);
    queryClient.invalidateQueries({ queryKey: ["categories"] });
    queryClient.invalidateQueries({ queryKey: ["category-includes"] });
  };

  const handleEditCategory = (cat: NonNullable<typeof categories>[0]) => {
    setEditingCategoryId(cat.id);
    const includes = categoryIncludes?.filter((ci) => ci.category_id === cat.id).map((ci) => ci.included_category_id) || [];
    setCategoryForm({ name: cat.name, position: String(cat.position), includedCategoryIds: includes, requiresPin: !!(cat as any).requires_pin });
    requestAnimationFrame(() => {
      categoryFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const handleDeleteCategory = async (id: string) => {
    const { error } = await supabase.from("categories").delete().eq("id", id);
    if (error) { toast.error("Erro: " + error.message); }
    else { toast.success("Categoria excluída"); queryClient.invalidateQueries({ queryKey: ["categories"] }); queryClient.invalidateQueries({ queryKey: ["category-includes"] }); }
  };

  const toggleIncludedCategory = (catId: string) => {
    setCategoryForm((f) => ({
      ...f,
      includedCategoryIds: f.includedCategoryIds.includes(catId)
        ? f.includedCategoryIds.filter((id) => id !== catId)
        : [...f.includedCategoryIds, catId],
    }));
  };

  return (
    <div className="admin-panel min-h-screen bg-background">
      <div className="admin-container mx-auto max-w-5xl min-w-0 p-4 md:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-6 md:mb-8">
          <div className="flex items-center gap-3 min-w-0">
            <img src="/admin-icon-192.png" alt="LN TV" className="h-12 w-12 shrink-0 rounded-lg" />
            <h1 className="text-xl md:text-2xl font-bold text-foreground">Painel de Administração</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate("/")}>
              <Tv className="h-4 w-4 mr-1" /> Ver Player
            </Button>
            {can("database.export") && <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const t = toast.loading("Gerando dump SQL...");
                try {
                  const { data: { session } } = await supabase.auth.getSession();
                  const url = getLocalFunctionUrl("export-database");
                  const res = await fetch(url, {
                    headers: {
                      Authorization: `Bearer ${session?.access_token}`,
                      apikey: LOCAL_SUPABASE_PUBLISHABLE_KEY,
                    },
                  });
                  if (!res.ok) throw new Error(await res.text());
                  const blob = await res.blob();
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(blob);
                  a.download = `lntv-dump-${new Date().toISOString().slice(0, 10)}.sql`;
                  a.click();
                  URL.revokeObjectURL(a.href);
                  toast.success("Dump baixado!", { id: t });
                } catch (e: any) {
                  toast.error("Falha: " + e.message, { id: t });
                }
              }}
            >
              <Download className="h-4 w-4 mr-1" /> Exportar BD
            </Button>}
            <Button variant="outline" size="sm" onClick={signOut}>
              <LogOut className="h-4 w-4 mr-1" /> Sair
            </Button>
          </div>
        </div>

        <Tabs defaultValue={["channels","categories","users","hubsoft","monitoring","firewall"].find((t) => can(t === "channels" ? "channels.view" : t === "categories" ? "categories.manage" : t === "users" ? (can("users.view") ? "users.view" : "admins.manage") : t === "hubsoft" ? "hubsoft.manage" : t === "monitoring" ? "monitoring.view" : "firewall.manage")) ?? "none"}>
          <TabsList aria-label="Seções do painel" className="admin-tabs mb-6 !flex !h-auto w-full !justify-start gap-1 overflow-x-auto lg:!grid lg:grid-cols-6">
            {can("channels.view") && <TabsTrigger value="channels"><Tv className="h-4 w-4 mr-1" /> Canais</TabsTrigger>}
            {can("categories.manage") && <TabsTrigger value="categories"><Layers className="h-4 w-4 mr-1" /> Categorias</TabsTrigger>}
            {(can("users.view") || can("admins.manage")) && <TabsTrigger value="users"><Users className="h-4 w-4 mr-1" /> Usuários</TabsTrigger>}
            {can("hubsoft.manage") && <TabsTrigger value="hubsoft"><Link className="h-4 w-4 mr-1" /> Hubsoft</TabsTrigger>}
            {can("monitoring.view") && <TabsTrigger value="monitoring"><Activity className="h-4 w-4 mr-1" /> Monitoramento</TabsTrigger>}
            {can("firewall.manage") && <TabsTrigger value="firewall"><Shield className="h-4 w-4 mr-1" /> Firewall</TabsTrigger>}
          </TabsList>

          <TabsContent value="channels">
            <div className="mb-4 flex flex-wrap gap-2">
              <Button variant={channelsView === "list" ? "default" : "outline"} size="sm" onClick={() => setChannelsView("list")}>
                <Tv className="h-4 w-4 mr-1" /> Lista
              </Button>
              {can("channels.config_editor") && <Button variant={channelsView === "config" ? "default" : "outline"} size="sm" onClick={() => setChannelsView("config")}>
                <FileCode className="h-4 w-4 mr-1" /> Config Editor
              </Button>}
              {can("channels.switch_source") && <ChannelSourceSwitcher channels={channels} canReloadAll={can("channels.reload_all")} />}
              {can("channels.reload_all") && <Button variant="outline" size="sm" onClick={() => sendAppCommand("reload_channels", null)}>
                <RefreshCw className="h-4 w-4 mr-1" /> Recarregar canais (todos)
              </Button>}
              {can("channels.close_all") && <Button variant="outline" size="sm" onClick={() => sendAppCommand("force_close", null)}>
                <Power className="h-4 w-4 mr-1 text-destructive" /> Fechar todos os apps
              </Button>}
            </div>

            {channelsView === "list" || !can("channels.config_editor") ? (
            <>
            <Card className={can("channels.edit") ? "mb-6" : "hidden"} ref={channelFormRef}>

              <CardHeader><CardTitle>{editingChannelId ? "Editar Canal" : "Novo Canal"}</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Nome do Canal <span className="text-destructive">*</span></Label>
                    <Input value={channelForm.name} onChange={(e) => setChannelForm((f) => ({ ...f, name: e.target.value }))} placeholder="Ex: Globo HD" />
                  </div>
                  <div className="space-y-2">
                    <Label>Número <span className="text-destructive">*</span></Label>
                    <Input type="number" value={channelForm.channel_number} onChange={(e) => setChannelForm((f) => ({ ...f, channel_number: e.target.value }))} placeholder="Ex: 1" />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label>URL do Stream <span className="text-destructive">*</span></Label>
                    <Input value={channelForm.stream_url} onChange={(e) => setChannelForm((f) => ({ ...f, stream_url: e.target.value }))} placeholder="https://seu-flussonic.com/canal/index.m3u8" />
                    <p className="text-xs text-muted-foreground">
                      Suportado: HLS (.m3u8), MPEG-TS (.ts) e MP4. RTMP/RTSP <strong>não funcionam no navegador</strong> — transcodifique para HLS no Flussonic.
                    </p>
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label>URLs de Backup (opcional)</Label>
                    <Textarea
                      rows={3}
                      value={channelForm.backup_stream_urls}
                      onChange={(e) => setChannelForm((f) => ({ ...f, backup_stream_urls: e.target.value }))}
                      placeholder={"Uma URL por linha. Se a principal cair, o player tenta cada uma em ordem.\nhttps://backup1.exemplo.com/canal/index.m3u8\nhttps://backup2.exemplo.com/canal/index.m3u8"}
                      className="font-mono text-xs"
                    />
                    <p className="text-xs text-muted-foreground">Uma URL por linha — testadas em ordem após esgotar tentativas na principal (~3s por URL).</p>
                  </div>
                  <div className="space-y-2">
                    <Label>URL do Logo (fonte original)</Label>
                    <Input value={channelForm.logo_url} onChange={(e) => setChannelForm((f) => ({ ...f, logo_url: e.target.value }))} placeholder="https://..." />
                    <p className="text-xs text-muted-foreground">
                      Cole a URL externa da logo (Wikipedia, site oficial, etc.). O sincronizador baixa pro servidor e mantém esta fonte salva pra atualizar quando precisar.
                    </p>
                    {editingChannelId && (() => {
                      const ch = channels?.find((c) => c.id === editingChannelId) as any;
                      if (!ch) return null;
                      const served = ch.logo_url as string | null;
                      const source = ch.logo_source_url as string | null;
                      return (
                        <div className="rounded-md border border-border bg-muted/30 p-2 text-xs space-y-1">
                          <div>
                            <span className="text-muted-foreground">Fonte salva: </span>
                            {source ? (
                              <a href={source} target="_blank" rel="noreferrer" className="text-primary underline break-all">{source}</a>
                            ) : (
                              <span className="text-muted-foreground italic">nenhuma</span>
                            )}
                          </div>
                          <div>
                            <span className="text-muted-foreground">Servida pelo servidor: </span>
                            {served ? <span className="break-all">{served}</span> : <span className="text-muted-foreground italic">nenhuma</span>}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                  <div className="space-y-2">
                    <Label>Categoria</Label>
                    <Select value={channelForm.category_id} onValueChange={(v) => setChannelForm((f) => ({ ...f, category_id: v }))}>
                      <SelectTrigger><SelectValue placeholder="Selecione..." /></SelectTrigger>
                      <SelectContent>
                        {categories?.map((c) => (<SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* EPG Section */}
                <div className="space-y-4 border-t border-border pt-4">
                  <Label className="text-base font-semibold">Configuração de EPG</Label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Tipo de EPG</Label>
                      <Select value={channelForm.epg_type} onValueChange={(v) => setChannelForm((f) => ({ ...f, epg_type: v }))}>
                        <SelectTrigger><SelectValue placeholder="Nenhum" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Nenhum</SelectItem>
                          <SelectItem value="alt_text">Texto Alternativo</SelectItem>
                          <SelectItem value="xmltv">XMLTV</SelectItem>
                          <SelectItem value="innovatv">InnovaTV (API)</SelectItem>
                          <SelectItem value="nxtv">NXTV (API)</SelectItem>
                          <SelectItem value="revista_eletronica">Revista Eletrônica</SelectItem>
                          <SelectItem value="runtime_tv">Runtime TV (API)</SelectItem>
                          
                          
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {channelForm.epg_type === "alt_text" && (
                    <div className="space-y-2">
                      <Label>Texto Alternativo</Label>
                      <Input value={channelForm.epg_alt_text} onChange={(e) => setChannelForm((f) => ({ ...f, epg_alt_text: e.target.value }))} placeholder="Ex: Filmes e Séries 24h" />
                    </div>
                  )}

                  {channelForm.epg_type === "xmltv" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <EpgUrlPresetSelector
                          epgType="xmltv"
                          currentUrl={channelForm.epg_url}
                          onSelect={(url) => setChannelForm((f) => ({ ...f, epg_url: url }))}
                          onUrlsChange={setExtraEpgUrls}
                        />
                        <Label>URL do XML <span className="text-xs text-muted-foreground">(selecione uma das URLs salvas acima ou cole aqui — link com /blob/ do GitHub é convertido automaticamente)</span></Label>
                        <Input
                          value={channelForm.epg_url}
                          onChange={(e) => setChannelForm((f) => ({ ...f, epg_url: e.target.value }))}
                          placeholder="https://..."
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>ID do Canal (no XML) <span className="text-xs text-muted-foreground">— a busca cobre todas as URLs marcadas acima</span></Label>
                        <EpgChannelPicker
                          value={channelForm.epg_channel_id}
                          onChange={(v) => setChannelForm((f) => ({ ...f, epg_channel_id: v }))}
                          xmlUrl={normalizeGithub(channelForm.epg_url || "")}
                          extraUrls={extraEpgUrls.map(normalizeGithub)}
                          onResolve={(id, sourceUrl) => {
                            // Se o canal foi achado em outra URL, atualiza a URL principal
                            const normalized = normalizeGithub(sourceUrl);
                            if (normalized && normalized !== normalizeGithub(channelForm.epg_url || "")) {
                              setChannelForm((f) => ({ ...f, epg_channel_id: id, epg_url: sourceUrl }));
                              toast.success("URL definida automaticamente", { description: sourceUrl });
                            }
                          }}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox checked={channelForm.epg_grab_logo} onCheckedChange={(v) => setChannelForm((f) => ({ ...f, epg_grab_logo: !!v }))} />
                        <Label>Usar logo do canal do EPG (substitui URL do logo)</Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox checked={channelForm.epg_show_synopsis} onCheckedChange={(v) => setChannelForm((f) => ({ ...f, epg_show_synopsis: !!v }))} />
                        <Label>Exibir sinopse (permite clicar em um programa para ver a descrição)</Label>
                      </div>
                    </div>
                  )}


                  {channelForm.epg_type === "innovatv" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label>
                          Canal na InnovaTV{" "}
                          <span className="text-xs text-muted-foreground">
                            — informe o ID (ex.: <code>9</code>) ou clique em Buscar
                          </span>
                        </Label>
                        <InnovaChannelPicker
                          value={channelForm.epg_channel_id}
                          onChange={(v) => setChannelForm((f) => ({ ...f, epg_channel_id: v }))}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={innovaTesting || !channelForm.epg_channel_id.trim()}
                          onClick={handleTestInnovatv}
                        >
                          {innovaTesting ? "Testando…" : "Testar"}
                        </Button>
                        <p className="text-xs text-muted-foreground">
                          A grade vem da conta InnovaTV configurada no servidor e é atualizada a cada sincronismo.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox checked={channelForm.epg_show_synopsis} onCheckedChange={(v) => setChannelForm((f) => ({ ...f, epg_show_synopsis: !!v }))} />
                        <Label>Exibir sinopse (permite clicar em um programa para ver a descrição)</Label>
                      </div>
                    </div>
                  )}

                  {channelForm.epg_type === "revista_eletronica" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label>Canal na Revista Eletrônica</Label>
                        <RevistaChannelPicker value={channelForm.epg_channel_id} onChange={(v) => setChannelForm((f) => ({ ...f, epg_channel_id: v }))} />
                        <Button type="button" variant="outline" size="sm" disabled={revistaTesting || !channelForm.epg_channel_id.trim()} onClick={handleTestRevista}>
                          {revistaTesting ? "Testando…" : "Testar"}
                        </Button>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox checked={channelForm.epg_show_synopsis} onCheckedChange={(v) => setChannelForm((f) => ({ ...f, epg_show_synopsis: !!v }))} />
                        <Label>Exibir sinopse</Label>
                      </div>
                    </div>
                  )}

                  {channelForm.epg_type === "runtime_tv" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label>Canal na Runtime TV</Label>
                        <RuntimeChannelPicker value={channelForm.epg_channel_id} onChange={(v) => setChannelForm((f) => ({ ...f, epg_channel_id: v }))} />
                        <Button type="button" variant="outline" size="sm" disabled={runtimeTesting || !channelForm.epg_channel_id.trim()} onClick={handleTestRuntime}>
                          {runtimeTesting ? "Testando…" : "Testar"}
                        </Button>
                        <p className="text-xs text-muted-foreground">A grade é lida após salvar o canal e rodar o sincronismo no servidor.</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox checked={channelForm.epg_show_synopsis} onCheckedChange={(v) => setChannelForm((f) => ({ ...f, epg_show_synopsis: !!v }))} />
                        <Label>Exibir sinopse</Label>
                      </div>
                    </div>
                  )}

                  {channelForm.epg_type === "nxtv" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label>
                          Canal na NXTV{" "}
                          <span className="text-xs text-muted-foreground">
                            — informe o <code>channel_id</code> (ex.: <code>748</code>) ou clique em Buscar
                          </span>
                        </Label>
                        <NxtvChannelPicker
                          value={channelForm.epg_channel_id}
                          onChange={(v) => setChannelForm((f) => ({ ...f, epg_channel_id: v }))}
                          baseUrl={channelForm.epg_url}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={nxtvTesting || !channelForm.epg_channel_id.trim()}
                          onClick={handleTestNxtv}
                        >
                          {nxtvTesting ? "Testando…" : "Testar"}
                        </Button>
                      </div>
                      <div className="space-y-2">
                        <Label>
                          URL da API <span className="text-xs text-muted-foreground">(opcional — deixe vazio para o padrão)</span>
                        </Label>
                        <Input
                          value={channelForm.epg_url}
                          onChange={(e) => setChannelForm((f) => ({ ...f, epg_url: e.target.value }))}
                          placeholder={NXTV_BASE_URL}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox checked={channelForm.epg_show_synopsis} onCheckedChange={(v) => setChannelForm((f) => ({ ...f, epg_show_synopsis: !!v }))} />
                        <Label>Exibir sinopse (permite clicar em um programa para ver a descrição)</Label>
                      </div>
                    </div>
                  )}
                </div>


                <div className="flex items-center gap-2">
                  <Switch checked={channelForm.is_active} onCheckedChange={(v) => setChannelForm((f) => ({ ...f, is_active: v }))} />
                  <Label>Ativo</Label>
                </div>
                <div className="flex items-start gap-2 rounded-md border border-border bg-muted/30 p-3">
                  <Switch
                    checked={channelForm.use_proxy_token}
                    onCheckedChange={(v) => setChannelForm((f) => ({ ...f, use_proxy_token: v }))}
                  />
                  <div className="space-y-1">
                    <Label className="cursor-pointer">🔒 Ocultar URL do canal — Web (proxy + token)</Label>
                    <p className="text-xs text-muted-foreground">
                      Apenas no navegador (F12). Força o stream pelo proxy local com URL temporária assinada
                      (válida por 60s). A URL real do provedor não aparece. <strong>Ignorado no APK.</strong>
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2 rounded-md border border-border bg-muted/30 p-3">
                  <Switch
                    checked={channelForm.force_proxy_native}
                    onCheckedChange={(v) => setChannelForm((f) => ({ ...f, force_proxy_native: v }))}
                  />
                  <div className="space-y-1">
                    <Label className="cursor-pointer">📡 Forçar proxy no APK (sem token)</Label>
                    <p className="text-xs text-muted-foreground">
                      Apenas no APK. Passa o stream pelo proxy local sem assinatura — útil pra canais com
                      certificado ruim, HTTP cleartext, ou rotas instáveis. <strong>Aumenta latência e banda
                      do servidor.</strong> Ignorado na web.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2 rounded-md border border-border bg-muted/30 p-3">
                  <Switch
                    checked={channelForm.prefer_sw_decoder}
                    onCheckedChange={(v) => setChannelForm((f) => ({ ...f, prefer_sw_decoder: v }))}
                  />
                  <div className="space-y-1">
                    <Label className="cursor-pointer">🧩 Preferir decoder de software (H.264)</Label>
                    <p className="text-xs text-muted-foreground">
                      Apenas no APK Android. Marque se o vídeo aparece <strong>verde ou com faixas/blocos</strong>
                      {" "}no receptor (bug do decoder de hardware com o codec deste canal — comum em 1080i).
                      Aumenta uso de CPU, então ative só nos canais afetados.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
                  <Switch
                    checked={channelForm.is_adult}
                    onCheckedChange={(v) => setChannelForm((f) => ({ ...f, is_adult: v }))}
                  />
                  <div className="space-y-1">
                    <Label className="cursor-pointer">🔞 Conteúdo adulto (censurado)</Label>
                    <p className="text-xs text-muted-foreground">
                      Quando ativado, o canal só abre depois que o usuário digitar o PIN parental
                      (padrão <strong>1234</strong>, alterável pelo menu de configuração no controle).
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button onClick={handleSaveChannel} disabled={saving}>
                    <Plus className="h-4 w-4 mr-1" /> {saving ? "Salvando..." : editingChannelId ? "Salvar" : "Adicionar"}
                  </Button>
                  {editingChannelId && (
                    <Button variant="outline" onClick={() => { setEditingChannelId(null); setChannelForm({ ...emptyChannelForm }); }}>
                      Cancelar
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Canais Cadastrados</CardTitle></CardHeader>
              <CardContent>
                {channelsLoading ? (
                  <p className="text-muted-foreground">Carregando...</p>
                ) : !channels?.length ? (
                  <p className="text-muted-foreground">Nenhum canal cadastrado</p>
                ) : (
                  <div className="space-y-2">
                    {channels.map((ch) => (
                      <div key={ch.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 rounded-lg bg-secondary">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span className="channel-badge text-sm shrink-0">{ch.channel_number}</span>
                          {ch.logo_url && (
                            <img
                              src={resolveLogoUrl(ch.logo_url) ?? undefined}
                              alt=""
                              className="h-8 w-8 shrink-0 rounded object-contain bg-muted"
                              onError={(e) => {
                                const img = e.currentTarget;
                                const fallback = resolveLogoUrl((ch as any).logo_source_url);
                                if (fallback && img.src !== fallback && !img.dataset.fb) {
                                  img.dataset.fb = "1";
                                  img.src = fallback;
                                } else {
                                  img.style.visibility = "hidden";
                                }
                              }}
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-medium text-foreground break-words">{ch.name}</p>
                              {(() => {
                                const cat = categories?.find((c) => c.id === ch.category_id);
                                return cat ? (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                                    {cat.name}
                                  </span>
                                ) : (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                    sem categoria
                                  </span>
                                );
                              })()}
                            </div>
                            <p className="text-xs text-muted-foreground truncate max-w-xs">{ch.stream_url}</p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {(ch as any).is_adult && (
                            <span className="text-xs px-2 py-0.5 rounded bg-destructive/20 text-destructive">🔞 Adulto</span>
                          )}
                          <span className={`text-xs px-2 py-0.5 rounded ${ch.is_active ? "bg-primary/20 text-primary" : "bg-destructive/20 text-destructive"}`}>
                            {ch.is_active ? "Ativo" : "Inativo"}
                          </span>
                          {can("channels.edit") && <Button variant="ghost" size="sm" onClick={() => handleEditChannel(ch)}>Editar</Button>}
                          {canDeleteChannels && (
                            <Button variant="ghost" size="sm" title="Remover canal" aria-label={`Remover ${ch.name}`} onClick={() => handleDeleteChannel(ch.id, ch.name)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
            </>
            ) : (
              <ChannelConfigEditor channels={channels} categories={categories} />
            )}
          </TabsContent>


          <TabsContent value="categories">
            <Card className="mb-6" ref={categoryFormRef}>
              <CardHeader><CardTitle>{editingCategoryId ? "Editar Categoria" : "Nova Categoria"}</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Nome <span className="text-destructive">*</span></Label>
                    <Input value={categoryForm.name} onChange={(e) => setCategoryForm((f) => ({ ...f, name: e.target.value }))} placeholder="Ex: Esportes" />
                  </div>
                  <div className="space-y-2">
                    <Label>Posição</Label>
                    <Input type="number" value={categoryForm.position} onChange={(e) => setCategoryForm((f) => ({ ...f, position: e.target.value }))} placeholder="0" />
                  </div>
                </div>

                <label className="flex items-center gap-2 p-3 rounded-lg bg-muted/50 cursor-pointer hover:bg-muted">
                  <Checkbox
                    checked={categoryForm.requiresPin}
                    onCheckedChange={(v) => setCategoryForm((f) => ({ ...f, requiresPin: !!v }))}
                  />
                  <div>
                    <p className="text-sm text-foreground">🔞 Exige PIN parental para todos os canais desta categoria</p>
                    <p className="text-xs text-muted-foreground">Ao marcar, qualquer canal dentro desta categoria pedirá o PIN — não precisa marcar canal por canal.</p>
                  </div>
                </label>

                {categories && categories.filter((c) => c.id !== editingCategoryId).length > 0 && (
                  <div className="space-y-2">
                    <Label>Inclui canais de outras categorias</Label>
                    <p className="text-xs text-muted-foreground">
                      Usuários desta categoria também poderão assistir canais das categorias marcadas abaixo.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                      {categories.filter((c) => c.id !== editingCategoryId).map((cat) => (
                        <label key={cat.id} className="flex items-center gap-2 p-2 rounded-lg bg-muted/50 cursor-pointer hover:bg-muted">
                          <Checkbox
                            checked={categoryForm.includedCategoryIds.includes(cat.id)}
                            onCheckedChange={() => toggleIncludedCategory(cat.id)}
                          />
                          <span className="text-sm text-foreground">{cat.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-2">
                  <Button onClick={handleSaveCategory} disabled={saving}>
                    <Plus className="h-4 w-4 mr-1" /> {saving ? "Salvando..." : editingCategoryId ? "Salvar" : "Adicionar"}
                  </Button>
                  {editingCategoryId && (
                    <Button variant="outline" onClick={() => { setEditingCategoryId(null); resetCategoryForm(); }}>
                      Cancelar
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Categorias</CardTitle></CardHeader>
              <CardContent>
                {categoriesLoading ? (
                  <p className="text-muted-foreground">Carregando...</p>
                ) : !categories?.length ? (
                  <p className="text-muted-foreground">Nenhuma categoria</p>
                ) : (
                  <div className="space-y-2">
                    {categories.map((cat) => {
                      const includes = categoryIncludes?.filter((ci) => ci.category_id === cat.id) || [];
                      const hubsoftCats = hubsoftConfigCategories?.filter((hcc) => hcc.category_id === cat.id) || [];
                      const linkedHubsoft = hubsoftCats.map((hc) => hubsoftConfigs?.find((h) => h.id === hc.hubsoft_config_id)?.name).filter(Boolean);
                      return (
                        <div key={cat.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 rounded-lg bg-secondary">
                          <div className="min-w-0 flex-1 break-words">
                            <p className="font-medium text-foreground">
                              {cat.name} <span className="text-xs text-muted-foreground">(pos: {cat.position})</span>
                              {(cat as any).requires_pin && <span className="ml-2 text-xs px-2 py-0.5 rounded bg-destructive/20 text-destructive">🔞 PIN</span>}
                            </p>
                            {includes.length > 0 && (
                              <p className="text-xs text-muted-foreground">
                                Inclui: {includes.map((inc) => categories.find((c) => c.id === inc.included_category_id)?.name).filter(Boolean).join(", ")}
                              </p>
                            )}
                            {linkedHubsoft.length > 0 && (
                              <p className="text-xs text-primary">Hubsoft: {linkedHubsoft.join(", ")}</p>
                            )}
                          </div>
                          <div className="flex gap-2">
                            <Button variant="ghost" size="sm" onClick={() => handleEditCategory(cat)}>Editar</Button>
                            <Button variant="ghost" size="sm" title="Remover categoria" aria-label={`Remover ${cat.name}`} onClick={() => handleDeleteCategory(cat.id)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="users">
            {can("admins.manage") && user && (
              <div className="mb-6"><AdminPermissionsManager currentUserId={user.id} isMaster={isMaster} /></div>
            )}
            {can("users.view") && <UserManagement can={can} isMaster={isMaster} />}
          </TabsContent>

          <TabsContent value="hubsoft">
            <HubsoftIntegration />
          </TabsContent>

          <TabsContent value="monitoring">
            <ProxyMonitoring can={can} />
          </TabsContent>

          <TabsContent value="firewall">
            <FirewallManager />
          </TabsContent>
        </Tabs>
      </div>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover canal?</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover o canal{deleteTarget?.name ? ` "${deleteTarget.name}"` : ""}? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteChannel} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminPanel;
