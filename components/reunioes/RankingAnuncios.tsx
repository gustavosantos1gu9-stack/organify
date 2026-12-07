"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { supabase, getAgenciaId } from "@/lib/hooks";
import { limpar, norm, ehId, nomesAnuncio } from "@/lib/anuncios";

/**
 * Ranking por origem (formulário), campanha, público (conjunto) e criativo (anúncio).
 * Mesmas regras de Reuniões de vendas:
 *  - Leads: conversas que entraram no mês
 *  - Agendaram: passaram por Agendou/Compareceu/Fechou/Comprou no mês (histórico de etapas)
 *  - Reuniões: estão em Compareceu/Fechou/Comprou e mudaram de etapa no mês
 *  - Vendas: estão em Fechou/Comprou e mudaram de etapa no mês
 */

type Agrupar = "origem" | "campanha" | "conjunto" | "anuncio";
type Linha = { nome: string; leads: number; agendou: number; reunioes: number; vendas: number; ids: Set<string>; brutos: Set<string>; gasto?: number | null; leadsMeta?: number | null };
type ItemGasto = { id: string; nome: string; gasto: number; leadsMeta?: number };
type Investimento = { campanhas: ItemGasto[]; conjuntos: ItemGasto[]; anuncios: ItemGasto[]; total: number } | null;

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: v >= 100 ? 0 : 2 });
const custo = (gasto: number | null | undefined, qtd: number) => (gasto && qtd > 0 ? brl(gasto / qtd) : "—");

const EQUIPE = ["Caroline Carneiro", "Salx Digital Suporte", "Nicolas Kich", "Nico", "Jacqueline Soares Beauty", "Lala"];
const FONTES_ANUNCIO = ["ig", "instagram", "facebook", "fb", "meta", "an", "msg"];
const NAO_ANUNCIO = ["BIO", "SOCIAL SELLING", "ESTUDO DE CASO"];
const CAMPOS = "id, contato_nome, etapa_jornada, etapa_alterada_at, created_at, origem, utm_source, utm_campaign, utm_term, utm_content, nome_anuncio, meta_ad_id, ctwa_clid";

const nomes = nomesAnuncio;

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
  const [invest, setInvest] = useState<Investimento>(null);
  const [investErro, setInvestErro] = useState("");
  const [aberta, setAberta] = useState<string | null>(null);

  // Valor gasto na conta de anúncios no mês (Meta)
  useEffect(() => {
    let vivo = true;
    setInvest(null); setInvestErro("");
    (async () => {
      try {
        const agId = await getAgenciaId();
        const { data: s } = await supabase.auth.getSession();
        const r = await fetch("/api/meta/investimento", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${s?.session?.access_token || ""}` },
          body: JSON.stringify({ mes: mesStr, agencia_id: agId }),
        });
        const j = await r.json();
        if (!vivo) return;
        if (j?.campanhas) {
          setInvest(j);
          // Os IDs que chegaram nos leads ganham o nome direto do Meta (evita a mesma linha aparecer duas vezes)
          const n: Record<string, string> = {};
          for (const it of [...j.campanhas, ...j.conjuntos, ...j.anuncios]) if (it.id && it.nome) n[it.id] = it.nome;
          setNomesMeta(prev => ({ ...prev, ...n }));
        }
        else setInvestErro(j?.error || "Não foi possível buscar o investimento no Meta.");
      } catch { if (vivo) setInvestErro("Não foi possível buscar o investimento no Meta."); }
    })();
    return () => { vivo = false; };
  }, [mesStr]);

  useEffect(() => {
    let vivo = true;
    setDados(null);
    (async () => {
      const agId = await getAgenciaId();
      if (!agId) return;
      const [entraram, resultados, hist] = await Promise.all([
        supabase.from("conversas").select(CAMPOS).eq("agencia_id", agId)
          // Lead do mês: conversa nova no mês, ou contato antigo que voltou pelo anúncio no mês (rastreio_at)
          .or(`and(created_at.gte.${mesStr}-01,created_at.lt.${proxMes}),and(rastreio_at.gte.${mesStr}-01,rastreio_at.lt.${proxMes})`).limit(5000),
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
    const somar = (id: string, campo: "leads" | "agendou" | "reunioes" | "vendas") => {
      const c = dados.conv.get(id);
      if (!c) return;
      const anuncio = deAnuncio(c);
      if (soAnuncios && !anuncio) return;
      const n = nomes(c);
      const bruto = agrupar === "origem" ? n.origem : agrupar === "campanha" ? n.campanha : agrupar === "conjunto" ? n.publico : n.anuncio;
      const nome = bruto || (agrupar === "origem" ? "Sem origem" : "Sem nome registrado");
      const chave = nome.toUpperCase();
      const l = mapa.get(chave) || { nome, leads: 0, agendou: 0, reunioes: 0, vendas: 0, ids: new Set<string>(), brutos: new Set<string>() };
      l[campo]++;
      l.ids.add(id);
      if (bruto) l.brutos.add(bruto);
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

  // Públicos copiados ficam separados (cada cópia é um conjunto com gasto e leads próprios); campanhas e criativos juntam as cópias
  const fmtNome = agrupar === "conjunto" ? norm : limpar;
  const mostrar = (n: string) => (ehId(n) ? (nomesMeta[n] ? fmtNome(nomesMeta[n]) : `ID ${n}`) : n);

  // Gasto do Meta no nível que está sendo visto, por ID e por nome (cópias somam juntas)
  const gastos = useMemo(() => {
    const lista = !invest ? [] : agrupar === "campanha" ? invest.campanhas : agrupar === "conjunto" ? invest.conjuntos : agrupar === "anuncio" ? invest.anuncios : [];
    const porId = new Map<string, number>(), porNome = new Map<string, number>(), nomeDe = new Map<string, string>();
    const leadsMetaNome = new Map<string, number>();
    for (const g of lista) {
      porId.set(g.id, (porId.get(g.id) || 0) + g.gasto);
      const k = (agrupar === "conjunto" ? norm : limpar)(g.nome).toUpperCase();
      porNome.set(k, (porNome.get(k) || 0) + g.gasto);
      leadsMetaNome.set(k, (leadsMetaNome.get(k) || 0) + (g.leadsMeta || 0));
      if (!nomeDe.has(k)) nomeDe.set(k, (agrupar === "conjunto" ? norm : limpar)(g.nome));
    }
    return { porId, porNome, nomeDe, leadsMetaNome, ativo: !!invest && agrupar !== "origem" };
  }, [invest, agrupar]);

  // Depois de trocar ID por nome, junta itens que ficaram com o mesmo nome
  const linhasNomeadas = useMemo(() => {
    const m = new Map<string, Linha>();
    for (const l of linhas) {
      const nome = mostrar(l.nome);
      const k = nome.toUpperCase();
      const a = m.get(k);
      if (a) {
        a.leads += l.leads; a.agendou += l.agendou; a.reunioes += l.reunioes; a.vendas += l.vendas;
        l.ids.forEach(i => a.ids.add(i)); l.brutos.forEach(b => a.brutos.add(b));
      } else m.set(k, { ...l, nome, ids: new Set(l.ids), brutos: new Set(l.brutos) });
    }
    if (gastos.ativo) {
      const usados = new Set<string>();
      m.forEach((l, k) => {
        if (/^(SEM NOME REGISTRADO)$/.test(k)) { l.gasto = null; return; }
        let g = gastos.porNome.get(k);
        if (g !== undefined) usados.add(k);
        else {
          let soma = 0, achou = false;
          l.brutos.forEach(b => { const v = gastos.porId.get(b); if (v !== undefined) { soma += v; achou = true; } });
          g = achou ? soma : 0;
        }
        l.gasto = g;
        l.leadsMeta = gastos.leadsMetaNome.get(k) ?? null;
      });
      // O que gastou no mês e não trouxe nenhum lead registrado também aparece
      gastos.porNome.forEach((g, k) => {
        if (g <= 0 || usados.has(k) || m.has(k)) return;
        m.set(k, { nome: gastos.nomeDe.get(k) || k, leads: 0, agendou: 0, reunioes: 0, vendas: 0, ids: new Set(), brutos: new Set(), gasto: g, leadsMeta: gastos.leadsMetaNome.get(k) ?? null });
      });
    }
    return Array.from(m.values()).sort((a, b) => b.vendas - a.vendas || b.reunioes - a.reunioes || b.leads - a.leads || (b.gasto || 0) - (a.gasto || 0));
  }, [linhas, nomesMeta, gastos]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = linhasNomeadas.reduce((t, l) => ({ leads: t.leads + l.leads, agendou: t.agendou + l.agendou, reunioes: t.reunioes + l.reunioes, vendas: t.vendas + l.vendas }), { leads: 0, agendou: 0, reunioes: 0, vendas: 0 });
  const totalGasto = invest?.total || 0;
  const totalLeadsMeta = (invest?.campanhas || []).reduce((s, c) => s + (c.leadsMeta || 0), 0);
  const visiveis = linhasNomeadas.filter(l => l.leads >= minLeads || l.reunioes > 0 || l.vendas > 0 || (l.gasto || 0) > 0);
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
              {totalGasto > 0 && (
                <span className="ra-dest-d">
                  {brl(totalGasto)} investidos · {totalLeadsMeta} leads no Meta ({custo(totalGasto, totalLeadsMeta)} cada) · {custo(totalGasto, total.reunioes)} por reunião · <b>{custo(totalGasto, total.vendas)} por venda</b>
                </span>
              )}
              {!invest && !investErro && <span className="ra-dest-d">Buscando investimento no Meta…</span>}
              {investErro && <span className="ra-dest-d">{investErro}</span>}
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
                      {gastos.ativo && <>
                        <th className="n">Investido</th><th className="n" title="Formulários enviados que o Meta contou">Leads no Meta</th><th className="n" title="Investido ÷ leads que o Meta contou">Por lead (Meta)</th><th className="n" title="Investido ÷ leads que viraram conversa no mês">Por lead (conversa)</th><th className="n">Por agendamento</th><th className="n">Por reunião</th><th className="n">Por venda</th>
                      </>}
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.map(l => {
                      const rv = pct(l.vendas, l.reunioes), lr = pct(l.reunioes, l.leads);
                      const abertaAqui = aberta === l.nome;
                      const colunas = 7 + (gastos.ativo ? 7 : 0);
                      return (
                        <Fragment key={l.nome}>
                          <tr className={`ra-linha ${l === melhorVenda ? "ra-top" : ""} ${abertaAqui ? "ra-aberta" : ""}`}
                            onClick={() => l.ids.size && setAberta(abertaAqui ? null : l.nome)}
                            tabIndex={l.ids.size ? 0 : -1}
                            onKeyDown={e => { if ((e.key === "Enter" || e.key === " ") && l.ids.size) { e.preventDefault(); setAberta(abertaAqui ? null : l.nome); } }}
                            aria-expanded={l.ids.size ? abertaAqui : undefined}>
                            <td className="ra-nome" title={l.ids.size ? `${l.nome} — clique para ver os leads` : l.nome}>
                              {l.ids.size > 0 && <span className="ra-seta" aria-hidden>{abertaAqui ? "▾" : "▸"}</span>}{l.nome}
                            </td>
                            <td className="n">{l.leads}</td>
                            <td className="n">{l.agendou}</td>
                            <td className="n">{l.reunioes}</td>
                            <td className="n"><b>{l.vendas}</b></td>
                            <td className="n"><span className={`ra-taxa ${rv !== null && rv >= 50 ? "boa" : ""}`}>{rv === null ? "—" : `${rv}%`}</span></td>
                            <td className="n">{lr === null ? "—" : `${lr}%`}</td>
                            {gastos.ativo && <>
                              <td className="n">{l.gasto == null ? "—" : brl(l.gasto)}</td>
                              <td className="n">{l.leadsMeta == null ? "—" : l.leadsMeta}</td>
                              <td className="n">{custo(l.gasto, l.leadsMeta || 0)}</td>
                              <td className="n">{custo(l.gasto, l.leads)}</td>
                              <td className="n">{custo(l.gasto, l.agendou)}</td>
                              <td className="n">{custo(l.gasto, l.reunioes)}</td>
                              <td className="n"><b>{custo(l.gasto, l.vendas)}</b></td>
                            </>}
                          </tr>
                          {abertaAqui && dados && (
                            <tr className="ra-detalhe">
                              <td colSpan={colunas}>
                                <ul className="ra-leads">
                                  {Array.from(l.ids).map(id => dados.conv.get(id)).filter(Boolean).map((c: any) => {
                                    const n = nomes(c);
                                    const marca = dados.vendas.has(c.id) ? "Venda" : dados.reunioes.has(c.id) ? "Reunião" : dados.agendou.has(c.id) ? "Agendou" : "Lead";
                                    return (
                                      <li key={c.id}>
                                        <span className="ra-lead-nome">{c.contato_nome || "Sem nome"}</span>
                                        <span className={`ra-lead-marca m-${marca.toLowerCase()}`}>{marca}</span>
                                        <span className="ra-lead-info">{[n.origem, n.campanha && agrupar !== "campanha" ? `campanha ${mostrar(n.campanha)}` : "", c.etapa_jornada, new Date(c.created_at).toLocaleDateString("pt-BR")].filter(Boolean).join(" · ")}</span>
                                        <span className="ra-lead-links">
                                          <a href={`/inbox?conversa=${c.id}&abrir=rastreio`} target="_blank" rel="noopener" onClick={e => e.stopPropagation()}>Rastreio</a>
                                          <a href={`/inbox?conversa=${c.id}&abrir=chat`} target="_blank" rel="noopener" onClick={e => e.stopPropagation()}>Conversa</a>
                                        </span>
                                      </li>
                                    );
                                  })}
                                </ul>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {escondidas > 0 && <p className="ra-nota">{escondidas} {escondidas === 1 ? "item" : "itens"} com menos de {minLeads} leads e sem reunião ou venda no mês não {escondidas === 1 ? "aparece" : "aparecem"}.</p>}
            <p className="ra-nota">Reuniões e vendas contam no mês em que aconteceram, mesmo que o lead tenha entrado antes; por isso a coluna Leads (só os que entraram no mês) pode ser menor que as reuniões. {agrupar === "conjunto" ? "Públicos copiados (\"— Cópia\") aparecem separados, porque cada cópia é um conjunto com gasto próprio." : "Cópias (\"— Cópia\") contam juntas."} Itens que chegaram só com o ID têm o nome buscado no Meta.{gastos.ativo ? " Investido e Leads no Meta vêm do Meta (formulários enviados no mês). A coluna Leads conta quem virou conversa no mês, inclusive contatos antigos que voltaram pelo formulário (o rastreio deles passa a ser o último); quem enviou o formulário duas vezes ou não chamou no WhatsApp fica de fora. Clique numa linha para ver os leads." : " Clique numa linha para ver os leads."}</p>
          </section>
        </>
      )}
    </div>
  );
}
