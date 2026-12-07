import { describe, expect, it } from "vitest";
import { addDay, coverage, dayIndex, drawnSpan, isWeekend, lanes, moveSpan, place, resizeSpan, shiftStamp, spanLabel } from "@/lib/timeline";

describe("dias", () => {
  it("conta e soma dias atravessando meses e anos", () => {
    expect(addDay("2027-02-27", 2)).toBe("2027-03-01");
    expect(addDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(dayIndex("2027-03-01", "2027-02-27")).toBe(-2);
    expect(dayIndex("2027-03-01", "2027-03-30T10:00")).toBe(29);
    expect(shiftStamp("2027-03-01T09:30", 3)).toBe("2027-03-04T09:30");
  });
  it("fim de semana", () => {
    expect(isWeekend("2027-03-06")).toBe(true);  // sábado
    expect(isWeekend("2027-03-08")).toBe(false); // segunda
  });
});

describe("mover, esticar e desenhar", () => {
  const s = { start: "2027-03-01", end: "2027-03-30" };
  it("move o período inteiro", () => {
    expect(moveSpan(s, -3)).toEqual({ start: "2027-02-26", end: "2027-03-27" });
  });
  it("estica as pontas sem inverter", () => {
    expect(resizeSpan(s, "end", 2)).toEqual({ start: "2027-03-01", end: "2027-04-01" });
    expect(resizeSpan(s, "start", -1)).toEqual({ start: "2027-02-28", end: "2027-03-30" });
    expect(resizeSpan(s, "end", -40)).toEqual({ start: "2027-03-01", end: "2027-03-01" });
    expect(resizeSpan(s, "start", 40)).toEqual({ start: "2027-03-30", end: "2027-03-30" });
  });
  it("desenha em qualquer direção", () => {
    expect(drawnSpan("2027-03-01", 5, 2)).toEqual({ start: "2027-03-03", end: "2027-03-06" });
    expect(drawnSpan("2027-03-01", 4, 4)).toEqual({ start: "2027-03-05", end: "2027-03-05" });
  });
});

describe("place", () => {
  it("dentro, cortado, antes e depois da janela", () => {
    expect(place("2027-03-01", 10, { start: "2027-03-02", end: "2027-03-04" })).toEqual({ side: "in", from: 1, to: 3, cutStart: false, cutEnd: false });
    expect(place("2027-03-01", 10, { start: "2027-02-20", end: "2027-03-20" })).toEqual({ side: "in", from: 0, to: 9, cutStart: true, cutEnd: true });
    expect(place("2027-03-01", 10, { start: "2027-02-01", end: "2027-02-28" })).toEqual({ side: "before" });
    expect(place("2027-03-01", 10, { start: "2027-03-11", end: "2027-03-12" })).toEqual({ side: "after" });
  });
});

describe("lanes e coverage", () => {
  const it2 = (id: string, start: string, end: string) => ({ id, span: { start, end } });
  it("períodos que se cruzam vão para linhas diferentes", () => {
    const l = lanes([it2("a", "2027-03-01", "2027-03-10"), it2("b", "2027-03-05", "2027-03-07"), it2("c", "2027-03-11", "2027-03-12")]);
    expect(l.map((x) => x.map((i) => i.id))).toEqual([["a", "c"], ["b"]]);
  });
  it("encostado no mesmo dia também cruza", () => {
    const l = lanes([it2("a", "2027-03-01", "2027-03-10"), it2("b", "2027-03-10", "2027-03-12")]);
    expect(l).toHaveLength(2);
  });
  it("conta quantos estão fora em cada dia", () => {
    expect(coverage([{ start: "2027-03-01", end: "2027-03-03" }, { start: "2027-03-02", end: "2027-03-08" }], "2027-03-01", 5)).toEqual([1, 2, 2, 1, 1]);
  });
});

describe("spanLabel", () => {
  it("formata o período", () => {
    expect(spanLabel({ start: "2027-03-01", end: "2027-03-30" }, false, 2027)).toBe("01/03 → 30/03");
    expect(spanLabel({ start: "2027-03-01", end: "2027-03-01" }, false, 2027)).toBe("01/03");
    expect(spanLabel({ start: "2027-03-01", end: "2027-03-01" }, true, 2026)).toBe("01/03/2027 → em aberto");
  });
});
