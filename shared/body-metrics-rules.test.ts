import { describe, expect, it } from "vitest";
import { bodyFatIsHiddenFor } from "./body-metrics-rules";

const ON = new Date("2026-12-06T12:00:00Z");

describe("body fat is hidden for a minor", () => {
  it("goes by the date of birth when there is one, for every role", () => {
    for (const role of ["athlete", "coach", "admin"]) {
      expect(bodyFatIsHiddenFor({ role, dateOfBirth: "2010-01-01" }, ON)).toBe(true);
      expect(bodyFatIsHiddenFor({ role, dateOfBirth: "1990-01-01" }, ON)).toBe(false);
    }
  });

  it("turns on the eighteenth birthday, not the day before", () => {
    expect(bodyFatIsHiddenFor({ role: "athlete", dateOfBirth: "2008-12-07" }, ON)).toBe(true);
    expect(bodyFatIsHiddenFor({ role: "athlete", dateOfBirth: "2008-12-06" }, ON)).toBe(false);
  });

  it("with no birthday, an athlete is hidden and a coach or admin is not", () => {
    expect(bodyFatIsHiddenFor({ role: "athlete", dateOfBirth: null }, ON)).toBe(true);
    expect(bodyFatIsHiddenFor({ role: "coach" }, ON)).toBe(false);
    expect(bodyFatIsHiddenFor({ role: "admin", dateOfBirth: null }, ON)).toBe(false);
  });
});
