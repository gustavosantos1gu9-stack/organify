"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase, getAgenciaId } from "@/lib/hooks";

/**
 * Ranking por origem (formulário), campanha, público (conjunto) e criativo (anúncio).
 * Mesmas regras de Reuniões de vendas:
 *  - Leads: conversas que entraram no mês
 *  - Agendaram: passaram por Agendou/Compareceu/Fechou/Comprou no mês (histórico de etapas)
 *  - Reuniões: estão em Compareceu/Fechou/Comprou e mudaram de etapa no mês
 *  - Vendas: estão em Fechou/Comprou e mudaram de etapa no mês
 */

type Agrupar = "origem" | "campanha" | "conjunto" | "anuncio";
type Linha = { nome: string; leads: number; agendou: number; reunioes: number; vendas: number };

const EQUIPE = ["Caroline Carneiro", "Salx Digital Suporte", "Nicolas Kich", "Nico", "Jacqueline Soares Beauty", "Lala"];
const FONTES_ANUNCIO = ["ig", "instagram", "facebook", "fb", "meta", "an", "msg"];
const NAO_ANUNCIO = ["BIO", "SOCIAL SELLING", "ESTUDO DE CASO"];
const CAMPOS = "id, contato_nome, etapa_jornada, etapa_alterada_at, created_at, origem, utm_source, utm_campaign, utm_term, utm_content, nome_anuncio, meta_ad_id, ctwa_clid";

// "AD1 VIDEO — Cópia — Cópia" e "AD1 VIDEO" contam juntos
const limpar = (s: string | null | undefined) =>
  (s || "").replace(/\s*[—-]\s*c[óo]pia/gi, "").replace(/\s+/g, " ").trim();
const ehUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s);
const ehId = (s: string) => /^\d{10,25}$/.test(s);
const ehPublico = (s: string) => s.startsWith("["); // padrão Salx: [LALMSG] [IPHONE] ...

/** Cada origem grava os campos de um jeito: separa público (conjunto) e criativo (anúncio). */
function nomes(c: any) {
  const ad = limpar(c.nome_anuncio);
  let t = limpar(c.utm_term); if (ehUuid(t)) t = "";
  let ct = limpar(c.utm_content);
  // Anúncios antigos: "[ABERTO] [25-41] [IG] [FD]_AD4 CARROSSEL ELIANE" (público_anúncio no mesmo campo)
  let adJunto = "";
  const corte = ct.lastIndexOf("]_");
  if (corte > 0) { adJunto = ct.slice(corte + 2).trim(); ct = ct.slice(0, corte + 1).trim(); }
  const cand = [t, ct].filter(x => x && x !== ad);
  const publico = cand.find(ehPublico) || (t && t !== ct && !ehPublico(t) && ad ? "" : t) || "";
  const anuncio = ad || adJunto
    || (ct && !ehPublico(ct) && ct !== publico ? ct : "")
    || (t && !ehPublico(t) && t !== publico ? t : "");
  const origem = (c.origem || "").replace(/^Formulário:\s*/i, "Formulário ").trim();
  return { publico, anuncio, campanha: limpar(c.utm_campaign), origem };
}

function deAnuncio(c: any) {
  if (c.meta_ad_id || c.ctwa_clid || c.nome_anuncio) return true;
  const camp = limpar(c.utm_campaign).toUpperCase();
  // Formulário próprio (ex.: Estudo de caso) também recebe lead de anúncio: vale o que veio na UTM
  if (FONTES_ANUNCIO.includes((c.utm_source || "").toLowerCase()) && camp && !NAO_ANUNCIO.includes(camp)) return true;
  if (/social selling|n[ãa]o rastreada|formul[aá]rio:\s*bio/i.test(c.origem || "")) return false;
  return /meta ads|formul[aá]rio meta/i.test(c.origem || "");
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);

export default function RankingAnuncios({ mesStr, proxMes }: { mesStr: string; proxMes: string }) {
  const [dados, setDados] = useState<{ conv: Map<string, any>; leads: Set<string>; agendou: Set<string>; reunioes: Set<string>; vendas: Set<string> } | null>(null);
  const [agrupar, setAgrupar] = useState<Agrupar>("conjunto");
  const [soAnuncios, setSoAnuncios] = useState(true);
  const [minLeads, setMinLeads] = useState(1);
  const [nomesMeta, setNomesMeta] = useState<Record<string, string>>({});

  useEffect(() => {
    let vivo = true;
    setDados(null);
    (async () => {
      const agId = await getAgenciaId();
      if (!agId) return;
      const [entraram, resultados, hist] = await Promise.all([
        supabase.from("conversas").select(CAMPOS).eq("agencia_id", agId)
          .gte("created_at", `${mesStr}-01`).lt("created_at", proxMes).limit(5000),
        supabase.from("conversas").select(CAMPOS).eq("agencia_id", agId)
          .in("etapa_jornada", ["Compareceu", "Fechou", "Comprou"])
          .gte("etapa_alterada_at", `${mesStr}-01`).lt("etapa_alterada_at", proxMes).limit(5000),
        supabase.from("etapas_historico").select("conversa_id, etapa_nova").eq("agencia_id", agId)
          .gte("created_at", `${mesStr}-01`).lt("created_at", proxMes).limit(10000),
      ]);
      const conv = new Map<string, any>();
      for (const c of [...(entraram.data || []), ...(resultados.data || [])]) conv.set(c.id, c);
      const agendouIds = new Set((hist.data || []).filter((h: any) => /agend|comparec|fechou|comprou/i.test(h.etapa_nova || "")).map((h: any) => h.conversa_id as string));
      // Quem agendou no mês mas entrou antes: busca os dados do anúncio
      const faltam = Array.from(agendouIds).filter(id => !conv.has(id));
      for (let i = 0; i < faltam.length; i += 200) {
        const { data } = await supabase.from("conversas").select(CAMPOS).in("id", faltam.slice(i, i + 200));
        for (const c of data || []) conv.set(c.id, c);
      }
      const fora = (id: string) => EQUIPE.includes((conv.get(id)?.contato_nome || "").trim());
      const leads = new Set((entraram.data || []).map((c: any) => c.id as string).filter(id => !fora(id)));
      const reunioes = new Set((resultados.data || []).map((c: any) => c.id as string).filter(id => !fora(id)));
      const vendas = new Set((resultados.data || []).filter((c: any) => ["Fechou", "Comprou"].includes(c.etapa_jornada)).map((c: any) => c.id as string).filter(id => !fora(id)));
      const agendou = new Set(Array.from(agendouIds).filter(id => conv.has(id) && !fora(id)));
      if (vivo) setDados({ conv, leads, agendou, reunioes, vendas });
    })();
    return () => { vivo = false; };
  }, [mesStr, proxMes]);

  const linhas = useMemo(() => {
    if (!dados) return [];
    const mapa = new Map<string, Linha>();
    const somar = (id: string, campo: keyof Omit<Linha, "nome">) => {
      const c = dados.conv.get(id);
      if (!c) return;
      const anuncio = deAnuncio(c);
      if (soAnuncios && !anuncio) return;
      const n = nomes(c);
      const bruto = agrupar === "origem" ? n.origem : agrupar === "campanha" ? n.campanha : agrupar === "conjunto" ? n.publico : n.anuncio;
      const nome = bruto || (agrupar === "origem" ? "Sem origem" : "Sem nome registrado");
      const chave = nome.toUpperCase();
      const l = mapa.get(chave) || { nome, leads: 0, agendou: 0, reunioes: 0, vendas: 0 };
      l[campo]++;
      mapa.set(chave, l);
    };
    dados.leads.forEach(id => somar(id, "leads"));
    dados.agendou.forEach(id => somar(id, "agendou"));
    dados.reunioes.forEach(id => somar(id, "reunioes"));
    dados.vendas.forEach(id => somar(id, "vendas"));
    return Array.from(mapa.values())
      .sort((a, b) => b.vendas - a.vendas || b.reunioes - a.reunioes || b.leads - a.leads);
  }, [dados, agrupar, soAnuncios]);

  // Itens que chegaram só com o ID: busca o nome no Meta
  useEffect(() => {
    const ids = linhas.map(l => l.nome).filter(n => ehId(n) && !nomesMeta[n]);
    if (!ids.length) return;
    let vivo = true;
    (async () => {
      try {
        const { data: s } = await supabase.auth.getSession();
        const r = await fetch("/api/meta/nomes", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${s?.session?.access_token || ""}` },
          body: JSON.stringify({ ids }),
        });
        const j = await r.json();
        if (vivo && j?.nomes) setNomesMeta(prev => ({ ...prev, ...j.nomes }));
      } catch { /* mostra o ID mesmo */ }
    })();
    return () => { vivo = false; };
  }, [linhas]); // eslint-disable-line react-hooks/exhaustive-deps

  const mostrar = (n: string) => (ehId(n) ? (nomesMeta[n] ? limpar(nomesMeta[n]) : `ID ${n}`) : n);

  // Depois de trocar ID por nome, junta itens que ficaram com o mesmo nome
  const linhasNomeadas = useMemo(() => {
    const m = new Map<string, Linha>();
    for (const l of linhas) {
      const nome = mostrar(l.nome);
      const k = nome.toUpperCase();
      const a = m.get(k);
      if (a) { a.leads += l.leads; a.agendou += l.agendou; a.reunioes += l.reunioes; a.vendas += l.vendas; }
      else m.set(k, { ...l, nome });
    }
    return Array.from(m.values()).sort((a, b) => b.vendas - a.vendas || b.reunioes - a.reunioes || b.leads - a.leads);
  }, [linhas, nomesMeta]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = linhasNomeadas.reduce((t, l) => ({ leads: t.leads + l.leads, agendou: t.agendou + l.agendou, reunioes: t.reunioes + l.reunioes, vendas: t.vendas + l.vendas }), { leads: 0, agendou: 0, reunioes: 0, vendas: 0 });
  const visiveis = linhasNomeadas.filter(l => l.leads >= minLeads || l.reunioes > 0 || l.vendas > 0);
  const escondidas = linhasNomeadas.length - visiveis.length;

  const comNome = visiveis.filter(l => !/^(Sem nome registrado|Sem origem)$/.test(l.nome));
  const melhorVenda = [...comNome].filter(l => l.vendas > 0).sort((a, b) => b.vendas - a.vendas || b.vendas / Math.max(b.leads, 1) - a.vendas / Math.max(a.leads, 1))[0];
  const melhorReuniao = [...comNome].filter(l => l.reunioes > 0).sort((a, b) => b.reunioes - a.reunioes || b.leads - a.leads)[0];

  const ROTULO: Record<Agrupar, [string, string]> = {
    origem: ["Origens (formulário ou canal)", "Origem"],
    campanha: ["Campanhas", "Campanha"],
    conjunto: ["Públicos (conjuntos de anúncios)", "Público"],
    anuncio: ["Criativos (anúncios)", "Criativo"],
  };

  return (
    <div className="rv-view ra">
      <div className="ra-controles">
        <div className="ra-grupo" role="tablist" aria-label="Agrupar por">
          {([["origem", "Origem"], ["campanha", "Campanhas"], ["conjunto", "Públicos"], ["anuncio", "Criativos"]] as [Agrupar, string][]).map(([v, r]) => (
            <button key={v} role="tab" aria-selected={agrupar === v} className={agrupar === v ? "on" : ""} onClick={() => setAgrupar(v)}>{r}</button>
          ))}
        </div>
        <label className="ra-check"><input type="checkbox" checked={soAnuncios} onChange={e => setSoAnuncios(e.target.checked)} /> Só leads de anúncio</label>
        <label className="ra-min">Mínimo de leads
          <select value={minLeads} onChange={e => setMinLeads(Number(e.target.value))}>
            {[1, 3, 5, 10].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      {dados === null ? <section className="rv-card"><p className="ra-vazio">Carregando…</p></section> : (
        <>
          <section className="ra-destaques">
            <div className="rv-card ra-dest">
              <span className="ra-dest-l">{soAnuncios ? "Resultado dos anúncios no mês" : "Resultado de todas as origens no mês"}</span>
              <strong>{total.vendas} {total.vendas === 1 ? "venda" : "vendas"}</strong>
              <span className="ra-dest-d">{total.leads} leads · {total.agendou} agendaram · {total.reunioes} reuniões</span>
            </div>
            <div className="rv-card ra-dest">
              <span className="ra-dest-l">Mais vendas</span>
              <strong className="ra-dest-nome" title={melhorVenda?.nome}>{melhorVenda ? melhorVenda.nome : "—"}</strong>
              <span className="ra-dest-d">{melhorVenda ? `${melhorVenda.vendas} vendas · ${melhorVenda.reunioes} reuniões · ${melhorVenda.leads} leads novos` : "Nenhuma venda no mês"}</span>
            </div>
            <div className="rv-card ra-dest">
              <span className="ra-dest-l">Mais reuniões</span>
              <strong className="ra-dest-nome" title={melhorReuniao?.nome}>{melhorReuniao ? melhorReuniao.nome : "—"}</strong>
              <span className="ra-dest-d">{melhorReuniao ? `${melhorReuniao.reunioes} reuniões · ${melhorReuniao.vendas} vendas` : "Nenhuma reunião no mês"}</span>
            </div>
          </section>

          <section className="rv-card rv-card-tabela">
            <div className="rv-card-h">
              <h3>{ROTULO[agrupar][0]}</h3>
              <span className="rv-card-sub">Leads que entraram no mês; agendamentos, reuniões e vendas que aconteceram no mês</span>
            </div>
            {visiveis.length === 0 ? <p className="ra-vazio">Nada {soAnuncios ? "de anúncio " : ""}neste mês.</p> : (
              <div className="ra-rolagem">
                <table className="rv-tabela ra-tabela">
                  <thead>
                    <tr>
                      <th>{ROTULO[agrupar][1]}</th>
                      <th className="n">Leads</th><th className="n">Agendaram</th><th className="n">Reuniões</th><th className="n">Vendas</th>
                      <th className="n">Reunião → venda</th><th className="n">Lead → reunião</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.map(l => {
                      const rv = pct(l.vendas, l.reunioes), lr = pct(l.reunioes, l.leads);
                      return (
                        <tr key={l.nome} className={l === melhorVenda ? "ra-top" : ""}>
                          <td className="ra-nome" title={l.nome}>{l.nome}</td>
                          <td className="n">{l.leads}</td>
                          <td className="n">{l.agendou}</td>
                          <td className="n">{l.reunioes}</td>
                          <td className="n"><b>{l.vendas}</b></td>
                          <td className="n"><span className={`ra-taxa ${rv !== null && rv >= 50 ? "boa" : ""}`}>{rv === null ? "—" : `${rv}%`}</span></td>
                          <td className="n">{lr === null ? "—" : `${lr}%`}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {escondidas > 0 && <p className="ra-nota">{escondidas} {escondidas === 1 ? "item" : "itens"} com menos de {minLeads} leads e sem reunião ou venda no mês não {escondidas === 1 ? "aparece" : "aparecem"}.</p>}
            <p className="ra-nota">Reuniões e vendas contam no mês em que aconteceram, mesmo que o lead tenha entrado antes; por isso a coluna Leads (só os que entraram no mês) pode ser menor que as reuniões. Cópias ("— Cópia") contam juntas. Itens que chegaram só com o ID têm o nome buscado no Meta.</p>
          </section>
        </>
      )}
    </div>
  );
}
