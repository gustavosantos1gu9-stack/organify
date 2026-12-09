// Ponte entre a plataforma (que fala o "dialeto" do Evolution API) e o Evolution Go
// (motor whatsmeow). Usada só pelas agências cujo evolution_url aponta para /api/evogo.
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

export const supabaseEvogo = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { global: { fetch: (url, opts) => fetch(url, { ...opts, cache: "no-store" }) } }
);

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.salxconvert.com.br";

export function evogoUrl(): string {
  return (process.env.EVOGO_URL || "").replace(/\/$/, "");
}

/** Chamada ao Evolution Go. `token` = token da instância; sem token usa a chave global (admin). */
export async function goFetch(path: string, opts: { method?: string; token?: string; body?: unknown; form?: FormData } = {}) {
  const headers: Record<string, string> = { apikey: opts.token || process.env.EVOGO_GLOBAL_KEY || "" };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(opts.body); }
  const r = await fetch(`${evogoUrl()}${path}`, { method: opts.method || (body ? "POST" : "GET"), headers, body, cache: "no-store" });
  const texto = await r.text();
  let json: any = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = { raw: texto }; }
  return { ok: r.ok, status: r.status, json };
}

export async function instanciaGo(instancia: string) {
  const { data } = await supabaseEvogo.from("evogo_instancias").select("*").eq("instancia", instancia).maybeSingle();
  return data as { instancia: string; go_instance_id: string | null; go_token: string } | null;
}

/** Garante que a instância existe no Evolution Go (cria se preciso). */
export async function garantirInstanciaGo(instancia: string) {
  const existente = await instanciaGo(instancia);
  if (existente) return existente;
  let token = randomUUID();
  let r = await goFetch("/instance/create", { body: { name: instancia, token } });
  let goId: string | null = r.json?.data?.id || null;

  // Já existe no Evolution Go mas não ficou registrada aqui (ex.: falha ao salvar na 1ª vez):
  // recupera o token da instância existente; se não der, apaga e cria de novo.
  if (!r.ok && /already exists/i.test(JSON.stringify(r.json || ""))) {
    const todas = await goFetch("/instance/all");
    const lista: any[] = Array.isArray(todas.json?.data) ? todas.json.data : Array.isArray(todas.json) ? todas.json : [];
    const achada = lista.find(i => (i?.name || i?.Name) === instancia);
    const tokenExistente = achada?.token || achada?.Token;
    if (tokenExistente) {
      token = tokenExistente;
      goId = achada?.id || achada?.Id || achada?.ID || null;
      r = { ok: true, status: 200, json: null };
    } else {
      if (achada?.id || achada?.Id) await goFetch(`/instance/delete/${achada.id || achada.Id}`, { method: "DELETE" });
      r = await goFetch("/instance/create", { body: { name: instancia, token } });
      goId = r.json?.data?.id || null;
    }
  }

  if (!r.ok) throw new Error(`Evolution Go create falhou (${r.status}): ${JSON.stringify(r.json).slice(0, 200)}`);
  const { error } = await supabaseEvogo.from("evogo_instancias")
    .upsert({ instancia, go_instance_id: goId, go_token: token }, { onConflict: "instancia" });
  if (error) throw new Error(`Falha ao registrar instância Evolution Go: ${error.message}`);
  return { instancia, go_instance_id: goId, go_token: token };
}

/** Liga a instância (gera QR se ainda não pareada) e registra o webhook da plataforma. */
export async function conectarGo(token: string) {
  const secret = process.env.WEBHOOK_SECRET ? `?secret=${encodeURIComponent(process.env.WEBHOOK_SECRET)}` : "";
  return goFetch("/instance/connect", {
    token,
    body: { webhookUrl: `${APP_URL}/api/webhook/evogo${secret}`, subscribe: ["MESSAGE", "CONNECTION", "HISTORY_SYNC"], immediate: true },
  });
}

/** "open" | "connecting" | "close" */
export async function estadoGo(token: string): Promise<string> {
  const r = await goFetch("/instance/status", { token });
  if (!r.ok) return "close";
  const d = r.json?.data || {};
  if (d.LoggedIn && d.Connected) return "open";
  if (d.Connected || d.LoggedIn) return "connecting";
  return "close";
}

export async function qrGo(token: string): Promise<{ base64: string | null; code: string | null }> {
  const r = await goFetch("/instance/qr", { token });
  const d = r.json?.data || {};
  return { base64: d.qrcode || null, code: d.code || null };
}

/** whatsmeow usa sourceID/sourceURL; o Baileys (e a plataforma) usa sourceId/sourceUrl. Duplica as chaves. */
export function normalizarChaves(v: any): any {
  if (Array.isArray(v)) return v.map(normalizarChaves);
  if (!v || typeof v !== "object") return v;
  const out: Record<string, any> = {};
  for (const [k, val] of Object.entries(v)) {
    const n = normalizarChaves(val);
    out[k] = n;
    const alt = k.replace(/ID$/, "Id").replace(/URL$/, "Url").replace(/JID$/, "Jid");
    if (alt !== k && !(alt in v)) out[alt] = n;
  }
  return out;
}

const TIPOS_MIDIA = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage", "documentWithCaptionMessage"];

/** Tira o arquivo (base64) de dentro da mensagem e devolve o tipo, para guardar à parte. */
export function extrairMidia(message: any): { base64: string; mimetype: string } | null {
  if (!message || typeof message !== "object") return null;
  const base64 = message.base64;
  if (!base64 || typeof base64 !== "string") return null;
  delete message.base64;
  delete message.mediaUrl;
  let mimetype = typeof message.mimetype === "string" ? message.mimetype : "application/octet-stream";
  delete message.mimetype;
  if (mimetype === "application/octet-stream") for (const t of TIPOS_MIDIA) {
    const m = message[t]?.message?.documentMessage || message[t];
    if (m?.mimetype) { mimetype = m.mimetype; break; }
  }
  return { base64, mimetype };
}
