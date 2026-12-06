import { ageFromDateOfBirth } from "./privacy-tiers";

/**
 * Body fat % is hidden for a minor (Scott, 2026-12-06: "hide 3 for minors"). One rule, asked by
 * the server (which drops the value on write and blanks it on read) and by the screens (which do
 * not draw the box).
 *
 * A date of birth decides it when there is one. With none on file an ATHLETE is treated as a
 * minor (an athlete account cannot be used without a birthday, so "none" there is a row that is
 * not finished yet), and a coach or admin is treated as an adult, the same role-first reading the
 * biometric release uses.
 */
export function bodyFatIsHiddenFor(
  subject: { role: string; dateOfBirth?: string | Date | null },
  asOf: Date = new Date(),
): boolean {
  if (subject.dateOfBirth) return ageFromDateOfBirth(subject.dateOfBirth, asOf) < 18;
  return subject.role === "athlete";
}
