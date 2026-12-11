import { NextResponse } from "next/server";
import { open, oauthReady } from "@/lib/mcp/oauth";
import { clientAs } from "@/lib/mcp/session";
import { handle } from "@/lib/mcp/server";
import { CORS, originOf, resourceMetadataUrl } from "@/lib/mcp/metadata";

export const maxDuration = 60;

/** Sem token (ou vencido): o cabeçalho diz ao Claude onde começa o login. */
function unauthorized(req: Request, error?: string) {
  const parts = [`resource_metadata="${resourceMetadataUrl(originOf(req))}"`, ...(error ? [`error="${error}"`] : [])];
  return NextResponse.json({ error: error ?? "unauthorized" }, {
    status: 401, headers: { ...CORS, "WWW-Authenticate": `Bearer ${parts.join(", ")}` },
  });
}

export async function POST(req: Request) {
  if (!oauthReady()) return NextResponse.json({ error: "servidor sem TOKEN_ENC_KEY" }, { status: 503, headers: CORS });
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  if (!m) return unauthorized(req);
  const at = open<{ a: string; u: string }>("at", m[1]);
  if (!at) return unauthorized(req, "invalid_token");

  const body = await req.json().catch(() => undefined);
  if (body === undefined) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } }, { status: 400, headers: CORS });
  }
  const sb = clientAs(at.a);
  const origin = originOf(req);
  if (Array.isArray(body)) {
    if (!body.length || body.length > 20) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "lote inválido" } }, { status: 400, headers: CORS });
    const replies = (await Promise.all(body.map((b) => handle(b, sb, origin)))).filter(Boolean);
    return replies.length ? NextResponse.json(replies, { headers: CORS }) : new Response(null, { status: 202, headers: CORS });
  }
  const reply = await handle(body, sb, origin);
  return reply ? NextResponse.json(reply, { headers: CORS }) : new Response(null, { status: 202, headers: CORS });
}

// Sem fluxo SSE nem sessões do lado do servidor: cada pedido é independente.
const notAllowed = () => new Response(null, { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });
export const GET = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
