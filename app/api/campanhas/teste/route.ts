import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoDaCliente, contextoConta, criarCampanha, ErroMeta, escolherPerfil, Pedido, Posicionamento } from "@/lib/meta-criacao";

// Teste interno da criação de campanha: monta tudo PAUSADO com [TESTE] no nome e apaga no final.
// Protegido por código de uso único (tabela codigos_teste_internos, gerado só pelo banco, vale 15 minutos).
export const maxDuration = 300;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export async function GET(req: NextRequest) {
  const q = new URL(req.url).searchParams;
  const codigo = q.get("codigo") || "";
  const { data: cod } = await supabase.from("codigos_teste_internos").select("codigo, expira_em, usado").eq("codigo", codigo).maybeSingle();
  if (!codigo || !cod || cod.usado || new Date(cod.expira_em).getTime() < Date.now()) {
    return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  }
  await supabase.from("codigos_teste_internos").update({ usado: true }).eq("codigo", codigo);

  const clienteId = q.get("cliente_id") || "";
  const tipo = q.get("tipo") === "perfil" ? "perfil" : "wpp";
  const publico = q.get("publico") === "quente" ? "quente" : "frio";
  const posicionamento = (["instagram", "facebook", "ambos"].includes(q.get("posicionamento") || "") ? q.get("posicionamento") : "instagram") as Posicionamento;
  const advantage = q.get("advantage") === "1";

  try {
    const { token, act } = await acessoDaCliente(supabase, clienteId);
    // Usa um vídeo que já está na conta (o teste não sobe vídeo)
    const { data: crs } = await supabase.from("criativos").select("*").eq("cliente_id", clienteId).not("meta_videos", "is", null).limit(20);
    const cr = (crs || []).find((c: any) => c.meta_videos?.[act]);
    if (!cr) return NextResponse.json({ ok: false, etapa: "video", error: "Nenhum vídeo já enviado para a conta desta cliente." });

    const ctx = escolherPerfil(await contextoConta(token, act), q.get("page_id"), q.get("ig_id"));
    const pedido: Pedido = {
      tipo, publico, orcamentoDia: 10, idadeMin: 24, idadeMax: 55, raioKm: 10,
      endereco: q.get("endereco"), cidade: q.get("cidade"),
      posicionamento, advantage, teste: true,
      conjuntos: [{ tema: "TESTE", anuncios: [{ criativo: { ...cr, legenda: cr.legenda || "Teste" }, videoId: cr.meta_videos[act], capa: cr.meta_videos[`${act}:capa`] || null }] }],
    };
    const r = await criarCampanha(ctx, pedido);
    return NextResponse.json({ ok: true, apagada: true, pagina: ctx.pageId, instagram: ctx.igId, ig_username: ctx.igUsername, tem_boas_vindas: !!ctx.boasVindas, resultado: r });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e), meta: e instanceof ErroMeta ? e.detalhe || null : null });
  }
}
