// Ajustes para incorporar sites no bloco "Incorporar". Puro: testável.

/** Relatórios do Power BI e do Microsoft Fabric. */
export const isPowerBi = (u: URL) => /(^|\.)(powerbi\.com|fabric\.microsoft\.com)$/i.test(u.hostname);

/**
 * O link da barra do navegador (".../groups/<ws>/reports/<id>/<página>") não pode ser incorporado:
 * a Microsoft bloqueia. Vira o link de incorporação segura, que pede o login da empresa e respeita
 * quem tem acesso ao relatório. Links que já são de incorporação passam como estão.
 */
export function toPowerBiEmbed(u: URL): URL {
  if (!isPowerBi(u) || /\/(reportEmbed|view)$/i.test(u.pathname)) return u;
  const m = /\/groups\/([^/]+)\/(?:apps\/([^/]+)\/)?reports\/([0-9a-f-]{36})(?:\/([^/?#]+))?/i.exec(u.pathname);
  if (!m) return u;
  const [, group, app, report, section] = m;
  const out = new URL("https://app.powerbi.com/reportEmbed");
  out.searchParams.set("reportId", report);
  if (app) out.searchParams.set("appId", app);
  else if (group.toLowerCase() !== "me") out.searchParams.set("groupId", group);
  out.searchParams.set("autoAuth", "true");
  const tenant = u.searchParams.get("ctid");
  if (tenant) out.searchParams.set("ctid", tenant);
  // Abre na página que estava aberta quando o link foi copiado.
  if (section && !/^ReportSection$/i.test(section)) out.searchParams.set("pageName", section);
  return out;
}

/**
 * Permissões do quadro. O Power BI abre o login da Microsoft numa janela própria, que precisa sair
 * das restrições do quadro; para os demais sites a janela continua restrita.
 */
export function sandboxFor(u: URL) {
  const base = "allow-scripts allow-same-origin allow-popups allow-forms";
  return isPowerBi(u) ? `${base} allow-popups-to-escape-sandbox allow-storage-access-by-user-activation` : base;
}
