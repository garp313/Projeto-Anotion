import { describe, expect, it } from "vitest";
import { evalFormula } from "@/components/database/formula";

// Como values.ts entrega uma data à fórmula: o início, com o fim anexado.
const period = (start: string, end: string | null) => Object.assign(new Date(`${start}T00:00:00`), { end: end ? new Date(`${end}T00:00:00`) : null });
const DIAS = 'dateBetween(dateEnd(prop("Período")), prop("Período"), "days") + 1';

describe("dateStart e dateEnd", () => {
  it("conta os dias de um período, incluindo o primeiro e o último", () => {
    expect(evalFormula(DIAS, () => period("2027-03-01", "2027-03-30")).value).toBe(30);
  });
  it("um dia só conta 1", () => {
    expect(evalFormula(DIAS, () => period("2027-03-01", null)).value).toBe(1);
  });
  it("o início continua igual para fórmulas antigas", () => {
    expect(evalFormula('formatDate(prop("Período"))', () => period("2027-03-01", "2027-03-30")).value).toBe("01/03/2027");
    expect(evalFormula('formatDate(dateStart(prop("Período")))', () => period("2027-03-01", "2027-03-30")).value).toBe("01/03/2027");
    expect(evalFormula('formatDate(dateEnd(prop("Período")))', () => period("2027-03-01", "2027-03-30")).value).toBe("30/03/2027");
  });
});
