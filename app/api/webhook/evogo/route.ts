import { NextRequest, NextResponse } from "next/server";
import { supabaseEvogo, normalizarChaves, extrairMidia } from "@/lib/evogo";
import { importarHistoricoGo } from "@/lib/evogo-historico";

// Recebe os eventos do Evolution Go, converte para o formato do Evolution API
// (messages.upsert / connection.update) e repassa ao webhook de sempre da plataforma.

export const maxDuration = 300; // o pacote de histórico pode ter milhares de mensagens

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.salxconvert.com.br";

function jidTelefone(j: unknown): string {
  return typeof j === "string" && j.endsWith("@s.whatsapp.net") ? j : "";
}

async function repassar(body: unknown) {
  const secret = process.env.WEBHOOK_SECRET ? `?secret=${encodeURIComponent(process.env.WEBHOOK_SECRET)}` : "";
  const r = await fetch(`${APP_URL}/api/webhook/whatsapp${secret}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  return r.status;
}

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.WEBHOOK_SECRET;
  if (webhookSecret && new URL(req.url).searchParams.get("secret") !== webhookSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: true }); }
  const evento: string = body?.event || "";
  const instancia: string = body?.instanceName || "";
  const data = body?.data || {};
  if (!instancia) return NextResponse.json({ ok: true, ignorado: "sem instância" });

  // ── Conexão ──
  if (evento === "Connected" || evento === "PairSuccess") {
    const status = await repassar({ event: "connection.update", instance: instancia, data: { instance: instancia, state: "open", statusReason: 200 } });
    return NextResponse.json({ ok: true, repassado: status });
  }
  if (evento === "LoggedOut") {
    const status = await repassar({ event: "connection.update", instance: instancia, data: { instance: instancia, state: "close", statusReason: 401 } });
    return NextResponse.json({ ok: true, repassado: status });
  }
  // ── Histórico (enviado uma vez quando a cliente lê o QR): últimos 30 dias ──
  if (evento === "HistorySync") {
    try {
      const r = await importarHistoricoGo(instancia, data);
      console.log(`[evogo] histórico ${instancia}: ${r.conversas} conversas novas, ${r.mensagens} mensagens`);
      return NextResponse.json({ ok: true, historico: r });
    } catch (e: any) {
      console.error(`[evogo] falha ao importar histórico ${instancia}:`, e?.message);
      return NextResponse.json({ ok: true, erro_historico: true });
    }
  }

  // Disconnected: o próprio Evolution Go reconecta sozinho; não repassa para não disparar reconexão em dobro.
  if (evento !== "Message") return NextResponse.json({ ok: true, ignorado: evento });

  // ── Mensagem ──
  const info = data.Info || {};
  const chat: string = info.Chat || "";
  if (!chat || chat.includes("@broadcast") || chat.includes("@newsletter")) return NextResponse.json({ ok: true });

  const message = data.Message || {};
  const midia = extrairMidia(message);
  if (midia && info.ID) {
    await supabaseEvogo.from("evogo_midias").upsert({
      mensagem_id: info.ID, instancia, mimetype: midia.mimetype, base64: midia.base64,
    });
    if (Math.random() < 0.02) {
      await supabaseEvogo.from("evogo_midias").delete().lt("created_at", new Date(Date.now() - 30 * 86400000).toISOString());
    }
  }

  // Número real quando a conversa vem como @lid
  const alt = info.IsFromMe ? (jidTelefone(info.RecipientAlt) || jidTelefone(info.ChatAlt)) : (jidTelefone(info.SenderAlt) || jidTelefone(info.Sender));
  const ts = info.Timestamp ? Math.floor(new Date(info.Timestamp).getTime() / 1000) : Math.floor(Date.now() / 1000);

  const convertido = {
    event: "messages.upsert",
    instance: instancia,
    data: {
      key: {
        remoteJid: chat,
        fromMe: !!info.IsFromMe,
        id: info.ID,
        ...(chat.endsWith("@lid") && alt ? { remoteJidAlt: alt } : {}),
        ...(info.IsGroup && info.Sender ? { participant: info.Sender } : {}),
      },
      pushName: info.PushName || "",
      message: normalizarChaves(message),
      messageType: info.Type || "",
      messageTimestamp: ts,
      type: "notify",
      source: "evolution-go",
    },
  };

  const status = await repassar(convertido);
  return NextResponse.json({ ok: true, repassado: status });
}
