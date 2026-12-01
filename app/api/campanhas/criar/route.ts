import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoDaCliente, capaDoVideo, contextoConta, Contexto, criarCampanha, ErroMeta, escolherPerfil, estimarRaio, Pedido, Posicionamento, subirVideo } from "@/lib/meta-criacao";

// Criação de campanha no padrão Salx, em 3 passos chamados pela ficha da cliente:
//  acao "contexto" → lê o modelo da conta (página, Instagram, endereço)
//  acao "video"    → sobe 1 vídeo do Drive para a conta (um por chamada, por causa do tempo)
//  acao "criar"    → cria campanha + conjuntos + anúncios, tudo PAUSADO
export const maxDuration = 300;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

async function nomeConexao(agenciaId: string | null) {
  if (!agenciaId) return null;
  const { data } = await supabase.from("relatorios_conexoes").select("meta_nome").eq("agencia_id", agenciaId).not("meta_token", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data?.meta_nome || null;
}

async function usuario(req: NextRequest) {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await supabase.auth.getUser(jwt);
  return data?.user || null;
}

export async function POST(req: NextRequest) {
  const user = await usuario(req);
  if (!user) return NextResponse.json({ error: "Faça login novamente." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const { acao, cliente_id } = body;
  if (!cliente_id) return NextResponse.json({ error: "cliente_id obrigatório" }, { status: 400 });

  try {
    const { cliente, token, act } = await acessoDaCliente(supabase, cliente_id);

    if (acao === "contexto") {
      const ctx = await contextoConta(token, act);
      return NextResponse.json({
        conta: act, pagina: ctx.pageId, instagram: ctx.igUsername, modelo: ctx.modelo,
        endereco: ctx.local?.address_string || ctx.local?.name || null,
        raio_modelo_km: ctx.local ? Math.round((ctx.local.distance_unit === "mile" ? Number(ctx.local.radius) * 1.609 : Number(ctx.local.radius)) || 0) : null,
        tem_boas_vindas: !!ctx.boasVindas,
        tem_instagram: !!ctx.igId,
        conectado_por: await nomeConexao(cliente.agencia_id),
        opcoes: (ctx.opcoes || []).map(o => ({ page_id: o.pageId, page_nome: o.pageNome, ig_id: o.igId, ig_username: o.igUsername, usado: o.usadoNosAnuncios })),
        padrao: { page_id: ctx.pageId, ig_id: ctx.igId },
      });
    }

    if (acao === "estimar") {
      const ctx = await contextoConta(token, act);
      const r = await estimarRaio(ctx, {
        ehWpp: body.tipo !== "perfil",
        idadeMin: Math.max(18, Number(body.idade_min) || 24), idadeMax: Math.min(65, Number(body.idade_max) || 55),
        local: { endereco: body.endereco || null, cidade: body.cidade || null },
        posicionamento: (["instagram", "facebook", "ambos"].includes(body.posicionamento) ? body.posicionamento : "instagram") as Posicionamento,
        advantage: !!body.advantage,
      });
      return NextResponse.json(r);
    }

    if (acao === "video") {
      const { data: cr } = await supabase.from("criativos").select("*").eq("id", body.criativo_id).eq("cliente_id", cliente_id).maybeSingle();
      if (!cr) return NextResponse.json({ error: "Criativo não encontrado" }, { status: 404 });
      const { data: mae } = await supabase.from("agencias").select("id").is("parent_id", null).limit(1).single();
      // Envio do vídeo só precisa da conta e do acesso (não carrega o modelo da conta)
      const ctx = { token, act } as Contexto;
      const videoId = await subirVideo(supabase, mae!.id, ctx, cr);
      const capa = await capaDoVideo(ctx, videoId, null, 6);
      const { data: atual } = await supabase.from("criativos").select("meta_videos").eq("id", cr.id).single();
      await supabase.from("criativos").update({ meta_videos: { ...(atual?.meta_videos || {}), [act]: videoId, ...(capa ? { [`${act}:capa`]: capa } : {}) } }).eq("id", cr.id);
      return NextResponse.json({ ok: true, video_id: videoId, capa: !!capa });
    }

    if (acao === "criar") {
      const conjuntosIn: { tema: string; criativo_ids: string[] }[] = body.conjuntos || [];
      const ids = conjuntosIn.flatMap(c => c.criativo_ids);
      if (!conjuntosIn.length || !ids.length) return NextResponse.json({ error: "Escolha pelo menos um conjunto com vídeos." }, { status: 400 });
      const { data: crs } = await supabase.from("criativos").select("*").in("id", ids).eq("cliente_id", cliente_id);
      const porId = new Map((crs || []).map(c => [c.id, c]));
      const faltando = ids.filter(id => !porId.get(id)?.meta_videos?.[act]);
      if (faltando.length) return NextResponse.json({ error: "Alguns vídeos ainda não foram enviados para a conta." }, { status: 400 });
      const semLegenda = ids.filter(id => !String(porId.get(id)?.legenda || "").trim());
      if (semLegenda.length) return NextResponse.json({ error: "Todos os vídeos precisam de legenda." }, { status: 400 });

      const pedido: Pedido = {
        tipo: body.tipo === "perfil" ? "perfil" : "wpp",
        publico: body.publico === "quente" ? "quente" : "frio",
        orcamentoDia: Math.max(6, Number(body.orcamento_dia) || 10),
        idadeMin: Math.max(18, Number(body.idade_min) || 24),
        idadeMax: Math.min(65, Number(body.idade_max) || 55),
        raioKm: Math.min(20, Math.max(1, Number(body.raio_km) || 5)),
        endereco: body.endereco || null,
        cidade: body.cidade || null,
        posicionamento: (["instagram", "facebook", "ambos"].includes(body.posicionamento) ? body.posicionamento : "instagram") as Posicionamento,
        advantage: !!body.advantage,
        conjuntos: conjuntosIn.map(c => ({
          tema: c.tema || "GERAL",
          anuncios: c.criativo_ids.map(id => { const cr = porId.get(id)!; return { criativo: cr, videoId: cr.meta_videos[act], capa: cr.meta_videos[`${act}:capa`] || null }; }),
        })),
      };
      const { data: reg } = await supabase.from("campanhas_criadas").insert({
        agencia_id: cliente.agencia_id, cliente_id, tipo: `${pedido.tipo}-${pedido.publico}`, status: "criando",
        detalhes: { pedido: { ...pedido, conjuntos: conjuntosIn } }, criado_por: user.email,
      }).select("id").single();
      try {
        const ctx = escolherPerfil(await contextoConta(token, act), body.page_id || null, body.ig_id || null);
        const r = await criarCampanha(ctx, pedido);
        await supabase.from("campanhas_criadas").update({ status: "pausada", nome: r.nomeCampanha, meta_campaign_id: r.campanhaId, detalhes: { pedido: { ...pedido, conjuntos: conjuntosIn }, resultado: r } }).eq("id", reg!.id);
        return NextResponse.json({ ok: true, ...r, link: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${act.replace("act_", "")}&selected_campaign_ids=${r.campanhaId}` });
      } catch (e: any) {
        await supabase.from("campanhas_criadas").update({ status: "erro", erro: String(e?.message || e).slice(0, 500), detalhes: { pedido: { ...pedido, conjuntos: conjuntosIn }, meta: e?.detalhe || null } }).eq("id", reg!.id);
        throw e;
      }
    }

    return NextResponse.json({ error: "ação inválida" }, { status: 400 });
  } catch (e: any) {
    console.error("[campanhas/criar]", acao, e?.message, e?.detalhe ? JSON.stringify(e.detalhe).slice(0, 400) : "");
    const msg = e instanceof ErroMeta ? e.message : e?.codigo === "SEM_DRIVE" || e?.tokenExpirado ? "Conecte o Google Drive (botão na aba Criativos)." : (e?.message || "Falha na criação");
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
