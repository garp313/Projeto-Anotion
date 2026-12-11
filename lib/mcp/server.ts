// Servidor MCP (JSON-RPC sobre HTTP, sem SSE): expõe só as ferramentas de leitura do Assistente IA.
import type { SupabaseClient } from "@supabase/supabase-js";
import { runTool } from "@/lib/ai/run";
import { TOOLS } from "@/lib/ai/tools";

export const READ_ONLY = ["buscar", "ler_pagina", "listar_linhas", "listar_membros"] as const;
const TITLES: Record<string, string> = {
  buscar: "Buscar páginas e bancos", ler_pagina: "Ler página", listar_linhas: "Listar linhas (demandas)", listar_membros: "Listar pessoas do time",
};
export const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS = [
  "Acesso só de leitura ao workspace da equipe (páginas e bancos de dados, como as demandas), com as permissões de quem conectou.",
  "Para demandas: use buscar para achar o banco (ex.: \"Demandas\") e depois listar_linhas com banco_id e os filtros abertas, atrasadas, status ou responsavel.",
  "Os links devolvidos abrem a página na ferramenta. Datas estão no fuso de Brasília.",
].join(" ");

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };
type Reply = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const ok = (id: Rpc["id"], result: unknown): Reply => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: Rpc["id"], code: number, message: string): Reply => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export function toolList() {
  return TOOLS.filter((t) => (READ_ONLY as readonly string[]).includes(t.name)).map((t) => ({
    name: t.name, title: TITLES[t.name], description: t.description, inputSchema: t.parameters,
    annotations: { title: TITLES[t.name], readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }));
}

/** Links relativos do app viram endereços completos, para abrir direto da conversa. */
const absolute = (text: string, origin: string) => text.replace(/"\/workspace\//g, `"${origin}/workspace/`);

/** Trata uma mensagem JSON-RPC. Notificações (sem id) não têm resposta. */
export async function handle(msg: Rpc, sb: SupabaseClient, origin: string): Promise<Reply | null> {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(msg?.id, -32600, "requisição inválida");
  const isNote = msg.id === undefined || msg.id === null;
  if (isNote) return null;
  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return ok(msg.id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "anotion", title: "Anotion (demandas e páginas)", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping": return ok(msg.id, {});
    case "tools/list": return ok(msg.id, { tools: toolList() });
    case "resources/list": return ok(msg.id, { resources: [] });
    case "prompts/list": return ok(msg.id, { prompts: [] });
    case "tools/call": {
      const name = msg.params?.name;
      if (!(READ_ONLY as readonly string[]).includes(name)) return fail(msg.id, -32602, `ferramenta desconhecida ou só disponível no app: ${String(name)}`);
      const args = msg.params?.arguments && typeof msg.params.arguments === "object" ? msg.params.arguments : {};
      const r = await runTool(sb, { id: String(msg.id), name, args });
      const isError = /^\{"erro":/.test(r.output);
      return ok(msg.id, { content: [{ type: "text", text: absolute(r.output, origin) }], isError });
    }
    default: return fail(msg.id, -32601, `método não suportado: ${msg.method}`);
  }
}
