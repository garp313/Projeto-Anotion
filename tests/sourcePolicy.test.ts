import { describe, expect, it } from "vitest";
import { canManageSources, sourcePolicyOf } from "@/components/database/sources";

const me = (role: any, id = "u1") => ({ id, role, known: true });

describe("canManageSources", () => {
  it("sem regra, só dono e administradores", () => {
    const p = sourcePolicyOf({});
    expect(p.mode).toBe("admins");
    expect(canManageSources(p, me("owner"))).toBe(true);
    expect(canManageSources(p, me("admin"))).toBe(true);
    expect(canManageSources(p, me("editor"))).toBe(false);
    expect(canManageSources(p, me("viewer"))).toBe(false);
  });
  it("pessoas escolhidas", () => {
    const p = sourcePolicyOf({ __sourcePolicy: { mode: "people", people: ["u1"] } });
    expect(canManageSources(p, me("editor", "u1"))).toBe(true);
    expect(canManageSources(p, me("editor", "u2"))).toBe(false);
    expect(canManageSources(p, me("viewer", "u1"))).toBe(false);
  });
  it("todos que editam", () => {
    const p = sourcePolicyOf({ __sourcePolicy: { mode: "editors" } });
    expect(canManageSources(p, me("editor"))).toBe(true);
    expect(canManageSources(p, me("viewer"))).toBe(false);
  });
  it("sem papéis no banco (migration 0014 ausente) fica como antes", () => {
    expect(canManageSources(sourcePolicyOf({}), { id: "u1", role: null, known: false })).toBe(true);
  });
});
