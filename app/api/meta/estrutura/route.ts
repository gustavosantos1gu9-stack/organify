import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// Leitura (só leitura) da estrutura das campanhas ativas de uma conta de anúncio:
// campanha → conjuntos (público, otimização, orçamento, posicionamentos) → anúncios (texto, CTA, formato).
// Guarda uma cópia em meta_estrutura_snapshots para análise do padrão de criação; a resposta traz só contagens.
// GET /api/meta/estrutura?relatorio_ids=<id>,<id>
export const maxDuration = 60;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);
const META = "https://graph.facebook.com/v21.0";

const CAMPOS_CAMPANHA = "name,objective,buying_type,bid_strategy,daily_budget,lifetime_budget,special_ad_categories,effective_status,created_time,smart_promotion_type";
const CAMPOS_CONJUNTO = "name,effective_status,created_time,optimization_goal,billing_event,destination_type,bid_strategy,daily_budget,lifetime_budget,promoted_object,attribution_spec,targeting,learning_stage_info,is_dynamic_creative";
const CAMPOS_ANUNCIO = "name,effective_status,created_time,creative{name,object_type,call_to_action_type,body,title,object_story_spec,asset_feed_spec,degrees_of_freedom_spec,video_id,image_url}";

async function get(path: string, token: string) {
  const r = await fetch(`${META}/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j;
}

export async function GET(req: NextRequest) {
  const ids = (new URL(req.url).searchParams.get("relatorio_ids") || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 10);
  const incluirPausadas = new URL(req.url).searchParams.get("pausadas") === "1";
  if (!ids.length) return NextResponse.json({ error: "relatorio_ids obrigatório" }, { status: 400 });
  const { data: rels } = await supabase.from("relatorios").select("id, ad_account_id, meta_token, agencia_id").in("id", ids);
  const agencias = Array.from(new Set((rels || []).map((r: any) => r.agencia_id)));
  const tokens: Record<string, string> = {};
  if (agencias.length) {
    const { data: cons } = await supabase.from("relatorios_conexoes").select("agencia_id, meta_token").in("agencia_id", agencias).order("created_at", { ascending: false });
    (cons || []).forEach((c: any) => { if (!tokens[c.agencia_id] && c.meta_token) tokens[c.agencia_id] = c.meta_token; });
  }

  const resumo: Record<string, unknown> = {};
  await Promise.all((rels || []).map(async (rel: any) => {
    const token = rel.meta_token || tokens[rel.agencia_id];
    const act = String(rel.ad_account_id || "").startsWith("act_") ? rel.ad_account_id : `act_${rel.ad_account_id}`;
    try {
      if (!token || !rel.ad_account_id) throw new Error("sem token ou conta");
      const filtro = encodeURIComponent(JSON.stringify([{ field: "effective_status", operator: "IN", value: incluirPausadas ? ["ACTIVE", "PAUSED"] : ["ACTIVE"] }]));
      const camps = (await get(`${act}/campaigns?fields=${CAMPOS_CAMPANHA},updated_time&filtering=${filtro}&limit=10`, token)).data || [];
      const dados = [];
      for (const c of camps) {
        const conjuntos = (await get(`${c.id}/adsets?fields=${CAMPOS_CONJUNTO}&limit=25`, token)).data || [];
        const anuncios = (await get(`${c.id}/ads?fields=${CAMPOS_ANUNCIO}&limit=40`, token)).data || [];
        dados.push({ ...c, conjuntos, anuncios });
      }
      await supabase.from("meta_estrutura_snapshots").upsert({ relatorio_id: rel.id, dados, erro: null, created_at: new Date().toISOString() }, { onConflict: "relatorio_id" });
      resumo[rel.id] = { campanhas: dados.length, conjuntos: dados.reduce((s, c: any) => s + c.conjuntos.length, 0), anuncios: dados.reduce((s, c: any) => s + c.anuncios.length, 0) };
    } catch (e: any) {
      await supabase.from("meta_estrutura_snapshots").upsert({ relatorio_id: rel.id, dados: null, erro: String(e?.message || e).slice(0, 300), created_at: new Date().toISOString() }, { onConflict: "relatorio_id" });
      resumo[rel.id] = { erro: true };
    }
  }));
  return NextResponse.json({ ok: true, resumo });
}
