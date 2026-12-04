import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// Nome de campanhas, conjuntos e anúncios a partir do ID (quando o link do anúncio mandou o ID no lugar do nome).
// Somente leitura no Meta; guarda em meta_nomes para não repetir chamadas.
export const maxDuration = 60;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { global: { fetch: (url, opts) => fetch(url, { ...opts, cache: "no-store" }) } }
);

async function usuario(req: NextRequest) {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await supabase.auth.getUser(jwt);
  return data?.user || null;
}

async function tokens(): Promise<string[]> {
  const [{ data: mae }, { data: cons }] = await Promise.all([
    supabase.from("agencias").select("meta_business_token, meta_token, meta_token_criacao").is("parent_id", null),
    supabase.from("relatorios_conexoes").select("meta_token").not("meta_token", "is", null).order("created_at", { ascending: false }).limit(5),
  ]);
  const lista = [
    ...(mae || []).flatMap((a: any) => [a.meta_business_token, a.meta_token, a.meta_token_criacao]),
    ...(cons || []).map((c: any) => c.meta_token),
  ].filter(Boolean) as string[];
  return Array.from(new Set(lista));
}

async function buscarNome(id: string, toks: string[]): Promise<string | null> {
  for (const t of toks) {
    try {
      const r = await fetch(`https://graph.facebook.com/v21.0/${id}?fields=name`, {
        headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(10000), cache: "no-store",
      });
      const j = await r.json();
      if (j?.name) return String(j.name);
    } catch { /* tenta o próximo acesso */ }
  }
  return null;
}

export async function POST(req: NextRequest) {
  if (!(await usuario(req))) return NextResponse.json({ error: "Faça login novamente." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.from(new Set(((body?.ids || []) as any[]).map(String).filter(i => /^\d{10,25}$/.test(i)))).slice(0, 80);
  if (!ids.length) return NextResponse.json({ nomes: {} });

  const { data: cache } = await supabase.from("meta_nomes").select("id, nome").in("id", ids);
  const nomes: Record<string, string> = {};
  for (const c of cache || []) if (c.nome) nomes[c.id] = c.nome;

  const faltam = ids.filter(i => !nomes[i]);
  if (faltam.length) {
    const toks = await tokens();
    const achados = await Promise.all(faltam.map(async id => [id, await buscarNome(id, toks)] as const));
    const novos = achados.filter(([, n]) => n).map(([id, nome]) => ({ id, nome, atualizado_em: new Date().toISOString() }));
    for (const n of novos) nomes[n.id] = n.nome as string;
    if (novos.length) await supabase.from("meta_nomes").upsert(novos);
  }
  return NextResponse.json({ nomes });
}
