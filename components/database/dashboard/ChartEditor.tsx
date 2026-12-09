"use client";
// Painel lateral para montar um gráfico: tipo, eixo, medida, série, recorte, filtros e aparência.
import { AlarmClock, BarChart3, BarChartHorizontal, Copy, Donut as DonutIcon, Hash, LineChart, Table as TableIcon, Timer, Trash2, X, CheckCircle2 } from "lucide-react";
import type { Db } from "../useDatabase";
import { Choice } from "../ui";
import { DraftInput, FilterList } from "../FilterList";
import {
  BUCKET_LABEL, CREATED, DONE, FN_LABEL, ONLY_LABEL, READY, TYPE_LABEL, axisColumns, chartName, isDateAxis, numericColumns,
  type Bucket, type ChartColor, type ChartType, type DashChart, type MeasureFn, type Only,
} from "@/lib/dashboard";
import { dueColumn } from "@/lib/automations";
import { useState } from "react";
import { paint } from "./marks";
import { ColorPicker } from "./ColorPicker";

const NONE = "__none__";
const ICON: Record<ChartType, typeof Hash> = {
  bar: BarChartHorizontal, column: BarChart3, line: LineChart, donut: DonutIcon, number: Hash, table: TableIcon,
  overdue_weeks: AlarmClock, status_time: Timer, on_time: CheckCircle2,
};
const label = "mb-1 block text-[11px] font-medium uppercase tracking-wide text-[var(--n-text-faint)]";
const check = "flex items-center gap-2 text-xs";

function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="mb-3"><span className={label}>{title}</span>{children}</div>;
}

export function ChartEditor({ chart, db, parts = [], onChange, onClose, onDuplicate, onRemove }: {
  chart: DashChart; db: Db;
  /** Séries (ou fatias da rosca) que o gráfico mostra agora, para escolher a cor de cada uma. */
  parts?: { key: string; label: string }[];
  onChange: (next: DashChart) => void; onClose: () => void; onDuplicate: () => void; onRemove: () => void;
}) {
  const set = (p: Partial<DashChart>) => onChange({ ...chart, ...p });
  const schema = db.schema;
  const ready = READY.includes(chart.type);
  const bigNumber = chart.type === "number" || chart.type === "on_time";
  // Rosca: cor por fatia. Com "Dividir por": cor por série. Senão, uma cor só.
  const perPart = chart.type === "donut" || (Boolean(chart.series) && ["bar", "column", "line"].includes(chart.type));
  const [openPart, setOpenPart] = useState<string | null>(null);
  const setPartColor = (key: string, c: ChartColor | undefined) => {
    const next = { ...(chart.colors ?? {}) };
    if (c === undefined) delete next[key]; else next[key] = c;
    set({ colors: Object.keys(next).length ? next : undefined });
  };
  const hasX = ["bar", "column", "line", "donut", "table"].includes(chart.type);
  const dateX = isDateAxis(schema, chart.x);
  const measure = chart.measure ?? { fn: "count" as MeasureFn };
  const numeric = numericColumns(schema);
  const axisOptions = [
    ...axisColumns(schema).map((c) => ({ value: c.id, label: c.name })),
    { value: CREATED, label: "Data de criação" },
    ...(schema.some((c) => c.type === "status") ? [{ value: DONE, label: "Situação (em aberto / concluída)" }] : []),
  ];
  const types: ChartType[] = ["bar", "column", "line", "donut", "number", "table"];
  const readyTypes = READY.filter((t) => (t === "status_time" ? schema.some((c) => c.type === "status") : t === "overdue_weeks" ? Boolean(dueColumn(schema)) : Boolean(dueColumn(schema)) && schema.some((c) => c.type === "status")));
  const pickType = (type: ChartType) => {
    // Ao trocar para um gráfico com eixo, já sugere a primeira coluna que agrupa bem.
    const x = chart.x ?? schema.find((c) => ["status", "select", "person"].includes(c.type))?.id ?? CREATED;
    set({ type, ...(["bar", "column", "line", "donut", "table"].includes(type) ? { x } : {}) });
  };

  return (
    <aside aria-label="Editar gráfico" className="n-scroll fixed inset-y-0 right-0 z-[60] flex w-[min(360px,100vw)] flex-col overflow-y-auto border-l border-[var(--n-border)] bg-[var(--n-bg)] shadow-2xl">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-[var(--n-border)] bg-[var(--n-bg)] px-4 py-3">
        <h2 className="mr-auto truncate text-sm font-semibold">{chartName(chart, schema)}</h2>
        <button type="button" onClick={onClose} aria-label="Fechar editor" className="rounded p-1 text-[var(--n-text-muted)] hover:bg-[var(--n-hover)]"><X size={15} /></button>
      </header>
      <div className="flex-1 px-4 py-3">
        <Field title="Título">
          <DraftInput key={chart.id} aria-label="Título do gráfico" value={chart.title ?? ""} placeholder={chartName({ ...chart, title: "" }, schema)}
            onCommit={(title) => set({ title })}
            className="w-full rounded border border-[var(--n-border)] bg-transparent px-2 py-1 text-sm outline-none focus:border-[var(--n-accent)]" />
        </Field>

        <Field title="Tipo">
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Tipo de gráfico">
            {types.map((t) => {
              const I = ICON[t];
              return (
                <button key={t} type="button" role="radio" aria-checked={chart.type === t} onClick={() => pickType(t)}
                  className={`flex flex-col items-center gap-1 rounded border px-1 py-2 text-xs ${chart.type === t ? "border-[var(--n-accent)] bg-[var(--n-accent)]/10" : "border-[var(--n-border)] hover:bg-[var(--n-hover)]"}`}>
                  <I size={16} /> {TYPE_LABEL[t]}
                </button>
              );
            })}
          </div>
          {readyTypes.length > 0 && (
            <>
              <p className="mb-1 mt-2 text-[11px] text-[var(--n-text-faint)]">Prontos</p>
              <div className="flex flex-wrap gap-1.5">
                {readyTypes.map((t) => {
                  const I = ICON[t];
                  return (
                    <button key={t} type="button" role="radio" aria-checked={chart.type === t} onClick={() => pickType(t)}
                      className={`flex items-center gap-1 rounded border px-2 py-1 text-xs ${chart.type === t ? "border-[var(--n-accent)] bg-[var(--n-accent)]/10" : "border-[var(--n-border)] hover:bg-[var(--n-hover)]"}`}>
                      <I size={13} /> {TYPE_LABEL[t]}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </Field>

        {hasX && (
          <>
            <Field title="Eixo (agrupar por)">
              <Choice label="Eixo" width={280} value={chart.x ?? NONE} options={chart.x ? axisOptions : [{ value: NONE, label: "Escolha…" }, ...axisOptions]}
                onChange={(x) => x !== NONE && set({ x, ...(x === chart.series ? { series: undefined } : {}) })} />
            </Field>
            {dateX && (
              <Field title="Agrupar datas por">
                <Choice label="Agrupar datas por" value={chart.bucket ?? (chart.x === CREATED ? "week" : "month")}
                  options={(Object.keys(BUCKET_LABEL) as Bucket[]).map((b) => ({ value: b, label: BUCKET_LABEL[b] }))} onChange={(bucket) => set({ bucket })} />
              </Field>
            )}
          </>
        )}

        {!ready && (
          <Field title="Medida">
            <div className="flex flex-wrap gap-1.5">
              <Choice label="Cálculo" width={150} value={measure.fn}
                options={(Object.keys(FN_LABEL) as MeasureFn[]).filter((f) => f === "count" || numeric.length).map((f) => ({ value: f, label: FN_LABEL[f] }))}
                onChange={(fn) => set({ measure: fn === "count" ? { fn } : { fn, col: measure.col && numeric.some((c) => c.id === measure.col) ? measure.col : numeric[0]?.id } })} />
              {measure.fn !== "count" && (
                <Choice label="Coluna da medida" width={220} value={measure.col ?? NONE}
                  options={numeric.map((c) => ({ value: c.id, label: c.name }))} onChange={(col) => set({ measure: { ...measure, col } })} />
              )}
            </div>
            {!numeric.length && <p className="mt-1 text-[11px] text-[var(--n-text-faint)]">Para somar ou tirar média, crie uma coluna de número.</p>}
          </Field>
        )}

        {hasX && chart.type !== "donut" && (
          <Field title="Dividir por (séries)">
            <Choice label="Dividir por" width={280} value={chart.series ?? NONE}
              options={[{ value: NONE, label: "Nada" }, ...axisOptions.filter((o) => o.value !== chart.x)]}
              onChange={(s) => set({ series: s === NONE ? undefined : s })} />
            {chart.series && (chart.type === "bar" || chart.type === "column") && (
              <label className={`${check} mt-2`}>
                <input type="checkbox" checked={chart.stacked !== false} onChange={(e) => set({ stacked: e.target.checked })} /> Empilhar as séries
              </label>
            )}
          </Field>
        )}

        {!ready && (
          <Field title="Considerar">
            <Choice label="Considerar" width={200} value={chart.only ?? NONE}
              options={[{ value: NONE, label: "Todas as linhas" }, ...(Object.keys(ONLY_LABEL) as Only[]).filter((o) => o !== "overdue" || dueColumn(schema)).map((o) => ({ value: o, label: ONLY_LABEL[o] }))]}
              onChange={(o) => set({ only: o === NONE ? undefined : (o as Only) })} />
          </Field>
        )}

        {!ready && (
          <Field title="Filtros deste gráfico">
            <FilterList db={db} filters={chart.filters ?? []} mode={chart.filterMode ?? "and"}
              onChange={(filters, filterMode) => set({ filters, filterMode })} />
            <p className="mt-1 text-[11px] text-[var(--n-text-faint)]">Somam-se aos filtros da visão.</p>
          </Field>
        )}

        {hasX && !dateX && (
          <Field title="Ordem e quantidade">
            <div className="flex flex-wrap items-center gap-1.5">
              <Choice label="Ordenar" width={170} value={chart.sort ?? "auto"} onChange={(sort) => set({ sort })}
                options={[{ value: "auto", label: "Automática" }, { value: "value", label: "Maior valor primeiro" }, { value: "label", label: "Por nome (A–Z)" }]} />
              <span className="text-xs text-[var(--n-text-muted)]">mostrar até</span>
              <DraftInput key={`${chart.id}-limit`} aria-label="Quantidade de categorias" type="number" min={1} max={50}
                value={String(chart.limit ?? (chart.type === "donut" ? 6 : 12))}
                onCommit={(v) => { const n = Math.round(Number(v)); if (n >= 1) set({ limit: Math.min(50, n) }); }}
                className="w-14 rounded border border-[var(--n-border)] bg-transparent px-1.5 py-1 text-xs outline-none focus:border-[var(--n-accent)]" />
            </div>
          </Field>
        )}

        {chart.type !== "table" && (
          <Field title={bigNumber ? "Cor do indicador" : "Aparência"}>
            {perPart ? (
              <div className="mb-2 space-y-1" aria-label="Cores">
                <p className="text-[11px] text-[var(--n-text-faint)]">{chart.type === "donut" ? "Cor de cada fatia" : "Cor de cada série"}</p>
                {parts.length === 0 && <p className="text-xs text-[var(--n-text-faint)]">Sem dados nesta visão para escolher as cores.</p>}
                {parts.map((p, i) => {
                  const open = openPart === p.key;
                  return (
                    <div key={p.key} className="rounded border border-[var(--n-border)]">
                      <button type="button" aria-expanded={open} aria-label={`Cor de ${p.label}`} onClick={() => setOpenPart(open ? null : p.key)}
                        className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-[var(--n-hover)]">
                        <span className="h-3.5 w-3.5 shrink-0 rounded-sm" style={{ background: paint(chart.colors?.[p.key], i) }} aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{p.label}</span>
                        {chart.colors?.[p.key] !== undefined && (
                          <span role="button" tabIndex={0} className="text-[11px] text-[var(--n-text-faint)] hover:underline"
                            onClick={(e) => { e.stopPropagation(); setPartColor(p.key, undefined); }}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); setPartColor(p.key, undefined); } }}>
                            restaurar
                          </span>
                        )}
                      </button>
                      {open && (
                        <div className="border-t border-[var(--n-border)] p-2">
                          <ColorPicker label={`Cor de ${p.label}`} value={chart.colors?.[p.key]} fallback={i} onChange={(c) => setPartColor(p.key, c)} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mb-2">
                <ColorPicker value={chart.color} allowDefault={bigNumber} onChange={(color) => set({ color })} />
              </div>
            )}
            {(chart.type === "bar" || chart.type === "column" || chart.type === "line") && (
              <label className={check}>
                <input type="checkbox" checked={chart.labels ?? chart.type === "bar"} onChange={(e) => set({ labels: e.target.checked })} /> Mostrar os valores
              </label>
            )}
            {chart.type === "number" && (
              <label className={check}>
                <input type="checkbox" checked={Boolean(chart.pct)} onChange={(e) => set({ pct: e.target.checked })} /> Mostrar “% do total”
              </label>
            )}
          </Field>
        )}
      </div>
      <footer className="sticky bottom-0 flex gap-2 border-t border-[var(--n-border)] bg-[var(--n-bg)] px-4 py-3">
        <button type="button" onClick={onDuplicate} className="flex items-center gap-1 rounded border border-[var(--n-border)] px-2 py-1 text-xs hover:bg-[var(--n-hover)]"><Copy size={13} /> Duplicar</button>
        <button type="button" onClick={onRemove} className="flex items-center gap-1 rounded border border-[var(--n-border)] px-2 py-1 text-xs text-red-500 hover:bg-[var(--n-hover)]"><Trash2 size={13} /> Excluir</button>
        <button type="button" onClick={onClose} className="ml-auto rounded bg-[var(--n-accent)] px-3 py-1 text-xs text-white hover:brightness-95">Pronto</button>
      </footer>
    </aside>
  );
}
