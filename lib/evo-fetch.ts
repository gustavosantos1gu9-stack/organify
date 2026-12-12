import { NextRequest } from "next/server";

/**
 * fetch para a Evolution. Quando a agência está no Evolution Go, a "Evolution" é a nossa própria
 * camada /api/evogo, hospedada na mesma Vercel. Chamar por HTTP soma mais um salto na cadeia
 * (webhook → responder → funis/disparar → funis/enviar → /api/evogo) e a Vercel barra com
 * "INFINITE_LOOP_DETECTED". Aqui a chamada para /api/evogo roda dentro da mesma função, sem HTTP.
 */
export async function evoFetch(url: string, init?: RequestInit): Promise<Response> {
  const m = url.match(/^https?:\/\/[^/]+\/api\/evogo\/([^?]+)/);
  if (!m) return fetch(url, init);
  const path = m[1].split("/").filter(Boolean).map(decodeURIComponent);
  const rota = await import("@/app/api/evogo/[...path]/route");
  const req = new NextRequest(url, init as any);
  const metodo = (init?.method || "GET").toUpperCase();
  const handler = metodo === "POST" ? rota.POST : metodo === "PUT" ? rota.PUT : metodo === "DELETE" ? rota.DELETE : rota.GET;
  return handler(req, { params: { path } });
}
