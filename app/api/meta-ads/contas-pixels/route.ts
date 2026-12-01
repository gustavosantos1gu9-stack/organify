import { NextRequest, NextResponse } from "next/server";

const META_API = "https://graph.facebook.com/v21.0";
export const maxDuration = 60;

const CAMPOS = "id,name,account_status,currency,business_name";

/** Busca todas as páginas de uma listagem do Meta (com limite de segurança). */
async function todasPaginas(url: string, token: string, maxPaginas = 10): Promise<{ data: any[]; error?: any }> {
  const out: any[] = [];
  let prox: string | null = url;
  for (let i = 0; prox && i < maxPaginas; i++) {
    const res: Response = await fetch(prox, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    const data = await res.json();
    if (data.error) return { data: out, error: data.error };
    out.push(...(data.data || []));
    prox = data.paging?.next || null;
  }
  return { data: out };
}

// Lista contas de anúncio disponíveis pro usuário autenticado:
// diretas + de todos os Business Managers (próprias e compartilhadas), em paralelo.
export async function POST(req: NextRequest) {
  try {
    const { token } = await req.json();
    if (!token) return NextResponse.json({ error: "Token obrigatório" }, { status: 400 });

    const [diretas, negocios] = await Promise.all([
      todasPaginas(`${META_API}/me/adaccounts?fields=${CAMPOS}&limit=200`, token),
      todasPaginas(`${META_API}/me/businesses?fields=id,name&limit=100`, token).catch(() => ({ data: [] as any[] })),
    ]);
    if (diretas.error && !diretas.data.length) {
      return NextResponse.json({ error: diretas.error.message || "Token inválido ou expirado. Reconecte o Meta." }, { status: 400 });
    }

    const contasMap = new Map<string, any>();
    for (const c of diretas.data) contasMap.set(c.id, c);

    const porNegocio = await Promise.all(negocios.data.slice(0, 100).map(async (biz: any) => {
      const [proprias, clientes] = await Promise.all([
        todasPaginas(`${META_API}/${biz.id}/owned_ad_accounts?fields=${CAMPOS}&limit=200`, token).catch(() => ({ data: [] as any[] })),
        todasPaginas(`${META_API}/${biz.id}/client_ad_accounts?fields=${CAMPOS}&limit=200`, token).catch(() => ({ data: [] as any[] })),
      ]);
      return [...proprias.data, ...clientes.data].map(c => ({ ...c, business_name: c.business_name || biz.name }));
    }));
    for (const lista of porNegocio) for (const c of lista) if (!contasMap.has(c.id)) contasMap.set(c.id, c);

    const contas = Array.from(contasMap.values()).map((c: any) => ({
      id: c.id,
      id_clean: c.id.replace("act_", ""),
      name: c.name,
      business: c.business_name || "",
      status: c.account_status,
      currency: c.currency,
    }));
    contas.sort((a, b) => (a.name || "").localeCompare(b.name || ""));

    return NextResponse.json({ contas });
  } catch (e: any) {
    console.error("[meta-ads/contas-pixels]", e?.message);
    return NextResponse.json({ error: e?.message || "Falha ao listar contas" }, { status: 500 });
  }
}
