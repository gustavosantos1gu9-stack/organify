// Regras compartilhadas para ler campanha, público (conjunto) e criativo (anúncio) de uma conversa.
// Cada origem grava os campos de um jeito; aqui elas são unificadas.

// "AD1 VIDEO — Cópia — Cópia" e "AD1 VIDEO" contam juntos
export const limpar = (s: string | null | undefined) =>
  (s || "").replace(/\s*[—-]\s*c[óo]pia/gi, "").replace(/\s+/g, " ").trim();
// Públicos (conjuntos) copiados são conjuntos diferentes no Meta, com leads e gasto próprios: não juntar
export const norm = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim();
export const ehUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s);
export const ehId = (s: string) => /^\d{10,25}$/.test(s);
export const ehPublico = (s: string) => s.startsWith("["); // padrão Salx: [LALMSG] [IPHONE] ...

export function nomesAnuncio(c: any) {
  const ad = limpar(c.nome_anuncio);
  let t = norm(c.utm_term); if (ehUuid(t)) t = "";
  let ct = norm(c.utm_content);
  // Anúncios antigos: "[ABERTO] [25-41] [IG] [FD]_AD4 CARROSSEL ELIANE" (público_anúncio no mesmo campo)
  let adJunto = "";
  const junto = ct.match(/^(\[.*\](?:\s*[—-]\s*c[óo]pia)*)_(.+)$/i);
  if (junto) { adJunto = junto[2].trim(); ct = junto[1].trim(); }
  const cand = [t, ct].filter(x => x && limpar(x) !== ad);
  const publico = cand.find(ehPublico) || (t && t !== ct && !ehPublico(t) && ad ? "" : t) || "";
  const anuncio = ad || limpar(adJunto)
    || (ct && !ehPublico(ct) && ct !== publico ? limpar(ct) : "")
    || (t && !ehPublico(t) && t !== publico ? limpar(t) : "");
  const origem = (c.origem || "").replace(/^Formulário:\s*/i, "Formulário ").trim();
  return { publico, anuncio, campanha: limpar(c.utm_campaign), origem };
}
