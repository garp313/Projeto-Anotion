// Prazo por prioridade (SLA), tempo em cada status e cronômetro. Puro: tela, IA e testes usam igual.
import type { ColumnSchema, DateValue } from "@/components/database/types";

/** Guardado em row_properties.__sla do banco. */
export type Sla = {
  /** Coluna de prioridade (seleção ou status). */
  col: string;
  /** Coluna de data que recebe o prazo. */
  due: string;
  /** Dias de prazo por opção da prioridade. */
  days: Record<string, number>;
  /** Conta só segunda a sexta. */
  business: boolean;
};

export const slaOf = (db?: { row_properties?: Record<string, any> | null } | null): Sla | null => {
  const s = db?.row_properties?.__sla;
  return s && typeof s.col === "string" && typeof s.due === "string" ? s : null;
};

const DAY = 86_400_000;
const parse = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Soma dias ao dia dado. Em dias úteis, pula sábado e domingo (o prazo nunca cai no fim de semana). */
export function addDays(day: string, n: number, business: boolean): string {
  let t = parse(day);
  if (!business) return iso(t + n * DAY);
  let left = n;
  while (left > 0) {
    t += DAY;
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  while ([0, 6].includes(new Date(t).getUTCDay())) t += DAY;
  return iso(t);
}

const emptyDate = (v: any) => !v || !(v as DateValue).start;

/** Prazo pela prioridade, só quando a linha ainda não tem prazo. `from`: dia em que a demanda entrou. */
export function slaDue(sla: Sla | null, props: Record<string, any>, from: string): DateValue | null {
  if (!sla || !emptyDate(props?.[sla.due])) return null;
  const days = sla.days?.[props?.[sla.col]];
  return typeof days === "number" && days >= 0 ? { start: addDays(from, days, sla.business) } : null;
}

/** Linha nova com o prazo do SLA já preenchido. */
export function withSla(sla: Sla | null, props: Record<string, any>, from: string) {
  const due = slaDue(sla, props, from);
  return due && sla ? { ...props, [sla.due]: due } : props;
}

// ---------------------------------------------------------------- tempo em cada status

/** Uma mudança de status, como o histórico (page_activity) guarda: textos e quando aconteceu. */
export type Change = { from: string; to: string; at: string };
export const NO_STATUS = "Sem status";

/**
 * Quanto tempo a linha ficou em cada status, desde que foi criada até `now`.
 * Antes da primeira mudança registrada, vale o "de" dessa mudança (ou o status atual, sem histórico).
 */
export function statusDurations(createdAt: string, current: string, changes: Change[], now: number): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (label: string, from: number, to: number) => {
    if (to <= from) return;
    const k = label || NO_STATUS;
    out[k] = (out[k] ?? 0) + (to - from);
  };
  const sorted = [...changes].sort((a, b) => a.at.localeCompare(b.at));
  let label = sorted.length ? sorted[0].from : current;
  let since = Date.parse(createdAt);
  for (const c of sorted) {
    const at = Date.parse(c.at);
    add(label, since, at);
    label = c.to;
    since = Math.max(since, at);
  }
  add(sorted.length ? label : current, since, now);
  return out;
}

/** Quando a linha foi concluída: a última passagem para um status de conclusão. */
export function completedAt(changes: Change[], doneLabels: string[]): string | null {
  const into = changes.filter((c) => doneLabels.includes(c.to) && !doneLabels.includes(c.from)).sort((a, b) => a.at.localeCompare(b.at));
  return into.length ? into[into.length - 1].at : null;
}

/** Rótulos do grupo "concluído" de uma coluna de status. */
export const doneLabelsOf = (col?: ColumnSchema) =>
  (col?.options ?? []).filter((o) => o.group === "complete").map((o) => o.value);

/** "3 d 4 h", "5 h 10 min", "12 min", "menos de 1 min". */
export function formatDuration(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "menos de 1 min";
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d) return h ? `${d} d ${h} h` : `${d} d`;
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
}

// ---------------------------------------------------------------- cronômetro

/** Guardado em row_properties.__timer da linha. */
export type Timer = { total: number; since: string | null };
export const timerOf = (v: any): Timer => ({ total: Number(v?.total) || 0, since: typeof v?.since === "string" ? v.since : null });
export const elapsed = (t: Timer, now: number) => t.total + (t.since ? Math.max(0, now - Date.parse(t.since)) : 0);
export const startTimer = (t: Timer, now: number): Timer => (t.since ? t : { ...t, since: new Date(now).toISOString() });
export const stopTimer = (t: Timer, now: number): Timer => ({ total: elapsed(t, now), since: null });
