import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { backTo } from "@/lib/mcp/authorize";
import { CODE_TTL, clientOf, scopeOf, open, redirectAllowed, seal } from "@/lib/mcp/oauth";
import { newSessionFor } from "@/lib/mcp/session";
import { originOf } from "@/lib/mcp/metadata";

type Consent = { u: string; c: string; ru: string; ch: string; st?: string };

const page = (msg: string, status = 400) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>Anotion</title><p style="font-family:sans-serif;margin:4rem auto;max-width:28rem">${msg}</p>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

/** Resposta da tela de permissão: gera o código (com uma sessão nova só do conector) ou devolve a recusa. */
export async function POST(req: Request) {
  const f = await req.formData().catch(() => null);
  const consent = open<Consent>("consent", f?.get("consent"));
  if (!consent) return page("Este pedido venceu. Volte ao Claude e conecte de novo.");
  const client = clientOf(consent.c);
  if (!client || !redirectAllowed(client, consent.ru)) return page("Pedido inválido. Volte ao Claude e conecte de novo.");

  // Só a própria pessoa que viu a tela pode aprovar (o formulário carrega o id dela, cifrado).
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user || user.id !== consent.u) return page("Sua sessão mudou. Volte ao Claude e conecte de novo.", 401);

  const iss = originOf(req);
  if (f?.get("decision") !== "allow") {
    return NextResponse.redirect(backTo(consent.ru, { error: "access_denied", error_description: "acesso recusado", state: consent.st, iss }), 303);
  }
  if (!user.email) return page("Sua conta não tem e-mail; não dá para conectar.");
  const s = await newSessionFor(user.email, user.id);
  if (!s) return page("Não foi possível abrir a sessão do conector agora. Tente de novo em instantes.", 503);
  const code = seal("code", { a: s.access_token, r: s.refresh_token, ein: s.expires_in, c: consent.c, ru: consent.ru, ch: consent.ch, u: user.id, sc: scopeOf(f?.get("write") === "1") }, CODE_TTL);
  return NextResponse.redirect(backTo(consent.ru, { code, state: consent.st, iss }), 303);
}
