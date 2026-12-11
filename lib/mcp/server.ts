// Servidor MCP (JSON-RPC sobre HTTP, sem SSE): as ferramentas do Assistente IA, leitura sempre e escrita se a pessoa liberou.
import type { SupabaseClient } from "@supabase/supabase-js";
import { runTool } from "@/lib/ai/run";
import { TOOLS } from "@/lib/ai/tools";

export const READ_ONLY = ["buscar", "ler_pagina", "listar_linhas", "listar_membros"] as const;
/** Escrita liberada: demandas e textos. Nada apaga, e a estrutura dos bancos (criar banco, colunas) fica só no app. */
export const WRITE = ["adicionar_linhas", "editar_linhas", "criar_pagina", "escrever_na_pagina"] as const;

const TITLES: Record<string, string> = {
  buscar: "Buscar páginas e bancos", ler_pagina: "Ler página", listar_linhas: "Listar linhas (demandas)", listar_membros: "Listar pessoas do time",
  adicionar_linhas: "Criar demandas (linhas)", editar_linhas: "Editar demandas (linhas)", criar_pagina: "Criar página", escrever_na_pagina: "Acrescentar texto a uma página",
};
/** Editar troca valores que já existem: o Claude deve confirmar antes. Os outros só acrescentam. */
const DESTRUCTIVE = new Set(["editar_linhas"]);
export const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const READ_TEXT = [
  "Acesso ao workspace da equipe (páginas e bancos de dados, como as demandas), com as permissões de quem conectou.",
  "Para demandas: use buscar para achar o banco (ex.: \"Demandas\") e depois listar_linhas com banco_id e os filtros abertas, atrasadas, status ou responsavel.",
  "Os links devolvidos abrem a página na ferramenta. Datas estão no fuso de Brasília.",
];
const WRITE_TEXT = [
  "Escrita liberada: criar demandas (adicionar_linhas), alterar status, responsável, prazo e outros valores (editar_linhas), criar páginas e acrescentar texto.",
  "Antes de escrever, leia o banco com ler_pagina para usar os nomes exatos das colunas e opções. Confirme com a pessoa antes de alterar várias linhas de uma vez.",
  "Não há como apagar nada por aqui.",
];

export type Ctx = { write: boolean; origin: string; onDated?: (ids: string[]) => Promise<void> };
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };
type Reply = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const ok = (id: Rpc["id"], result: unknown): Reply => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: Rpc["id"], code: number, message: string): Reply => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

const allowed = (write: boolean): readonly string[] => (write ? [...READ_ONLY, ...WRITE] : READ_ONLY);

export function toolList(write = false) {
  const names = allowed(write);
  return names.map((n) => TOOLS.find((t) => t.name === n)!).map((t) => {
    const ro = (READ_ONLY as readonly string[]).includes(t.name);
    return {
      name: t.name, title: TITLES[t.name],
      // No app a IA pede confirmação; aqui quem confirma é o Claude, então a descrição não promete a tela do app.
      description: t.description.replace(/\s*Precisa da confirmação de quem usa\.?/, ""),
      inputSchema: t.parameters,
      annotations: { title: TITLES[t.name], readOnlyHint: ro, destructiveHint: DESTRUCTIVE.has(t.name), idempotentHint: ro, openWorldHint: false },
    };
  });
}

/** Links relativos do app viram endereços completos, para abrir direto da conversa. */
const absolute = (text: string, origin: string) => text.replace(/"\/workspace\//g, `"${origin}/workspace/`);

/** Trata uma mensagem JSON-RPC. Notificações (sem id) não têm resposta. */
export async function handle(msg: Rpc, sb: SupabaseClient, ctx: Ctx): Promise<Reply | null> {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(msg?.id, -32600, "requisição inválida");
  if (msg.id === undefined || msg.id === null) return null;
  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return ok(msg.id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "anotion", title: "Anotion (demandas e páginas)", version: "1.1.0" },
        instructions: [...READ_TEXT, ...(ctx.write ? WRITE_TEXT : ["Conexão só de leitura: para criar ou editar, conecte de novo marcando a opção de escrita."])].join(" "),
      });
    }
    case "ping": return ok(msg.id, {});
    case "tools/list": return ok(msg.id, { tools: toolList(ctx.write) });
    case "resources/list": return ok(msg.id, { resources: [] });
    case "prompts/list": return ok(msg.id, { prompts: [] });
    case "tools/call": {
      const name = msg.params?.name;
      if (!allowed(ctx.write).includes(name)) {
        const hint = (WRITE as readonly string[]).includes(name) ? "esta conexão é só de leitura; conecte de novo marcando a opção de escrita" : "ferramenta desconhecida";
        return fail(msg.id, -32602, `${hint}: ${String(name)}`);
      }
      const args = msg.params?.arguments && typeof msg.params.arguments === "object" ? msg.params.arguments : {};
      const r = await runTool(sb, { id: String(msg.id), name, args });
      // Prazos novos ou alterados vão para a agenda do Google, como quando a IA do app escreve.
      if (r.dated.length && ctx.onDated) await ctx.onDated(r.dated).catch((e) => console.error("mcp agenda", e));
      const isError = /^\{"erro":/.test(r.output);
      return ok(msg.id, { content: [{ type: "text", text: absolute(r.output, ctx.origin) }], isError });
    }
    default: return fail(msg.id, -32601, `método não suportado: ${msg.method}`);
  }
}
