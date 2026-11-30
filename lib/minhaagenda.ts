// Leitura dos horários livres do link público do MinhaAgenda (online.maapp.com.br/<slug>),
// do mesmo jeito que uma cliente faz pelo navegador: entra como visitante anônimo,
// identifica-se ("Continuar sem login") e consulta os horários. Só LÊ — nunca agenda nada lá.
// A identificação é feita uma vez e reaproveitada (refresh token), para não criar um
// cliente novo na agenda da profissional a cada consulta.
import { SupabaseClient } from "@supabase/supabase-js";

const SITE = "https://online.maapp.com.br";
const API = "https://apionline.maapp.com.br";
const TIMEOUT = 8000;

let chaveCache: { k: string; em: number } | null = null;
const tokenCache = new Map<string, { token: string; expira: number }>();
const perfilCache = new Map<string, { servicos: { id: number; nome: string }[]; em: number }>();
const funcCache = new Map<string, number>(); // `${slug}:${servicoId}` → employeeId

const semAcento = (s: string) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const hdr = (token: string) => ({ Accept: "application/json", "Content-Type": "application/json", CHECK: "1", Authorization: `Bearer ${token}` });

/** Chave pública do Firebase do site (lida do próprio JavaScript do site, como o navegador faz). */
async function chaveFirebase(): Promise<string> {
  if (chaveCache && Date.now() - chaveCache.em < 12 * 3600e3) return chaveCache.k;
  const html = await (await fetch(`${SITE}/`, { signal: AbortSignal.timeout(TIMEOUT) })).text();
  const srcs = Array.from(html.matchAll(/<script[^>]+src="([^"]+)"/g)).map(m => new URL(m[1], SITE).toString());
  for (const s of srcs) {
    const js = await (await fetch(s, { signal: AbortSignal.timeout(TIMEOUT) })).text();
    const m = js.match(/AIza[0-9A-Za-z_-]{35}/);
    if (m) { chaveCache = { k: m[0], em: Date.now() }; return m[0]; }
  }
  throw new Error("MinhaAgenda: chave pública não encontrada no site");
}

/** Token de visitante identificado para a agência (cria uma vez, depois só renova). */
async function tokenVisitante(supabase: SupabaseClient, agenciaId: string, slug: string): Promise<string> {
  const c = tokenCache.get(agenciaId);
  if (c && c.expira > Date.now() + 60e3) return c.token;
  const key = await chaveFirebase();
  const { data: s } = await supabase.from("minhaagenda_sessoes").select("*").eq("agencia_id", agenciaId).maybeSingle();

  // 1) Renovar a identificação já existente
  if (s?.refresh_token && s.slug === slug) {
    const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${key}`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refresh_token }).toString(),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (r.ok) {
      const j = await r.json();
      if (j.refresh_token && j.refresh_token !== s.refresh_token)
        await supabase.from("minhaagenda_sessoes").update({ refresh_token: j.refresh_token, updated_at: new Date().toISOString() }).eq("agencia_id", agenciaId);
      tokenCache.set(agenciaId, { token: j.id_token, expira: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
      return j.id_token;
    }
  }

  // 2) Primeira vez: visitante anônimo + "Continuar sem login" com nome e telefone
  const nome = s?.guest_nome || "Teste Tráfego";
  const tel = s?.guest_telefone || "51999857077";
  const su = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${key}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ returnSecureToken: true }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!su.ok) throw new Error(`MinhaAgenda: visitante recusado (${su.status})`);
  const sj = await su.json();
  const g = await fetch(`${API}/accounts/firebaseGuestSignUp`, {
    method: "POST", headers: hdr(sj.idToken),
    body: JSON.stringify({ name: nome, phone: tel, countryIso: "BR", email: "", accessToken: sj.idToken, slug }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!g.ok) throw new Error(`MinhaAgenda: identificação recusada (${g.status})`);
  const gj = await g.json().catch(() => ({}));
  await supabase.from("minhaagenda_sessoes").upsert({
    agencia_id: agenciaId, slug, guest_nome: nome, guest_telefone: tel,
    refresh_token: sj.refreshToken, guest_id: gj?.id ?? null, updated_at: new Date().toISOString(),
  }, { onConflict: "agencia_id" });
  tokenCache.set(agenciaId, { token: sj.idToken, expira: Date.now() + (Number(sj.expiresIn) || 3600) * 1000 });
  return sj.idToken;
}

/** Percorre o JSON do perfil e junta todo objeto que pareça um serviço ({id numérico, nome}). */
function coletarServicos(no: any, out: { id: number; nome: string }[] = []) {
  if (Array.isArray(no)) { no.forEach(x => coletarServicos(x, out)); return out; }
  if (no && typeof no === "object") {
    const nome = no.name ?? no.nome ?? no.description;
    if (typeof no.id === "number" && typeof nome === "string" && ("duration" in no || "price" in no || "durationInMinutes" in no || "value" in no))
      out.push({ id: no.id, nome });
    Object.values(no).forEach(v => coletarServicos(v, out));
  }
  return out;
}

async function servicos(slug: string, token: string) {
  const c = perfilCache.get(slug);
  if (c && Date.now() - c.em < 3600e3) return c.servicos;
  const r = await fetch(`${API}/companyProfiles/${slug}`, { headers: hdr(token), signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) throw new Error(`MinhaAgenda: perfil ${r.status}`);
  const j = await r.json();
  const lista = coletarServicos(j.services ?? j);
  const unicos = Array.from(new Map(lista.map(s => [s.id, s])).values());
  perfilCache.set(slug, { servicos: unicos, em: Date.now() });
  return unicos;
}

/** "Micropigmentação" (da plataforma) → serviço "Micropigmentação sobrancelha" do MinhaAgenda. */
export function casarServico(lista: { id: number; nome: string }[], nomePlataforma: string) {
  const alvo = semAcento(nomePlataforma);
  return lista.find(s => semAcento(s.nome) === alvo)
    || lista.find(s => semAcento(s.nome).startsWith(alvo) || alvo.startsWith(semAcento(s.nome)))
    || lista.find(s => semAcento(s.nome).includes(alvo.split(" ")[0]))
    || null;
}

async function funcionario(slug: string, token: string, servicoId: number): Promise<number> {
  const k = `${slug}:${servicoId}`;
  if (funcCache.has(k)) return funcCache.get(k)!;
  const r = await fetch(`${API}/companyProfiles/${slug}/employees?serviceIds=${servicoId}`, { headers: hdr(token), signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) throw new Error(`MinhaAgenda: profissionais ${r.status}`);
  const j = await r.json();
  const arr = Array.isArray(j) ? j : (j.employees || j.content || []);
  const id = arr.find((e: any) => typeof e?.id === "number")?.id;
  if (!id) throw new Error("MinhaAgenda: nenhuma profissional para o serviço");
  funcCache.set(k, id);
  return id;
}

/**
 * Horários livres (início, "HH:MM") por data para um serviço da plataforma.
 * Lança erro se o MinhaAgenda não responder — quem chama decide o plano B.
 */
export async function horariosMinhaAgenda(
  supabase: SupabaseClient, agenciaId: string, slug: string, servicoNome: string, datas: string[],
): Promise<{ servico: string; resultados: { data: string; slots: string[] }[] }> {
  const token = await tokenVisitante(supabase, agenciaId, slug);
  const lista = await servicos(slug, token);
  const sv = casarServico(lista, servicoNome);
  if (!sv) throw new Error(`MinhaAgenda: serviço "${servicoNome}" não encontrado no link`);
  const emp = await funcionario(slug, token, sv.id);
  const resultados = await Promise.all(datas.map(async data => {
    const r = await fetch(`${API}/companyProfiles/${slug}/availableTimes?serviceIds=${sv.id}&employeeId=${emp}&date=${data}`,
      { headers: hdr(token), signal: AbortSignal.timeout(TIMEOUT) });
    if (r.status === 401) { tokenCache.delete(agenciaId); throw new Error("MinhaAgenda: acesso expirou"); }
    if (!r.ok) throw new Error(`MinhaAgenda: horários ${r.status}`);
    const j = await r.json();
    const slots = (j?.listAppointmentAvailabilityDTO || []).map((x: any) => String(x.startTime).slice(0, 5));
    return { data, slots };
  }));
  await supabase.from("minhaagenda_sessoes").update({ ultimo_ok_at: new Date().toISOString(), ultimo_erro: null }).eq("agencia_id", agenciaId);
  return { servico: sv.nome, resultados };
}

export async function registrarErroMinhaAgenda(supabase: SupabaseClient, agenciaId: string, erro: string) {
  await supabase.from("minhaagenda_sessoes").update({ ultimo_erro: erro.slice(0, 300), updated_at: new Date().toISOString() }).eq("agencia_id", agenciaId);
}

/** Lista de serviços que o link mostra (para conferência). */
export async function servicosMinhaAgenda(supabase: SupabaseClient, agenciaId: string, slug: string) {
  const token = await tokenVisitante(supabase, agenciaId, slug);
  return servicos(slug, token);
}
