import { externalWaiverKindEnum } from "./schema";

export type DocumentKind = (typeof externalWaiverKindEnum.enumValues)[number];

/** SAME MECHANICS, DIFFERENT PAPERWORK.
 *
 * One upload-and-review flow serves three people who are being asked completely different
 * questions, and flattening them into one checklist would ask every one of them for two things
 * that cannot apply:
 *
 * - A ROSTERED ATHLETE trains under a school or club, which already ran its own participation
 *   waiver and medical clearance. Those are the two worth having.
 * - A FREE AGENT has no institution. Nobody issued them a participation waiver and asking for
 *   one produces a permanently red row they can never clear. What still matters for someone
 *   training alone is clearance: whether training is safe for them does not depend on who,
 *   if anyone, is watching.
 * - A COACH is not being cleared to participate, they are being cleared to SUPERVISE. Their
 *   documents are credentials -- certification, background check, CPR, insurance -- and calling
 *   any of that a "waiver" would be wrong in a way that matters if anyone ever reads this list.
 * - A GUARDIAN is asked for NOTHING about themselves, and the empty list below is the answer
 *   rather than an oversight. They do not train (ROLES_THAT_FILM_THEIR_OWN_TRAINING is athlete,
 *   coach, admin), so no clearance and no school waiver describes them; and they do not
 *   supervise through Forge, so the credential list is not theirs either -- `background_check`'s
 *   own `why` below reads "You coach minors through Forge", which is false of a parent. What a
 *   guardian signs is accepted IN the app and lives in the consent ledger
 *   (/api/account/consents, which the page already renders for them correctly); their CHILD's
 *   paperwork is filed against the child at /documents/:athleteId.
 *
 * Declared once, here, so the checklist a person sees and the checklist anything server-side
 * reasons about cannot drift apart. IT DRIFTED ANYWAY, and for the one role this comment had
 * never named: `documentAudienceFor` tested two role strings where the pgEnum has four, so a
 * guardian fell through to the ATHLETE branch -- `athlete_rostered` on the page (the client
 * passes `hasCoach: isFreeAgent !== true`, and `useIsFreeAgent` returns false for any non-athlete)
 * and `athlete_free_agent` in both server call sites (which pass `hasCoach: false`). So
 * /documents told a parent in red that they owed their school's participation waiver and a
 * physician's clearance to train, with a footer counting two things for them to do; the waiver
 * row then 400'd because the server had resolved a different audience, and the clearance row
 * did NOT -- it filed an adult's own medical letter into the admin review queue of children's
 * medical records. Every audience below is now a role this helper has been told about.
 */
export type DocumentAudience =
  | "athlete_rostered"
  | "athlete_free_agent"
  | "coach"
  | "guardian";

export type RequiredDocument = {
  kind: DocumentKind;
  label: string;
  /** Required rows show a red cross until they are on file. Recommended rows show a muted dash,
   * because a checklist where half the items can never be satisfied teaches people to ignore
   * all of it. */
  required: boolean;
  /** One line, shown under the label. Says why it is being asked for rather than leaving the
   * person to guess, which is the difference between a form somebody fills in and one they
   * abandon. */
  why: string;
};

/** NO EMERGENCY CONTACT OR TREATMENT AUTHORIZATION, deliberately, and it was on this list once.
 *
 * A treatment authorization exists so that somebody PHYSICALLY PRESENT with a child can consent
 * to treatment when the guardian cannot be reached. Forge is never present -- no staff, no
 * supervised session, nobody watching a lift in real time, which is the central claim of the
 * assumption-of-risk release rather than an incidental fact about it. There is nobody on Forge's
 * side for that authority to run to, and a clickwrap record in this database is not something
 * anyone can hand a paramedic.
 *
 * The contact details fail for a nearer reason: a rostered athlete's coach already holds them
 * from the club's own form, so a second copy here is not another number, it is a number that can
 * go stale -- and a stale emergency contact is worse than none, because somebody trusts it on
 * the day it matters. A free agent trains alone; there is no path by which Forge places a call.
 *
 * And it is a THIRD PARTY'S personal data. The contact never signed up for Forge, never agreed
 * to anything and cannot ask for their number back. Holding that indefinitely, on a platform
 * whose users include children, with no operational path that would ever read it, is a liability
 * rather than a record.
 *
 * The `emergency_authorization` enum value stays in schema.ts: uploads already made keep their
 * kind, and waiver-reader can still classify one somebody sends anyway. It is simply not asked
 * for. (Scott, 2026-09-17: "if they are being coached by an actual coach, the coach knows who
 * to call.") */
const ATHLETE_SHARED: RequiredDocument[] = [
  {
    kind: "medical_clearance",
    label: "Medical clearance to participate",
    // OPTIONAL FOR EVERY ATHLETE, AND IT NEVER STOPS ANYBODY TRAINING. Scott, 2026-11-17, the
    // week 1.0 went live: "free agents, don't need a medical waiver. I just had a coworker signup
    // and they couldn't exercise because they need a medical waiver. A trained athlete should
    // have one as they have to for their school, that was more just a coaches could upload to see
    // it was there not necessarily a necessity." It was `required: true`, and with enforcement on
    // since 2026-10-11 the document gate walled every Free Agent out of their own workouts for a
    // physician's letter nobody had asked them for. The row stays so one can be filed and a coach
    // can see it is there; `required: false` is what keeps it out of missingRequiredDocuments.
    required: false,
    why: "If your school or doctor gave you one, add it here so it is on file and your coach can see it. It is not needed to train.",
  },
  {
    kind: "photo_media_release",
    label: "Photo / media release",
    required: false,
    why: "Only needed if your coach or programme wants to post clips. The video release you accepted in Forge covers tracking, not publicity.",
  },
];

export const REQUIRED_DOCUMENTS: Record<DocumentAudience, RequiredDocument[]> = {
  athlete_rostered: [
    {
      kind: "participation_waiver",
      label: "Participation waiver / release of liability",
      required: true,
      why: "The one your school or club had signed at the start of the season.",
    },
    ...ATHLETE_SHARED,
  ],
  // No participation waiver: there is no institution to have issued one, and a row nobody can
  // ever satisfy is worse than no row.
  athlete_free_agent: ATHLETE_SHARED,
  coach: [
    {
      kind: "background_check",
      label: "Background check / SafeSport clearance",
      required: true,
      why: "You coach minors through Forge. This is the document a parent would ask for first.",
    },
    {
      kind: "coaching_certification",
      label: "Coaching certification",
      required: true,
      why: "Whatever your governing body issues, USAW, NSCA, a state association card.",
    },
    {
      kind: "cpr_first_aid",
      label: "CPR / First Aid certification",
      required: true,
      why: "Usually two years, and the lapse is the part people miss. Add the expiry date and this row will tell you.",
    },
    {
      kind: "liability_insurance",
      label: "Liability insurance",
      required: false,
      why: "If you coach independently rather than under a school's policy.",
    },
  ],
  // EMPTY ON PURPOSE -- the GUARDIAN bullet at the top of this file is the argument. It is load
  // bearing rather than decorative: `uploadableKindsFor` derives from this, so routes.ts's
  // `allowedKinds` for a guardian becomes ["other"] alone and their own profile can no longer
  // take a medical clearance, and `missingRequiredDocuments` returns [] so the compliance route
  // answers complete instead of naming two documents they can never owe. A row nobody can ever
  // satisfy is worse than no row; this is the case where the honest number of rows is zero.
  guardian: [],
};

/** The kinds a profile of this audience may have FILED against it. The checklist is what the
 * page shows; this is what the upload route accepts, and it is the same list on purpose: a kind
 * nobody is asked for is a kind nobody should be able to file. Found at runtime 2026-09-20 when
 * an athlete uploaded a signed "Institutional Service Agreement" against themselves and it landed
 * in the admin queue as if a school had signed. The institutional agreement is the one kind
 * outside every checklist, and the route allows it only for the primary coach the server says
 * owes one; "other" is allowed everywhere as the escape hatch for a form nobody categorised. */
export function uploadableKindsFor(audience: DocumentAudience): DocumentKind[] {
  return REQUIRED_DOCUMENTS[audience].map((d) => d.kind);
}

/** Which checklist applies. A coach is a coach; a guardian is asked for nothing; an athlete
 * splits on whether anybody actually coaches them, because that is what decides whether an
 * institution exists to have issued anything.
 *
 * EVERY ROLE IN THE pgEnum IS NAMED HERE, and the trailing branch is the ATHLETE's. That
 * trailing branch is what served a guardian a school waiver for three weeks: a role this
 * function had not been told about looked exactly like an athlete, and the fall-through is
 * silent by construction. `role` stays `string` rather than the enum union because routes.ts
 * reads it off the session user and a type there would not be checked at the boundary that
 * matters; the ratchet in required-documents.test.ts is the real guard, and it discovers the
 * roles from `roleEnum` so a fifth role fails the day it is added rather than quietly
 * inheriting a training checklist. */
export function documentAudienceFor(input: {
  role: string;
  hasCoach: boolean;
}): DocumentAudience {
  if (input.role === "coach" || input.role === "admin") return "coach";
  if (input.role === "guardian") return "guardian";
  return input.hasCoach ? "athlete_rostered" : "athlete_free_agent";
}

export const DOCUMENT_LABEL: Record<DocumentKind, string> = {
  participation_waiver: "Participation waiver / release of liability",
  medical_clearance: "Medical clearance to participate",
  emergency_authorization: "Emergency contact & treatment authorization",
  photo_media_release: "Photo / media release",
  institutional_agreement: "Institutional Service Agreement (signed)",
  coaching_certification: "Coaching certification",
  background_check: "Background check / SafeSport clearance",
  cpr_first_aid: "CPR / First Aid certification",
  liability_insurance: "Liability insurance",
  other: "Other",
};

/** How long before an expiry date a document starts asking to be renewed.
 *
 * A clearance that lapses tonight and is noticed tomorrow is the same as never having had one:
 * the gap is on the day it matters. Thirty days is enough to book a physical or re-run a
 * background check without it being so early that the warning becomes wallpaper.
 */
export const EXPIRY_WARNING_DAYS = 30;

export type DocumentStatus =
  | "missing"
  | "pending_review"
  | "accepted"
  | "rejected"
  | "expiring_soon"
  | "expired";

/** The single rule for "where does this document stand", shared by the athlete's own checklist
 * and the coach's roster view.
 *
 * It lives here rather than in storage.ts because two screens that answer the same question
 * differently is how a coach comes to believe an athlete is covered when their own page says
 * otherwise. Pure, so it is tested without a database.
 *
 * `today` and `expiresOn` are both plain YYYY-MM-DD. Compared as strings on purpose -- an ISO
 * date sorts lexicographically, and parsing them into Date objects is how a document expires a
 * day early for somebody in a different time zone.
 */
export function documentStatus(
  current: { reviewStatus: string; expiresOn?: string | null } | undefined,
  today: string,
): DocumentStatus {
  if (!current) return "missing";
  if (current.expiresOn) {
    if (current.expiresOn < today) return "expired";
    if (current.expiresOn <= addDays(today, EXPIRY_WARNING_DAYS)) return "expiring_soon";
  }
  if (current.reviewStatus === "accepted") return "accepted";
  if (current.reviewStatus === "rejected") return "rejected";
  return "pending_review";
}

/** YYYY-MM-DD plus n days, via UTC so it cannot be shifted by the server's own zone. */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Does this status need somebody to do something? Expired and expiring count; a rejection
 * counts because the upload has to be replaced. */
export function documentNeedsAction(status: DocumentStatus): boolean {
  return status !== "accepted" && status !== "pending_review";
}

/** CAN THIS PERSON ACTUALLY USE THE APP YET?
 *
 * Browsing is always allowed -- an account that cannot look at anything cannot decide whether
 * to finish signing up. What this gates is USE: starting or logging a workout, running a skill
 * session, filming, logging food. Scott, 2026-09-22: "they can browse, but not use".
 *
 * Only REQUIRED rows count, for the same reason the roster's outstanding count only counts
 * them: a recommended document nobody has is not a gap, and counting it would lock everybody
 * out forever over a row they were never asked to satisfy.
 *
 * `pending_review` does NOT block, because documentNeedsAction already says it needs nothing
 * from the person -- they uploaded what was asked for and the wait is ours. Blocking there
 * would punish somebody for our review queue, and in beta that queue is a person checking
 * manually.
 */
/** REQUIRED AT LAUNCH, NOT DURING BETA.
 *
 * A medical clearance is a physician's signature. Requiring one before anybody may train would
 * be right on the day Forge charges money and wrong today: every beta tester would have to book
 * a physical before they could open a workout, which is not a gate, it is an empty beta. Scott,
 * 2026-09-22: "make it not required during beta".
 *
 * The row stays ON the checklist either way -- it is still the document that matters, and
 * hiding it would mean nobody uploads one until the day it suddenly locks them out. What beta
 * changes is only whether its absence blocks training.
 *
 * Tied to the SAME switch that already means "we are in beta" (BILLING_ENFORCEMENT_ENABLED,
 * off by default) rather than a second flag of its own, so beta cannot end for billing and
 * continue for paperwork.
 */
export const BETA_DEFERRED_DOCUMENTS: DocumentKind[] = ["medical_clearance"];

export function missingRequiredDocuments(
  audience: DocumentAudience,
  statusByKind: Partial<Record<DocumentKind, DocumentStatus>>,
  options?: { beta?: boolean },
): RequiredDocument[] {
  return REQUIRED_DOCUMENTS[audience].filter((doc) => {
    if (!doc.required) return false;
    if (options?.beta && BETA_DEFERRED_DOCUMENTS.includes(doc.kind)) return false;
    return documentNeedsAction(statusByKind[doc.kind] ?? "missing");
  });
}

/** A MISSING DOCUMENT NEVER STOPS TRAINING (2026-12-29). Scott, on a private client with no
 * participation waiver to give: "make it so the coach knows she doesn't have one, but don't limit
 * her from any activity until this is signed". The checklist, the athlete's banner and the coach's
 * view of what is outstanding stay; the wall that blocked the workout, the log and the weight room
 * station is off for every athlete. Turning it back on is this one line. */
export const MISSING_DOCUMENTS_BLOCK_TRAINING = false;
