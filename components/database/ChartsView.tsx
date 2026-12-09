"use client";
// Visão "Gráficos": dashboard livre, como no Power BI. Blocos numa grade de 12 colunas,
// cada um com tipo, eixo, medida, série e filtros próprios; clique numa barra filtra os outros.
import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, Check, GripHorizontal, LayoutDashboard, Pencil, Plus, Table as TableIcon, X } from "lucide-react";
import { newId } from "./types";
import type { ViewProps } from "./views";
import {
  CREATED, OTHERS, READY, aggregate, axisName, chartName, chartRows, defaultSize, formatMeasure, inCategory, isDateAxis, measureOf, normalizeCharts,
  type DashChart,
} from "@/lib/dashboard";
import { autoPlace, moveTo, resizeTo, COLS, type Box } from "@/lib/dashboardLayout";
import { avgStatusTime, onTime, weekly } from "@/lib/charts";
import { formatDuration, type Change } from "@/lib/sla";
import { useStatusHistory } from "@/lib/hooks/useStatusHistory";
import { dueColumn } from "@/lib/automations";
import { todayInBrazil } from "@/lib/scheduledEmail";
import { BarsH, BigNumber, Columns, DataTable, Donut, Legend, Lines, paint, type Tip } from "./dashboard/marks";
import { ChartEditor } from "./dashboard/ChartEditor";

const ROW_H = 72;
const GAP = 12;
const EMPTY_HISTORY = new Map<string, Change[]>();
type Placed = DashChart & { layout: Box };
/** Filtro do clique: vale só na tela, até limpar. */
type Pick = { chartId: string; x: string; bucket?: DashChart["bucket"]; key: string; label: string; axis: string };

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 639px)");
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

type CardData = {
  rows: ViewProps["rows"]; allRows: ViewProps["rows"]; today: string; history: Map<string, Change[]>; now: number;
};

/** Conteúdo de um bloco: calcula e escolhe o desenho. */
function ChartBody({ chart, db, data, asTable, onTip, onPick, active }: {
  chart: DashChart; db: ViewProps["db"]; data: CardData; asTable: boolean; onTip: (t: Tip) => void;
  onPick?: (key: string, label: string) => void; active: string | null;
}) {
  const schema = db.schema;
  const empty = <p className="text-xs text-[var(--n-text-faint)]">Nada para mostrar nesta visão.</p>;
  const missing = (msg: string) => <p className="text-xs text-[var(--n-text-faint)]">{msg}</p>;
  const rows = useMemo(() => (READY.includes(chart.type) ? data.rows : chartRows(data.rows, chart, db.ctx, data.today)), [chart, data.rows, db.ctx, data.today]);
  const agg = useMemo(() => (["bar", "column", "line", "donut", "table"].includes(chart.type) ? aggregate(rows, chart, db.ctx) : null), [chart, rows, db.ctx]);
  const fmt = (v: number) => formatMeasure(v, chart, schema);
  const numColor = chart.color === undefined ? undefined : paint(chart.color, 0);
  const one = () => paint(chart.color, 0);

  if (chart.type === "on_time") {
    const r = onTime(data.rows, schema, data.history);
    if (!r) return missing("Precisa de coluna de status e de prazo.");
    return <BigNumber value={r.total ? `${r.pct}%` : "—"} sub={r.total ? `${r.ok} de ${r.total} concluídas com prazo` : "nenhuma concluída com prazo ainda"} color={numColor} />;
  }
  if (chart.type === "number") {
    const base = data.allRows.length;
    const v = measureOf(rows, chart, db.ctx);
    const sub = chart.pct && (chart.measure?.fn ?? "count") === "count" ? `${base ? Math.round((v / base) * 100) : 0}% do total` : undefined;
    return <BigNumber value={fmt(v)} sub={sub} color={numColor} />;
  }
  if (chart.type === "status_time") {
    if (!schema.some((c) => c.type === "status")) return missing("Este banco não tem coluna de status.");
    const times = avgStatusTime(data.rows, schema, data.history, data.now);
    if (!times.length) return empty;
    if (asTable) return <DataTable head={["Status", "Tempo médio"]} rows={times.map((t) => [t.label, formatDuration(t.ms)])} />;
    return <BarsH categories={times.map((t) => ({ key: t.label, label: t.label }))} series={[{ key: "_", name: "Tempo médio", values: times.map((t) => t.ms) }]}
      fmt={formatDuration} colorOf={one} onTip={onTip} />;
  }
  if (chart.type === "overdue_weeks") {
    if (!dueColumn(schema)) return missing("Este banco não tem coluna de prazo.");
    const weeks = weekly(data.rows, schema, "overdue_weeks", data.today);
    if (weeks.every((w) => !w.value)) return empty;
    if (asTable) return <DataTable head={["Semana", "Atrasadas"]} rows={weeks.map((w) => [w.label, w.value])} />;
    return <Columns categories={weeks.map((w) => ({ key: w.label, label: w.label }))} series={[{ key: "_", name: "Atrasadas", values: weeks.map((w) => w.value) }]}
      fmt={(v) => String(v)} colorOf={one} onTip={onTip} labels />;
  }
  if (!agg) return null;
  if (!chart.x || !agg.categories.length) return chart.x && !schema.some((c) => c.id === chart.x) && chart.x !== CREATED && chart.x !== "__done"
    ? missing("A coluna deste gráfico foi excluída. Edite o gráfico para escolher outra.") : empty;
  if (asTable || chart.type === "table") {
    const multi = agg.series.length > 1;
    return <DataTable head={[axisName(schema, chart.x), ...agg.series.map((s) => s.name), ...(multi && (chart.measure?.fn ?? "count") !== "avg" ? ["Total"] : [])]}
      rows={agg.categories.map((c, i) => [c.label, ...agg.series.map((s) => fmt(s.values[i])),
        ...(multi && (chart.measure?.fn ?? "count") !== "avg" ? [fmt(agg.series.reduce((a, s) => a + s.values[i], 0))] : [])])} />;
  }
  const single = agg.series.length === 1;
  const colorOf = (i: number) => chart.type === "donut" ? paint(chart.colors?.[agg.categories[i]?.key], i)
    : single ? paint(chart.color, 0) : paint(chart.colors?.[agg.series[i]?.key], i);
  const pick = onPick ? (key: string) => key !== OTHERS && onPick(key, agg.categories.find((c) => c.key === key)?.label ?? key) : undefined;
  const props = { categories: agg.categories, series: agg.series, fmt, colorOf, stacked: chart.stacked !== false, labels: chart.labels ?? chart.type === "bar", onTip, onPick: pick, active };
  if (chart.type === "bar") return <BarsH {...props} />;
  if (chart.type === "column") return <Columns {...props} />;
  if (chart.type === "line") return <Lines {...props} />;
  return <Donut {...props} />;
}

function Card({ chart, db, data, editing, dragging, onTip, onPick, active, onEdit, onRemove, onDragStart, onResizeStart, narrow }: {
  chart: Placed; db: ViewProps["db"]; data: CardData; editing: boolean; dragging: boolean; narrow: boolean;
  onTip: (t: Tip) => void; onPick?: (key: string, label: string) => void; active: string | null;
  onEdit: () => void; onRemove: () => void;
  onDragStart: (e: React.PointerEvent) => void; onResizeStart: (e: React.PointerEvent) => void;
}) {
  const [asTable, setAsTable] = useState(false);
  const title = chartName(chart, db.schema);
  const isNumber = chart.type === "number" || chart.type === "on_time";
  const legendSeries = useMemo(() => {
    if (!chart.series || !["bar", "column", "line"].includes(chart.type) || asTable) return null;
    return aggregate(chartRows(data.rows, chart, db.ctx, data.today), chart, db.ctx).series;
  }, [chart, data.rows, db.ctx, data.today, asTable]);
  const style: React.CSSProperties = narrow
    // Celular: números de dois em dois, gráficos na largura toda.
    ? isNumber ? { gridColumn: "span 1", height: 104 } : { gridColumn: "span 2", height: Math.max(3, chart.layout.h) * 64 }
    : { gridColumn: `${chart.layout.x + 1} / span ${chart.layout.w}`, gridRow: `${chart.layout.y + 1} / span ${chart.layout.h}` };
  const iconBtn = "rounded p-1 text-[var(--n-text-faint)] hover:bg-[var(--n-hover)]";
  return (
    <section aria-label={title} data-chart={chart.id} style={style}
      className={`relative flex min-w-0 flex-col rounded-lg border bg-[var(--n-bg)] p-3 ${dragging ? "z-10 border-[var(--n-accent)] shadow-xl ring-2 ring-[var(--n-accent)]/30" : "border-[var(--n-border)]"}`}>
      <header className={`mb-2 flex min-w-0 items-center gap-2 ${editing && !narrow ? "cursor-grab touch-none select-none active:cursor-grabbing" : ""}`}
        onPointerDown={editing && !narrow ? onDragStart : undefined}>
        {editing && !narrow && <GripHorizontal size={13} className="shrink-0 text-[var(--n-text-faint)]" aria-hidden />}
        <h3 className={`mr-auto min-w-0 truncate ${isNumber ? "text-xs text-[var(--n-text-muted)]" : "text-sm font-medium"}`} title={title}>{title}</h3>
        {legendSeries && <span className="hidden min-w-0 sm:block"><Legend series={legendSeries} colorOf={(j) => paint(chart.colors?.[legendSeries[j]?.key], j)} /></span>}
        {!isNumber && chart.type !== "table" && (
          <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => setAsTable((t) => !t)} aria-label={asTable ? "Ver gráfico" : "Ver tabela"} title={asTable ? "Ver gráfico" : "Ver tabela"} className={iconBtn}>
            {asTable ? <BarChart3 size={13} /> : <TableIcon size={13} />}
          </button>
        )}
        {editing && (
          <>
            <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={onEdit} aria-label={`Editar ${title}`} title="Editar gráfico" className={iconBtn}><Pencil size={13} /></button>
            <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={onRemove} aria-label={`Remover ${title}`} title="Remover gráfico" className={iconBtn}><X size={13} /></button>
          </>
        )}
      </header>
      <div className="min-h-0 flex-1">
        <ChartBody chart={chart} db={db} data={data} asTable={asTable} onTip={onTip} onPick={onPick} active={active} />
      </div>
      {editing && !narrow && (
        // Área de pegar quadrada e maior que o desenho: canto arredondado não recebe clique na parte cortada.
        <span role="presentation" aria-label="Redimensionar" onPointerDown={onResizeStart} title="Arraste para mudar o tamanho"
          className="group absolute bottom-0 right-0 flex h-6 w-6 cursor-se-resize touch-none items-end justify-end p-0.5">
          <span className="h-3.5 w-3.5 rounded-br-md border-b-2 border-r-2 border-[var(--n-text-faint)] opacity-60 group-hover:opacity-100" />
        </span>
      )}
    </section>
  );
}

/** Visão "Gráficos": dashboard livre sobre as linhas do banco, respeitando os filtros da visão. */
export function ChartsView({ db, view, rows }: ViewProps) {
  const [tip, setTip] = useState<Tip>(null);
  const [editing, setEditing] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [drag, setDrag] = useState<{ id: string; layout: Placed[] } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const today = todayInBrazil();
  const saved = useMemo(() => normalizeCharts(view.charts as any[] | undefined, db.schema) as Placed[], [view.charts, db.schema]);
  const charts = drag?.layout ?? saved;
  const statusCol = db.schema.find((c) => c.type === "status");
  const history = useStatusHistory(rows.filter((r) => !r.mirror).map((r) => r.id), statusCol?.name);
  const hist = history.data ?? EMPTY_HISTORY;
  const [now] = useState(() => Date.now());
  const canEdit = db.canEdit !== false;

  const save = (next: DashChart[]) => void db.saveView({ ...view, charts: autoPlace(next, defaultSize) });
  const update = (c: DashChart) => save(saved.map((x) => (x.id === c.id ? c : x)));
  const remove = (id: string) => { if (editId === id) setEditId(null); if (pick?.chartId === id) setPick(null); save(saved.filter((x) => x.id !== id)); };
  const addChart = () => {
    const x = db.schema.find((c) => c.type === "status")?.id ?? db.schema.find((c) => ["select", "person"].includes(c.type))?.id ?? CREATED;
    const c: DashChart = { id: newId("c_"), type: "bar", x, ...(isDateAxis(db.schema, x) ? { bucket: "month" as const } : {}) };
    save([...saved, c]);
    setEditId(c.id);
  };
  const duplicate = (id: string) => {
    const c = saved.find((x) => x.id === id);
    if (!c) return;
    const copy = { ...c, id: newId("c_"), title: c.title ? `${c.title} (cópia)` : undefined, layout: undefined };
    save([...saved, copy]);
    setEditId(copy.id);
  };

  /** Arrastar (mover) ou puxar o canto (tamanho): pré-visualiza ao vivo e só salva ao soltar. */
  const startPointer = (id: string, mode: "move" | "resize") => (e: React.PointerEvent) => {
    if (e.button !== 0 || !gridRef.current) return;
    e.preventDefault();
    const start = saved.find((c) => c.id === id)!.layout;
    const rect = gridRef.current.getBoundingClientRect();
    const colW = (rect.width - GAP * (COLS - 1)) / COLS;
    const sx = e.clientX, sy = e.clientY;
    let last: Placed[] = saved;
    const move = (ev: PointerEvent) => {
      const dx = Math.round((ev.clientX - sx) / (colW + GAP));
      const dy = Math.round((ev.clientY - sy) / (ROW_H + GAP));
      last = mode === "move" ? moveTo(saved, id, start.x + dx, start.y + dy) : resizeTo(saved, id, start.w + dx, start.h + dy);
      setDrag({ id, layout: last });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      if (last !== saved && JSON.stringify(last.map((c) => c.layout)) !== JSON.stringify(saved.map((c) => c.layout))) save(last);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const pickRows = useMemo(() => (pick ? rows.filter((r) => inCategory(r, pick.x, pick.bucket, pick.key, db.ctx)) : rows), [pick, rows, db.ctx]);
  const ordered = narrow ? [...charts].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x) : charts;
  const rowsTall = Math.max(1, ...charts.map((c) => c.layout.y + c.layout.h));
  const editing_ = editing && canEdit;
  const editChart = saved.find((c) => c.id === editId);
  // O que o gráfico em edição mostra agora: fatias da rosca ou séries, para escolher a cor de cada uma.
  const editParts = useMemo(() => {
    if (!editChart || !["bar", "column", "line", "donut"].includes(editChart.type) || !editChart.x) return [];
    const agg = aggregate(chartRows(rows, editChart, db.ctx, today), editChart, db.ctx);
    return editChart.type === "donut" ? agg.categories : agg.series.map((s) => ({ key: s.key, label: s.name }));
  }, [editChart, rows, db.ctx, today]);

  return (
    <div className="space-y-3 py-2" aria-label="Gráficos">
      <div className="flex flex-wrap items-center gap-2">
        {pick && (
          <span className="flex items-center gap-1 rounded-full border border-[var(--n-accent)]/40 bg-[var(--n-accent)]/10 py-0.5 pl-2 pr-1 text-xs" role="status">
            <span>{pick.axis}: <strong className="font-medium">{pick.label}</strong></span>
            <button type="button" aria-label="Limpar filtro do clique" onClick={() => setPick(null)} className="rounded-full p-0.5 hover:bg-[var(--n-active)]"><X size={12} /></button>
          </span>
        )}
        {!pick && !editing_ && charts.some((c) => ["bar", "column", "line", "donut"].includes(c.type)) && (
          <span className="text-[11px] text-[var(--n-text-faint)]">Dica: clique numa barra ou fatia para filtrar os outros gráficos.</span>
        )}
        {canEdit && (
          <span className="ml-auto flex items-center gap-2">
            {editing_ && (
              <button type="button" onClick={addChart} className="flex items-center gap-1 rounded border border-[var(--n-border)] px-2 py-1 text-xs hover:bg-[var(--n-hover)]">
                <Plus size={13} /> Adicionar gráfico
              </button>
            )}
            <button type="button" onClick={() => { setEditing((v) => !v); setEditId(null); }}
              className={`flex items-center gap-1 rounded px-2 py-1 text-xs ${editing_ ? "bg-[var(--n-accent)] text-white hover:brightness-95" : "border border-[var(--n-border)] hover:bg-[var(--n-hover)]"}`}>
              {editing_ ? <><Check size={13} /> Concluir edição</> : <><LayoutDashboard size={13} /> Editar dashboard</>}
            </button>
          </span>
        )}
      </div>
      {editing_ && !narrow && (
        <p className="text-[11px] text-[var(--n-text-faint)]">Arraste pelo título para mover e pelo canto inferior direito para mudar o tamanho. O lápis abre as opções do gráfico.</p>
      )}

      {charts.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--n-border)] p-8 text-center text-sm text-[var(--n-text-muted)]">
          Nenhum gráfico ainda.{canEdit && <> <button type="button" className="text-[var(--n-accent)] hover:underline" onClick={() => { setEditing(true); addChart(); }}>Adicionar o primeiro</button></>}
        </div>
      ) : (
        <div ref={gridRef} data-testid="dashboard-grid" className={narrow ? "grid grid-cols-2 gap-3" : "grid"}
          style={narrow ? undefined : {
            gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`, gridAutoRows: `${ROW_H}px`, gap: GAP,
            gridTemplateRows: `repeat(${rowsTall}, ${ROW_H}px)`,
            ...(editing_ ? { backgroundImage: "linear-gradient(to right, var(--n-border) 1px, transparent 1px)", backgroundSize: `calc((100% + ${GAP}px) / ${COLS}) 100%` } : {}),
          }}>
          {ordered.map((c) => {
            const pickable = ["bar", "column", "line", "donut"].includes(c.type) && Boolean(c.x);
            const mine = pick?.chartId === c.id;
            return (
              <Card key={c.id} chart={c} db={db} narrow={narrow} editing={editing_} dragging={drag?.id === c.id}
                data={{ rows: mine || !pick ? rows : pickRows, allRows: rows, today, history: hist, now }}
                onTip={setTip} active={mine ? pick!.key : null}
                onPick={pickable && !editing_ ? (key, label) => setPick(mine && pick!.key === key ? null : { chartId: c.id, x: c.x!, bucket: c.bucket, key, label, axis: axisName(db.schema, c.x) }) : undefined}
                onEdit={() => setEditId(c.id)} onRemove={() => remove(c.id)}
                onDragStart={startPointer(c.id, "move")} onResizeStart={startPointer(c.id, "resize")} />
            );
          })}
        </div>
      )}

      {editChart && editing_ && (
        <ChartEditor key={editChart.id} chart={editChart} db={db} parts={editParts} onChange={update} onClose={() => setEditId(null)}
          onDuplicate={() => duplicate(editChart.id)} onRemove={() => remove(editChart.id)} />
      )}
      {tip && (
        <div role="tooltip" className="pointer-events-none fixed z-[80] max-w-xs rounded border border-[var(--n-border)] bg-[var(--n-bg)] px-2 py-1 text-xs text-[var(--n-text)] shadow-lg"
          style={{ left: tip.x + 12, top: tip.y + 12 }}>{tip.text}</div>
      )}
    </div>
  );
}
