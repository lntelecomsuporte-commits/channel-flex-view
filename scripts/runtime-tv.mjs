/** Runtime TV public programme guide collector. Uses the site's own public web-client token; no login or challenge bypass. */
export const RUNTIME_SITE_URL = "https://www.runtime.tv";
export const RUNTIME_API_URL = "https://api-ott.runtime.tv";
const USER_AGENT = "Mozilla/5.0 (compatible; LNTV-EPG-Sync/1.0)";
const BLOCKED = /HTTP (403|429)\b/;

/** Accepts "4675" or the stored "runtime-4675" and returns the source's numeric ID. */
export const runtimeNumericId = (value) => String(value ?? "").trim().replace(/^runtime-/i, "");

async function request(url, headers, fetcher) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetcher(url, { headers: { "User-Agent": USER_AGENT, ...headers }, signal: controller.signal });
    if (!response.ok) throw new Error(`Runtime TV HTTP ${response.status}`);
    return await response.text();
  } finally { clearTimeout(timer); }
}

export function parseRuntimeToken(html) {
  const match = /"cs_auth_token"\s*:\s*"([^"\\]+)"/.exec(String(html));
  if (!match) throw new Error("Runtime TV: página sem a chave pública de consulta");
  return match[1];
}

export function parseRuntimeChannels(json) {
  const channels = new Map();
  for (const item of Array.isArray(json?.objects) ? json.objects : []) {
    const id = String(item?.linear_channel_id || item?.id || "").trim();
    const name = String(item?.name || "").replace(/\s+/g, " ").trim();
    if (!/^\d+$/.test(id) || !name) continue;
    const detail = String(item?.admin_name || "").replace(/\s*\(linear_channel.*$/i, "").replace(/\s+/g, " ").trim();
    channels.set(id, { id, name, detail: detail && detail !== name ? detail : null });
  }
  return [...channels.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id));
}

export function parseRuntimeSegments(json) {
  const programs = new Map();
  for (const item of Array.isArray(json?.objects) ? json.objects : []) {
    const title = String(item?.name || "").trim();
    const start = Number(item?.segment_start_time) * 1000;
    const end = Number(item?.segment_end_time) * 1000;
    if (!title || !Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end <= start) continue;
    const desc = [item.long_description, item.short_description].find((text) => typeof text === "string" && text.trim());
    programs.set(start, {
      title, start_date: new Date(start).toISOString(), end_date: new Date(end).toISOString(),
      desc: desc ? desc.trim() : null, rating: null,
    });
  }
  return [...programs.values()].sort((a, b) => a.start_date.localeCompare(b.start_date));
}

/** The public token is read from the site once per sync and never stored. */
export function createRuntimeClient({ fetcher = fetch, country = "" } = {}) {
  let token;
  async function api(endpoint, params) {
    token ??= parseRuntimeToken(await request(`${RUNTIME_SITE_URL}/`, { Accept: "text/html" }, fetcher));
    const query = new URLSearchParams({ version: "13", platform: "web", language: "pt", timestamp: String(Math.floor(Date.now() / 1000)), ...params });
    if (country) query.set("force_country_code", country);
    const text = await request(`${RUNTIME_API_URL}/${endpoint}?${query}`, { Accept: "application/json", "ottera-referrer": "runtime.tv", "ottera-cs-auth": token }, fetcher);
    try { return JSON.parse(text); } catch { throw new Error(`Runtime TV: resposta inválida em ${endpoint}`); }
  }
  return {
    listChannels: async () => parseRuntimeChannels(await api("getobjects", { object_type: "linear_channel", max: "200" })),
    listSegments: async (id) => parseRuntimeSegments(await api("getvideosegments", { parent_type: "linear_channel", parent_id: id, linear_channel_id: id, max: "40" })),
  };
}

/** Only registered IDs are collected; the catalog stays available for the admin search. */
export async function collectRuntimeFeed({ cached = {}, selectedIds = [], force = false, client = createRuntimeClient(), log = console.log, now = Date.now() }) {
  let channels = Array.isArray(cached.channels) ? cached.channels : [];
  let blocked = false;
  let reachable = true;
  try {
    const list = await client.listChannels();
    if (!list.length) throw new Error("Runtime TV: catálogo sem canais reconhecidos");
    channels = list;
  } catch (error) {
    log(error.message);
    reachable = false;
    if (BLOCKED.test(error.message)) blocked = true;
  }
  const byChannel = { ...cached.byChannel };
  const updated = { ...cached.updated };
  const ids = [...new Set(selectedIds.map(runtimeNumericId))].filter((id) => /^\d+$/.test(id));
  log(`Runtime TV: ${ids.length} canais cadastrados para sincronizar`);
  let cursor = 0;
  // Serial requests ensure a refusal stops the collection before another channel is requested.
  while (reachable && !blocked && cursor < ids.length) {
    const id = ids[cursor++];
    const hasFuture = byChannel[id]?.some((p) => Date.parse(p.end_date) > now);
    if (!force && hasFuture && now - Date.parse(updated[id]) < 150 * 60_000) continue;
    try {
      const programs = await client.listSegments(id);
      if (!programs.length) throw new Error(`Runtime TV ${id}: sem programação publicada`);
      byChannel[id] = programs;
      updated[id] = new Date(now).toISOString();
      log(`✓ runtime ${id}: ${programs.length} programas`);
    } catch (error) { log(error.message); if (BLOCKED.test(error.message)) blocked = true; }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (cursor < ids.length) log(`Runtime TV: ${blocked ? "consulta interrompida pela fonte" : "fonte indisponível"}; ${ids.length - cursor} canais pendentes para o próximo sincronismo`);
  return { generated: new Date(now).toISOString(), channels, byChannel, updated };
}
