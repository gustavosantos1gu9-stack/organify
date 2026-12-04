"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase, getAgenciaId } from "@/lib/hooks";

/**
 * Ranking de públicos (conjuntos), criativos (anúncios) e campanhas:
 * leads que entraram no mês e até onde chegaram (agendou, reunião realizada, venda).
 * Base: conversas do WhatsApp com os dados do anúncio (UTMs / anúncio de clique para WhatsApp).
 */

type Agrupar = "conjunto" | "anuncio" | "campanha";
type Linha = { nome: string; leads: number; agendou: number; reunioes: number; vendas: number };

const EQUIPE = ["Caroline Carneiro", "Salx Digital Suporte", "Nicolas Kich", "Nico", "Jacqueline Soares Beauty", "Lala"];
const FONTES_ANUNCIO = ["ig", "instagram", "facebook", "fb", "meta", "an", "msg", "whatsapp_ads"];
const NAO_ANUNCIO = ["BIO", "SOCIAL SELLING", "ESTUDO DE CASO"];

// "AD1 VIDEO — Cópia — Cópia" e "AD1 VIDEO" contam juntos
const limpar = (s: string | null | undefined) =>
  (s || "").replace(/\s*[—-]\s*c[óo]pia/gi, "").replace(/\s+/g, " ").trim();
const ehId = (s: string) => /^\d{10,}$/.test(s);

function nomes(c: any) {
  const term = limpar(c.utm_term), content = limpar(c.utm_content), ad = limpar(c.nome_anuncio);
  // Formulário/WhatsApp guardam conjunto no utm_content e o anúncio em nome_anuncio
  const conjunto = term || (ad && content ? content : "");
  const anuncio = ad || content;
  return { conjunto, anuncio, campanha: limpar(c.utm_campaign) };
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);

export default function RankingAnuncios({ mesStr, proxMes }: { mesStr: string; proxMes: string }) {
  const [conversas, setConversas] = useState<any[] | null>(null);
  const [agrupar, setAgrupar] = useState<Agrupar>("conjunto");
  const [soAnuncios, setSoAnuncios] = useState(true);
  const [minLeads, setMinLeads] = useState(3);

  useEffect(() => {
    let vivo = true;
    setConversas(null);
    (async () => {
      const agId = await getAgenciaId();
      if (!agId) return;
      const { data } = await supabase.from("conversas")
        .select("id, contato_nome, etapa_jornada, utm_source, utm_campaign, utm_term, utm_content, nome_anuncio, meta_ad_id, ctwa_clid")
        .eq("agencia_id", agId)
        .gte("created_at", `${mesStr}-01`).lt("created_at", proxMes)
        .limit(5000);
      if (vivo) setConversas((data || []).filter(c => !EQUIPE.includes((c.contato_nome || "").trim())));
    })();
    return () => { vivo = false; };
  }, [mesStr, proxMes]);

  const linhas = useMemo(() => {
    const mapa = new Map<string, Linha>();
    for (const c of conversas || []) {
      const n = nomes(c);
      const deAnuncio = !!(c.meta_ad_id || c.ctwa_clid || c.nome_anuncio)
        || (FONTES_ANUNCIO.includes((c.utm_source || "").toLowerCase()) && !NAO_ANUNCIO.includes(n.campanha.toUpperCase()));
      if (soAnuncios && !deAnuncio) continue;
      const bruto = agrupar === "conjunto" ? n.conjunto : agrupar === "anuncio" ? n.anuncio : n.campanha;
      const nome = !bruto ? (deAnuncio ? "Sem nome registrado" : "Fora de anúncio") : ehId(bruto) ? `ID ${bruto}` : bruto;
      const chave = nome.toUpperCase();
      const l = mapa.get(chave) || { nome, leads: 0, agendou: 0, reunioes: 0, vendas: 0 };
      const e = c.etapa_jornada || "";
      l.leads++;
      if (["Agendou", "Compareceu", "Fechou", "Comprou"].includes(e)) l.agendou++;
      if (["Compareceu", "Fechou", "Comprou"].includes(e)) l.reunioes++;
      if (["Fechou", "Comprou"].includes(e)) l.vendas++;
      mapa.set(chave, l);
    }
    return Array.from(mapa.values())
      .sort((a, b) => b.vendas - a.vendas || b.reunioes - a.reunioes || b.leads - a.leads);
  }, [conversas, agrupar, soAnuncios]);

  const total = linhas.reduce((t, l) => ({ leads: t.leads + l.leads, agendou: t.agendou + l.agendou, reunioes: t.reunioes + l.reunioes, vendas: t.vendas + l.vendas }), { leads: 0, agendou: 0, reunioes: 0, vendas: 0 });
  const visiveis = linhas.filter(l => l.leads >= minLeads);
  const escondidas = linhas.length - visiveis.length;

  // Destaques: entre os que têm volume mínimo, melhor taxa lead → venda e lead → reunião
  const comVolume = visiveis.filter(l => !/^(Sem nome registrado|Fora de anúncio)$/.test(l.nome));
  const melhorVenda = [...comVolume].filter(l => l.vendas > 0).sort((a, b) => b.vendas / b.leads - a.vendas / a.leads)[0];
  const melhorReuniao = [...comVolume].filter(l => l.reunioes > 0).sort((a, b) => b.reunioes / b.leads - a.reunioes / a.leads)[0];

  const titulo = agrupar === "conjunto" ? "Públicos (conjuntos de anúncios)" : agrupar === "anuncio" ? "Criativos (anúncios)" : "Campanhas";

  return (
    <div className="rv-view ra">
      <div className="ra-controles">
        <div className="ra-grupo" role="tablist" aria-label="Agrupar por">
          {([["conjunto", "Públicos"], ["anuncio", "Criativos"], ["campanha", "Campanhas"]] as [Agrupar, string][]).map(([v, r]) => (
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

      {conversas === null ? <section className="rv-card"><p className="ra-vazio">Carregando…</p></section> : (
        <>
          <section className="ra-destaques">
            <div className="rv-card ra-dest">
              <span className="ra-dest-l">Leads de {soAnuncios ? "anúncio" : "todas as origens"}</span>
              <strong>{total.leads}</strong>
              <span className="ra-dest-d">{total.reunioes} reuniões · {total.vendas} vendas · {pct(total.vendas, total.leads) ?? 0}% viram venda</span>
            </div>
            <div className="rv-card ra-dest">
              <span className="ra-dest-l">Melhor em vendas</span>
              <strong className="ra-dest-nome">{melhorVenda ? melhorVenda.nome : "—"}</strong>
              <span className="ra-dest-d">{melhorVenda ? `${melhorVenda.vendas} vendas em ${melhorVenda.leads} leads (${pct(melhorVenda.vendas, melhorVenda.leads)}%)` : "Nenhuma venda no mês"}</span>
            </div>
            <div className="rv-card ra-dest">
              <span className="ra-dest-l">Melhor em reuniões</span>
              <strong className="ra-dest-nome">{melhorReuniao ? melhorReuniao.nome : "—"}</strong>
              <span className="ra-dest-d">{melhorReuniao ? `${melhorReuniao.reunioes} reuniões em ${melhorReuniao.leads} leads (${pct(melhorReuniao.reunioes, melhorReuniao.leads)}%)` : "Nenhuma reunião no mês"}</span>
            </div>
          </section>

          <section className="rv-card rv-card-tabela">
            <div className="rv-card-h">
              <h3>{titulo}</h3>
              <span className="rv-card-sub">Leads que entraram no mês e até onde chegaram</span>
            </div>
            {visiveis.length === 0 ? <p className="ra-vazio">Nenhum lead {soAnuncios ? "de anúncio " : ""}com pelo menos {minLeads} {minLeads === 1 ? "contato" : "contatos"} neste mês.</p> : (
              <div className="ra-rolagem">
                <table className="rv-tabela ra-tabela">
                  <thead>
                    <tr>
                      <th>{agrupar === "conjunto" ? "Público" : agrupar === "anuncio" ? "Criativo" : "Campanha"}</th>
                      <th className="n">Leads</th><th className="n">Agendaram</th><th className="n">Reuniões</th><th className="n">Vendas</th>
                      <th className="n">Lead → reunião</th><th className="n">Reunião → venda</th><th className="n">Lead → venda</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.map(l => {
                      const lr = pct(l.reunioes, l.leads), rv = pct(l.vendas, l.reunioes), lv = pct(l.vendas, l.leads);
                      return (
                        <tr key={l.nome} className={l === melhorVenda ? "ra-top" : ""}>
                          <td className="ra-nome" title={l.nome}>{l.nome}</td>
                          <td className="n">{l.leads}</td>
                          <td className="n">{l.agendou}</td>
                          <td className="n">{l.reunioes}</td>
                          <td className="n"><b>{l.vendas}</b></td>
                          <td className="n">{lr === null ? "—" : `${lr}%`}</td>
                          <td className="n">{rv === null ? "—" : `${rv}%`}</td>
                          <td className="n"><span className={`ra-taxa ${lv !== null && lv >= 10 ? "boa" : ""}`}>{lv === null ? "—" : `${lv}%`}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {escondidas > 0 && <p className="ra-nota">{escondidas} {escondidas === 1 ? "item com" : "itens com"} menos de {minLeads} leads não {escondidas === 1 ? "aparece" : "aparecem"}. Mude o mínimo acima para ver.</p>}
            <p className="ra-nota">Cópias do mesmo anúncio ou conjunto ("— Cópia") contam juntas. Itens que aparecem só com o número (ID) chegaram sem o nome do anúncio, porque o link do anúncio não preencheu os parâmetros.</p>
          </section>
        </>
      )}
    </div>
  );
}
