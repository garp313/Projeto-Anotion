// Sessão do Supabase só do conector: separada da do navegador, para uma renovar sem derrubar a outra.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

const anon = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

export type SbSession = { access_token: string; refresh_token: string; expires_in: number };

/**
 * Abre uma sessão nova para quem já está logado e autorizou o conector:
 * o servidor gera um link mágico (nada é enviado por e-mail) e o troca na hora por uma sessão.
 */
export async function newSessionFor(email: string, userId: string): Promise<SbSession | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const hash = data?.properties?.hashed_token;
  if (error || !hash) { console.error("mcp generateLink", error?.message); return null; }
  const { data: v, error: e2 } = await anon().auth.verifyOtp({ type: "magiclink", token_hash: hash });
  if (e2 || !v.session) { console.error("mcp verifyOtp", e2?.message); return null; }
  // Segurança extra: a sessão nova tem que ser da mesma pessoa que aprovou.
  if (v.session.user?.id !== userId) { console.error("mcp session de outro usuário"); return null; }
  return { access_token: v.session.access_token, refresh_token: v.session.refresh_token, expires_in: v.session.expires_in ?? 3600 };
}

/** Renova a sessão do conector. Null: sessão revogada (saiu de todos os aparelhos, senha trocada etc.). */
export async function refreshSession(refreshToken: string): Promise<SbSession | null> {
  const { data, error } = await anon().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session) return null;
  return { access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_in: data.session.expires_in ?? 3600 };
}

/** Cliente que age como a pessoa: o RLS decide o que o conector vê, igual ao app. */
export function clientAs(accessToken: string): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}
