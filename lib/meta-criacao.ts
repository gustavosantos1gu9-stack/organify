// Criação de campanhas no padrão Salx (sempre PAUSADAS).
// Página, Instagram, mensagem de boas-vindas e endereço vêm do último anúncio de WhatsApp da própria conta
// (o "modelo da conta"); sem anúncio anterior, usa a página/Instagram ligados à conta e o endereço informado.
import { SupabaseClient } from "@supabase/supabase-js";
import { baixarTrecho, tokenDrive } from "@/lib/google-drive";

const META = "https://graph.facebook.com/v21.0";

export const INTERESSES_BASE = [
  { id: "6003110046272", name: "Estética (filosofia)" },
  { id: "664130153728886", name: "Cuidados com a pele (cosméticos)" },
  { id: "6003135449040", name: "Cuidado pessoal (artigos de higiene)" },
];

export type OpcaoPerfil = { pageId: string; pageNome: string | null; igId: string | null; igUsername: string | null; usadoNosAnuncios: boolean };

export type Contexto = {
  token: string; act: string; pageId: string; igId: string | null; igUsername: string | null;
  boasVindas: string | null; dof: any | null; local: any | null; modelo: boolean;
  opcoes?: OpcaoPerfil[];
};

/** Aplica a página/Instagram escolhidos na tela (precisa ser uma das opções da própria conta). */
export function escolherPerfil(ctx: Contexto, pageId?: string | null, igId?: string | null): Contexto {
  if (!pageId && !igId) return ctx;
  const op = (ctx.opcoes || []).find(o => (pageId ? o.pageId === pageId : true) && (igId ? o.igId === igId : true));
  if (!op) throw new ErroMeta("A página/Instagram escolhidos não estão disponíveis nesta conta de anúncio.");
  return { ...ctx, pageId: op.pageId, igId: op.igId, igUsername: op.igUsername || (op.igId === ctx.igId ? ctx.igUsername : null) };
}

export class ErroMeta extends Error {
  constructor(msg: string, public detalhe?: any) { super(msg); }
}

async function get(path: string, token: string, ms = 45000) {
  const r = await fetch(`${META}/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(ms) }).catch((e: any) => {
    throw new ErroMeta(e?.name === "TimeoutError" || /aborted/i.test(e?.message || "") ? "O Meta demorou demais para responder. Tente de novo em instantes." : (e?.message || "Falha ao falar com o Meta"));
  });
  const j = await r.json();
  if (j.error) throw new ErroMeta(traduzir(j.error), j.error);
  return j;
}

async function post(path: string, token: string, campos: Record<string, unknown>) {
  try {
    return await postUmaVez(path, token, campos);
  } catch (e) {
    // Limite de chamadas: espera um pouco e tenta mais uma vez antes de desistir
    if (e instanceof ErroMeta && ehLimite(e.detalhe)) {
      await new Promise(r => setTimeout(r, 20000));
      return await postUmaVez(path, token, campos);
    }
    throw e;
  }
}

async function postUmaVez(path: string, token: string, campos: Record<string, unknown>) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(campos)) if (v !== undefined && v !== null) body.set(k, typeof v === "string" ? v : JSON.stringify(v));
  const r = await fetch(`${META}/${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString(), signal: AbortSignal.timeout(60000) }).catch((e: any) => {
    throw new ErroMeta(/aborted|timeout/i.test(e?.message || e?.name || "") ? "O Meta demorou demais para responder. Tente de novo em instantes." : (e?.message || "Falha ao falar com o Meta"));
  });
  const j = await r.json();
  if (j.error) throw new ErroMeta(traduzir(j.error), j.error);
  return j;
}

/** Erros de limite de chamadas do Meta (usuário, app ou conta de anúncio). */
function ehLimite(e: any): boolean {
  const c = Number(e?.code);
  return c === 4 || c === 17 || c === 32 || c === 613 || (c >= 80000 && c <= 80014);
}

function traduzir(e: any): string {
  const m = e?.error_user_msg || e?.error_user_title || e?.message || "Erro no Meta";
  if (e?.code === 190) return "O acesso ao Facebook expirou. Reconecte o Meta em Integrações.";
  if (e?.code === 200 || e?.code === 10) return `Sem permissão no Meta para isso: ${m}`;
  if (ehLimite(e)) return "O Meta pediu uma pausa por excesso de chamadas nesta conta de anúncio. Espere uns 10 minutos e tente de novo.";
  return m;
}

/** Token e conta de anúncio da cliente (pelo relatório vinculado na Carteira). */
export async function acessoDaCliente(supabase: SupabaseClient, clienteId: string) {
  const { data: cli } = await supabase.from("controle_clientes").select("id, nome, relatorio_id, agencia_id").eq("id", clienteId).maybeSingle();
  if (!cli?.relatorio_id) throw new ErroMeta("Esta cliente não tem relatório vinculado na Carteira (é de lá que vem a conta de anúncio).");
  const { data: rel } = await supabase.from("relatorios").select("ad_account_id, meta_token, agencia_id").eq("id", cli.relatorio_id).maybeSingle();
  if (!rel?.ad_account_id) throw new ErroMeta("O relatório da cliente não tem conta de anúncio.");
  // Campanhas são criadas pelo app "Salx Campanhas" (publicado): o Meta recusa anúncios criados por app em desenvolvimento
  const ids = Array.from(new Set([rel.agencia_id, cli.agencia_id].filter(Boolean)));
  const { data: ags } = await supabase.from("agencias").select("id, meta_token_criacao, meta_nome_criacao").in("id", ids);
  const ag = ids.map(i => (ags || []).find((a: any) => a.id === i)).find((a: any) => a?.meta_token_criacao) as any;
  const token = (ag?.meta_token_criacao as string | null) || null;
  if (!token) throw new ErroMeta("Falta conectar o Facebook para criar campanhas. Vá em Configurações → Integrações → \"Conectar Facebook (Criar campanhas)\".");
  const act = String(rel.ad_account_id).startsWith("act_") ? String(rel.ad_account_id) : `act_${rel.ad_account_id}`;
  return { cliente: cli, token, act, conectadoPor: (ag?.meta_nome_criacao as string | null) || null };
}

/** Lê o "modelo da conta": último anúncio de WhatsApp (página, Instagram, boas-vindas, endereço). */
export async function contextoConta(token: string, act: string): Promise<Contexto> {
  const filtro = encodeURIComponent(JSON.stringify([{ field: "ad.effective_status", operator: "IN", value: ["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED"] }]));
  const ads = (await get(`${act}/ads?fields=created_time,creative{object_story_spec,degrees_of_freedom_spec,instagram_user_id,effective_instagram_media_id},adset{targeting,promoted_object}&filtering=${filtro}&limit=15`, token)).data || [];
  for (const a of ads) if (a.creative?.instagram_user_id && a.creative.object_story_spec && !a.creative.object_story_spec.instagram_user_id) a.creative.object_story_spec.instagram_user_id = a.creative.instagram_user_id;
  ads.sort((a: any, b: any) => String(b.created_time).localeCompare(String(a.created_time)));
  const wpp = ads.find((a: any) => a.creative?.object_story_spec?.video_data?.call_to_action?.type === "WHATSAPP_MESSAGE"
    || a.creative?.object_story_spec?.link_data?.call_to_action?.type === "WHATSAPP_MESSAGE");
  const qualquer = wpp || ads.find((a: any) => a.creative?.object_story_spec?.page_id);

  let pageId: string | null = qualquer?.creative?.object_story_spec?.page_id || qualquer?.adset?.promoted_object?.page_id || null;
  let igId: string | null = qualquer?.creative?.object_story_spec?.instagram_user_id
    || qualquer?.creative?.object_story_spec?.instagram_actor_id
    || ads.map((a: any) => a.creative?.object_story_spec?.instagram_user_id || a.creative?.object_story_spec?.instagram_actor_id).find(Boolean)
    || null;
  if (!pageId) {
    const pages = (await get(`${act}/promote_pages?fields=id,name,instagram_business_account&limit=5`, token)).data || [];
    pageId = pages[0]?.id || null;
    igId = igId || pages[0]?.instagram_business_account?.id || null;
  }
  if (!pageId) throw new ErroMeta("Não encontrei a página do Facebook ligada a esta conta de anúncio.");
  // Outros lugares onde o Meta guarda o Instagram da conta/página
  if (!igId) {
    try { igId = (await get(`${act}/instagram_accounts?fields=id,username&limit=5`, token)).data?.[0]?.id || null; } catch { /* segue */ }
  }
  if (!igId) {
    try {
      const p = await get(`${pageId}?fields=instagram_business_account,connected_instagram_account`, token);
      igId = p.instagram_business_account?.id || p.connected_instagram_account?.id || null;
    } catch { /* sem IG */ }
  }
  if (!igId) {
    try { igId = (await get(`${pageId}/instagram_accounts?fields=id&limit=5`, token)).data?.[0]?.id || null; } catch { /* sem IG */ }
  }
  let igUsername: string | null = null;
  // @ do Instagram: do link "Ver perfil" de um anúncio de acessar perfil (não exige permissão extra)
  for (const a of ads) {
    const link = a.creative?.object_story_spec?.video_data?.call_to_action?.value?.link || a.creative?.object_story_spec?.link_data?.call_to_action?.value?.link || "";
    const m = /instagram\.com\/([A-Za-z0-9._]+)/i.exec(link);
    if (m) { igUsername = m[1]; break; }
  }
  if (igId && !igUsername) { try { igUsername = (await get(`${igId}?fields=username`, token)).username || null; } catch { /* sem permissão para ler o @ */ } }
  if (igId && !igUsername) { try { igUsername = (await get(`${act}/instagram_accounts?fields=id,username&limit=10`, token)).data?.find((x: any) => x.id === igId)?.username || null; } catch { /* segue */ } }

  const spec = wpp?.creative?.object_story_spec;
  const boasVindas = spec?.video_data?.page_welcome_message || spec?.link_data?.page_welcome_message || null;
  const local = wpp?.adset?.targeting?.geo_locations?.custom_locations?.[0] || null;

  // Opções de página/Instagram para escolher na tela: as usadas nos anúncios da conta + as páginas que a conta pode anunciar
  const opcoes: OpcaoPerfil[] = [];
  const add = (o: OpcaoPerfil) => {
    const ja = opcoes.find(x => x.pageId === o.pageId && (x.igId || null) === (o.igId || null));
    if (ja) { ja.usadoNosAnuncios = ja.usadoNosAnuncios || o.usadoNosAnuncios; ja.pageNome = ja.pageNome || o.pageNome; ja.igUsername = ja.igUsername || o.igUsername; }
    else opcoes.push(o);
  };
  add({ pageId, pageNome: null, igId, igUsername, usadoNosAnuncios: !!qualquer });
  for (const a of ads) {
    const s = a.creative?.object_story_spec;
    if (s?.page_id) add({ pageId: s.page_id, pageNome: null, igId: s.instagram_user_id || s.instagram_actor_id || null, igUsername: null, usadoNosAnuncios: true });
  }
  try {
    const pages = (await get(`${act}/promote_pages?fields=id,name,instagram_business_account{id,username}&limit=25`, token)).data || [];
    for (const p of pages) add({ pageId: p.id, pageNome: p.name || null, igId: p.instagram_business_account?.id || null, igUsername: p.instagram_business_account?.username || null, usadoNosAnuncios: false });
    for (const o of opcoes) if (!o.pageNome) o.pageNome = pages.find((p: any) => p.id === o.pageId)?.name || null;
  } catch { /* sem lista de páginas: fica com as dos anúncios */ }
  return { token, act, pageId, igId, igUsername, boasVindas, dof: wpp?.creative?.degrees_of_freedom_spec || null, local, modelo: !!wpp, opcoes };
}

/** Sobe um vídeo do Drive para a conta de anúncio (em partes) e devolve o ID do vídeo no Meta. */
export async function subirVideo(supabase: SupabaseClient, agenciaMaeId: string, ctx: Contexto, criativo: any): Promise<string> {
  const ja = criativo.meta_videos?.[ctx.act];
  if (ja) return ja;
  if (!String(criativo.mime || "").startsWith("video/")) throw new ErroMeta(`"${criativo.nome}" não é vídeo.`);
  const tamanho = Number(criativo.tamanho) || 0;
  if (!tamanho) throw new ErroMeta(`Não sei o tamanho de "${criativo.nome}". Sincronize a pasta de novo.`);
  const gtoken = await tokenDrive(supabase, agenciaMaeId);

  const ini = await post(`${ctx.act}/advideos`, ctx.token, { upload_phase: "start", file_size: String(tamanho) });
  const sessao = ini.upload_session_id;
  let inicio = Number(ini.start_offset), fim = Number(ini.end_offset);
  while (inicio < fim) {
    const pedaco = await baixarTrecho(gtoken, criativo.drive_file_id, inicio, fim - 1);
    const fd = new FormData();
    fd.set("upload_phase", "transfer");
    fd.set("upload_session_id", sessao);
    fd.set("start_offset", String(inicio));
    fd.set("video_file_chunk", new Blob([pedaco]), criativo.nome || "video.mp4");
    const r = await fetch(`${META}/${ctx.act}/advideos`, { method: "POST", headers: { Authorization: `Bearer ${ctx.token}` }, body: fd, signal: AbortSignal.timeout(180000) })
      .catch((e: any) => { throw new ErroMeta(/aborted|timeout/i.test(e?.message || e?.name || "") ? `O envio de "${criativo.nome}" para o Meta demorou demais. Tente de novo.` : (e?.message || "Falha no envio do vídeo")); });
    const j = await r.json();
    if (j.error) throw new ErroMeta(traduzir(j.error), j.error);
    inicio = Number(j.start_offset); fim = Number(j.end_offset);
  }
  await post(`${ctx.act}/advideos`, ctx.token, { upload_phase: "finish", upload_session_id: sessao, title: (criativo.nome || "video").replace(/\.[^.]+$/, "") });
  const videoId = String(ini.video_id);
  await supabase.from("criativos").update({ meta_videos: { ...(criativo.meta_videos || {}), [ctx.act]: videoId }, updated_at: new Date().toISOString() }).eq("id", criativo.id);
  return videoId;
}

/** Capa do vídeo (o Meta exige uma imagem no anúncio de vídeo). Espera o processamento por até tentativas×5s. */
export async function capaDoVideo(ctx: Contexto, videoId: string, reserva: string | null, tentativas = 8): Promise<string | null> {
  for (let i = 0; i < tentativas; i++) {
    if (i) await new Promise(r => setTimeout(r, 5000));
    try {
      const v = await get(`${videoId}?fields=status,thumbnails{uri,is_preferred}`, ctx.token, 15000);
      const th = v.thumbnails?.data || [];
      const uri = (th.find((t: any) => t.is_preferred) || th[0])?.uri;
      if (uri) return uri;
    } catch { /* processando */ }
  }
  return reserva;
}

/** Públicos quentes da conta: reaproveita os existentes (ENGAJOU/365/PQ/VV); se não houver, cria o ENGAJOU 365D do Instagram. */
export async function publicosQuentes(ctx: Contexto): Promise<{ id: string; name: string }[]> {
  const lista = (await get(`${ctx.act}/customaudiences?fields=id,name,subtype&limit=200`, ctx.token)).data || [];
  const quentes = lista.filter((a: any) => /engajou|365|\bpq\b|pq |vv /i.test(a.name || ""));
  if (quentes.length) return quentes.slice(0, 6).map((a: any) => ({ id: a.id, name: a.name }));
  if (!ctx.igId) throw new ErroMeta("A conta não tem público quente e não achei o Instagram para criar o ENGAJOU 365D.");
  const criado = await post(`${ctx.act}/customaudiences`, ctx.token, {
    name: "ENGAJOU 365D",
    prefill: true,
    rule: {
      inclusions: {
        operator: "or",
        rules: [{ event_sources: [{ id: ctx.igId, type: "ig_business" }], retention_seconds: 31536000, filter: { operator: "and", filters: [{ field: "event", operator: "eq", value: "ig_business_profile_all" }] } }],
      },
    },
  });
  return [{ id: criado.id, name: "ENGAJOU 365D" }];
}

export type Posicionamento = "instagram" | "facebook" | "ambos";
export type Local = { endereco?: string | null; cidade?: string | null };

export type Pedido = {
  tipo: "wpp" | "perfil";
  publico: "frio" | "quente";
  orcamentoDia: number; // R$ por conjunto
  idadeMin: number; idadeMax: number; raioKm: number;
  endereco?: string | null; cidade?: string | null;
  posicionamento: Posicionamento; advantage: boolean;
  conjuntos: { tema: string; anuncios: { criativo: any; videoId: string; capa: string | null }[] }[];
  /** Teste interno: cria tudo pausado com [TESTE] no nome e apaga no final */
  teste?: boolean;
};

/** Ponto central: endereço/cidade informados ou o endereço do último anúncio da conta. */
export function localCentral(ctx: Contexto, l: Local, raioKm: number): any {
  const end = [l.endereco, l.cidade].map(s => (s || "").trim()).filter(Boolean).join(", ");
  if (end) return { address_string: end, radius: raioKm, distance_unit: "kilometer", country: "BR" };
  if (ctx.local) {
    const { latitude, longitude, name, address_string } = ctx.local;
    return latitude && longitude
      ? { latitude, longitude, name: name || address_string, radius: raioKm, distance_unit: "kilometer" }
      : { address_string, radius: raioKm, distance_unit: "kilometer", country: "BR" };
  }
  throw new ErroMeta("Informe o endereço e a cidade da clínica (a conta não tem anúncio anterior para copiar o endereço).");
}

/** Segmentação no padrão Salx (mulheres, idade, local, interesses ou público quente, posicionamento, Advantage+). */
export function montarSegmentacao(o: {
  ehWpp: boolean; publico: "frio" | "quente"; idadeMin: number; idadeMax: number; local: any;
  quentes?: { id: string }[]; posicionamento: Posicionamento; advantage: boolean;
}): any {
  const ig = o.posicionamento !== "facebook" || !o.ehWpp; // acessar perfil é sempre Instagram
  const fb = o.ehWpp && o.posicionamento !== "instagram";
  return {
    // Advantage+ ligado: idade vira sugestão (o Meta exige 18–65 nos controles)
    ...(o.advantage ? { age_min: 18, age_max: 65, age_range: [o.idadeMin, o.idadeMax] } : { age_min: o.idadeMin, age_max: o.idadeMax }),
    genders: [2],
    geo_locations: { custom_locations: [o.local], location_types: ["home", "recent"] },
    ...(o.publico === "quente" ? { custom_audiences: (o.quentes || []).map(q => ({ id: q.id })) } : { flexible_spec: [{ interests: INTERESSES_BASE }] }),
    publisher_platforms: [...(ig ? ["instagram"] : []), ...(fb ? ["facebook"] : [])],
    // Explorar fica de fora: nesta versão da API o Meta recusa "explore" e "explore_home" exige "explore"
    ...(ig ? { instagram_positions: ["stream", "story", "reels"] } : {}),
    ...(fb ? { facebook_positions: ["feed", "story", "facebook_reels"] } : {}),
    device_platforms: ["mobile"],
    targeting_automation: { advantage_audience: o.advantage ? 1 : 0 },
  };
}

const RAIOS = [3, 5, 7, 10, 12, 15, 20];
const FAIXAS = [100000, 80000, 60000, 40000];

/**
 * Raio pelo tamanho do público FRIO: o menor raio (até 20 km) que chega em 100 mil pessoas;
 * em cidade pequena, o menor que chega em 80 mil, 60 mil ou 40 mil. Se nem 20 km chega em 40 mil, usa 20 km e avisa.
 */
export async function estimarRaio(ctx: Contexto, o: { ehWpp: boolean; idadeMin: number; idadeMax: number; local: Local; posicionamento: Posicionamento; advantage: boolean }) {
  // Todos os raios em paralelo (cada estimativa do Meta leva alguns segundos)
  const tabela: { raio: number; alcance: number }[] = await Promise.all(RAIOS.map(async raio => {
    const seg = montarSegmentacao({ ehWpp: o.ehWpp, publico: "frio", idadeMin: o.idadeMin, idadeMax: o.idadeMax, local: localCentral(ctx, o.local, raio), posicionamento: o.posicionamento, advantage: o.advantage });
    const r = await get(`${ctx.act}/reachestimate?targeting_spec=${encodeURIComponent(JSON.stringify(seg))}`, ctx.token, 60000);
    const d = Array.isArray(r.data) ? r.data[0] : (r.data || r);
    const alcance = Math.round(((Number(d?.users_lower_bound) || 0) + (Number(d?.users_upper_bound) || Number(d?.users) || 0)) / 2) || Number(d?.users) || 0;
    return { raio, alcance };
  }));
  for (const alvo of FAIXAS) {
    const ok = tabela.find(t => t.alcance >= alvo);
    if (ok) return { raio: ok.raio, alcance: ok.alcance, faixa: alvo, aviso: alvo < FAIXAS[0] ? `Cidade menor: ${ok.raio} km chega em ~${Math.round(ok.alcance / 1000)} mil (não alcança 100 mil até 20 km).` : null, tabela };
  }
  const ult = tabela[tabela.length - 1];
  return { raio: ult.raio, alcance: ult.alcance, faixa: 0, aviso: `Público pequeno: com ${ult.raio} km o alcance é ~${Math.round(ult.alcance / 1000)} mil. Considere abrir a idade ou ligar o Advantage+.`, tabela };
}

/** Conjunto de "acessar perfil" mais recente da conta (para duplicar), ou null. */
async function conjuntoModeloPerfil(ctx: Contexto): Promise<string | null> {
  const lista = (await get(`${ctx.act}/adsets?fields=id,destination_type,optimization_goal,created_time&limit=100`, ctx.token)).data || [];
  const perfil = lista
    .filter((s: any) => s.destination_type === "INSTAGRAM_PROFILE" || s.optimization_goal === "PROFILE_VISIT")
    .sort((a: any, b: any) => String(b.created_time).localeCompare(String(a.created_time)));
  return perfil[0]?.id || null;
}

/** Apaga a campanha (com conjuntos e anúncios) e os criativos soltos que foram criados. */
async function apagarTudo(token: string, campanhaId: string, criativos: string[]) {
  const del = (id: string) => fetch(`${META}/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) }).catch(() => {});
  await del(campanhaId);
  await Promise.all(criativos.map(del));
}

/**
 * Recursos do Advantage+ criativo, um a um (o pacote "standard_enhancements" foi descontinuado pelo Meta).
 * Padrão Salx: tudo desligado. Se o anúncio modelo da conta tiver algum recurso individual, respeita o que estava nele.
 */
const RECURSOS_CRIATIVO = ["image_touchups", "inline_comment", "text_optimizations", "adapt_to_placement", "description_automation"];
export function recursosCriativo(dofModelo: any): any {
  const modelo = dofModelo?.creative_features_spec || {};
  const spec: Record<string, { enroll_status: string }> = {};
  for (const r of RECURSOS_CRIATIVO) {
    const st = modelo[r]?.enroll_status;
    spec[r] = { enroll_status: st === "OPT_IN" || st === "OPT_OUT" ? st : "OPT_OUT" };
  }
  return { creative_features_spec: spec };
}

const dataCurta = () => {
  const d = new Date(Date.now() - 3 * 3600e3);
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const up = (s: string) => (s || "").trim().toUpperCase();

/** Cria campanha + conjuntos + anúncios, tudo PAUSADO, com os nomes no padrão. */
export async function criarCampanha(ctx: Contexto, p: Pedido) {
  const ehWpp = p.tipo === "wpp";
  if (!ctx.igId && (p.posicionamento !== "facebook" || !ehWpp)) throw new ErroMeta("Não encontrei o Instagram ligado a esta conta de anúncio. No Gerenciador de Negócios, conecte o Instagram da cliente à conta de anúncio e tente de novo. Nada foi criado.");
  if (!ehWpp && !ctx.igUsername) throw new ErroMeta("Não consegui ler o @ do Instagram da cliente para o botão \"Ver perfil\". Crie a de WhatsApp, ou peça para eu ajustar o acesso. Nada foi criado.");
  const nomeCampanha = (p.teste ? "[TESTE]" : "") + (ehWpp ? `[ABO][ENG][WPP][${dataCurta()}]` : `[ABO][TFG][ACESSAR PERFIL][${dataCurta()}]`);
  const criativosCriados: string[] = [];

  // Localização: endereço/cidade informados ou o do último anúncio da conta, com o raio escolhido
  const custom = localCentral(ctx, { endereco: p.endereco, cidade: p.cidade }, p.raioKm);
  const quentes = p.publico === "quente" ? await publicosQuentes(ctx) : [];
  const segmentacao = (): any => montarSegmentacao({
    ehWpp, publico: p.publico, idadeMin: p.idadeMin, idadeMax: p.idadeMax, local: custom, quentes,
    posicionamento: p.posicionamento, advantage: p.advantage,
  });

  const camp = await post(`${ctx.act}/campaigns`, ctx.token, {
    name: nomeCampanha, objective: ehWpp ? "OUTCOME_ENGAGEMENT" : "OUTCOME_TRAFFIC", status: "PAUSED",
    special_ad_categories: [], buying_type: "AUCTION", is_adset_budget_sharing_enabled: false,
  });

  const criados: { conjunto: string; conjuntoId: string; anuncios: { nome: string; id: string }[] }[] = [];
  let etapa = "conjunto"; // em qual passo deu erro (vai no detalhe do erro)
  try {
  for (const c of p.conjuntos) {
    const nomeConj = p.publico === "quente" ? `[PUBQUENTE][${up(c.tema)}]` : `[ESTETICA][MULHERES][${up(c.tema)}]`;
    const ajustes = {
      name: nomeConj, status: "PAUSED",
      daily_budget: String(Math.round(p.orcamentoDia * 100)),
      targeting: segmentacao(),
    };
    etapa = "conjunto";
    const conj: { id: string } = await post(`${ctx.act}/adsets`, ctx.token, {
      ...ajustes, campaign_id: camp.id,
      billing_event: "IMPRESSIONS", bid_strategy: "LOWEST_COST_WITHOUT_CAP",
      optimization_goal: ehWpp ? "CONVERSATIONS" : "PROFILE_VISIT",
      destination_type: ehWpp ? "WHATSAPP" : "INSTAGRAM_PROFILE",
      promoted_object: { page_id: ctx.pageId },
      // Janela de atribuição: o padrão do Meta (para este objetivo ele só aceita 1 dia)
    }).catch(async (e: any) => {
      // Visita ao perfil: o Meta só libera criar do zero pela API em contas autorizadas.
      // Caminho: duplica o conjunto de uma campanha de acessar perfil da própria conta e ajusta.
      if (!ehWpp && e instanceof ErroMeta && Number(e.detalhe?.error_subcode) === 2016153) {
        const modelo = await conjuntoModeloPerfil(ctx);
        if (!modelo) throw new ErroMeta("O Meta só deixa criar \"acessar perfil\" por aqui duplicando uma campanha que já existe, e esta conta não tem nenhuma. Crie uma campanha de acessar perfil no Gerenciador uma vez; depois a plataforma usa ela como modelo.");
        etapa = "duplicar conjunto";
        const copia = await post(`${modelo}/copies`, ctx.token, { campaign_id: camp.id, deep_copy: false, status_option: "PAUSED" });
        const novoId = copia.copied_adset_id || copia.ad_object_ids?.[0]?.copied_id;
        if (!novoId) throw new ErroMeta("O Meta não devolveu o conjunto duplicado.");
        etapa = "ajustar conjunto duplicado";
        await post(novoId, ctx.token, ajustes);
        return { id: String(novoId) };
      }
      throw e;
    });
    const anuncios: { nome: string; id: string }[] = [];
    let n = 1;
    for (const a of c.anuncios) {
      const capa = a.capa || await capaDoVideo(ctx, a.videoId, a.criativo.thumb_url || null, 1);
      const cta = ehWpp
        ? { type: "WHATSAPP_MESSAGE", value: { app_destination: "WHATSAPP", link: "https://api.whatsapp.com/send" } }
        : { type: "VIEW_INSTAGRAM_PROFILE", value: { link: `http://instagram.com/${ctx.igUsername || ""}`, link_format: "VIDEO_LPP" } };
      const video_data: any = { video_id: a.videoId, message: a.criativo.legenda || "", call_to_action: cta };
      if (capa) video_data.image_url = capa;
      if (a.criativo.titulo) video_data.title = a.criativo.titulo;
      if (ehWpp && ctx.boasVindas) video_data.page_welcome_message = ctx.boasVindas;
      etapa = "criativo";
      const creative = await post(`${ctx.act}/adcreatives`, ctx.token, {
        name: `AD${n} - ${up(c.tema)}`,
        object_story_spec: { page_id: ctx.pageId, ...(ctx.igId ? { instagram_user_id: ctx.igId } : {}), video_data },
        degrees_of_freedom_spec: recursosCriativo(ctx.dof),
      }).catch(async (e: any) => {
        // Se o Meta recusar algum recurso do Advantage+ criativo, cria sem a lista (fica o padrão da conta)
        if (e instanceof ErroMeta && /aprimoramento|enhancement|creative_features|degrees_of_freedom|recurso/i.test(`${e.message} ${JSON.stringify(e.detalhe || {})}`)) {
          return post(`${ctx.act}/adcreatives`, ctx.token, {
            name: `AD${n} - ${up(c.tema)}`,
            object_story_spec: { page_id: ctx.pageId, ...(ctx.igId ? { instagram_user_id: ctx.igId } : {}), video_data },
          });
        }
        throw e;
      });
      criativosCriados.push(creative.id);
      const nomeAd = `AD${n} - ${up(c.tema)}`;
      etapa = "anúncio";
      const ad = await post(`${ctx.act}/ads`, ctx.token, { name: nomeAd, adset_id: conj.id, creative: { creative_id: creative.id }, status: "PAUSED" });
      anuncios.push({ nome: nomeAd, id: ad.id });
      n++;
    }
    criados.push({ conjunto: nomeConj, conjuntoId: conj.id, anuncios });
  }
  } catch (e) {
    // Algo falhou depois de criar a campanha: apaga a campanha (e o que tiver dentro) para não sobrar campanha vazia
    await apagarTudo(ctx.token, camp.id, criativosCriados);
    if (e instanceof ErroMeta) {
      e.message = `${e.message} (A campanha incompleta foi apagada.)`;
      e.detalhe = { ...(e.detalhe || {}), etapa };
    }
    throw e;
  }
  if (p.teste) await apagarTudo(ctx.token, camp.id, criativosCriados);
  return { campanhaId: camp.id as string, nomeCampanha, conjuntos: criados, publicosQuentes: quentes };
}
