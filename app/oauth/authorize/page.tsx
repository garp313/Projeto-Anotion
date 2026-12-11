import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { checkRequest } from "@/lib/mcp/authorize";
import { oauthReady, seal } from "@/lib/mcp/oauth";

export const metadata = { title: "Conectar ao Claude · Anotion" };
export const dynamic = "force-dynamic";

const box = "mx-auto mt-16 max-w-md rounded-xl border border-[var(--n-border)] bg-[var(--n-bg)] p-6 text-[var(--n-text)] shadow-sm";

async function issuer() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Tela de permissão do conector MCP: quem está logado aprova (ou recusa) o acesso de leitura. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  if (!oauthReady()) return <main className={box}><p className="text-sm">O servidor ainda não está configurado para conexões externas (falta TOKEN_ENC_KEY).</p></main>;
  const checked = checkRequest(q, await issuer());
  if (!checked.ok && !checked.fatal) redirect(checked.redirect);
  if (!checked.ok) {
    return (
      <main className={box}>
        <h1 className="mb-2 text-lg font-semibold">Não foi possível conectar</h1>
        <p className="text-sm text-[var(--n-text-muted)]">{checked.message}</p>
      </main>
    );
  }
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) {
    // O middleware já manda para o login; isto cobre sessão vencida entre um passo e outro.
    const qs = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${qs}`)}`);
  }
  const { req, label } = checked;
  const consent = seal("consent", {
    u: user.id, c: req.client_id, ru: req.redirect_uri, ch: req.code_challenge, ...(req.state !== undefined ? { st: req.state } : {}),
  }, 10 * 60);

  return (
    <main className={box}>
      <h1 className="mb-1 text-lg font-semibold">Conectar {label.label} ao Anotion</h1>
      <p className="mb-4 text-sm text-[var(--n-text-muted)]">Você está entrando como <strong className="font-medium text-[var(--n-text)]">{user.email}</strong>.</p>
      {!label.trusted && (
        <p className="mb-4 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
          Este pedido não vem do site do Claude. Ele vai devolver o acesso para <strong>{label.host}</strong>. Só continue se foi você quem iniciou a conexão.
        </p>
      )}
      <p className="mb-2 text-sm">{label.label} poderá <strong>ler</strong>:</p>
      <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-[var(--n-text-muted)]">
        <li>buscar e ler as páginas que você pode ver;</li>
        <li>listar linhas dos bancos de dados, como demandas em aberto e atrasadas;</li>
        <li>ver os nomes e e-mails das pessoas do time.</li>
      </ul>
      <form method="post" action="/api/oauth/authorize">
        <input type="hidden" name="consent" value={consent} />
        <label className="mb-4 flex cursor-pointer items-start gap-2 rounded border border-[var(--n-border)] p-3 text-sm">
          <input type="checkbox" name="write" value="1" defaultChecked={req.wantsWrite} className="mt-0.5" />
          <span>
            <strong className="font-medium">Permitir também criar e editar</strong>
            <span className="mt-1 block text-xs text-[var(--n-text-muted)]">
              Criar demandas, mudar status, responsável, prazo e outros valores, criar páginas e acrescentar texto.
              Nada pode ser apagado, e criar bancos ou colunas continua só no app. As automações dos bancos rodam normalmente.
            </span>
          </span>
        </label>
        <p className="mb-5 text-xs text-[var(--n-text-faint)]">
          O acesso segue as suas permissões no time: o que você não pode ver ou editar, o {label.label} também não pode.
          Vale até você remover o conector no Claude ou sair de todos os aparelhos. Para mudar a escolha, conecte de novo.
        </p>
        <div className="flex justify-end gap-2">
          <button type="submit" name="decision" value="deny" className="rounded border border-[var(--n-border)] px-3 py-1.5 text-sm hover:bg-[var(--n-hover)]">Recusar</button>
          <button type="submit" name="decision" value="allow" className="rounded bg-[var(--n-accent)] px-3 py-1.5 text-sm text-white hover:brightness-95">Permitir acesso</button>
        </div>
      </form>
    </main>
  );
}
