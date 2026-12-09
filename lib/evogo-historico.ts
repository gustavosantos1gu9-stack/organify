import { supabaseEvogo as supabase } from "@/lib/evogo";

/**
 * Importa o histórico que o WhatsApp manda uma única vez quando a cliente lê o QR
 * (evento HistorySync do Evolution Go). Só conversas individuais e só os últimos DIAS_HISTORICO dias.
 * Grava direto em conversas/mensagens: não passa pelo webhook, então a IA e as automações
 * nunca respondem mensagens antigas. Reenvio do mesmo pacote não duplica (upsert por mensagem_id).
 */

export const DIAS_HISTORICO = 30;

/** Lê uma chave ignorando maiúsculas/minúsculas (o JSON do whatsmeow mistura "ID", "id", "remoteJID"...). */
function campo(obj: any, ...nomes: string[]): any {
  if (!obj || typeof obj !== "object") return undefined;
  for (const n of nomes) {
    if (obj[n] !== undefined) return obj[n];
    const k = Object.keys(obj).find(x => x.toLowerCase() === n.toLowerCase());
    if (k) return obj[k];
  }
  return undefined;
}

function extrairConteudo(m: any): { tipo: string; conteudo: string } | null {
  if (!m || typeof m !== "object") return null;
  const em = campo(m, "ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2");
  if (em) return extrairConteudo(campo(em, "message"));
  const conv = campo(m, "conversation");
  if (conv) return { tipo: "text", conteudo: String(conv) };
  const ext = campo(m, "extendedTextMessage");
  if (campo(ext, "text")) return { tipo: "text", conteudo: String(campo(ext, "text")) };
  const img = campo(m, "imageMessage");
  if (img) return { tipo: "image", conteudo: campo(img, "caption") || "📷 Imagem" };
  if (campo(m, "audioMessage")) return { tipo: "audio", conteudo: "🎵 Áudio" };
  const vid = campo(m, "videoMessage");
  if (vid) return { tipo: "video", conteudo: campo(vid, "caption") || "🎥 Vídeo" };
  const doc = campo(m, "documentMessage");
  if (doc) return { tipo: "document", conteudo: campo(doc, "fileName") || "📄 Documento" };
  if (campo(m, "stickerMessage")) return { tipo: "sticker", conteudo: "🏷️ Sticker" };
  const ctt = campo(m, "contactMessage");
  if (ctt) return { tipo: "text", conteudo: `👤 ${campo(ctt, "displayName") || "Contato"}` };
  if (campo(m, "locationMessage")) return { tipo: "text", conteudo: "📍 Localização" };
  return null;
}

const digitos = (jid: string) => jid.split("@")[0].split(":")[0].replace(/\D/g, "");
const ehNome = (s: unknown) => typeof s === "string" && s.trim() !== "" && !/^\+?\d+$/.test(s.trim());

export async function importarHistoricoGo(instancia: string, data: any): Promise<{ conversas: number; mensagens: number }> {
  const hs = campo(data, "Data") || data;
  const conversas: any[] = campo(hs, "conversations") || [];
  if (!Array.isArray(conversas) || !conversas.length) return { conversas: 0, mensagens: 0 };

  const { data: ag } = await supabase.from("agencias")
    .select("id, whatsapp_numero").eq("whatsapp_instancia", instancia).maybeSingle();
  if (!ag) return { conversas: 0, mensagens: 0 };
  const meuNumero = String(ag.whatsapp_numero || "").replace(/\D/g, "");
  const limite = Math.floor(Date.now() / 1000) - DIAS_HISTORICO * 86400;

  let totalConv = 0, totalMsg = 0;

  for (const c of conversas) {
    const jid: string = campo(c, "ID", "id") || "";
    if (!jid || jid.endsWith("@g.us") || jid.includes("@broadcast") || jid.includes("@newsletter")) continue;
    if (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@lid")) continue;

    // Número real: o próprio JID, ou o pnJID quando a conversa vem como @lid
    const pn: string = jid.endsWith("@s.whatsapp.net") ? jid : (campo(c, "pnJID", "pnJid") || "");
    const numero = pn ? digitos(pn) : null;
    if (numero && meuNumero && numero.endsWith(meuNumero.slice(-8))) continue;

    const msgs = (campo(c, "messages") || [])
      .map((h: any) => campo(h, "message") || h)
      .filter((w: any) => Number(campo(w, "messageTimestamp")) >= limite && campo(campo(w, "key"), "ID", "id"));
    if (!msgs.length) continue;
    msgs.sort((a: any, b: any) => Number(campo(a, "messageTimestamp")) - Number(campo(b, "messageTimestamp")));

    const linhas: any[] = [];
    let nome = ehNome(campo(c, "name")) ? String(campo(c, "name")).trim() : "";
    for (const w of msgs) {
      const key = campo(w, "key");
      const fromMe = !!campo(key, "fromMe");
      if (!nome && !fromMe && ehNome(campo(w, "pushName"))) nome = String(campo(w, "pushName")).trim();
      const ext = extrairConteudo(campo(w, "message"));
      if (!ext) continue;
      linhas.push({
        agencia_id: ag.id,
        mensagem_id: String(campo(key, "ID", "id")),
        de_mim: fromMe,
        tipo: ext.tipo,
        conteudo: ext.conteudo,
        created_at: new Date(Number(campo(w, "messageTimestamp")) * 1000).toISOString(),
      });
    }
    if (!linhas.length) continue;

    const primeira = linhas[0], ultima = linhas[linhas.length - 1];

    // Conversa: pelo número; sem número (só @lid), pelo JID
    let conversa: { id: string; primeira_mensagem_at: string | null } | null = null;
    if (numero) {
      const { data: q } = await supabase.from("conversas").select("id, primeira_mensagem_at")
        .eq("agencia_id", ag.id).eq("contato_numero", numero).limit(1).maybeSingle();
      conversa = q;
    }
    if (!conversa) {
      const { data: q } = await supabase.from("conversas").select("id, primeira_mensagem_at")
        .eq("agencia_id", ag.id).eq("contato_jid", jid).limit(1).maybeSingle();
      conversa = q;
    }

    if (!conversa) {
      const { data: nova, error } = await supabase.from("conversas").insert({
        agencia_id: ag.id, instancia,
        contato_numero: numero, contato_nome: nome || numero || "Contato",
        contato_jid: jid,
        ultima_mensagem: ultima.conteudo, ultima_mensagem_at: ultima.created_at,
        // Histórico: data real da 1ª mensagem, para não contar como conversa nova de hoje
        primeira_mensagem_at: primeira.created_at,
        nao_lidas: Number(campo(c, "unreadCount")) || 0,
      }).select("id, primeira_mensagem_at").single();
      if (error || !nova) continue;
      conversa = nova;
      totalConv++;
    } else if (!conversa.primeira_mensagem_at || primeira.created_at < conversa.primeira_mensagem_at) {
      await supabase.from("conversas").update({ primeira_mensagem_at: primeira.created_at }).eq("id", conversa.id);
    }

    for (let i = 0; i < linhas.length; i += 100) {
      const lote = linhas.slice(i, i + 100).map(l => ({ ...l, conversa_id: conversa!.id }));
      const { error } = await supabase.from("mensagens").upsert(lote, { onConflict: "mensagem_id", ignoreDuplicates: true });
      if (!error) totalMsg += lote.length;
    }
  }

  return { conversas: totalConv, mensagens: totalMsg };
}
