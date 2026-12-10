"use client";

import { useState, useEffect } from "react";
import {
  Plus, Trash2, Edit3, Send, Eye, Pause, Play, Copy, Search,
  FileText, Check, X, RefreshCw, MessageCircle, AlertCircle, BarChart2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { supabase, getAgenciaId } from "@/lib/hooks";

interface Relatorio {
  id: string;
  agencia_id: string;
  nome: string;
  nome_cliente: string;
  ad_account_id: string;
  meta_token?: string;
  grupo_id?: string;
  grupo_nome?: string;
  contato_numero?: string;
  template: string;
  periodo: string;
  frequencia: string;
  horario_envio?: string;
  dia_semana?: number;
  ativo: boolean;
  ultimo_envio?: string;
  created_at: string;
}

interface Conexao {
  meta_token: string;
  evolution_url: string;
  evolution_key: string;
  whatsapp_instancia: string;
  whatsapp_conectado: boolean;
  meta_nome?: string;
}

interface ContaAnuncio { id: string; name: string; }
interface GrupoWA { id: string; subject: string; size: number; }

const TEMPLATE_PADRAO = `Boa tarde <PRIMEIRO_NOME>, tudo bem? Passando aqui para lhe encaminhar o seu relatório diário.

📊 *Relatório de Campanhas — Meta ADS*
Cliente: <CA>
Período analisado: <DATA>

📊 *Visão Geral de Performance*
*Impressões*: <IMP>
*Alcance*: <ALCAN>
*Cliques no link*: <CLIQ>
*Frequência*: <FREQUENCIA>
*CTR (Taxa de Clique)*: <CTR>
*CPM (Custo por Mil Impressões)*: <CPM>
_Indicadores gerais de atenção e interesse gerado pela comunicação._

💬 *Resultados de Conversação / Leads*
*Conversas iniciadas*: <ALL_LEADS>
*Custo por conversa*: <ALL_LEADS_COST>
*Taxa de Conversão Clique → Conversa*: <CONV_MSG_CLICK>
_Eficiência em transformar visitantes em potenciais clientes._

🎨 *Top 3 criativos*:
{{top_3_creatives_ranking}}

💰 *Investimento*
*Valor investido*: <INV>

📈 *Relatório Completo em Dashboard*
<LINK_DASH>

💬 *Seu Feedback é Importante*
1. Como está a qualidade desses leads, qualificados?
2. Tivemos alguma boa negociação em andamento?`;

const PERIODOS = [
  { value: "hoje", label: "Hoje" },
  { value: "ontem", label: "Ontem" },
  { value: "ultima_semana", label: "Última semana (Dom - Sab)" },
  { value: "ultimos_7_dias", label: "Últimos 7 dias" },
  { value: "mes_atual", label: "Mês atual" },
  { value: "mes_anterior", label: "Mês anterior" },
];

const FREQUENCIAS = [
  { value: "manual", label: "Manual" },
  { value: "diario", label: "Diário" },
  { value: "semanal", label: "Semanal" },
  { value: "mensal", label: "Mensal (dia 1, mês anterior)" },
];

const DIAS_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

const VARIAVEIS = [
  { var: "<PRIMEIRO_NOME>", desc: "Primeiro nome da cliente" },
  { var: "<CA>", desc: "Nome do cliente" },
  { var: "<DATA>", desc: "Período analisado" },
  { var: "<IMP>", desc: "Impressões" },
  { var: "<ALCAN>", desc: "Alcance" },
  { var: "<CLIQ>", desc: "Cliques no link" },
  { var: "<FREQUENCIA>", desc: "Frequência" },
  { var: "<CTR>", desc: "Taxa de clique" },
  { var: "<CPM>", desc: "Custo por mil impressões" },
  { var: "<ALL_LEADS>", desc: "Conversas/leads" },
  { var: "<ALL_LEADS_COST>", desc: "Custo por conversa" },
  { var: "<CONV_MSG_CLICK>", desc: "Conversão clique → conversa" },
  { var: "{{top_3_creatives_ranking}}", desc: "Top 3 criativos" },
  { var: "<INV>", desc: "Valor investido" },
  { var: "<SALDO>", desc: "Saldo atual" },
  { var: "<LINK_DASH>", desc: "Link do dashboard visual" },
];

export default function RelatoriosMetaPage() {
  const router = useRouter();
  const [relatorios, setRelatorios] = useState<Relatorio[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "ativo" | "pausado">("todos");
  const [filtroFreq, setFiltroFreq] = useState("");

  // Clientes do controle (para vincular)
  const [clientesControle, setClientesControle] = useState<{id:string;nome:string}[]>([]);

  // Conexão
  const [conexao, setConexao] = useState<Conexao | null>(null);
  const [contas, setContas] = useState<ContaAnuncio[]>([]);
  const [grupos, setGrupos] = useState<GrupoWA[]>([]);
  const [loadingContas, setLoadingContas] = useState(false);
  const [loadingGrupos, setLoadingGrupos] = useState(false);

  // Modal
  const [modal, setModal] = useState(false);
  const [editando, setEditando] = useState<Relatorio | null>(null);

  // Form
  const [nome, setNome] = useState("");
  const [nomeCliente, setNomeCliente] = useState("");
  const [adAccountId, setAdAccountId] = useState("");
  const [grupoId, setGrupoId] = useState("");
  const [grupoNome, setGrupoNome] = useState("");
  const [contatoNumero, setContatoNumero] = useState("");
  const [template, setTemplate] = useState(TEMPLATE_PADRAO);
  const [periodo, setPeriodo] = useState("hoje");
  const [frequencia, setFrequencia] = useState("diario");
  const [horarioEnvio, setHorarioEnvio] = useState("17:30");
  const [diaSemana, setDiaSemana] = useState(1);
  const [destinoTipo, setDestinoTipo] = useState<"grupo" | "contato">("grupo");
  const [buscaConta, setBuscaConta] = useState("");
  const [waInstancias, setWaInstancias] = useState<{id:string;nome:string;instancia:string;conectado:boolean}[]>([]);
  const [waInstanciaId, setWaInstanciaId] = useState("");
  const [buscaGrupo, setBuscaGrupo] = useState("");
  const [salvando, setSalvando] = useState(false);


  // Preview
  const [previewMsg, setPreviewMsg] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  // Envio
  const [enviando, setEnviando] = useState<string | null>(null);

  useEffect(() => {
    carregarTudo();
  }, []);

  async function carregarTudo() {
    const agId = await getAgenciaId();

    const [conResult, instanciasResult, relResult, ccResult] = await Promise.all([
      supabase.from("relatorios_conexoes").select("*")
        .eq("agencia_id", agId!).order("created_at", { ascending: false }).limit(1).single(),
      supabase.from("whatsapp_instancias").select("id, nome, instancia, conectado")
        .eq("agencia_id", agId!).order("created_at"),
      supabase.from("relatorios").select("*")
        .eq("agencia_id", agId!).order("created_at", { ascending: false }),
      supabase.from("controle_clientes").select("id, nome")
        .eq("agencia_id", agId!).neq("status", "saiu").order("nome"),
    ]);

    const con = conResult.data;
    if (con) {
      setConexao(con);
      if (con.meta_token) carregarContas(con.meta_token);
      if (con.evolution_url && con.evolution_key && con.whatsapp_instancia) {
        carregarGrupos(con.evolution_url, con.evolution_key, con.whatsapp_instancia);
      }
    }
    setWaInstancias(instanciasResult.data || []);
    setRelatorios(relResult.data || []);
    setClientesControle(ccResult.data || []);
    setLoading(false);
  }

  const [erroContas, setErroContas] = useState("");

  async function carregarContas(token: string, atualizar = false) {
    setLoadingContas(true);
    setErroContas("");
    try {
      const res = await fetch("/api/meta-ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "listar_contas", token, atualizar }),
      });
      const data = await res.json();
      if (Array.isArray(data)) {
        setContas(data);
      } else {
        setErroContas(data.error || "Token expirado ou inválido. Reconecte em Conexões.");
      }
    } catch (err: any) {
      setErroContas("Erro ao carregar contas: " + (err.message || "falha na requisição"));
    }
    setLoadingContas(false);
  }

  async function carregarGrupos(url: string, key: string, instancia: string) {
    setLoadingGrupos(true);
    try {
      const mapaGrupos: Record<string, { id: string; subject: string; size: number }> = {};

      // Buscar cache e fetchAllGroups em paralelo
      const [cacheRes, allGroupsRes] = await Promise.allSettled([
        fetch(`${url}/chat/findChats/${instancia}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: key },
          body: JSON.stringify({}),
        }).then(r => r.json()).catch(() => []),

        fetch(`${url}/group/fetchAllGroups/${instancia}?getParticipants=false`, {
          headers: { apikey: key },
        }).then(r => r.json()).catch(() => []),
      ]);

      // Processar cache (findChats)
      const allChats = cacheRes.status === "fulfilled" && Array.isArray(cacheRes.value) ? cacheRes.value : [];
      allChats
        .filter((c: any) => (c.remoteJid || c.id || "").includes("@g.us"))
        .forEach((c: any) => {
          const id = c.remoteJid || c.id;
          if (id) mapaGrupos[id] = { id, subject: c.pushName || c.name || c.subject || id, size: c.size || 0 };
        });

      // Processar fetchAllGroups (fonte primária — dados diretos do WhatsApp)
      const allGroups = allGroupsRes.status === "fulfilled" && Array.isArray(allGroupsRes.value) ? allGroupsRes.value : [];
      allGroups.forEach((g: any) => {
        const id = g.id || g.jid || "";
        if (id) {
          // fetchAllGroups tem dados mais completos — sobrescreve o cache se existir
          mapaGrupos[id] = { id, subject: g.subject || g.name || id, size: g.size || 0 };
        }
      });

      const lista = Object.values(mapaGrupos)
        .filter(g => g.id)
        .sort((a, b) => a.subject.localeCompare(b.subject));

      setGrupos(lista);
    } catch (e) {
      console.error("Erro ao carregar grupos:", e);
    }
    setLoadingGrupos(false);
  }


  function abrirModal(rel?: Relatorio) {
    if (rel) {
      setEditando(rel);
      setNome(rel.nome);
      setNomeCliente(rel.nome_cliente);
      setAdAccountId(rel.ad_account_id);
      setGrupoId(rel.grupo_id || "");
      setGrupoNome(rel.grupo_nome || "");
      setContatoNumero(rel.contato_numero || "");
      setTemplate(rel.template);
      setPeriodo(rel.periodo);
      setFrequencia(rel.frequencia);
      setHorarioEnvio(rel.horario_envio || "17:30");
      setDiaSemana(rel.dia_semana ?? 1);
      setDestinoTipo(rel.grupo_id ? "grupo" : "contato");
      setWaInstanciaId((rel as any).whatsapp_instancia_id || "");
    } else {
      setEditando(null);
      setNome("");
      setWaInstanciaId("");
      setNomeCliente("");
      setAdAccountId("");
      setGrupoId("");
      setGrupoNome("");
      setContatoNumero("");
      setTemplate(TEMPLATE_PADRAO);
      setPeriodo("hoje");
      setFrequencia("diario");
      setHorarioEnvio("17:30");
      setDiaSemana(1);
      setDestinoTipo("grupo");
    }
    setShowPreview(false);
    setPreviewMsg("");
    setModal(true);
  }

  async function salvar() {
    if (!nome.trim() || !nomeCliente.trim() || !adAccountId.trim()) {
      alert("Preencha nome, cliente e conta de anúncio"); return;
    }
    if (destinoTipo === "grupo" && !grupoId) { alert("Selecione um grupo"); return; }
    if (destinoTipo === "contato" && !contatoNumero) { alert("Informe o número"); return; }

    setSalvando(true);
    const agId = await getAgenciaId();
    const payload = {
      agencia_id: agId,
      nome,
      nome_cliente: nomeCliente,
      ad_account_id: adAccountId,
      meta_token: null,
      grupo_id: destinoTipo === "grupo" ? grupoId : null,
      grupo_nome: destinoTipo === "grupo" ? grupoNome : null,
      contato_numero: destinoTipo === "contato" ? contatoNumero : null,
      template,
      periodo: frequencia === "mensal" ? "mes_anterior" : periodo,
      frequencia,
      horario_envio: horarioEnvio,
      dia_semana: frequencia === "semanal" ? diaSemana : null,
      whatsapp_instancia_id: waInstanciaId || null,
      ativo: true,
    };

    if (editando) {
      await supabase.from("relatorios").update(payload).eq("id", editando.id);
    } else {
      await supabase.from("relatorios").insert(payload);
    }

    setSalvando(false);
    setModal(false);
    carregarTudo();
  }

  async function deletar(id: string) {
    if (!confirm("Deletar este relatório?")) return;
    await supabase.from("relatorios").delete().eq("id", id);
    carregarTudo();
  }

  async function toggleAtivo(rel: Relatorio) {
    await supabase.from("relatorios").update({ ativo: !rel.ativo }).eq("id", rel.id);
    carregarTudo();
  }

  async function enviarAgora(rel: Relatorio) {
    setEnviando(rel.id);
    try {
      const res = await fetch("/api/relatorios/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ relatorio_id: rel.id }),
      });
      const data = await res.json();
      if (data.success) { alert("Relatório enviado!"); carregarTudo(); }
      else alert(data.error || "Erro ao enviar");
    } catch { alert("Erro ao enviar"); }
    setEnviando(null);
  }

  async function verPreview() {
    if (!adAccountId) { alert("Selecione uma conta de anúncio"); return; }
    setPreviewLoading(true);
    setShowPreview(true);

    const agId = await getAgenciaId();
    let relId = editando?.id;

    if (!relId) {
      const { data } = await supabase.from("relatorios").insert({
        agencia_id: agId, nome: nome || "Preview", nome_cliente: nomeCliente || "Cliente",
        ad_account_id: adAccountId, meta_token: null, template, periodo, frequencia: "manual", ativo: false,
      }).select("id").single();
      relId = data?.id;
    } else {
      await supabase.from("relatorios").update({
        nome_cliente: nomeCliente, ad_account_id: adAccountId,
        meta_token: null, template, periodo,
      }).eq("id", relId);
    }

    if (!relId) { setPreviewLoading(false); alert("Erro"); return; }

    try {
      const res = await fetch("/api/relatorios/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ relatorio_id: relId, preview: true }),
      });
      const data = await res.json();
      setPreviewMsg(data.mensagem || data.error || "Erro");
    } catch { setPreviewMsg("Erro ao conectar"); }

    if (!editando) await supabase.from("relatorios").delete().eq("id", relId);
    setPreviewLoading(false);
  }

  async function duplicar(rel: Relatorio) {
    const agId = await getAgenciaId();
    const { id, created_at, ultimo_envio, ...rest } = rel;
    await supabase.from("relatorios").insert({ ...rest, agencia_id: agId, nome: `${rel.nome} (cópia)`, ativo: false });
    carregarTudo();
  }

  const filtrados = relatorios.filter(r => {
    if (busca && !r.nome.toLowerCase().includes(busca.toLowerCase()) && !r.nome_cliente.toLowerCase().includes(busca.toLowerCase())) return false;
    if (filtroStatus === "ativo" && !r.ativo) return false;
    if (filtroStatus === "pausado" && r.ativo) return false;
    if (filtroFreq && r.frequencia !== filtroFreq) return false;
    return true;
  });

  const fmtData = (d?: string) => {
    if (!d) return "—";
    const dt = new Date(d);
    return `${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")} - ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
  };

  const semConexao = !conexao?.meta_token;
  const semWhatsApp = !conexao?.evolution_url || !conexao?.whatsapp_instancia;

  return (
    <div className="animate-in">
      <div className="breadcrumb">
        <a href="/">Início</a><span>›</span>
        <span className="current">Relatórios Meta</span>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <h1 style={{ fontSize: "22px", fontWeight: "600" }}>Relatórios</h1>
        <button className="btn-primary" onClick={() => abrirModal()} disabled={semConexao}
          style={{ cursor: semConexao ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: "6px", opacity: semConexao ? 0.5 : 1 }}>
          <Plus size={14} /> Criar Relatório
        </button>
      </div>

      {/* Alerta sem conexão */}
      {semConexao && (
        <div style={{
          background: "rgba(194,98,14,0.08)", border: "1px solid rgba(194,98,14,0.2)",
          borderRadius: "10px", padding: "16px 20px", marginBottom: "20px",
          display: "flex", alignItems: "center", gap: "12px",
        }}>
          <AlertCircle size={18} style={{ color: "#C2620E", flexShrink: 0 }} />
          <div>
            <p style={{ fontSize: "13px", fontWeight: "600", color: "#0A1826" }}>Configure suas conexões primeiro</p>
            <p style={{ fontSize: "12px", color: "#4A5B6C" }}>
              Acesse <a href="/relatorios-meta/conexoes" style={{ color: "#1C6CA6", textDecoration: "underline" }}>Conexões</a> para conectar o Facebook e o WhatsApp antes de criar relatórios.
            </p>
          </div>
        </div>
      )}

      {/* Filtros */}
      <div style={{ display: "flex", gap: "12px", marginBottom: "20px", flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1, minWidth: "200px" }}>
          <Search size={14} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#4A5B6C" }} />
          <input className="form-input" placeholder="Pesquisar..." value={busca} onChange={e => setBusca(e.target.value)} style={{ paddingLeft: "34px" }} />
        </div>
        <select className="form-input" style={{ width: "160px" }} value={filtroStatus} onChange={e => setFiltroStatus(e.target.value as any)}>
          <option value="todos">Todos os status</option>
          <option value="ativo">Ativos</option>
          <option value="pausado">Pausados</option>
        </select>
        <select className="form-input" style={{ width: "160px" }} value={filtroFreq} onChange={e => setFiltroFreq(e.target.value)}>
          <option value="">Todas frequências</option>
          {FREQUENCIAS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
        <span style={{ fontSize: "12px", color: "#4A5B6C" }}>{filtrados.length} registro(s)</span>
      </div>

      {/* Tabela */}
      {loading ? (
        <p style={{ color: "#4A5B6C", fontSize: "13px" }}>Carregando...</p>
      ) : filtrados.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "40px" }}>
          <FileText size={32} style={{ color: "#E6EBF0", margin: "0 auto 12px" }} />
          <p style={{ color: "#4A5B6C", fontSize: "14px" }}>Nenhum relatório criado ainda.</p>
          {!semConexao && (
            <button className="btn-primary" onClick={() => abrirModal()} style={{ cursor: "pointer", marginTop: "12px" }}>
              <Plus size={14} /> Criar primeiro relatório
            </button>
          )}
        </div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #E6EBF0" }}>
                {["Status", "Criação", "Nome", "Cliente", "Destino", "Frequência", "Período", "Último envio", "Ações"].map(h => (
                  <th key={h} style={{ padding: "10px 14px", textAlign: "left", fontSize: "11px", color: "#4A5B6C", fontWeight: "600" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtrados.map(rel => (
                <tr key={rel.id} style={{ borderBottom: "1px solid #FFFFFF" }}>
                  <td style={{ padding: "10px 14px" }}>
                    <div style={{ width: "10px", height: "10px", borderRadius: "50%", background: rel.ativo ? "#1E6B52" : "#B42318" }} />
                  </td>
                  <td style={{ padding: "10px 14px", color: "#4A5B6C", fontSize: "12px" }}>{fmtData(rel.created_at)}</td>
                  <td style={{ padding: "10px 14px", fontWeight: "600", color: "#0A1826" }}>{rel.nome}</td>
                  <td style={{ padding: "10px 14px", color: "#4A5B6C" }}>
                    {rel.nome_cliente}
                    <br /><span style={{ fontSize: "11px", color: "#4A5B6C" }}>{rel.ad_account_id}</span>
                  </td>
                  <td style={{ padding: "10px 14px", color: "#4A5B6C", fontSize: "12px" }}>{rel.grupo_nome || rel.contato_numero || "—"}</td>
                  <td style={{ padding: "10px 14px" }}>
                    <span style={{
                      fontSize: "11px", padding: "3px 8px", borderRadius: "12px",
                      background: rel.frequencia === "diario" ? "rgba(41,171,226,0.1)" : rel.frequencia === "semanal" ? "rgba(194,98,14,0.1)" : "rgba(160,160,160,0.1)",
                      color: rel.frequencia === "diario" ? "#1C6CA6" : rel.frequencia === "semanal" ? "#C2620E" : "#4A5B6C",
                    }}>{FREQUENCIAS.find(f => f.value === rel.frequencia)?.label || rel.frequencia}</span>
                  </td>
                  <td style={{ padding: "10px 14px", color: "#4A5B6C", fontSize: "12px" }}>{PERIODOS.find(p => p.value === rel.periodo)?.label || rel.periodo}</td>
                  <td style={{ padding: "10px 14px", color: "#4A5B6C", fontSize: "12px" }}>{fmtData(rel.ultimo_envio)}</td>
                  <td style={{ padding: "10px 14px" }}>
                    <div style={{ display: "flex", gap: "4px" }}>
                      <button onClick={() => enviarAgora(rel)} disabled={enviando === rel.id} title="Enviar agora"
                        style={{ background: "rgba(41,171,226,0.1)", border: "1px solid rgba(41,171,226,0.2)", borderRadius: "6px", padding: "6px", cursor: "pointer", color: "#1C6CA6" }}>
                        {enviando === rel.id ? <RefreshCw size={13} className="spin" /> : <Send size={13} />}
                      </button>
                      <button onClick={() => router.push(`/relatorios-meta/dashboard?id=${rel.id}`)} title="Dashboard"
                        style={{ background: "rgba(41,171,226,0.1)", border: "1px solid rgba(41,171,226,0.2)", borderRadius: "6px", padding: "6px", cursor: "pointer", color: "#1C6CA6" }}>
                        <BarChart2 size={13} />
                      </button>
                      <button onClick={() => abrirModal(rel)} title="Editar"
                        style={{ background: "rgba(160,160,160,0.1)", border: "1px solid #E6EBF0", borderRadius: "6px", padding: "6px", cursor: "pointer", color: "#4A5B6C" }}>
                        <Edit3 size={13} />
                      </button>
                      <button onClick={() => toggleAtivo(rel)} title={rel.ativo ? "Pausar" : "Ativar"}
                        style={{ background: "rgba(160,160,160,0.1)", border: "1px solid #E6EBF0", borderRadius: "6px", padding: "6px", cursor: "pointer", color: rel.ativo ? "#C2620E" : "#1E6B52" }}>
                        {rel.ativo ? <Pause size={13} /> : <Play size={13} />}
                      </button>
                      <button onClick={() => duplicar(rel)} title="Duplicar"
                        style={{ background: "rgba(160,160,160,0.1)", border: "1px solid #E6EBF0", borderRadius: "6px", padding: "6px", cursor: "pointer", color: "#4A5B6C" }}>
                        <Copy size={13} />
                      </button>
                      <button onClick={() => deletar(rel.id)} title="Deletar"
                        style={{ background: "rgba(180,35,24,0.1)", border: "1px solid rgba(180,35,24,0.2)", borderRadius: "6px", padding: "6px", cursor: "pointer", color: "#B42318" }}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Criar/Editar */}
      {modal && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 999,
          display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "40px 20px", overflowY: "auto",
        }}>
          <div style={{
            background: "#FFFFFF", border: "1px solid #E6EBF0", borderRadius: "12px",
            width: "100%", maxWidth: "900px", padding: "28px",
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
              <h2 style={{ fontSize: "18px", fontWeight: "600" }}>{editando ? "Editar Relatório" : "Criar Relatório"}</h2>
              <button onClick={() => setModal(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "#4A5B6C" }}><X size={20} /></button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "20px" }}>
              <div className="form-group">
                <label className="form-label">Nome do relatório</label>
                <input className="form-input" placeholder="Ex: RELATÓRIO FULANA" value={nome} onChange={e => setNome(e.target.value)} />
              </div>
              <div className="form-group">
                <label className="form-label">Nome do cliente</label>
                <div style={{ display:"flex", gap:"6px" }}>
                  <input className="form-input" style={{ flex:1 }} placeholder="Ex: Adriana" value={nomeCliente} onChange={e => setNomeCliente(e.target.value)} />
                  <select className="form-input" style={{ width:"auto", minWidth:"140px" }} value="" onChange={e => { if (e.target.value) setNomeCliente(e.target.value); }}>
                    <option value="">Vincular cliente...</option>
                    {clientesControle.map(c => <option key={c.id} value={c.nome}>{c.nome}</option>)}
                  </select>
                </div>
              </div>
            </div>


            {/* Conta de anúncio — puxa do Facebook conectado em Conexões */}
            <div className="form-group" style={{ marginBottom: "20px" }}>
              <label className="form-label">Conta de Anúncio</label>
              {loadingContas ? (
                <p style={{ fontSize: "12px", color: "#4A5B6C" }}>Carregando contas do Facebook...</p>
              ) : erroContas ? (
                <div>
                  <div style={{ padding: "12px 14px", background: "rgba(180,35,24,0.1)", border: "1px solid rgba(180,35,24,0.2)", borderRadius: "8px", marginBottom: "8px" }}>
                    <p style={{ fontSize: "12px", color: "#B42318", marginBottom: "6px" }}>{erroContas}</p>
                    <a href="/relatorios-meta/conexoes" style={{ fontSize: "12px", color: "#1C6CA6", textDecoration: "underline" }}>Ir para Conexões e reconectar</a>
                  </div>
                  <input className="form-input" placeholder="act_1234567890 (manual)" value={adAccountId} onChange={e => setAdAccountId(e.target.value)} />
                </div>
              ) : contas.length === 0 ? (
                <div>
                  <input className="form-input" placeholder="act_1234567890" value={adAccountId} onChange={e => setAdAccountId(e.target.value)} />
                  <p style={{ fontSize: "11px", color: "#4A5B6C", marginTop: "4px" }}>
                    Nenhuma conta encontrada. Verifique a conexão em <a href="/relatorios-meta/conexoes" style={{ color: "#1C6CA6" }}>Conexões</a>.
                  </p>
                </div>
              ) : (
                <div>
                  <div style={{ display: "flex", gap: "6px", marginBottom: "8px", alignItems: "center" }}>
                    <input className="form-input" placeholder="Pesquisar conta..." value={buscaConta} onChange={e => setBuscaConta(e.target.value)}
                      style={{ flex: 1 }} />
                    <button type="button" onClick={() => conexao?.meta_token && carregarContas(conexao.meta_token, true)}
                      title="Buscar de novo na Meta (contas novas aparecem aqui)"
                      style={{ fontSize: "11px", color: "#1C6CA6", background: "none", border: "none", cursor: "pointer", whiteSpace: "nowrap" }}>
                      Atualizar lista
                    </button>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px", maxHeight: "180px", overflowY: "auto" }}>
                    {contas.filter(c => c.name.toLowerCase().includes(buscaConta.toLowerCase()) || c.id.includes(buscaConta)).map(c => (
                      <button key={c.id} onClick={() => setAdAccountId(c.id)}
                        style={{
                          display: "flex", justifyContent: "space-between", alignItems: "center",
                          padding: "10px 14px", background: adAccountId === c.id ? "rgba(41,171,226,0.1)" : "#FFFFFF",
                          border: `1px solid ${adAccountId === c.id ? "#1C6CA6" : "#E6EBF0"}`,
                          borderRadius: "8px", cursor: "pointer", textAlign: "left", color: "#0A1826", fontSize: "12px",
                        }}>
                        <span style={{ fontWeight: adAccountId === c.id ? "600" : "400" }}>{c.name}</span>
                        <span style={{ color: "#4A5B6C", fontSize: "11px" }}>{c.id}</span>
                      </button>
                    ))}
                  </div>

                </div>
              )}
            </div>

            {/* Instância WhatsApp */}
            {waInstancias.length > 0 && (
              <div className="form-group" style={{ marginBottom: "20px" }}>
                <label className="form-label">WhatsApp (instância)</label>
                <select className="form-input" value={waInstanciaId} onChange={e => {
                  setWaInstanciaId(e.target.value);
                  const inst = waInstancias.find(i => i.id === e.target.value);
                  if (inst && conexao) {
                    const url = (conexao as any).evolution_url;
                    const key = (conexao as any).evolution_key;
                    if (url && key) carregarGrupos(url, key, inst.instancia);
                  }
                }}>
                  <option value="">Selecione uma instância...</option>
                  {waInstancias.map(inst => (
                    <option key={inst.id} value={inst.id}>
                      {inst.nome} {inst.conectado ? "● Conectado" : "○ Desconectado"}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Destino WhatsApp — puxa grupos da conexão */}
            <div style={{ marginBottom: "20px" }}>
              <label className="form-label">Enviar para</label>
              <div style={{ display: "flex", gap: "8px", marginBottom: "8px" }}>
                <button onClick={() => setDestinoTipo("grupo")} style={{
                  padding: "6px 16px", borderRadius: "6px", fontSize: "12px", cursor: "pointer",
                  background: destinoTipo === "grupo" ? "rgba(41,171,226,0.15)" : "#FFFFFF",
                  border: `1px solid ${destinoTipo === "grupo" ? "#1C6CA6" : "#E6EBF0"}`, color: destinoTipo === "grupo" ? "#1C6CA6" : "#4A5B6C",
                }}><MessageCircle size={12} style={{ marginRight: "4px", verticalAlign: "middle" }} /> Grupo</button>
                <button onClick={() => setDestinoTipo("contato")} style={{
                  padding: "6px 16px", borderRadius: "6px", fontSize: "12px", cursor: "pointer",
                  background: destinoTipo === "contato" ? "rgba(41,171,226,0.15)" : "#FFFFFF",
                  border: `1px solid ${destinoTipo === "contato" ? "#1C6CA6" : "#E6EBF0"}`, color: destinoTipo === "contato" ? "#1C6CA6" : "#4A5B6C",
                }}>Contato</button>
              </div>

              {destinoTipo === "grupo" ? (
                loadingGrupos ? (
                  <p style={{ fontSize: "12px", color: "#4A5B6C" }}>Carregando grupos...</p>
                ) : grupos.length === 0 ? (
                  <div>
                    {semWhatsApp ? (
                      <p style={{ fontSize: "12px", color: "#C2620E" }}>
                        WhatsApp não conectado. Conecte em <a href="/relatorios-meta/conexoes" style={{ color: "#1C6CA6", textDecoration: "underline" }}>Conexões</a> primeiro.
                      </p>
                    ) : (
                      <>
                        <input className="form-input" placeholder="ID do grupo" value={grupoId} onChange={e => setGrupoId(e.target.value)} />
                        <p style={{ fontSize: "11px", color: "#4A5B6C", marginTop: "4px" }}>Nenhum grupo encontrado. Verifique a conexão em <a href="/relatorios-meta/conexoes" style={{ color: "#1C6CA6" }}>Conexões</a>.</p>
                      </>
                    )}
                  </div>
                ) : (
                  <div>
                    <input className="form-input" placeholder="Pesquisar grupo..." value={buscaGrupo} onChange={e => setBuscaGrupo(e.target.value)}
                      style={{ marginBottom: "8px" }} />
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", maxHeight: "180px", overflowY: "auto" }}>
                      {grupos.filter(g => g.subject.toLowerCase().includes(buscaGrupo.toLowerCase())).map(g => (
                        <button key={g.id} onClick={() => { setGrupoId(g.id); setGrupoNome(g.subject); }}
                          style={{
                            display: "flex", justifyContent: "space-between", padding: "10px 14px",
                            background: grupoId === g.id ? "rgba(41,171,226,0.1)" : "#FFFFFF",
                            border: `1px solid ${grupoId === g.id ? "#1C6CA6" : "#E6EBF0"}`,
                            borderRadius: "8px", cursor: "pointer", textAlign: "left", color: "#0A1826", fontSize: "12px",
                          }}>
                          <span style={{ fontWeight: grupoId === g.id ? "600" : "400" }}>{g.subject}</span>
                          <span style={{ color: "#4A5B6C", fontSize: "11px" }}>{g.size} membros</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              ) : (
                <input className="form-input" placeholder="5511999999999" value={contatoNumero} onChange={e => setContatoNumero(e.target.value)} />
              )}
            </div>

            {/* Agendamento */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px", marginBottom: "20px" }}>
              <div className="form-group">
                <label className="form-label">Período dos dados</label>
                {frequencia === "mensal" ? (
                  <div className="form-input" style={{ background:"#F6F9FC", color:"#4A5B6C", cursor:"not-allowed" }}>
                    Mês anterior (automático)
                  </div>
                ) : (
                  <select className="form-input" value={periodo} onChange={e => setPeriodo(e.target.value)}>
                    {PERIODOS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                )}
              </div>
              <div className="form-group">
                <label className="form-label">Frequência de envio</label>
                <select className="form-input" value={frequencia} onChange={e => { setFrequencia(e.target.value); if (e.target.value === "mensal") setPeriodo("mes_anterior"); }}>
                  {FREQUENCIAS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Horário de envio</label>
                <input className="form-input" type="time" value={horarioEnvio} onChange={e => setHorarioEnvio(e.target.value)} />
              </div>
            </div>

            {frequencia === "semanal" && (
              <div className="form-group" style={{ marginBottom: "20px" }}>
                <label className="form-label">Dia da semana</label>
                <select className="form-input" style={{ width: "200px" }} value={diaSemana} onChange={e => setDiaSemana(Number(e.target.value))}>
                  {DIAS_SEMANA.map((d, i) => <option key={i} value={i}>{d}</option>)}
                </select>
              </div>
            )}

            {/* Template */}
            <div className="form-group" style={{ marginBottom: "16px" }}>
              <label className="form-label">Template da mensagem</label>
              <textarea className="form-input" rows={16} value={template} onChange={e => setTemplate(e.target.value)}
                style={{ resize: "vertical", fontFamily: "monospace", fontSize: "12px", lineHeight: "1.6" }} />
            </div>

            {/* Variáveis */}
            <div style={{ background: "#FFFFFF", border: "1px solid #E6EBF0", borderRadius: "8px", padding: "12px 16px", marginBottom: "20px" }}>
              <p style={{ fontSize: "11px", fontWeight: "600", color: "#4A5B6C", marginBottom: "8px" }}>Variáveis (clique para inserir):</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {VARIAVEIS.map(v => (
                  <button key={v.var} onClick={() => setTemplate(t => t + v.var)} title={v.desc}
                    style={{
                      padding: "3px 8px", borderRadius: "4px", fontSize: "11px", cursor: "pointer",
                      background: "rgba(41,171,226,0.1)", border: "1px solid rgba(41,171,226,0.2)",
                      color: "#1C6CA6", fontFamily: "monospace",
                    }}>{v.var}</button>
                ))}
              </div>
            </div>

            {/* Preview */}
            {showPreview && (
              <div style={{ background: "#F6F9FC", border: "1px solid #E6EBF0", borderRadius: "8px", padding: "16px", marginBottom: "20px", maxHeight: "300px", overflowY: "auto" }}>
                <p style={{ fontSize: "11px", fontWeight: "600", color: "#1C6CA6", marginBottom: "8px" }}>Preview:</p>
                {previewLoading ? (
                  <p style={{ color: "#4A5B6C", fontSize: "12px" }}>Gerando...</p>
                ) : (
                  <pre style={{ fontSize: "12px", color: "#d0d0d0", whiteSpace: "pre-wrap", fontFamily: "monospace", lineHeight: "1.6", margin: 0 }}>{previewMsg}</pre>
                )}
              </div>
            )}

            {/* Ações */}
            <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
              <button className="btn-ghost" onClick={() => setModal(false)} style={{ cursor: "pointer" }}>Cancelar</button>
              <button className="btn-secondary" onClick={verPreview} disabled={previewLoading} style={{ cursor: "pointer" }}>
                <Eye size={13} /> Preview
              </button>
              <button className="btn-primary" onClick={salvar} disabled={salvando} style={{ cursor: "pointer" }}>
                <Check size={14} /> {salvando ? "Salvando..." : editando ? "Salvar" : "Criar relatório"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
