import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { global: { fetch: (url, opts) => fetch(url, { ...opts, cache: "no-store" }) } } // sem cache do Next: sempre dado atual
);

const META_API = "https://graph.facebook.com/v21.0";

function formatMoney(n: number): string {
  return `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Buscar todos os alertas ativos
    const { data: alertas } = await supabase
      .from("alertas_saldo")
      .select("*")
      .eq("ativo", true);

    if (!alertas?.length) {
      return NextResponse.json({ ok: true, msg: "Nenhum alerta ativo", verificados: 0 });
    }

    const resultados: { id: string; nome: string; status: string; saldo?: number; error?: string }[] = [];

    for (const alerta of alertas) {
      try {
        // Buscar conexão (token Meta e Evolution API)
        const { data: con } = await supabase.from("relatorios_conexoes")
          .select("meta_token, evolution_url, evolution_key, whatsapp_instancia")
          .eq("agencia_id", alerta.agencia_id)
          .order("created_at", { ascending: false })
          .limit(1).single();

        if (!con?.meta_token) {
          resultados.push({ id: alerta.id, nome: alerta.nome_cliente, status: "sem_token" });
          continue;
        }

        // Checar saldo na Meta
        const acId = alerta.ad_account_id.startsWith("act_") ? alerta.ad_account_id : `act_${alerta.ad_account_id}`;
        const res = await fetch(
          `${META_API}/${acId}?fields=spend_cap,amount_spent,balance,account_status,name,funding_source_details{type,display_string}`,
          { headers: { Authorization: `Bearer ${con.meta_token}` } }
        );

        if (!res.ok) {
          resultados.push({ id: alerta.id, nome: alerta.nome_cliente, status: "erro_meta", error: `HTTP ${res.status}` });
          continue;
        }

        const meta = await res.json();
        // Detectar tipo de pagamento: 1=Cartão de crédito, 2=PIX/Boleto
        const fundType = meta.funding_source_details?.type;
        const detectedCartao = fundType === 1;
        // monitorar_como: 'auto' | 'saldo' | 'cartao'
        // 'saldo' força monitoramento de saldo (mesmo que cartão cadastrado — cliente abastece via PIX)
        // 'cartao' força monitoramento de erro de pagamento
        const monitorarComo = alerta.monitorar_como || "auto";
        const isCartao = monitorarComo === "cartao" ? true : monitorarComo === "saldo" ? false : detectedCartao;
        const displayStr = meta.funding_source_details?.display_string || "";

        // Saldo só faz sentido para PIX/Boleto (pré-pago), não para cartão de crédito
        let balance = 0;
        if (!isCartao) {
          const matchSaldo = displayStr.match(/[\d.,]+/);
          if (matchSaldo) {
            balance = parseFloat(matchSaldo[0].replace(/\./g, "").replace(",", "."));
          }
          if (!balance || isNaN(balance)) {
            const spendCap = meta.spend_cap ? parseFloat(meta.spend_cap) / 100 : 0;
            const amountSpent = meta.amount_spent ? parseFloat(meta.amount_spent) / 100 : 0;
            balance = spendCap > 0 ? spendCap - amountSpent : 0;
          }
        }

        // Verificar status da conta
        const statusMap: Record<number, string> = {
          1: "Ativa", 2: "Desativada", 3: "Desativada com erro no pagamento", 7: "Em revisão",
          9: "Período de carência", 101: "Fechada", 100: "Suspensa",
        };
        const statusTexto = statusMap[meta.account_status] || `Status ${meta.account_status}`;
        const contaProblema = meta.account_status !== 1;

        // Verificar erro de pagamento (cartão de crédito)
        let erroPagamento = false;
        let erroPagamentoMsg = "";
        try {
          const payRes = await fetch(
            `${META_API}/${acId}?fields=adspaymentcycle{threshold_amount,created_time},disable_reason,funding_source_details{type,display_string}`,
            { headers: { Authorization: `Bearer ${con.meta_token}` } }
          );
          if (payRes.ok) {
            const payData = await payRes.json();
            // disable_reason indica problema — 0=ok, outros=erro
            if (payData.disable_reason && payData.disable_reason !== 0) {
              const disableReasons: Record<number, string> = {
                1: "Política de anúncios", 2: "Falha no pagamento", 3: "Atividade suspeita",
                4: "Problema no método de pagamento", 5: "Limite de gasto atingido",
              };
              erroPagamento = true;
              erroPagamentoMsg = disableReasons[payData.disable_reason] || `Motivo ${payData.disable_reason}`;
            }
            // Cartão de crédito com conta problemática = erro de pagamento
            if (isCartao && contaProblema && !erroPagamento) {
              erroPagamento = true;
              erroPagamentoMsg = `Conta ${statusTexto.toLowerCase()} — Cartão de crédito (${displayStr})`;
            } else if (isCartao && erroPagamento) {
              erroPagamentoMsg = `${erroPagamentoMsg} — Cartão de crédito (${displayStr})`;
            }
          }
        } catch {}

        // Verificar saldo abaixo do limite (só para PIX/Boleto)
        const saldoBaixo = alerta.saldo_alerta && balance <= alerta.saldo_alerta;

        // Se não precisa alertar, pular
        if (!saldoBaixo && !contaProblema && !erroPagamento) {
          resultados.push({ id: alerta.id, nome: alerta.nome_cliente, status: "ok", saldo: balance });
          continue;
        }

        // Evitar spam: máximo 1 alerta por dia (24h)
        if (alerta.ultimo_alerta) {
          const ultimoAlerta = new Date(alerta.ultimo_alerta);
          const vintEquatroHorasAtras = new Date(Date.now() - 24 * 60 * 60 * 1000);
          if (ultimoAlerta > vintEquatroHorasAtras) {
            resultados.push({ id: alerta.id, nome: alerta.nome_cliente, status: "ja_alertado_hoje", saldo: balance });
            continue;
          }
        }

        // Montar mensagem a partir do template configurado
        let mensagem = "";
        const replacements: Record<string, string> = {
          "<CA>": alerta.nome_cliente || "",
          "<CLIENTE>": alerta.nome_cliente || "",
          "<CONTA>": meta.name || acId,
          "<SALDO>": isCartao ? "N/A (Cartão de crédito)" : formatMoney(balance),
          "<LIMITE>": formatMoney(alerta.saldo_alerta || 0),
          "<STATUS>": statusTexto,
          "<PAGAMENTO>": alerta.forma_pagamento || "PIX/Boleto",
          "<ERRO_PAGAMENTO>": erroPagamentoMsg || "",
        };

        if (erroPagamento || (isCartao && contaProblema)) {
          mensagem = alerta.template_status || `🚨 *ALERTA — CARTÃO DE CRÉDITO*\n\nA conta de anúncios *<CLIENTE>* está com problema no pagamento.\n\nStatus: *<STATUS>*\nMétodo: Cartão de Crédito\n\n_O cartão pode estar expirado, sem limite ou foi recusado. Verifique o método de pagamento no Gerenciador de Anúncios para não parar os anúncios._`;
        } else if (contaProblema) {
          mensagem = alerta.template_status || `🚨 *ALERTA DE CONTA*\n\nCliente: *<CLIENTE>*\nConta: <CONTA>\nStatus: *<STATUS>*\n\n_A conta está com problema. Verifique no Gerenciador de Anúncios._`;
        } else if (saldoBaixo) {
          mensagem = alerta.template_saldo || `⚠️ *ALERTA DE SALDO BAIXO*\n\nCliente: *<CLIENTE>*\nConta: <CONTA>\nSaldo atual: *<SALDO>*\nLimite configurado: <LIMITE>\n\n_Recarregue via PIX para não parar os anúncios._`;
        }

        for (const [key, value] of Object.entries(replacements)) {
          mensagem = mensagem.replaceAll(key, value);
        }

        // Determinar instância WhatsApp
        let evoUrl = con.evolution_url;
        let evoKey = con.evolution_key;
        let evoInst = con.whatsapp_instancia;
        let cloudInst: any = null;
        if (alerta.whatsapp_instancia_id) {
          const { data: waInst } = await supabase.from("whatsapp_instancias")
            .select("instancia, tipo, evolution_url, evolution_key, cloud_phone_id, cloud_token")
            .eq("id", alerta.whatsapp_instancia_id).single();
          if (waInst) {
            if (waInst.tipo === "cloud") {
              cloudInst = waInst;
            } else {
              evoInst = waInst.instancia;
              if (waInst.evolution_url) evoUrl = waInst.evolution_url;
              if (waInst.evolution_key) evoKey = waInst.evolution_key;
            }
          }
        }

        // Enviar via WhatsApp (Cloud API ou Evolution)
        if (mensagem && alerta.grupo_id) {
          let sucesso = false;
          let erroMsg = "";
          if (cloudInst) {
            const numeroLimpo = String(alerta.grupo_id).replace(/\D/g, "");
            const cloudRes = await fetch(`https://graph.facebook.com/v21.0/${cloudInst.cloud_phone_id}/messages`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${cloudInst.cloud_token}` },
              body: JSON.stringify({ messaging_product: "whatsapp", to: numeroLimpo, type: "text", text: { body: mensagem } }),
            });
            const cloudData = await cloudRes.json();
            if (cloudData.error) erroMsg = cloudData.error.message;
            else sucesso = true;
          } else if (evoUrl && evoKey && evoInst) {
            const evoRes = await fetch(`${evoUrl}/message/sendText/${evoInst}`, {
              method: "POST",
              headers: { "Content-Type": "application/json", apikey: evoKey },
              body: JSON.stringify({ number: alerta.grupo_id, text: mensagem }),
            });
            if (evoRes.ok) sucesso = true;
            else erroMsg = await evoRes.text();
          } else {
            erroMsg = "WhatsApp não configurado";
          }

          if (sucesso) {
            await supabase.from("alertas_saldo").update({
              ultimo_alerta: new Date().toISOString(),
            }).eq("id", alerta.id);
            resultados.push({ id: alerta.id, nome: alerta.nome_cliente, status: "alerta_enviado", saldo: balance });
          } else {
            resultados.push({ id: alerta.id, nome: alerta.nome_cliente, status: "erro_envio", saldo: balance, error: erroMsg });
          }
        } else {
          resultados.push({ id: alerta.id, nome: alerta.nome_cliente, status: "sem_destino", saldo: balance });
        }
      } catch (err: any) {
        resultados.push({ id: alerta.id, nome: alerta.nome_cliente, status: "erro", error: err.message });
      }
    }

    return NextResponse.json({
      ok: true,
      total: alertas.length,
      alertas_enviados: resultados.filter(r => r.status === "alerta_enviado").length,
      resultados,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
