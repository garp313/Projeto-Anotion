import { NextResponse } from "next/server";
import { oauthReady, registerClient } from "@/lib/mcp/oauth";
import { CORS } from "@/lib/mcp/metadata";

// Registro dinâmico de cliente (RFC 7591). Não grava nada: o client_id carrega o cadastro cifrado.
export async function POST(req: Request) {
  if (!oauthReady()) return NextResponse.json({ error: "temporarily_unavailable" }, { status: 503, headers: CORS });
  const body = await req.json().catch(() => null);
  const r = registerClient(body?.client_name, body?.redirect_uris);
  if ("error" in r) return NextResponse.json({ error: "invalid_redirect_uri", error_description: r.error }, { status: 400, headers: CORS });
  return NextResponse.json({
    client_id: r.client_id, client_name: r.name, redirect_uris: r.redirect_uris,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
  }, { status: 201, headers: { ...CORS, "Cache-Control": "no-store" } });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
