// Validação do pedido de login do conector, usada pela tela de permissão e pela rota que gera o código.
import { SCOPES, clientLabel, clientOf, redirectAllowed, validChallenge, type Client } from "./oauth";

export type AuthRequest = {
  client_id: string; client: Client; redirect_uri: string; state?: string; code_challenge: string;
  /** O cliente pediu escrita: a caixa já vem marcada (a pessoa ainda decide). */
  wantsWrite: boolean;
};

export type Checked =
  | { ok: true; req: AuthRequest; label: ReturnType<typeof clientLabel> }
  /** Cliente ou endereço de volta inválidos: mostra o erro aqui, nunca redireciona para um lugar desconhecido. */
  | { ok: false; fatal: true; message: string }
  /** Demais erros voltam para o cliente, no endereço já validado. */
  | { ok: false; fatal: false; redirect: string };

export function backTo(redirectUri: string, params: Record<string, string | undefined>) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}

export function checkRequest(q: Record<string, string | string[] | undefined>, issuer: string): Checked {
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);
  const client = clientOf(one("client_id"));
  if (!client) return { ok: false, fatal: true, message: "Este pedido de conexão não é válido (cliente desconhecido). Comece de novo pelo Claude." };
  const redirect = one("redirect_uri");
  if (!redirectAllowed(client, redirect)) return { ok: false, fatal: true, message: "O endereço de retorno deste pedido não confere. Comece de novo pelo Claude." };
  const state = one("state");
  const bad = (error: string, description: string) =>
    ({ ok: false as const, fatal: false as const, redirect: backTo(redirect, { error, error_description: description, state, iss: issuer }) });
  if (one("response_type") !== "code") return bad("unsupported_response_type", "use response_type=code");
  const challenge = one("code_challenge");
  if (!validChallenge(challenge, one("code_challenge_method"))) return bad("invalid_request", "PKCE S256 é obrigatório");
  const scope = one("scope");
  if (scope && !scope.split(" ").every((s) => SCOPES.includes(s) || s === "")) return bad("invalid_scope", `escopos: ${SCOPES.join(", ")}`);
  if (state && state.length > 1000) return bad("invalid_request", "state grande demais");
  return {
    ok: true,
    req: { client_id: one("client_id")!, client, redirect_uri: redirect, state, code_challenge: challenge, wantsWrite: Boolean(scope?.split(" ").includes("escrita")) },
    label: clientLabel(client, redirect),
  };
}
