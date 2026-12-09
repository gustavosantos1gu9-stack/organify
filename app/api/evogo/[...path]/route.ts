import { NextRequest, NextResponse } from "next/server";
import {
  supabaseEvogo, goFetch, instanciaGo, garantirInstanciaGo, conectarGo, estadoGo, qrGo,
} from "@/lib/evogo";

// Tradutor: recebe chamadas no formato do Evolution API (as mesmas que a plataforma
// já faz) e executa no Evolution Go. Só atende agências cujo evolution_url aponta para cá.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });

/** Confere se a chave recebida é a de uma agência ligada ao Evolution Go (e à instância, se houver). */
async function autorizado(apikey: string, instancia?: string): Promise<boolean> {
  if (!apikey) return false;
  let q = supabaseEvogo.from("agencias").select("id").eq("evolution_key", apikey).like("evolution_url", "%/api/evogo%");
  if (instancia) q = q.eq("whatsapp_instancia", instancia);
  const { data } = await q.limit(1);
  return !!data?.length;
}

async function lerBody(req: NextRequest): Promise<any> {
  try { return await req.json(); } catch { return {}; }
}

function destino(n: unknown): string {
  return String(n || "").trim();
}

async function tratar(req: NextRequest, path: string[]) {
  const [grupo, acao, instParam] = path;
  const rota = `${grupo}/${acao}`;
  const apikey = req.headers.get("apikey") || "";
  const body = req.method === "GET" || req.method === "DELETE" ? {} : await lerBody(req);
  const instancia = instParam || body?.instanceName || "";

  if (!(await autorizado(apikey, instancia || undefined))) return json({ error: "not authorized" }, 401);

  // ── Instância ──
  if (rota === "instance/create") {
    const inst = await garantirInstanciaGo(instancia);
    await conectarGo(inst.go_token);
    await new Promise(r => setTimeout(r, 1500));
    const qr = await qrGo(inst.go_token);
    return json({ instance: { instanceName: instancia, status: "created" }, hash: apikey, qrcode: { base64: qr.base64, code: qr.code } });
  }

  if (rota === "instance/fetchInstances") {
    // A tela de Integrações lê o status daqui (connectionStatus). Só lista a instância desta chave.
    const { data: ags } = await supabaseEvogo.from("agencias").select("whatsapp_instancia").eq("evolution_key", apikey);
    const nomes = (ags || []).map(a => a.whatsapp_instancia).filter(Boolean) as string[];
    const { data } = nomes.length
      ? await supabaseEvogo.from("evogo_instancias").select("instancia, go_token").in("instancia", nomes)
      : { data: [] as { instancia: string; go_token: string }[] };
    const lista = await Promise.all((data || []).map(async d => {
      const state = await estadoGo(d.go_token).catch(() => "close");
      return { name: d.instancia, connectionStatus: state, instance: { instanceName: d.instancia, state } };
    }));
    return json(lista);
  }

  const inst = instancia ? await instanciaGo(instancia) : null;

  if (rota === "instance/connectionState") {
    if (!inst) return json({ error: "not found" }, 404);
    const state = await estadoGo(inst.go_token);
    return json({ instance: { instanceName: instancia, state } });
  }

  if (rota === "instance/connect") {
    const alvo = inst || await garantirInstanciaGo(instancia);
    const state = await estadoGo(alvo.go_token);
    if (state === "open") return json({ instance: { instanceName: instancia, state } });
    await conectarGo(alvo.go_token);
    let qr = { base64: null as string | null, code: null as string | null };
    for (let i = 0; i < 4 && !qr.base64; i++) {
      await new Promise(r => setTimeout(r, 1200));
      qr = await qrGo(alvo.go_token);
    }
    return json({ base64: qr.base64, code: qr.code, count: 1 });
  }

  if (!inst) return json({ error: "instance not found" }, 404);
  const token = inst.go_token;

  if (rota === "instance/logout") {
    const r = await goFetch("/instance/logout", { method: "DELETE", token });
    return json({ status: r.ok ? "SUCCESS" : "ERROR" }, r.ok ? 200 : r.status);
  }

  if (rota === "instance/delete") {
    let goId = inst.go_instance_id;
    if (!goId) {
      const todas = await goFetch("/instance/all");
      const lista: any[] = Array.isArray(todas.json?.data) ? todas.json.data : [];
      const achada = lista.find(i => (i?.name || i?.Name) === instancia);
      goId = achada?.id || achada?.Id || null;
    }
    if (goId) await goFetch(`/instance/delete/${goId}`, { method: "DELETE" });
    await supabaseEvogo.from("evogo_instancias").delete().eq("instancia", instancia);
    return json({ status: "SUCCESS" });
  }

  if (rota === "instance/restart") {
    const r = await goFetch("/instance/reconnect", { method: "POST", token, body: {} });
    return json({ instance: { instanceName: instancia, state: r.ok ? "connecting" : "error" } }, r.ok ? 200 : r.status);
  }

  // Webhook e configurações ficam a cargo do conector; só confirma.
  if (rota === "webhook/set" || rota === "settings/set") return json({ ok: true });
  if (rota === "webhook/find" || rota === "settings/find") return json({}, 404);

  // ── Envio ──
  if (rota === "message/sendText") {
    const texto = body?.text ?? body?.textMessage?.text ?? "";
    const r = await goFetch("/send/text", { token, body: { number: destino(body?.number), text: texto, delay: body?.delay || 0 } });
    if (!r.ok) return json({ error: r.json?.error || "falha ao enviar" }, r.status);
    const i = r.json?.data?.Info || {};
    return json({ key: { remoteJid: i.Chat, fromMe: true, id: i.ID }, status: "PENDING", messageTimestamp: Math.floor(Date.now() / 1000) });
  }

  if (rota === "message/sendMedia") {
    const media: string = body?.media || "";
    const tipo: string = body?.mediatype || "image";
    let r;
    if (/^https?:\/\//.test(media)) {
      r = await goFetch("/send/media", { token, body: { number: destino(body?.number), url: media, type: tipo, caption: body?.caption || "", filename: body?.fileName || "" } });
    } else {
      const form = new FormData();
      form.set("number", destino(body?.number));
      form.set("type", tipo);
      if (body?.caption) form.set("caption", body.caption);
      if (body?.fileName) form.set("filename", body.fileName);
      const bin = Buffer.from(media.replace(/^data:[^,]+,/, ""), "base64");
      form.set("file", new Blob([bin], { type: body?.mimetype || "application/octet-stream" }), body?.fileName || "arquivo");
      r = await goFetch("/send/media", { token, form });
    }
    if (!r.ok) return json({ error: r.json?.error || "falha ao enviar mídia" }, r.status);
    const i = r.json?.data?.Info || {};
    return json({ key: { remoteJid: i.Chat, fromMe: true, id: i.ID }, status: "PENDING" });
  }

  if (rota === "chat/sendPresence") {
    const r = await goFetch("/message/presence", { token, body: { number: destino(body?.number), state: body?.presence || "composing", delay: body?.delay || 0 } });
    return json({ ok: r.ok }, r.ok ? 200 : r.status);
  }

  // ── Mídia recebida (guardada pelo webhook) ──
  if (rota === "chat/getBase64FromMediaMessage") {
    const id = body?.message?.key?.id;
    const { data } = await supabaseEvogo.from("evogo_midias").select("base64, mimetype").eq("mensagem_id", id).maybeSingle();
    if (!data) return json({ error: "mídia não encontrada" }, 404);
    return json({ base64: data.base64, mimetype: data.mimetype });
  }

  if (rota === "chat/fetchProfilePictureUrl") {
    const r = await goFetch("/user/avatar", { token, body: { number: destino(body?.number), preview: false } });
    const d = r.json?.data || {};
    return json({ wuid: body?.number, profilePictureUrl: d.URL || d.url || null });
  }

  // Sem histórico guardado no Evolution Go: devolve vazio.
  if (rota === "chat/findMessages") return json({ messages: { total: 0, pages: 0, currentPage: 1, records: [] } });
  if (rota === "chat/findChats" || rota === "chat/findContacts" || rota === "group/fetchAllGroups") return json([]);

  return json({ error: `rota não suportada no Evolution Go: ${rota}` }, 404);
}

type Ctx = { params: { path: string[] } };
export async function GET(req: NextRequest, { params }: Ctx) { return tratar(req, params.path); }
export async function POST(req: NextRequest, { params }: Ctx) { return tratar(req, params.path); }
export async function PUT(req: NextRequest, { params }: Ctx) { return tratar(req, params.path); }
export async function DELETE(req: NextRequest, { params }: Ctx) { return tratar(req, params.path); }
