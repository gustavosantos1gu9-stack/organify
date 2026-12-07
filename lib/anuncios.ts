// Regras compartilhadas para ler campanha, público (conjunto) e criativo (anúncio) de uma conversa.
// Cada origem grava os campos de um jeito; aqui elas são unificadas.

// "AD1 VIDEO — Cópia — Cópia" e "AD1 VIDEO" contam juntos
export const limpar = (s: string | null | undefined) =>
  (s || "").replace(/\s*[—-]\s*c[óo]pia/gi, "").replace(/\s+/g, " ").trim();
export const ehUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s);
export const ehId = (s: string) => /^\d{10,25}$/.test(s);
export const ehPublico = (s: string) => s.startsWith("["); // padrão Salx: [LALMSG] [IPHONE] ...

export function nomesAnuncio(c: any) {
  const ad = limpar(c.nome_anuncio);
  let t = limpar(c.utm_term); if (ehUuid(t)) t = "";
  let ct = limpar(c.utm_content);
  // Anúncios antigos: "[ABERTO] [25-41] [IG] [FD]_AD4 CARROSSEL ELIANE" (público_anúncio no mesmo campo)
  let adJunto = "";
  const corte = ct.lastIndexOf("]_");
  if (corte > 0) { adJunto = ct.slice(corte + 2).trim(); ct = ct.slice(0, corte + 1).trim(); }
  const cand = [t, ct].filter(x => x && x !== ad);
  const publico = cand.find(ehPublico) || (t && t !== ct && !ehPublico(t) && ad ? "" : t) || "";
  const anuncio = ad || adJunto
    || (ct && !ehPublico(ct) && ct !== publico ? ct : "")
    || (t && !ehPublico(t) && t !== publico ? t : "");
  const origem = (c.origem || "").replace(/^Formulário:\s*/i, "Formulário ").trim();
  return { publico, anuncio, campanha: limpar(c.utm_campaign), origem };
}
