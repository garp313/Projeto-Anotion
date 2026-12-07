// Contas da visão Linha do tempo: dias, zoom, faixas sem sobreposição, mover, esticar e desenhar.
// Puro e em dias "AAAA-MM-DD" (UTC), para não depender do fuso nem do horário de verão.

export type Zoom = "week" | "month" | "quarter";
export const DAY_WIDTH: Record<Zoom, number> = { week: 56, month: 36, quarter: 14 };
export const ZOOM_LABEL: Record<Zoom, string> = { week: "Semana", month: "Mês", quarter: "Trimestre" };
/** Dias desenhados de uma vez: no trimestre cabem mais, porque cada dia é estreito. */
export const windowDays = (z: Zoom) => (z === "quarter" ? 240 : 120);

const DAY = 86_400_000;
const parse = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export const addDay = (day: string, n: number) => iso(parse(day.slice(0, 10)) + n * DAY);
/** Quantos dias de `origin` até `day` (negativo se antes). */
export const dayIndex = (origin: string, day: string) => Math.round((parse(day.slice(0, 10)) - parse(origin)) / DAY);
export const weekday = (day: string) => new Date(parse(day)).getUTCDay();
export const isWeekend = (day: string) => [0, 6].includes(weekday(day));

/** Período em dias inteiros. `end` igual ao início quando é um dia só. */
export type Span = { start: string; end: string };

/** Desloca um carimbo de data mantendo a hora, se houver ("2026-03-01T09:00"). */
export const shiftStamp = (stamp: string, n: number) => addDay(stamp, n) + stamp.slice(10);

/** Arrastar o meio: o período anda inteiro. */
export const moveSpan = (s: Span, n: number): Span => ({ start: addDay(s.start, n), end: addDay(s.end, n) });

/** Arrastar uma ponta: estica ou encolhe. O fim nunca fica antes do início, e vice-versa. */
export function resizeSpan(s: Span, edge: "start" | "end", n: number): Span {
  if (edge === "start") {
    const start = addDay(s.start, n);
    return { start: start > s.end ? s.end : start, end: s.end };
  }
  const end = addDay(s.end, n);
  return { start: s.start, end: end < s.start ? s.start : end };
}

/** Desenhar no espaço vazio: do dia em que apertou até o dia em que soltou, em qualquer direção. */
export const drawnSpan = (origin: string, i0: number, i1: number): Span =>
  ({ start: addDay(origin, Math.min(i0, i1)), end: addDay(origin, Math.max(i0, i1)) });

/** Onde a barra aparece na janela de `len` dias, e se está toda antes ou depois dela. */
export function place(origin: string, len: number, s: Span) {
  const a = dayIndex(origin, s.start), b = dayIndex(origin, s.end);
  if (b < 0) return { side: "before" as const };
  if (a >= len) return { side: "after" as const };
  return { side: "in" as const, from: Math.max(a, 0), to: Math.min(b, len - 1), cutStart: a < 0, cutEnd: b >= len };
}

/** Faixas sem sobreposição: períodos que se cruzam vão para linhas diferentes. Ordem estável pelo início. */
export function lanes<T extends { span: Span }>(items: T[]): T[][] {
  const sorted = [...items].sort((x, y) => x.span.start.localeCompare(y.span.start) || x.span.end.localeCompare(y.span.end));
  const out: T[][] = [];
  for (const it of sorted) {
    const lane = out.find((l) => l[l.length - 1].span.end < it.span.start);
    if (lane) lane.push(it); else out.push([it]);
  }
  return out;
}

/** Quantos períodos cobrem cada dia da janela: quantas pessoas estão fora no dia. */
export function coverage(spans: Span[], origin: string, len: number): number[] {
  const out = Array.from({ length: len }, () => 0);
  for (const s of spans) {
    const a = Math.max(dayIndex(origin, s.start), 0), b = Math.min(dayIndex(origin, s.end), len - 1);
    for (let i = a; i <= b; i++) out[i]++;
  }
  return out;
}

/** "01/03 → 30/03" (com o ano quando não é o ano de referência). */
export function spanLabel(s: Span, openEnd = false, year = new Date().getFullYear()) {
  const f = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}${+d.slice(0, 4) !== year ? `/${d.slice(0, 4)}` : ""}`;
  if (openEnd) return `${f(s.start)} → em aberto`;
  return s.start === s.end ? f(s.start) : `${f(s.start)} → ${f(s.end)}`;
}
