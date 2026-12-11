import { createHash, randomBytes } from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { checkRequest } from "@/lib/mcp/authorize";
import { clientLabel, clientOf, open, pkceOk, redirectAllowed, registerClient, seal, validRedirect } from "@/lib/mcp/oauth";
import { handle, toolList } from "@/lib/mcp/server";
import { canWrite, scopeOf } from "@/lib/mcp/oauth";

beforeAll(() => { process.env.TOKEN_ENC_KEY = randomBytes(32).toString("base64"); });

const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const verifier = "v".repeat(50);
const challenge = createHash("sha256").update(verifier).digest("base64url");

describe("envelopes", () => {
  it("abre só o tipo certo, sem adulteração e dentro da validade", () => {
    const t = seal("at", { a: "jwt" }, 60);
    expect(open("at", t)?.a).toBe("jwt");
    expect(open("rt", t)).toBeNull();
    const mid = Math.floor(t.length / 2);
    expect(open("at", t.slice(0, mid) + (t[mid] === "A" ? "B" : "A") + t.slice(mid + 1))).toBeNull();
    expect(open("at", seal("at", { a: 1 }, -10))).toBeNull();
    expect(open("at", "qualquer")).toBeNull();
  });
});

describe("cliente e retorno", () => {
  it("valida endereços de volta", () => {
    expect(validRedirect(CLAUDE)).toBe(true);
    expect(validRedirect("http://localhost:3333/cb")).toBe(true);
    expect(validRedirect("http://evil.com/cb")).toBe(false);
    expect(validRedirect("https://x.com/cb#frag")).toBe(false);
    expect(validRedirect("javascript:alert(1)")).toBe(false);
  });
  it("registro sem tabela e porta livre só na própria máquina", () => {
    const r = registerClient("Claude", [CLAUDE, "http://127.0.0.1:5000/callback"]);
    if ("error" in r) throw new Error(r.error);
    const c = clientOf(r.client_id)!;
    expect(c.redirect_uris).toHaveLength(2);
    expect(redirectAllowed(c, CLAUDE)).toBe(true);
    expect(redirectAllowed(c, "http://127.0.0.1:6123/callback")).toBe(true);
    expect(redirectAllowed(c, "http://127.0.0.1:6123/outro")).toBe(false);
    expect(redirectAllowed(c, "https://claude.ai/outro")).toBe(false);
    expect("error" in registerClient("x", ["http://evil.com"])).toBe(true);
  });
  it("reconhece o Claude pelo endereço, não pelo nome", () => {
    expect(clientLabel({ name: "Qualquer", redirect_uris: [] }, CLAUDE)).toMatchObject({ label: "Claude", trusted: true });
    expect(clientLabel({ name: "Claude", redirect_uris: [] }, "https://evil.com/cb")).toMatchObject({ trusted: false, host: "evil.com" });
  });
  it("PKCE S256", () => {
    expect(pkceOk(verifier, challenge)).toBe(true);
    expect(pkceOk("w".repeat(50), challenge)).toBe(false);
    expect(pkceOk("curto", challenge)).toBe(false);
  });
});

describe("pedido de autorização", () => {
  const reg = () => { const r = registerClient("Claude", [CLAUDE]); if ("error" in r) throw new Error(); return r.client_id; };
  const base = () => ({ response_type: "code", client_id: reg(), redirect_uri: CLAUDE, code_challenge: challenge, code_challenge_method: "S256", state: "abc" });
  it("aceita o pedido do Claude", () => {
    const r = checkRequest(base(), "https://app.test");
    expect(r.ok).toBe(true);
  });
  it("cliente ou retorno inválidos não redirecionam", () => {
    expect(checkRequest({ ...base(), client_id: "x" }, "https://app.test")).toMatchObject({ ok: false, fatal: true });
    expect(checkRequest({ ...base(), redirect_uri: "https://evil.com/cb" }, "https://app.test")).toMatchObject({ ok: false, fatal: true });
  });
  it("sem PKCE volta com erro e o state", () => {
    const r = checkRequest({ ...base(), code_challenge_method: "plain" }, "https://app.test");
    expect(r).toMatchObject({ ok: false, fatal: false });
    if (!r.ok && !r.fatal) {
      const u = new URL(r.redirect);
      expect(u.searchParams.get("error")).toBe("invalid_request");
      expect(u.searchParams.get("state")).toBe("abc");
      expect(u.searchParams.get("iss")).toBe("https://app.test");
    }
  });
});

describe("servidor MCP", () => {
  const sb = {} as any;
  const ro = { write: false, origin: "https://app.test" };
  it("initialize negocia a versão e lista só leitura", async () => {
    const r: any = await handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, sb, ro);
    expect(r.result.protocolVersion).toBe("2025-06-18");
    expect(r.result.capabilities.tools).toBeTruthy();
    const names = toolList().map((t) => t.name);
    expect(names).toEqual(["buscar", "ler_pagina", "listar_linhas", "listar_membros"]);
    expect(toolList().every((t) => t.annotations.readOnlyHint)).toBe(true);
  });
  it("recusa ferramentas de escrita e métodos desconhecidos", async () => {
    const w: any = await handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "editar_linhas", arguments: {} } }, sb, ro);
    expect(w.error.code).toBe(-32602);
    const m: any = await handle({ jsonrpc: "2.0", id: 3, method: "foo" }, sb, ro);
    expect(m.error.code).toBe(-32601);
  });
  it("escrita só com o escopo liberado", async () => {
    expect(toolList(true).map((t) => t.name)).toEqual(["buscar", "ler_pagina", "listar_linhas", "listar_membros", "adicionar_linhas", "editar_linhas", "criar_pagina", "escrever_na_pagina"]);
    expect(toolList(true).find((t) => t.name === "editar_linhas")!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(toolList(true).find((t) => t.name === "adicionar_linhas")!.annotations.destructiveHint).toBe(false);
    expect(toolList(true).some((t) => /confirmação de quem usa/.test(t.description))).toBe(false);
    expect(toolList(true).map((t) => t.name)).not.toContain("criar_banco");
    const r: any = await handle({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "adicionar_linhas", arguments: {} } }, sb, ro);
    expect(r.error.message).toMatch(/só de leitura/);
    const w: any = await handle({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "criar_banco", arguments: {} } }, sb, { ...ro, write: true });
    expect(w.error.code).toBe(-32602);
  });
  it("escopos", () => {
    expect(scopeOf(false)).toBe("leitura");
    expect(canWrite(scopeOf(true))).toBe(true);
    expect(canWrite(undefined)).toBe(false);
    expect(canWrite("leitura")).toBe(false);
  });
  it("notificação não tem resposta", async () => {
    expect(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }, sb, ro)).toBeNull();
  });
});
