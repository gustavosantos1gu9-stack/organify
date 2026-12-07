import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// Vigia do WhatsApp: reinicia sozinho a conexão de um WhatsApp que aparece como
// "conectado" mas parou de receber mensagens (as mensagens ficam presas no WhatsApp
// e só chegam quando a conexão é refeita). Não envia nada para ninguém.

export const maxDuration = 60;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { global: { fetch: (url, opts) => fetch(url, { ...opts, cache: "no-store" }) } } // sem cache do Next: sempre dado atual
);

// Mesmas exclusões do heartbeat
const INSTANCIAS_IGNORADAS = new Set(["jeci-soares", "mayara-costa", "teste-ia"]);
const INSTANCIAS_PAUSADAS = new Set(["rafaela-costa", "katy", "lidia-takaki-botox"]);

const HORA_INICIO = 8;   // horário comercial (Brasília) em que o vigia age
const HORA_FIM = 21;
const MIN_POR_HORA = 4;  // só vigia quem recebe, em média, 4+ mensagens por hora comercial
const SILENCIO_NORMAL_MIN = 20;   // sem nada chegando há 20 min → reinicia
const SILENCIO_ATRASADO_MIN = 10; // se teve atraso nas últimas 2h, reage mais rápido
const ATRASO_MIN = 10;            // mensagem que chegou 10+ min depois de enviada = atraso
const INTERVALO_REINICIO_MIN = 15; // no máximo um reinício a cada 15 min por WhatsApp

function horaBrasilia(d = new Date()): number {
  return Number(new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" }).format(d));
}

async function estado(evoUrl: string, evoKey: string, inst: string): Promise<string> {
  try {
    const r = await fetch(`${evoUrl}/instance/connectionState/${inst}`, { headers: { apikey: evoKey } });
    const d = await r.json();
    return (d?.instance?.state || d?.state || "unknown").toLowerCase();
  } catch { return "error"; }
}

async function reiniciar(evoUrl: string, evoKey: string, inst: string): Promise<boolean> {
  for (const method of ["POST", "PUT"]) {
    try {
      const r = await fetch(`${evoUrl}/instance/restart/${inst}`, { method, headers: { apikey: evoKey } });
      if (r.ok) return true;
      if (r.status !== 404 && r.status !== 405) return false;
    } catch { return false; }
  }
  return false;
}

export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const hora = horaBrasilia();
  if (hora < HORA_INICIO || hora >= HORA_FIM) {
    return NextResponse.json({ ok: true, fora_do_horario: true, hora });
  }

  const { data: master } = await supabase.from("agencias")
    .select("evolution_url, evolution_key").is("parent_id", null).single();
  if (!master?.evolution_url) return NextResponse.json({ error: "Master sem Evolution" }, { status: 500 });
  const evoUrl = master.evolution_url;
  const evoKey = master.evolution_key;

  const { data: agencias } = await supabase.from("agencias")
    .select("id, nome, whatsapp_instancia").not("whatsapp_instancia", "is", null);

  const agora = Date.now();
  const seteDias = new Date(agora - 7 * 86400000).toISOString();
  const duasHoras = new Date(agora - 2 * 3600000).toISOString();
  const resultados: Record<string, any> = {};

  for (const ag of agencias || []) {
    const inst = ag.whatsapp_instancia as string;
    if (INSTANCIAS_IGNORADAS.has(inst) || INSTANCIAS_PAUSADAS.has(inst)) continue;

    // Volume normal: mensagens recebidas em horário comercial nos últimos 7 dias
    const { count: recebidas7d } = await supabase.from("mensagens")
      .select("id", { count: "exact", head: true })
      .eq("agencia_id", ag.id).eq("de_mim", false).gt("created_at", seteDias);
    const porHora = (recebidas7d || 0) / (7 * (HORA_FIM - HORA_INICIO));
    if (porHora < MIN_POR_HORA) { resultados[inst] = { vigiado: false, por_hora: +porHora.toFixed(1) }; continue; }

    // Chegadas recentes (hora em que o webhook recebeu) e atrasos nas últimas 2h
    const { data: logs } = await supabase.from("webhook_payload_logs")
      .select("created_at, payload").eq("agencia_id", ag.id).gt("created_at", duasHoras)
      .order("created_at", { ascending: false }).limit(200);

    let ultimaChegada: number | null = null;
    let teveAtraso = false;
    for (const l of logs || []) {
      const t = new Date(l.created_at).getTime();
      if (ultimaChegada === null || t > ultimaChegada) ultimaChegada = t;
      const p = l.payload as any;
      const ts = Number(p?.data?.messageTimestamp);
      if (!ts || p?.data?.key?.fromMe || p?.data?.type === "append") continue;
      const atrasoMin = (t / 1000 - ts) / 60;
      if (atrasoMin > ATRASO_MIN && atrasoMin < 24 * 60) teveAtraso = true;
    }

    const limiteMin = teveAtraso ? SILENCIO_ATRASADO_MIN : SILENCIO_NORMAL_MIN;
    const silencioMin = ultimaChegada === null ? 999 : (agora - ultimaChegada) / 60000;
    resultados[inst] = { vigiado: true, por_hora: +porHora.toFixed(1), silencio_min: Math.round(silencioMin), teve_atraso: teveAtraso };
    if (silencioMin < limiteMin) continue;

    // Só reinicia quem está "conectado" (desconectado precisa de QR, não de reinício)
    const st = await estado(evoUrl, evoKey, inst);
    resultados[inst].estado = st;
    if (st !== "open") continue;

    // Respeita intervalo mínimo entre reinícios
    const desde = new Date(agora - INTERVALO_REINICIO_MIN * 60000).toISOString();
    const { data: recente } = await supabase.from("instancia_alertas")
      .select("id").eq("instancia", inst).eq("tipo", "vigia_reinicio").gt("created_at", desde).limit(1);
    if (recente?.length) { resultados[inst].aguardando_intervalo = true; continue; }

    const ok = await reiniciar(evoUrl, evoKey, inst);
    resultados[inst].reiniciado = ok;
    await supabase.from("instancia_alertas").insert({
      agencia_id: ag.id,
      instancia: inst,
      tipo: "vigia_reinicio",
      mensagem: `Vigia: ${ok ? "reiniciou" : "tentou reiniciar"} a conexão de ${ag.nome} (${inst}) — ${Math.round(silencioMin)} min sem mensagens${teveAtraso ? ", com atraso nas últimas 2h" : ""}`,
      email_enviado: false,
      canal: "silencioso",
      resolvido: true,
      resolvido_at: new Date().toISOString(),
    });
    console.log(`[vigia] ${inst}: ${ok ? "reiniciado" : "falha ao reiniciar"} (silêncio ${Math.round(silencioMin)} min, atraso=${teveAtraso})`);

    // Reiniciar não resolve sessão "zumbi" (conectada, mas sem receber). Se já reiniciou
    // várias vezes na última hora e meia e continua mudo, abre um alerta pedindo novo QR.
    const noventaMin = new Date(agora - 90 * 60000).toISOString();
    const { count: reinicios } = await supabase.from("instancia_alertas")
      .select("id", { count: "exact", head: true })
      .eq("instancia", inst).eq("tipo", "vigia_reinicio").gt("created_at", noventaMin);
    if ((reinicios || 0) >= 3) {
      const { data: aberto } = await supabase.from("instancia_alertas")
        .select("id").eq("instancia", inst).eq("tipo", "sessao_zumbi").eq("resolvido", false).limit(1);
      if (!aberto?.length) {
        await supabase.from("instancia_alertas").insert({
          agencia_id: ag.id,
          instancia: inst,
          tipo: "sessao_zumbi",
          mensagem: `${ag.nome} (${inst}) aparece conectada mas não recebe mensagens há ${Math.round(silencioMin)} min, mesmo após ${reinicios} reinícios. Precisa desconectar e ler um novo QR.`,
          email_enviado: false,
          canal: "painel",
          resolvido: false,
        });
        resultados[inst].alerta_zumbi = true;
      }
    }
  }

  return NextResponse.json({ ok: true, hora, resultados });
}
