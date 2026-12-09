// Dashboard livre da visão "Gráficos": o que cada gráfico mostra e como os números são calculados.
// Puro: a tela só desenha o resultado.
import type { ColumnSchema, DatabaseRow, Filter } from "@/components/database/types";
import { applyView, asDate, displayText, formatNumber, rawValue, relatedLabel, type Ctx } from "@/components/database/values";
import { dueColumn, isDone } from "@/lib/automations";
import { isOverdue, monday, type ChartConfig as LegacyChart } from "@/lib/charts";
import { autoPlace, type Box } from "@/lib/dashboardLayout";

export type ChartType = "bar" | "column" | "line" | "donut" | "number" | "table" | "overdue_weeks" | "status_time" | "on_time";
export type MeasureFn = "count" | "sum" | "avg" | "min" | "max";
export type Bucket = "day" | "week" | "month";
/** Recorte fixo antes dos filtros: só abertas, só concluídas ou só atrasadas. */
export type Only = "open" | "done" | "overdue";

export type DashChart = {
  id: string;
  type: ChartType;
  title?: string;
  /** Coluna do eixo; "__created" é a data de criação e "__done" separa em aberto e concluídas. */
  x?: string;
  bucket?: Bucket;
  measure?: { fn: MeasureFn; col?: string };
  /** "Dividir por": uma série por valor desta coluna. */
  series?: string;
  stacked?: boolean;
  only?: Only;
  filters?: Filter[];
  filterMode?: "and" | "or";
  sort?: "auto" | "value" | "label";
  limit?: number;
  /** Índice da paleta (acompanha o tema) ou cor livre "#rrggbb". */
  color?: ChartColor;
  /** Cor de cada série (chave da série) ou, na rosca, de cada fatia (chave da categoria). */
  colors?: Record<string, ChartColor>;
  labels?: boolean;
  /** Cartão de número: mostra "x% do total". */
  pct?: boolean;
  layout?: Box;
};

export type ChartColor = number | string;
export const HEX = /^#[0-9a-f]{6}$/i;

/** Aceita "#abc", "abc", "#aabbcc" ou "aabbcc"; devolve "#aabbcc" em minúsculas ou null. */
export function normalizeHex(v: string): string | null {
  let h = v.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(h)) h = h.split("").map((c) => c + c).join("");
  return /^[0-9a-f]{6}$/.test(h) ? `#${h}` : null;
}

/** Contraste WCAG entre duas cores "#rrggbb" (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

export const CREATED = "__created";
export const DONE = "__done";
export const EMPTY = "Sem valor";
export const OTHERS = "Outros";
export const PALETTE_SIZE = 6;
export const READY: ChartType[] = ["overdue_weeks", "status_time", "on_time"];
const DATE_TYPES = ["date", "created_time", "last_edited_time"];
const NUMERIC_TYPES = ["number", "formula", "rollup", "unique_id"];

export const TYPE_LABEL: Record<ChartType, string> = {
  bar: "Barras", column: "Colunas", line: "Linha", donut: "Rosca", number: "Número", table: "Tabela",
  overdue_weeks: "Atrasadas por semana", status_time: "Tempo em cada status", on_time: "No prazo",
};
export const FN_LABEL: Record<MeasureFn, string> = { count: "Contagem", sum: "Soma", avg: "Média", min: "Mínimo", max: "Máximo" };
export const BUCKET_LABEL: Record<Bucket, string> = { day: "Dia", week: "Semana", month: "Mês" };
export const ONLY_LABEL: Record<Only, string> = { open: "Só em aberto", done: "Só concluídas", overdue: "Só atrasadas" };

/** Colunas que servem de eixo ou de série. */
export function axisColumns(schema: ColumnSchema[]) {
  return schema.filter((c) => !["files", "checklist"].includes(c.type));
}
/** Colunas que dá para somar ou tirar média. */
export function numericColumns(schema: ColumnSchema[]) {
  return schema.filter((c) => NUMERIC_TYPES.includes(c.type));
}
export const isDateAxis = (schema: ColumnSchema[], x?: string) =>
  x === CREATED || DATE_TYPES.includes(schema.find((c) => c.id === x)?.type ?? "");

export function axisName(schema: ColumnSchema[], key?: string) {
  if (key === CREATED) return "Data de criação";
  if (key === DONE) return "Situação";
  return schema.find((c) => c.id === key)?.name ?? "coluna";
}

export function chartName(c: DashChart, schema: ColumnSchema[]) {
  if (c.title?.trim()) return c.title.trim();
  if (c.type === "overdue_weeks") return "Atrasadas por semana do prazo";
  if (c.type === "status_time") return "Tempo médio em cada status";
  if (c.type === "on_time") return "No prazo";
  const m = c.measure ?? { fn: "count" };
  const what = m.fn === "count" ? "Contagem" : `${FN_LABEL[m.fn]} de ${axisName(schema, m.col)}`;
  if (c.type === "number") return c.only ? `${what} (${ONLY_LABEL[c.only].toLowerCase()})` : what;
  return `${what} por ${axisName(schema, c.x).toLowerCase()}`;
}

// ---------------------------------------------------------------- categorias

const pad = (n: number) => String(n).padStart(2, "0");
const localIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Dia (aaaa-mm-dd) de uma data simples, de um carimbo de hora ou de um Date de fórmula. */
function dayOf(v: any): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : localIso(v);
  if (typeof v === "string") return v.length <= 10 ? v.slice(0, 10) : (Number.isNaN(Date.parse(v)) ? null : localIso(new Date(v)));
  const d = asDate(v);
  return d ? dayOf(d.start) : null;
}
const bucketKey = (day: string, b: Bucket) => (b === "day" ? day : b === "week" ? monday(day) : day.slice(0, 7));
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export function bucketLabel(key: string, b: Bucket) {
  if (b === "month") return `${MONTHS[+key.slice(5, 7) - 1]}/${key.slice(2, 4)}`;
  return `${key.slice(8, 10)}/${key.slice(5, 7)}`;
}
const DAY = 86_400_000;
const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +(d.slice(8, 10) || 1));
const isoUtc = (t: number) => new Date(t).toISOString().slice(0, 10);
const MAX_STEPS: Record<Bucket, number> = { day: 92, week: 104, month: 60 };

/** Todas as chaves entre a primeira e a última, sem buracos (as mais recentes, se forem muitas). */
function fillKeys(keys: string[], b: Bucket): string[] {
  if (!keys.length) return [];
  const sorted = [...keys].sort();
  const first = sorted[0], last = sorted[sorted.length - 1];
  const out: string[] = [];
  if (b === "month") {
    let y = +first.slice(0, 4), m = +first.slice(5, 7);
    for (;;) { const k = `${y}-${pad(m)}`; out.push(k); if (k >= last) break; m++; if (m > 12) { m = 1; y++; } }
  } else {
    const step = b === "week" ? 7 * DAY : DAY;
    for (let t = utc(first); t <= utc(last); t += step) out.push(isoUtc(t));
  }
  return out.slice(-MAX_STEPS[b]);
}

type Axis = { key: string; col?: ColumnSchema; bucket: Bucket; date: boolean };
function axisOf(schema: ColumnSchema[], key: string | undefined, bucket?: Bucket): Axis | null {
  if (!key) return null;
  if (key === CREATED) return { key, bucket: bucket ?? "week", date: true };
  if (key === DONE) return { key, bucket: "day", date: false };
  const col = schema.find((c) => c.id === key);
  if (!col) return null;
  return { key, col, bucket: bucket ?? "month", date: DATE_TYPES.includes(col.type) };
}

/** Chaves (e rótulos) de uma linha num eixo. Pessoa e multi-seleção contam para cada valor. */
function keysOf(axis: Axis, row: DatabaseRow, ctx: Ctx): { key: string; label: string }[] {
  if (axis.key === CREATED) {
    const d = dayOf(row.created_at);
    return d ? [{ key: bucketKey(d, axis.bucket), label: "" }] : [{ key: EMPTY, label: EMPTY }];
  }
  if (axis.key === DONE) {
    const done = isDone(ctx.schema, row.row_properties);
    return [{ key: done ? "done" : "open", label: done ? "Concluídas" : "Em aberto" }];
  }
  const col = axis.col!;
  const v = rawValue(col, row, ctx);
  const one = (label: string) => [{ key: label || EMPTY, label: label || EMPTY }];
  if (axis.date || v instanceof Date) {
    const d = dayOf(v);
    return d ? [{ key: bucketKey(d, axis.bucket), label: "" }] : one("");
  }
  if (v && typeof v === "object" && "__error" in v) return one("");
  switch (col.type) {
    case "status": case "select": {
      const o = col.options?.find((x) => x.id === v);
      return o ? [{ key: o.id, label: o.value }] : one("");
    }
    case "multi_select": {
      const out = (Array.isArray(v) ? v : []).map((id: string) => col.options?.find((x) => x.id === id)).filter(Boolean)
        .map((o) => ({ key: o!.id, label: o!.value }));
      return out.length ? dedupe(out) : one("");
    }
    case "person": {
      const out = (Array.isArray(v) ? v : []).map((p: any) => String(p?.name ?? "").trim()).filter(Boolean).map((n: string) => ({ key: n, label: n }));
      return out.length ? dedupe(out) : one("");
    }
    case "checkbox": return [{ key: v ? "Sim" : "Não", label: v ? "Sim" : "Não" }];
    case "relation": {
      const db = col.relationDatabaseId ? ctx.related[col.relationDatabaseId] : undefined;
      const out = (Array.isArray(v) ? v : []).map((id: string) => {
        const r = db?.rows.find((x) => x.id === id);
        const label = r ? relatedLabel(col, r, ctx) : "Sem título";
        return { key: label, label };
      });
      return out.length ? dedupe(out) : one("");
    }
    default: return one(displayText(col, v, ctx).trim());
  }
}
function dedupe(xs: { key: string; label: string }[]) {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true)));
}

/** Ordem natural: opções de status/seleção, Sim/Não, Em aberto/Concluídas. */
function naturalOrder(axis: Axis): string[] | null {
  if (axis.key === DONE) return ["open", "done"];
  if (axis.col && (axis.col.type === "status" || axis.col.type === "select" || axis.col.type === "multi_select")) return (axis.col.options ?? []).map((o) => o.id);
  if (axis.col?.type === "checkbox") return ["Sim", "Não"];
  return null;
}

// ---------------------------------------------------------------- medidas

export function numberOf(v: any): number | null {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  if (typeof v === "object") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

type Acc = { n: number; rows: number; sum: number; min: number; max: number };
const newAcc = (): Acc => ({ n: 0, rows: 0, sum: 0, min: Infinity, max: -Infinity });
function add(acc: Acc, v: number | null) {
  acc.rows++;
  if (v === null) return;
  acc.n++; acc.sum += v; acc.min = Math.min(acc.min, v); acc.max = Math.max(acc.max, v);
}
function merge(a: Acc, b: Acc): Acc {
  return { n: a.n + b.n, rows: a.rows + b.rows, sum: a.sum + b.sum, min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) };
}
function result(acc: Acc | undefined, fn: MeasureFn): number {
  if (!acc) return 0;
  switch (fn) {
    case "count": return acc.rows;
    case "sum": return acc.sum;
    case "avg": return acc.n ? acc.sum / acc.n : 0;
    case "min": return acc.n ? acc.min : 0;
    case "max": return acc.n ? acc.max : 0;
  }
}

/** Linhas que entram no gráfico: recorte fixo e filtros próprios, depois dos filtros da visão. */
export function chartRows(rows: DatabaseRow[], c: Pick<DashChart, "only" | "filters" | "filterMode">, ctx: Ctx, today: string) {
  let out = rows;
  if (c.only === "open") out = out.filter((r) => !isDone(ctx.schema, r.row_properties));
  if (c.only === "done") out = out.filter((r) => isDone(ctx.schema, r.row_properties));
  if (c.only === "overdue") out = out.filter((r) => isOverdue(ctx.schema, r, today));
  if (c.filters?.length) out = applyView(out, { filters: c.filters, filterMode: c.filterMode ?? "and", sorts: [] }, ctx);
  return out;
}

function measureCol(c: DashChart, ctx: Ctx) {
  const m = c.measure ?? { fn: "count" as const };
  const col = m.fn === "count" ? undefined : ctx.schema.find((x) => x.id === m.col);
  return { fn: col || m.fn === "count" ? m.fn : ("count" as MeasureFn), col };
}

/** Valor de um cartão de número. */
export function measureOf(rows: DatabaseRow[], c: DashChart, ctx: Ctx) {
  const { fn, col } = measureCol(c, ctx);
  const acc = newAcc();
  for (const r of rows) add(acc, col ? numberOf(rawValue(col, r, ctx)) : 1);
  return result(acc, fn);
}

/** Texto de um valor medido: usa o formato da coluna (moeda, %) quando há. */
export function formatMeasure(v: number, c: DashChart, schema: ColumnSchema[]) {
  const m = c.measure ?? { fn: "count" };
  const col = m.fn === "count" ? undefined : schema.find((x) => x.id === m.col);
  const n = Math.round(v * 100) / 100;
  if (col?.type === "number" && col.numberFormat && col.numberFormat !== "number") return formatNumber(n, col.numberFormat);
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

export type Category = { key: string; label: string };
export type Series = { key: string; name: string; values: number[] };
export type Aggregated = { categories: Category[]; series: Series[] };

const DEFAULT_LIMIT = 12;
const DONUT_LIMIT = 6;
const SERIES_LIMIT = PALETTE_SIZE;

/**
 * Agrupa as linhas pelo eixo (e pela série, se houver) e aplica a medida.
 * Datas viram dia, semana ou mês em ordem e sem buracos; o resto respeita a ordem natural
 * ou vai do maior para o menor, com "Outros" depois do limite.
 */
export function aggregate(rows: DatabaseRow[], c: DashChart, ctx: Ctx): Aggregated {
  const axis = axisOf(ctx.schema, c.x, c.bucket);
  const { fn, col: mcol } = measureCol(c, ctx);
  const sAxis = c.type === "donut" ? null : axisOf(ctx.schema, c.series, "month");
  if (!axis) return { categories: [], series: [] };

  const cells = new Map<string, Map<string, Acc>>(); // categoria -> série -> acumulador
  const catLabel = new Map<string, string>();
  const serLabel = new Map<string, string>();
  for (const r of rows) {
    const v = mcol ? numberOf(rawValue(mcol, r, ctx)) : 1;
    const cats = keysOf(axis, r, ctx);
    const sers = sAxis ? keysOf(sAxis, r, ctx) : [{ key: "_", label: "" }];
    for (const k of cats) {
      catLabel.set(k.key, k.label);
      const row = cells.get(k.key) ?? new Map<string, Acc>();
      for (const s of sers) {
        serLabel.set(s.key, s.label);
        const acc = row.get(s.key) ?? newAcc();
        add(acc, v);
        row.set(s.key, acc);
      }
      cells.set(k.key, row);
    }
  }

  const totalAcc = (m: Map<string, Acc> | undefined) => [...(m?.values() ?? [])].reduce(merge, newAcc());
  const catValue = (k: string) => result(totalAcc(cells.get(k)), fn);
  const additive = fn === "count" || fn === "sum";

  // Categorias
  let catKeys: string[];
  if (axis.date) {
    const dated = [...cells.keys()].filter((k) => k !== EMPTY);
    catKeys = fillKeys(dated, axis.bucket);
    for (const k of catKeys) catLabel.set(k, bucketLabel(k, axis.bucket));
    if (cells.has(EMPTY)) catKeys.push(EMPTY);
    if (c.sort === "value") catKeys.sort((a, b) => catValue(b) - catValue(a));
  } else {
    catKeys = orderKeys([...cells.keys()], axis, c.sort ?? "auto", catValue, (k) => catLabel.get(k) ?? k);
  }
  const limit = axis.date ? Infinity : Math.max(1, c.limit ?? (c.type === "donut" ? DONUT_LIMIT : DEFAULT_LIMIT));
  let others: string[] = [];
  if (catKeys.length > limit) {
    others = catKeys.slice(additive ? limit - 1 : limit);
    catKeys = catKeys.slice(0, additive ? limit - 1 : limit);
  }

  // Séries
  let serKeys = ["_"];
  if (sAxis) {
    const all = new Map<string, Acc>();
    for (const row of cells.values()) for (const [s, acc] of row) all.set(s, merge(all.get(s) ?? newAcc(), acc));
    serKeys = orderKeys([...all.keys()], sAxis, sAxis.date ? "label" : "auto", (s) => result(all.get(s), fn), (k) => serLabel.get(k) ?? k);
    if (sAxis.date) for (const k of serKeys) if (k !== EMPTY) serLabel.set(k, bucketLabel(k, sAxis.bucket));
  }
  let serOthers: string[] = [];
  if (serKeys.length > SERIES_LIMIT) {
    serOthers = serKeys.slice(additive ? SERIES_LIMIT - 1 : SERIES_LIMIT);
    serKeys = serKeys.slice(0, additive ? SERIES_LIMIT - 1 : SERIES_LIMIT);
  }

  const cellOf = (cat: string, ser: string) => cells.get(cat)?.get(ser);
  const sumOf = (cats: string[], sers: string[]) => {
    let acc: Acc | undefined;
    for (const k of cats) for (const s of sers) { const a = cellOf(k, s); if (a) acc = merge(acc ?? newAcc(), a); }
    return result(acc, fn);
  };
  const categories: Category[] = catKeys.map((k) => ({ key: k, label: catLabel.get(k) || k }));
  if (others.length && additive) categories.push({ key: OTHERS, label: OTHERS });
  const catGroups = categories.map((cat) => (cat.key === OTHERS ? others : [cat.key]));
  const series: Series[] = serKeys.map((s) => ({
    key: s, name: sAxis ? serLabel.get(s) || s : FN_LABEL[fn],
    values: catGroups.map((g) => sumOf(g, [s])),
  }));
  if (serOthers.length && additive) series.push({ key: OTHERS, name: OTHERS, values: catGroups.map((g) => sumOf(g, serOthers)) });
  return { categories, series };
}

function orderKeys(keys: string[], axis: Axis, sort: "auto" | "value" | "label", value: (k: string) => number, label: (k: string) => string) {
  const empty = (k: string) => Number(k === EMPTY);
  const natural = naturalOrder(axis);
  if (sort === "auto" && natural) {
    const idx = (k: string) => { const i = natural.indexOf(k); return i < 0 ? natural.length + empty(k) : i; };
    return [...keys].sort((a, b) => idx(a) - idx(b));
  }
  if (sort === "label" || (sort === "auto" && axis.col && NUMERIC_TYPES.includes(axis.col.type))) {
    return [...keys].sort((a, b) => empty(a) - empty(b) || label(a).localeCompare(label(b), "pt-BR", { numeric: true }));
  }
  return [...keys].sort((a, b) => value(b) - value(a) || empty(a) - empty(b) || label(a).localeCompare(label(b), "pt-BR"));
}

/** A linha cai nesta categoria do eixo? Usado pelo clique que filtra os outros gráficos. */
export function inCategory(row: DatabaseRow, x: string, bucket: Bucket | undefined, key: string, ctx: Ctx) {
  const axis = axisOf(ctx.schema, x, bucket);
  return axis ? keysOf(axis, row, ctx).some((k) => k.key === key) : true;
}

// ---------------------------------------------------------------- padrão e formatos antigos

const NUMBER_SIZE = { w: 3, h: 2 };
const CHART_SIZE = { w: 6, h: 4 };
export const defaultSize = (t: ChartType) => (t === "number" || t === "on_time" ? NUMBER_SIZE : CHART_SIZE);

/** Os cartões que ficavam fixos no topo: total, em aberto, concluídas, atrasadas e no prazo. */
function numberCards(schema: ColumnSchema[]): DashChart[] {
  const hasDue = Boolean(dueColumn(schema));
  const hasStatus = schema.some((c) => c.type === "status");
  const cards: DashChart[] = [
    { id: "n_total", type: "number", title: "Total" },
    { id: "n_open", type: "number", title: "Em aberto", only: "open" },
    { id: "n_done", type: "number", title: "Concluídas", only: "done", pct: true },
    ...(hasDue ? [{ id: "n_overdue", type: "number" as const, title: "Atrasadas", only: "overdue" as const }] : []),
    ...(hasDue && hasStatus ? [{ id: "n_ontime", type: "on_time" as const }] : []),
  ];
  // Larguras que somam 12 numa linha só.
  const widths = cards.length === 5 ? [3, 2, 2, 2, 3] : cards.length === 4 ? [3, 3, 3, 3] : [4, 4, 4];
  return cards.map((c, i) => ({ ...c, layout: { x: widths.slice(0, i).reduce((a, b) => a + b, 0), y: 0, w: widths[i], h: 2 } }));
}

function fromLegacy(c: LegacyChart, schema: ColumnSchema[]): DashChart | null {
  if (c.kind === "overdue_weeks") return { id: c.id, type: "overdue_weeks" };
  if (c.kind === "status_time") return { id: c.id, type: "status_time" };
  if (c.kind === "created_weeks") return { id: c.id, type: "column", title: "Criadas por semana", x: CREATED, bucket: "week" };
  const col = schema.find((x) => x.id === c.col);
  return { id: c.id, type: "bar", x: c.col, ...(col && col.type !== "status" ? { series: DONE, stacked: true } : {}), title: `Por ${(col?.name ?? "coluna").toLowerCase()}` };
}

/** Gráficos iniciais quando a visão ainda não foi montada: os cartões e os gráficos de antes. */
export function defaultDashboard(schema: ColumnSchema[]): DashChart[] {
  const status = schema.find((c) => c.type === "status") ?? schema.find((c) => c.type === "select");
  const person = schema.find((c) => c.type === "person");
  const legacy: LegacyChart[] = [
    ...(status ? [{ id: "c_status", kind: "group" as const, col: status.id }] : []),
    ...(person ? [{ id: "c_person", kind: "group" as const, col: person.id }] : []),
    ...(dueColumn(schema) ? [{ id: "c_overdue", kind: "overdue_weeks" as const }] : []),
    ...(schema.some((c) => c.type === "status") ? [{ id: "c_time", kind: "status_time" as const }] : []),
  ];
  return autoPlace([...numberCards(schema), ...legacy.map((c) => fromLegacy(c, schema)!)], defaultSize);
}

/**
 * Lê o que estiver salvo: nada (padrão), o formato antigo ({kind}) ou o novo ({type}).
 * O formato antigo ganha os cartões que antes ficavam fixos no topo.
 */
export function normalizeCharts(saved: any[] | undefined, schema: ColumnSchema[]): DashChart[] {
  if (!saved) return defaultDashboard(schema);
  const legacy = saved.some((c) => c && "kind" in c && !("type" in c));
  const list = saved.map((c) => ("type" in c ? (c as DashChart) : fromLegacy(c as LegacyChart, schema))).filter(Boolean) as DashChart[];
  if (!legacy) return autoPlace(list, defaultSize);
  const cards = numberCards(schema);
  return autoPlace([...cards, ...list.map((c) => ({ ...c, layout: undefined }))], defaultSize);
}
