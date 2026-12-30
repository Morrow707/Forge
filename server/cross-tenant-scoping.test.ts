import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Forge is multi-tenant: coaches, their rosters, guardians and their linked
// athletes. The bug class this file exists to catch is one coach reading
// another coach's athlete's record -- an injury history, a form video, a set
// of maxes -- because a route took an id out of the URL and handed it
// straight to a query.
//
// An audit of all 494 routes found none. That is worth keeping rather than
// re-establishing by hand later, and there is no single middleware enforcing
// it: scoping is done per route, three different ways. So this test does
// what the audit did, on every build.
//
// It reads source rather than exercising handlers on purpose. The property
// is "every parameterised route resolves its ids against the requester",
// which is a fact about how the routes are written; a runtime test would
// need a fixture per route and would still only cover the routes somebody
// remembered to write one for.
/**
 * EVERY FILE THAT REGISTERS A ROUTE, DISCOVERED -- not routes.ts alone (2026-10-15).
 *
 * This scan read `routes.ts` and nothing else, and so did admin-identity-sweep.itest.ts. Between
 * them that left 42 production routes outside BOTH: all 35 in auth.ts (login, password reset, MFA,
 * trusted devices, sessions, account deletion, the claim and guardian-invite flows) and six in
 * email-list.ts. Two of them are parameterised writes gated on requireAuth alone --
 * POST /api/auth/sessions/:id/revoke and POST /api/auth/trusted-devices/:id/forget -- and if
 * either stopped scoping its id, one signed-in account could log another out at will or strip its
 * device trust, which is precisely the bug class this file exists to catch. Both are correct
 * today; nothing would have said so tomorrow.
 *
 * So the input is DISCOVERED from the filesystem rather than named. A scan that names its own
 * input cannot fail for a file nobody added to it, which is the same assertion-direction mistake
 * as the public legal-doc set that iterated the set it was meant to police, the upload-directory
 * list that could not fail for an unlisted directory, and the email-claims glob that could not see
 * a builder named something else.
 */
function routeSourceFiles(): { name: string; src: string }[] {
  const dir = __dirname;
  return readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .filter((f) => !/\.(test|itest)\.ts$/.test(f))
    .map((name) => ({ name, src: readFileSync(join(dir, name), "utf8") }))
    .filter((f) => /app\.(get|post|put|patch|delete)\(\s*\n?\s*"\//.test(f.src))
    .sort((a, b) => a.name.localeCompare(b.name));
}

type Route = { line: number; verb: string; path: string; body: string; file: string };

function parseRoutes(src: string): Omit<Route, "file">[] {
  const lines = src.split("\n");
  const decls: { i: number; verb: string; path: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    // Both shapes in this file: the path on the app.get( line, and the path
    // on the line after it when the middleware chain is wrapped.
    const inline = lines[i].match(/^\s*app\.(get|post|put|patch|delete)\(\s*"([^"]+)"/);
    const wrapped = lines[i].match(/^\s*app\.(get|post|put|patch|delete)\(\s*$/);
    if (inline) {
      decls.push({ i, verb: inline[1].toUpperCase(), path: inline[2] });
    } else if (wrapped) {
      const next = lines[i + 1]?.match(/^\s*"([^"]+)"/);
      if (next) decls.push({ i, verb: wrapped[1].toUpperCase(), path: next[1] });
    }
  }
  return decls.map((d, idx) => ({
    line: d.i + 1,
    verb: d.verb,
    path: d.path,
    body: lines.slice(d.i, decls[idx + 1]?.i ?? lines.length).join("\n"),
  }));
}

// Every helper in this file whose job is to answer "does this belong to the
// caller". A route using any of them has made the decision explicitly.
const OWNERSHIP_CHECKS = [
  "getRosterAthleteForCoach",
  "getAthleteForGuardianScoped",
  "assertOwnsTeam",
  "assertOwnsExercise",
  "assertOwnsSkillExercise",
  "assertCoachOwnsProgram",
  "assertCoachOwnsSkillProgram",
  "assertCoachOwnsClass",
  "assertAdminOwnsForgeClass",
  "getClassIfUsableByCoach",
  "getEffectiveCoachIds",
  "requireReadableClassLesson",
  "guardianRead(",
  // The remaining resolve-this-id-against-the-caller helpers. They were
  // missing only because the looser check below them used to pass these
  // routes on a different call in the same handler, so nothing pointed at
  // the gate that was actually doing the work.
  "getProgramIfUsableByCoach",
  "getAssignmentForCoach",
  "getAssignmentForAthlete",
  "getSkillAssignmentForCoach",
  "getSkillAssignmentForAthlete",
  "getClassEnrollmentForAthlete",
  // Answers "may this account act for this athlete's paperwork" -- the athlete themselves, a
  // linked guardian, or a coach whose effective roster they are on. Deliberately excludes an
  // admin, who reviews these rather than uploading them, so the waiver routes gate on it plus
  // an explicit admin branch where reading is allowed.
  "canManageWaiversFor",
  // calendar-events.ts (2026-11-22): an event is changed only by its creator or its team's primary
  // coach, and an imported calendar is read only with owner_id = the caller.
  "mayEditCalendarEvent",
  "getCalendarImportForOwner",
  // Not on `storage.`, so the scopes-in-query regex below cannot see it: a module function in
  // trusted-devices.ts that takes the caller's id first and filters on it
  // (eq(trustedDevices.userId, userId)). Its sibling POST /api/auth/sessions/:id/revoke passes
  // the same way through storage.revokeSession(user.id, ...) and needs no entry.
  "forgetDeviceById",
  // Coach messaging (server/coach-messages.ts). The caller is always one of the relationship's two
  // parties -- coachingRelationship(user.id, athleteId) or coachingRelationship(coachId, user.id) --
  // and it answers "none" (404) unless the caller coaches, or is coached by, the URL's person.
  // removeOwnMessage filters on the caller as the sender, so another person's id is a miss.
  "coachingRelationship(",
  "removeOwnMessage(",
  // reportMessage answers "not found" unless the caller is the other party of the message's own
  // thread, or the linked guardian of the minor athlete in it (getAthleteForGuardianScoped).
  "reportMessage(",
  // Same shape, server/weight-room.ts: takes the caller's id first and updates only a display
  // link whose coach_id is that id, so another coach's link id matches nothing.
  "revokeDisplayLink",
  // Lift history from another app (server/lift-history-import.ts). Both take the caller's own id
  // first and filter on athlete_id = that id, so another athlete's import id or exercise reads and
  // deletes nothing (an-athlete-brings-their-history.itest.ts drives the 404).
  "importedPointsFor(",
  "deleteImport(",
];

// Routes whose path parameter names global Forge content or a deliberately
// public lookup, so there is no tenant to scope to. Each is here because it
// was read and judged, not because it was hard to classify -- adding to this
// list is the thing to be suspicious of in review.
const GLOBAL_BY_DESIGN = new Set([
  // The page a YouTube demo plays in (server/youtube-embed.ts): the id is a public YouTube video
  // id, checked against its 11-character shape. The page reads nothing from Forge's database and
  // holds nothing about anybody, so there is no caller to scope against.
  "/embed/youtube/:videoId",
  // A gym TV's display link (server/weight-room.ts): the token IS the credential, there is no
  // caller to scope against. It is looked up by its hash, revocable, read-only, and the boards it
  // serves are bounded to the one team the coach who made it chose.
  "/api/public/weight-room-tv/:token",
  // The signed-in person's OWN velocity zone for a lift (server/velocity-zones.ts): the URL id is
  // an exercise, which is platform-wide, and the row read or written is keyed on user.id in
  // saveZone / the delete's where clause. A coached athlete is refused before either.
  "/api/me/velocity-zones/:exerciseId",
  // A learning path is platform-wide like a track; the progress on the certificate is read
  // by user.id inside academyProgressForCoach.
  "/api/coach/academy/paths/:id/certificate",
  // A Coaches Corner lesson's narration: academy_lessons has no owner, the lesson is the same
  // for every coach, and the audio is the lesson's own words. hasCoachesCornerAccess runs
  // first, an entitlement gate; nothing personal is read or written.
  "/api/coach/academy/lessons/:id/narration",
  // Terms and privacy policy, and only the types on a public allowlist.
  "/api/legal-documents/:type",
  // The same public document as a PDF, from the same public set; nothing about it is per-user.
  "/api/legal-documents/:type.pdf",
  // A coach or team invite code resolving to that program's public page -- no
  // account, by design, since the audience is a parent or a recruit who does not have
  // one. There is no caller to scope against. What it returns is bounded instead: the
  // program's name, logo and colour, plus the motto, mission and contact email only
  // when the program is entitled to Team Identity, and never the athlete welcome
  // message. See the route's own comment.
  "/api/public/team/:code",
  // Forge-authored movement profiles, identical for every account.
  "/api/movement-profiles/active/:movementType",
  // A review export's share link (Phase 5 of docs/video-review-plan.md). THE TOKEN IS THE
  // CREDENTIAL -- 32 random bytes, stored only as a hash, expiring, revocable -- and there is
  // deliberately no caller to scope against: the audience is a parent, a recruiter or a physio
  // with no Forge account, which is the entire reason the export exists. What bounds it is the
  // token itself rather than a session, so the safety lives in resolveVideoReviewExport (wrong,
  // expired and revoked all answer 404 alike) and in the fact that the underlying file stays
  // behind the signed-URL gate, so the link stops working when the row says it should.
  "/api/review-exports/:token",
  // THE FOUR CLAIM FLOWS IN auth.ts, brought into this scan on 2026-10-15 when it stopped
  // reading routes.ts alone. Every one of them is reached by somebody with NO account -- that is
  // the entire point of a claim link -- so there is no caller to scope against and the parameter
  // IS the credential, exactly as for the calendar token and the review export above.
  //
  // What bounds them instead: the code or token is the only way in, it resolves to exactly one
  // pending account, it is consumed by the claim, and both POSTs sit behind signupLimiter. The
  // GETs return a preview bounded to what the recipient needs to recognise the invitation --
  // see each route's own comment, and guardian-invite-delivery.itest.ts for what the preview may
  // and may not carry.
  "/api/claim/:code",
  "/api/claim/:code/signup",
  "/api/guardian-invites/:token",
  "/api/guardian-invites/:token/claim",
  // THE OWN-CLIP READER (server/own-clip-reader.ts). There is no session: the key in the
  // x-clip-reader-key header is the credential, and there is exactly one account it can read,
  // the one OWN_CLIP_READER_USER_ID names on the server, while that account is an admin. The URL id
  // is resolved in SQL against that account (wl.athlete_id = the configured id), so another
  // person's set id answers 404; the-own-clip-reader-sees-one-account.itest.ts proves it.
  "/api/own-clip-reader/clips/:entryId/video",
]);

const SOURCES = routeSourceFiles();
const routes: Route[] = SOURCES.flatMap((f) =>
  parseRoutes(f.src).map((r) => ({ ...r, file: f.name })),
);

describe("every parameterised route resolves its ids against the requester", () => {
  it("finds the routes at all", () => {
    // Guards against the parser silently matching nothing and the whole
    // file passing vacuously, which is the obvious way a test like this
    // rots into decoration.
    expect(routes.length).toBeGreaterThan(400);
    expect(routes.filter((r) => r.path.includes(":")).length).toBeGreaterThan(100);
    // And the discovery itself: routes.ts alone would satisfy every count above, so the thing
    // that actually went wrong here is asserted directly.
    expect(SOURCES.map((f) => f.name)).toEqual(expect.arrayContaining(["routes.ts", "auth.ts"]));
    expect(SOURCES.length).toBeGreaterThan(2);
  });

  const parameterised = routes.filter((r) => /:\w+/.test(r.path));

  for (const route of parameterised) {
    const head = route.body.split("\n").slice(0, 5).join("\n");
    // Admin routes are platform-wide by definition -- an admin has no tenant
    // to be confined to.
    if (head.includes('requireRole("admin")')) continue;
    if (GLOBAL_BY_DESIGN.has(route.path)) continue;

    it(`${route.verb} ${route.path} (${route.file}:${route.line})`, () => {
      const usesCheck = OWNERSHIP_CHECKS.some((c) => route.body.includes(c));
      // The other correct pattern: hand the requester's own id to the query
      // and let it scope in SQL. Either argument position -- getExerciseDetail
      // takes it second, getRosterAthleteForCoach first.
      const scopesInQuery = /storage\.\w+\(\s*\n?\s*(user\.id\b|[^)]*?,\s*user\.id\b)/.test(route.body);
      expect(
        usesCheck || scopesInQuery,
        `${route.verb} ${route.path} takes an id from the URL but never resolves it against the caller. ` +
          `Either check ownership first (${OWNERSHIP_CHECKS.slice(0, 3).join(", ")}, ...) or pass user.id ` +
          `into the query so it scopes in SQL. If the resource really is global, add the path to ` +
          `GLOBAL_BY_DESIGN with a note saying why.`,
      ).toBe(true);
    });
  }
});

/**
 * Routes where a call takes a URL id that nothing in this file can see being
 * resolved against the caller, and which were read individually and judged
 * safe for a reason a pattern cannot express. Keyed by call, not by route, so
 * adding a second unscoped call to one of these routes still fails.
 *
 * This is the list to be suspicious of in review. Every entry is a promise
 * that someone read the handler and the storage function it calls.
 */
const RESOLVED_ANOTHER_WAY = new Map<string, string>([
  [
    "DELETE /api/coach/exercises/:id/program-video::removeProgramExerciseVideo",
    "Both arguments come from programDemoTarget, never the URL: the program is the caller's own " +
      "(getEffectiveCoachIds(user.id)) and the exercise is the row getExerciseDetail(exerciseId, user.id) " +
      "returned for this caller, so the delete can only ever remove the caller's own program's video.",
  ],
  [
    "GET /api/calendar/:token.ics::getUserByCalendarToken",
    "The parameter IS the credential, not an id to check against a session -- there is no " +
      "session, because a calendar client cannot hold one. 192 random bits under a unique " +
      "index, and the caller is derived from it rather than compared against it.",
  ],
  [
    "GET /api/coach/academy/tracks/:id::getAcademyTrackFull",
    "academy_tracks has no owner column: Forge-authored Coaches Corner content, identical " +
      "for every account. hasCoachesCornerAccess on this route is an entitlement gate, not a " +
      "tenancy one.",
  ],
  [
    "GET /api/coach/academy/paths/:id/certificate::getAcademyPath",
    "academy_paths has no owner: Forge-authored, one catalog for every coach. The coach's own " +
      "progress is read by user.id and the certificate is refused until it is complete.",
  ],
  [
    "GET /api/coach/academy/tracks/:id/certificate::getAcademyTrackFull",
    "Same table, same reason: the track is platform-wide. Everything personal on the " +
      "certificate (completions, the best attempt, the name) is read by user.id.",
  ],
  [
    "GET /api/athlete/programs/:id::getProgramFull",
    "Fetch-then-check: the row is loaded unscoped, then the handler 404s unless " +
      "ownerIds.includes(program.coachId). Safe only because nothing is written to the " +
      "response between the two, which is why this stays an exception rather than a pattern.",
  ],
  [
    "GET /api/athlete/skill-programs/:id::getSkillProgramFull",
    "Fetch-then-check, exactly as /api/athlete/programs/:id above.",
  ],
  [
    "DELETE /api/coach/team-challenges/:id::getTeamChallengeById",
    "Fetch-then-check: the row is loaded unscoped so the handler can read its teamId, then " +
      "assertOwnsTeam decides. The row itself is never returned -- it exists only to name the " +
      "team the ownership check runs against.",
  ],
  [
    "DELETE /api/coach/team-game-days/:id::getTeamGameDayById",
    "Fetch-then-check, exactly as /api/coach/team-challenges/:id above.",
  ],
  [
    "POST /api/athlete/classes/:id/enroll::getClassById",
    "The row is never returned; the handler 404s unless it is a published Forge-official " +
      "class, so the reachable set is the public catalogue rather than anyone's own classes.",
  ],
]);

/** Identifiers in a handler that carry a value taken out of the URL. */
function paramDerivedNames(body: string): Set<string> {
  const names = new Set<string>();
  for (const m of body.matchAll(/const\s+(\w+)\s*=\s*(?:Number\(\s*)?req\.params\.\w+/g)) {
    names.add(m[1]);
  }
  for (const m of body.matchAll(/const\s*\{([^}]*)\}\s*=\s*req\.params/g)) {
    for (const part of m[1].split(",")) {
      const name = part.split(":").pop()?.trim();
      if (name) names.add(name);
    }
  }
  return names;
}

/** Every storage.X(...) call in a handler, with its argument text. */
function storageCalls(body: string): { fn: string; args: string; at: number }[] {
  const calls: { fn: string; args: string; at: number }[] = [];
  const re = /storage\.(\w+)\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    let depth = 1;
    let j = re.lastIndex;
    while (j < body.length && depth > 0) {
      if (body[j] === "(") depth++;
      else if (body[j] === ")") depth--;
      j++;
    }
    calls.push({ fn: m[1], args: body.slice(re.lastIndex, j - 1), at: m.index });
  }
  return calls;
}

/**
 * The blind spot in the check above, closed.
 *
 * That test asks whether a route scopes SOMEWHERE -- any storage call taking
 * user.id satisfies it. A handler that does two things, one of them scoped
 * and one of them not, therefore passes while the unscoped half is exactly
 * the bug the file exists to catch: fetch the caller's own record with
 * user.id, then hand a second id straight from the URL to a second query.
 * Nothing in the codebase does this today, which is the moment to nail it
 * down rather than after something does.
 *
 * So this asks the question per CALL instead of per route: every storage call
 * that receives a value out of the URL must either take user.id itself, or
 * come after a helper whose job is to resolve that id against the caller.
 */
describe("no second, unscoped id slips past a route that scopes somewhere else", () => {
  const parameterised = routes.filter((r) => /:\w+/.test(r.path));

  for (const route of parameterised) {
    const head = route.body.split("\n").slice(0, 5).join("\n");
    if (head.includes('requireRole("admin")')) continue;
    if (GLOBAL_BY_DESIGN.has(route.path)) continue;

    const names = paramDerivedNames(route.body);
    const suspect = storageCalls(route.body).filter((call) => {
      const takesUrlId =
        /req\.params/.test(call.args) ||
        [...names].some((n) => new RegExp(`\\b${n}\\b`).test(call.args));
      if (!takesUrlId) return false;
      // Scoped in SQL by the same call that takes the id.
      if (/\buser\.id\b/.test(call.args)) return false;
      // Gated before the call. Position matters: a check that runs afterwards
      // has already let the query run.
      const before = route.body.slice(0, call.at);
      return !OWNERSHIP_CHECKS.some((c) => before.includes(c));
    });

    if (suspect.length === 0) continue;

    it(`${route.verb} ${route.path} (${route.file}:${route.line})`, () => {
      for (const call of suspect) {
        const key = `${route.verb} ${route.path}::${call.fn}`;
        expect(
          RESOLVED_ANOTHER_WAY.has(key),
          `${route.verb} ${route.path} hands a URL id to storage.${call.fn}() without passing ` +
            `user.id and without an ownership check before it. The route may well scope some ` +
            `OTHER call -- that is not the same thing, and is the hole this test exists for. ` +
            `Either scope this call, gate it with one of the helpers in OWNERSHIP_CHECKS, or ` +
            `add "${key}" to RESOLVED_ANOTHER_WAY with the reason it is safe.`,
        ).toBe(true);
      }
    });
  }

  it("keeps the exception list honest", () => {
    // An entry that no longer matches any route is an entry nobody will
    // re-read, and it quietly widens the allowlist for whatever path reuses
    // that name later.
    const live = new Set<string>();
    for (const route of routes) {
      for (const call of storageCalls(route.body)) {
        live.add(`${route.verb} ${route.path}::${call.fn}`);
      }
    }
    for (const key of RESOLVED_ANOTHER_WAY.keys()) {
      expect(live.has(key), `RESOLVED_ANOTHER_WAY entry "${key}" no longer matches any route`).toBe(
        true,
      );
    }
  });
});

describe("the guardian read surface stays read-only and scoped", () => {
  it("routes every guardian read through the one authorization helper", () => {
    // guardianRead is declared in routes.ts specifically; this reads that file by name because
    // the assertion is about that one helper, not about the route surface as a whole.
    const routesSrc = SOURCES.find((f) => f.name === "routes.ts")!.src;
    const helper = routesSrc.slice(routesSrc.indexOf("function guardianRead("));
    expect(helper.slice(0, helper.indexOf("\n  }\n"))).toContain("getAthleteForGuardianScoped");
  });

  it("never lets a per-athlete guardian route reach a query without it", () => {
    // The list route is the one exception and needs no per-athlete check:
    // it takes no athlete id, it asks for this guardian's own athletes.
    const perAthlete = routes.filter(
      (r) => r.path.startsWith("/api/guardian/") && r.path.includes(":athleteId"),
    );
    expect(perAthlete.length).toBeGreaterThan(0);
    for (const route of perAthlete) {
      expect(route.body, `${route.verb} ${route.path}`).toContain("getAthleteForGuardianScoped");
    }
  });

  it("scopes the list route to the guardian doing the asking", () => {
    const list = routes.find((r) => r.path === "/api/guardian/athletes");
    expect(list?.body).toContain("getAthletesForGuardian(user.id)");
  });
});

describe("athlete footage is never a plain public file", () => {
  it("gates every directory that holds footage of a person", () => {
    const signing = readFileSync(join(__dirname, "media-url-signing.ts"), "utf8");
    for (const dir of ["form-videos", "skill-videos", "annotations", "problem-reports"]) {
      expect(signing).toContain(`"${dir}"`);
    }
  });

  it("signs on the way out, globally, so no route can forget to", () => {
    const index = readFileSync(join(__dirname, "index.ts"), "utf8");
    expect(index).toContain("signMediaUrlsDeep(body)");
  });
});
