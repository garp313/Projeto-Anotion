"use client";
// Escolha de cor de um gráfico: paleta do tema, cores usadas recentemente e cor livre em hex, com o contraste no fundo.
import { useEffect, useRef, useState } from "react";
import { HEX, contrastRatio, normalizeHex, type ChartColor } from "@/lib/dashboard";
import { paint, vizColor } from "./marks";

const RECENT_KEY = "dash-recent-colors";
const RECENT_MAX = 8;

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((c) => typeof c === "string" && HEX.test(c)).slice(0, RECENT_MAX) : [];
  } catch { return []; }
}

/** Guarda uma cor livre no topo da lista de recentes (sem repetir). */
export function rememberColor(hex: string) {
  const next = [hex, ...readRecent().filter((c) => c !== hex)].slice(0, RECENT_MAX);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* armazenamento indisponível */ }
  window.dispatchEvent(new Event(RECENT_KEY));
}

function useRecent() {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    const load = () => setList(readRecent());
    load();
    window.addEventListener(RECENT_KEY, load);
    window.addEventListener("storage", load);
    return () => { window.removeEventListener(RECENT_KEY, load); window.removeEventListener("storage", load); };
  }, []);
  return list;
}

/** Resolve "var(--viz-n)" ou "#hex" para "#rrggbb" com o tema atual. */
function resolveHex(css: string): string | null {
  if (typeof window === "undefined") return null;
  const m = css.match(/^var\((--[\w-]+)\)$/);
  const raw = m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]) : css;
  return normalizeHex(raw);
}

const swatch = (on: boolean) => `h-6 w-6 shrink-0 rounded-full border-2 ${on ? "border-[var(--n-text)]" : "border-transparent"}`;

export function ColorPicker({ value, onChange, fallback = 0, allowDefault = false, label = "Cor" }: {
  value: ChartColor | undefined; onChange: (v: ChartColor | undefined) => void;
  /** Posição da paleta usada quando não há escolha. */
  fallback?: number;
  /** Mostra a opção "padrão" (sem cor própria), como no número dos indicadores. */
  allowDefault?: boolean;
  label?: string;
}) {
  const recent = useRecent();
  const current = value === undefined && allowDefault ? null : paint(value, fallback);
  const [hex, setHex] = useState("");
  const [, setTheme] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const currentHex = current ? resolveHex(current) : null;
  const selectedIdx = typeof value === "number" ? value : value === undefined && !allowDefault ? fallback : -1;

  // Mantém o campo hex igual à cor escolhida; acompanha a troca de tema (as cores da paleta mudam).
  useEffect(() => { setHex(currentHex ?? ""); }, [currentHex]);
  useEffect(() => {
    const obs = new MutationObserver(() => setTheme((t) => t + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  // O "change" nativo só dispara quando o seletor do sistema fecha: é aí que a cor entra nas recentes.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const done = () => { const h = normalizeHex(el.value); if (h) rememberColor(h); };
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, []);

  // Arrastar no seletor do sistema dispara muitas mudanças: mostra na hora e grava só depois de uma pausa.
  const [live, setLive] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null);
  const changeRef = useRef(onChange);
  useEffect(() => { changeRef.current = onChange; });
  const drag = (h: string) => {
    setLive(h); pending.current = h;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { pending.current = null; changeRef.current(h); setLive(null); }, 250);
  };
  // Fechou o editor no meio da pausa: grava a última cor mesmo assim.
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (pending.current) changeRef.current(pending.current);
  }, []);

  const commitHex = (v: string) => {
    const h = normalizeHex(v);
    if (!h) { setHex(currentHex ?? ""); return; }
    onChange(h); rememberColor(h);
  };

  const bg = resolveHex("var(--n-bg)");
  const ratio = currentHex && bg ? contrastRatio(currentHex, bg) : null;

  return (
    <div className="space-y-2" role="group" aria-label={label}>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`${label}: paleta`}>
        {allowDefault && (
          <button type="button" role="radio" aria-checked={value === undefined} aria-label="Cor padrão" title="Cor padrão do texto"
            onClick={() => onChange(undefined)} className={`${swatch(value === undefined)} bg-[var(--n-text)]`} />
        )}
        {Array.from({ length: 6 }, (_, i) => (
          <button key={i} type="button" role="radio" aria-checked={selectedIdx === i} aria-label={`Cor ${i + 1}`}
            onClick={() => onChange(i)} className={swatch(selectedIdx === i)} style={{ background: vizColor(i) }} />
        ))}
      </div>

      {recent.length > 0 && (
        <div>
          <p className="mb-1 text-[11px] text-[var(--n-text-faint)]">Usadas recentemente</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`${label}: recentes`}>
            {recent.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={`Cor ${c}`} title={c}
                onClick={() => { onChange(c); rememberColor(c); }} className={swatch(value === c)} style={{ background: c }} />
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <input ref={inputRef} type="color" aria-label={`${label}: escolher no seletor`} title="Abrir o seletor de cores"
          value={live ?? currentHex ?? "#000000"} onChange={(e) => drag(e.target.value.toLowerCase())}
          className="h-7 w-9 shrink-0 cursor-pointer rounded border border-[var(--n-border)] bg-transparent p-0.5" />
        <span className="text-xs text-[var(--n-text-faint)]">#</span>
        <input aria-label={`${label}: código hex`} value={hex.replace(/^#/, "")} maxLength={7} spellCheck={false}
          onChange={(e) => setHex(e.target.value)} onFocus={(e) => e.target.select()} onMouseUp={(e) => e.preventDefault()} onBlur={(e) => commitHex(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") commitHex((e.target as HTMLInputElement).value); }}
          placeholder="3b80d9"
          className="w-20 rounded border border-[var(--n-border)] bg-transparent px-1.5 py-1 font-mono text-xs uppercase outline-none focus:border-[var(--n-accent)]" />
        {ratio !== null && (
          <span className={`text-[11px] ${ratio >= 3 ? "text-[var(--n-text-faint)]" : "text-amber-500"}`}
            title="Contraste com o fundo do cartão. Para números e barras, o ideal é 3:1 ou mais.">
            contraste {ratio.toFixed(1).replace(".", ",")}:1{ratio < 3 ? " (baixo)" : ""}
          </span>
        )}
      </div>
    </div>
  );
}
