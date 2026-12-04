import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// Diagnóstico temporário (somente leitura): reproduz a busca do cron ia-retomar.
// Protegido por código de uso único (codigos_teste_internos).
export const dynamic = "force-dynamic";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { global: { fetch: (url, opts) => fetch(url, { ...opts, cache: "no-store" }) } }
);

export async function GET(req: NextRequest) {
  const codigo = new URL(req.url).searchParams.get("codigo") || "";
  const { data: cod } = await supabase.from("codigos_teste_internos").select("usado, expira_em").eq("codigo", codigo).maybeSingle();
  if (!codigo || !cod || cod.usado || new Date(cod.expira_em).getTime() < Date.now()) {
    return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  }
  await supabase.from("codigos_teste_internos").update({ usado: true }).eq("codigo", codigo);

  const filtrada = await supabase.from("agencias")
    .select("id, nome, openai_horario_inicio, openai_horario_fim, ia_delay_conversa_ativa_segundos")
    .eq("openai_ativo", true).not("openai_horario_inicio", "is", null).not("openai_horario_fim", "is", null);
  const semFiltro = await supabase.from("agencias").select("nome, openai_ativo, openai_horario_inicio, openai_horario_fim")
    .in("nome", ["Katy", "Marcieli Giaretta"]);
  const nomes = (r: any) => r.error ? `erro: ${r.error.message}` : (r.data || []).map((a: any) => a.nome);
  const soAtivo = await supabase.from("agencias").select("nome").eq("openai_ativo", true);
  const soInicio = await supabase.from("agencias").select("nome").not("openai_horario_inicio", "is", null);
  const soFim = await supabase.from("agencias").select("nome").not("openai_horario_fim", "is", null);
  const marcieli = await supabase.from("agencias").select("*").eq("id", "57c77b64-51c4-495e-b47b-191f2bcbf8f9").maybeSingle();
  const camposIA = marcieli.data ? Object.fromEntries(Object.entries(marcieli.data).filter(([k]) => /^openai_(ativo|horario)|^ia_/.test(k))) : null;
  const host = (() => { try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").host; } catch { return null; } })();
  return NextResponse.json({ soAtivo: nomes(soAtivo), soInicio: nomes(soInicio), soFim: nomes(soFim), camposIA, host, filtrada: { erro: filtrada.error?.message || null, linhas: filtrada.data }, semFiltro: { erro: semFiltro.error?.message || null, linhas: semFiltro.data } });
}
