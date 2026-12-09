"use client";
// Desenho dos gráficos do dashboard. Recebem os números prontos (lib/dashboard.ts) e só desenham.
import { useLayoutEffect, useRef, useState } from "react";
import type { Category, Series } from "@/lib/dashboard";

export type Tip = { x: number; y: number; text: string } | null;
export type MarkProps = {
  categories: Category[];
  series: Series[];
  fmt: (v: number) => string;
  /** Cor de cada série (ou de cada categoria, na rosca). */
  colorOf: (i: number) => string;
  stacked?: boolean;
  labels?: boolean;
  onTip: (t: Tip) => void;
  /** Clique numa categoria: filtra os outros gráficos. */
  onPick?: (key: string) => void;
  active?: string | null;
};

export const vizColor = (i: number) => `var(--viz-${(((i % 6) + 6) % 6) + 1})`;
/** Cor escolhida pelo usuário: índice da paleta ou "#rrggbb"; sem escolha, usa a posição na paleta. */
export const paint = (c: number | string | undefined, fallback: number) =>
  typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : vizColor(typeof c === "number" ? c : fallback);

/** Tamanho do elemento, atualizado quando o bloco é redimensionado. */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

const tipText = (cat: Category, series: Series[], i: number, fmt: (v: number) => string) =>
  series.length === 1 ? `${cat.label}: ${fmt(series[0].values[i])}`
    : `${cat.label} — ${series.map((s) => `${s.name}: ${fmt(s.values[i])}`).join(" · ")}`;

/** Escala "redonda": 0 até um teto de 1, 2, 2,5 ou 5 × 10^n, com 4 divisões. */
function niceScale(min: number, max: number, integer = false) {
  const lo = Math.min(0, min), hi = Math.max(0, max);
  const span = hi - lo || 1;
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  // Contagens e valores inteiros: sem "0,75" no eixo.
  if (integer) step = Math.max(1, Math.ceil(step));
  const top = Math.ceil(hi / step) * step, bottom = Math.floor(lo / step) * step;
  const ticks: number[] = [];
  for (let t = bottom; t <= top + step / 2; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
  return { lo: bottom, hi: top || step, ticks };
}
const short = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`
  : Math.abs(v) >= 1e4 ? `${(v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`
  : v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }));

/** Caminho de barra com só a ponta arredondada (a base fica reta, na linha do zero). */
function barPath(x: number, y: number, w: number, h: number, r: number, up: boolean) {
  r = Math.max(0, Math.min(r, w / 2, Math.abs(h)));
  if (h <= 0 || w <= 0) return "";
  if (up) return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  return `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z`;
}

export function Legend({ series, colorOf }: { series: Series[]; colorOf: (i: number) => string }) {
  if (series.length < 2) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--n-text-muted)]">
      {series.map((s, i) => (
        <span key={s.key} className="flex min-w-0 items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: colorOf(i) }} aria-hidden />
          <span className="truncate">{s.name}</span>
        </span>
      ))}
    </span>
  );
}

/** Barras deitadas: boas para nomes longos. Empilhadas por série ou lado a lado. */
export function BarsH({ categories, series, fmt, colorOf, stacked = true, labels = true, onTip, onPick, active }: MarkProps) {
  const totals = categories.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i]), 0));
  const max = Math.max(1e-9, ...(stacked ? totals : series.flatMap((s) => s.values.map((v) => Math.max(0, v)))));
  return (
    <ul className="n-scroll h-full space-y-1.5 overflow-y-auto pr-1">
      {categories.map((cat, i) => {
        const dim = active && active !== cat.key;
        const segs = series.map((s, j) => ({ v: Math.max(0, s.values[i]), color: colorOf(j), key: s.key })).filter((s) => s.v > 0);
        return (
          <li key={cat.key} className={`flex items-center gap-2 text-xs ${onPick ? "cursor-pointer" : ""} ${dim ? "opacity-40" : ""}`}
            onClick={() => onPick?.(cat.key)}
            onMouseMove={(e) => onTip({ x: e.clientX, y: e.clientY, text: tipText(cat, series, i, fmt) })} onMouseLeave={() => onTip(null)}>
            <span className="w-[28%] max-w-40 shrink-0 truncate text-[var(--n-text-muted)]" title={cat.label}>{cat.label}</span>
            {stacked || series.length === 1 ? (
              <span className="flex h-3.5 min-w-0 flex-1 items-center">
                <span className="flex h-full gap-[2px]" style={{ width: `${(totals[i] / max) * 100}%` }}>
                  {segs.map((s, k) => (
                    <span key={s.key} className={`h-full ${k === segs.length - 1 ? "rounded-r-[4px]" : ""}`} style={{ flexGrow: s.v, background: s.color }} />
                  ))}
                </span>
                {labels && <span className="ml-1.5 shrink-0 tabular-nums text-[var(--n-text)]">{fmt(series.length === 1 ? series[0].values[i] : totals[i])}</span>}
              </span>
            ) : (
              <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                {series.map((s, j) => (
                  <span key={s.key} className="flex h-2 items-center">
                    <span className="h-full rounded-r-[3px]" style={{ width: `${(Math.max(0, s.values[i]) / max) * 100}%`, background: colorOf(j) }} />
                    {labels && <span className="ml-1 text-[10px] tabular-nums text-[var(--n-text-muted)]">{fmt(s.values[i])}</span>}
                  </span>
                ))}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const PAD = { l: 44, r: 8, t: 14, b: 22 };

/** Eixo de valores e grade recessivos; devolve a escala vertical. */
function useFrame(w: number, h: number, values: number[]) {
  const s = niceScale(Math.min(0, ...values), Math.max(0, ...values), values.every((v) => Number.isInteger(v)));
  const ph = Math.max(10, h - PAD.t - PAD.b), pw = Math.max(10, w - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + ph - ((v - s.lo) / (s.hi - s.lo)) * ph;
  return { s, ph, pw, y };
}
function Grid({ s, y, w }: { s: ReturnType<typeof niceScale>; y: (v: number) => number; w: number }) {
  return (
    <g aria-hidden>
      {s.ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={w - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--n-border)" strokeWidth={t === 0 ? 1.5 : 1} />
          <text x={PAD.l - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill="var(--n-text-faint)">{short(t)}</text>
        </g>
      ))}
    </g>
  );
}
/** Rótulos do eixo X sem encavalar: pula alguns quando não cabem. */
function XLabels({ categories, x, band, h }: { categories: Category[]; x: (i: number) => number; band: number; h: number }) {
  const longest = Math.max(...categories.map((c) => c.label.length), 1);
  const every = Math.max(1, Math.ceil((Math.min(longest, 14) * 6 + 6) / Math.max(band, 1)));
  return (
    <g aria-hidden>
      {categories.map((c, i) => (i % every === 0 ? (
        <text key={c.key} x={x(i)} y={h - 6} textAnchor="middle" fontSize={10} fill="var(--n-text-faint)">
          {c.label.length > 14 ? `${c.label.slice(0, 13)}…` : c.label}
        </text>
      ) : null))}
    </g>
  );
}

/** Colunas: boas para tempo e poucas categorias. */
export function Columns(p: MarkProps) {
  const { categories, series, fmt, colorOf, stacked = true, labels, onTip, onPick, active } = p;
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const n = categories.length;
  const totals = categories.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i]), 0));
  const values = stacked && series.length > 1 ? totals : series.flatMap((s) => s.values);
  const { s, pw, y } = useFrame(w, h, values);
  const band = pw / Math.max(n, 1);
  const barW = Math.max(2, Math.min(48, band * 0.7));
  const cx = (i: number) => PAD.l + band * i + band / 2;
  const grouped = !stacked && series.length > 1;
  const subW = grouped ? Math.max(1.5, (barW - 2 * (series.length - 1)) / series.length) : barW;
  return (
    <div ref={ref} className="relative h-full w-full">
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="Gráfico de colunas">
          <Grid s={s} y={y} w={w} />
          {categories.map((cat, i) => {
            const dim = active && active !== cat.key;
            let base = y(0);
            return (
              <g key={cat.key} opacity={dim ? 0.35 : 1}>
                {series.map((ser, j) => {
                  const v = ser.values[i];
                  if (grouped) {
                    const x0 = cx(i) - barW / 2 + j * (subW + 2);
                    const top = y(Math.max(0, v)), bottom = y(Math.min(0, v));
                    return <path key={ser.key} d={barPath(x0, top, subW, bottom - top, 3, v >= 0)} fill={colorOf(j)} />;
                  }
                  if (series.length === 1) {
                    const top = y(Math.max(0, v)), bottom = y(Math.min(0, v));
                    return <path key={ser.key} d={barPath(cx(i) - barW / 2, top, barW, bottom - top, 4, v >= 0)} fill={colorOf(j)} />;
                  }
                  // Empilhada: cada parte sobre a anterior, com 2px de folga entre elas e só a do topo arredondada.
                  if (v <= 0) return null;
                  const segH = y(0) - y(v);
                  const top = base - segH;
                  const first = base === y(0);
                  const isLast = series.slice(j + 1).every((x) => x.values[i] <= 0);
                  const d = barPath(cx(i) - barW / 2, top, barW, Math.max(0, segH - (first ? 0 : 2)), isLast ? 4 : 0, true);
                  base = top;
                  return <path key={ser.key} d={d} fill={colorOf(j)} />;
                })}
                {labels && (
                  <text x={cx(i)} y={y(Math.max(0, stacked ? totals[i] : Math.max(...series.map((x) => x.values[i])))) - 4} textAnchor="middle" fontSize={10} fill="var(--n-text)">
                    {fmt(series.length === 1 ? series[0].values[i] : totals[i])}
                  </text>
                )}
                <rect x={PAD.l + band * i} y={PAD.t} width={band} height={Math.max(0, h - PAD.t - PAD.b)} fill="transparent"
                  className={onPick ? "cursor-pointer" : ""} onClick={() => onPick?.(cat.key)}
                  onMouseMove={(e) => onTip({ x: e.clientX, y: e.clientY, text: tipText(cat, series, i, fmt) })} onMouseLeave={() => onTip(null)} />
              </g>
            );
          })}
          <XLabels categories={categories} x={cx} band={band} h={h} />
        </svg>
      )}
    </div>
  );
}

/** Linha: uma ou mais séries ao longo do eixo, com mira ao passar o mouse. */
export function Lines({ categories, series, fmt, colorOf, labels, onTip, onPick, active }: MarkProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = categories.length;
  const { s, pw, y } = useFrame(w, h, series.flatMap((x) => x.values));
  const band = pw / Math.max(n, 1);
  const cx = (i: number) => PAD.l + band * i + band / 2;
  const dots = n <= 40;
  const pick = active ? categories.findIndex((c) => c.key === active) : -1;
  return (
    <div ref={ref} className="relative h-full w-full" onMouseLeave={() => { setHover(null); onTip(null); }}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="Gráfico de linha">
          <Grid s={s} y={y} w={w} />
          {(hover ?? (pick >= 0 ? pick : null)) !== null && (
            <line x1={cx(hover ?? pick)} x2={cx(hover ?? pick)} y1={PAD.t} y2={h - PAD.b} stroke="var(--n-text-faint)" strokeDasharray="3 3" />
          )}
          {series.map((ser, j) => (
            <g key={ser.key}>
              <polyline fill="none" stroke={colorOf(j)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
                points={ser.values.map((v, i) => `${cx(i)},${y(v)}`).join(" ")} />
              {ser.values.map((v, i) => (dots || i === hover ? (
                <circle key={i} cx={cx(i)} cy={y(v)} r={i === hover ? 4.5 : 3.5} fill={colorOf(j)} stroke="var(--n-bg)" strokeWidth={2} />
              ) : null))}
              {labels && series.length === 1 && ser.values.map((v, i) => (n <= 16 ? (
                <text key={`t${i}`} x={cx(i)} y={y(v) - 8} textAnchor="middle" fontSize={10} fill="var(--n-text)">{fmt(v)}</text>
              ) : null))}
            </g>
          ))}
          {categories.map((cat, i) => (
            <rect key={cat.key} x={PAD.l + band * i} y={PAD.t} width={band} height={Math.max(0, h - PAD.t - PAD.b)} fill="transparent"
              className={onPick ? "cursor-pointer" : ""} onClick={() => onPick?.(cat.key)}
              onMouseMove={(e) => { setHover(i); onTip({ x: e.clientX, y: e.clientY, text: tipText(cat, series, i, fmt) }); }} />
          ))}
          <XLabels categories={categories} x={cx} band={band} h={h} />
        </svg>
      )}
    </div>
  );
}

/** Rosca: partes de um todo, até 6 fatias, com o total no meio e a legenda ao lado. */
export function Donut({ categories, series, fmt, colorOf, onTip, onPick, active }: MarkProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const values = categories.map((_, i) => Math.max(0, series[0]?.values[i] ?? 0));
  const total = values.reduce((a, b) => a + b, 0);
  const side = w >= 300;
  const size = Math.max(60, Math.min(side ? w * 0.5 : w, side ? h : h * 0.6));
  const r = size / 2 - 4, inner = r * 0.62;
  let angle = -Math.PI / 2;
  const arcs = values.map((v, i) => {
    const a0 = angle, a1 = angle + (total ? (v / total) * Math.PI * 2 : 0);
    angle = a1;
    return { i, a0, a1, v };
  });
  const pt = (a: number, rad: number) => `${size / 2 + rad * Math.cos(a)},${size / 2 + rad * Math.sin(a)}`;
  const arcPath = (a0: number, a1: number) => {
    if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4;
    const big = a1 - a0 > Math.PI ? 1 : 0;
    return `M${pt(a0, r)}A${r},${r} 0 ${big} 1 ${pt(a1, r)}L${pt(a1, inner)}A${inner},${inner} 0 ${big} 0 ${pt(a0, inner)}Z`;
  };
  const pct = (v: number) => (total ? `${Math.round((v / total) * 100)}%` : "0%");
  return (
    <div ref={ref} className={`flex h-full w-full items-center gap-3 ${side ? "flex-row" : "flex-col"}`}>
      {w > 0 && (
        <svg width={size} height={size} role="img" aria-label="Gráfico de rosca" className="shrink-0">
          {arcs.map((a) => (a.v > 0 ? (
            <path key={a.i} d={arcPath(a.a0, a.a1)} fill={colorOf(a.i)} stroke="var(--n-bg)" strokeWidth={2}
              opacity={active && active !== categories[a.i].key ? 0.35 : 1} className={onPick ? "cursor-pointer" : ""}
              onClick={() => onPick?.(categories[a.i].key)}
              onMouseMove={(e) => onTip({ x: e.clientX, y: e.clientY, text: `${categories[a.i].label}: ${fmt(a.v)} (${pct(a.v)})` })} onMouseLeave={() => onTip(null)} />
          ) : null))}
          <text x={size / 2} y={size / 2 - 2} textAnchor="middle" fontSize={Math.max(12, size / 7)} fontWeight={600} fill="var(--n-text)">{fmt(total)}</text>
          <text x={size / 2} y={size / 2 + Math.max(12, size / 9)} textAnchor="middle" fontSize={10} fill="var(--n-text-faint)">total</text>
        </svg>
      )}
      <ul className="n-scroll min-w-0 flex-1 space-y-1 overflow-y-auto text-xs" style={{ maxHeight: side ? h : h * 0.4 }}>
        {categories.map((c, i) => (
          <li key={c.key} className={`flex items-center gap-1.5 ${onPick ? "cursor-pointer" : ""} ${active && active !== c.key ? "opacity-40" : ""}`} onClick={() => onPick?.(c.key)}>
            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: colorOf(i) }} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[var(--n-text-muted)]" title={c.label}>{c.label}</span>
            <span className="tabular-nums">{fmt(values[i])}</span>
            <span className="w-9 text-right tabular-nums text-[var(--n-text-faint)]">{pct(values[i])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Número em destaque. */
export function BigNumber({ value, sub, color }: { value: string; sub?: string; color?: string }) {
  return (
    <div className="flex h-full flex-col justify-center">
      <p className="truncate text-3xl font-semibold tabular-nums" style={color ? { color } : undefined}>{value}</p>
      {sub && <p className="truncate text-xs text-[var(--n-text-faint)]">{sub}</p>}
    </div>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="n-scroll h-full overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-[var(--n-bg)]">
          <tr>{head.map((h, i) => <th key={i} className={`border-b border-[var(--n-border)] py-1 pr-2 font-medium text-[var(--n-text-muted)] ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr>
        </thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`py-0.5 pr-2 ${j ? "text-right tabular-nums" : ""}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
