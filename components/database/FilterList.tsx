"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import type { Filter, FilterOp, PropType } from "./types";
import { newId } from "./types";
import { OP_LABEL, opNeedsValue, opsFor } from "./values";
import type { Db } from "./useDatabase";
import { Choice, Pop, PropIcon, menuItem } from "./ui";
import { DateText } from "./DatePicker";

/** Rascunho local: gravar a cada tecla perdia letras e disparava uma requisição por caractere. */
export function DraftInput({ value, onCommit, ...rest }: { value: string; onCommit: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value">) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(onCommit);
  latest.current = onCommit;
  useEffect(() => () => clearTimeout(timer.current), []);
  const commit = (v: string) => { clearTimeout(timer.current); if (v !== value) latest.current(v); };
  return (
    <input {...rest} value={draft} onBlur={() => commit(draft)}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => latest.current(v), 250);
      }} />
  );
}

function FilterValue({ f, db, onChange }: { f: Filter; db: Db; onChange: (v: any) => void }) {
  const col = db.schema.find((c) => c.id === f.prop);
  if (!col || !opNeedsValue(f.op)) return null;
  if (col.type === "select" || col.type === "status") {
    return <Choice plain label="Valor" value={f.value ?? ""} onChange={onChange} options={(col.options ?? []).map((o) => ({ value: o.id, label: o.value }))} />;
  }
  if (["date", "created_time", "last_edited_time"].includes(col.type)) {
    return <span className="w-24"><DateText key={f.prop} label="Valor" value={f.value ?? ""} onCommit={onChange}
      className="w-full rounded bg-[var(--n-bg)]/70 px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-[var(--n-accent)]" /></span>;
  }
  const isNum = col.type === "number" || col.type === "unique_id";
  return (
    <DraftInput key={f.prop} aria-label="Valor" type={isNum ? "number" : "text"} value={f.value ?? ""}
      onCommit={onChange} placeholder="Valor"
      className="w-28 min-w-0 rounded bg-[var(--n-bg)]/70 px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-[var(--n-accent)]" />
  );
}

const pill = "flex min-w-0 items-center gap-0.5 rounded-full border border-[var(--n-accent)]/35 bg-[var(--n-accent)]/10 py-0.5 pl-1.5 pr-1 text-xs";

/** Pílulas de filtro (propriedade, condição, valor) e "+ Adicionar filtro". Usada pela visão e por cada gráfico. */
export function FilterList({ db, filters, mode, onChange, children }: {
  db: Db; filters: Filter[]; mode: "and" | "or";
  onChange: (filters: Filter[], mode: "and" | "or") => void;
  /** Depois do botão de adicionar (ex.: Limpar e a contagem). */
  children?: React.ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  const patch = (id: string, p: Partial<Filter>) => onChange(filters.map((f) => (f.id === id ? { ...f, ...p } : f)), mode);
  const add = (prop: string, type: PropType) => {
    setAdding(false);
    onChange([...filters, { id: newId("f_"), prop, op: opsFor(type)[0], value: "" }], mode);
  };
  const props = db.schema.map((c) => ({ value: c.id, label: c.name }));
  return (
    <div role="group" aria-label="Filtros" className="flex flex-wrap items-center gap-1.5 text-xs">
      {filters.map((f, i) => (
        <Fragment key={f.id}>
          {i === 1 && (
            <Choice plain label="Combinação" width={90} value={mode} onChange={(m) => onChange(filters, m)}
              options={[{ value: "and", label: "E" }, { value: "or", label: "Ou" }]} />
          )}
          {i > 1 && <span className="px-1 text-[var(--n-text-muted)]">{mode === "and" ? "E" : "Ou"}</span>}
          <span className={pill}>
            <Choice plain label="Propriedade" value={f.prop} options={props}
              onChange={(id) => { const c = db.schema.find((x) => x.id === id)!; patch(f.id, { prop: id, op: opsFor(c.type)[0], value: "" }); }} />
            <Choice plain label="Condição" value={f.op} onChange={(op: FilterOp) => patch(f.id, { op })}
              options={opsFor(db.schema.find((c) => c.id === f.prop)?.type ?? "text").map((o) => ({ value: o, label: OP_LABEL[o] }))} />
            <FilterValue f={f} db={db} onChange={(value) => patch(f.id, { value })} />
            <button type="button" aria-label="Remover filtro" className="rounded-full p-0.5 hover:bg-[var(--n-active)]"
              onClick={() => onChange(filters.filter((x) => x.id !== f.id), mode)}><X size={12} /></button>
          </span>
        </Fragment>
      ))}
      <Pop open={adding} onOpenChange={setAdding} width={220}
        triggerClass="flex items-center gap-1 rounded-full border border-dashed border-[var(--n-border)] px-2 py-1 text-[var(--n-text-muted)] hover:bg-[var(--n-hover)]"
        trigger={<><Plus size={12} /> Adicionar filtro</>}>
        {db.schema.map((c) => (
          <button key={c.id} type="button" className={menuItem} onClick={() => add(c.id, c.type)}>
            <PropIcon type={c.type} /> <span className="truncate">{c.name}</span>
          </button>
        ))}
      </Pop>
      {children}
    </div>
  );
}
