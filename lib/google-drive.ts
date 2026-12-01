// Leitura das pastas do Google Drive das clientes (vídeos dos criativos).
// Usa a conexão Google Drive da agência mãe (somente leitura).
import { SupabaseClient } from "@supabase/supabase-js";
import { getAccessToken } from "@/lib/google-calendar";

const DRIVE = "https://www.googleapis.com/drive/v3";

export type ArquivoDrive = { id: string; nome: string; mime: string; tamanho: number; thumb: string | null; pasta: string; resourceKey?: string };

/** Extrai o ID da pasta/arquivo e a resourceKey de um link do Drive. */
export function idDoLink(link: string): { id: string | null; resourceKey: string | null } {
  if (!link) return { id: null, resourceKey: null };
  const rk = link.match(/[?&]resourcekey=([^&#]+)/i)?.[1] || null;
  const m = link.match(/\/folders\/([a-zA-Z0-9_-]{10,})/) || link.match(/\/d\/([a-zA-Z0-9_-]{10,})/) || link.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (m) return { id: m[1], resourceKey: rk };
  if (/^[a-zA-Z0-9_-]{20,}$/.test(link.trim())) return { id: link.trim(), resourceKey: rk };
  return { id: null, resourceKey: rk };
}

export async function tokenDrive(supabase: SupabaseClient, agenciaMaeId: string): Promise<string> {
  const { data } = await supabase.from("drive_conexoes").select("refresh_token").eq("agencia_id", agenciaMaeId).maybeSingle();
  if (!data?.refresh_token) throw Object.assign(new Error("Google Drive não conectado"), { codigo: "SEM_DRIVE" });
  return getAccessToken(data.refresh_token);
}

function cabecalho(token: string, resourceKey?: string | null, id?: string) {
  const h: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (resourceKey && id) h["X-Goog-Drive-Resource-Keys"] = `${id}/${resourceKey}`;
  return h;
}

/** Lista vídeos e imagens da pasta (e das subpastas de 1º nível). */
export async function listarPasta(token: string, pastaId: string, resourceKey?: string | null): Promise<ArquivoDrive[]> {
  const out: ArquivoDrive[] = [];
  const pastas: { id: string; nome: string; rk?: string | null }[] = [{ id: pastaId, nome: "", rk: resourceKey }];
  for (let i = 0; i < pastas.length && i < 30; i++) {
    const p = pastas[i];
    let pageToken = "";
    do {
      const q = encodeURIComponent(`'${p.id}' in parents and trashed = false`);
      const url = `${DRIVE}/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size,thumbnailLink,resourceKey)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${pageToken}` : ""}`;
      const r = await fetch(url, { headers: cabecalho(token, p.rk, p.id), signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      if (j.error) {
        const msg = j.error.code === 404 ? "Pasta não encontrada ou sem acesso. Confira se o link está compartilhado com a sua conta Google." : (j.error.message || "Erro no Drive");
        throw new Error(msg);
      }
      for (const f of j.files || []) {
        if (f.mimeType === "application/vnd.google-apps.folder") {
          if (i === 0) pastas.push({ id: f.id, nome: f.name, rk: f.resourceKey });
        } else if (/^(video|image)\//.test(f.mimeType)) {
          out.push({ id: f.id, nome: f.name, mime: f.mimeType, tamanho: Number(f.size) || 0, thumb: f.thumbnailLink || null, pasta: p.nome, resourceKey: f.resourceKey });
        }
      }
      pageToken = j.nextPageToken || "";
    } while (pageToken);
  }
  return out;
}

/** Baixa um trecho [inicio, fim] (inclusive) do arquivo. */
export async function baixarTrecho(token: string, arquivoId: string, inicio: number, fim: number, resourceKey?: string | null): Promise<ArrayBuffer> {
  const r = await fetch(`${DRIVE}/files/${arquivoId}?alt=media&supportsAllDrives=true`, {
    headers: { ...cabecalho(token, resourceKey, arquivoId), Range: `bytes=${inicio}-${fim}` },
    signal: AbortSignal.timeout(120000),
  }).catch((e: any) => { throw new Error(/aborted|timeout/i.test(e?.message || e?.name || "") ? "O Google Drive demorou demais para entregar o vídeo. Tente de novo." : (e?.message || "Falha no Drive")); });
  if (!r.ok && r.status !== 206) throw new Error(`Drive: não consegui baixar o arquivo (${r.status})`);
  return r.arrayBuffer();
}
