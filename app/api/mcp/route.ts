import { NextResponse } from "next/server";
import { canWrite, open, oauthReady } from "@/lib/mcp/oauth";
import { clientAs } from "@/lib/mcp/session";
import { handle, type Ctx } from "@/lib/mcp/server";
import { accessTokenFor } from "@/lib/google/tokens";
import { pushDeadline } from "@/lib/google/sync";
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
  const at = open<{ a: string; u: string; sc?: string }>("at", m[1]);
  if (!at) return unauthorized(req, "invalid_token");

  const body = await req.json().catch(() => undefined);
  if (body === undefined) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } }, { status: 400, headers: CORS });
  }
  const sb = clientAs(at.a);
  const origin = originOf(req);
  const ctx: Ctx = {
    write: canWrite(at.sc), origin,
    // Mesma sincronização de prazos com o Google que o app faz depois de uma escrita da IA.
    onDated: async (ids) => {
      const token = await accessTokenFor(at.u);
      if (!token) return;
      for (const id of ids.slice(0, 30)) await pushDeadline(token, at.u, id, origin).catch(() => null);
    },
  };
  if (Array.isArray(body)) {
    if (!body.length || body.length > 20) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "lote inválido" } }, { status: 400, headers: CORS });
    // Em ordem: duas escritas na mesma página não podem correr juntas.
    const replies = [];
    for (const b of body) { const r = await handle(b, sb, ctx); if (r) replies.push(r); }
    return replies.length ? NextResponse.json(replies, { headers: CORS }) : new Response(null, { status: 202, headers: CORS });
  }
  const reply = await handle(body, sb, ctx);
  return reply ? NextResponse.json(reply, { headers: CORS }) : new Response(null, { status: 202, headers: CORS });
}

// Sem fluxo SSE nem sessões do lado do servidor: cada pedido é independente.
const notAllowed = () => new Response(null, { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });
export const GET = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
