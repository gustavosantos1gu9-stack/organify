import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// Investimento (valor gasto) da conta de anúncios no mês, por campanha, conjunto e anúncio.
// Somente leitura no Meta. Usado na aba Anúncios de Reuniões de vendas.
export const maxDuration = 60;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { global: { fetch: (url, opts) => fetch(url, { ...opts, cache: "no-store" }) } }
);

type Item = { id: string; nome: string; gasto: number; leadsMeta?: number; conversas?: number; cliques?: number; acoes?: Record<string, number> };

async function usuario(req: NextRequest) {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await supabase.auth.getUser(jwt);
  return data?.user || null;
}

const erros: string[] = [];

async function nivel(conta: string, token: string, level: "campaign" | "adset" | "ad", since: string, until: string): Promise<Item[] | null> {
  const campos = (level === "campaign" ? "campaign_id,campaign_name" : level === "adset" ? "adset_id,adset_name" : "ad_id,ad_name") + ",spend,actions,clicks,impressions";
  const params = new URLSearchParams({
    level, fields: campos, limit: "500",
    time_range: JSON.stringify({ since, until }),
  });
  const itens: Item[] = [];
  let url: string | null = `https://graph.facebook.com/v21.0/${conta}/insights?${params}`;
  for (let pag = 0; url && pag < 10; pag++) {
    const r: Response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000), cache: "no-store" });
    const j: any = await r.json();
    if (j?.error) { erros.push(`${j.error.code || ""} ${j.error.message || ""}`.trim()); return null; }
    for (const d of j?.data || []) {
      const id = d[`${level}_id`], nome = d[`${level}_name`];
      // Resultados que o Meta conta (leads do pixel/formulário e conversas iniciadas)
      const acoes: Record<string, number> = {};
      for (const a of d.actions || []) acoes[a.action_type] = Number(a.value || 0);
      const leadsMeta = acoes["lead"] ?? acoes["offsite_conversion.fb_pixel_lead"] ?? acoes["onsite_conversion.lead_grouped"] ?? 0;
      const conversas = acoes["onsite_conversion.messaging_conversation_started_7d"] ?? 0;
      itens.push({ id: String(id), nome: String(nome || ""), gasto: Number(d.spend || 0), leadsMeta, conversas, cliques: Number(d.clicks || 0), acoes } as Item);
    }
    url = j?.paging?.next || null;
  }
  return itens;
}

export async function POST(req: NextRequest) {
  if (!(await usuario(req))) return NextResponse.json({ error: "Faça login novamente." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const mes = String(body?.mes || "");
  const agenciaId = String(body?.agencia_id || "");
  if (!/^\d{4}-\d{2}$/.test(mes) || !agenciaId) return NextResponse.json({ error: "mes e agencia_id obrigatórios" }, { status: 400 });

  const [ano, m] = mes.split("-").map(Number);
  const since = `${mes}-01`;
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  const hoje = new Date().toISOString().slice(0, 10);
  const until = [`${mes}-${String(ultimo).padStart(2, "0")}`, hoje].sort()[0];
  if (until < since) return NextResponse.json({ campanhas: [], conjuntos: [], anuncios: [], total: 0 });

  const { data: ag } = await supabase.from("agencias")
    .select("meta_ad_account_id, meta_business_token, meta_token, meta_token_criacao, parent_id").eq("id", agenciaId).single();
  if (!ag?.meta_ad_account_id) return NextResponse.json({ error: "Conta de anúncios não configurada nesta agência", sem_conta: true }, { status: 200 });
  const conta = ag.meta_ad_account_id.startsWith("act_") ? ag.meta_ad_account_id : `act_${ag.meta_ad_account_id}`;

  const [{ data: mae }, { data: cons }] = await Promise.all([
    supabase.from("agencias").select("meta_business_token, meta_token, meta_token_criacao").is("parent_id", null),
    supabase.from("relatorios_conexoes").select("meta_token").not("meta_token", "is", null).order("created_at", { ascending: false }).limit(5),
  ]);
  const toks = Array.from(new Set([
    ag.meta_business_token, ag.meta_token, ag.meta_token_criacao,
    ...(mae || []).flatMap((a: any) => [a.meta_business_token, a.meta_token, a.meta_token_criacao]),
    ...(cons || []).map((c: any) => c.meta_token),
  ].filter(Boolean) as string[]));
  erros.length = 0;

  for (const t of toks) {
    const campanhas = await nivel(conta, t, "campaign", since, until);
    if (!campanhas) continue; // sem acesso com este token: tenta o próximo
    const [conjuntos, anuncios] = await Promise.all([nivel(conta, t, "adset", since, until), nivel(conta, t, "ad", since, until)]);
    const total = campanhas.reduce((s, c) => s + c.gasto, 0);
    // Guarda os nomes para a tela trocar IDs por nome
    const nomes = [...campanhas, ...(conjuntos || []), ...(anuncios || [])].filter(i => i.nome).map(i => ({ id: i.id, nome: i.nome, atualizado_em: new Date().toISOString() }));
    if (nomes.length) await supabase.from("meta_nomes").upsert(nomes);
    return NextResponse.json({ campanhas, conjuntos: conjuntos || [], anuncios: anuncios || [], total, periodo: { since, until } });
  }
  console.error("[investimento] sem acesso", conta, erros);
  return NextResponse.json({ error: "Sem acesso à conta de anúncios com as conexões do Meta salvas", detalhe: Array.from(new Set(erros)).slice(0, 4) }, { status: 200 });
}
