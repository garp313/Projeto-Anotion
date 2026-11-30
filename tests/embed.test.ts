import { describe, expect, it } from "vitest";
import { sandboxFor, toPowerBiEmbed } from "@/lib/embed";

const R = "11111111-2222-3333-4444-555555555555";
const W = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const T = "99999999-8888-7777-6666-555555555555";

describe("toPowerBiEmbed", () => {
  it("link do workspace vira link de incorporação, na página aberta", () => {
    const u = toPowerBiEmbed(new URL(`https://app.powerbi.com/groups/${W}/reports/${R}/ReportSection123abc?ctid=${T}&experience=power-bi`));
    expect(u.origin + u.pathname).toBe("https://app.powerbi.com/reportEmbed");
    expect(Object.fromEntries(u.searchParams)).toEqual({ reportId: R, groupId: W, autoAuth: "true", ctid: T, pageName: "ReportSection123abc" });
  });

  it("relatório de aplicativo usa o appId", () => {
    const u = toPowerBiEmbed(new URL(`https://app.powerbi.com/groups/me/apps/${W}/reports/${R}/abc123?ctid=${T}`));
    expect(Object.fromEntries(u.searchParams)).toEqual({ reportId: R, appId: W, autoAuth: "true", ctid: T, pageName: "abc123" });
  });

  it("Meu workspace não leva groupId", () => {
    const u = toPowerBiEmbed(new URL(`https://app.powerbi.com/groups/me/reports/${R}`));
    expect(u.searchParams.get("groupId")).toBeNull();
    expect(u.searchParams.get("pageName")).toBeNull();
  });

  it("links de incorporação e de outros sites ficam como estão", () => {
    const embed = `https://app.powerbi.com/reportEmbed?reportId=${R}&autoAuth=true&ctid=${T}`;
    expect(toPowerBiEmbed(new URL(embed)).href).toBe(embed);
    expect(toPowerBiEmbed(new URL("https://app.powerbi.com/view?r=abc")).href).toBe("https://app.powerbi.com/view?r=abc");
    expect(toPowerBiEmbed(new URL("https://example.com/groups/x/reports/y")).href).toBe("https://example.com/groups/x/reports/y");
  });
});

describe("sandboxFor", () => {
  it("só o Power BI pode abrir o login fora das restrições", () => {
    expect(sandboxFor(new URL("https://app.powerbi.com/reportEmbed"))).toContain("allow-popups-to-escape-sandbox");
    expect(sandboxFor(new URL("https://www.youtube.com/embed/x"))).not.toContain("escape");
  });
});
