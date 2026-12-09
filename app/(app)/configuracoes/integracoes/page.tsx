"use client";

import { useState, useEffect, useCallback } from "react";
import { MessageCircle, Bot, CreditCard, Target, Check, Eye, EyeOff, Plus, Trash2, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { supabase, getAgenciaId } from "@/lib/hooks";
import EmbeddedSignup from "@/components/EmbeddedSignup";

interface Instancia {
  id?: string;
  name: string;
  connectionStatus: string;
  profileName?: string;
  profilePicUrl?: string;
  // compatibilidade com formato antigo
  instance?: { instanceName: string; status?: string; state?: string; };
  state?: string;
  _placeholder?: boolean;
}

// ─── Versão CLIENTE: só QR Code WhatsApp + Meta Pixel ────────
function IntegracoesCliente() {
  const [evoUrl, setEvoUrl] = useState("");
  const [evoKey, setEvoKey] = useState("");
  const [instancia, setInstancia] = useState("");
  const [desconectando, setDesconectando] = useState(false);
  const [agenciaId, setAgenciaId] = useState<string | null>(null);
  const [waConectado, setWaConectado] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profilePic, setProfilePic] = useState("");
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [pairingPhone, setPairingPhone] = useState("");
  const [pairingMode, setPairingMode] = useState(false);
  const [novaInstancia, setNovaInstancia] = useState("");
  const [criando, setCriando] = useState(false);
  const [loading, setLoading] = useState(true);

  // Meta
  const [pixelId, setPixelId] = useState("");
  const [metaToken, setMetaToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [metaAtivo, setMetaAtivo] = useState(false);
  const [metaAdAccountId, setMetaAdAccountId] = useState("");
  const [metaBusinessToken, setMetaBusinessToken] = useState("");
  const [showBusinessToken, setShowBusinessToken] = useState(false);
  const [metaAdsAtivo, setMetaAdsAtivo] = useState(false);
  const [tokenStatus, setTokenStatus] = useState<{valid:boolean;expires?:string;name?:string}|null>(null);

  // IA
  const [openaiKey, setOpenaiKeyC] = useState("");
  const [openaiAtivoC, setOpenaiAtivoC] = useState(false);
  const [openaiModeloC, setOpenaiModeloC] = useState("gpt-4o-mini");
  const [openaiPromptC, setOpenaiPromptC] = useState("");
  const [openaiMaxTokensC, setOpenaiMaxTokensC] = useState(500);
  const [openaiTempC, setOpenaiTempC] = useState(0.7);
  const [openaiContextoC, setOpenaiContextoC] = useState(10);
  const [openaiHorarioInicioC, setOpenaiHorarioInicioC] = useState("");
  const [openaiHorarioFimC, setOpenaiHorarioFimC] = useState("");
  const [grupoNotificacaoJid, setGrupoNotificacaoJid] = useState("");

  // Link de reconexão
  const [reconexaoToken, setReconexaoToken] = useState<string | null>(null);
  const [linkCopiado, setLinkCopiado] = useState(false);
  const [gerandoToken, setGerandoToken] = useState(false);

  // Modal de seleção pós-OAuth
  const [showSelector, setShowSelector] = useState(false);
  const [contasDisponiveis, setContasDisponiveis] = useState<any[]>([]);
  const [buscarConta, setBuscarConta] = useState("");
  const [pixelsDisponiveis, setPixelsDisponiveis] = useState<any[]>([]);
  const [contaSelecionada, setContaSelecionada] = useState("");
  const [pixelSelecionado, setPixelSelecionado] = useState("");
  const [carregandoMeta, setCarregandoMeta] = useState(false);
  const [agenciaIdSeletor, setAgenciaIdSeletor] = useState<string | null>(null); // agência alvo do seletor (pode ser filha)

  // Helper para chamar Evolution API sempre com agencia_id
  const evoCall = useCallback(async (action: string, instanceName?: string, payload?: Record<string, unknown>) => {
    const res = await fetch("/api/evolution", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, instanceName, payload, agencia_id: agenciaId }),
    });
    return res.json();
  }, [agenciaId]);

  // Polling: checa status da conexão a cada 5s quando QR está visível
  useEffect(() => {
    if (!qrCode || !instancia || waConectado) return;
    const interval = setInterval(async () => {
      try {
        const data = await evoCall("status", instancia);
        const status = (data?.state || data?.instance?.state || "").toLowerCase();
        if (status === "open" || status === "connected") {
          setWaConectado(true);
          setQrCode(null);
          // Buscar profile e número
          const instances = await evoCall("fetchInstances");
          let waNumero = "";
          if (Array.isArray(instances)) {
            const inst = instances.find((i: any) => (i.name || i.instance?.instanceName) === instancia);
            if (inst) {
              setProfileName(inst.profileName || instancia);
              setProfilePic(inst.profilePicUrl || "");
              if (inst.owner) waNumero = inst.owner.replace("@s.whatsapp.net", "").replace(/\D/g, "");
            }
          }
          const updateData: any = { whatsapp_conectado: true };
          if (waNumero) updateData.whatsapp_numero = waNumero;
          await supabase.from("agencias").update(updateData).eq("id", agenciaId!);

          // Configurar webhook automaticamente pra receber mensagens em tempo real
          try {
            const webhookUrl = `${window.location.origin}/api/webhook/whatsapp?secret=60efd4060d088e27af797cb1b2e8cdc198d34ee3a7260ebbe1d2160e9ab2453c`;
            await evoCall("setWebhook", instancia, {
              url: webhookUrl,
              webhook_by_events: false,
              webhook_base64: false,
              events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"],
            });
          } catch {}

          // Sync automático: listar chats e syncar os primeiros 20
          try {
            const listRes = await fetch("/api/evolution/sync-all", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ agencia_id: agenciaId, action: "listar" }),
            });
            const listData = await listRes.json();
            if (listData.ok && listData.items) {
              for (const item of listData.items.slice(0, 20)) {
                await fetch("/api/evolution/sync-all", {
                  method: "POST", headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ agencia_id: agenciaId, action: "sync-one", jid: item.jid, info: item.chat }),
                }).catch(() => {});
              }
            }
          } catch {}

          // Auto-rastrear: busca campanha/anúncio para contatos @lid via Evolution + Meta API
          fetch("/api/rastreamento/auto-detect", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ agencia_id: agenciaId }),
          }).catch(() => {});
        }
      } catch {}
    }, 5000);
    return () => clearInterval(interval);
  }, [qrCode, instancia, waConectado, agenciaId, evoCall]);

  // Polling: checa status quando pairing code está visível
  useEffect(() => {
    if (!pairingCode || !instancia || waConectado) return;
    const interval = setInterval(async () => {
      try {
        const data = await evoCall("status", instancia);
        const status = (data?.state || data?.instance?.state || "").toLowerCase();
        if (status === "open" || status === "connected") {
          setWaConectado(true);
          setPairingCode(null);
          const instances = await evoCall("fetchInstances");
          let waNumero = "";
          if (Array.isArray(instances)) {
            const inst = instances.find((i: any) => (i.name || i.instance?.instanceName) === instancia);
            if (inst) {
              setProfileName(inst.profileName || instancia);
              setProfilePic(inst.profilePicUrl || "");
              if (inst.owner) waNumero = inst.owner.replace("@s.whatsapp.net", "").replace(/\D/g, "");
            }
          }
          const updateData: any = { whatsapp_conectado: true };
          if (waNumero) updateData.whatsapp_numero = waNumero;
          await supabase.from("agencias").update(updateData).eq("id", agenciaId!);
        }
      } catch {}
    }, 5000);
    return () => clearInterval(interval);
  }, [pairingCode, instancia, waConectado, agenciaId, evoCall]);

  // Auto-refresh QR Code a cada 18s (QR expira em ~20s)
  useEffect(() => {
    if (!qrCode || !instancia || waConectado) return;
    const interval = setInterval(async () => {
      try {
        const data = await evoCall("connect", instancia);
        const newQr = extractQr(data);
        if (newQr) setQrCode(newQr);
      } catch {}
    }, 18000);
    return () => clearInterval(interval);
  }, [qrCode, instancia, waConectado, evoCall]);

  // Lista as contas de anúncio do token e abre o seletor de conta + pixel.
  // Usado no retorno do Facebook e no botão "Escolher conta e pixel" (sem reconectar).
  async function abrirSeletorContas(token: string, agenciaAlvo: string) {
    setCarregandoMeta(true);
    try {
      const resContas = await fetch("/api/meta-ads/contas-pixels", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, agencia_id: agenciaAlvo }),
      });
      const j = await resContas.json().catch(() => ({ error: `o servidor demorou ou falhou (${resContas.status})` }));
      if (j.error) alert("Não foi possível listar as contas de anúncio: " + j.error);
      else if (!j.contas?.length) alert("Este Facebook não tem acesso a nenhuma conta de anúncio. Confira se a pessoa conectada tem acesso à conta da cliente no Gerenciador de Negócios.");
      setContasDisponiveis(j.contas || []);
      setAgenciaIdSeletor(agenciaAlvo);
      if (j.contas?.length) setShowSelector(true);
    } catch (e: any) {
      alert("Não foi possível listar as contas de anúncio: " + (e?.message || "erro de conexão"));
    }
    setCarregandoMeta(false);
  }

  useEffect(() => {
    async function load() {
      const agId = await getAgenciaId();
      setAgenciaId(agId);
      const { data } = await supabase.from("agencias").select("*").eq("id", agId!).single();
      if (data) {
        // Se a agência filha não tem Evolution, puxar da mãe
        let evoUrlFinal = data.evolution_url || "";
        let evoKeyFinal = data.evolution_key || "";
        if (!evoUrlFinal && data.parent_id) {
          const { data: parent } = await supabase.from("agencias").select("evolution_url, evolution_key").eq("id", data.parent_id).single();
          if (parent) {
            evoUrlFinal = parent.evolution_url || "";
            evoKeyFinal = parent.evolution_key || "";
          }
        }
        setEvoUrl(evoUrlFinal);
        setEvoKey(evoKeyFinal);
        setPixelId(data.meta_pixel_id || "");
        setMetaToken(data.meta_token || "");
        setMetaAtivo(data.meta_ativo || false);
        setMetaAdAccountId(data.meta_ad_account_id || "");
        setMetaBusinessToken(data.meta_business_token || "");
        setMetaAdsAtivo(data.meta_ads_ativo || false);
        setOpenaiKeyC(data.openai_key || "");
        setOpenaiAtivoC(data.openai_ativo || false);
        setOpenaiModeloC(data.openai_modelo || "gpt-4o-mini");
        setOpenaiPromptC(data.openai_prompt_sistema || "");
        setOpenaiMaxTokensC(data.openai_max_tokens || 500);
        setOpenaiTempC(Number(data.openai_temperatura) || 0.7);
        setOpenaiContextoC(data.openai_contexto_mensagens || 10);
        setOpenaiHorarioInicioC(data.openai_horario_inicio || "");
        setOpenaiHorarioFimC(data.openai_horario_fim || "");
        setGrupoNotificacaoJid(data.grupo_notificacao_jid || "");
        setReconexaoToken(data.reconexao_token || null);

        // Validar token contra a API do Meta (1 chamada leve no carregamento)
        if (data.meta_business_token) {
          try {
            const meRes = await fetch(`https://graph.facebook.com/v21.0/me?fields=name&access_token=${data.meta_business_token}`);
            const meData = await meRes.json();
            if (meData.error) {
              // Rate limit (code 4) é transitório — não marcar como inválido
              if (meData.error.code === 4 || meData.error.is_transient) {
                setTokenStatus({ valid: true, expires: "—", name: "verificando..." });
              } else {
                setTokenStatus({ valid: false });
              }
            } else {
              setTokenStatus({ valid: true, expires: "—", name: meData.name || "" });
            }
          } catch {
            setTokenStatus({ valid: false });
          }
        }
        // Verificar instância salva desta agência
        const instSalva = data.whatsapp_instancia || "";
        if (evoUrlFinal && evoKeyFinal && instSalva) {
          try {
            const res = await fetch("/api/evolution", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "fetchInstances", agencia_id: agId }),
            });
            const instances = await res.json();
            if (Array.isArray(instances)) {
              const inst = instances.find((i: any) => (i.name || i.instance?.instanceName) === instSalva);
              if (inst) {
                const status = (inst.connectionStatus || inst.instance?.state || "").toLowerCase();
                const conectado = status === "open" || status === "connected";
                setInstancia(instSalva);
                setWaConectado(conectado);
                setProfileName(inst.profileName || instSalva);
                setProfilePic(inst.profilePicUrl || "");
                // Garantir webhook configurado em toda visita
                if (conectado) {
                  try {
                    const webhookUrl = `${window.location.origin}/api/webhook/whatsapp?secret=60efd4060d088e27af797cb1b2e8cdc198d34ee3a7260ebbe1d2160e9ab2453c`;
                    await fetch("/api/evolution", {
                      method: "POST", headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "setWebhook", instanceName: instSalva, agencia_id: agId,
                        payload: {
                          url: webhookUrl, webhook_by_events: false, webhook_base64: false,
                          events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"],
                        },
                      }),
                    });
                  } catch {}
                }
              }
            }
          } catch {}
        }

        // Detectar retorno do OAuth Meta — abrir seletor (após setLoading(false) para não bloquear a página)
        setLoading(false);
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          if (params.get("meta_success") === "true") {
            // Usar agencia_id da URL se disponível (caso de agência filha onde sessionStorage tem o master)
            const agenciaIdUrl = params.get("agencia_id");
            // Token recém-gerado no login: o callback grava nos dois campos; usa o business e cai pro meta_token
            let tokenParaSeletor = data.meta_business_token || data.meta_token;
            if (agenciaIdUrl && agenciaIdUrl !== agId) {
              // Buscar token da agência correta (filha)
              const { data: agFilha } = await supabase.from("agencias")
                .select("meta_business_token, meta_token").eq("id", agenciaIdUrl).single();
              const t = agFilha?.meta_business_token || agFilha?.meta_token;
              if (t) tokenParaSeletor = t;
            }
            window.history.replaceState({}, "", "/configuracoes/integracoes");
            if (tokenParaSeletor) await abrirSeletorContas(tokenParaSeletor, agenciaIdUrl || agId!);
            else alert("A conexão com o Facebook não salvou o acesso. Tente conectar de novo.");
          }
        }
        return;
      }
      setLoading(false);
    }
    load();
  }, []);

  // Extrair QR de qualquer formato de resposta do Evolution
  const extractQr = (data: any): string | null => {
    if (!data) return null;
    return data.base64 || data.qrcode?.base64 || data.qrcode?.code || data.code || data.qr || null;
  };

  const copiarLinkReconexao = () => {
    if (!reconexaoToken) return;
    const link = `${window.location.origin}/reconectar/${reconexaoToken}`;
    navigator.clipboard.writeText(link).then(() => {
      setLinkCopiado(true);
      setTimeout(() => setLinkCopiado(false), 2500);
    }).catch(() => alert(link));
  };

  const gerarTokenReconexao = async () => {
    setGerandoToken(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) { alert("Sessão expirada. Recarregue a página."); setGerandoToken(false); return; }
      const agId = agenciaId || await getAgenciaId();
      const res = await fetch("/api/reconexao/gerar-token", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ agencia_id: agId }),
      });
      const data = await res.json();
      if (data.token) {
        setReconexaoToken(data.token);
        const link = `${window.location.origin}/reconectar/${data.token}`;
        navigator.clipboard.writeText(link).then(() => {
          setLinkCopiado(true);
          setTimeout(() => setLinkCopiado(false), 2500);
        }).catch(() => alert(link));
      } else {
        alert(data.error || "Erro ao gerar link");
      }
    } catch (e) { console.error(e); alert("Erro ao gerar link"); }
    setGerandoToken(false);
  };

  const conectarWA = async () => {
    if (!evoUrl || !evoKey) { alert("Evolution API não configurada. Peça para seu gestor configurar."); return; }
    setCriando(true);
    try {
      const agId = agenciaId || await getAgenciaId();

      const res = await fetch("/api/evolution/reconectar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agencia_id: agId }),
      });
      const data = await res.json();

      if (data.ja_conectado) {
        setInstancia(instancia || "");
        setWaConectado(true);
        await supabase.from("agencias").update({ whatsapp_conectado: true }).eq("id", agId!);
        setCriando(false);
        return;
      }
      if (data.em_andamento) {
        alert(data.mensagem || "Reconexão já em andamento. Aguarde alguns segundos e tente novamente.");
        setCriando(false);
        return;
      }
      if (data.qr) {
        setQrCode(data.qr);
        if (data.instancia) {
          setInstancia(data.instancia);
          await supabase.from("agencias").update({ whatsapp_instancia: data.instancia }).eq("id", agId!);
        }
        setCriando(false);
        return;
      }
      alert(data.error || "Não foi possível gerar o QR Code. Tente novamente.");
      console.error("[QR] resposta:", JSON.stringify(data));
    } catch (e) { console.error("[QR] Erro:", e); alert("Erro ao conectar. Verifique sua conexão e tente novamente."); }
    setCriando(false);
  };

  const conectarViaCodigo = async () => {
    if (!evoUrl || !evoKey) { alert("Evolution API não configurada. Peça para seu gestor configurar."); return; }
    const telefone = pairingPhone.replace(/\D/g, "");
    if (!telefone || telefone.length < 10) { alert("Digite um número de WhatsApp válido com DDD (ex: 11999999999)"); return; }
    setCriando(true);
    try {
      const agId = agenciaId || await getAgenciaId();

      const res = await fetch("/api/evolution/reconectar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agencia_id: agId, numero: telefone }),
      });
      const result = await res.json();
      console.log("[PairingCode] resposta:", JSON.stringify(result).slice(0, 300));

      if (result.instancia) {
        setInstancia(result.instancia);
        await supabase.from("agencias").update({ whatsapp_instancia: result.instancia }).eq("id", agId!);
      }

      if (result.pairing_code) {
        setPairingCode(String(result.pairing_code));
      } else if (result.qr) {
        setQrCode(result.qr);
        setPairingMode(false);
      } else {
        alert(result.error || "Não foi possível gerar o código. Tente via QR Code.");
        console.error("[PairingCode] resposta completa:", JSON.stringify(result));
      }
    } catch (e) { console.error("[PairingCode] Erro:", e); alert("Erro ao gerar código. Tente novamente."); }
    setCriando(false);
  };

  const salvarMeta = async () => {
    const agId = await getAgenciaId();
    const ativo = pixelId.trim().length > 0 && metaToken.trim().length > 0;
    const adsAtivo = metaAdAccountId.trim().length > 0 && metaBusinessToken.trim().length > 0;
    await supabase.from("agencias").update({
      meta_pixel_id: pixelId, meta_token: metaToken, meta_ativo: ativo,
      meta_ad_account_id: metaAdAccountId || null, meta_business_token: metaBusinessToken || null, meta_ads_ativo: adsAtivo,
    }).eq("id", agId!);
    setMetaAtivo(ativo);
    setMetaAdsAtivo(adsAtivo);
    alert("Meta Ads salvo!");
  };

  // Carregar pixels quando seleciona conta de anúncio
  const selecionarConta = async (contaId: string) => {
    setContaSelecionada(contaId);
    setPixelSelecionado("");
    setPixelsDisponiveis([]);
    if (!contaId || !metaBusinessToken) return;
    setCarregandoMeta(true);
    try {
      const res = await fetch("/api/meta-ads/pixels", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: metaBusinessToken, ad_account_id: contaId }),
      });
      const { pixels } = await res.json();
      setPixelsDisponiveis(pixels || []);
      if (pixels?.length === 1) setPixelSelecionado(pixels[0].id);
    } catch {}
    setCarregandoMeta(false);
  };

  // Salvar seleção final
  const salvarSelecao = async () => {
    const agIdAlvo = agenciaIdSeletor || agenciaId;
    if (!contaSelecionada || !agIdAlvo) return alert("Selecione uma conta de anúncio");
    setCarregandoMeta(true);
    try {
      await supabase.from("agencias").update({
        meta_ad_account_id: contaSelecionada,
        meta_pixel_id: pixelSelecionado || null,
        meta_ativo: true,
        meta_ads_ativo: true,
      }).eq("id", agIdAlvo);

      setMetaAdAccountId(contaSelecionada);
      setPixelId(pixelSelecionado || "");
      setMetaAtivo(true);
      setMetaAdsAtivo(true);
      setShowSelector(false);
      alert("Meta Ads conectado com sucesso!");
    } catch (e: any) {
      alert("Erro ao salvar: " + e.message);
    }
    setCarregandoMeta(false);
  };

  if (loading) return <div style={{ textAlign: "center", padding: "60px", color: "#4A5B6C" }}>Carregando...</div>;

  return (
    <div className="animate-in">
      <div className="breadcrumb">
        <a href="/">Dashboard</a><span>›</span>
        <span className="current">Integrações</span>
      </div>
      <h1 style={{ fontSize: "22px", fontWeight: "600", marginBottom: "28px" }}>Integrações</h1>

      {/* Modal de seleção pós-OAuth */}
      {showSelector && (
        <>
          <div onClick={() => setShowSelector(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 100 }} />
          <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "90%", maxWidth: "560px", maxHeight: "90vh", overflowY: "auto", background: "#FFFFFF", border: "1px solid #E6EBF0", borderRadius: "12px", zIndex: 101, padding: "28px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
              <Target size={20} color="#1877f2" />
              <h2 style={{ fontSize: "18px", fontWeight: "600", margin: 0 }}>Conectar Meta Ads</h2>
            </div>
            <p style={{ fontSize: "13px", color: "#4A5B6C", marginBottom: "20px" }}>
              Selecione a conta de anúncio e o pixel que deseja usar.
            </p>

            {/* Conta de anúncio */}
            <div className="form-group" style={{ marginBottom: "16px" }}>
              <label className="form-label">Conta de Anúncio *</label>
              <input
                className="form-input"
                placeholder="Pesquisar conta pelo nome..."
                value={buscarConta}
                onChange={e => setBuscarConta(e.target.value)}
                style={{ marginBottom: "6px" }}
              />
              <select className="form-input" value={contaSelecionada} onChange={e => selecionarConta(e.target.value)}>
                <option value="">Selecione uma conta...</option>
                {contasDisponiveis
                  .filter(c => !buscarConta || (c.name || "").toLowerCase().includes(buscarConta.toLowerCase()) || (c.business || "").toLowerCase().includes(buscarConta.toLowerCase()))
                  .map((c: any) => (
                    <option key={c.id} value={c.id_clean}>
                      {c.name} {c.business ? `(${c.business})` : ""} — {c.currency}
                    </option>
                  ))}
              </select>
              {contasDisponiveis.length === 0 && !carregandoMeta && (
                <p style={{ fontSize: "11px", color: "#B42318", marginTop: "6px" }}>Nenhuma conta de anúncio disponível.</p>
              )}
            </div>

            {/* Pixel */}
            {contaSelecionada && (
              <div className="form-group" style={{ marginBottom: "20px" }}>
                <label className="form-label">Pixel de Conversão</label>
                {carregandoMeta ? (
                  <p style={{ fontSize: "12px", color: "#4A5B6C" }}>Carregando pixels...</p>
                ) : pixelsDisponiveis.length === 0 ? (
                  <p style={{ fontSize: "12px", color: "#C2620E" }}>Nenhum pixel encontrado. Você pode criar um no Gerenciador de Eventos.</p>
                ) : (
                  <select className="form-input" value={pixelSelecionado} onChange={e => setPixelSelecionado(e.target.value)}>
                    <option value="">Sem pixel (opcional)</option>
                    {pixelsDisponiveis.map((p: any) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button className="btn-ghost" onClick={() => setShowSelector(false)} style={{ cursor: "pointer" }}>Cancelar</button>
              <button className="btn-primary" onClick={salvarSelecao} disabled={!contaSelecionada || carregandoMeta} style={{ cursor: "pointer" }}>
                <Check size={14} /> {carregandoMeta ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </>
      )}

      {/* WhatsApp */}
      <div className="card" style={{ marginBottom: "20px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "20px" }}>
          <div style={{ width: "10px", height: "10px", borderRadius: "50%", background: waConectado ? "#1E6B52" : "#B42318" }} />
          <MessageCircle size={20} color="#25d366" />
          <h2 style={{ fontSize: "16px", fontWeight: "600" }}>WhatsApp</h2>
        </div>

        {waConectado ? (
          <div style={{
            display: "flex", alignItems: "center", gap: "14px",
            padding: "16px", background: "rgba(37,211,102,0.05)", border: "1px solid rgba(37,211,102,0.2)", borderRadius: "10px",
          }}>
            {profilePic ? (
              <img src={profilePic} alt="" style={{ width: "44px", height: "44px", borderRadius: "50%" }} />
            ) : (
              <div style={{ width: "44px", height: "44px", borderRadius: "50%", background: "rgba(37,211,102,0.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Wifi size={20} color="#25d366" />
              </div>
            )}
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: "14px", fontWeight: "600", color: "#0A1826" }}>{profileName}</p>
              <p style={{ fontSize: "12px", color: "#25d366" }}>Conectado</p>
            </div>
            <button className="btn-secondary" disabled={desconectando} style={{ cursor: "pointer", fontSize: "12px", padding: "6px 12px" }}
              onClick={async () => {
                if (!window.confirm("Desconectar este WhatsApp do sistema? As mensagens param de chegar até você conectar de novo com um QR Code novo.")) return;
                setDesconectando(true);
                try {
                  await evoCall("logout", instancia);
                  await supabase.from("agencias").update({ whatsapp_conectado: false }).eq("id", agenciaId);
                  setWaConectado(false);
                  window.location.reload();
                } catch {
                  alert("Não foi possível desconectar agora. Tente de novo em instantes.");
                }
                setDesconectando(false);
              }}>
              {desconectando ? "Desconectando…" : "Desconectar"}
            </button>
          </div>
        ) : qrCode ? (
          <div style={{ textAlign: "center", padding: "20px", background: "#FFFFFF", border: "1px solid rgba(37,211,102,0.3)", borderRadius: "10px" }}>
            <p style={{ fontSize: "14px", fontWeight: "600", color: "#0A1826", marginBottom: "4px" }}>Escaneie o QR Code</p>
            <p style={{ fontSize: "12px", color: "#4A5B6C", marginBottom: "20px" }}>Abra o WhatsApp → Aparelhos conectados → Conectar aparelho</p>
            {qrCode.startsWith("data:image") ? (
              <img src={qrCode} alt="QR" style={{ width: "220px", height: "220px", borderRadius: "8px" }} />
            ) : (
              <img src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(qrCode.replace("qr:", ""))}`} alt="QR" style={{ width: "220px", height: "220px", borderRadius: "8px" }} />
            )}
            <div style={{ marginTop: "16px" }}>
              <button className="btn-secondary" style={{ cursor: "pointer" }} onClick={() => { setQrCode(null); window.location.reload(); }}>
                <RefreshCw size={13} /> Já conectei
              </button>
            </div>
          </div>
        ) : pairingCode ? (
          <div style={{ textAlign: "center", padding: "24px", background: "#FFFFFF", border: "1px solid rgba(37,211,102,0.3)", borderRadius: "10px" }}>
            <p style={{ fontSize: "14px", fontWeight: "600", color: "#0A1826", marginBottom: "4px" }}>Código de pareamento</p>
            <p style={{ fontSize: "12px", color: "#4A5B6C", marginBottom: "20px" }}>Abra o WhatsApp → Aparelhos conectados → Conectar aparelho → Vincular com número de telefone</p>
            <div style={{ display: "inline-block", background: "#FFFFFF", border: "2px solid rgba(37,211,102,0.4)", borderRadius: "12px", padding: "16px 32px" }}>
              <p style={{ fontSize: "36px", fontWeight: "700", letterSpacing: "8px", color: "#25d366", margin: 0, fontFamily: "monospace" }}>{pairingCode}</p>
            </div>
            <p style={{ fontSize: "11px", color: "#4A5B6C", marginTop: "12px" }}>Digite esse código no WhatsApp quando solicitado</p>
            <div style={{ marginTop: "16px" }}>
              <button className="btn-secondary" style={{ cursor: "pointer" }} onClick={() => { setPairingCode(null); window.location.reload(); }}>
                <RefreshCw size={13} /> Já conectei
              </button>
            </div>
          </div>
        ) : (
          <div style={{ padding: "20px" }}>
            <p style={{ fontSize: "13px", color: "#4A5B6C", marginBottom: "16px", textAlign: "center" }}>Conecte um WhatsApp para rastrear conversas e disparar eventos.</p>

            {/* Cloud API (Meta Oficial) */}
            <div style={{ marginBottom: "16px" }}>
              <EmbeddedSignup onSuccess={() => window.location.reload()} />
              <p style={{ fontSize: "11px", color: "#4A5B6C", marginTop: "6px", textAlign: "center" }}>
                Oficial Meta • Sem risco de ban • Recomendado
              </p>
            </div>

            <div style={{ textAlign: "center", fontSize: "11px", color: "#4A5B6C", margin: "16px 0", position: "relative" }}>
              <span style={{ background: "#FFFFFF", padding: "0 12px", position: "relative", zIndex: 1 }}>ou método alternativo</span>
              <div style={{ position: "absolute", top: "50%", left: 0, right: 0, height: "1px", background: "#E6EBF0" }} />
            </div>

            {/* Modo alternativo: QR ou Código */}
            <div style={{ display: "flex", justifyContent: "center", gap: "8px", marginBottom: "16px" }}>
              <button onClick={() => setPairingMode(false)} style={{
                padding: "7px 16px", borderRadius: 20, fontSize: 12, cursor: "pointer",
                background: !pairingMode ? "rgba(37,211,102,0.15)" : "transparent",
                border: !pairingMode ? "1px solid rgba(37,211,102,0.4)" : "1px solid #E6EBF0",
                color: !pairingMode ? "#25d366" : "#4A5B6C",
              }}>QR Code</button>
              <button onClick={() => setPairingMode(true)} style={{
                padding: "7px 16px", borderRadius: 20, fontSize: 12, cursor: "pointer",
                background: pairingMode ? "rgba(37,211,102,0.15)" : "transparent",
                border: pairingMode ? "1px solid rgba(37,211,102,0.4)" : "1px solid #E6EBF0",
                color: pairingMode ? "#25d366" : "#4A5B6C",
              }}>Código</button>
            </div>

            {pairingMode ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
                <input
                  className="form-input"
                  placeholder="Número com DDD (ex: 11999999999)"
                  value={pairingPhone}
                  onChange={e => setPairingPhone(e.target.value)}
                  style={{ maxWidth: "280px", textAlign: "center" }}
                />
                <button className="btn-secondary" onClick={conectarViaCodigo} disabled={criando || !pairingPhone.replace(/\D/g,"").length} style={{ cursor: "pointer", padding: "10px 24px" }}>
                  <MessageCircle size={16} style={{ marginRight: "6px" }} />
                  {criando ? "Gerando código..." : "Gerar código de pareamento"}
                </button>
                <p style={{ fontSize: "11px", color: "#4A5B6C", textAlign: "center" }}>
                  Digite o número do WhatsApp que quer conectar
                </p>
              </div>
            ) : (
              <div style={{ textAlign: "center" }}>
                <button className="btn-secondary" onClick={conectarWA} disabled={criando} style={{ cursor: "pointer", padding: "10px 24px" }}>
                  <MessageCircle size={16} style={{ marginRight: "6px" }} />
                  {criando ? "Gerando QR Code..." : "Conectar via QR Code"}
                </button>
              </div>
            )}
            {/* Link de reconexão para enviar à cliente */}
            <div style={{ marginTop: "16px", textAlign: "center" }}>
              {reconexaoToken ? (
                <button
                  onClick={copiarLinkReconexao}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: "6px",
                    padding: "8px 16px", borderRadius: 20, fontSize: 12, cursor: "pointer",
                    background: linkCopiado ? "rgba(37,211,102,0.08)" : "rgba(100,100,100,0.08)",
                    border: `1px solid ${linkCopiado ? "rgba(37,211,102,0.3)" : "rgba(100,100,100,0.2)"}`,
                    color: linkCopiado ? "#25d366" : "#4A5B6C",
                  }}
                >
                  {linkCopiado ? "✓ Link copiado!" : "🔗 Copiar link de reconexão para a cliente"}
                </button>
              ) : (
                <button
                  onClick={gerarTokenReconexao}
                  disabled={gerandoToken}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: "6px",
                    padding: "8px 16px", borderRadius: 20, fontSize: 12, cursor: "pointer",
                    background: "rgba(100,100,100,0.08)", border: "1px solid rgba(100,100,100,0.2)", color: "#4A5B6C",
                    opacity: gerandoToken ? 0.6 : 1,
                  }}
                >
                  🔗 {gerandoToken ? "Gerando link..." : "Gerar link de reconexão para a cliente"}
                </button>
              )}
            </div>
            {!evoUrl && (
              <p style={{ fontSize: "11px", color: "#C2620E", marginTop: "8px", textAlign: "center" }}>Evolution API não configurada para esta conta.</p>
            )}
          </div>
        )}
      </div>

      {/* Grupo de notificação */}
      <div className="card" style={{ marginBottom: "20px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "16px" }}>
          <MessageCircle size={20} color="#25d366" />
          <h2 style={{ fontSize: "16px", fontWeight: "600" }}>Notificação de Leads</h2>
        </div>
        <p style={{ fontSize: "13px", color: "#4A5B6C", marginBottom: "16px" }}>
          Quando um lead chegar (Meta Lead Ads ou formulário), enviar notificação num grupo do WhatsApp com os dados e link para chamar.
        </p>
        <div className="form-group" style={{ marginBottom: "12px" }}>
          <label className="form-label">JID do Grupo WhatsApp</label>
          <input
            className="form-input"
            placeholder="120363xxxxxxx@g.us"
            value={grupoNotificacaoJid}
            onChange={e => setGrupoNotificacaoJid(e.target.value)}
          />
          <p style={{ fontSize: "11px", color: "#4A5B6C", marginTop: "4px" }}>
            Para encontrar o JID: no WhatsApp, abra o grupo → copie o link de convite → o número antes de "@g.us" é o JID.
          </p>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button className="btn-primary" style={{ cursor: "pointer" }} onClick={async () => {
            try {
              await supabase.from("agencias").update({ grupo_notificacao_jid: grupoNotificacaoJid || null }).eq("id", agenciaId!);
              alert("Grupo salvo!");
            } catch { alert("Erro ao salvar"); }
          }}>
            Salvar grupo
          </button>
        </div>
      </div>

      {/* Meta Ads - Pixel */}
      <div className="card">
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "4px" }}>
          <div style={{ width: "10px", height: "10px", borderRadius: "50%", background: metaAtivo ? "#1C6CA6" : "#B42318" }} />
          <Target size={18} color="#1877f2" />
          <h2 style={{ fontSize: "16px", fontWeight: "600" }}>Meta Ads</h2>
        </div>
        <p style={{ fontSize: "13px", color: "#4A5B6C", marginBottom: "20px" }}>Pixel e Conversions API para rastrear e otimizar campanhas</p>

        {/* Botão OAuth — conectar/reconectar com 1 clique */}
        <button onClick={() => {
          window.location.href = `/api/auth/meta?agencia_id=${agenciaId}&return_to=/configuracoes/integracoes&token_type=master`;
        }} style={{
          width: "100%", padding: "14px", borderRadius: "10px", cursor: "pointer",
          background: metaAtivo ? "#EFE9FB" : "#1877f2", color: metaAtivo ? "#1C6CA6" : "#fff",
          border: metaAtivo ? "1px solid #1877f2" : "none",
          fontSize: "15px", fontWeight: "600", marginBottom: "16px",
          display: "flex", alignItems: "center", justifyContent: "center", gap: "10px",
        }}>
          <Target size={18} /> {metaAtivo ? "Reconectar Facebook (renovar token)" : "Conectar com Facebook"}
        </button>
        {!metaAtivo && (
          <div style={{ textAlign: "center", fontSize: "11px", color: "#4A5B6C", margin: "16px 0", position: "relative" }}>
            <span style={{ background: "#FFFFFF", padding: "0 12px", position: "relative", zIndex: 1 }}>ou preencha manualmente</span>
            <div style={{ position: "absolute", top: "50%", left: 0, right: 0, height: "1px", background: "#E6EBF0" }} />
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "16px" }}>
          <div className="form-group">
            <label className="form-label">Pixel ID</label>
            <input className="form-input" placeholder="1234567890123456" value={pixelId} onChange={e => setPixelId(e.target.value)} />
            <p style={{ fontSize: "11px", color: "#6B7A89", marginTop: "6px" }}>Gerenciador de Eventos → Fontes de dados → ID do Pixel</p>
          </div>
          <div className="form-group">
            <label className="form-label">Access Token (Conversions API)</label>
            <div style={{ position: "relative" }}>
              <input className="form-input" placeholder="EAAxxxxxxx..." type={showToken ? "text" : "password"}
                value={metaToken} onChange={e => setMetaToken(e.target.value)} style={{ paddingRight: "40px" }} />
              <button onClick={() => setShowToken(!showToken)} style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: "#4A5B6C" }}>
                {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
            <p style={{ fontSize: "11px", color: "#6B7A89", marginTop: "6px" }}>Gerenciador de Eventos → Pixel → Configuracoes → Gerar token</p>
          </div>
        </div>
        {/* Gerenciador de Anúncios */}
        <div style={{ borderTop: "1px solid #E6EBF0", paddingTop: "16px", marginTop: "4px", marginBottom: "16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
            <div>
              <p style={{ fontSize: "14px", fontWeight: "600", color: "#0A1826", margin: 0 }}>Gerenciador de Anuncios</p>
              <p style={{ fontSize: "12px", color: "#4A5B6C", margin: 0 }}>Para filtrar conversas por campanha e conjunto de anuncios</p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <div style={{ width: "8px", height: "8px", borderRadius: "50%", background: metaAdsAtivo ? "#1C6CA6" : "#B42318" }} />
              <span style={{ fontSize: "12px", color: metaAdsAtivo ? "#1C6CA6" : "#B42318" }}>{metaAdsAtivo ? "Ativo" : "Inativo"}</span>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
            <div className="form-group">
              <label className="form-label">Ad Account ID</label>
              <input className="form-input" placeholder="act_1234567890" value={metaAdAccountId} onChange={e => setMetaAdAccountId(e.target.value)} />
              <p style={{ fontSize: "11px", color: "#6B7A89", marginTop: "6px" }}>Gerenciador de Anuncios → URL da conta (act_XXXXXXXXX)</p>
              {(metaBusinessToken || metaToken) && (
                <button type="button" onClick={() => abrirSeletorContas(metaBusinessToken || metaToken, agenciaId!)} disabled={carregandoMeta}
                  style={{ marginTop: "8px", background: "#EEF1F4", color: "#144E73", border: "1px solid #8CC6EC", borderRadius: "8px", padding: "7px 12px", fontSize: "12px", fontWeight: 600, cursor: carregandoMeta ? "wait" : "pointer" }}>
                  {carregandoMeta ? "Buscando contas…" : "Escolher conta de anúncio e pixel"}
                </button>
              )}
            </div>
            <div className="form-group">
              <label className="form-label">Token do Gerenciador de Negocios</label>
              <div style={{ position: "relative" }}>
                <input className="form-input" placeholder="EAAxxxxxxx..." type={showBusinessToken ? "text" : "password"}
                  value={metaBusinessToken} onChange={e => setMetaBusinessToken(e.target.value)} style={{ paddingRight: "40px" }} />
                <button onClick={() => setShowBusinessToken(!showBusinessToken)} style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: "#4A5B6C" }}>
                  {showBusinessToken ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              {tokenStatus && (
                <div style={{marginTop:"6px",padding:"6px 10px",borderRadius:"6px",fontSize:"11px",
                  background: tokenStatus.valid ? "rgba(30,107,82,0.1)" : "rgba(180,35,24,0.15)",
                  border: `1px solid ${tokenStatus.valid ? "rgba(30,107,82,0.3)" : "rgba(180,35,24,0.3)"}`,
                  color: tokenStatus.valid ? "#1E6B52" : "#B42318",
                }}>
                  {tokenStatus.valid
                    ? `Token válido${tokenStatus.expires && tokenStatus.expires !== "—" ? ` — expira ${tokenStatus.expires}` : ""}${tokenStatus.name ? ` (${tokenStatus.name})` : ""}`
                    : `Token expirado ou inválido — gere um novo token seguindo o passo a passo abaixo`
                  }
                </div>
              )}
            </div>
          </div>
          {/* Passo a passo */}
          <details style={{ marginTop: "12px" }}>
            <summary style={{ fontSize: "12px", color: "#1C6CA6", cursor: "pointer", userSelect: "none" }}>Como gerar o Token do Gerenciador?</summary>
            <div style={{ marginTop: "10px", padding: "14px", background: "#FFFFFF", border: "1px solid #E6EBF0", borderRadius: "8px", fontSize: "12px", color: "#4A5B6C", lineHeight: "1.8" }}>
              <p style={{ color: "#0A1826", fontWeight: "600", marginBottom: "8px" }}>Passo a passo:</p>
              <ol style={{ margin: 0, paddingLeft: "18px" }}>
                <li>Acesse <strong style={{ color: "#1C6CA6" }}>business.facebook.com</strong> → Configuracoes do Negocio</li>
                <li>No menu lateral: <strong>Usuarios</strong> → <strong>Usuarios do sistema</strong></li>
                <li>Se nao tem usuario, clique em <strong>Adicionar</strong> → nome "SALX Convert" → funcao <strong>Admin</strong></li>
                <li>Clique no usuario criado</li>
                <li>Clique em <strong>Adicionar ativos</strong> → selecione <strong>Contas de anuncios</strong> → marque a conta desejada → <strong>Controle total</strong> → Salvar</li>
                <li>Ainda em Ativos, confirme que a <strong>Conta de anuncios</strong> aparece na lista do usuario (sem isso o token nao consegue acessar as campanhas)</li>
                <li>Clique em <strong>Gerar novo token</strong></li>
                <li>Selecione o App (se nao tem, crie um em developers.facebook.com → tipo "API de Marketing")</li>
                <li>Marque as permissoes: <strong>ads_management</strong>, <strong>ads_read</strong> e <strong>business_management</strong></li>
                <li>Clique em <strong>Gerar</strong> e copie o token</li>
              </ol>
              <p style={{ marginTop: "10px", color: "#C2620E", fontSize: "11px" }}>Este token nao expira. Gere um por portfolio empresarial do cliente.</p>
              <p style={{ marginTop: "6px", color: "#B42318", fontSize: "11px" }}>Importante: se o token foi gerado sem adicionar a conta de anuncios como ativo, as campanhas nao serao listadas nos filtros. Adicione o ativo e gere o token novamente.</p>
            </div>
          </details>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button className="btn-primary" onClick={salvarMeta} style={{ cursor: "pointer" }}><Check size={14} /> Salvar</button>
        </div>
      </div>

      {/* Assistente IA */}
      <div className="card" style={{marginBottom:"20px"}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"20px"}}>
          <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
            <div style={{width:"10px",height:"10px",borderRadius:"50%",background:openaiAtivoC?"#1E6B52":"#B42318"}}/>
            <Bot size={18} color="#4A5B6C"/>
            <h2 style={{fontSize:"16px",fontWeight:"600"}}>Assistente IA (WhatsApp)</h2>
          </div>
          <label style={{display:"flex",alignItems:"center",gap:"8px",cursor:"pointer",fontSize:"13px",color:"#4A5B6C"}}>
            <input type="checkbox" checked={openaiAtivoC} onChange={e=>setOpenaiAtivoC(e.target.checked)} style={{width:"14px",height:"14px"}}/>
            {openaiAtivoC?"Ativo":"Inativo"}
          </label>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"12px",marginBottom:"16px"}}>
          <div className="form-group">
            <label className="form-label">API Key (OpenAI ou Anthropic)</label>
            <input className="form-input" placeholder="sk-... ou sk-ant-..." type="password" value={openaiKey} onChange={e=>setOpenaiKeyC(e.target.value)}/>
          </div>
          <div className="form-group">
            <label className="form-label">Modelo</label>
            <select className="form-input" value={openaiModeloC} onChange={e=>setOpenaiModeloC(e.target.value)}>
              <optgroup label="OpenAI">
                <option value="gpt-4o-mini">GPT-4o Mini (rápido e barato)</option>
                <option value="gpt-4o">GPT-4o (mais inteligente)</option>
              </optgroup>
              <optgroup label="Claude (Anthropic)">
                <option value="claude-haiku-4-5-20251001">Claude Haiku 4.5 (mais barato)</option>
                <option value="claude-sonnet-4-6">Claude Sonnet 4.6 (equilibrado)</option>
              </optgroup>
              <option value="gpt-3.5-turbo">GPT-3.5 Turbo (mais barato)</option>
            </select>
          </div>
        </div>
        <div className="form-group" style={{marginBottom:"16px"}}>
          <label className="form-label">Instruções do Assistente (Prompt)</label>
          <textarea className="form-input" rows={6} value={openaiPromptC} onChange={e=>setOpenaiPromptC(e.target.value)}
            placeholder={"Você é a assistente da [Nome].\n\nServiços:\n- ...\n\nPreços:\n- ...\n\nRegras:\n- Seja educada\n- Tente agendar"}
            style={{resize:"vertical",minHeight:"120px"}}/>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:"12px",marginBottom:"16px"}}>
          <div className="form-group">
            <label className="form-label">Temperatura ({openaiTempC})</label>
            <input type="range" min="0" max="1" step="0.1" value={openaiTempC} onChange={e=>setOpenaiTempC(Number(e.target.value))} style={{width:"100%",accentColor:"#1C6CA6"}}/>
          </div>
          <div className="form-group">
            <label className="form-label">Max Tokens</label>
            <input className="form-input" type="number" value={openaiMaxTokensC} onChange={e=>setOpenaiMaxTokensC(Number(e.target.value))}/>
          </div>
          <div className="form-group">
            <label className="form-label">Contexto (msgs)</label>
            <input className="form-input" type="number" value={openaiContextoC} onChange={e=>setOpenaiContextoC(Number(e.target.value))}/>
          </div>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"12px",marginBottom:"16px"}}>
          <div className="form-group">
            <label className="form-label">Horário início</label>
            <input className="form-input" type="time" value={openaiHorarioInicioC} onChange={e=>setOpenaiHorarioInicioC(e.target.value)}/>
          </div>
          <div className="form-group">
            <label className="form-label">Horário fim</label>
            <input className="form-input" type="time" value={openaiHorarioFimC} onChange={e=>setOpenaiHorarioFimC(e.target.value)}/>
          </div>
        </div>
        <p style={{fontSize:"11px",color:"#4A5B6C",marginBottom:"16px"}}>Se vazio, responde 24h. Se humano responder, a IA pausa por 5 min naquela conversa.</p>
        <div style={{display:"flex",justifyContent:"flex-end"}}>
          <button className="btn-primary" onClick={async()=>{
            try{
              await supabase.from("agencias").update({
                openai_key:openaiKey, openai_ativo:openaiAtivoC, openai_modelo:openaiModeloC,
                openai_prompt_sistema:openaiPromptC, openai_max_tokens:openaiMaxTokensC,
                openai_temperatura:openaiTempC, openai_contexto_mensagens:openaiContextoC,
                openai_horario_inicio:openaiHorarioInicioC||null, openai_horario_fim:openaiHorarioFimC||null,
              }).eq("id",agenciaId!);
              alert("Assistente IA salvo!");
            }catch{alert("Erro ao salvar");}
          }} style={{cursor:"pointer"}}><Check size={14}/> Salvar Assistente IA</button>
        </div>
      </div>
    </div>
  );
}

// ─── Versão MASTER: completa (original) ──────────────────────
function IntegracoesMaster() {
  // Evolution API
  const [evoUrl, setEvoUrl] = useState("https://evolution-api-production-e0b8.up.railway.app");
  const [evoKey, setEvoKey] = useState("6656711fd37b4eadc6a9d6a31b84c8648e19708f55e7f09b85b7b61d9660d6ad");
  const [instancias, setInstancias] = useState<Instancia[]>([]);
  const [loadingInst, setLoadingInst] = useState(false);
  const [minhaInstancia, setMinhaInstancia] = useState("");
  const [qrCode, setQrCode] = useState<string|null>(null);
  const [qrInstancia, setQrInstancia] = useState<string|null>(null);
  const [novaInstancia, setNovaInstancia] = useState("");
  const [novoToken, setNovoToken] = useState("");
  const [criandoInst, setCriandoInst] = useState(false);
  const [salvandoEvo, setSalvandoEvo] = useState(false);

  // Meta Ads
  const [pixelId, setPixelId] = useState("");
  const [metaToken, setMetaToken] = useState("");
  const [showMetaToken, setShowMetaToken] = useState(false);
  const [metaAtivo, setMetaAtivo] = useState(false);
  const [metaAdAccountId, setMetaAdAccountId] = useState("");
  const [metaBusinessToken, setMetaBusinessToken] = useState("");
  const [showBusinessToken, setShowBusinessToken] = useState(false);
  const [metaAdsAtivo, setMetaAdsAtivo] = useState(false);
  const [tokenStatus, setTokenStatus] = useState<{valid:boolean;expires?:string;name?:string}|null>(null);
  const [metaTokenNome, setMetaTokenNome] = useState<string|null>(null);
  const [metaBusinessTokenNome, setMetaBusinessTokenNome] = useState<string|null>(null);
  const [metaCriacaoNome, setMetaCriacaoNome] = useState<string|null>(null);

  // OpenAI / IA
  const [openaiKey, setOpenaiKey] = useState("");
  const [openaiAtivo, setOpenaiAtivo] = useState(false);
  const [openaiModelo, setOpenaiModelo] = useState("gpt-4o-mini");
  const [openaiPrompt, setOpenaiPrompt] = useState("");
  const [openaiMaxTokens, setOpenaiMaxTokens] = useState(500);
  const [openaiTemp, setOpenaiTemp] = useState(0.7);
  const [openaiContexto, setOpenaiContexto] = useState(10);
  const [openaiHorarioInicio, setOpenaiHorarioInicio] = useState("");
  const [openaiHorarioFim, setOpenaiHorarioFim] = useState("");

  // Asaas
  const [asaasToken, setAsaasToken] = useState("");

  // Tabs WhatsApp
  const [waTab, setWaTab] = useState<"conexao"|"cobrancas"|"api">("conexao");
  const [cobrancaMsg, setCobrancaMsg] = useState(`Olá, NOME_CLIENTE!\nSegue lembrete da sua cobrança.\nValor: VALOR\nVencimento: DATA_VENCIMENTO`);

  // Polling: detectar conexão após scan do QR (a cada 5s)
  useEffect(() => {
    if (!qrCode || !qrInstancia) return;
    const interval = setInterval(async () => {
      try {
        const data = await evoCall("status", qrInstancia);
        const st = (data?.state || data?.instance?.state || "").toLowerCase();
        if (st === "open" || st === "connected") {
          setQrCode(null);
          await carregarInstancias();
          const agId = await getAgenciaId();
          await supabase.from("agencias").update({ whatsapp_conectado: true }).eq("id", agId!);
          // Configurar webhook (via rota interna que usa o formato correto)
          fetch("/api/evolution/fix-webhook", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ agencia_id: agId, instancia: qrInstancia }),
          }).catch(() => {});
          // Disparar sync de histórico em background
          fetch("/api/evolution/sync-on-connect", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ agencia_id: agId, paginas_por_conversa: 2 }),
          }).catch(() => {});
        }
      } catch {}
    }, 5000);
    return () => clearInterval(interval);
  }, [qrCode, qrInstancia]);

  // Auto-refresh QR a cada 18s (QR expira em ~20s)
  useEffect(() => {
    if (!qrCode || !qrInstancia) return;
    const interval = setInterval(async () => {
      try {
        const data = await evoCall("connect", qrInstancia);
        const newQr = data?.base64 || data?.qrcode?.base64;
        if (newQr) setQrCode(newQr);
      } catch {}
    }, 18000);
    return () => clearInterval(interval);
  }, [qrCode, qrInstancia]);

  useEffect(() => {
    async function load() {
      const agId = await getAgenciaId();
      const { data } = await supabase.from("agencias").select("*").eq("id", agId!).single();
      if (data) {
        setEvoUrl(data.evolution_url || "https://evolution-api-production-e0b8.up.railway.app");
        setEvoKey(data.evolution_key || "6656711fd37b4eadc6a9d6a31b84c8648e19708f55e7f09b85b7b61d9660d6ad");
        setMinhaInstancia(data.whatsapp_instancia || "");
        setPixelId(data.meta_pixel_id || "");
        setMetaToken(data.meta_token || "");
        setMetaAtivo(data.meta_ativo || false);
        setMetaAdAccountId(data.meta_ad_account_id || "");
        setMetaBusinessToken(data.meta_business_token || "");
        setMetaAdsAtivo(data.meta_ads_ativo || false);
        setOpenaiKey(data.openai_key || "");
        setOpenaiAtivo(data.openai_ativo || false);
        setOpenaiModelo(data.openai_modelo || "gpt-4o-mini");
        setOpenaiPrompt(data.openai_prompt_sistema || "");
        setOpenaiMaxTokens(data.openai_max_tokens || 500);
        setOpenaiTemp(Number(data.openai_temperatura) || 0.7);
        setOpenaiContexto(data.openai_contexto_mensagens || 10);
        setOpenaiHorarioInicio(data.openai_horario_inicio || "");
        setOpenaiHorarioFim(data.openai_horario_fim || "");
        setAsaasToken(data.asaas_token || "");
        setMetaCriacaoNome(data.meta_nome_criacao || null);
        // Ler nomes dos tokens da URL (retorno OAuth) ou localStorage
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          const metaNome = params.get("meta_nome") ? decodeURIComponent(params.get("meta_nome")!) : null;
          const tokenType = params.get("token_type") || (params.get("meta_success") === "true" ? "pixel" : null);
          if (metaNome) {
            if (tokenType === "gerenciador") {
              setMetaBusinessTokenNome(metaNome);
              localStorage.setItem("meta_gerenciador_nome", metaNome);
            } else if (tokenType === "criacao") {
              setMetaCriacaoNome(metaNome);
            } else {
              setMetaTokenNome(metaNome);
              localStorage.setItem("meta_inbox_nome", metaNome);
            }
          }
          // Fallback localStorage
          const cachedInbox = localStorage.getItem("meta_inbox_nome");
          if (cachedInbox && !metaNome) setMetaTokenNome(cachedInbox);
          const cachedGer = localStorage.getItem("meta_gerenciador_nome");
          if (cachedGer && !metaNome) setMetaBusinessTokenNome(cachedGer);
        }
      }
    }
    load();
    carregarInstancias();
  }, []);

  const evoCall = async (action: string, instanceName?: string, payload?: Record<string,unknown>) => {
    // Master: chamar Evolution API diretamente (já tem evoUrl e evoKey no estado)
    if (evoUrl && evoKey) {
      const endpoints: Record<string, { method: string; path: string }> = {
        fetchInstances: { method: "GET", path: "/instance/fetchInstances" },
        status: { method: "GET", path: `/instance/connectionState/${instanceName}` },
        connect: { method: "GET", path: `/instance/connect/${instanceName}` },
        create: { method: "POST", path: `/instance/create` },
        delete: { method: "DELETE", path: `/instance/logout/${instanceName}` },
        setWebhook: { method: "POST", path: `/webhook/set/${instanceName}` },
      };
      const ep = endpoints[action];
      if (ep) {
        // setWebhook: Evolution espera { webhook: { enabled, url, ... } }
        let bodyPayload = payload;
        if (action === "setWebhook" && payload) {
          bodyPayload = {
            webhook: {
              enabled: true,
              url: payload.url,
              webhookByEvents: payload.webhook_by_events ?? false,
              webhookBase64: payload.webhook_base64 ?? false,
              events: payload.events ?? ["MESSAGES_UPSERT", "CONNECTION_UPDATE"],
            },
          };
        }
        const res = await fetch(`${evoUrl}${ep.path}`, {
          method: ep.method,
          headers: { "Content-Type": "application/json", apikey: evoKey },
          ...(bodyPayload && ep.method === "POST" ? { body: JSON.stringify(bodyPayload) } : {}),
        });
        return res.json();
      }
    }
    // Fallback: usar API interna
    const agId = await getAgenciaId();
    const res = await fetch("/api/evolution", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, instanceName, payload, agencia_id: agId }),
    });
    return res.json();
  };

  const carregarInstancias = async () => {
    setLoadingInst(true);
    try {
      // Buscar a instância da agência do banco (sempre confiável)
      const agId = await getAgenciaId();
      const { data: ag } = await supabase.from("agencias").select("whatsapp_instancia, evolution_url, evolution_key").eq("id", agId!).single();
      const minha = ag?.whatsapp_instancia || minhaInstancia;

      // Usa o servidor salvo na agência (o estado da tela ainda pode estar com o padrão nesse momento),
      // senão uma agência no Evolution Go aparecia como desconectada.
      const data = ag?.evolution_url && ag?.evolution_key
        ? await fetch(`${ag.evolution_url}/instance/fetchInstances`, { headers: { apikey: ag.evolution_key } }).then(r => r.json()).catch(() => [])
        : await evoCall("fetchInstances");
      const todas = Array.isArray(data) ? data : [];

      // Mostrar APENAS a instância desta agência
      if (minha) {
        const filtradas = todas.filter((i: any) => {
          const nome = i.name || i.instance?.instanceName || "";
          return nome === minha;
        });
        // Se não existe no Evolution mas está salva no banco, mostrar placeholder desconectado
        if (filtradas.length === 0) {
          setInstancias([{ name: minha, connectionStatus: "close", _placeholder: true }]);
        } else {
          setInstancias(filtradas);
        }
      } else {
        setInstancias(todas);
      }
    } catch(e) {
      console.error("Erro ao carregar instâncias:", e);
    } finally { setLoadingInst(false); }
  };

  const salvarEvo = async () => {
    setSalvandoEvo(true);
    try {
      const agId = await getAgenciaId();
      await supabase.from("agencias").update({ evolution_url: evoUrl, evolution_key: evoKey }).eq("id", agId!);
      await carregarInstancias();
      alert("Configurações salvas!");
    } catch(e) { alert("Erro ao salvar"); }
    finally { setSalvandoEvo(false); }
  };

  const criarInstancia = async () => {
    if (!novaInstancia.trim()) { alert("Digite o nome da instância"); return; }
    setCriandoInst(true);
    try {
      const data = await evoCall("create", novaInstancia, {
        instanceName: novaInstancia,
        token: novoToken || novaInstancia,
        qrcode: true,
        integration: "WHATSAPP-BAILEYS",
        syncFullHistory: false, // histórico completo sobrecarrega números grandes (Bad MAC / atraso)
      });
      if (data.qrcode?.base64) {
        setQrCode(data.qrcode.base64);
        setQrInstancia(novaInstancia);
      }
      // Configurar webhook automaticamente
      try {
        const webhookUrl = `${window.location.origin}/api/webhook/whatsapp?secret=60efd4060d088e27af797cb1b2e8cdc198d34ee3a7260ebbe1d2160e9ab2453c`;
        await evoCall("setWebhook", novaInstancia, {
          url: webhookUrl,
          webhook_by_events: false,
          webhook_base64: false,
          events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"],
        });
      } catch {}
      setNovaInstancia("");
      setNovoToken("");
      await carregarInstancias();
    } catch(e) { alert("Erro ao criar instância"); }
    finally { setCriandoInst(false); }
  };

  const gerarQR = async (nome: string) => {
    try {
      setQrInstancia(nome);
      setQrCode(null);

      // Verificar se instância existe no Evolution; se não, criar primeiro
      const statusData = await evoCall("status", nome);
      const st = (statusData?.state || statusData?.instance?.state || "").toLowerCase();
      const naoExiste = !st || st === "not found" || st === "error";

      if (naoExiste) {
        // Criar instância
        const created = await evoCall("create", nome, {
          instanceName: nome, token: nome, qrcode: true,
          integration: "WHATSAPP-BAILEYS",
        });
        const agId = await getAgenciaId();
        await supabase.from("agencias").update({ whatsapp_instancia: nome }).eq("id", agId!);
        // Configurar webhook
        const webhookUrl = `${window.location.origin}/api/webhook/whatsapp?secret=60efd4060d088e27af797cb1b2e8cdc198d34ee3a7260ebbe1d2160e9ab2453c`;
        await evoCall("setWebhook", nome, {
          url: webhookUrl, webhook_by_events: false, webhook_base64: false,
          events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"],
        }).catch(() => {});
        // QR pode já ter vindo no create
        const qrFromCreate = created?.qrcode?.base64 || created?.base64;
        if (qrFromCreate) { setQrCode(qrFromCreate); return; }
        await new Promise(r => setTimeout(r, 1000));
      }

      const data = await evoCall("connect", nome);
      if (data.base64) setQrCode(data.base64);
      else if (data.code) setQrCode(`qr:${data.code}`);
      else if (data.qrcode?.base64) setQrCode(data.qrcode.base64);
    } catch(e) { alert("Erro ao gerar QR Code"); }
  };

  const deletarInstancia = async (nome: string) => {
    if (!confirm(`Deletar instância ${nome}?`)) return;
    try {
      await evoCall("delete", nome);
      await carregarInstancias();
    } catch(e) { alert("Erro ao deletar"); }
  };

  const salvarMeta = async () => {
    try {
      const agId = await getAgenciaId();
      const ativar = pixelId.trim().length > 0 && metaToken.trim().length > 0 ? true : metaAtivo;
      const adsAtivar = metaAdAccountId.trim().length > 0 && metaBusinessToken.trim().length > 0 ? true : metaAdsAtivo;
      setMetaAtivo(ativar);
      setMetaAdsAtivo(adsAtivar);
      await supabase.from("agencias").update({
        meta_pixel_id: pixelId,
        meta_token: metaToken,
        meta_ativo: ativar,
        meta_ad_account_id: metaAdAccountId || null,
        meta_business_token: metaBusinessToken || null,
        meta_ads_ativo: adsAtivar,
      }).eq("id", agId!);
      alert("Meta Ads salvo! ✅");
    } catch(e) { alert("Erro ao salvar"); }
  };

  const salvarOpenAI = async () => {
    try {
      const agId = await getAgenciaId();
      await supabase.from("agencias").update({
        openai_key: openaiKey, openai_ativo: openaiAtivo,
        openai_modelo: openaiModelo, openai_prompt_sistema: openaiPrompt,
        openai_max_tokens: openaiMaxTokens, openai_temperatura: openaiTemp,
        openai_contexto_mensagens: openaiContexto,
        openai_horario_inicio: openaiHorarioInicio || null, openai_horario_fim: openaiHorarioFim || null,
      }).eq("id", agId!);
      alert("Assistente IA salvo!");
    } catch(e) { alert("Erro ao salvar"); }
  };

  const salvarAsaas = async () => {
    try {
      const agId = await getAgenciaId();
      await supabase.from("agencias").update({ asaas_token: asaasToken }).eq("id", agId!);
      alert("Asaas salvo!");
    } catch(e) { alert("Erro ao salvar"); }
  };

  const getStatus = (inst: Instancia) => {
    return (inst.connectionStatus || inst.instance?.state || inst.instance?.status || inst.state || "disconnected").toLowerCase();
  };

  const isConectado = (inst: Instancia) => {
    const s = getStatus(inst);
    return s === "open" || s === "connected";
  };

  const getNome = (inst: Instancia) => inst.name || inst.instance?.instanceName || "";

  return (
    <div className="animate-in">
      <div className="breadcrumb">
        <a href="/">Início</a><span>›</span>
        <span style={{color:"#4A5B6C"}}>Configurações</span><span>›</span>
        <span className="current">Integrações</span>
      </div>
      <h1 style={{fontSize:"22px",fontWeight:"600",marginBottom:"28px"}}>Integrações</h1>

      {/* WhatsApp */}
      <div className="card" style={{marginBottom:"20px"}}>
        <div style={{display:"flex",alignItems:"center",gap:"10px",marginBottom:"20px"}}>
          <MessageCircle size={20} color="#1C6CA6"/>
          <h2 style={{fontSize:"16px",fontWeight:"600"}}>WhatsApp</h2>
        </div>

        <div style={{borderBottom:"1px solid #E6EBF0",marginBottom:"24px"}}>
          {(["conexao","cobrancas","api"] as const).map(tab=>(
            <button key={tab} onClick={()=>setWaTab(tab)} style={{
              padding:"8px 20px",background:"none",border:"none",cursor:"pointer",
              fontSize:"13px",fontWeight:"500",
              color:waTab===tab?"#0A1826":"#4A5B6C",
              borderBottom:waTab===tab?"2px solid #1C6CA6":"2px solid transparent",
              marginBottom:"-1px",transition:"all 0.15s",
            }}>
              {tab==="conexao"?"Conexão":tab==="cobrancas"?"Cobranças":"API"}
            </button>
          ))}
        </div>

        {waTab==="conexao" && (
          <div style={{display:"flex",flexDirection:"column",gap:"20px"}}>
            {/* Config da API */}
            <div style={{background:"#FFFFFF",border:"1px solid #E6EBF0",borderRadius:"10px",padding:"16px"}}>
              <p style={{fontSize:"13px",fontWeight:"600",marginBottom:"12px",color:"#0A1826"}}>Configuração da Evolution API</p>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"12px",marginBottom:"12px"}}>
                <div className="form-group">
                  <label className="form-label">URL da API</label>
                  <input className="form-input" value={evoUrl} onChange={e=>setEvoUrl(e.target.value)} placeholder="https://..."/>
                </div>
                <div className="form-group">
                  <label className="form-label">API Key</label>
                  <input className="form-input" value={evoKey} onChange={e=>setEvoKey(e.target.value)} type="password"/>
                </div>
              </div>
              <button className="btn-primary" onClick={salvarEvo} disabled={salvandoEvo} style={{cursor:"pointer"}}>
                <Check size={14}/> {salvandoEvo?"Salvando...":"Salvar e Conectar"}
              </button>
            </div>

            {/* Instâncias */}
            <div>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"12px"}}>
                <p style={{fontSize:"13px",fontWeight:"600",color:"#0A1826"}}>Instâncias WhatsApp</p>
                <button className="btn-ghost" onClick={carregarInstancias} style={{cursor:"pointer",padding:"6px"}}>
                  <RefreshCw size={14}/>
                </button>
              </div>

              {/* Lista de instâncias */}
              {loadingInst ? (
                <p style={{fontSize:"13px",color:"#4A5B6C"}}>Carregando instâncias...</p>
              ) : instancias.length === 0 ? (
                <p style={{fontSize:"13px",color:"#4A5B6C"}}>Nenhuma instância encontrada.</p>
              ) : instancias.map(inst => {
                const nome = getNome(inst);
                const status = getStatus(inst);
                const conectado = isConectado(inst);
                return (
                  <div key={inst.id || nome} style={{
                    display:"flex",alignItems:"center",justifyContent:"space-between",
                    padding:"12px 16px",background:"#FFFFFF",border:`1px solid ${conectado?"rgba(41,171,226,0.3)":"#E6EBF0"}`,
                    borderRadius:"8px",marginBottom:"8px",
                  }}>
                    <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
                      {inst.profilePicUrl ? (
                        <img src={inst.profilePicUrl} alt="" style={{width:"36px",height:"36px",borderRadius:"50%",objectFit:"cover"}}/>
                      ) : (
                        conectado
                          ? <Wifi size={16} style={{color:"#1C6CA6"}}/>
                          : <WifiOff size={16} style={{color:"#B42318"}}/>
                      )}
                      <div>
                        <p style={{fontSize:"13px",fontWeight:"600",color:"#0A1826"}}>{inst.profileName || nome}</p>
                        <p style={{fontSize:"11px",color:"#4A5B6C"}}>{nome}</p>
                        <p style={{fontSize:"11px",color:conectado?"#1C6CA6":"#B42318",textTransform:"capitalize"}}>{conectado?"● Conectado":"● Desconectado"}</p>
                      </div>
                    </div>
                    <div style={{display:"flex",gap:"8px"}}>
                      {!conectado && (
                        <button className="btn-primary" style={{padding:"6px 12px",fontSize:"12px",cursor:"pointer"}}
                          onClick={()=>gerarQR(nome)}>
                          QR Code
                        </button>
                      )}
                      <button className="btn-danger" style={{padding:"6px 10px",fontSize:"12px",cursor:"pointer"}}
                        onClick={()=>deletarInstancia(nome)}>
                        <Trash2 size={12}/>
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* QR Code */}
              {qrCode && qrInstancia && (
                <div style={{
                  background:"#FFFFFF",border:"1px solid rgba(41,171,226,0.3)",
                  borderRadius:"10px",padding:"20px",textAlign:"center",marginTop:"12px",
                }}>
                  <p style={{fontSize:"13px",fontWeight:"600",color:"#0A1826",marginBottom:"4px"}}>
                    Conectar: <span style={{color:"#1C6CA6"}}>{qrInstancia}</span>
                  </p>
                  <p style={{fontSize:"12px",color:"#4A5B6C",marginBottom:"16px"}}>
                    Abra o WhatsApp → Aparelhos conectados → Conectar aparelho → Escaneie o QR Code
                  </p>
                  {qrCode.startsWith("data:image") ? (
                    <img src={qrCode} alt="QR Code" style={{width:"200px",height:"200px",borderRadius:"8px"}}/>
                  ) : (
                    <img src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(qrCode.replace("qr:",""))}`} alt="QR Code" style={{width:"200px",height:"200px",borderRadius:"8px"}}/>
                  )}
                  <div style={{marginTop:"12px"}}>
                    <button className="btn-secondary" style={{cursor:"pointer"}} onClick={()=>{setQrCode(null);carregarInstancias();}}>
                      <RefreshCw size={13}/> Já conectei
                    </button>
                  </div>
                </div>
              )}

              {/* Nova instância */}
              <div style={{
                marginTop:"16px",padding:"16px",background:"#FFFFFF",
                border:"1px dashed #E6EBF0",borderRadius:"8px",
              }}>
                <p style={{fontSize:"13px",fontWeight:"600",color:"#0A1826",marginBottom:"12px"}}>
                  <Plus size={13} style={{marginRight:"6px",verticalAlign:"middle"}}/>
                  Nova instância
                </p>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"8px",marginBottom:"8px"}}>
                  <input className="form-input" placeholder="Nome (ex: salxdigital)"
                    value={novaInstancia} onChange={e=>setNovaInstancia(e.target.value)}/>
                  <input className="form-input" placeholder="Token (opcional)"
                    value={novoToken} onChange={e=>setNovoToken(e.target.value)}/>
                </div>
                <button className="btn-primary" onClick={criarInstancia} disabled={criandoInst} style={{cursor:"pointer"}}>
                  <Plus size={13}/> {criandoInst?"Criando...":"Criar e gerar QR Code"}
                </button>
              </div>
            </div>
          </div>
        )}

        {waTab==="cobrancas" && (
          <div style={{display:"flex",flexDirection:"column",gap:"16px"}}>
            <div className="form-group">
              <label className="form-label">Mensagem de cobrança</label>
              <textarea className="form-input" rows={8} value={cobrancaMsg}
                onChange={e=>setCobrancaMsg(e.target.value)}
                style={{resize:"vertical",fontFamily:"monospace",fontSize:"13px"}}/>
              <p style={{fontSize:"11px",color:"#4A5B6C",marginTop:"4px"}}>
                Placeholders: NOME_CLIENTE, VALOR, DATA_VENCIMENTO, CATEGORIA
              </p>
            </div>
            <div style={{display:"flex",justifyContent:"flex-end"}}>
              <button className="btn-primary" style={{cursor:"pointer"}}><Check size={14}/> Salvar</button>
            </div>
          </div>
        )}

        {waTab==="api" && (
          <div style={{display:"flex",flexDirection:"column",gap:"16px"}}>
            <div style={{background:"rgba(41,171,226,0.06)",border:"1px solid rgba(41,171,226,0.2)",borderRadius:"8px",padding:"12px 16px",fontSize:"13px",color:"#4A5B6C"}}>
              Use o endpoint abaixo para receber leads de formulários externos.
            </div>
            <div className="form-group">
              <label className="form-label">Endpoint Leads</label>
              <input className="form-input" value={typeof window!=="undefined"?`${window.location.origin}/api/leads/SuaChaveAPI`:""} readOnly
                style={{fontFamily:"monospace",fontSize:"12px",color:"#1C6CA6"}}
                onClick={e=>(e.target as HTMLInputElement).select()}/>
            </div>
          </div>
        )}
      </div>

      {/* Meta Ads */}
      <div className="card" style={{marginBottom:"20px"}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"4px"}}>
          <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
            <div style={{width:"10px",height:"10px",borderRadius:"50%",background:metaAtivo?"#1C6CA6":"#B42318"}}/>
            <Target size={18} color="#1877f2"/>
            <h2 style={{fontSize:"16px",fontWeight:"600"}}>Meta Ads</h2>
          </div>
          <label style={{display:"flex",alignItems:"center",gap:"8px",cursor:"pointer",fontSize:"13px",color:"#4A5B6C"}}>
            <input type="checkbox" checked={metaAtivo} onChange={e=>setMetaAtivo(e.target.checked)} style={{width:"14px",height:"14px"}}/>
            {metaAtivo?"Ativo":"Inativo"}
          </label>
        </div>
        <p style={{fontSize:"13px",color:"#4A5B6C",marginBottom:"16px"}}>Pixel e Conversions API para rastrear eventos do inbox do master</p>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"16px",marginBottom:"16px"}}>
          <div className="form-group">
            <label className="form-label">Pixel ID</label>
            <input className="form-input" placeholder="1234567890123456" value={pixelId} onChange={e=>setPixelId(e.target.value)}/>
          </div>
          <div className="form-group">
            <label className="form-label">Access Token (Conversions API)</label>
            <div style={{position:"relative"}}>
              <input className="form-input" placeholder="EAAxxxxxxx..." type={showMetaToken?"text":"password"}
                value={metaToken} onChange={e=>setMetaToken(e.target.value)} style={{paddingRight:"40px"}}/>
              <button onClick={()=>setShowMetaToken(!showMetaToken)} style={{position:"absolute",right:"10px",top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",color:"#4A5B6C"}}>
                {showMetaToken?<EyeOff size={14}/>:<Eye size={14}/>}
              </button>
            </div>
          </div>
        </div>
        {/* Conexão Inbox Master / Formulários */}
        <div style={{borderTop:"1px solid #E6EBF0",paddingTop:"16px",marginBottom:"16px"}}>
          <p style={{fontSize:"14px",fontWeight:"600",color:"#0A1826",margin:"0 0 4px 0"}}>Inbox Master / Formulários</p>
          <p style={{fontSize:"12px",color:"#4A5B6C",marginBottom:"12px"}}>Conta Facebook com acesso ao pixel acima — usada para disparar eventos CAPI e receber leads do formulário</p>
          <button onClick={async () => {
            const agId = await getAgenciaId();
            window.location.href = `/api/auth/meta?agencia_id=${agId}&return_to=/configuracoes/integracoes&token_type=pixel`;
          }} style={{
            width:"100%", padding:"12px", borderRadius:"10px", cursor:"pointer", marginBottom:"8px",
            background:"#EFE9FB", color:"#1C6CA6", border:"1px solid #1877f2",
            fontSize:"14px", fontWeight:"600", display:"flex", alignItems:"center", justifyContent:"center", gap:"8px",
          }}>
            <Target size={16}/> Conectar Facebook (Inbox / Formulários)
          </button>
          {metaTokenNome ? (
            <div style={{fontSize:"12px",color:"#1E6B52",padding:"6px 10px",borderRadius:"6px",background:"rgba(30,107,82,0.1)",border:"1px solid rgba(30,107,82,0.3)"}}>
              Conectado: {metaTokenNome}
            </div>
          ) : (
            <div style={{fontSize:"12px",color:"#4A5B6C"}}>Nenhuma conta conectada</div>
          )}
        </div>
        {/* Criação de campanhas (app "Salx Campanhas") */}
        <div style={{borderTop:"1px solid #E6EBF0",paddingTop:"16px",marginBottom:"16px"}}>
          <p style={{fontSize:"14px",fontWeight:"600",color:"#0A1826",margin:"0 0 4px 0"}}>Criar campanhas</p>
          <p style={{fontSize:"12px",color:"#4A5B6C",marginBottom:"12px"}}>Conta Facebook usada para criar campanhas pela ficha da cliente (com acesso às contas de anúncio, páginas e Instagram das clientes)</p>
          <button onClick={async () => {
            const agId = await getAgenciaId();
            window.location.href = `/api/auth/meta?agencia_id=${agId}&return_to=/configuracoes/integracoes&token_type=criacao`;
          }} style={{
            width:"100%", padding:"12px", borderRadius:"10px", cursor:"pointer", marginBottom:"8px",
            background:"#EFE9FB", color:"#1C6CA6", border:"1px solid #1877f2",
            fontSize:"14px", fontWeight:"600", display:"flex", alignItems:"center", justifyContent:"center", gap:"8px",
          }}>
            <Target size={16}/> Conectar Facebook (Criar campanhas)
          </button>
          {metaCriacaoNome ? (
            <div style={{fontSize:"12px",color:"#1E6B52",padding:"6px 10px",borderRadius:"6px",background:"rgba(30,107,82,0.1)",border:"1px solid rgba(30,107,82,0.3)"}}>
              Conectado: {metaCriacaoNome}
            </div>
          ) : (
            <div style={{fontSize:"12px",color:"#4A5B6C"}}>Nenhuma conta conectada</div>
          )}
        </div>
        {/* Seção Gerenciador de Anúncios */}
        <div style={{borderTop:"1px solid #E6EBF0",paddingTop:"16px",marginTop:"4px",marginBottom:"16px"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"12px"}}>
            <div>
              <p style={{fontSize:"14px",fontWeight:"600",color:"#0A1826",margin:0}}>Gerenciador de Anúncios</p>
              <p style={{fontSize:"12px",color:"#4A5B6C",margin:0}}>Para filtrar conversas por campanha e conjunto de anúncios</p>
            </div>
            <div style={{display:"flex",alignItems:"center",gap:"6px"}}>
              <div style={{width:"8px",height:"8px",borderRadius:"50%",background:metaAdsAtivo?"#1C6CA6":"#B42318"}}/>
              <span style={{fontSize:"12px",color:metaAdsAtivo?"#1C6CA6":"#B42318"}}>{metaAdsAtivo?"Ativo":"Inativo"}</span>
            </div>
          </div>
          <button onClick={async () => {
            const agId = await getAgenciaId();
            window.location.href = `/api/auth/meta?agencia_id=${agId}&return_to=/configuracoes/integracoes&token_type=gerenciador`;
          }} style={{
            width:"100%", padding:"12px", borderRadius:"10px", cursor:"pointer", marginBottom:"8px",
            background:"#EFE9FB", color:"#1C6CA6", border:"1px solid #1877f2",
            fontSize:"14px", fontWeight:"600", display:"flex", alignItems:"center", justifyContent:"center", gap:"8px",
          }}>
            <Target size={16}/> Conectar Facebook (Gerenciador de Anúncios)
          </button>
          {metaBusinessTokenNome ? (
            <div style={{fontSize:"12px",color:"#1E6B52",padding:"6px 10px",borderRadius:"6px",background:"rgba(30,107,82,0.1)",border:"1px solid rgba(30,107,82,0.3)",marginBottom:"12px"}}>
              Conectado: {metaBusinessTokenNome}
            </div>
          ) : (
            <div style={{fontSize:"12px",color:"#4A5B6C",marginBottom:"12px"}}>Nenhuma conta conectada</div>
          )}
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"16px"}}>
            <div className="form-group">
              <label className="form-label">Ad Account ID</label>
              <input className="form-input" placeholder="act_1234567890" value={metaAdAccountId} onChange={e=>setMetaAdAccountId(e.target.value)}/>
              <p style={{fontSize:"11px",color:"#4A5B6C",marginTop:"4px"}}>Encontre em Gerenciador de Anúncios → URL da conta</p>
            </div>
            <div className="form-group">
              <label className="form-label">Token do Gerenciador (manual)</label>
              <div style={{position:"relative"}}>
                <input className="form-input" placeholder="EAAxxxxxxx..." type={showBusinessToken?"text":"password"}
                  value={metaBusinessToken} onChange={e=>setMetaBusinessToken(e.target.value)} style={{paddingRight:"40px"}}/>
                <button onClick={()=>setShowBusinessToken(!showBusinessToken)} style={{position:"absolute",right:"10px",top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",color:"#4A5B6C"}}>
                  {showBusinessToken?<EyeOff size={14}/>:<Eye size={14}/>}
                </button>
              </div>
              <p style={{fontSize:"11px",color:"#4A5B6C",marginTop:"4px"}}>Opcional — use o botão acima para conectar via OAuth</p>
            </div>
          </div>
          {/* Passo a passo */}
          <details style={{marginTop:"12px"}}>
            <summary style={{fontSize:"12px",color:"#1C6CA6",cursor:"pointer",userSelect:"none"}}>Como gerar o Token do Gerenciador?</summary>
            <div style={{marginTop:"10px",padding:"14px",background:"#FFFFFF",border:"1px solid #E6EBF0",borderRadius:"8px",fontSize:"12px",color:"#4A5B6C",lineHeight:"1.8"}}>
              <p style={{color:"#0A1826",fontWeight:"600",marginBottom:"8px"}}>Passo a passo:</p>
              <ol style={{margin:0,paddingLeft:"18px"}}>
                <li>Acesse <strong style={{color:"#1C6CA6"}}>business.facebook.com</strong> → Configuracoes do Negocio</li>
                <li>No menu lateral: <strong>Usuarios</strong> → <strong>Usuarios do sistema</strong></li>
                <li>Se nao tem usuario, clique em <strong>Adicionar</strong> → nome "SALX Convert" → funcao <strong>Admin</strong></li>
                <li>Clique no usuario criado</li>
                <li>Clique em <strong>Adicionar ativos</strong> → selecione <strong>Contas de anuncios</strong> → marque a conta desejada → <strong>Controle total</strong> → Salvar</li>
                <li>Ainda em Ativos, confirme que a <strong>Conta de anuncios</strong> aparece na lista do usuario (sem isso o token nao consegue acessar as campanhas)</li>
                <li>Clique em <strong>Gerar novo token</strong></li>
                <li>Selecione o App (se nao tem, crie um em developers.facebook.com → tipo "API de Marketing")</li>
                <li>Marque as permissoes: <strong>ads_management</strong>, <strong>ads_read</strong> e <strong>business_management</strong></li>
                <li>Clique em <strong>Gerar</strong> e copie o token</li>
              </ol>
              <p style={{marginTop:"10px",color:"#C2620E",fontSize:"11px"}}>Este token nao expira. Gere um por portfolio empresarial do cliente.</p>
              <p style={{marginTop:"6px",color:"#B42318",fontSize:"11px"}}>Importante: se o token foi gerado sem adicionar a conta de anuncios como ativo, as campanhas nao serao listadas nos filtros. Adicione o ativo e gere o token novamente.</p>
            </div>
          </details>
        </div>
        <div style={{display:"flex",justifyContent:"flex-end"}}>
          <button className="btn-primary" onClick={salvarMeta} style={{cursor:"pointer"}}><Check size={14}/> Salvar Meta</button>
        </div>
      </div>

      {/* Assistente IA */}
      <div className="card" style={{marginBottom:"20px"}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"20px"}}>
          <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
            <div style={{width:"10px",height:"10px",borderRadius:"50%",background:openaiAtivo?"#1E6B52":"#B42318"}}/>
            <Bot size={18} color="#4A5B6C"/>
            <h2 style={{fontSize:"16px",fontWeight:"600"}}>Assistente IA (WhatsApp)</h2>
          </div>
          <label style={{display:"flex",alignItems:"center",gap:"8px",cursor:"pointer",fontSize:"13px",color:"#4A5B6C"}}>
            <input type="checkbox" checked={openaiAtivo} onChange={e=>setOpenaiAtivo(e.target.checked)} style={{width:"14px",height:"14px"}}/>
            {openaiAtivo?"Ativo":"Inativo"}
          </label>
        </div>

        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"12px",marginBottom:"16px"}}>
          <div className="form-group">
            <label className="form-label">API Key (OpenAI ou Anthropic)</label>
            <input className="form-input" placeholder="sk-... ou sk-ant-..." type="password" value={openaiKey} onChange={e=>setOpenaiKey(e.target.value)}/>
          </div>
          <div className="form-group">
            <label className="form-label">Modelo</label>
            <select className="form-input" value={openaiModelo} onChange={e=>setOpenaiModelo(e.target.value)}>
              <optgroup label="OpenAI">
                <option value="gpt-4o-mini">GPT-4o Mini (rápido e barato)</option>
                <option value="gpt-4o">GPT-4o (mais inteligente)</option>
              </optgroup>
              <optgroup label="Claude (Anthropic)">
                <option value="claude-haiku-4-5-20251001">Claude Haiku 4.5 (mais barato)</option>
                <option value="claude-sonnet-4-6">Claude Sonnet 4.6 (equilibrado)</option>
              </optgroup>
              <option value="gpt-4-turbo">GPT-4 Turbo</option>
              <option value="gpt-3.5-turbo">GPT-3.5 Turbo (mais barato)</option>
            </select>
          </div>
        </div>

        <div className="form-group" style={{marginBottom:"16px"}}>
          <label className="form-label">Instruções do Assistente (Prompt)</label>
          <textarea className="form-input" rows={6} value={openaiPrompt} onChange={e=>setOpenaiPrompt(e.target.value)}
            placeholder={"Você é a assistente da [Nome da Empresa].\n\nServiços oferecidos:\n- ...\n\nPreços:\n- ...\n\nHorários de atendimento:\n- ...\n\nRegras:\n- Seja educada e profissional\n- Nunca invente informações\n- Se não souber algo, diga que vai verificar\n- Tente agendar um horário"}
            style={{resize:"vertical",minHeight:"120px"}}/>
          <p style={{fontSize:"11px",color:"#4A5B6C",marginTop:"4px"}}>Descreva a personalidade, serviços, preços, horários e regras do assistente. Quanto mais detalhado, melhor.</p>
        </div>

        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:"12px",marginBottom:"16px"}}>
          <div className="form-group">
            <label className="form-label">Temperatura ({openaiTemp})</label>
            <input type="range" min="0" max="1" step="0.1" value={openaiTemp} onChange={e=>setOpenaiTemp(Number(e.target.value))}
              style={{width:"100%",accentColor:"#1C6CA6"}}/>
            <div style={{display:"flex",justifyContent:"space-between",fontSize:"10px",color:"#4A5B6C"}}><span>Preciso</span><span>Criativo</span></div>
          </div>
          <div className="form-group">
            <label className="form-label">Max Tokens</label>
            <input className="form-input" type="number" value={openaiMaxTokens} onChange={e=>setOpenaiMaxTokens(Number(e.target.value))}/>
          </div>
          <div className="form-group">
            <label className="form-label">Mensagens de contexto</label>
            <input className="form-input" type="number" value={openaiContexto} onChange={e=>setOpenaiContexto(Number(e.target.value))}/>
          </div>
        </div>

        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"12px",marginBottom:"16px"}}>
          <div className="form-group">
            <label className="form-label">Horário início (opcional)</label>
            <input className="form-input" type="time" value={openaiHorarioInicio} onChange={e=>setOpenaiHorarioInicio(e.target.value)}/>
          </div>
          <div className="form-group">
            <label className="form-label">Horário fim (opcional)</label>
            <input className="form-input" type="time" value={openaiHorarioFim} onChange={e=>setOpenaiHorarioFim(e.target.value)}/>
          </div>
        </div>
        <p style={{fontSize:"11px",color:"#4A5B6C",marginBottom:"16px"}}>Se vazio, a IA responde 24h. Se configurado, só responde dentro do horário. A IA não responde se um humano respondeu nos últimos 5 minutos.</p>

        <div style={{display:"flex",justifyContent:"flex-end"}}>
          <button className="btn-primary" onClick={salvarOpenAI} style={{cursor:"pointer"}}><Check size={14}/> Salvar Assistente IA</button>
        </div>
      </div>

      {/* Asaas */}
      <div className="card">
        <div style={{display:"flex",alignItems:"center",gap:"10px",marginBottom:"16px"}}>
          <div style={{width:"10px",height:"10px",borderRadius:"50%",background:"#B42318"}}/>
          <CreditCard size={18} color="#4A5B6C"/>
          <h2 style={{fontSize:"16px",fontWeight:"600"}}>Asaas</h2>
        </div>
        <div className="form-group" style={{marginBottom:"16px"}}>
          <label className="form-label">Token API</label>
          <input className="form-input" placeholder="Token do Asaas" type="password" value={asaasToken} onChange={e=>setAsaasToken(e.target.value)}/>
        </div>
        <div style={{display:"flex",justifyContent:"flex-end"}}>
          <button className="btn-primary" onClick={salvarAsaas} style={{cursor:"pointer"}}><Check size={14}/> Salvar</button>
        </div>
      </div>
    </div>
  );
}

// ─── Wrapper: escolhe versão master ou cliente ───────────────
export default function IntegracoesPage() {
  const [isFilha, setIsFilha] = useState<boolean | null>(null);

  useEffect(() => {
    async function check() {
      const agId = await getAgenciaId();
      if (!agId) { setIsFilha(false); return; }
      const { data } = await supabase.from("agencias").select("parent_id").eq("id", agId).single();
      setIsFilha(!!data?.parent_id);
    }
    check();
  }, []);

  if (isFilha === null) return (
    <div style={{ display: "flex", justifyContent: "center", padding: "60px" }}>
      <div style={{ width: "32px", height: "32px", borderRadius: "50%", border: "3px solid #E6EBF0", borderTop: "3px solid #1C6CA6", animation: "spin 1s linear infinite" }} />
    </div>
  );

  return isFilha ? <IntegracoesCliente /> : <IntegracoesMaster />;
}
