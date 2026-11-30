import { describe, expect, it } from "vitest";
import { addDays, completedAt, elapsed, formatDuration, slaDue, startTimer, statusDurations, stopTimer, withSla, type Sla } from "@/lib/sla";

const sla: Sla = { col: "prio", due: "due", days: { high: 1, medium: 3, low: 0 }, business: false };

describe("addDays", () => {
  it("dias corridos", () => {
    expect(addDays("2026-11-27", 3, false)).toBe("2026-11-30");
  });
  it("dias úteis pulam o fim de semana", () => {
    expect(addDays("2026-11-27", 1, true)).toBe("2026-11-30"); // sexta + 1 útil = segunda
    expect(addDays("2026-11-30", 5, true)).toBe("2026-12-07");
    expect(addDays("2026-11-28", 0, true)).toBe("2026-11-30"); // sábado + 0 cai na segunda
  });
});

describe("slaDue", () => {
  it("preenche pelo prazo da prioridade", () => {
    expect(slaDue(sla, { prio: "medium" }, "2026-11-30")).toEqual({ start: "2026-12-03" });
    expect(slaDue(sla, { prio: "low" }, "2026-11-30")).toEqual({ start: "2026-11-30" });
  });
  it("não mexe em prazo já definido, sem prioridade ou sem SLA", () => {
    expect(slaDue(sla, { prio: "high", due: { start: "2026-12-25" } }, "2026-11-30")).toBeNull();
    expect(slaDue(sla, { prio: "outra" }, "2026-11-30")).toBeNull();
    expect(slaDue(sla, {}, "2026-11-30")).toBeNull();
    expect(slaDue(null, { prio: "high" }, "2026-11-30")).toBeNull();
  });
  it("withSla devolve a linha com o prazo", () => {
    expect(withSla(sla, { prio: "high", x: 1 }, "2026-11-30")).toEqual({ prio: "high", x: 1, due: { start: "2026-12-01" } });
    expect(withSla(sla, { x: 1 }, "2026-11-30")).toEqual({ x: 1 });
  });
});

describe("statusDurations", () => {
  const H = 3_600_000;
  const t0 = "2026-11-30T10:00:00.000Z";
  const at = (h: number) => new Date(Date.parse(t0) + h * H).toISOString();
  it("soma o tempo em cada status até agora", () => {
    const d = statusDurations(t0, "Concluído", [
      { from: "A fazer", to: "Em andamento", at: at(2) },
      { from: "Em andamento", to: "Bloqueado", at: at(5) },
      { from: "Bloqueado", to: "Em andamento", at: at(6) },
      { from: "Em andamento", to: "Concluído", at: at(10) },
    ], Date.parse(at(12)));
    expect(d).toEqual({ "A fazer": 2 * H, "Em andamento": 7 * H, Bloqueado: 1 * H, "Concluído": 2 * H });
  });
  it("sem histórico, tudo no status atual; vazio vira Sem status", () => {
    expect(statusDurations(t0, "A fazer", [], Date.parse(at(3)))).toEqual({ "A fazer": 3 * H });
    expect(statusDurations(t0, "", [{ from: "", to: "A fazer", at: at(1) }], Date.parse(at(2)))).toEqual({ "Sem status": H, "A fazer": H });
  });
  it("conclusão é a última entrada num status concluído", () => {
    const ch = [
      { from: "A fazer", to: "Concluído", at: at(1) },
      { from: "Concluído", to: "Em andamento", at: at(2) },
      { from: "Em andamento", to: "Concluído", at: at(4) },
    ];
    expect(completedAt(ch, ["Concluído"])).toBe(at(4));
    expect(completedAt([], ["Concluído"])).toBeNull();
  });
});

describe("formatDuration", () => {
  it("formata em d, h e min", () => {
    expect(formatDuration(30_000)).toBe("menos de 1 min");
    expect(formatDuration(12 * 60_000)).toBe("12 min");
    expect(formatDuration(130 * 60_000)).toBe("2 h 10 min");
    expect(formatDuration(3 * 86_400_000 + 4 * 3_600_000)).toBe("3 d 4 h");
    expect(formatDuration(2 * 86_400_000)).toBe("2 d");
  });
});

describe("cronômetro", () => {
  it("inicia, conta e pausa somando", () => {
    const now = Date.parse("2026-11-30T10:00:00Z");
    const on = startTimer({ total: 60_000, since: null }, now);
    expect(elapsed(on, now + 120_000)).toBe(180_000);
    expect(startTimer(on, now + 5000)).toBe(on); // já rodando: não reinicia
    expect(stopTimer(on, now + 120_000)).toEqual({ total: 180_000, since: null });
  });
});
