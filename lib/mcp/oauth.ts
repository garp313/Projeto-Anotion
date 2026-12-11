// OAuth do conector MCP (Claude, Claude Duet, Claude Code) sem tabela nova:
// cliente, código e tokens são envelopes cifrados com TOKEN_ENC_KEY (AES-256-GCM), com tipo e validade dentro.
import { createHash, timingSafeEqual } from "crypto";
import { decrypt, encrypt, key } from "@/lib/google/tokens";

export const SCOPE = "leitura";
export const WRITE_SCOPE = "escrita";
export const SCOPES = [SCOPE, WRITE_SCOPE];
/** Escopo concedido: leitura sempre; escrita só se a pessoa marcou na tela de permissão. */
export const scopeOf = (write: boolean) => (write ? `${SCOPE} ${WRITE_SCOPE}` : SCOPE);
export const canWrite = (scope: unknown) => typeof scope === "string" && scope.split(" ").includes(WRITE_SCOPE);
export const CODE_TTL = 5 * 60;
/** O refresh do conector vale 90 dias; depois disso o Claude pede o login de novo. */
export const REFRESH_TTL = 90 * 24 * 3600;

type Kind = "client" | "code" | "at" | "rt" | "consent";
const PREFIX: Record<Kind, string> = { client: "ncc_", code: "nco_", at: "nca_", rt: "ncr_", consent: "ncs_" };

const b64u = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const unb64u = (s: string) => Buffer.from(s, "base64url").toString("utf8");
const now = () => Math.floor(Date.now() / 1000);

export const oauthReady = () => Boolean(key());

/** Fecha um envelope de um tipo; `ttl` em segundos (0 = sem validade). */
export function seal(kind: Kind, data: Record<string, unknown>, ttl: number) {
  const k = key();
  if (!k) throw new Error("TOKEN_ENC_KEY ausente");
  const body = JSON.stringify({ ...data, k: kind, ...(ttl ? { exp: now() + ttl } : {}) });
  return PREFIX[kind] + b64u(encrypt(body, k));
}

/** Abre um envelope; devolve null se for de outro tipo, adulterado ou vencido. */
export function open<T = Record<string, any>>(kind: Kind, token: unknown): (T & { exp?: number }) | null {
  const k = key();
  if (!k || typeof token !== "string" || !token.startsWith(PREFIX[kind]) || token.length > 8000) return null;
  try {
    const v = JSON.parse(decrypt(unb64u(token.slice(PREFIX[kind].length)), k));
    if (v?.k !== kind) return null;
    if (typeof v.exp === "number" && v.exp < now()) return null;
    return v;
  } catch { return null; }
}

/**
 * Para onde o login pode voltar: só https, ou http na própria máquina (Claude Code e app de desktop).
 * Nada de fragmento (#) nem credenciais na URL.
 */
export function validRedirect(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 500) return false;
  try {
    const u = new URL(uri);
    if (u.hash || u.username || u.password) return false;
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch { return false; }
}

export type Client = { name: string; redirect_uris: string[] };

/** Registro dinâmico (RFC 7591): o client_id é o próprio cadastro cifrado. */
export function registerClient(name: unknown, uris: unknown): { client_id: string } & Client | { error: string } {
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(validRedirect)) return { error: "redirect_uris inválidas" };
  const clean = typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : "Cliente MCP";
  const client: Client = { name: clean, redirect_uris: uris };
  return { client_id: seal("client", client, 0), ...client };
}

export const clientOf = (clientId: unknown) => open<Client>("client", clientId);

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/** O endereço de volta precisa ser um dos cadastrados. Na própria máquina a porta pode variar (RFC 8252). */
export function redirectAllowed(c: Client, uri: unknown): uri is string {
  if (!validRedirect(uri)) return false;
  if (c.redirect_uris.includes(uri)) return true;
  const u = new URL(uri);
  if (!LOOPBACK.includes(u.hostname)) return false;
  return c.redirect_uris.some((r) => {
    const v = new URL(r);
    return LOOPBACK.includes(v.hostname) && v.hostname === u.hostname && v.pathname === u.pathname && v.protocol === u.protocol;
  });
}

/** Nome amigável para a tela de permissão: o Claude é reconhecido pelo endereço de volta, não pelo nome enviado. */
export function clientLabel(c: Client, redirectUri: string) {
  const host = new URL(redirectUri).hostname;
  if (["claude.ai", "claude.com"].some((d) => host === d || host.endsWith(`.${d}`))) return { label: "Claude", trusted: true, host };
  if (["localhost", "127.0.0.1", "[::1]"].includes(host)) return { label: `${c.name} (neste computador)`, trusted: false, host };
  return { label: c.name, trusted: false, host };
}

/** PKCE S256: base64url(sha256(verifier)) precisa bater com o challenge do início. */
export function pkceOk(verifier: unknown, challenge: string) {
  if (typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const validChallenge = (c: unknown, method: unknown): c is string =>
  method === "S256" && typeof c === "string" && /^[A-Za-z0-9_-]{43}$/.test(c);
