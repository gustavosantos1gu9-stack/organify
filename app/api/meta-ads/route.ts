import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { waitUntil } from "@vercel/functions";

export const maxDuration = 120; // listar_contas percorre centenas de contas em vários businesses

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

const META_API = "https://graph.facebook.com/v21.0";

async function metaFetch(url: string, token: string) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const code = err?.error?.code;
    const msg = err?.error?.message || `Meta API error ${res.status}`;
    // Token expirado ou inválido
    if (res.status === 401 || code === 190 || code === 102) {
      throw new Error("Token expirado ou inválido. Gere um novo token no Facebook e atualize em Conexões.");
    }
    // Marca erros passageiros (limite de requisições, falha temporária) para quem quiser tentar de novo
    const transitorio = res.status >= 500 || [1, 2, 4, 17, 32, 613, 80004].includes(Number(code)) || !!err?.error?.is_transient;
    throw Object.assign(new Error(msg), { transitorio });
  }
  return res.json();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, agencia_id, ad_account_id, adAccountId: adAccountIdCamel, token, date_from, date_to } = body;

    // Se não recebeu token diretamente, buscar da agência
    let accessToken = token;
    let adAccountId = ad_account_id || adAccountIdCamel;

    if (!accessToken && agencia_id) {
      const { data: ag } = await supabase.from("agencias").select("meta_business_token, meta_ad_account_id").eq("id", agencia_id).single();
      if (ag) {
        accessToken = ag.meta_business_token;
        adAccountId = adAccountId || ag.meta_ad_account_id;
      }
    }

    if (!accessToken) {
      return NextResponse.json({ error: "Token não configurado" }, { status: 400 });
    }

    // ─── Ações ─────────────────────────────────────────────────

    if (action === "listar_contas") {
      const contasMap = new Map<string, any>();

      const esperar = (ms: number) => new Promise(r => setTimeout(r, ms));
      let falhas = 0;

      // Busca paginada com novas tentativas. Antes um erro passageiro da Meta (limite de
      // requisições, timeout) descartava a lista inteira daquele business em silêncio, e
      // contas sumiam de forma aleatória da busca (ex.: mesma conexão trazendo 305 ou 345 contas).
      async function fetchPaginado(urlInicial: string): Promise<any[]> {
        const itens: any[] = [];
        let url: string | null = urlInicial;
        while (url) {
          let data: any = null;
          for (let tentativa = 0; tentativa < 4 && !data; tentativa++) {
            try {
              data = await metaFetch(url, accessToken);
            } catch (e: any) {
              if (/Token expirado/.test(e?.message || "")) throw e;
              // Erro definitivo (ex.: endpoint que não existe para esse business): não adianta repetir
              if (e?.transitorio === false) return itens;
              if (tentativa === 3) { falhas++; console.warn(`[meta-ads] listar_contas falhou: ${String(e?.message).slice(0, 120)}`); return itens; }
              await esperar(800 * (tentativa + 1));
            }
          }
          itens.push(...(data.data || []));
          url = data.paging?.next || null;
        }
        return itens;
      }

      // Roda no máximo N buscas ao mesmo tempo, para não estourar o limite de requisições da Meta
      async function emLotes<T>(tarefas: (() => Promise<T>)[], n: number): Promise<void> {
        let i = 0;
        await Promise.all(Array.from({ length: Math.min(n, tarefas.length) }, async () => {
          while (i < tarefas.length) { const t = tarefas[i++]; await t(); }
        }));
      }

      const CAMPOS_CONTA = "id,name,account_status,currency,balance,spend_cap,amount_spent";

      // Monta a lista completa de contas. Usa a expansão de campos da Meta para trazer as contas
      // de vários businesses numa única chamada (antes eram 3 chamadas por business, o que
      // estourava o limite de requisições do app — erro "#4 Application request limit reached").
      async function buscarContas(): Promise<any[]> {
        const [diretas, businesses] = await Promise.all([
          fetchPaginado(`${META_API}/me/adaccounts?fields=${CAMPOS_CONTA}&limit=200`).catch(() => [] as any[]),
          fetchPaginado(
            `${META_API}/me/businesses?limit=10&fields=id,name,` +
            `owned_ad_accounts.limit(100){${CAMPOS_CONTA}},client_ad_accounts.limit(100){${CAMPOS_CONTA}}`
          ).catch(() => [] as any[]),
        ]);
        for (const c of diretas) contasMap.set(c.id, c);

        const restantes: (() => Promise<void>)[] = [];
        for (const biz of businesses) {
          for (const campo of ["owned_ad_accounts", "client_ad_accounts"]) {
            const bloco = biz?.[campo];
            for (const c of bloco?.data || []) if (!contasMap.has(c.id)) contasMap.set(c.id, c);
            // Business com mais de 100 contas: busca o resto pela paginação
            const prox = bloco?.paging?.next;
            if (prox) restantes.push(() => fetchPaginado(prox).then(cs => { for (const c of cs) if (!contasMap.has(c.id)) contasMap.set(c.id, c); }).catch(() => {}));
          }
        }
        await emLotes(restantes, 3);
        if (falhas) console.warn(`[meta-ads] listar_contas: ${falhas} busca(s) falharam após novas tentativas; ${contasMap.size} contas`);
        return Array.from(contasMap.values()).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
      }

      // Cache por token: a lista abre na hora e a Meta é consultada no máximo a cada 6h
      // (ou quando pedirem para atualizar). Se a Meta falhar, usa a última lista boa.
      const tokenHash = createHash("sha256").update(accessToken).digest("hex");
      const { data: cache } = await supabase.from("meta_contas_cache")
        .select("contas, atualizado_em").eq("token_hash", tokenHash).maybeSingle();
      const idadeMs = cache ? Date.now() - new Date(cache.atualizado_em).getTime() : Infinity;
      const forcar = !!body.atualizar;

      async function atualizarCache(): Promise<any[]> {
        const contas = await buscarContas();
        // Só grava lista completa: se alguma busca falhou e já existe cache maior, mantém o cache
        const anterior = Array.isArray(cache?.contas) ? cache!.contas.length : 0;
        if (contas.length && (falhas === 0 || contas.length >= anterior)) {
          await supabase.from("meta_contas_cache").upsert({ token_hash: tokenHash, contas, atualizado_em: new Date().toISOString() });
        }
        return contas;
      }

      if (cache && !forcar) {
        if (idadeMs > 6 * 3600_000) waitUntil(atualizarCache().catch(() => {}));
        return NextResponse.json(cache.contas);
      }

      let todas: any[] = [];
      try { todas = await atualizarCache(); } catch (e: any) {
        if (!cache) throw e;
      }
      if (!todas.length && cache) return NextResponse.json(cache.contas);
      if (!todas.length) {
        return NextResponse.json({ error: "Token expirado ou sem permissão. Reconecte em Conexões." }, { status: 401 });
      }
      return NextResponse.json(todas);
    }

    if (action === "insights") {
      if (!adAccountId) {
        return NextResponse.json({ error: "Ad Account ID não informado" }, { status: 400 });
      }
      const acId = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;
      const timeRange = date_from && date_to
        ? `&time_range={"since":"${date_from}","until":"${date_to}"}`
        : "";

      const data = await metaFetch(
        `${META_API}/${acId}/insights?fields=impressions,reach,clicks,ctr,cpm,spend,actions,cost_per_action_type,frequency${timeRange}`,
        accessToken
      );
      return NextResponse.json(data.data || []);
    }

    if (action === "campanhas") {
      if (!adAccountId) {
        return NextResponse.json({ error: "Ad Account ID não informado" }, { status: 400 });
      }
      const acId = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;
      const timeRange = date_from && date_to
        ? `&time_range={"since":"${date_from}","until":"${date_to}"}`
        : "";

      const data = await metaFetch(
        `${META_API}/${acId}/campaigns?fields=id,name,status,objective,daily_budget,lifetime_budget,insights.time_range(${date_from ? `{"since":"${date_from}","until":"${date_to}"}` : "{}"}){impressions,reach,clicks,ctr,cpm,spend,actions,cost_per_action_type,frequency}&limit=100`,
        accessToken
      );
      return NextResponse.json(data.data || []);
    }

    if (action === "conjuntos") {
      if (!adAccountId) {
        return NextResponse.json({ error: "Ad Account ID não informado" }, { status: 400 });
      }
      const acId = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;
      const data = await metaFetch(
        `${META_API}/${acId}/adsets?fields=id,name,status&limit=100`,
        accessToken
      );
      return NextResponse.json(data.data || []);
    }

    if (action === "criativos") {
      if (!adAccountId) {
        return NextResponse.json({ error: "Ad Account ID não informado" }, { status: 400 });
      }
      const acId = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;

      // Buscar todos os ads (com insights opcionais se tiver período)
      let url = `${META_API}/${acId}/ads?fields=id,name,status&limit=100`;
      if (date_from && date_to) {
        url = `${META_API}/${acId}/ads?fields=id,name,status,creative{id,name,thumbnail_url,object_story_spec},insights.time_range({"since":"${date_from}","until":"${date_to}"}){impressions,reach,clicks,ctr,cpm,spend,actions,cost_per_action_type}&limit=100`;
      }
      const data = await metaFetch(url, accessToken);
      return NextResponse.json(data.data || []);
    }

    if (action === "saldo") {
      if (!adAccountId) {
        return NextResponse.json({ error: "Ad Account ID não informado" }, { status: 400 });
      }
      const acId = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;
      const data = await metaFetch(
        `${META_API}/${acId}?fields=balance,spend_cap,amount_spent,currency,name`,
        accessToken
      );
      return NextResponse.json(data);
    }

    if (action === "validar_token") {
      const data = await metaFetch(
        `${META_API}/me?fields=id,name`,
        accessToken
      );
      return NextResponse.json({ valid: true, ...data });
    }

    return NextResponse.json({ error: "Ação inválida" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Erro interno" }, { status: 500 });
  }
}
