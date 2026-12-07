"use client";
import { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { ColumnSchema, DatabaseRow, DateValue } from "./types";
import { asDate, groupRows, rawValue } from "./values";
import { Choice, Pop } from "./ui";
import { NoDate, dateCol, groupValue, titleOf, type ViewProps } from "./views";
import { PageIcon } from "@/components/PageIcon";
import {
  DAY_WIDTH, ZOOM_LABEL, addDay, coverage, dayIndex, drawnSpan, isWeekend, lanes, moveSpan, place, resizeSpan,
  shiftStamp, spanLabel, windowDays, type Span, type Zoom,
} from "@/lib/timeline";

const LINE = 32;
const LABEL_W = 210;
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

type Item = { row: DatabaseRow; v: DateValue; span: Span };
type Drag =
  | { kind: "bar"; id: string; mode: "move" | "start" | "end"; dx: number; moved: boolean }
  | { kind: "draw"; key: string; i0: number; i1: number };

/** Período em dias inteiros. Fim em aberto vai até hoje (ou até o início, se começar depois). */
function spanOf(v: DateValue, today: string): Span {
  const start = v.start.slice(0, 10);
  const end = v.openEnd ? (today > start ? today : start) : (v.end ?? v.start).slice(0, 10);
  return { start, end: end < start ? start : end };
}

/** Valor novo depois de mover ou esticar, mantendo hora, fim em aberto e lembretes. */
function nextValue(v: DateValue, mode: "move" | "start" | "end", n: number): DateValue {
  if (mode === "move") return { ...v, start: shiftStamp(v.start, n), end: v.end ? shiftStamp(v.end, n) : v.end };
  const base = { start: v.start.slice(0, 10), end: (v.end ?? v.start).slice(0, 10) };
  const s = resizeSpan(base, mode, n);
  const stamp = (day: string, orig?: string | null) => (orig && orig.length > 10 ? day + orig.slice(10) : day);
  const start = stamp(s.start, v.start);
  if (mode === "end" || !v.openEnd) {
    const end = s.end === s.start ? null : stamp(s.end, v.end ?? v.start);
    return { ...v, start, end, openEnd: undefined };
  }
  return { ...v, start };
}

export function TimelineView({ db, view, rows, open, defaults }: ViewProps) {
  const col = dateCol(db, view);
  const zoom: Zoom = view.zoom ?? "month";
  const W = DAY_WIDTH[zoom];
  const len = windowDays(zoom);
  const today = localToday();
  const [origin, setOrigin] = useState(() => addDay(localToday(), -7));
  const [drag, setDrag] = useState<Drag | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const group = db.schema.find((c) => c.id === view.groupBy);
  const colorCol: ColumnSchema | undefined = db.schema.find((c) => c.type === "status") ?? db.schema.find((c) => c.type === "select");

  const days = useMemo(() => Array.from({ length: len }, (_, i) => addDay(origin, i)), [origin, len]);
  if (!col) return <NoDate db={db} view={view} kind="timeline" />;

  const itemOf = (r: DatabaseRow): Item | null => {
    const v = asDate(rawValue(col, r, db.ctx));
    return v ? { row: r, v, span: spanOf(v, today) } : null;
  };
  const items = rows.map(itemOf).filter((x): x is Item => Boolean(x));
  const undated = rows.filter((r) => !asDate(rawValue(col, r, db.ctx)));
  const inWindow = (it: Item) => place(origin, len, it.span).side === "in";
  const outside = items.filter((it) => !inWindow(it)).length;
  const earliest = items.map((it) => it.span.start).sort()[0];
  const goTo = (day: string) => { setOrigin(addDay(day, -7)); scroller.current?.scrollTo({ left: 0 }); };
  const setZoom = (z: Zoom) => void db.saveView({ ...view, zoom: z });

  // ---------------------------------------------------------------- arrastar
  const dayAt = (el: HTMLElement, clientX: number) => Math.max(0, Math.min(len - 1, Math.floor((clientX - el.getBoundingClientRect().left) / W)));

  const startBar = (e: React.PointerEvent, it: Item, mode: "move" | "start" | "end") => {
    e.preventDefault();
    e.stopPropagation();
    if (it.row.mirror && !it.row.mirror.writable.includes(col.id)) { if (mode === "move") open(it.row.id); return; }
    const x0 = e.clientX;
    let dx = 0;
    setDrag({ kind: "bar", id: it.row.id, mode, dx: 0, moved: false });
    const move = (m: PointerEvent) => { dx = m.clientX - x0; setDrag({ kind: "bar", id: it.row.id, mode, dx, moved: Math.abs(dx) >= 4 }); };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      const n = Math.round(dx / W);
      if (Math.abs(dx) < 4) { if (mode === "move") open(it.row.id); return; }
      if (n) db.setValue(it.row.id, col.id, nextValue(it.v, mode, n));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Desenhar no espaço vazio: define o período de uma linha sem data, ou cria um item no grupo. */
  const startDraw = (e: React.PointerEvent<HTMLDivElement>, key: string, done: (span: Span) => void) => {
    if (e.button !== 0 || e.pointerType === "touch") return; // no toque, arrastar rola a tela
    const el = e.currentTarget;
    const i0 = dayAt(el, e.clientX);
    let i1 = i0;
    setDrag({ kind: "draw", key, i0, i1 });
    const move = (m: PointerEvent) => { i1 = dayAt(el, m.clientX); setDrag({ kind: "draw", key, i0, i1 }); };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      done(drawnSpan(origin, i0, i1));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const asValue = (s: Span): DateValue => (s.start === s.end ? { start: s.start } : { start: s.start, end: s.end });

  // ---------------------------------------------------------------- desenho
  const ghost = (key: string) => {
    if (drag?.kind !== "draw" || drag.key !== key) return null;
    const a = Math.min(drag.i0, drag.i1), b = Math.max(drag.i0, drag.i1);
    return <span data-testid="timeline-ghost" style={{ left: a * W, width: (b - a + 1) * W }} className="pointer-events-none absolute top-1 h-6 rounded border border-dashed border-[var(--n-accent)] bg-[var(--n-accent)]/15" />;
  };

  const bar = (it: Item, label: React.ReactNode) => {
    const p = place(origin, len, it.span);
    if (p.side !== "in") return null;
    const d = drag?.kind === "bar" && drag.id === it.row.id ? drag : null;
    const off = d?.mode === "move" || d?.mode === "start" ? d.dx : 0;
    const grow = d?.mode === "start" ? -d.dx : d?.mode === "end" ? d.dx : 0;
    const opt = colorCol?.options?.find((o) => o.id === it.row.row_properties?.[colorCol.id]);
    const width = Math.max(W, (p.to - p.from + 1) * W + grow);
    return (
      <button key={it.row.id} type="button" title={titleOf(it.row)} aria-label={`${titleOf(it.row)}: ${spanLabel(it.span, it.v.openEnd)}`}
        onPointerDown={(e) => startBar(e, it, "move")}
        style={{ left: p.from * W + off, width }}
        className={`absolute top-1 flex h-6 cursor-grab touch-none items-center gap-1 overflow-hidden whitespace-nowrap border border-[var(--n-border)] px-1.5 text-left text-xs shadow-sm hover:brightness-95
          ${p.cutStart ? "rounded-l-none" : ""} ${p.cutEnd ? "rounded-r-none" : ""} rounded ${opt?.color ?? "bg-[var(--n-callout)]"}`}>
        {!p.cutStart && <span data-edge="start" aria-hidden onPointerDown={(e) => startBar(e, it, "start")}
          className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize hover:bg-black/20 [@media(hover:none)]:w-3" />}
        <span className="truncate">{label}</span>
        {!p.cutEnd && <span data-edge="end" aria-hidden onPointerDown={(e) => startBar(e, it, "end")}
          className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize hover:bg-black/20 [@media(hover:none)]:w-3" />}
      </button>
    );
  };

  /** Item fora da janela: na borda, uma seta com o nome que leva até ele. */
  const arrow = (it: Item) => {
    const side = place(origin, len, it.span).side;
    if (side === "in") return null;
    return (
      <button type="button" onClick={() => goTo(it.span.start)} aria-label={`Ir para ${titleOf(it.row)}`} title={spanLabel(it.span, it.v.openEnd)}
        className="sticky left-1 top-1 mt-1 flex h-6 max-w-[260px] items-center gap-1 rounded bg-[var(--n-callout)] px-1.5 text-xs text-[var(--n-text-muted)] hover:text-[var(--n-text)]">
        {side === "before" ? <ChevronLeft size={13} className="shrink-0" /> : null}
        <span className="truncate">{titleOf(it.row)} · {spanLabel(it.span, it.v.openEnd)}</span>
        {side === "after" ? <ChevronRight size={13} className="shrink-0" /> : null}
      </button>
    );
  };

  const fullLabel = (it: Item) => (
    <><PageIcon icon={it.row.icon} /> {titleOf(it.row)} <span className="opacity-70">{spanLabel(it.span, it.v.openEnd)}</span></>
  );

  // Ungrouped: dentro da janela primeiro (pelo início), depois os de fora, depois os sem data.
  const ordered = [...items].sort((a, b) => Number(!inWindow(a)) - Number(!inWindow(b)) || a.span.start.localeCompare(b.span.start));
  const groups = group ? groupRows(rows, group, db.ctx).filter((g) => g.rows.length) : [];
  const cover = group ? coverage(items.filter(inWindow).map((it) => it.span), origin, len) : null;
  const left = group ? LABEL_W : 0;
  const track = (children: React.ReactNode, key: string, onDraw?: (s: Span) => void, height = LINE) => (
    <div className="relative" style={{ height, width: len * W }}
      onPointerDown={onDraw ? (e) => { if (e.target === e.currentTarget) startDraw(e, key, onDraw); } : undefined}>
      {children}
      {ghost(key)}
    </div>
  );

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-end gap-1">
        {outside > 0 && <span className="mr-auto text-xs text-[var(--n-text-faint)]">{outside} fora deste período</span>}
        {undated.length > 0 && (
          <Pop width={240} align="end" triggerClass="rounded px-2 py-0.5 text-xs text-[var(--n-text-muted)] hover:bg-[var(--n-hover)]" trigger={<>Sem data ({undated.length})</>}>
            <p className="px-2 py-1 text-[11px] text-[var(--n-text-faint)]">Desenhe na linha vazia para definir o período, ou abra a página.</p>
            {undated.map((r) => <button key={r.id} type="button" onClick={() => open(r.id)} className="block w-full truncate rounded px-2 py-1 text-left text-sm hover:bg-[var(--n-hover)]">{titleOf(r)}</button>)}
          </Pop>
        )}
        <Choice label="Zoom" width={140} value={zoom} options={(Object.keys(ZOOM_LABEL) as Zoom[]).map((z) => ({ value: z, label: ZOOM_LABEL[z] }))} onChange={setZoom} />
        {earliest && <button type="button" onClick={() => goTo(earliest)} className="rounded px-2 py-0.5 text-xs hover:bg-[var(--n-hover)]">Início</button>}
        <button type="button" aria-label="Voltar 30 dias" onClick={() => setOrigin((o) => addDay(o, -30))} className="rounded p-1 hover:bg-[var(--n-hover)]"><ChevronLeft size={15} /></button>
        <button type="button" onClick={() => goTo(today)} className="rounded px-2 py-0.5 text-xs hover:bg-[var(--n-hover)]">Hoje</button>
        <button type="button" aria-label="Avançar 30 dias" onClick={() => setOrigin((o) => addDay(o, 30))} className="rounded p-1 hover:bg-[var(--n-hover)]"><ChevronRight size={15} /></button>
      </div>

      <div ref={scroller} data-testid="timeline" className="n-scroll relative overflow-x-auto border-y border-[var(--n-border)]">
        <div className="relative" style={{ width: left + len * W }}>
          {/* Fundo: fins de semana e a linha de hoje, atrás de tudo. */}
          <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left, width: len * W }}>
            {days.map((d, i) => isWeekend(d) && <span key={d} data-weekend style={{ left: i * W, width: W }} className="absolute inset-y-0 bg-[var(--n-hover)]" />)}
            {days.includes(today) && <span style={{ left: dayIndex(origin, today) * W + W / 2 }} className="absolute inset-y-0 w-px bg-red-500/60" />}
          </div>

          {/* Cabeçalho: meses em cima, dias embaixo. */}
          <div className="sticky top-0 z-[2] flex border-b border-[var(--n-border)] bg-[var(--n-bg)]">
            {group && <div style={{ width: LABEL_W }} className="sticky left-0 z-[3] shrink-0 bg-[var(--n-bg)]" />}
            <div className="relative" style={{ width: len * W }}>
              <div className="relative h-5">
                {/* O primeiro mês só ganha nome se o próximo não começar logo depois (os nomes se sobrepunham). */}
                {days.map((d, i) => (d.endsWith("-01") || (i === 0 && !days.slice(1, Math.ceil(90 / W) + 1).some((x) => x.endsWith("-01")))) && (
                  <span key={d} style={{ left: i * W + 4 }} className="absolute top-0.5 whitespace-nowrap text-xs font-medium">{MONTHS[+d.slice(5, 7) - 1]} {d.slice(0, 4)}</span>
                ))}
              </div>
              <div className="flex">
                {days.map((d) => (
                  <div key={d} style={{ width: W }} className={`shrink-0 pb-1 text-center text-[10px] tabular-nums ${d === today ? "font-bold text-red-500" : "text-[var(--n-text-faint)]"}`}>
                    {zoom === "quarter" && !d.endsWith("-01") && +d.slice(8) % 7 !== 1 ? "" : +d.slice(8)}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {cover && (
            <div className="flex border-b border-[var(--n-border)]" aria-label="Fora no dia">
              <div style={{ width: LABEL_W }} className="sticky left-0 z-[1] shrink-0 bg-[var(--n-bg)] px-2 py-0.5 text-[11px] text-[var(--n-text-faint)]">Fora no dia</div>
              <div className="flex" style={{ width: len * W }}>
                {cover.map((n, i) => (
                  <span key={i} style={{ width: W }} title={n ? `${n} no dia ${days[i].split("-").reverse().join("/")}` : undefined}
                    className={`shrink-0 py-0.5 text-center text-[10px] tabular-nums ${n > 1 ? "font-semibold text-[var(--n-text)]" : "text-[var(--n-text-faint)]"}`}>{n || ""}</span>
                ))}
              </div>
            </div>
          )}

          {group && !groups.length && (
            <div className="sticky left-0 w-fit max-w-full px-2 py-3 text-xs text-[var(--n-text-faint)]">
              Nada lançado ainda. Use “+ Nova página” abaixo; depois, desenhe na faixa de cada {group.name.toLowerCase()} para lançar os próximos períodos.
            </div>
          )}
          {group ? groups.map((g) => {
            const gi = g.rows.map(itemOf).filter((x): x is Item => Boolean(x));
            const ls = lanes(gi.filter(inWindow));
            const out = gi.filter((it) => !inWindow(it));
            const key = `g:${g.id}`;
            const create = (s: Span) => void db.addRow({ title: "", row_properties: { ...defaults, ...groupValue(group, g), [col.id]: asValue(s) } });
            return (
              <section key={g.id} aria-label={g.label} className="flex border-b border-[var(--n-border)]">
                <div style={{ width: LABEL_W }} className="sticky left-0 z-[1] flex shrink-0 items-start gap-1 bg-[var(--n-bg)] px-2 pt-2 text-sm">
                  <span className="truncate font-medium" title={g.label}>{g.label}</span>
                  {out.length > 0 && <button type="button" onClick={() => goTo(out[0].span.start)} title={`${out.length} fora deste período`} aria-label={`Ir para ${g.label}`}
                    className="ml-auto shrink-0 rounded px-1 text-[10px] text-[var(--n-text-faint)] hover:bg-[var(--n-hover)]">+{out.length}</button>}
                </div>
                <div>
                  {(ls.length ? ls : [[]]).map((lane, li) => track(
                    lane.map((it) => bar(it, spanLabel(it.span, it.v.openEnd))),
                    `${key}:${li}`, create,
                  ))}
                </div>
              </section>
            );
          }) : (
            <div>
              {ordered.map((it) => (
                <div key={it.row.id} className="relative" style={{ height: LINE, width: len * W }}>
                  {inWindow(it) ? bar(it, fullLabel(it)) : arrow(it)}
                </div>
              ))}
              {undated.map((r) => (
                <div key={r.id} className="relative flex items-center">
                  {track(<span className="pointer-events-none sticky left-2 top-2 inline-block pt-1.5 text-xs text-[var(--n-text-faint)]">{titleOf(r)} · desenhe o período</span>,
                    `u:${r.id}`, (s) => db.setValue(r.id, col.id, asValue(s)))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <button type="button" onClick={() => db.addRow({ row_properties: { ...defaults, [col.id]: { start: today } } })}
        className="mt-2 flex items-center gap-1 rounded px-2 py-1 text-sm text-[var(--n-text-faint)] hover:bg-[var(--n-hover)]">
        <Plus size={14} /> Nova página
      </button>
    </div>
  );
}
