"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Film, RefreshCw, Rocket, ExternalLink, Check } from "lucide-react";

// Criativos (vídeos da pasta do Drive da cliente) + criação de campanha PAUSADA no padrão Salx.

type Criativo = {
  id: string; drive_file_id: string; nome: string; mime: string; tamanho: number; thumb_url: string | null; pasta: string | null;
  postar: boolean; tema: string | null; legenda: string | null; titulo: string | null; meta_videos: Record<string, string>;
};
type Registro = { id: string; tipo: string; nome: string | null; status: string; erro: string | null; created_at: string; meta_campaign_id: string | null };

const TEMAS = ["MICRO", "NANO", "FIOS", "REMOÇÃO", "SOBRANCELHA", "LÁBIOS", "OLHOS", "GERAL"];
const TIPOS = [
  { v: "wpp-frio", l: "WhatsApp · público frio" },
  { v: "wpp-quente", l: "WhatsApp · público quente (PUBQUENTE)" },
  { v: "perfil-frio", l: "Acessar perfil · público frio" },
  { v: "perfil-quente", l: "Acessar perfil · público quente" },
];
const mb = (b: number) => b ? `${(b / 1048576).toFixed(b > 104857600 ? 0 : 1)} MB` : "";

async function jwt() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token || "";
}
async function api(path: string, body: any) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await jwt()}` }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `Falha (${r.status})` }));
  if (!r.ok || j.error) throw new Error(j.error || `Falha (${r.status})`);
  return j;
}

export default function CriativosCampanhas({ clienteId, driveUrl }: { clienteId: string; driveUrl: string | null }) {
  const [itens, setItens] = useState<Criativo[]>([]);
  const [lendo, setLendo] = useState(false);
  const [aviso, setAviso] = useState("");
  const [semDrive, setSemDrive] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [regs, setRegs] = useState<Registro[]>([]);
  // criação
  const [tipo, setTipo] = useState("wpp-frio");
  const [orc, setOrc] = useState(10);
  const [idade, setIdade] = useState<[number, number]>([24, 55]);
  const [raio, setRaio] = useState(10);
  const [endereco, setEndereco] = useState("");
  const [cidade, setCidade] = useState("");
  const [posicionamento, setPosicionamento] = useState<"instagram" | "facebook" | "ambos">("instagram");
  const [advantage, setAdvantage] = useState(false);
  const [estimativa, setEstimativa] = useState<{ raio: number; alcance: number; aviso: string | null } | null>(null);
  const [estimando, setEstimando] = useState(false);
  const [perfil, setPerfil] = useState<string>(""); // "pageId|igId"
  const [ctx, setCtx] = useState<any>(null);
  const [progresso, setProgresso] = useState("");
  const [criando, setCriando] = useState(false);
  const [resultado, setResultado] = useState<any>(null);

  const carregar = useCallback(async () => {
    const [{ data: c }, { data: r }] = await Promise.all([
      supabase.from("criativos").select("id, drive_file_id, nome, mime, tamanho, thumb_url, pasta, postar, tema, legenda, titulo, meta_videos").eq("cliente_id", clienteId).eq("removido", false).order("pasta").order("nome"),
      supabase.from("campanhas_criadas").select("id, tipo, nome, status, erro, created_at, meta_campaign_id").eq("cliente_id", clienteId).order("created_at", { ascending: false }).limit(5),
    ]);
    setItens((c || []) as Criativo[]);
    setRegs((r || []) as Registro[]);
  }, [clienteId]);

  useEffect(() => { setResultado(null); setCtx(null); setAviso(""); setSemDrive(false); carregar(); }, [clienteId, carregar]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("drive");
    if (q === "ok") setAviso("Google Drive conectado. Agora clique em “Ler pasta do Drive”.");
    else if (q) setAviso("Não foi possível conectar o Google Drive. Tente de novo e marque a permissão de ver os arquivos.");
  }, []);

  const ler = async () => {
    setLendo(true); setAviso(""); setSemDrive(false);
    try {
      const j = await api("/api/criativos", { cliente_id: clienteId });
      setAviso(`${j.videos} vídeo(s) encontrados na pasta.`);
      await carregar();
    } catch (e: any) {
      if (e.message === "SEM_DRIVE") setSemDrive(true);
      else setAviso(e.message);
    }
    setLendo(false);
  };

  const salvar = async (id: string, patch: Partial<Criativo>) => {
    setItens(p => p.map(x => x.id === id ? { ...x, ...patch } : x));
    await supabase.from("criativos").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  };

  const videos = itens.filter(i => i.mime?.startsWith("video/"));
  const marcados = videos.filter(v => v.postar);
  const [tipoCamp, publico] = tipo.split("-") as ["wpp" | "perfil", "frio" | "quente"];

  // Um conjunto por tema, até 5 anúncios cada (acima disso, abre outro conjunto do mesmo tema)
  const conjuntos = useMemo(() => {
    const porTema = new Map<string, Criativo[]>();
    for (const v of marcados) { const t = v.tema || "GERAL"; porTema.set(t, [...(porTema.get(t) || []), v]); }
    const out: { tema: string; itens: Criativo[] }[] = [];
    for (const [t, lista] of porTema) for (let i = 0; i < lista.length; i += 5) out.push({ tema: t, itens: lista.slice(i, i + 5) });
    return out;
  }, [marcados]);
  const pendencias = marcados.filter(v => !v.legenda?.trim()).length;

  const [conferindo, setConferindo] = useState(false);
  const prever = async () => {
    setAviso(""); setConferindo(true);
    try {
      const c = await api("/api/campanhas/criar", { acao: "contexto", cliente_id: clienteId });
      setCtx(c);
      setPerfil(c.padrao ? `${c.padrao.page_id}|${c.padrao.ig_id || ""}` : "");
      if (c.raio_modelo_km) setRaio(Math.min(20, c.raio_modelo_km));
    } catch (e: any) { setAviso(e.message); }
    setConferindo(false);
  };

  // Raio pelo tamanho do público frio (100 mil; cidade pequena 40–80 mil; máx. 20 km). Público quente usa o mesmo raio.
  const calcularRaio = async () => {
    setEstimando(true); setAviso("");
    try {
      const r = await api("/api/campanhas/criar", {
        acao: "estimar", cliente_id: clienteId, tipo: tipoCamp, idade_min: idade[0], idade_max: idade[1],
        endereco: endereco || null, cidade: cidade || null, posicionamento, advantage,
      });
      setEstimativa(r); setRaio(r.raio);
    } catch (e: any) { setAviso(e.message); }
    setEstimando(false);
  };
  const semEndereco = ctx && !ctx.endereco && !(endereco.trim() && cidade.trim());

  const criar = async () => {
    if (!ctx) return;
    setCriando(true); setResultado(null); setAviso("");
    try {
      for (let i = 0; i < marcados.length; i++) {
        const v = marcados[i];
        if (v.meta_videos?.[ctx.conta]) continue;
        setProgresso(`Enviando vídeo ${i + 1} de ${marcados.length} para a conta (${v.nome})…`);
        await api("/api/campanhas/criar", { acao: "video", cliente_id: clienteId, criativo_id: v.id });
      }
      setProgresso("Criando campanha, conjuntos e anúncios (pausados)…");
      const r = await api("/api/campanhas/criar", {
        acao: "criar", cliente_id: clienteId, tipo: tipoCamp, publico, orcamento_dia: orc,
        idade_min: idade[0], idade_max: idade[1], raio_km: raio, endereco: endereco || null, cidade: cidade || null,
        posicionamento, advantage,
        page_id: perfil.split("|")[0] || null, ig_id: perfil.split("|")[1] || null,
        conjuntos: conjuntos.map(c => ({ tema: c.tema, criativo_ids: c.itens.map(i => i.id) })),
      });
      setResultado(r);
    } catch (e: any) { setAviso(e.message); }
    setProgresso(""); setCriando(false);
    carregar();
  };

  return (
    <section className="ac-card">
      <header>
        <h3><Film size={15} /> Criativos e campanhas</h3>
        <button className="ac-btn claro" onClick={ler} disabled={lendo || !driveUrl}>
          <RefreshCw size={13} /> {lendo ? "Lendo pasta…" : "Ler pasta do Drive"}
        </button>
      </header>

      {!driveUrl && <p className="ac-aviso">Cole o link da pasta do Drive da cliente no campo “Drive” da ficha.</p>}
      {semDrive && (
        <p className="ac-aviso">
          O Google Drive ainda não está conectado. <a className="ac-btn-link" href="/api/auth/google/drive">Conectar Google Drive</a> (uma vez só, com a conta que recebe as pastas das clientes).
        </p>
      )}
      {aviso && <p className="ac-aviso">{aviso}</p>}

      {videos.length > 0 && (
        <>
          <p className="cc-ajuda">Marque os vídeos que devem ir para anúncio, escolha o tema e escreva a legenda.</p>
          <ul className="cc-lista">
            {videos.map(v => (
              <li key={v.id} className={v.postar ? "on" : ""}>
                <div className="cc-linha">
                  <label className="cc-check" title="Postar este vídeo">
                    <input type="checkbox" checked={v.postar} onChange={e => salvar(v.id, { postar: e.target.checked })} />
                    <span aria-hidden><Check size={12} /></span>
                  </label>
                  {v.thumb_url ? <img src={v.thumb_url} alt="" className="cc-thumb" referrerPolicy="no-referrer" /> : <span className="cc-thumb vazio"><Film size={16} /></span>}
                  <div className="cc-nome">
                    <b>{v.nome}</b>
                    <small>{[v.pasta, mb(v.tamanho), v.legenda?.trim() ? "com legenda" : v.postar ? "falta legenda" : ""].filter(Boolean).join(" · ")}</small>
                  </div>
                  <select className="ac-sel-claro" value={v.tema || ""} onChange={e => salvar(v.id, { tema: e.target.value || null })} aria-label="Tema">
                    <option value="">Tema</option>{TEMAS.map(t => <option key={t}>{t}</option>)}
                  </select>
                  <button className="ac-btn-link" onClick={() => setAberto(aberto === v.id ? null : v.id)}>{aberto === v.id ? "Fechar" : "Legenda"}</button>
                </div>
                {aberto === v.id && (
                  <div className="ac-form g1 cc-legenda">
                    <label>Texto do anúncio
                      <textarea rows={6} defaultValue={v.legenda || ""} onBlur={e => salvar(v.id, { legenda: e.target.value })} />
                    </label>
                    <label>Título (opcional)
                      <input defaultValue={v.titulo || ""} onBlur={e => salvar(v.id, { titulo: e.target.value || null })} />
                    </label>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {marcados.length > 0 && (
        <div className="cc-criar">
          <h4><Rocket size={14} /> Criar campanha</h4>
          <div className="ac-form g4">
            <label>Tipo
              <select value={tipo} onChange={e => setTipo(e.target.value)}>{TIPOS.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}</select>
            </label>
            <label>Orçamento por conjunto (R$/dia)
              <input type="number" min={6} step={1} value={orc} onChange={e => setOrc(Number(e.target.value))} />
            </label>
            <label>Idade
              <span className="cc-idade">
                <input type="number" min={18} max={65} value={idade[0]} onChange={e => setIdade([Number(e.target.value), idade[1]])} aria-label="Idade mínima" />
                <input type="number" min={18} max={65} value={idade[1]} onChange={e => setIdade([idade[0], Number(e.target.value)])} aria-label="Idade máxima" />
              </span>
            </label>
            <label>Raio (km)
              <input type="number" min={1} max={20} value={raio} onChange={e => { setRaio(Number(e.target.value)); setEstimativa(null); }} />
            </label>
          </div>
          <div className="ac-form g4">
            <label>Posicionamento
              <select value={tipoCamp === "perfil" ? "instagram" : posicionamento} disabled={tipoCamp === "perfil"} onChange={e => { setPosicionamento(e.target.value as any); setEstimativa(null); }}>
                <option value="instagram">Só Instagram</option>
                <option value="facebook">Só Facebook</option>
                <option value="ambos">Instagram + Facebook</option>
              </select>
            </label>
            <label>Advantage+ público
              <select value={advantage ? "1" : "0"} onChange={e => { setAdvantage(e.target.value === "1"); setEstimativa(null); }}>
                <option value="0">Desligado</option>
                <option value="1">Ligado (idade vira sugestão)</option>
              </select>
            </label>
            <label>Endereço da clínica
              <input value={endereco} onChange={e => { setEndereco(e.target.value); setEstimativa(null); }} placeholder={ctx?.endereco ? "Usar o do último anúncio" : "Rua, número, bairro"} />
            </label>
            <label>Cidade/UF
              <input value={cidade} onChange={e => { setCidade(e.target.value); setEstimativa(null); }} placeholder={ctx?.endereco ? "Usar o do último anúncio" : "Ex.: São Roque, SP"} />
            </label>
          </div>

          <div className="cc-resumo">
            <b>{tipoCamp === "wpp" ? "[ABO][ENG][WPP]" : "[ABO][TFG][ACESSAR PERFIL]"}[{new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }).replace("/", ".")}]</b>
            {conjuntos.map((c, i) => (
              <div key={i}>
                ↳ {publico === "quente" ? `[PUBQUENTE][${c.tema}]` : `[ESTETICA][MULHERES][${c.tema}]`} · R$ {orc}/dia · {c.itens.length} anúncio(s): {c.itens.map((x, j) => `AD${j + 1}`).join(", ")}
              </div>
            ))}
            <small>
              Só mulheres, {idade[0]}–{idade[1]} anos{advantage ? " (sugestão, Advantage+ ligado)" : ""}, {raio} km,{" "}
              {tipoCamp === "perfil" || posicionamento === "instagram" ? "só Instagram" : posicionamento === "facebook" ? "só Facebook" : "Instagram + Facebook"}
              {publico === "frio" ? ", interesses de estética e cuidados com a pele" : ", públicos quentes da conta (cria o ENGAJOU 365D se não existir), com o raio do público frio"}. Tudo é criado <b>pausado</b>.
            </small>
          </div>

          {!ctx ? (
            <>
              <button className="ac-btn claro" onClick={prever} disabled={criando || conferindo}>
                {conferindo ? "Lendo a conta no Meta… (até 1 min)" : "Conferir conta de anúncio"}
              </button>
              {aviso && <p className="ac-aviso">{aviso}</p>}
            </>
          ) : (
            <>
              <p className="cc-ctx">
                Conta {ctx.conta}{ctx.conectado_por ? ` · criando pelo Facebook de ${ctx.conectado_por}` : ""} ·{" "}
                {ctx.modelo ? "mensagem de boas-vindas e endereço copiados do último anúncio de WhatsApp" : "conta sem anúncio de WhatsApp anterior"}
                {ctx.endereco ? ` · endereço: ${ctx.endereco}` : ""}
              </p>
              <div className="ac-form g1">
                <label>Página e Instagram que vão aparecer no anúncio
                  <select value={perfil} onChange={e => setPerfil(e.target.value)}>
                    {(ctx.opcoes || []).map((o: any) => {
                      const v = `${o.page_id}|${o.ig_id || ""}`;
                      const ig = o.ig_username ? `@${o.ig_username}` : o.ig_id ? `Instagram ${o.ig_id}` : "sem Instagram";
                      return <option key={v} value={v}>{ig} · página {o.page_nome || o.page_id}{o.usado ? " · usado nos anúncios desta conta" : ""}</option>;
                    })}
                  </select>
                </label>
              </div>
              {semEndereco && <p className="ac-aviso">Esta conta não tem anúncio anterior: preencha o endereço e a cidade da clínica.</p>}
              {!ctx.tem_instagram && <p className="ac-aviso">Instagram não encontrado na conta. Para rodar no Instagram, ligue o Instagram da cliente à conta de anúncio no Gerenciador de Negócios.</p>}
              <div className="cc-raio">
                <button className="ac-btn claro" onClick={calcularRaio} disabled={estimando || criando || !!semEndereco}>
                  {estimando ? "Calculando alcance…" : "Calcular raio pelo público"}
                </button>
                {estimativa && (
                  <span>
                    <b>{estimativa.raio} km · ~{Math.round(estimativa.alcance / 1000)} mil pessoas</b>
                    {estimativa.aviso ? ` · ${estimativa.aviso}` : " · meta de 100 mil atingida"}
                  </span>
                )}
                {!estimativa && <span>Meta: 100 mil pessoas no público frio (cidade pequena: 40–80 mil), raio máximo 20 km.</span>}
              </div>
              {pendencias > 0 && <p className="ac-aviso">{pendencias} vídeo(s) marcado(s) sem legenda.</p>}
              <button className="ac-btn" onClick={criar} disabled={criando || pendencias > 0 || !!semEndereco}>
                <Rocket size={13} /> {criando ? "Criando…" : "Criar campanha pausada"}
              </button>
            </>
          )}
          {progresso && <p className="cc-ctx">{progresso}</p>}
          {resultado && (
            <div className="cc-ok">
              <b>Campanha criada pausada: {resultado.nomeCampanha}</b>
              {resultado.conjuntos.map((c: any) => <div key={c.conjuntoId}>↳ {c.conjunto}: {c.anuncios.length} anúncio(s)</div>)}
              <a href={resultado.link} target="_blank" rel="noreferrer" className="ac-btn-link"><ExternalLink size={12} /> Revisar e ativar no Gerenciador</a>
            </div>
          )}
        </div>
      )}

      {regs.length > 0 && (
        <div className="cc-hist">
          <span className="ac-mini-tit">Criadas pela plataforma</span>
          {regs.map(r => (
            <div key={r.id}>
              {new Date(r.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} ·{r.nome || r.tipo} · {r.status === "pausada" ? "criada pausada" : r.status === "erro" ? `erro: ${r.erro}` : r.status}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
