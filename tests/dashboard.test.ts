import { describe, expect, it } from "vitest";
import type { ColumnSchema, DatabaseRow } from "@/components/database/types";
import type { Ctx } from "@/components/database/values";
import { CREATED, DONE, aggregate, contrastRatio, normalizeHex, chartName, chartRows, defaultDashboard, formatMeasure, inCategory, measureOf, normalizeCharts, type DashChart } from "@/lib/dashboard";
import { autoPlace, clampBox, compact, moveTo, resizeTo, type Box } from "@/lib/dashboardLayout";

const schema: ColumnSchema[] = [
  { id: "title", name: "Tarefa", type: "title" },
  { id: "st", name: "Status", type: "status", options: [
    { id: "todo", value: "A fazer", color: "", group: "todo" },
    { id: "doing", value: "Em andamento", color: "", group: "in_progress" },
    { id: "done", value: "Concluído", color: "", group: "complete" },
  ] },
  { id: "who", name: "Responsável", type: "person" },
  { id: "due", name: "Prazo", type: "date" },
  { id: "val", name: "Valor", type: "number", numberFormat: "real" as any },
  { id: "tags", name: "Tags", type: "multi_select", options: [{ id: "a", value: "Alfa", color: "" }, { id: "b", value: "Beta", color: "" }] },
];
const ctx: Ctx = { schema, related: {}, userLabel: () => "" };
const row = (id: string, p: Record<string, any>, created_at = "2026-11-20"): DatabaseRow =>
  ({ id, workspace_id: "w", parent_id: "db", title: `T${id}`, icon: null, cover: null, position: 0, is_database: false, row_properties: p, created_at });
const rows = [
  row("1", { st: "todo", who: [{ name: "Ana" }], due: { start: "2026-11-20" }, val: 100, tags: ["a"] }, "2026-09-03"),
  row("2", { st: "doing", who: [{ name: "Ana" }, { name: "Bia" }], due: { start: "2026-12-01" }, val: 50, tags: ["a", "b"] }, "2026-11-05"),
  row("3", { st: "done", who: [{ name: "Bia" }], due: { start: "2026-11-01" }, val: 30 }, "2026-11-06"),
  row("4", { who: [], val: null }, "2026-11-20"),
];
const c = (p: Partial<DashChart>): DashChart => ({ id: "x", type: "bar", ...p });

describe("aggregate", () => {
  it("contagem por status na ordem das opções, Sem valor no fim", () => {
    const a = aggregate(rows, c({ x: "st" }), ctx);
    expect(a.categories.map((k) => k.label)).toEqual(["A fazer", "Em andamento", "Concluído", "Sem valor"]);
    expect(a.series[0].values).toEqual([1, 1, 1, 1]);
  });
  it("pessoa conta para cada um e ordena do maior para o menor", () => {
    const a = aggregate(rows, c({ x: "who" }), ctx);
    expect(a.categories.map((k) => k.label)).toEqual(["Ana", "Bia", "Sem valor"]);
    expect(a.series[0].values).toEqual([2, 2, 1]);
  });
  it("soma, média, mínimo e máximo ignoram vazios", () => {
    const by = (fn: any) => aggregate(rows, c({ x: DONE, measure: { fn, col: "val" } }), ctx).series[0].values;
    expect(by("sum")).toEqual([150, 30]);
    expect(by("avg")).toEqual([75, 30]);
    expect(by("min")).toEqual([50, 30]);
    expect(by("max")).toEqual([100, 30]);
    expect(measureOf(rows, c({ type: "number", measure: { fn: "avg", col: "val" } }), ctx)).toBeCloseTo(60);
  });
  it("datas por mês em ordem e sem buracos", () => {
    const a = aggregate(rows, c({ type: "line", x: CREATED, bucket: "month" }), ctx);
    expect(a.categories.map((k) => k.label)).toEqual(["set/26", "out/26", "nov/26"]);
    expect(a.series[0].values).toEqual([1, 0, 3]);
  });
  it("datas por semana começam na segunda-feira", () => {
    const a = aggregate(rows.slice(1), c({ type: "column", x: CREATED, bucket: "week" }), ctx);
    expect(a.categories.map((k) => k.key)).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);
    expect(a.series[0].values).toEqual([2, 0, 1]);
  });
  it("datas da coluna por dia, com Sem valor no fim", () => {
    const a = aggregate(rows, c({ x: "due", bucket: "day" }), ctx);
    expect(a.categories.length).toBe(32); // 01/11 a 01/12 + Sem valor
    expect(a.categories.at(-1)!.label).toBe("Sem valor");
  });
  it("séries: dividir por situação", () => {
    const a = aggregate(rows, c({ x: "who", series: DONE }), ctx);
    expect(a.series.map((s) => s.name)).toEqual(["Em aberto", "Concluídas"]);
    expect(a.series[0].values).toEqual([2, 1, 1]); // Ana, Bia, Sem valor
    expect(a.series[1].values).toEqual([0, 1, 0]);
  });
  it("multi-seleção como série", () => {
    const a = aggregate(rows, c({ x: "st", series: "tags", measure: { fn: "sum", col: "val" } }), ctx);
    expect(a.series.map((s) => s.name)).toEqual(["Alfa", "Beta", "Sem valor"]);
    expect(a.series[0].values.slice(0, 2)).toEqual([100, 50]);
  });
  it("limite junta o resto em Outros (contagem e soma)", () => {
    const many = Array.from({ length: 8 }, (_, i) => row(String(i), { who: [{ name: `P${i}` }], val: i + 1 }));
    const a = aggregate(many, c({ x: "who", limit: 3, measure: { fn: "sum", col: "val" } }), ctx);
    expect(a.categories.map((k) => k.label)).toEqual(["P7", "P6", "Outros"]);
    expect(a.series[0].values).toEqual([8, 7, 21]);
    const avg = aggregate(many, c({ x: "who", limit: 3, measure: { fn: "avg", col: "val" } }), ctx);
    expect(avg.categories.map((k) => k.label)).toEqual(["P7", "P6", "P5"]);
  });
  it("ordenar por nome", () => {
    const a = aggregate(rows, c({ x: "who", sort: "label" }), ctx);
    expect(a.categories.map((k) => k.label)).toEqual(["Ana", "Bia", "Sem valor"]);
  });
  it("coluna excluída não quebra", () => {
    expect(aggregate(rows, c({ x: "sumiu" }), ctx)).toEqual({ categories: [], series: [] });
  });
});

describe("chartRows e inCategory", () => {
  it("recorte fixo e filtros próprios", () => {
    expect(chartRows(rows, { only: "open" }, ctx, "2026-11-25").map((r) => r.id)).toEqual(["1", "2", "4"]);
    expect(chartRows(rows, { only: "done" }, ctx, "2026-11-25").map((r) => r.id)).toEqual(["3"]);
    expect(chartRows(rows, { only: "overdue" }, ctx, "2026-11-25").map((r) => r.id)).toEqual(["1"]);
    expect(chartRows(rows, { filters: [{ id: "f", prop: "val", op: "gt", value: 40 }] }, ctx, "2026-11-25").map((r) => r.id)).toEqual(["1", "2"]);
  });
  it("clique numa categoria filtra as linhas", () => {
    expect(rows.filter((r) => inCategory(r, "who", undefined, "Bia", ctx)).map((r) => r.id)).toEqual(["2", "3"]);
    expect(rows.filter((r) => inCategory(r, CREATED, "month", "2026-11", ctx)).length).toBe(3);
  });
});

describe("nomes e formatos", () => {
  it("título automático", () => {
    expect(chartName(c({ x: "st" }), schema)).toBe("Contagem por status");
    expect(chartName(c({ x: CREATED, measure: { fn: "sum", col: "val" } }), schema)).toBe("Soma de Valor por data de criação");
    expect(chartName(c({ title: " Meu " }), schema)).toBe("Meu");
  });
  it("usa o formato da coluna", () => {
    expect(formatMeasure(3, c({}), schema)).toBe("3");
    expect(formatMeasure(1.234, c({ measure: { fn: "avg", col: "val" } }), schema)).toMatch(/1,23/);
  });
});

describe("normalizeCharts", () => {
  it("sem nada salvo: cartões no topo e os gráficos de antes", () => {
    const d = defaultDashboard(schema);
    expect(d.map((x) => x.type)).toEqual(["number", "number", "number", "number", "on_time", "bar", "bar", "overdue_weeks", "status_time"]);
    expect(d.filter((x) => x.layout!.y === 0).length).toBe(5);
    expect(d.find((x) => x.id === "c_person")!.series).toBe(DONE);
    expect(d.find((x) => x.id === "c_status")!.series).toBeUndefined();
    expect(normalizeCharts(undefined, schema)).toEqual(d);
  });
  it("formato antigo vira o novo, sem perder gráficos", () => {
    const out = normalizeCharts([{ id: "k1", kind: "group", col: "who" }, { id: "k2", kind: "created_weeks" }], schema);
    expect(out.filter((x) => x.type === "number" || x.type === "on_time").length).toBe(5);
    expect(out.find((x) => x.id === "k1")).toMatchObject({ type: "bar", x: "who", series: DONE });
    expect(out.find((x) => x.id === "k2")).toMatchObject({ type: "column", x: CREATED, bucket: "week" });
    expect(noOverlap(out.map((x) => x.layout!))).toBe(true);
  });
  it("formato novo fica como está", () => {
    const saved: DashChart[] = [{ id: "a", type: "line", x: "due", layout: { x: 0, y: 0, w: 12, h: 4 } }];
    expect(normalizeCharts(saved, schema)).toEqual(saved);
  });
});

const noOverlap = (bs: Box[]) => bs.every((a, i) => bs.every((b, j) => i === j || !(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)));
const it6 = (id: string, layout: Box) => ({ id, type: "bar", layout });

describe("layout", () => {
  it("autoPlace preenche lado a lado", () => {
    const out = autoPlace([{ id: "a", type: "bar" }, { id: "b", type: "bar" }, { id: "c", type: "number" }], (t) => (t === "number" ? { w: 3, h: 2 } : { w: 6, h: 4 }));
    expect(out.map((x) => x.layout)).toEqual([{ x: 0, y: 0, w: 6, h: 4 }, { x: 6, y: 0, w: 6, h: 4 }, { x: 0, y: 4, w: 3, h: 2 }]);
  });
  it("clampBox respeita a grade", () => {
    expect(clampBox({ x: 11, y: -2, w: 4, h: 20 })).toEqual({ x: 8, y: 0, w: 4, h: 8 });
    expect(clampBox({ x: 0, y: 0, w: 1, h: 1 })).toEqual({ x: 0, y: 0, w: 2, h: 2 });
  });
  it("compact sobe quem ficou com buraco em cima", () => {
    const out = compact([it6("a", { x: 0, y: 5, w: 6, h: 4 })]);
    expect(out[0].layout.y).toBe(0);
  });
  it("mover para cima de outro empurra o outro para baixo", () => {
    const items = [it6("a", { x: 0, y: 0, w: 6, h: 4 }), it6("b", { x: 6, y: 0, w: 6, h: 4 })];
    const out = moveTo(items, "b", 0, 0);
    expect(out.find((x) => x.id === "b")!.layout).toMatchObject({ x: 0, y: 0 });
    expect(out.find((x) => x.id === "a")!.layout).toMatchObject({ x: 0, y: 4 });
    expect(noOverlap(out.map((x) => x.layout))).toBe(true);
  });
  it("redimensionar não sobrepõe", () => {
    const items = [it6("a", { x: 0, y: 0, w: 6, h: 4 }), it6("b", { x: 6, y: 0, w: 6, h: 4 }), it6("c", { x: 0, y: 4, w: 12, h: 2 })];
    const out = resizeTo(items, "a", 12, 6);
    expect(out.find((x) => x.id === "a")!.layout).toEqual({ x: 0, y: 0, w: 12, h: 6 });
    expect(noOverlap(out.map((x) => x.layout))).toBe(true);
  });
});

describe("cores livres", () => {
  it("normaliza hex", () => {
    expect(normalizeHex("#3B80D9")).toBe("#3b80d9");
    expect(normalizeHex("abc")).toBe("#aabbcc");
    expect(normalizeHex(" 274566 ")).toBe("#274566");
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("azul")).toBeNull();
  });
  it("contraste WCAG", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrastRatio("#767676", "#ffffff")).toBeGreaterThan(4.5);
  });
});
