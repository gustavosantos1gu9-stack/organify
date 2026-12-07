import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// Liga conversas que chegaram sem rastreio ao formulário que a pessoa preencheu.
// Caso comum: o lead manda a primeira mensagem por um contato @lid (sem telefone);
// o telefone só é descoberto depois, quando o rastreio já tinha ficado como "Não Rastreada".
// Aqui, com o telefone já conhecido, procura o envio de formulário do mesmo número e aplica o rastreio.
// Não envia mensagens e não mexe em conversas que já têm origem real.

export const maxDuration = 60;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { global: { fetch: (url, opts) => fetch(url, { ...opts, cache: "no-store" }) } } // sem cache do Next: sempre dado atual
);

const DIA = 86400000;

export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const dias = Math.min(Number(new URL(req.url).searchParams.get("dias") || 7), 60);
  const desde = new Date(Date.now() - dias * DIA).toISOString();

  const { data: convs } = await supabase.from("conversas")
    .select("id, agencia_id, contato_numero, origem, utm_campaign, utm_term, fbclid, created_at")
    .gte("created_at", desde)
    .or('origem.is.null,origem.eq."Não Rastreada",and(origem.eq."Formulário Meta",utm_term.is.null)')
    .limit(500);

  const ligadas: string[] = [];
  for (const c of convs || []) {
    const num = String(c.contato_numero || "").replace(/\D/g, "");
    if (!num.startsWith("55") || num.length < 12 || num.length > 13) continue; // ainda sem telefone real
    const fim8 = num.slice(-8);
    const criada = new Date(c.created_at).getTime();
    const { data: pend } = await supabase.from("rastreamentos_pendentes")
      .select("id, utm_source, utm_medium, utm_campaign, utm_content, utm_term, fbclid, origem, agencia_id, created_at")
      .like("wa_numero", `%${fim8}`)
      .gte("created_at", new Date(criada - 7 * DIA).toISOString())
      .lte("created_at", new Date(criada + DIA).toISOString())
      .like("origem", "Formulário%")
      .order("created_at", { ascending: false })
      .limit(3);
    const p = (pend || []).find(x => !x.agencia_id || x.agencia_id === c.agencia_id);
    if (!p) continue;

    const { error } = await supabase.from("conversas").update({
      origem: p.origem,
      utm_source: p.utm_source,
      utm_medium: p.utm_medium,
      utm_campaign: p.utm_campaign,
      utm_content: p.utm_content,
      utm_term: p.utm_term,
      ...(c.fbclid ? {} : { fbclid: p.fbclid }),
    }).eq("id", c.id);
    if (error) { console.error("[reconciliar-rastreio]", c.id, error.message); continue; }
    await supabase.from("rastreamentos_pendentes").update({ usado_em: new Date().toISOString(), conversa_id: c.id }).eq("id", p.id);
    ligadas.push(c.id);
  }

  if (ligadas.length) console.log(`[reconciliar-rastreio] ${ligadas.length} conversas ligadas ao formulário`);
  return NextResponse.json({ ok: true, verificadas: convs?.length || 0, ligadas: ligadas.length });
}
