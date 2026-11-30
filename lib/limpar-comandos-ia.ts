// Trava única contra comandos internos da IA indo para o WhatsApp da lead.
// Ex.: "[SINALIZAR SECRETÁRIA: conversa-fora-do-fluxo]", "[TRANSFERIR]", "NAO_RESPONDER".

const COMANDOS = "SINALIZAR|TRANSFERIR|ENCAMINHAR|HANDOFF|NAO_RESPONDER|NÃO_RESPONDER|SILENCIO|SILÊNCIO";

/** A resposta inteira é um comando interno (ou começa com um): não enviar nada. */
export function ehComandoInterno(texto: string): boolean {
  const t = (texto || "").trim();
  if (!t) return false;
  if (/^N[AÃ]O_RESPONDER$/i.test(t)) return true;
  return new RegExp(`^\\[\\s*(${COMANDOS})`, "i").test(t);
}

/**
 * Remove qualquer comando interno do texto.
 * @param todosColchetesMaiusculos também remove qualquer "[PALAVRA EM MAIÚSCULAS...]"
 *   (usado no follow-up, que não executa nenhum comando — nem AGENDAR).
 */
export function limparComandosIA(texto: string, todosColchetesMaiusculos = false): string {
  let t = (texto || "")
    .replace(new RegExp(`\\[\\s*(${COMANDOS})[^\\]]*\\]`, "gi"), "")
    .replace(/\bN[AÃ]O_RESPONDER\b/gi, "");
  if (todosColchetesMaiusculos) t = t.replace(/\[\s*[A-ZÁÉÍÓÚÂÊÔÃÕÇ_]{3,}(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ_]+)*\s*(?::[^\]]*)?\]/g, "");
  return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
