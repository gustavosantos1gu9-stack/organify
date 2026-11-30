import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { horariosMinhaAgenda, servicosMinhaAgenda } from "@/lib/minhaagenda";

// Conferência (só leitura): mostra os serviços do link do MinhaAgenda e os horários livres
// dos próximos dias de atendimento, como a Secretária IA vai enxergar.
// GET /api/minhaagenda/conferir?agencia_id=<id>
export const maxDuration = 60;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export async function GET(req: NextRequest) {
  const agenciaId = new URL(req.url).searchParams.get("agencia_id");
  if (!agenciaId) return NextResponse.json({ error: "agencia_id obrigatório" }, { status: 400 });
  const { data: ag } = await supabase.from("agencias").select("minhaagenda_slug, servicos_agenda, reuniao_dias_semana").eq("id", agenciaId).maybeSingle();
  if (!ag?.minhaagenda_slug) return NextResponse.json({ error: "Agência sem link do MinhaAgenda" }, { status: 404 });

  let servicosPlat: { nome: string; duracao_minutos: number }[] = [];
  try { const raw = (ag as any).servicos_agenda; servicosPlat = (typeof raw === "string" ? JSON.parse(raw) : raw) || []; } catch {}
  const dias: number[] = ag.reuniao_dias_semana || [1, 2, 3, 4, 5];
  const datas: string[] = [];
  const hoje = new Date(Date.now() - 3 * 3600e3);
  for (let i = 1; datas.length < 6 && i <= 21; i++) {
    const d = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate() + i));
    if (dias.includes(d.getUTCDay())) datas.push(d.toISOString().slice(0, 10));
  }
  try {
    const servicosLink = await servicosMinhaAgenda(supabase, agenciaId, ag.minhaagenda_slug);
    const porServico: Record<string, unknown> = {};
    for (const s of servicosPlat) {
      try { porServico[s.nome] = await horariosMinhaAgenda(supabase, agenciaId, ag.minhaagenda_slug, s.nome, datas); }
      catch (e: any) { porServico[s.nome] = { erro: e?.message }; }
    }
    return NextResponse.json({ slug: ag.minhaagenda_slug, servicos_no_link: servicosLink, datas, horarios: porServico });
  } catch (e: any) {
    return NextResponse.json({ erro: e?.message || "falhou" }, { status: 502 });
  }
}
