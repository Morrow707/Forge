// What a coach is told when a minor joins their roster (2026-12-16).
//
// Until this date the notice read "<name> may need a guardian waiver on file" and recommended a
// waiver "outside of Forge" that the coach could "mark done". That text was written 2026-08-26,
// before the guardian gate existed, and it went on being sent after the gate made it untrue: every
// athlete under 18 is HELD out of every /api path until a parent or guardian sets up their own
// linked account (storage.athleteGateStatus, the gate in routes.ts), and an under-13 account is
// held further until that parent's card is checked. Nothing a coach marks changes that. Scott,
// reading it about a 17-year-old: "Should be gabi gilbert needs a guardian ... it should be
// mandatory." It already was; only the sentence said otherwise.
//
// One function for both signup paths (direct signup and the coach's claim link), so they cannot
// drift. Pure, so the wording is tested without a database.

import type { PrivacyTier } from "./privacy-tiers";

export interface GuardianHoldNotice {
  title: string;
  body: string;
}

export function guardianHoldNotice(name: string, tier: PrivacyTier): GuardianHoldNotice | null {
  if (tier === "tier3_adult_18plus") return null;
  const title = `${name} needs a parent or guardian before training on Forge`;
  const lines = [
    `${name} is under 18, so the account stays locked until a parent or guardian sets up their own linked account.`,
    `We emailed the parent or guardian address given at signup. Until they open that email and finish, ${name} can sign in but cannot train or log anything.`,
  ];
  if (tier === "tier1_under13") {
    lines.push(
      `Because ${name} is under 13, the parent also confirms with a small card charge that is refunded straight away.`,
    );
  }
  lines.push(`If the email never arrived, ${name} can send it again from their account page.`);
  return { title, body: lines.join(" ") };
}

/** What the coach's badge shows, read from the gate itself (storage.athleteGateStatus). */
export type GuardianHoldState = "waiting_on_guardian" | "waiting_on_card_check" | "needs_date_of_birth" | "clear";
