import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { idDoLink, listarPasta, tokenDrive } from "@/lib/google-drive";

// Criativos da cliente, lidos da pasta do Google Drive (link salvo na ficha).
// POST { cliente_id } → sincroniza a pasta com a tabela criativos (novos entram desmarcados; os que sumiram ficam "removido").
export const maxDuration = 60;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

async function usuario(req: NextRequest) {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await supabase.auth.getUser(jwt);
  return data?.user || null;
}

export async function POST(req: NextRequest) {
  if (!(await usuario(req))) return NextResponse.json({ error: "Faça login novamente." }, { status: 401 });
  const { cliente_id } = await req.json().catch(() => ({}));
  if (!cliente_id) return NextResponse.json({ error: "cliente_id obrigatório" }, { status: 400 });

  const [{ data: cli }, { data: ac }, { data: mae }] = await Promise.all([
    supabase.from("controle_clientes").select("id, agencia_id, nome").eq("id", cliente_id).maybeSingle(),
    supabase.from("acomp_clientes").select("drive_url").eq("cliente_id", cliente_id).maybeSingle(),
    supabase.from("agencias").select("id").is("parent_id", null).limit(1).single(),
  ]);
  if (!cli) return NextResponse.json({ error: "Cliente não encontrada" }, { status: 404 });
  const link = ac?.drive_url || "";
  const { id: pastaId, resourceKey } = idDoLink(link);
  if (!pastaId) return NextResponse.json({ error: "Cole o link da pasta do Drive da cliente no campo Drive da ficha." }, { status: 400 });

  try {
    const token = await tokenDrive(supabase, mae!.id);
    const arquivos = await listarPasta(token, pastaId, resourceKey);
    const agora = new Date().toISOString();
    if (arquivos.length) {
      await supabase.from("criativos").upsert(arquivos.map(a => ({
        agencia_id: cli.agencia_id, cliente_id, drive_file_id: a.id, nome: a.nome, mime: a.mime, tamanho: a.tamanho,
        thumb_url: a.thumb, pasta: a.pasta || null, removido: false, updated_at: agora,
      })), { onConflict: "cliente_id,drive_file_id", ignoreDuplicates: false });
    }
    const ids = arquivos.map(a => a.id);
    const { data: existentes } = await supabase.from("criativos").select("id, drive_file_id").eq("cliente_id", cliente_id).eq("removido", false);
    const sumiram = (existentes || []).filter(e => !ids.includes(e.drive_file_id)).map(e => e.id);
    if (sumiram.length) await supabase.from("criativos").update({ removido: true, updated_at: agora }).in("id", sumiram);
    return NextResponse.json({ ok: true, encontrados: arquivos.length, videos: arquivos.filter(a => a.mime.startsWith("video/")).length });
  } catch (e: any) {
    if (e?.codigo === "SEM_DRIVE") return NextResponse.json({ error: "SEM_DRIVE" }, { status: 400 });
    if (e?.tokenExpirado) return NextResponse.json({ error: "SEM_DRIVE" }, { status: 400 });
    return NextResponse.json({ error: e?.message || "Não foi possível ler a pasta do Drive" }, { status: 502 });
  }
}
