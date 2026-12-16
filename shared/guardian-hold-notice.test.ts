import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { guardianHoldNotice } from "./guardian-hold-notice";

// A minor's coach is told the truth: the account is LOCKED until a parent finishes their linked
// account (storage.athleteGateStatus). Until 2026-12-16 the notice said the athlete "may need a
// guardian waiver" and recommended one "outside of Forge" a coach could "mark done".

/** Direct signup and the coach's claim link: the two paths that send the notice. */
const SIGNUP_PATHS_THAT_NOTIFY_A_COACH = 2;

/** Old phrases that described the requirement as optional. None may come back. */
const OPTIONAL_SOUNDING = ["may need", "recommend", "outside of Forge", "mark it done"];

/** Drops whole-line comments (// and block-comment lines), so prose about the old wording cannot
 *  satisfy or fail a check on the code. Line based on purpose: no pattern to get wrong. */
function stripComments(src: string): string {
  return src
    .split("\n")
    .filter((line) => {
      const trimmed = line.trimStart();
      return !(trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*"));
    })
    .join("\n");
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe("the coach's notice about a minor", () => {
  it("says a 17-year-old needs a parent before training, with nothing optional about it", () => {
    const n = guardianHoldNotice("Gabi Gilbert", "tier2_teen_13_17")!;
    expect(n.title).toBe("Gabi Gilbert needs a parent or guardian before training on Forge");
    expect(n.body).toContain("the account stays locked until a parent or guardian sets up their own linked account");
    expect(n.body).toContain("cannot train or log anything");
    const text = `${n.title} ${n.body}`.toLowerCase();
    expect(OPTIONAL_SOUNDING.filter((phrase) => text.includes(phrase.toLowerCase()))).toEqual([]);
    expect(n.body).not.toContain("card");
  });

  it("adds the card check for an under-13 and nothing for an adult", () => {
    expect(guardianHoldNotice("Sam", "tier1_under13")!.body).toContain("small card charge that is refunded");
    expect(guardianHoldNotice("Sam", "tier3_adult_18plus")).toBeNull();
  });

  it("is the only wording both signup paths send", () => {
    const auth = stripComments(readFileSync("server/auth.ts", "utf8"));
    expect(count(auth, "guardianHoldNotice(user.name, tier)")).toBe(SIGNUP_PATHS_THAT_NOTIFY_A_COACH);
    expect(auth).not.toContain("may need a guardian waiver");
  });

  it("gives the coach no button that pretends to unlock a minor", () => {
    const routes = stripComments(readFileSync("server/routes.ts", "utf8"));
    const badge = stripComments(readFileSync("client/src/components/athlete-status-badges.tsx", "utf8"));
    expect(routes).not.toContain("guardian-notice/acknowledge");
    expect(badge).not.toContain("guardian-notice/acknowledge");
    expect(badge).not.toContain("Guardian waiver needed");
  });
});
