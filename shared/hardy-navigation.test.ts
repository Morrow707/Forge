import { describe, expect, it } from "vitest";
import { appMapForPrompt, asksToGo, hardyPagesFor, pageOnDate, rosterAthleteHref, rosterTabFor } from "./hardy-navigation";

/* "Hardy, bring me to my nutrition" (Scott, 2026-12-03): which page a sentence means, for the
 * person's own role, with no model involved. */

const first = (q: string, role: "athlete" | "coach" | "admin") => hardyPagesFor(q, role)[0]?.path;
const ATHLETE_ID = 7;
const spanish: Record<string, string> = { Nutrition: "Nutrición", Billing: "Facturación", "Testing History": "Historial de pruebas" };

describe("Hardy's take-me-there", () => {
  it("sends each role to its own page for the same words", () => {
    expect(first("bring me to my nutrition", "coach")).toBe("/coach/nutrition");
    expect(first("take me to my nutrition", "athlete")).toBe("/athlete/nutrition");
    expect(first("open billing", "coach")).toBe("/coach/billing");
    expect(first("where do I change my plan", "athlete")).toBe("/athlete/upgrade");
    expect(first("users", "admin")).toBe("/admin/users");
  });

  it("knows everyday words for a page, plurals included", () => {
    expect(first("where are my messages", "athlete")).toBe("/athlete/messages");
    expect(first("food log", "athlete")).toBe("/athlete/nutrition");
    expect(first("waivers", "coach")).toBe("/coach/athlete-documents");
    expect(first("take me to the gym tv", "coach")).toBe("/coach/weight-room");
  });

  it("never offers a page another role owns", () => {
    expect(hardyPagesFor("billing", "athlete").map((p) => p.path)).not.toContain("/coach/billing");
    expect(hardyPagesFor("query engine", "coach")).toEqual([]);
  });

  it("finds nothing in a sentence that names no page", () => {
    expect(hardyPagesFor("take me there please", "coach")).toEqual([]);
  });

  it("reads a sentence in Spanish, accents or not", () => {
    expect(hardyPagesFor("llévame a nutrición", "athlete", undefined, (t) => spanish[t])[0]?.path).toBe("/athlete/nutrition");
    expect(hardyPagesFor("abre facturacion", "coach", undefined, (t) => spanish[t])[0]?.path).toBe("/coach/billing");
    expect(asksToGo("Llévame a nutrición")).toBe(true);
  });

  it("tells a request to go from a question", () => {
    expect(asksToGo("hardy bring me to my nutrition")).toBe(true);
    expect(asksToGo("Where is billing?")).toBe(true);
    expect(asksToGo("What day did I squat the heaviest?")).toBe(false);
  });

  it("opens one athlete's tab from the address the page reads", () => {
    const tab = rosterTabFor("Jordan's testing", (t) => spanish[t]);
    expect(tab?.query).toBe("testing");
    expect(rosterAthleteHref(ATHLETE_ID, tab)).toBe("/coach/roster/7?tab=testing");
    expect(rosterAthleteHref(ATHLETE_ID, null)).toBe("/coach/roster/7");
    expect(rosterTabFor("historial de pruebas de Ana", (t) => spanish[t])?.query).toBe("testing");
  });

  it("hands the model only the pages this person can open", () => {
    const athlete = appMapForPrompt("athlete");
    expect(athlete).toContain("/athlete/nutrition");
    expect(athlete).not.toContain("/coach/");
    expect(athlete).not.toContain("/admin/");
    expect(appMapForPrompt("coach")).toContain("ONE ATHLETE'S PAGE");
  });

  it("opens a calendar on the day the conversation named, and nothing else", () => {
    expect(pageOnDate("/admin/my", "2026-12-01")).toBe("/admin/my?date=2026-12-01");
    expect(pageOnDate("/coach/calendar", "2026-11-30")).toBe("/coach/calendar?date=2026-11-30");
    expect(pageOnDate("/athlete/nutrition", "2026-12-01")).toBe("/athlete/nutrition");
    expect(pageOnDate("/admin/my", null)).toBe("/admin/my");
    expect(pageOnDate("/admin/my", "Dec 1")).toBe("/admin/my");
  });
});
