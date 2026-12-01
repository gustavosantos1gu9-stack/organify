import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Conectar o Google Drive (somente leitura) para ler os vídeos das pastas das clientes.
// Reaproveita o endereço de retorno já cadastrado no Google (o de Finanças), separado pelo "state".
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID!;
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.salxconvert.com.br";
const REDIRECT_URI = `${APP_URL}/api/auth/google/financas/callback`;

export async function GET() {
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: ["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/userinfo.email"].join(" "),
    access_type: "offline",
    prompt: "consent select_account",
    state: "drive",
  });
  return NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
}
