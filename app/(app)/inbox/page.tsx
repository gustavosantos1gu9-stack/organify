"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { limpar, norm, ehId, nomesAnuncio } from "@/lib/anuncios";
import { Search, RefreshCw, Eye, Send, X, Filter, MessageCircle, ChevronDown, UserPlus, Upload, Zap, AlertTriangle } from "lucide-react";
import { supabase, getAgenciaId } from "@/lib/hooks";

interface Conversa {
  id: string; contato_numero: string; contato_nome: string; contato_foto?: string;
  contato_jid?: string; ultima_mensagem: string; ultima_mensagem_at: string;
  primeira_mensagem_at?: string; etapa_alterada_at?: string; nao_lidas: number;
  origem?: string; etapa_jornada?: string; leadgen_id?: string; utm_source?: string; utm_medium?: string;
  utm_campaign?: string; utm_content?: string; utm_term?: string; link_nome?: string; fbclid?: string;
  nome_anuncio?: string; created_at: string; finalizado_at?: string | null; agendou_at?: string | null;
}
interface Mensagem {
  id: string; de_mim: boolean; tipo: string; conteudo: string;
  mensagem_id: string; created_at: string;
}
interface EtapaJornada {
  id: string; nome: string; evento_conversao?: string; ordem: number;
}

const CORES_ETAPA: Record<string,string> = {
  "Fez Contato": "var(--text-secondary)",
  "Entrou em contato": "var(--text-secondary)",
  "Qualificado": "var(--brand)",
  "Agendou": "var(--caution-text)",
  "Compareceu": "var(--oscillating-text)",
  "Fechou": "var(--success)",
  "Comprou": "var(--success)",
  "Perdido": "var(--alert-text)",
};

function getCorEtapa(etapa?: string) {
  if (!etapa) return "var(--text-secondary)";
  return CORES_ETAPA[etapa] || "var(--brand)";
}

function formatarNumero(n: string) {
  const d = (n||"").replace(/\D/g,"");
  if (d.startsWith("55") && d.length===13) return `(${d.slice(2,4)}) ${d.slice(4,9)}-${d.slice(9)}`;
  if (d.startsWith("55") && d.length===12) return `(${d.slice(2,4)}) ${d.slice(4,8)}-${d.slice(8)}`;
  return n;
}

function toLocalDate(iso: string) {
  if (!iso) return "";
  // Se já tem offset -03:00 (BRT), extrair a data local direto
  const matchBRT = iso.match(/^(\d{4}-\d{2}-\d{2})T[\d:.]*-03:00$/);
  if (matchBRT) return matchBRT[1];
  // Para qualquer outro formato com T (UTC +00:00 ou outro offset), converter para BRT (-3h)
  if (iso.includes("T")) {
    const d = new Date(iso);
    if (!isNaN(d.getTime())) {
      const brt = new Date(d.getTime() - 3 * 60 * 60 * 1000);
      return `${brt.getUTCFullYear()}-${String(brt.getUTCMonth()+1).padStart(2,"0")}-${String(brt.getUTCDate()).padStart(2,"0")}`;
    }
  }
  // Só data, retornar direto
  return iso.split(" ")[0].split("T")[0];
}

function formatarData(d: string) {
  if (!d) return "—";
  return new Date(d).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"2-digit",hour:"2-digit",minute:"2-digit"});
}

function Avatar({ nome, foto, size=32 }: { nome: string; foto?: string; size?: number }) {
  const cores = ["var(--brand)","#1C6CA6","var(--oscillating-text)","var(--caution-text)","#B4387A","#2A8FA8","var(--alert-text)"];
  const cor = cores[(nome||"").charCodeAt(0) % cores.length];
  if (foto) return <img src={foto} alt={nome} style={{ width:size, height:size, borderRadius:"50%", objectFit:"cover", flexShrink:0 }}/>;
  return <div style={{ width:size, height:size, borderRadius:"50%", background:cor, display:"flex", alignItems:"center", justifyContent:"center", fontSize:size*0.38, fontWeight:"700", color:"#fff", flexShrink:0 }}>{(nome||"?").charAt(0).toUpperCase()}</div>;
}

function OrigemBadge({ origem }: { origem?: string }) {
  if (!origem || origem==="Não Rastreada") return <span style={{ fontSize:"11px", color:"var(--text-secondary)" }}>Não rastreada</span>;
  if (origem==="Meta Ads") return (
    <span style={{ fontSize:"11px", display:"inline-flex", alignItems:"center", gap:"3px" }}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2z" fill="#1877f2"/>
        <path d="M15.5 8H13.5V7C13.5 6.448 13.948 6 14.5 6H15.5V4H13.5C11.843 4 10.5 5.343 10.5 7V8H9V10H10.5V20H13.5V10H15.5L15.5 8Z" fill="white"/>
      </svg>
      <span style={{ color:"#1877f2", fontWeight:600 }}>Meta Ads</span>
    </span>
  );
  if (origem==="Google Ads") return <span style={{ fontSize:"11px", color:"var(--alert-text)" }}>🔺 Google Ads</span>;
  if (origem==="Social Selling") return (
    <span style={{ fontSize:"11px", display:"inline-flex", alignItems:"center", gap:"3px" }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs><linearGradient id="ig-grad" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stopColor="#f09433"/><stop offset="50%" stopColor="#dc2743"/><stop offset="100%" stopColor="#bc1888"/></linearGradient></defs>
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" fill="url(#ig-grad)"/>
        <circle cx="12" cy="12" r="4.5" stroke="white" strokeWidth="1.8" fill="none"/>
        <circle cx="17.5" cy="6.5" r="1.2" fill="white"/>
      </svg>
      <span style={{ background:"linear-gradient(45deg,#f09433,#dc2743,#bc1888)", WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent", fontWeight:600 }}>Social Selling</span>
    </span>
  );
  return <span style={{ fontSize:"11px", color:"var(--text-secondary)" }}>🌐 {origem}</span>;
}

function EtapaBadge({ etapa }: { etapa?: string }) {
  const label = etapa || "Fez Contato";
  const cor = getCorEtapa(label);
  return (
    <span style={{ fontSize:"11px", padding:"2px 8px", borderRadius:"20px", background:`${cor}18`, color:cor, border:`1px solid ${cor}30`, whiteSpace:"nowrap" }}>
      {label}
    </span>
  );
}

// Modal de detalhes
function DetalhesModal({ conversa, onClose, onEtapaChange, onConversaUpdate, etapas }: { conversa: Conversa; onClose:()=>void; onEtapaChange:(e:string)=>void; onConversaUpdate:(c:Partial<Conversa>)=>void; etapas: EtapaJornada[] }) {
  const [etapa, setEtapa] = useState(conversa.etapa_jornada || "");
  const [salvando, setSalvando] = useState(false);
  const [chatAberto, setChatAberto] = useState(false);
  const [editando, setEditando] = useState(false);
  const [finalizando, setFinalizando] = useState(false);
  const [finalizado, setFinalizado] = useState(!!conversa.finalizado_at);
  const [historico, setHistorico] = useState<{etapa_anterior:string|null;etapa_nova:string;alterado_por:string;created_at:string}[]>([]);
  const [editDados, setEditDados] = useState({
    origem: conversa.origem || "Não Rastreada",
    utm_source: conversa.utm_source || "",
    utm_medium: conversa.utm_medium || "",
    utm_campaign: conversa.utm_campaign || "",
    utm_content: conversa.utm_content || "",
    utm_term: conversa.utm_term || "",
    link_nome: conversa.link_nome || "",
    fbclid: conversa.fbclid || "",
  });
  const [salvandoRastreio, setSalvandoRastreio] = useState(false);
  const [respostasForm, setRespostasForm] = useState<{formulario: string; respostas: Record<string,string>; perguntas: any[]; created_at: string; desqualificado?: boolean} | null>(null);

  // Carregar respostas de formulário pelo número do contato
  useEffect(() => {
    const numLimpo = conversa.contato_numero.replace(/\D/g, "");
    const variantes = [numLimpo, numLimpo.replace(/^55/, "")];
    supabase.from("formularios_respostas")
      .select("respostas, created_at, formulario_id, formularios(nome, perguntas)")
      .order("created_at", { ascending: false })
      .limit(20)
      .then(({ data }) => {
        if (!data) return;
        const match = data.find((r: any) => {
          const vals = Object.values(r.respostas || {}) as string[];
          return vals.some(v => variantes.some(n => (v || "").replace(/\D/g,"").endsWith(n.slice(-8))));
        });
        if (match) {
          setRespostasForm({
            formulario: (match as any).formularios?.nome || "Formulário",
            respostas: match.respostas,
            perguntas: (match as any).formularios?.perguntas || [],
            created_at: match.created_at,
          });
        }
      });
  }, [conversa.id]);

  // Carregar histórico de transições
  useEffect(() => {
    supabase.from("etapas_historico")
      .select("etapa_anterior, etapa_nova, alterado_por, created_at")
      .eq("conversa_id", conversa.id)
      .order("created_at", { ascending: true })
      .then(({ data }) => setHistorico(data || []));
  }, [conversa.id, etapa]);

  const salvarEtapa = async (novaEtapa: string) => {
    setSalvando(true);
    const etapaAnterior = etapa;
    setEtapa(novaEtapa);
    const updatePayload: Record<string, any> = { etapa_jornada: novaEtapa, etapa_alterada_at: new Date().toISOString() };
    // Se movendo para "Agendou" manualmente e agendou_at ainda não foi setado, registrar agora
    if (novaEtapa.toLowerCase().includes("agendou") && !conversa.agendou_at) {
      updatePayload.agendou_at = new Date().toISOString();
    }
    await supabase.from("conversas").update(updatePayload).eq("id", conversa.id);
    onEtapaChange(novaEtapa);
    const agId = await getAgenciaId();
    // Registrar histórico de transição
    const { data: histInsert } = await supabase.from("etapas_historico").insert({
      conversa_id: conversa.id, agencia_id: agId,
      etapa_anterior: etapaAnterior || null, etapa_nova: novaEtapa, alterado_por: "manual",
    }).select("id").single();
    const histId = histInsert?.id;
    console.log(`[salvarEtapa] ${conversa.contato_nome}: ${etapaAnterior} → ${novaEtapa}`);
    // Disparar Pixel (já inclui action_source crm + lead_id para Lead Ads)
    fetch("/api/pixel", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ agencia_id:agId, conversa_id:conversa.id, etapa_nome:novaEtapa, phone:conversa.contato_numero, contato_nome:conversa.contato_nome, fbclid:editDados.fbclid||conversa.fbclid, utm_campaign:editDados.utm_campaign||conversa.utm_campaign, utm_content:editDados.utm_content||conversa.utm_content, is_ctwa: !!(conversa.contato_jid?.includes("@lid")) }),
    }).then(r=>r.json()).then(d=>{
      if(!d.ok) console.warn("Pixel:",d.motivo||d.error);
      // Marcar enviado_meta=true se ok, deixar null se falhou (cron retenta)
      if (histId && d.ok) supabase.from("etapas_historico").update({ enviado_meta: true }).eq("id", histId).then(()=>{});
    }).catch(e=>console.error("Pixel erro:",e));

    setSalvando(false);
  };

  const salvarRastreio = async () => {
    setSalvandoRastreio(true);
    const updates: any = {
      origem: editDados.origem,
      utm_source: editDados.utm_source || null,
      utm_medium: editDados.utm_medium || null,
      utm_campaign: editDados.utm_campaign || null,
      utm_content: editDados.utm_content || null,
      link_nome: editDados.link_nome || null,
      fbclid: editDados.fbclid || null,
    };
    await supabase.from("conversas").update(updates).eq("id", conversa.id);
    onConversaUpdate(updates);
    setEditando(false);
    setSalvandoRastreio(false);
  };

  const toggleFinalizar = async () => {
    setFinalizando(true);
    const novoFinalizado = !finalizado;
    const novoValor = novoFinalizado ? new Date().toISOString() : null;
    await supabase.from("conversas").update({ finalizado_at: novoValor }).eq("id", conversa.id);
    if (novoFinalizado) {
      // Cancelar todos os follow-ups pendentes dessa conversa
      await supabase.from("followup_fila")
        .update({ status: "cancelado" })
        .eq("conversa_id", conversa.id)
        .in("status", ["pendente", "processando"]);
    }
    setFinalizado(novoFinalizado);
    onConversaUpdate({ finalizado_at: novoValor });
    setFinalizando(false);
  };

  const inputStyle = { background:"var(--card-bg)", border:"1px solid var(--border)", borderRadius:"6px", padding:"5px 8px", color:"var(--navy)", fontSize:"12px", width:"100%" };

  const camposVisuais = [
    { label:"Origem", value:<OrigemBadge origem={editDados.origem}/> },
    { label:"Etapa da Jornada", value:<EtapaBadge etapa={etapa}/> },
    { label:"Nome do Link", value: editDados.link_nome || "—" },
    { label:"Origem (utm_source)", value: editDados.utm_source || "—" },
    { label:"Meio", value: editDados.utm_medium || "—" },
    { label:"Campanha", value: editDados.utm_campaign || "—" },
    { label:"Conjunto de Anúncio", value: editDados.utm_content ? editDados.utm_content.split("_")[0].trim() : "—" },
    { label:"Nome do Anúncio", value: (conversa as any).nome_anuncio || (conversa as any).utm_term || editDados.utm_term || (editDados.utm_content && editDados.utm_content.includes("_") ? editDados.utm_content.split("_").slice(1).join("_").trim() : "—") },
    { label:"Primeira Mensagem", value: formatarData(conversa.primeira_mensagem_at || conversa.created_at) },
    { label:"Última Alteração Etapa", value: formatarData(conversa.etapa_alterada_at || "") },
    ...(editDados.fbclid ? [{ label:"fbclid", value: editDados.fbclid.substring(0,40)+"..." }] : []),
  ];

  return (
    <>
      <div onClick={onClose} style={{ position:"fixed", inset:0, background:"rgba(10,24,38,0.5)", zIndex:100 }}/>
      <div style={{ position:"fixed", top:"50%", left:"50%", transform:"translate(-50%,-50%)", width:"560px", maxHeight:"85vh", overflowY:"auto", background:"var(--card-bg)", border:"1px solid var(--border)", borderRadius:"12px", zIndex:101, padding:"20px" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"16px" }}>
          <div style={{ display:"flex", alignItems:"center", gap:"10px" }}>
            <Avatar nome={conversa.contato_nome||conversa.contato_numero} foto={conversa.contato_foto} size={40}/>
            <div>
              <p style={{ fontSize:"15px", fontWeight:"600", color:"var(--navy)", margin:0 }}>{conversa.contato_nome||"—"}</p>
              <p style={{ fontSize:"12px", color:"var(--text-secondary)", margin:0 }}>{formatarNumero(conversa.contato_numero)}</p>
            </div>
          </div>
          <div style={{ display:"flex", gap:"8px" }}>
            <button onClick={()=>setChatAberto(true)} className="btn-secondary" style={{ fontSize:"12px", cursor:"pointer" }}><MessageCircle size={13}/> Chat</button>
            <button onClick={onClose} style={{ background:"none", border:"none", cursor:"pointer", color:"var(--text-secondary)" }}><X size={16}/></button>
          </div>
        </div>

        {/* Rastreamento */}
        <div style={{ background:"var(--hover-row)", borderRadius:"8px", padding:"14px", marginBottom:"16px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"10px" }}>
            <p style={{ fontSize:"12px", fontWeight:"600", color:"var(--text-secondary)", margin:0 }}>Informações de rastreamento</p>
            {!editando ? (
              <button onClick={()=>setEditando(true)} style={{ fontSize:"11px", color:"var(--brand)", background:"none", border:"1px solid rgba(28,108,166,0.3)", borderRadius:"6px", padding:"3px 10px", cursor:"pointer" }}>Editar</button>
            ) : (
              <div style={{ display:"flex", gap:"6px" }}>
                <button onClick={()=>setEditando(false)} style={{ fontSize:"11px", color:"var(--text-secondary)", background:"none", border:"1px solid var(--border)", borderRadius:"6px", padding:"3px 10px", cursor:"pointer" }}>Cancelar</button>
                <button onClick={salvarRastreio} disabled={salvandoRastreio} style={{ fontSize:"11px", color:"#FFFFFF", background:"var(--brand)", border:"none", borderRadius:"6px", padding:"3px 10px", cursor:"pointer", fontWeight:"600" }}>{salvandoRastreio?"Salvando...":"Salvar"}</button>
              </div>
            )}
          </div>

          {editando ? (
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"10px" }}>
              <div>
                <p style={{ fontSize:"10px", color:"var(--text-secondary)", margin:"0 0 4px" }}>Origem</p>
                <select value={editDados.origem} onChange={e=>setEditDados(d=>({...d,origem:e.target.value}))}
                  style={{ ...inputStyle, cursor:"pointer" }}>
                  <option value="Meta Ads">Meta Ads</option>
                  <option value="Formulário Meta">Formulário Meta</option>
                  <option value="Social Selling">Social Selling</option>
                  <option value="Outras Origens">Outras Origens</option>
                  <option value="Não Rastreada">Não Rastreada</option>
                </select>
              </div>
              <div>
                <p style={{ fontSize:"10px", color:"var(--text-secondary)", margin:"0 0 4px" }}>Nome do Link</p>
                <input value={editDados.link_nome} onChange={e=>setEditDados(d=>({...d,link_nome:e.target.value}))} style={inputStyle} placeholder="Ex: Link Instagram"/>
              </div>
              <div>
                <p style={{ fontSize:"10px", color:"var(--text-secondary)", margin:"0 0 4px" }}>Origem (utm_source)</p>
                <input value={editDados.utm_source} onChange={e=>setEditDados(d=>({...d,utm_source:e.target.value}))} style={inputStyle} placeholder="Ex: facebook"/>
              </div>
              <div>
                <p style={{ fontSize:"10px", color:"var(--text-secondary)", margin:"0 0 4px" }}>Meio (utm_medium)</p>
                <input value={editDados.utm_medium} onChange={e=>setEditDados(d=>({...d,utm_medium:e.target.value}))} style={inputStyle} placeholder="Ex: cpc"/>
              </div>
              <div>
                <p style={{ fontSize:"10px", color:"var(--text-secondary)", margin:"0 0 4px" }}>Campanha (utm_campaign)</p>
                <input value={editDados.utm_campaign} onChange={e=>setEditDados(d=>({...d,utm_campaign:e.target.value}))} style={inputStyle} placeholder="Ex: campanha-vendas"/>
              </div>
              <div>
                <p style={{ fontSize:"10px", color:"var(--text-secondary)", margin:"0 0 4px" }}>Conteúdo (utm_content)</p>
                <input value={editDados.utm_content} onChange={e=>setEditDados(d=>({...d,utm_content:e.target.value}))} style={inputStyle} placeholder="Ex: conjunto_anuncio"/>
              </div>
              <div style={{ gridColumn:"1 / -1" }}>
                <p style={{ fontSize:"10px", color:"var(--text-secondary)", margin:"0 0 4px" }}>fbclid</p>
                <input value={editDados.fbclid} onChange={e=>setEditDados(d=>({...d,fbclid:e.target.value}))} style={inputStyle} placeholder="Ex: abc123..."/>
              </div>
            </div>
          ) : (
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"10px" }}>
              {camposVisuais.map(c => (
                <div key={c.label}>
                  <p style={{ fontSize:"10px", color:"var(--text-secondary)", margin:"0 0 2px" }}>{c.label}</p>
                  <div style={{ fontSize:"12px", color:"var(--navy)" }}>{c.value}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Respostas do formulário */}
        {respostasForm && (
          <div style={{ background:"var(--hover-row)", borderRadius:"8px", padding:"14px", marginBottom:"16px" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"10px" }}>
              <p style={{ fontSize:"12px", fontWeight:"600", color:"var(--text-secondary)", margin:0 }}>Formulário preenchido</p>
              <span style={{ fontSize:"10px", color:"var(--text-secondary)" }}>
                {new Date(respostasForm.created_at).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}
              </span>
            </div>
            <p style={{ fontSize:"11px", color:"var(--brand)", fontWeight:"600", margin:"0 0 10px" }}>{respostasForm.formulario}</p>
            <div style={{ display:"flex", flexDirection:"column", gap:"8px" }}>
              {respostasForm.perguntas
                .filter((p:any) => !["welcome","video","obrigado","galeria"].includes(p.tipo) && respostasForm.respostas[p.id])
                .map((p:any) => (
                  <div key={p.id}>
                    <p style={{ fontSize:"10px", color:"var(--text-secondary)", margin:"0 0 2px" }}>{p.label}</p>
                    <p style={{ fontSize:"12px", color:"var(--navy)", margin:0 }}>{respostasForm.respostas[p.id]}</p>
                  </div>
                ))
              }
            </div>
          </div>
        )}

        {/* Etapas da jornada */}
        <div>
          <p style={{ fontSize:"12px", fontWeight:"600", color:"var(--text-secondary)", marginBottom:"10px" }}>Etapa da jornada</p>
          <div style={{ display:"flex", flexWrap:"wrap", gap:"8px" }}>
            {etapas.map(e => {
              const cor = getCorEtapa(e.nome);
              const ativa = etapa === e.nome;
              return (
                <button key={e.id} onClick={()=>salvarEtapa(e.nome)} style={{
                  padding:"6px 14px", borderRadius:"20px", border:`1px solid ${ativa?cor:"var(--border)"}`,
                  background:ativa?`${cor}18`:"transparent", color:ativa?cor:"var(--text-secondary)",
                  cursor:"pointer", fontSize:"12px", fontWeight:ativa?"600":"400",
                }}>
                  {e.nome}
                  {e.evento_conversao && <span style={{ fontSize:"10px", marginLeft:"4px", opacity:0.7 }}>({e.evento_conversao})</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Histórico de transições */}
        {historico.length > 0 && (
          <div style={{ marginTop:"16px" }}>
            <p style={{ fontSize:"12px", fontWeight:"600", color:"var(--text-secondary)", marginBottom:"10px" }}>Histórico de transições</p>
            <div style={{ background:"var(--hover-row)", borderRadius:"8px", padding:"12px" }}>
              {historico.map((h, i) => {
                const data = new Date(h.created_at);
                const dataStr = data.toLocaleString("pt-BR", { day:"2-digit", month:"2-digit", year:"2-digit", hour:"2-digit", minute:"2-digit" });
                const corNova = getCorEtapa(h.etapa_nova);
                return (
                  <div key={i} style={{ display:"flex", alignItems:"flex-start", gap:"10px", paddingBottom: i < historico.length - 1 ? "10px" : "0", marginBottom: i < historico.length - 1 ? "10px" : "0", borderBottom: i < historico.length - 1 ? "1px solid var(--border)" : "none" }}>
                    <div style={{ width:"8px", height:"8px", borderRadius:"50%", background:corNova, marginTop:"4px", flexShrink:0 }}/>
                    <div style={{ flex:1 }}>
                      <div style={{ display:"flex", alignItems:"center", gap:"6px", flexWrap:"wrap" }}>
                        {h.etapa_anterior && (
                          <>
                            <span style={{ fontSize:"12px", color:"var(--text-secondary)" }}>{h.etapa_anterior}</span>
                            <span style={{ fontSize:"10px", color:"var(--text-secondary)" }}>→</span>
                          </>
                        )}
                        <span style={{ fontSize:"12px", fontWeight:"600", color:corNova }}>{h.etapa_nova}</span>
                      </div>
                      <div style={{ display:"flex", gap:"8px", marginTop:"2px" }}>
                        <span style={{ fontSize:"10px", color:"var(--text-secondary)" }}>{dataStr}</span>
                        <span style={{ fontSize:"10px", color:"var(--text-secondary)" }}>{h.alterado_por === "automatico" ? "via termo-chave" : "manual"}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Finalizar Atendimento */}
        <div style={{ marginTop:"20px", borderTop:"1px solid var(--border)", paddingTop:"16px" }}>
          {finalizado ? (
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
              <span style={{ fontSize:"12px", color:"var(--success)", display:"flex", alignItems:"center", gap:"6px" }}>
                <span style={{ width:"8px", height:"8px", borderRadius:"50%", background:"var(--success)", display:"inline-block" }}/>
                Atendimento finalizado
              </span>
              <button onClick={toggleFinalizar} disabled={finalizando} style={{ fontSize:"11px", color:"var(--text-secondary)", background:"none", border:"1px solid var(--border)", borderRadius:"6px", padding:"4px 12px", cursor:"pointer" }}>
                {finalizando ? "..." : "Reabrir"}
              </button>
            </div>
          ) : (
            <button onClick={toggleFinalizar} disabled={finalizando} style={{ width:"100%", padding:"9px", borderRadius:"8px", background:"transparent", border:"1px solid rgba(180,35,24,0.25)", color:"var(--alert-text)", fontSize:"13px", fontWeight:"600", cursor:"pointer" }}>
              {finalizando ? "Finalizando..." : "Finalizar Atendimento"}
            </button>
          )}
        </div>
      </div>
      {chatAberto && <ChatLateral conversa={conversa} onClose={()=>setChatAberto(false)}/>}
    </>
  );
}

// Componente de mídia (imagem/áudio/vídeo/documento)
function MidiaMsg({ msg, conversa }: { msg: Mensagem; conversa: Conversa }) {
  const [media, setMedia] = useState<string|null>(null);
  const [mime, setMime] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState(false);

  const carregar = async () => {
    if (media || loading) return;
    setLoading(true);
    try {
      const agId = await getAgenciaId();
      const { data: ag } = await supabase.from("agencias").select("whatsapp_instancia").eq("id", agId!).single();
      const res = await fetch("/api/evolution/midia", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mensagem_id: msg.mensagem_id, instancia: ag?.whatsapp_instancia, agencia_id: agId }),
      });
      const data = await res.json();
      if (data?.base64) {
        setMedia(data.base64);
        setMime(data.mimetype || data.mimeType || "");
      } else { setErro(true); }
    } catch { setErro(true); }
    finally { setLoading(false); }
  };

  useEffect(() => { carregar(); }, []);

  const corTexto = msg.de_mim ? "#FFFFFF" : "var(--navy)";

  if (erro) return <p style={{ fontSize:"12px", color:"#4A5B6C", margin:0, fontStyle:"italic" }}>{msg.conteudo}</p>;
  if (loading) return <p style={{ fontSize:"12px", color:"#4A5B6C", margin:0 }}>Carregando mídia...</p>;

  if (msg.tipo === "image" && media) {
    const src = media.startsWith("data:") ? media : `data:${mime || "image/jpeg"};base64,${media}`;
    return (
      <div>
        <img src={src} alt="imagem" style={{ maxWidth:"100%", maxHeight:"280px", borderRadius:"8px", cursor:"pointer" }}
          onClick={() => window.open(src, "_blank")} />
        {msg.conteudo && msg.conteudo !== "📷 Imagem" && (
          <p style={{ fontSize:"13px", color:corTexto, margin:"6px 0 0", whiteSpace:"pre-wrap" }}>{msg.conteudo}</p>
        )}
      </div>
    );
  }

  if (msg.tipo === "audio" && media) {
    const src = media.startsWith("data:") ? media : `data:${mime || "audio/ogg"};base64,${media}`;
    return <audio controls src={src} style={{ maxWidth:"100%" }} />;
  }

  if (msg.tipo === "video" && media) {
    const src = media.startsWith("data:") ? media : `data:${mime || "video/mp4"};base64,${media}`;
    return (
      <div>
        <video controls src={src} style={{ maxWidth:"100%", maxHeight:"280px", borderRadius:"8px" }} />
        {msg.conteudo && msg.conteudo !== "🎥 Vídeo" && (
          <p style={{ fontSize:"13px", color:corTexto, margin:"6px 0 0", whiteSpace:"pre-wrap" }}>{msg.conteudo}</p>
        )}
      </div>
    );
  }

  if (msg.tipo === "sticker" && media) {
    const src = media.startsWith("data:") ? media : `data:${mime || "image/webp"};base64,${media}`;
    return <img src={src} alt="sticker" style={{ maxWidth:"150px", maxHeight:"150px" }} />;
  }

  if (msg.tipo === "document" && media) {
    const src = media.startsWith("data:") ? media : `data:${mime || "application/pdf"};base64,${media}`;
    return (
      <a href={src} download={msg.conteudo || "documento"} style={{ color:"var(--brand)", fontSize:"13px", textDecoration:"underline" }}>
        📄 {msg.conteudo || "Documento"}
      </a>
    );
  }

  return <p style={{ fontSize:"13px", color:corTexto, margin:0, whiteSpace:"pre-wrap" }}>{msg.conteudo}</p>;
}

// Chat lateral
function ChatLateral({ conversa, onClose }: { conversa: Conversa; onClose:()=>void }) {
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [carregandoAntigas, setCarregandoAntigas] = useState(false);
  const [todasCarregadas, setTodasCarregadas] = useState(false);
  const [showFunis, setShowFunis] = useState(false);
  const [funisDisponiveis, setFunisDisponiveis] = useState<{id:string;nome:string}[]>([]);
  const [disparandoFunil, setDisparandoFunil] = useState(false);
  const [funilFeedback, setFunilFeedback] = useState("");
  const LIMIT = 50;
  const endRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);

  const carregar = async (scrollToEnd = true) => {
    const { data, count } = await supabase.from("mensagens").select("*", { count: "exact" })
      .eq("conversa_id", conversa.id).order("created_at",{ascending:false}).limit(LIMIT);
    const ordenadas = (data||[]).reverse();
    setMensagens(ordenadas);
    setTodasCarregadas((count || 0) <= LIMIT);
    if (scrollToEnd) setTimeout(()=>endRef.current?.scrollIntoView({behavior:"smooth"}),50);
  };

  const carregarMaisAntigas = async () => {
    setCarregandoAntigas(true);
    try {
      const agId = await getAgenciaId();
      // Buscar todas as mensagens da Evolution e salvar no banco
      const res = await fetch("/api/evolution/sync", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agencia_id: agId,
          conversa_id: conversa.id,
          numero: conversa.contato_numero,
          jid_original: conversa.contato_jid,
        }),
      });
      const result = await res.json();

      // Recarregar todas do banco
      const { data } = await supabase.from("mensagens").select("*")
        .eq("conversa_id", conversa.id).order("created_at",{ascending:true});
      const scrollEl = chatRef.current;
      const scrollBefore = scrollEl ? scrollEl.scrollHeight : 0;
      setMensagens(data||[]);
      setTodasCarregadas(true);

      // Atualizar primeira_mensagem_at
      if (data?.length) {
        await supabase.from("conversas").update({
          primeira_mensagem_at: data[0].created_at,
        }).eq("id", conversa.id);
      }

      // Manter posição do scroll (não pular pro final)
      setTimeout(() => {
        if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight - scrollBefore;
      }, 50);
    } catch { alert("Erro ao carregar mensagens antigas"); }
    finally { setCarregandoAntigas(false); }
  };

  const enviar = async () => {
    if (!texto.trim()||enviando) return;
    setEnviando(true);
    try {
      const agId = await getAgenciaId();
      const { data: ag } = await supabase.from("agencias").select("evolution_url,evolution_key,whatsapp_instancia,parent_id").eq("id",agId!).single();
      if (!ag) return;
      // Herdar config da mãe se necessário
      let evoUrl = ag.evolution_url;
      let evoKey = ag.evolution_key;
      if (!evoUrl && ag.parent_id) {
        const { data: parent } = await supabase.from("agencias").select("evolution_url,evolution_key").eq("id",ag.parent_id).single();
        if (parent) { evoUrl = parent.evolution_url; evoKey = parent.evolution_key; }
      }
      if (!evoUrl) return;
      const jid = conversa.contato_jid || `${conversa.contato_numero}@s.whatsapp.net`;
      const textoEnviar = texto.trim();
      console.log("[enviar] URL:", `${evoUrl}/message/sendText/${ag.whatsapp_instancia}`, "JID:", jid);
      const res = await fetch(`${evoUrl}/message/sendText/${ag.whatsapp_instancia}`,{
        method:"POST", headers:{"apikey":evoKey,"Content-Type":"application/json"},
        body:JSON.stringify({number:jid,text:textoEnviar}),
      });
      const resBody = await res.text().catch(() => "");
      console.log("[enviar] status:", res.status, "body:", resBody);
      if (!res.ok) {
        alert(`Erro ao enviar mensagem (${res.status}): ${resBody || "Verifique a conexão WhatsApp"}`);
        return;
      }
      // Salvar mensagem no banco imediatamente
      const { error: insertErr } = await supabase.from("mensagens").insert({
        conversa_id: conversa.id,
        conteudo: textoEnviar,
        de_mim: true,
        enviada_por_ia: false,
        created_at: new Date().toISOString(),
      });
      console.log("[enviar] insert erro:", insertErr);
      // Alguém da equipe respondeu pelo inbox: a IA sai dessa conversa
      await supabase.from("conversas").update({ ia_ativada: false }).eq("id", conversa.id).eq("ia_ativada", true);
      setTexto("");
      setTimeout(carregar, 300);
    } finally { setEnviando(false); }
  };

  useEffect(()=>{
    carregar();
    (async()=>{
      const agId = await getAgenciaId();
      if(!agId) return;
      const {data}=await supabase.from("funis").select("id,nome").eq("agencia_id",agId).eq("ativo",true).order("nome");
      setFunisDisponiveis(data||[]);
    })();
  },[conversa.id]);

  // Tempo real é a fonte principal. A recarga de segurança só roda a cada 5s se o
  // tempo real cair; com ele ativo, a cada 30s. Aba escondida não recarrega.
  useEffect(()=>{
    let tempoRealOk = false;
    let espera: ReturnType<typeof setTimeout> | null = null;
    const recarregarJa = () => { if (espera) clearTimeout(espera); espera = setTimeout(()=>carregar(false), 300); };
    const channel = supabase
      .channel(`chat-mensagens-${conversa.id}`)
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "mensagens", filter: `conversa_id=eq.${conversa.id}` },
        () => { recarregarJa(); }
      )
      .subscribe((status) => { tempoRealOk = status === "SUBSCRIBED"; });
    let ultimo = Date.now();
    const intervalo = setInterval(()=>{
      if (typeof document !== "undefined" && document.hidden) return;
      const passo = tempoRealOk ? 30000 : 5000;
      if (Date.now() - ultimo >= passo) { ultimo = Date.now(); carregar(false); }
    }, 5000);
    return () => { supabase.removeChannel(channel); clearInterval(intervalo); if (espera) clearTimeout(espera); };
  }, [conversa.id]);

  // Agrupar mensagens por dia
  const groupByDay = (msgs: Mensagem[]) => {
    const groups: { date: string; msgs: Mensagem[] }[] = [];
    for (const m of msgs) {
      const day = new Date(m.created_at).toLocaleDateString("pt-BR", { day:"2-digit", month:"2-digit", year:"numeric" });
      if (!groups.length || groups[groups.length-1].date !== day) {
        groups.push({ date: day, msgs: [m] });
      } else {
        groups[groups.length-1].msgs.push(m);
      }
    }
    return groups;
  };

  const groups = groupByDay(mensagens);

  return (
    <>
      <div onClick={onClose} style={{ position:"fixed",inset:0,background:"rgba(10,24,38,0.3)",zIndex:150 }}/>
      <div style={{ position:"fixed",right:0,top:0,bottom:0,width:"400px",background:"var(--card-bg)",borderLeft:"1px solid var(--border)",zIndex:151,display:"flex",flexDirection:"column" }}>
        <div style={{ padding:"12px 16px",borderBottom:"1px solid var(--border)",display:"flex",alignItems:"center",gap:"10px",background:"var(--hover-row)" }}>
          <Avatar nome={conversa.contato_nome||conversa.contato_numero} foto={conversa.contato_foto} size={32}/>
          <div style={{ flex:1 }}>
            <p style={{ fontSize:"13px",fontWeight:"600",color:"var(--navy)",margin:0 }}>{conversa.contato_nome||"—"}</p>
            <p style={{ fontSize:"11px",color:"var(--text-secondary)",margin:0 }}>{formatarNumero(conversa.contato_numero)}</p>
          </div>
          <button onClick={onClose} style={{ background:"none",border:"none",cursor:"pointer",color:"var(--text-secondary)" }}><X size={16}/></button>
        </div>
        <div ref={chatRef} style={{ flex:1,overflowY:"auto",padding:"12px",display:"flex",flexDirection:"column",gap:"4px",background:"var(--off-white)" }}>
          {/* Botão carregar mais antigas */}
          {!todasCarregadas && (
            <button onClick={carregarMaisAntigas} disabled={carregandoAntigas}
              style={{
                alignSelf:"center", background:"rgba(28,108,166,0.08)", border:"1px solid rgba(28,108,166,0.2)",
                borderRadius:"20px", padding:"8px 16px", cursor:"pointer", color:"var(--brand)",
                fontSize:"12px", marginBottom:"8px", display:"flex", alignItems:"center", gap:"6px",
                opacity: carregandoAntigas ? 0.6 : 1,
              }}>
              <RefreshCw size={12} style={{ animation: carregandoAntigas ? "spin 1s linear infinite" : "none" }}/>
              {carregandoAntigas ? "Carregando..." : "Carregar mensagens mais antigas"}
            </button>
          )}
          {groups.map(group => (
            <div key={group.date}>
              {/* Separador de dia */}
              <div style={{ display:"flex", alignItems:"center", gap:"10px", margin:"8px 0 12px" }}>
                <div style={{ flex:1, height:"1px", background:"var(--border)" }}/>
                <span style={{ fontSize:"11px", color:"var(--text-secondary)", whiteSpace:"nowrap" }}>{group.date}</span>
                <div style={{ flex:1, height:"1px", background:"var(--border)" }}/>
              </div>
              <div style={{ display:"flex", flexDirection:"column", gap:"6px" }}>
                {group.msgs.map(m=>(
                  <div key={m.id} style={{ display:"flex",justifyContent:m.de_mim?"flex-end":"flex-start" }}>
                    <div style={{ maxWidth:"80%",background:m.de_mim?"var(--brand)":"var(--card-bg)",borderRadius:m.de_mim?"12px 12px 2px 12px":"12px 12px 12px 2px",padding:"8px 12px",boxShadow:"var(--shadow-card)" }}>
                      {m.tipo && m.tipo !== "text" ? (
                        <MidiaMsg msg={m} conversa={conversa} />
                      ) : (
                        <p style={{ fontSize:"13px",color:m.de_mim?"#FFFFFF":"var(--navy)",margin:0,whiteSpace:"pre-wrap" }}>{m.conteudo}</p>
                      )}
                      <p style={{ fontSize:"10px",color:m.de_mim?"rgba(255,255,255,0.65)":"var(--text-secondary)",margin:"3px 0 0",textAlign:"right" }}>
                        {new Date(m.created_at).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <div ref={endRef}/>
        </div>
        {funilFeedback && (
          <div style={{ padding:"6px 12px",background:"var(--success-bg)",borderTop:"1px solid rgba(30,107,82,0.2)",display:"flex",alignItems:"center",gap:"6px",animation:"fadeIn 0.2s ease" }}>
            <Zap size={12} color="var(--success)"/>
            <span style={{ fontSize:"12px",color:"var(--success)" }}>{funilFeedback}</span>
          </div>
        )}
        <div style={{ padding:"10px 12px",borderTop:"1px solid var(--border)",background:"var(--card-bg)",display:"flex",gap:"8px",position:"relative" }}>
          {/* Botão Funis */}
          {funisDisponiveis.length > 0 && (
            <div style={{ position:"relative" }}>
              <button onClick={()=>setShowFunis(!showFunis)} title="Disparar funil"
                style={{ background:showFunis?"rgba(28,108,166,0.1)":"var(--hover-row)",border:`1px solid ${showFunis?"var(--brand)":"var(--border)"}`,borderRadius:"8px",padding:"8px",cursor:"pointer",color:showFunis?"var(--brand)":"var(--text-secondary)",flexShrink:0 }}>
                <Zap size={14}/>
              </button>
              {showFunis && (
                <div style={{ position:"absolute",bottom:"100%",left:0,marginBottom:"6px",background:"var(--card-bg)",border:"1px solid var(--border)",borderRadius:"10px",padding:"6px",minWidth:"200px",zIndex:10,boxShadow:"var(--shadow-hover)" }}>
                  <p style={{ fontSize:"11px",color:"var(--text-secondary)",padding:"4px 8px",margin:0 }}>Disparar funil</p>
                  {funisDisponiveis.map(f=>(
                    <button key={f.id} disabled={disparandoFunil} onClick={async()=>{
                      setDisparandoFunil(true);
                      setShowFunis(false);
                      setFunilFeedback(`Enviando "${f.nome}"...`);
                      try {
                        const agId = await getAgenciaId();
                        fetch("/api/funis/disparar",{
                          method:"POST",headers:{"Content-Type":"application/json"},
                          body:JSON.stringify({agencia_id:agId,funil_id:f.id,conversa_id:conversa.id,contato_numero:conversa.contato_numero,contato_jid:conversa.contato_jid||conversa.contato_numero,disparado_por:"manual"}),
                        }).catch(()=>{});
                        setFunilFeedback(`✓ "${f.nome}" disparado!`);
                        setTimeout(()=>carregar(),3000);
                        setTimeout(()=>carregar(),8000);
                        setTimeout(()=>setFunilFeedback(""),4000);
                      } catch{} finally{setDisparandoFunil(false);}
                    }}
                      style={{ display:"flex",alignItems:"center",gap:"8px",width:"100%",padding:"8px 10px",background:"none",border:"none",borderRadius:"6px",cursor:"pointer",color:"var(--navy)",fontSize:"13px",textAlign:"left" }}
                      onMouseOver={e=>(e.currentTarget.style.background="var(--hover-row)")}
                      onMouseOut={e=>(e.currentTarget.style.background="none")}>
                      <Zap size={12} color="var(--caution-text)"/> {f.nome}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <input className="form-input" placeholder="Mensagem..." value={texto}
            onChange={e=>setTexto(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();enviar();}}}
            style={{ flex:1,margin:0 }}/>
          <button onClick={enviar} disabled={enviando||!texto.trim()} style={{ background:"var(--brand)",border:"none",borderRadius:"8px",padding:"8px 12px",cursor:"pointer",color:"#FFFFFF",flexShrink:0 }}>
            <Send size={14}/>
          </button>
        </div>
      </div>
    </>
  );
}

// Select com busca
function SearchSelect({ value, onChange, options, placeholder }: { value: string; onChange: (v: string) => void; options: string[]; placeholder?: string }) {
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const filtrados = options.filter(o => o.toLowerCase().includes(busca.toLowerCase()));
  useEffect(() => {
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);
  return (
    <div ref={ref} style={{ position:"relative" }}>
      <div onClick={() => setAberto(a => !a)} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", background:"var(--card-bg)", border:"1px solid var(--border)", borderRadius:"6px", padding:"7px 10px", cursor:"pointer", color: value ? "var(--navy)" : "var(--text-secondary)", fontSize:"13px" }}>
        <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{value || placeholder || "Todos"}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" style={{ flexShrink:0, marginLeft:"6px" }}><path d="M2 3.5L5 6.5L8 3.5" stroke="var(--text-secondary)" strokeWidth="1.5" strokeLinecap="round"/></svg>
      </div>
      {aberto && (
        <div style={{ position:"absolute", top:"100%", left:0, right:0, zIndex:999, background:"var(--card-bg)", border:"1px solid var(--border)", borderRadius:"6px", marginTop:"4px", overflow:"hidden", boxShadow:"var(--shadow-hover)" }}>
          <input autoFocus value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar..." style={{ width:"100%", background:"var(--hover-row)", border:"none", borderBottom:"1px solid var(--border)", padding:"8px 10px", color:"var(--navy)", fontSize:"12px", boxSizing:"border-box", outline:"none" }}/>
          <div style={{ maxHeight:"180px", overflowY:"auto" }}>
            <div onClick={() => { onChange(""); setBusca(""); setAberto(false); }} style={{ padding:"7px 10px", cursor:"pointer", color:"var(--text-secondary)", fontSize:"13px" }} onMouseOver={e=>(e.currentTarget.style.background="var(--hover-row)")} onMouseOut={e=>(e.currentTarget.style.background="")}>
              {placeholder || "Todos"}
            </div>
            {filtrados.map(o => (
              <div key={o} onClick={() => { onChange(o); setBusca(""); setAberto(false); }} style={{ padding:"7px 10px", cursor:"pointer", color:"var(--navy)", fontSize:"13px", background: value === o ? "var(--hover-row)" : "" }} onMouseOver={e=>(e.currentTarget.style.background="var(--hover-row)")} onMouseOut={e=>(e.currentTarget.style.background=value===o?"var(--hover-row)":"")}>
                {o}
              </div>
            ))}
            {filtrados.length === 0 && <div style={{ padding:"7px 10px", color:"var(--text-secondary)", fontSize:"12px" }}>Nenhum resultado</div>}
          </div>
        </div>
      )}
    </div>
  );
}

// Painel de filtros avançados
function FiltrosAvancados({ conversas, filtros, onChange, onClose, etapas, anuncioDe }: { conversas: Conversa[]; filtros: any; onChange:(f:any)=>void; onClose:()=>void; etapas: EtapaJornada[]; anuncioDe: (c: Conversa) => { campanha: string; publico: string; anuncio: string } }) {
  const [local, setLocal] = useState(filtros);
  const set = (k: string, v: string) => setLocal((f: any) => ({ ...f, [k]: v }));

  // Valores únicos do banco local
  const uniq = (arr: (string|undefined)[]) => Array.from(new Set(arr.filter(Boolean) as string[])).sort();
  const links = uniq(conversas.map(c=>c.link_nome));
  const sources = uniq(conversas.map(c=>c.utm_source));
  const mediums = uniq(conversas.map(c=>c.utm_medium));
  const origens = uniq(conversas.map(c=>c.origem));

  // Campanhas/Conjuntos/Criativos — mesclar Meta Ads API + leads + conversas (com nome no lugar do ID)
  const rotulos = useMemo(() => conversas.map(anuncioDe), [conversas, anuncioDe]);
  const convCampanhas = uniq(rotulos.map(r => r.campanha));
  const convConjuntos = uniq(rotulos.map(r => r.publico));
  const convAnuncios = uniq(rotulos.map(r => r.anuncio));

  const [extra, setExtra] = useState<{ camps: string[]; conj: string[]; anun: string[] }>({ camps: [], conj: [], anun: [] });
  const semId = (a: string[]) => a.filter(v => !ehId(v)).map(limpar);
  const campanhas = useMemo(() => uniq([...semId(extra.camps), ...convCampanhas]), [extra, convCampanhas.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const conjuntos = useMemo(() => uniq([...extra.conj.filter(v => !ehId(v)).map(norm), ...convConjuntos]), [extra, convConjuntos.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const anuncios = useMemo(() => uniq([...semId(extra.anun), ...convAnuncios]), [extra, convAnuncios.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    async function loadAds() {
      const agId = await getAgenciaId();
      if (!agId) return;

      let metaCamps: string[] = [];
      let metaConj: string[] = [];
      let metaCriativos: string[] = [];

      const { data: ag } = await supabase.from("agencias").select("meta_business_token, meta_ad_account_id").eq("id", agId).single();
      if (ag?.meta_business_token && ag?.meta_ad_account_id) {
        try {
          const [resCamp, resConj, resCri] = await Promise.all([
            fetch("/api/meta-ads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "campanhas", token: ag.meta_business_token, adAccountId: ag.meta_ad_account_id }) }),
            fetch("/api/meta-ads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "conjuntos", token: ag.meta_business_token, adAccountId: ag.meta_ad_account_id }) }),
            fetch("/api/meta-ads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "criativos", token: ag.meta_business_token, adAccountId: ag.meta_ad_account_id }) }),
          ]);
          const campData = await resCamp.json();
          if (Array.isArray(campData)) metaCamps = campData.map((c: any) => c.name).filter(Boolean);
          const conjData = await resConj.json();
          if (Array.isArray(conjData)) metaConj = conjData.map((c: any) => c.name).filter(Boolean);
          const criData = await resCri.json();
          if (Array.isArray(criData)) metaCriativos = criData.map((c: any) => c.name).filter(Boolean);
        } catch {}
      }

      // Leads do banco
      let leadCamps: string[] = [], leadConj: string[] = [], leadAnun: string[] = [];
      const { data: leads } = await supabase
        .from("leads").select("utm_campaign, utm_content, utm_term")
        .eq("agencia_id", agId).not("utm_campaign", "is", null);
      if (leads) {
        leadCamps = leads.map(l => l.utm_campaign).filter(Boolean);
        leadConj = leads.map(l => l.utm_content).filter(Boolean);
        leadAnun = leads.map(l => l.utm_term).filter(Boolean);
      }

      // Mesclar todas as fontes: Meta API + leads (as conversas entram pelos rótulos acima)
      setExtra({ camps: [...metaCamps, ...leadCamps], conj: [...metaConj, ...leadConj], anun: [...metaCriativos, ...leadAnun] });
    }
    loadAds();
  }, []);

  const etapasInbox = etapas.map(e => ({ key: e.nome, label: e.nome }));

  return (
    <div className="modal-overlay" onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div className="modal animate-in" style={{ maxWidth:"560px",maxHeight:"90vh",overflowY:"auto" }}>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"24px" }}>
          <h2 style={{ fontSize:"17px",fontWeight:"600" }}>Filtros Avançados</h2>
          <button onClick={onClose} className="btn-ghost" style={{ padding:"6px",cursor:"pointer" }}><X size={16}/></button>
        </div>

        <div style={{ display:"flex",flexDirection:"column",gap:"18px" }}>
          {/* Origem e Etapa */}
          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:"12px" }}>
            <div className="form-group">
              <label className="form-label">Origem</label>
              <select className="form-input" value={local.origem||""} onChange={e=>set("origem",e.target.value)}>
                <option value="">Todas</option>
                {origens.map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Etapa da Jornada</label>
              <select className="form-input" value={local.etapa||""} onChange={e=>set("etapa",e.target.value)}>
                <option value="">Todas</option>
                {etapasInbox.map(e=><option key={e.key} value={e.key}>{e.label}</option>)}
              </select>
            </div>
          </div>

          {/* Datas */}
          <div className="form-group">
            <label className="form-label">Data da Última Mensagem</label>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:"8px" }}>
              <input className="form-input" type="date" placeholder="De" value={local.dataUltimaDe||""} onChange={e=>{set("dataUltimaDe",e.target.value); if(!local.dataUltimaAte) set("dataUltimaAte",e.target.value);}} title="De"/>
              <input className="form-input" type="date" placeholder="Até" value={local.dataUltimaAte||""} onChange={e=>set("dataUltimaAte",e.target.value)} title="Até"/>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Data da Primeira Mensagem</label>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:"8px" }}>
              <input className="form-input" type="date" placeholder="De" value={local.dataPrimeiraDe||""} onChange={e=>{set("dataPrimeiraDe",e.target.value); if(!local.dataPrimeiraAte) set("dataPrimeiraAte",e.target.value);}} title="De"/>
              <input className="form-input" type="date" placeholder="Até" value={local.dataPrimeiraAte||""} onChange={e=>set("dataPrimeiraAte",e.target.value)} title="Até"/>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Data da Última Alteração de Etapa</label>
            <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:"8px" }}>
              <input className="form-input" type="date" placeholder="De" value={local.dataEtapaDe||""} onChange={e=>{set("dataEtapaDe",e.target.value); if(!local.dataEtapaAte) set("dataEtapaAte",e.target.value);}} title="De"/>
              <input className="form-input" type="date" placeholder="Até" value={local.dataEtapaAte||""} onChange={e=>set("dataEtapaAte",e.target.value)} title="Até"/>
            </div>
          </div>

          {/* UTMs */}
          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:"12px" }}>
            <div className="form-group">
              <label className="form-label">UTM Source</label>
              <select className="form-input" value={local.utmSource||""} onChange={e=>set("utmSource",e.target.value)}>
                <option value="">Todos</option>
                {sources.map(s=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">UTM Medium</label>
              <select className="form-input" value={local.utmMedium||""} onChange={e=>set("utmMedium",e.target.value)}>
                <option value="">Todos</option>
                {mediums.map(m=><option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">UTM Campaign</label>
              <input className="form-input" placeholder="UTM Campaign" value={local.utmCampaign||""} onChange={e=>set("utmCampaign",e.target.value)}/>
            </div>
          </div>

          {/* Link Rastreável */}
          {links.length > 0 && (
            <div className="form-group">
              <label className="form-label">Link Rastreável</label>
              <select className="form-input" value={local.link||""} onChange={e=>set("link",e.target.value)}>
                <option value="">Todos</option>
                {links.map(l=><option key={l} value={l}>{l}</option>)}
              </select>
            </div>
          )}

          {/* Campanha / Conjunto / Criativo */}
          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:"12px" }}>
            <div className="form-group">
              <label className="form-label">Campanha de Anúncio</label>
              <SearchSelect value={local.campanha||""} onChange={v=>set("campanha",v)} options={campanhas} placeholder="Todas"/>
            </div>
            <div className="form-group">
              <label className="form-label">Conjunto de Anúncio</label>
              <SearchSelect value={local.conjunto||""} onChange={v=>set("conjunto",v)} options={conjuntos} placeholder="Todos"/>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Criativo</label>
            <SearchSelect value={local.anuncio||""} onChange={v=>set("anuncio",v)} options={anuncios} placeholder="Todos"/>
          </div>
        </div>

        <div style={{ display:"flex",justifyContent:"space-between",marginTop:"24px" }}>
          <button className="btn-secondary" onClick={onClose} style={{ cursor:"pointer" }}>Fechar</button>
          <button className="btn-primary" onClick={()=>{onChange(local);onClose();}} style={{ cursor:"pointer" }}>Aplicar</button>
        </div>
      </div>
    </div>
  );
}

const PAGE_SIZE = 100;
const CONVERSAS_SELECT = "id,contato_numero,contato_nome,contato_foto,contato_jid,ultima_mensagem,ultima_mensagem_at,primeira_mensagem_at,etapa_alterada_at,nao_lidas,origem,etapa_jornada,leadgen_id,utm_source,utm_medium,utm_campaign,utm_content,utm_term,link_nome,fbclid,nome_anuncio,created_at,finalizado_at,agendou_at";

export default function InboxPage() {
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [etapas, setEtapas] = useState<EtapaJornada[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState("");
  const [filtros, setFiltros] = useState<any>({});
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [detalhes, setDetalhes] = useState<Conversa|null>(null);
  const [chatDireto, setChatDireto] = useState<Conversa|null>(null);
  const [sincronizandoTudo, setSincronizandoTudo] = useState(false);
  const [syncLeadsMeta, setSyncLeadsMeta] = useState(false);
  const [syncProgresso, setSyncProgresso] = useState("");
  const [autoRastreando, setAutoRastreando] = useState(false);
  const [reclassificando, setReclassificando] = useState(false);
  const [importandoTintim, setImportandoTintim] = useState(false);
  const [acoesAberto, setAcoesAberto] = useState(false);
  const acoesRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [enviandoCrm, setEnviandoCrm] = useState<Set<string>>(new Set());
  const [enviadosCrm, setEnviadosCrm] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(0);
  const [temMais, setTemMais] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [kpisDb, setKpisDb] = useState({ total: 0, meta: 0, formulario: 0, google: 0, outras: 0, naoRastreada: 0 });

  const mapEtapaCrm = (etapaInbox?: string): string => {
    const mapa: Record<string, string> = {
      "Entrou em contato": "em_contato",
      "Fez Contato": "em_contato",
      "Qualificado": "qualificado",
      "Agendou": "reuniao_agendada",
      "Compareceu": "proposta_enviada",
      "Comprou": "ganho",
      "Fechou": "ganho",
      "Perdido": "novo",
    };
    return mapa[etapaInbox || ""] || "novo";
  };

  const enviarParaCrm = async (c: Conversa) => {
    setEnviandoCrm(prev => new Set(prev).add(c.id));
    try {
      const agId = await getAgenciaId();
      const { error } = await supabase.from("leads").insert({
        agencia_id: agId,
        nome: c.contato_nome || c.contato_numero,
        telefone: c.contato_numero,
        etapa: mapEtapaCrm(c.etapa_jornada),
        utm_source: c.utm_source || undefined,
        utm_medium: c.utm_medium || undefined,
        utm_campaign: c.utm_campaign || undefined,
        utm_content: c.utm_content || undefined,
      });
      if (error) { alert("Erro: " + error.message); return; }
      setEnviadosCrm(prev => new Set(prev).add(c.id));
    } catch (e: any) { alert("Erro ao enviar: " + e.message); }
    finally { setEnviandoCrm(prev => { const s = new Set(prev); s.delete(c.id); return s; }); }
  };

  const carregarKpis = useCallback(async (agId: string) => {
    const [t, m, f, g, o] = await Promise.all([
      supabase.from("conversas").select("*",{count:'exact',head:true}).eq("agencia_id",agId),
      supabase.from("conversas").select("*",{count:'exact',head:true}).eq("agencia_id",agId).eq("origem","Meta Ads"),
      supabase.from("conversas").select("*",{count:'exact',head:true}).eq("agencia_id",agId).eq("origem","Formulário Meta"),
      supabase.from("conversas").select("*",{count:'exact',head:true}).eq("agencia_id",agId).eq("origem","Google Ads"),
      supabase.from("conversas").select("*",{count:'exact',head:true}).eq("agencia_id",agId)
        .not("origem","is",null).neq("origem","Meta Ads").neq("origem","Formulário Meta").neq("origem","Google Ads").neq("origem","Não Rastreada"),
    ]);
    const total = t.count ?? 0;
    const meta = m.count ?? 0;
    const formulario = f.count ?? 0;
    const google = g.count ?? 0;
    const outras = o.count ?? 0;
    setKpisDb({ total, meta, formulario, google, outras, naoRastreada: total - meta - formulario - google - outras });
  }, []);

  const carregar = useCallback(async () => {
    const agId = await getAgenciaId();
    const [{ data: convs }, { data: etps }, { data: leadsExistentes }] = await Promise.all([
      supabase.from("conversas").select(CONVERSAS_SELECT).eq("agencia_id",agId!)
        .order("ultima_mensagem_at",{ascending:false,nullsFirst:false})
        .range(0, PAGE_SIZE - 1),
      supabase.from("jornada_etapas").select("*").eq("agencia_id",agId!).order("ordem"),
      supabase.from("leads").select("telefone").eq("agencia_id",agId!),
    ]);
    setConversas(convs||[]);
    setPagina(1);
    setTemMais((convs||[]).length === PAGE_SIZE);
    setEtapas(etps||[]);
    // Marcar conversas que já têm lead no CRM (pelo telefone)
    if (convs && leadsExistentes) {
      const telefonesNoCrm = new Set(leadsExistentes.map((l: any) => l.telefone).filter(Boolean));
      const jaNoCrm = new Set<string>();
      for (const c of convs) {
        if (c.contato_numero && telefonesNoCrm.has(c.contato_numero)) {
          jaNoCrm.add(c.id);
        }
      }
      setEnviadosCrm(jaNoCrm);
    }
    setLoading(false);
    carregarKpis(agId!);
  }, [carregarKpis]);

  const carregarMais = async () => {
    if (carregandoMais) return;
    setCarregandoMais(true);
    const agId = await getAgenciaId();
    const inicio = pagina * PAGE_SIZE;
    const { data: convs } = await supabase.from("conversas").select(CONVERSAS_SELECT)
      .eq("agencia_id",agId!)
      .order("ultima_mensagem_at",{ascending:false,nullsFirst:false})
      .range(inicio, inicio + PAGE_SIZE - 1);
    setConversas(prev => [...prev, ...(convs||[])]);
    setPagina(p => p + 1);
    setTemMais((convs||[]).length === PAGE_SIZE);
    setCarregandoMais(false);
  };

  const autoRastrear = async () => {
    setAutoRastreando(true);
    try {
      const agId = await getAgenciaId();
      let totalRastreados = 0;
      let offset = 0;
      let temMais = true;
      // Processa em lotes de 30 até não ter mais (max 10 lotes = 300 contatos)
      let rodadas = 0;
      while (temMais && rodadas < 10) {
        const res = await fetch("/api/rastreamento/auto-detect", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ agencia_id: agId, offset }),
        });
        const data = await res.json();
        totalRastreados += data.rastreados || 0;
        temMais = !!data.tem_mais;
        offset = data.proximo_offset || offset + 30;
        rodadas++;
        if (!temMais) break;
      }
      if (totalRastreados > 0) {
        alert(`${totalRastreados} conversa(s) rastreada(s) automaticamente!`);
        carregar();
      } else {
        alert("Nenhuma conversa foi rastreada. Verifique se há links criados no Gerador de Links.");
      }
    } catch { alert("Erro ao auto-rastrear"); }
    finally { setAutoRastreando(false); }
  };

  const sincronizarTudo = async () => {
    if (!confirm("Vai importar TODAS as conversas com TODAS as mensagens. Pode demorar vários minutos. Continuar?")) return;
    setSincronizandoTudo(true);
    setSyncProgresso("Listando conversas...");
    try {
      const agId = await getAgenciaId();

      // Etapa 1: Listar todos os chats (1 request rápido)
      const listarRes = await fetch("/api/evolution/sync-all", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agencia_id: agId, action: "listar" }),
      });
      const listarData = await listarRes.json();
      if (!listarData.ok) { alert("Erro ao listar: " + (listarData.error || "")); return; }

      const items = listarData.items || [];
      const total = items.length;
      let totalMensagens = 0;
      let erros = 0;

      setSyncProgresso(`0 de ${total} conversas`);

      // Etapa 2: Sync cada conversa individualmente (1 request por conversa)
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        try {
          const res = await fetch("/api/evolution/sync-all", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ agencia_id: agId, action: "sync-one", jid: item.jid, info: item.chat }),
          });
          const data = await res.json();
          if (data.ok) totalMensagens += data.mensagens || 0;
          else erros++;
        } catch { erros++; }

        setSyncProgresso(`${i + 1} de ${total} · ${totalMensagens} msgs${erros ? ` · ${erros} erros` : ""}`);

        // Atualizar lista a cada 20 conversas
        if ((i + 1) % 20 === 0) carregar();
      }

      setSyncProgresso("");
      alert(`Sincronização concluída!\n${total} conversa(s)\n${totalMensagens} mensagem(ns)${erros ? `\n${erros} erro(s)` : ""}`);
      carregar();
    } catch { alert("Erro ao sincronizar"); setSyncProgresso(""); }
    finally { setSincronizandoTudo(false); }
  };

  // Ref para sempre chamar a versão mais recente de carregar
  const carregarRef = useRef(carregar);
  carregarRef.current = carregar;

  // Carregar inicial
  useEffect(()=>{carregar();},[carregar]);

  // Tempo real atualiza a lista; várias mudanças juntas viram uma recarga só.
  // Recarga de segurança: a cada 10s se o tempo real cair, a cada 60s com ele ativo.
  const tempoRealListaOk = useRef(false);
  useEffect(()=>{
    let ultimo = Date.now();
    const i = setInterval(()=>{
      if (typeof document !== "undefined" && document.hidden) return;
      const passo = tempoRealListaOk.current ? 60000 : 10000;
      if (Date.now() - ultimo >= passo) { ultimo = Date.now(); carregarRef.current(); }
    }, 5000);
    return()=>clearInterval(i);
  },[]);

  // Realtime: atualizar inbox quando conversas mudarem
  useEffect(()=>{
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let espera: ReturnType<typeof setTimeout> | null = null;
    (async()=>{
      const agId = await getAgenciaId();
      if(!agId) return;
      channel = supabase
        .channel(`inbox-conversas-${agId}`)
        .on("postgres_changes",
          { event:"*", schema:"public", table:"conversas", filter:`agencia_id=eq.${agId}` },
          ()=>{ if (espera) clearTimeout(espera); espera = setTimeout(()=>carregarRef.current(), 500); }
        )
        .subscribe((status)=>{ tempoRealListaOk.current = status === "SUBSCRIBED"; });
    })();
    return()=>{ if(channel) supabase.removeChannel(channel); if (espera) clearTimeout(espera); };
  },[]);

  // Atalho vindo de outras telas: /inbox?conversa=<id>&abrir=rastreio|chat
  const atalhoFeito = useRef(false);
  useEffect(() => {
    if (atalhoFeito.current || typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const id = p.get("conversa");
    if (!id) { atalhoFeito.current = true; return; }
    if (!conversas.length) return; // espera a lista carregar
    atalhoFeito.current = true;
    (async () => {
      let c = conversas.find(x => x.id === id) || null;
      if (!c) {
        const { data } = await supabase.from("conversas").select(CONVERSAS_SELECT).eq("id", id).maybeSingle();
        c = (data as unknown as Conversa) || null;
      }
      if (!c) return;
      if (p.get("abrir") === "chat") setChatDireto(c); else setDetalhes(c);
    })();
  }, [conversas]);

  // Campanha, público e criativo de cada conversa, com o nome do Meta no lugar do ID
  const [nomesIds, setNomesIds] = useState<Record<string, string>>({});
  useEffect(() => {
    const ids = new Set<string>();
    for (const c of conversas) {
      const n = nomesAnuncio(c);
      for (const v of [n.campanha, n.publico, n.anuncio]) if (v && ehId(v) && !(v in nomesIds)) ids.add(v);
    }
    if (!ids.size) return;
    let vivo = true;
    (async () => {
      const { data: s } = await supabase.auth.getSession();
      const lista = Array.from(ids);
      const achados: Record<string, string> = {};
      for (let i = 0; i < lista.length; i += 80) {
        try {
          const r = await fetch("/api/meta/nomes", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${s?.session?.access_token || ""}` },
            body: JSON.stringify({ ids: lista.slice(i, i + 80) }),
          });
          const j = await r.json();
          Object.assign(achados, j?.nomes || {});
        } catch { /* mantém o ID */ }
      }
      for (const id of lista) if (!(id in achados)) achados[id] = ""; // não pergunta de novo
      if (vivo) setNomesIds(prev => ({ ...prev, ...achados }));
    })();
    return () => { vivo = false; };
  }, [conversas]); // eslint-disable-line react-hooks/exhaustive-deps

  const anuncioDe = useCallback((c: Conversa) => {
    const n = nomesAnuncio(c);
    const rotulo = (v: string, f: (s: string) => string = limpar) => (v && ehId(v) && nomesIds[v] ? f(nomesIds[v]) : v);
    return { campanha: rotulo(n.campanha), publico: rotulo(n.publico, norm), anuncio: rotulo(n.anuncio) };
  }, [nomesIds]);

  const filtradas = conversas.filter(c => {
    const matchBusca = c.contato_nome?.toLowerCase().includes(busca.toLowerCase()) || c.contato_numero.includes(busca);
    const f = filtros;
    if (f.origem && f.origem !== "") {
      if (f.origem === "Não Rastreada" && c.origem && c.origem !== "Não Rastreada") return false;
      else if (f.origem === "Outras Origens" && (!c.origem || c.origem === "Meta Ads" || c.origem === "Formulário Meta" || c.origem === "Google Ads" || c.origem === "Não Rastreada")) return false;
      else if (f.origem !== "Não Rastreada" && f.origem !== "Outras Origens" && c.origem !== f.origem) return false;
    }
    if (f.etapas?.length && !f.etapas.includes(c.etapa_jornada)) return false;
    if (f.etapa && c.etapa_jornada !== f.etapa) return false;
    if (f.campanha || f.conjunto || f.anuncio) {
      const a = anuncioDe(c);
      if (f.campanha && a.campanha !== f.campanha && c.utm_campaign !== f.campanha) return false;
      if (f.conjunto && a.publico !== f.conjunto && c.utm_content !== f.conjunto) return false;
      if (f.anuncio && a.anuncio !== f.anuncio && (c as any).nome_anuncio !== f.anuncio) return false;
    }
    if (f.link && c.link_nome !== f.link) return false;
    if (f.utmSource && c.utm_source !== f.utmSource) return false;
    if (f.utmMedium && c.utm_medium !== f.utmMedium) return false;
    if (f.dataPrimeiraDe) { const dp = c.primeira_mensagem_at || c.created_at; if (!dp) return false; if (toLocalDate(dp) < f.dataPrimeiraDe) return false; }
    if (f.dataPrimeiraAte) { const dp = c.primeira_mensagem_at || c.created_at; if (!dp) return false; if (toLocalDate(dp) > f.dataPrimeiraAte) return false; }
    if (f.dataEtapaDe) { if (!c.etapa_alterada_at) return false; if (toLocalDate(c.etapa_alterada_at) < f.dataEtapaDe) return false; }
    if (f.dataEtapaAte) { if (!c.etapa_alterada_at) return false; if (toLocalDate(c.etapa_alterada_at) > f.dataEtapaAte) return false; }
    if (f.dataUltimaDe && toLocalDate(c.ultima_mensagem_at) < f.dataUltimaDe) return false;
    if (f.dataUltimaAte && toLocalDate(c.ultima_mensagem_at) > f.dataUltimaAte) return false;
    return matchBusca;
  });

  // KPIs via count no banco (independente do slice carregado)
  const kpis = kpisDb;

  const filtrosAtivos = Object.values(filtros).filter(Boolean).length;

  // Auto-carregar tudo quando filtros estão ativos (evita resultado parcial)
  const carregarMaisRef = useRef(carregarMais);
  carregarMaisRef.current = carregarMais;
  useEffect(() => {
    if (filtrosAtivos > 0 && temMais && !carregandoMais) {
      carregarMaisRef.current();
    }
  }, [filtrosAtivos, temMais, carregandoMais]);

  // ─── Importar CSV do Tintim ────────────────────────────────
  const importarTintim = async (file: File) => {
    setImportandoTintim(true);
    try {
      const agId = await getAgenciaId();
      const text = await file.text();
      const lines = text.split("\n");
      const headers = lines[0].split(",").map(h => h.trim().replace(/"/g, ""));

      const col = (name: string) => headers.indexOf(name);
      const iNome = col("Nome do Contato");
      const iWhats = col("WhatsApp do Contato");
      const iEtapa = col("Etapa da Jornada");
      const iDataPrimeira = col("Data da Primeira Mensagem");
      const iDataUltima = col("Data da Última Mensagem");
      const iValor = col("Valor da Última Venda");
      const iOrigem = col("Origem");
      const iCampanha = col("Nome da Campanha de Anúncio");
      const iConjunto = col("Nome do Conjunto de Anúncio");
      const iAnuncio = col("Nome do Anúncio");
      const iUtmSource = col("utm_source");
      const iUtmMedium = col("utm_medium");
      const iUtmCampaign = col("utm_campaign");
      const iUtmContent = col("utm_content");
      const iUtmTerm = col("utm_term");

      const mapEtapa: Record<string, string> = {
        "Fez Contato": "em_contato",
        "Agendou": "reuniao_agendada",
        "Não Compareceu": "nao_compareceu",
        "Comprou": "ganho",
        "Não Comprou": "perdido",
        "Não respondeu": "novo",
      };

      // Parse CSV respeitando aspas
      const parseCSVLine = (line: string): string[] => {
        const result: string[] = [];
        let current = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') { inQuotes = !inQuotes; }
          else if (ch === "," && !inQuotes) { result.push(current.trim()); current = ""; }
          else { current += ch; }
        }
        result.push(current.trim());
        return result;
      }

      let importados = 0;
      let duplicados = 0;

      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const cols = parseCSVLine(line);

        const telefone = (cols[iWhats] || "").replace(/\D/g, "");
        if (!telefone) continue;

        const nome = cols[iNome] || "";
        const etapaTintim = cols[iEtapa] || "";
        const etapa = mapEtapa[etapaTintim] || "em_contato";
        const origem = cols[iOrigem] || "";
        const dataPrimeira = cols[iDataPrimeira] || "";
        const dataUltima = cols[iDataUltima] || "";
        const valor = parseFloat(cols[iValor] || "0") || 0;
        const campanha = cols[iCampanha] || "";
        const conjunto = cols[iConjunto] || "";
        const anuncio = cols[iAnuncio] || "";
        const utmSource = cols[iUtmSource] || (origem.includes("Meta") ? "facebook" : "");
        const utmMedium = cols[iUtmMedium] || "";
        const utmCampaign = cols[iUtmCampaign] || campanha;
        const utmContent = cols[iUtmContent] || conjunto;
        const utmTerm = cols[iUtmTerm] || anuncio;

        // Verificar duplicata por telefone
        const { data: existe } = await supabase
          .from("leads")
          .select("id")
          .eq("agencia_id", agId!)
          .eq("telefone", telefone)
          .limit(1)
          .maybeSingle();

        if (existe) { duplicados++; continue; }

        await supabase.from("leads").insert({
          agencia_id: agId,
          nome: nome || telefone,
          telefone,
          etapa,
          valor: valor > 0 ? valor : undefined,
          utm_source: utmSource || undefined,
          utm_medium: utmMedium || undefined,
          utm_campaign: utmCampaign || undefined,
          utm_content: utmContent || undefined,
          utm_term: utmTerm || undefined,
          whatsapp: true,
          created_at: dataPrimeira ? new Date(dataPrimeira).toISOString() : new Date().toISOString(),
        });
        importados++;
      }

      alert(`Importação concluída!\n${importados} contatos importados\n${duplicados} duplicados ignorados`);
      carregar();
    } catch (e: any) {
      console.error(e);
      alert("Erro ao importar: " + (e.message || "verifique o formato do CSV"));
    }
    setImportandoTintim(false);
  };

  return (
    <div className="animate-in">
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>

      <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"20px" }}>
        <div>
          <div className="breadcrumb"><a href="/">Início</a><span>›</span><span className="current">Conversas</span></div>
          <h1 style={{ fontSize:"22px",fontWeight:"600" }}>Conversas</h1>
        </div>
      </div>

      {/* KPIs clicáveis */}
      <div style={{ display:"grid",gridTemplateColumns:"repeat(6,1fr)",gap:"10px",marginBottom:"20px" }}>
        {[
          {icon:"#0A1826",label:"Total",value:kpis.total,filtro:""},
          {icon:"#1C6CA6",label:"Meta Ads",value:kpis.meta,filtro:"Meta Ads"},
          {icon:"#144E73",label:"Formulário Meta",value:kpis.formulario,filtro:"Formulário Meta"},
          {icon:"#C2620E",label:"Google Ads",value:kpis.google,filtro:"Google Ads"},
          {icon:"#8CC6EC",label:"Outras",value:kpis.outras,filtro:"Outras Origens"},
          {icon:"#CBD5DF",label:"Não Rastreada",value:kpis.naoRastreada,filtro:"Não Rastreada"},
        ].map(k=>(
          <div key={k.label} className="card" style={{ padding:"12px 14px",cursor:"pointer",borderColor:filtros.origem===k.filtro&&k.filtro?"var(--brand)":"" }}
            onClick={()=>setFiltros((f:any)=>({...f,origem:f.origem===k.filtro?"":k.filtro}))}>
            <div style={{ display:"flex",flexDirection:"column",gap:"6px" }}>
              <p style={{ fontSize:"13px",color:"var(--ink-2)",margin:0,display:"flex",alignItems:"center",gap:"6px" }}><span style={{ width:"8px",height:"8px",borderRadius:"50%",background:k.icon,flex:"none" }}/>{k.label}</p>
              <p className="font-title" style={{ fontSize:"26px",fontWeight:600,color:"var(--navy)",margin:0,lineHeight:1.1 }}>{k.value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Barra de busca e filtros */}
      <div className="table-wrapper">
        <div style={{ padding:"12px 16px",borderBottom:"1px solid var(--border)",display:"flex",gap:"10px",alignItems:"center" }}>
          <div style={{ position:"relative",flex:1 }}>
            <Search size={13} style={{ position:"absolute",left:"10px",top:"50%",transform:"translateY(-50%)",color:"var(--text-secondary)" }}/>
            <input className="search-input" placeholder="Telefone ou nome..." value={busca}
              onChange={e=>setBusca(e.target.value)} style={{ paddingLeft:"32px" }}/>
          </div>
          <button onClick={()=>setFiltrosAbertos(true)} className="btn-secondary" style={{ cursor:"pointer",fontSize:"12px",padding:"7px 12px",position:"relative" }}>
            <Filter size={13}/> Filtros
            {filtrosAtivos > 0 && <span style={{ position:"absolute",top:"-4px",right:"-4px",background:"var(--brand)",color:"#FFFFFF",fontSize:"9px",fontWeight:"800",borderRadius:"50%",width:"14px",height:"14px",display:"flex",alignItems:"center",justifyContent:"center" }}>{filtrosAtivos}</span>}
          </button>
          {filtrosAtivos > 0 && (
            <button onClick={()=>setFiltros({})} className="btn-ghost" style={{ cursor:"pointer",fontSize:"12px",color:"var(--alert-text)" }}>
              <X size={12}/> Limpar
            </button>
          )}
          <button onClick={carregar} className="btn-ghost" style={{ padding:"8px",cursor:"pointer" }}><RefreshCw size={14}/></button>
          {/* Ações avançadas dropdown */}
          <div ref={acoesRef} style={{ position:"relative" }}>
            <button
              onClick={()=>setAcoesAberto(a=>!a)}
              className="btn-secondary"
              style={{ cursor:"pointer",fontSize:"12px",padding:"7px 12px",display:"flex",alignItems:"center",gap:"6px",borderColor:acoesAberto?"var(--brand)":undefined,color:acoesAberto?"var(--brand)":undefined }}
            >
              <Zap size={12}/> Ações avançadas <ChevronDown size={11} style={{ transform:acoesAberto?"rotate(180deg)":"none",transition:"transform 0.2s" }}/>
            </button>
            {acoesAberto && (
              <div style={{ position:"absolute",top:"calc(100% + 6px)",right:0,background:"var(--card-bg)",border:"1px solid var(--border)",borderRadius:"12px",padding:"6px",minWidth:"220px",zIndex:50,boxShadow:"var(--shadow-hover)" }}>
                <div style={{ padding:"6px 10px 4px",fontSize:"10px",fontWeight:"600",color:"var(--text-secondary)",textTransform:"uppercase",letterSpacing:"0.06em" }}>Manutenção</div>
                <button onClick={()=>{ setAcoesAberto(false); autoRastrear(); }} disabled={autoRastreando} style={{ display:"flex",alignItems:"center",gap:"8px",width:"100%",padding:"8px 10px",background:"none",border:"none",borderRadius:"8px",cursor:"pointer",color:"var(--navy)",fontSize:"13px",textAlign:"left" }} onMouseEnter={e=>(e.currentTarget.style.background="var(--hover-row)")} onMouseLeave={e=>(e.currentTarget.style.background="none")}>
                  <Search size={12} style={{ animation:autoRastreando?"spin 1s linear infinite":"none",color:"var(--brand)" }}/> {autoRastreando?"Rastreando...":"Auto-rastrear"}
                </button>
                <button onClick={()=>{ setAcoesAberto(false); sincronizarTudo(); }} disabled={sincronizandoTudo} style={{ display:"flex",alignItems:"center",gap:"8px",width:"100%",padding:"8px 10px",background:"none",border:"none",borderRadius:"8px",cursor:"pointer",color:"var(--navy)",fontSize:"13px",textAlign:"left" }} onMouseEnter={e=>(e.currentTarget.style.background="var(--hover-row)")} onMouseLeave={e=>(e.currentTarget.style.background="none")}>
                  <RefreshCw size={12} style={{ animation:sincronizandoTudo?"spin 1s linear infinite":"none",color:"var(--brand)" }}/> {sincronizandoTudo?(syncProgresso||"Importando..."):"Importar tudo"}
                </button>
                <button onClick={async()=>{
                  setAcoesAberto(false);
                  setSyncLeadsMeta(true);
                  try {
                    const agId = await getAgenciaId();
                    const res = await fetch("/api/meta/sync-leads",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({agencia_id:agId})});
                    const data = await res.json();
                    if(data.ok) alert(`Sync concluído! ${data.campanhas} campanhas, ${data.ads} anúncios, ${data.sincronizados} leads, ${data.novos} novos`);
                    else alert(`Erro: ${data.error||data.motivo}`);
                    carregar();
                  } catch(e:any){alert("Erro: "+e.message);}
                  setSyncLeadsMeta(false);
                }} disabled={syncLeadsMeta} style={{ display:"flex",alignItems:"center",gap:"8px",width:"100%",padding:"8px 10px",background:"none",border:"none",borderRadius:"8px",cursor:"pointer",color:"var(--navy)",fontSize:"13px",textAlign:"left" }} onMouseEnter={e=>(e.currentTarget.style.background="var(--hover-row)")} onMouseLeave={e=>(e.currentTarget.style.background="none")}>
                  <RefreshCw size={12} style={{ animation:syncLeadsMeta?"spin 1s linear infinite":"none",color:"var(--success)" }}/> {syncLeadsMeta?"Sincronizando...":"Sync Leads Meta"}
                </button>
                <div style={{ height:"1px",background:"var(--border)",margin:"4px 0" }}/>
                <input ref={fileInputRef} type="file" accept=".csv" style={{ display: "none" }}
                  onChange={e => { if (e.target.files?.[0]) importarTintim(e.target.files[0]); e.target.value = ""; }} />
                <button onClick={() => { setAcoesAberto(false); fileInputRef.current?.click(); }} disabled={importandoTintim} style={{ display:"flex",alignItems:"center",gap:"8px",width:"100%",padding:"8px 10px",background:"none",border:"none",borderRadius:"8px",cursor:"pointer",color:"var(--navy)",fontSize:"13px",textAlign:"left" }} onMouseEnter={e=>(e.currentTarget.style.background="var(--hover-row)")} onMouseLeave={e=>(e.currentTarget.style.background="none")}>
                  <Upload size={12} style={{ color:"var(--caution-text)" }}/> {importandoTintim ? "Importando..." : "Importar Tintim"}
                </button>
              </div>
            )}
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Contato</th>
              <th>Origem</th>
              <th>Etapa da jornada</th>
              <th>Primeira mensagem</th>
              <th>ÚLTIMA MENSAGEM ↓</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading?(
              <tr><td colSpan={6} style={{ textAlign:"center",color:"var(--text-secondary)",padding:"48px" }}>Carregando...</td></tr>
            ):!filtradas.length?(
              <tr><td colSpan={6} style={{ textAlign:"center",color:"var(--text-secondary)",padding:"48px" }}>Nenhuma conversa encontrada.</td></tr>
            ):filtradas.map(c=>(
              <tr key={c.id}>
                <td>
                  <div style={{ display:"flex",alignItems:"center",gap:"8px" }}>
                    <div style={{ position:"relative" }}>
                      <Avatar nome={c.contato_nome||c.contato_numero} foto={c.contato_foto} size={32}/>
                      {c.nao_lidas>0&&<span style={{ position:"absolute",top:"-3px",right:"-3px",background:"var(--brand)",color:"#FFFFFF",fontSize:"9px",fontWeight:"800",borderRadius:"50%",width:"14px",height:"14px",display:"flex",alignItems:"center",justifyContent:"center" }}>{c.nao_lidas>9?"9+":c.nao_lidas}</span>}
                    </div>
                    <div>
                      <p style={{ fontSize:"13px",fontWeight:"600",color:"var(--navy)",margin:0 }}>{c.contato_nome||"—"}</p>
                      <p style={{ fontSize:"12px",color:"var(--text-secondary)",margin:0 }}>{formatarNumero(c.contato_numero)}</p>
                    </div>
                  </div>
                </td>
                <td><OrigemBadge origem={c.origem}/></td>
                <td><EtapaBadge etapa={c.etapa_jornada}/></td>
                <td style={{ color:"var(--text-secondary)",fontSize:"12px" }}>{formatarData(c.primeira_mensagem_at||c.created_at)}</td>
                <td style={{ color:"var(--text-secondary)",fontSize:"12px" }}>{formatarData(c.ultima_mensagem_at)}</td>
                <td>
                  <div style={{ display:"flex",gap:"6px" }}>
                    <button onClick={()=>setDetalhes(c)} style={{ display:"flex",alignItems:"center",gap:"4px",padding:"5px 8px",borderRadius:"6px",border:"1px solid var(--border)",background:"var(--hover-row)",color:"var(--text-secondary)",cursor:"pointer",fontSize:"12px" }}>
                      <Eye size={12}/> Ver
                    </button>
                    <button onClick={()=>setChatDireto(c)} style={{ display:"flex",alignItems:"center",gap:"4px",padding:"5px 8px",borderRadius:"6px",border:"1px solid var(--border)",background:"var(--hover-row)",color:"var(--text-secondary)",cursor:"pointer",fontSize:"12px" }}>
                      <MessageCircle size={12}/>
                    </button>
                    <button onClick={()=>enviarParaCrm(c)} disabled={enviandoCrm.has(c.id)||enviadosCrm.has(c.id)}
                      style={{ display:"flex",alignItems:"center",gap:"4px",padding:"5px 8px",borderRadius:"6px",border:"1px solid",fontSize:"12px",cursor:enviadosCrm.has(c.id)?"default":"pointer",
                        borderColor:enviadosCrm.has(c.id)?"rgba(30,107,82,0.3)":"var(--border)",background:enviadosCrm.has(c.id)?"rgba(30,107,82,0.08)":"var(--hover-row)",color:enviadosCrm.has(c.id)?"var(--success)":"var(--text-secondary)" }}>
                      <UserPlus size={12}/> {enviandoCrm.has(c.id)?"...":enviadosCrm.has(c.id)?"CRM ✓":"CRM"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {temMais && (
          <div style={{ padding:"12px 16px",borderTop:"1px solid var(--border)",textAlign:"center" }}>
            {filtrosAtivos > 0 ? (
              <span style={{ fontSize:"12px",color:"var(--text-secondary)",display:"inline-flex",alignItems:"center",gap:"6px" }}>
                <RefreshCw size={12} style={{ animation:"spin 1s linear infinite" }}/>
                Carregando resultados completos...
              </span>
            ) : (
              <button onClick={carregarMais} disabled={carregandoMais} className="btn-secondary"
                style={{ cursor:"pointer",fontSize:"12px",padding:"7px 20px",display:"inline-flex",alignItems:"center",gap:"6px" }}>
                <RefreshCw size={12} style={{ animation:carregandoMais?"spin 1s linear infinite":"none" }}/>
                {carregandoMais ? "Carregando..." : `Carregar mais (${kpisDb.total - conversas.length} restantes)`}
              </button>
            )}
          </div>
        )}

        {kpisDb.total > 0 && (
          <div style={{ padding:"10px 16px",borderTop:"1px solid var(--border)",fontSize:"12px",color:"var(--text-secondary)" }}>
            {filtradas.length} exibida{filtradas.length!==1?"s":""} · {conversas.length} carregada{conversas.length!==1?"s":""} · {kpisDb.total} total
          </div>
        )}
      </div>

      {filtrosAbertos && <FiltrosAvancados conversas={conversas} filtros={filtros} onChange={setFiltros} onClose={()=>setFiltrosAbertos(false)} etapas={etapas} anuncioDe={anuncioDe}/>}
      {detalhes && <DetalhesModal conversa={detalhes} etapas={etapas} onClose={()=>setDetalhes(null)}
        onEtapaChange={etapa=>setConversas(prev=>prev.map(c=>c.id===detalhes.id?{...c,etapa_jornada:etapa}:c))}
        onConversaUpdate={updates=>{setConversas(prev=>prev.map(c=>c.id===detalhes.id?{...c,...updates}:c));setDetalhes(d=>d?{...d,...updates}:d);}}
      />}
      {chatDireto && <ChatLateral conversa={chatDireto} onClose={()=>setChatDireto(null)}/>}
    </div>
  );
}
