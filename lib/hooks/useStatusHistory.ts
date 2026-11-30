"use client";
import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import type { Change } from "@/lib/sla";

const CHUNK = 100;

/**
 * Mudanças de uma coluna (pelo nome, como o histórico de atividade grava) para várias linhas.
 * Vem do page_activity, que o banco preenche a cada alteração feita por alguém logado.
 */
export function useStatusHistory(rowIds: string[], prop?: string | null) {
  const ids = [...new Set(rowIds)].sort();
  return useQuery({
    queryKey: ["status_history", prop, ids.join(",")],
    enabled: Boolean(prop) && ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const supabase = createClient();
      const out = new Map<string, Change[]>();
      for (let i = 0; i < ids.length; i += CHUNK) {
        const { data, error } = await supabase.from("page_activity").select("page_id,from_text,to_text,created_at")
          .eq("prop", prop!).in("page_id", ids.slice(i, i + CHUNK)).order("created_at");
        if (error) break; // sem a tabela de atividade: o tempo conta como se não houvesse mudanças
        for (const a of data ?? []) {
          if (!ids.includes(a.page_id)) continue;
          const list = out.get(a.page_id) ?? [];
          list.push({ from: a.from_text ?? "", to: a.to_text ?? "", at: a.created_at });
          out.set(a.page_id, list);
        }
      }
      return out;
    },
  });
}
