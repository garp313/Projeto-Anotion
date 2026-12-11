import { NextResponse } from "next/server";
import { REFRESH_TTL, SCOPE, canWrite, clientOf, oauthReady, open, pkceOk, seal } from "@/lib/mcp/oauth";
import { refreshSession, type SbSession } from "@/lib/mcp/session";
import { CORS } from "@/lib/mcp/metadata";

const headers = { ...CORS, "Cache-Control": "no-store", Pragma: "no-cache" };
const err = (error: string, description: string, status = 400) =>
  NextResponse.json({ error, error_description: description }, { status, headers });

type Code = { a: string; r: string; ein: number; c: string; ru: string; ch: string; u: string; sc?: string };
type Refresh = { r: string; c: string; u: string; sc?: string };

/** Troca a sessão do Supabase por tokens do conector (envelopes cifrados que só este servidor abre). */
function tokens(s: SbSession, clientId: string, userId: string, scope: string) {
  // A validade segue a do JWT do Supabase (o código pode ter esperado alguns minutos), com folga de 30 s.
  let exp = 0;
  try { exp = Number(JSON.parse(Buffer.from(s.access_token.split(".")[1] ?? "", "base64url").toString()).exp) || 0; } catch { /* sem exp legível */ }
  const left = exp ? exp - Math.floor(Date.now() / 1000) - 30 : s.expires_in;
  const ttl = Math.max(60, Math.min(left, 24 * 3600));
  return NextResponse.json({
    access_token: seal("at", { a: s.access_token, u: userId, sc: scope }, ttl),
    token_type: "Bearer",
    expires_in: ttl,
    refresh_token: seal("rt", { r: s.refresh_token, c: clientId, u: userId, sc: scope }, REFRESH_TTL),
    scope,
  }, { headers });
}

async function form(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) return (await req.json().catch(() => ({}))) ?? {};
  const text = await req.text().catch(() => "");
  return Object.fromEntries(new URLSearchParams(text));
}

export async function POST(req: Request) {
  if (!oauthReady()) return err("temporarily_unavailable", "servidor sem TOKEN_ENC_KEY", 503);
  const p = await form(req);

  if (p.grant_type === "authorization_code") {
    const code = open<Code>("code", p.code);
    if (!code) return err("invalid_grant", "código inválido ou vencido");
    if (p.client_id && p.client_id !== code.c) return err("invalid_grant", "o código é de outro cliente");
    if (!clientOf(code.c)) return err("invalid_client", "cliente desconhecido", 401);
    if (p.redirect_uri !== code.ru) return err("invalid_grant", "redirect_uri diferente do pedido");
    if (!pkceOk(p.code_verifier, code.ch)) return err("invalid_grant", "code_verifier não confere");
    return tokens({ access_token: code.a, refresh_token: code.r, expires_in: code.ein }, code.c, code.u, canWrite(code.sc) ? code.sc! : SCOPE);
  }

  if (p.grant_type === "refresh_token") {
    const rt = open<Refresh>("rt", p.refresh_token);
    if (!rt) return err("invalid_grant", "refresh_token inválido ou vencido");
    if (p.client_id && p.client_id !== rt.c) return err("invalid_grant", "o token é de outro cliente");
    const s = await refreshSession(rt.r);
    if (!s) return err("invalid_grant", "a sessão foi encerrada; conecte de novo");
    return tokens(s, rt.c, rt.u, canWrite(rt.sc) ? rt.sc! : SCOPE);
  }

  return err("unsupported_grant_type", "use authorization_code ou refresh_token");
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
