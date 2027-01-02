# Operating notes for Claude Code sessions in this repo

# **RULE #1: THE CAMERA NEVER REJECTS. EVER. BAD NUMBERS ARE BETTER THAN NO NUMBERS.**

**NOTHING REJECTS. NOT A TAKE, NOT A REP, NOT A SAVE, NOT THE RECORD OF WHAT THE CAMERA SAW.**
Scott, 2026-12-08, after a shoulder press saved one rep of 450cm and four takes lost their
diagnostics: "Rule number one. Make it fucking bold and larger, nothing should reject, bad numbers
are better than no numbers so I'm not sure why you set them up to reject."

**A TAKE THAT SAVES A USELESS NUMBER HAS BEEN REJECTED.** One wrong stretch of frames may not
replace a set's reps, and one wrong field may not replace a take's record. Both happened on
2026-12-08 and both are fixed: a trace excursion that comes back is repaired before the reps are
read (`repairExcursionsThatComeBack`), and the server cuts out only the field that failed and
keeps the rest of the diagnostics (`mendDiagnostics` in `shared/schema.ts`).


**This is the first rule in this file on purpose, and it applies to every camera build Forge
ever ships.** Scott, 2026-09-22, after the fourth refusal in three weeks of calibration:

> "Camera should never ever reject, I'd rather have bad data then it reject the whole thing, we
> can calibrate bad data, we can't calibrate a rejection. Never ever, ever, ever, should the
> camera ever, reject my filming angle or data. Make that rule number 1."

> "The athlete is going to film from any angle, so we have to make it work, there's no 'perfect
> angle'. The camera should never reject. Ever."

Earlier the same day, the same rule in its first form: "our camera system should never, ever
reject data, accept it wrong, that gives us something to work with, rejected data does nothing
for us."

**THE FILMING ANGLE IS NEVER A REASON TO REFUSE ANYTHING.** There is no angle the pipeline is
entitled to turn down, and no posture. Every refusal this repo has shipped was geometrically
correct and still wrong, because the thing it refused was the only evidence anybody had.

A wrong number carries information: it can be compared against a bar sensor, replayed through
the harness, and used to find the fault. A refusal carries none -- the athlete filmed a set, the
app kept the video, and nobody can tell a 40% scale error from a broken tracker from a bad angle,
because no number was written down.

Before adding ANY check to this pipeline, ask what it does when it fires. If the answer is
"withholds a number the pipeline already computed", the check is wrong as written: make it a
flag and a caveat instead, and let the number through.

- **A capture always writes its numbers**, however little the pipeline trusts them, alongside the
  accuracy caveat (`shared/camera-accuracy-copy.ts`) and the `trackingDiagnostics` blob saying
  what went wrong. The caveat is how an athlete is told not to trust it; silence is not.
- **Withholding a number is a LAST resort and needs a reason that is not "it might be wrong."**
  Every number this pipeline produces might be wrong; that is what calibration is for. The bar is
  "a reader would be actively harmed by seeing this", not "we are not confident".
- **Never ship a refusal before its replacement.** The shoulder-width refusal (2026-09-22) was
  correct on the geometry and still wrong to ship: it removed the only ruler a bench press had,
  with nothing behind it, so two builds produced less than the morning had. If a source is going
  to be refused, the source that replaces it lands first, in the same build or an earlier one.
- **This does not weaken the plausibility gates.** A single frame that implies an impossible
  velocity is still dropped -- that is filtering a sample, not refusing a take. The rule is about
  the SET: a set that was filmed gets a row, a number and an explanation, always.
- **NO SURFACE EVER TELLS THE ATHLETE WHERE TO STAND, AND NO TAKE RAISES A BANNER ABOUT ITS
  ANGLE.** Scott, 2026-09-29, on "Range of motion came out as 116cm ... Filming square to the
  side, camera level with the bar, gives the most reliable read": "fix that error message, and
  make a note in Claude.md to never have it pop up again. The athlete is able to film from any
  angle." The take that raised it was a rep-splitting bug (the segmenter took the un-rack as a
  rep, see docs/camera-tracking-notes.md "Bench at an angle, 2026-09-29"), and the banner blamed
  the camera angle for it. A plausibility finding goes into `trackingDiagnostics` for the report
  and nowhere else; the athlete sees the accuracy caveat every camera number already carries,
  and never a sentence about where the phone was. Trust-score notes state the angle as a fact
  ("Filmed from an angle"), never as a fault. **AND NOTHING BEFORE A TAKE EITHER** (Scott,
  2026-12-15, on the "Where to film from / Keep in frame" card: "Take them all out, no
  warnings"). That card was added 2026-09-05 (`b65f0201`) and made a must-dismiss centre card
  2026-09-08 (`298954d3`); this file's 09-29 line still allowed it ("may still DESCRIBE a view
  before recording"), and the 12-11 change that lets the next take be filmed while the last is
  read made it reappear between every set. It is gone. `exercise-camera-profile.ts` keeps its
  view text for diagnostics and tests only; no screen draws it
  (`no-surface-tells-the-athlete-where-to-film.test.ts`).

# **RULE #2: FIX EVERY FINDING. AN UNFIXED FINDING IS A USELESS FILMING.**

Scott, 2026-12-08, after a round was handed back with "still open" items: "Why do you have things
open? ... Your laziness is unacceptable and everything needs to be looked at. You leaving things
open makes for a take that isn't complete. Why should/would I film on this next build when things
are incomplete? ... any finding gets a fix unless it truly doesn't have one which is
understandable ... rule two is fix all findings. An unfixed find is a useless filming."

- **Every finding from a round is fixed in that round, before the build is handed over.** A bug, a
  number that is off, a system that did not do its job, a record that was missing: each one is
  looked into until its cause is known and fixed.
- **"Open" is allowed only when there truly is no fix**, and then the entry must say three things:
  what was tried, the measurement that shows it did not work or could not be done, and exactly
  what the next take has to record so the fix can be made. "Not looked into" is never a reason.
  "Needs more takes" is never a reason by itself (Rule #7).
- **A missing record is not a reason to stop.** If the evidence for one take is gone, read the
  earlier takes of that lift, the saved traces and the code. The fix can come from those.
- **Do not hand over a build with a known unfixed finding and no such entry.** Say what is fixed,
  and for anything that is not, why it has no fix yet.
- This does not weaken Rule #1 (nothing rejects) or Rule #6 (measure the scatter before fitting):
  a fix is a cause found and corrected, never a number forced to match one take.

- BATCH TestFlight uploads; do not upload per change. After pushing a change to
  `main` that actually affects the iOS app, run `verify_build`
  (`.github/workflows/ios-testflight.yml`, `workflow_dispatch`), NOT `beta`.
  Accumulate changes and spend one `beta` upload roughly every 20 of them.
  Explicit user instruction (Scott, 2026-09-06): "stop uploading we are wasting
  uploads on these small builds, queue them all, once we get to lets say 20,
  lets upload, obviously push them to verifybuild so we know they won't get
  bounced." This supersedes the earlier "always upload, don't ask" instruction
  ("Yes upload to testflight, don't ask anymore just do it" / "Make a note to
  always upload to Apple") -- the "don't ask first" half still stands, it is
  only the per-change upload that stops. Neither lane needs confirmation.
- **NEVER ASK WHETHER TO PUSH OR UPLOAD. SCOTT SAYS WHEN NOT TO.** Scott, 2026-09-22: "I will
  tell you when I don't want you to push things", after "stop asking me to upload I've been
  waiting on you this whole time." The default is ship; a hold is something he states, and it
  lasts until he lifts it (he held one earlier the same day -- "don't ship it I want to test
  the camera first" -- which is exactly how a hold is meant to arrive). Asking costs him a
  round trip he has already paid for twice.
- **CALIBRATION WORK IS ALSO EXEMPT FROM THE BATCH.** A change whose whole purpose is to make
  the next filmed set measurable -- a new diagnostic, a segmentation rule, a scale source -- is
  worthless on `main`: it only produces evidence once it is on the phone that does the filming.
  Push `beta` the moment such a change is committed. Scott: "when youre calibrating push then
  right away." This does not reopen per-change uploads for ordinary work; the batch above still
  governs everything that is not blocking a capture.
- `verify_build` is now a real pre-flight, not just a compile check: it archives,
  signs, AND runs `xcrun altool --validate-app` against the archive, so it
  answers "would App Store Connect accept this binary" without creating a build
  record or spending upload quota. That is what makes the batching safe -- it
  catches the whole rejection class (missing purpose strings, entitlement
  mismatches, bundle problems) that used to only surface at upload time. It was
  added after a Health purpose-string change archived cleanly, passed the old
  `verify_build`, and was then rejected at upload with error 90683.
- Both lanes follow the same "does this reach the app" rule as before: skip
  entirely when a change genuinely cannot reach it (this file, an admin-only
  server route the app never calls, a workflow file, docs, a server-only
  dependency). The web bundle is compiled into the native binary, so client-only
  changes DO reach it. When in doubt, run `verify_build`.
- When a batch is ready, run `beta` once on the current `main`. It ships
  everything accumulated since the last upload, so there is no need to upload
  per commit to keep anything from being missed.
- This environment's local git checkout has repeatedly reverted `main` to a stale
  commit between tool calls, especially after an idle gap (waiting on a build,
  a long pause between user messages) -- looks like a container-resume quirk in
  the remote sandbox, not anything wrong with the repo or with how commits are
  made. `origin/main` is never affected, and recovery is always a clean
  `git fetch origin main && git merge --ff-only origin/main` (verify
  `git status --short` is empty first). Once bitten (a whole audit run against
  a checkout ~112 commits behind origin/main, producing a real false report):
  run that fetch+ff-only check at the START of any work in this repo -- before
  reading files for research, not just before committing -- so stale state gets
  caught before it feeds conclusions, not just before it feeds a push.

## RULE #7: EVERY TAKE MOVES EVERY FILMED LIFT CLOSER TO THE OVR. NO WAITING FOR MORE SETS.

Scott, 2026-11-16, cancelling the "5+ sets before a setting moves" rule a Claude session wrote on
2026-11-11 and attributed to him: "I want one fix per lift per take, every single time I film we're
trying to get closer to 0% to the OVR. OVR is the gold standard equipment we have so we're trusting
that" / "No cancel that rule ... every single time we film, numbers need to move even if it's .001
closer, that's my rule."

- **The OVR is the truth.** Every filmed lift that has an OVR screen gets at least one fix per take
  that moves THAT take closer to the OVR, even by .001. "Wait for more sets", "inside the scatter"
  and "one take is not evidence" are not reasons to move nothing.
- **One fix per lift**, in that lift's own `FITTED_OVERRIDES` record (a number) or a shared RULE
  where the fault is a rule. Write the before and after on this take into
  `FITTED_OVERRIDE_EVIDENCE`, and say what the ledger replay shows it does to that lift's earlier
  takes. That is reporting, not a veto.
- **Bugs first** (a cut-off file read, a wrong rep count, a refused landing): a bug is fixed on
  sight and does not use up the lift's fix.
- **Why the numbers start high each week** (Scott, from Fable): there was no body-measuring
  framework, so every take guessed where the body was from scratch. The body memory below is what
  ends that.
- `shared/lift-standing.ts` and `scripts/sweep-lift-setting.ts` stay as tools that report a lift's
  average and spread. Their "5+ sets" gate decides nothing.

## THE BODY MEASURING TOOL IS A LEARNING MODEL. IT NEVER BLOCKS, AND NOBODY "FIXES" ITS ACCURACY.

Scott, 2026-11-16: "Put it in Claude.md about the body measurement tool, should never block, we
should never try to 'fix it' it's a learning model and won't be accurate to start we know this
learning curve." And: "fable said it wouldn't kick in until it learned more and was above average."

- **It never blocks anything.** No take, number, save or rep waits on it or is refused because of
  it (Rule #1). It records `calibration.bodyModel` on every take and joins the scale only on a lift
  in `LIFTS_WHERE_THE_BODY_MODEL_VOTES`, once its readings beat the blend.
- **Its early inaccuracy is expected, not a defect.** Do not tune it, refuse its teachers or rewrite
  it because its first readings are off. It gets better by learning more takes.
- **What IS fixed is plumbing that stops it learning at all**, because then it can never climb the
  curve. 2026-11-16: the bar dialog taught every bone from landmarks already multiplied by the
  scale, then multiplied by the scale again, so it stored an upper arm of 3mm (`46a29447`; a bone
  outside 0.08-1.3m is not stored, and the bad ones on the calibration account clear themselves).

## CI red that IS real: the production npm audit blocks the deploy

Added 2026-10-06. `build-and-migrate` has an **Audit production dependencies** step, and
`deploy` hangs off that job -- so a new advisory in the PRODUCTION tree stops the commit
reaching Render, silently, with the deploy showing as `skipped` rather than failed. This is the
one CI red that is neither a flake nor a duplicate run, and it is the first thing to check when
both the main run AND the branch run fail on the same SHA (the duplicate-run pattern below has
one of them succeed).

It fired for the first time on `b97b69bb`, 2026-10-06, on four advisories published after Pass A
cleared the tree the day before: `@capacitor/ios` and `@capacitor/android` 8.5.0 (CRITICAL,
remote content loadable at the app origin through the internal HTTP proxy path),
`proxy-addr` 2.0.7 (CRITICAL, IP spoofing via an IPv4-mapped IPv6 trust subnet -- which on Forge
decides what every rate limiter and every consent record's `ipAddress` sees) and `compression`
1.8.1 (high, DoS). `npm audit fix` cleared all four inside the existing semver ranges, so only
`package-lock.json` moved: 8.5.0 -> 8.5.2, 2.0.7 -> 2.0.8, 1.8.1 -> 1.8.2.

**A Capacitor bump is a NATIVE change even though only the lockfile moved.** The iOS project
takes its plugins through SPM (`ios/App/CapApp-SPM`, no CocoaPods), regenerated by
`npx cap sync ios` in the workflow, so the native side picks the new version up on the next
build with nothing to edit by hand -- and that is exactly why it needs `verify_build` rather
than riding along unproven.

This step is the reason `tailwindcss-animate` was moved to devDependencies in Pass A: with
build-time packages in `dependencies`, the production tree carried six advisories permanently
and a REAL one in the server's own tree would have been invisible among them. Keep it that way.

**IT FIRED AGAIN 2026-10-22, ON THE SIBLING STEP, AND THE CURE CRASHES ON THE SANDBOX'S OWN NPM.**
`Audit build tooling` (the whole tree at `--audit-level=moderate`, step 10) went red on
`6157bae9` and `685fe491` -- **four CI runs, both refs, two commits**, which is NOT the
duplicate-run pattern below (there one of the two succeeds). Read the step NUMBER: step 10 of 16
means typecheck, the unit suite and the production audit all PASSED and nothing about the code
was the problem; it also means steps 11-16 -- the build, the reconciler, the seed, the FK-drift
check and **the whole integration suite** -- never ran, so a commit that dies here is unproven
by everything after it, not just unaudited. Four advisories published between 10-20 and 10-22:
`vite` <=6.4.3 (high, five CVEs incl. cross-origin script execution through custom middleware),
`@vitest/mocker` and `vitest` <=4.1.11 (moderate, code injection via unauthenticated manual mock
registration) and `ip-address` <=10.7.3 (moderate, quadratic zone-identifier match). **The last
one is in the PRODUCTION tree** -- `express-rate-limit` -> `ip-address`, so it reaches every rate
limiter -- and it passed step 9 at 18:23 and failed it locally two hours later, i.e. the deploy
blocker above was minutes from firing on its own. Fix inside the declared ranges, so only
`package-lock.json` moved: vite 6.4.3 -> 6.4.5, the seven vitest packages 4.1.11 -> 4.1.12,
chai 6.2.2 -> 6.3.0, tinyrainbow 3.1.1 -> 3.2.0, ip-address 10.7.2 -> 10.7.4.

**`npm audit fix` AND `npm update` BOTH CRASH HERE, AND `--legacy-peer-deps` IS NOT THE
WORKAROUND -- IT SILENTLY DELETES PACKAGES.** On npm 10.9.7 (what Node 22 ships, so what the CI
runner and this sandbox both have) every form of the fix dies with
`Cannot read properties of null (reading 'edgesOut')` in arborist's `#loadPeerSet`, while
resolving vitest's five OPTIONAL peers (`@vitest/browser`, `@vitest/ui`, `happy-dom`, `jsdom`,
`canvas`). A plain `npm install` is fine; it is only the ideal-tree rebuild that a version change
forces. `--legacy-peer-deps` makes the command SUCCEED and is the trap: it skips peer resolution
altogether, so it dropped **`react-is`, `ts-custom-error` and `@zxing/library`** from the tree
(the net -33 lines in the lockfile diff were the tell, and the diff is the only place it is
visible -- npm reports nothing). The next `npm run build` then failed with
`Rollup failed to resolve import "react-is" from recharts/es6/util/ReactUtils.js`, which would
have been a RED STEP 11 on top of the red step 10 and reads as a code problem. **A flag that
makes a resolver stop resolving is not a bypass for a resolver bug.**
**What works: run the update with a NEWER NPM, from a scratchpad, without installing it.**
`npm install --no-save npm@11.21.1` into a temp directory, then
`<that>/node_modules/.bin/npm update vite vitest ip-address` -- 56 insertions / 56 deletions,
**zero packages added or removed**, `lockfileVersion` still 3, `package.json` untouched. Then
prove CI can use it with CI's own npm: `npm ci` on 10.9.7 installed all 905 packages from the
npm-11-written lock with no error, and typecheck, the 405-file unit suite (4744 passed,
unchanged), `npm run build` and BOTH audits are green on that tree. Do not install a newer npm
globally in the sandbox to do this -- the lock is the only artifact, and it has to be readable by
the npm the runner actually has.
**A vite bump reaches the phone.** The web bundle is compiled into the native binary, so the
build tool that produces it moving two patches is a client change: `verify_build`, same argument
as the Capacitor paragraph above.

### AND IT FIRED A THIRD TIME, 2026-10-24, AND THE ONLY FIX WAS A MAJOR MIGRATION

CI was red on EVERY run from 1920 to 1933 -- across four commits and both refs, so not the
duplicate-run pattern -- at **step 9, "Audit production dependencies"**. Read the step number: 9
of 16 means typecheck and the 414-file unit suite PASSED and nothing about the code was the
problem, and it also means steps 10-16 never ran, so **every commit in that window is unproven by
the build, the reconciler, the seed, the FK-drift check and the whole integration suite**, not
merely unaudited. Five advisories.

**FOUR FIXED INSIDE THEIR RANGES, so only `package-lock.json` moved** (13 insertions / 13
deletions, zero packages added or removed): `body-parser` 1.20.6 -> 1.20.9 (high, DoS via
trailing bytes after a compressed request body), `multer` 2.4.0 -> 2.5.0 (high, DoS via a pending
async `fileFilter` after request teardown -- Forge's whole upload path), `fast-uri` 3.1.8 -> 3.1.9
(moderate, and moderate is what step 10 fails on) and `serialize-javascript` 7.0.7 -> 7.1.4 (low,
taken while the tree was open). Applied with the **newer-npm-from-a-scratchpad** recipe the
2026-10-22 entry records, because npm 10.9.7 still crashes in arborist on any ideal-tree rebuild
and `--legacy-peer-deps` still silently deletes packages.

**THE FIFTH HAD NO FIX INSIDE ITS RANGE, AND THAT IS THE PART WORTH KEEPING.** `zod <4.6.6`
(high, memory exhaustion validating oversized constrained collections) -- and zod is the validator
on **every input path in this app**: every route body, the consent schemas, the billing schemas.
npm named the fix as **4.6.7 with `isSemVerMajor: true`**, and there is no stable 3.x patch: the
only zod versions past 3.25.76 are `3.26.0-canary` prereleases. So the choice was a major
migration or an indefinitely red CI with no integration coverage on any commit.

**THE ALLOWLIST WAS CONSIDERED AND IS NOT FOR THIS.** `scripts/npm-audit-check.mjs` exists for
exactly this shape -- an entry with a reason and an expiry, an expired entry failing the build --
and its own header says it is "for advisories that have **no fix**"; the one live entry (`braces`)
reads "npm reports no fixed version". zod HAS a fix, so allowlisting it would use
unfixable-advisory machinery to defer a fixable high on the production tree. **And the tempting
shortcut is worse:** zod 4 ships a `zod/v3` compatibility subpath, so bumping to 4.6.7 and
repointing the eleven imports at `zod/v3` would turn the audit green while running the same v3
code the advisory's range covers -- a flag that makes a resolver stop resolving, in a new costume.

**THE MIGRATION IS 14 EDITS IN 4 FILES AND THREE MECHANICAL CLASSES.** Measured before it was
decided: 17 typecheck errors, nothing else.
- `required_error:` -> `error:` (6). Behaviour-preserving **here** for a reason worth checking
  before copying this elsewhere: every `required_error` message in this repo is IDENTICAL to its
  adjacent `.min()` message, so a missing and a too-short value already said the same sentence,
  and a specific check's own message (`.email()`, `.max()`) still wins over the type-level
  fallback.
- `errorMap: () => ({ message: M })` -> `message: M` (8). Proven identical rather than assumed:
  the old `errorMap` fired for ANY issue on the field, and a probe confirms `message` does too --
  an **unticked** box and a **missing** box both give "Tick the box."
- `z.record(V)` -> `z.record(z.string(), V)` (2). zod 4 requires the key type; the key was always
  a JSON string, so naming it changes nothing.
Plus `drizzle-zod` 0.7.1 -> 0.8.3, which had to move: 0.7.1 peers `zod >=3.0.0`, **satisfied by
zod 4 and written before it existed** -- a satisfied peer range is not a statement of
compatibility -- while 0.8.3 peers `^3.25.0 || ^4.0.0`.

**WHAT WAS MEASURED, because a compiling migration is not a correct one.** 0 typecheck errors;
the unit suite **414 files / 4825 passed, identical to the pre-migration baseline**; `npm run
build` green; both audits exit 0 with 0 vulnerabilities at or above moderate; `npm ci` on CI's own
npm 10.9.7 installs all 905 packages from the npm-11-written lock; **zero packages added or
removed** and two lines in `package.json`. The two `drizzle-zod` schemas were probed directly
(they are `.pick()`ed to plain text columns and `.extend()`ed with hand-written zod, which is as
low-risk as drizzle-zod gets): valid accepted, missing rejected, the custom max-8 message
preserved, the enum rejected, and **`.default()` still applied** -- the interaction most likely to
have broken. And every realistic email still validates: plus-tags, subdomains, hyphenated school
districts, uppercase. `a@b` is now rejected for having no TLD, which is a change and a correct one.

**THE ONE REAL BEHAVIOUR CHANGE, recorded rather than hidden: zod 4's DEFAULT messages are
different, and routes return `parsed.error.issues[0]?.message` to users.** "Required" is now
"Invalid input: expected string, received undefined"; a short string reads "Too small: expected
string to have >=2 characters". That reaches a user only where a schema sets no message of its
own -- every signup, consent and agreement schema sets one -- so it is more technical prose on the
thin edge rather than a wrong answer, and the 4825 tests that assert specific messages are all
still green.

`shared/zod-stays-above-the-advisory.test.ts` is the ratchet, and it exists because **a peer
warning is the obvious thing somebody "fixes" by pinning a dependency back**, which here silently
reopens a high on every validation path. It states the floor npm named (4.6.7), checks the
DECLARED range and the INSTALLED tree separately (the one that runs is the resolved one), asserts
`drizzle-zod`'s own peer declaration names a 4.x range rather than trusting a version number, and
forbids the three zod-3 spellings in the four migrated files. Two mutations, each caught.

### AND A FIFTH FIRING OF STEP 10, 2026-10-31: THE FIX WAS AN OVERRIDE PAST THE DECLARED RANGE

CI run 2006 on `37867e34` (round seven) went red at **step 10, "Audit build tooling"**. Read the
step NUMBER: typecheck, the 432-file / 5052-test suite AND the production audit (step 9) all
PASSED, so nothing about the commit was the problem -- and steps 11-16 never ran, so that commit
is unproven by the build, the reconciler, the seed, the FK-drift check and the whole integration
suite, not merely unaudited. Three advisories, all dev-tree, all transitive, **12 vulnerabilities
(2 low, 10 moderate)**: `glob` <=14.0.1 (moderate, AbortSignal cancellation bypass allowing
post-timeout filesystem traversal), `minimatch` <11.0.1 (moderate, DoS via globparts
amplification) and `deepmerge` >=4.2.0 (low, prototype poisoning of merged objects).

**`npm audit fix --force` WOULD HAVE RIPPED OUT CAPACITOR 8.** It named the fixes as
"Will install `@capacitor/cli@4.8.2`" and "Will install `vite-plugin-pwa@1.1.0`" -- both
DOWNGRADES, four majors and one major back respectively. npm reports a downgrade as a "breaking
change fix" with no sign that it is going backwards, which on this repo would have taken the iOS
plugin bridge with it.

**THERE IS NO UPSTREAM FIX FOR EITHER MODERATE, AND THAT IS THE NEW FINDING.** `rimraf` 6.1.3 IS
the latest release and declares `glob: ^13.0.3`; `@capacitor/cli` 8.6.0 still declares
`rimraf: ^6.0.1`. So nothing in that chain can resolve a glob past 14.0.1 by being updated.
Likewise `filelist` 1.0.6 declares `minimatch: ^5.0.1` and top-level `glob` declares
`minimatch: ^10.1.1`. **Every available fix was therefore a forced major OUTSIDE the consumer's
declared range** -- `glob: ^14.0.3` and `minimatch: ^11.0.3` as `overrides`, which is a stronger
claim than the satisfied-peer case this file already warns about ("a satisfied peer range is not
a statement of compatibility"); here the range is not even satisfied.

**SO IT WAS MEASURED RATHER THAN ASSUMED, ON THE TWO PATHS THAT ACTUALLY EXERCISE THEM.**
`npm run build` drives minimatch through vite-plugin-pwa -> workbox-build ->
@trickfilm400/rollup-plugin-off-main-thread -> ejs -> jake -> filelist, and it is green with the
service worker generated (332 precache entries, 20 routes prerendered, first-paint budget OK) --
which matters because `client/src/sw.ts` is custom and a broken worker is the 2026-10-10
"/parent-notice 404 for every existing visitor" bug. `npx cap sync ios` drives glob through
@capacitor/cli -> rimraf, and it finished in 0.688s with all 17 plugins found and Package.swift
written. Applied with the **newer-npm-from-a-scratchpad** recipe the 10-22 entry records, because
npm 10.9.7 still crashes in arborist on an ideal-tree rebuild.

**THE LOCKFILE LOST EIGHT PACKAGES AND EVERY ONE TRACES TO THE OVERRIDES -- CHECKED, NOT WAVED
THROUGH**, because a net package loss is exactly the signature `--legacy-peer-deps` leaves when a
resolver stops resolving. 1039 -> 1032, one added: `rimraf/node_modules/glob` and
`filelist/node_modules/minimatch` (plus its two brace-expansion deps) are gone because both now
use the hoisted copies; `foreground-child`, `jackspeak`, `@isaacs/cliui` and the top-level
`signal-exit` 4.x are gone because glob 14 dropped glob 11's bin dependencies, and it gained
`@isaacs/nonrecursive-glob-match`. **The one that looked like a real break was not**:
`@ionic/utils-process` and `@ionic/utils-terminal` still declare `signal-exit`, and the tree holds
it at 3.0.7 nested under each of them -- it was glob's own top-level 4.x copy that went. A scan
for "is this package still required" is not enough; look for the version it is required AT.

**`deepmerge` HAS NO FIX AND DOES NOT NEED THE ALLOWLIST EITHER.** 4.3.1 is the newest release and
the advisory range is `>=4.2.0 <=4.3.1`, so this is the braces shape -- but it is **low**, and both
audit steps run `--audit-level=moderate`, so `npm-audit-check.mjs` already filters it out by
severity and exits 0. An allowlist entry was written and then deleted: adding one for an advisory
the gate does not fail on would put an expiry date on a non-event, and the entry would come due in
December for nothing.

**AND READING THE GATE FOUND A REPORTING BUG IN THE GATE.** The success path printed
`Object.keys(vulns).length - covered.size` -- EVERY remaining advisory -- under the words "at or
above ${level}", so it read **"npm audit: 4 vulnerabilities at or above moderate"** and exited
**0**. That is the same sentence shape as the failure line at the bottom of the same file
("${failing.length} vulnerabilities at or above ${level}", exit 1), so **a green gate and a red one
read alike** -- this file's own "a correct empty state and a broken gate are the same pixels", in
the script whose whole job is to tell them apart. It now says
`0 vulnerabilities at or above moderate after the allowlist (4 below moderate, reported and not
blocking)`.

**A NATIVE CHANGE RODE ALONG AND IS DECLARED RATHER THAN HIDDEN.** `npx cap sync ios` regenerated
`ios/App/CapApp-SPM/Package.swift`, moving the `capacitor-swift-pm` pin 8.5.0 -> **8.5.2** to match
the `@capacitor/ios` 8.5.2 the lockfile has carried since the 10-06 audit fix; the checked-in file
had simply never been regenerated. The workflow runs `cap sync` itself, so this changes nothing CI
would not have done -- and by the Capacitor paragraph above it is still a native change, so it gets
`verify_build`.

**What was measured:** `npm ci` on CI's own npm 10.9.7 installs all packages from the npm-11-written
lock; `npx tsc --noEmit` clean; 432 files / 5052 passed / 2 expected fail, identical to the
pre-change baseline; `npm run build` green; both CI audit steps exit 0 run exactly as CI runs them.
`package.json` moved two lines and `FITTED_OVERRIDES` is untouched -- no camera number moves.

### AND THE FOURTH: `brandForUserId` MAKES A FIRE-AND-FORGET SEND LAND AFTER THE RESPONSE

Scott, 2026-10-24: **"I have gotten about 15 cl run errors."** He had, and more than that --
**24 CI failures and 13 CodeQL cancellations in one day.** It decomposes into exactly two code
causes and two things about how I was pushing, and only the first of the four needed a code fix.

**THE CAUSES, IN SEQUENCE, AND THE SECOND WAS HIDDEN BY THE FIRST.** Read the step NUMBER:

| runs | step | cause |
|---|---|---|
| 1929-1934 | **9**, Audit production dependencies | the zod advisory, fixed by `ce4ae810` |
| 1935-1940 | **16**, Integration tests | `a-claimed-athlete-is-told-they-have-a-coach.itest.ts` |

The second had been latent for five runs. CI died at step 9 the whole time, so it never reached
step 16 -- **the commit that introduced it was unproven by the integration suite**, which is what
this file means when it says a commit that dies early is unproven by everything after it rather
than merely unaudited. Fixing the audit is what made the real red visible, so it reads as "the
zod fix broke the tests" and is the opposite.

**THE MECHANISM, MEASURED RATHER THAN REASONED ABOUT.** `sendEmail` is an async function, so its
body runs synchronously up to its first `await` -- and on the UNBRANDED path there is no await
before `testOutbox.push`. Driving the real function proves it: an unbranded `sendEmail(...)` with
no `await` is **already readable on the next line**. Pass `brandForUserId` and two awaits appear
ahead of the push:

    const { storage } = await import("./storage");            // a real module load, the first time
    brand = await storage.getEffectiveBrandingForUser(id);    // a query
    ...
    testOutbox.push({ to, subject, html, from });             // only now readable

So **the hazard is exactly one shape: a send that is NOT awaited AND carries `brandForUserId`.**
Neither half alone is a problem, which is precisely why it hid -- this repo has unawaited sends
that are perfectly safe (`void emailSignedCopy(...)` is deliberately unbranded and says so in its
own comment) and branded sends that are perfectly safe (every roster, campaign and device email is
awaited, because its route reports what was actually delivered and cannot know without waiting).
There are **four** unawaited branded sends, all in `auth.ts`, and only one had a test reading its
outbox.

**AND ONLY THE FIRST OF THAT FILE'S FOUR CASES EVER FAILED, which is the tell.** The first call is
the only one where `await import("./storage")` is a genuine filesystem load and compile rather than
a cache hit, so it is the only one slow enough to lose. **A race whose loser is always the first
test in a worker reads as one broken test rather than as a race**, and that is how it got through
review. Reproduced locally at about **one run in three**; with the fix, six for six; and with the
wait neutered to a zero timeout the flake comes straight back, so the wait is demonstrably the
thing doing the work rather than the rewrite.

**THE FIX IS IN THE HARNESS, NOT THE PRODUCT, and that is a decision.** The fire-and-forget send is
deliberate -- a mail outage must never be able to fail a signup -- and it is the same family of
intentional unawaited writes that `retry-on-deadlock.ts` already exists for. Awaiting the sends to
make tests easier would put an email provider on the critical path of account creation.
`server/test-support/wait-for-email.ts` is the sibling of that file: a bounded poll that **THROWS,
with the recipients and subjects the outbox actually held**, so a route that sends nothing still
fails and fails readably. A helper that waited and then returned undefined would convert every
missing-email bug into a silent pass, which is the inversion this file keeps having to relearn. The
sleep is a real timer, never an immediately-resolving one -- `retry-on-deadlock.ts` records that a
loop whose sleep resolves at once starves the timer queue, so the suite HANGS instead of failing
and a hang in CI is a job timeout that reads as another fault entirely.

**THE WHOLE SUITE WAS SWEPT AND EXACTLY ONE READ WAS RACY**, which is the reassuring half. Eight
itests read `testOutbox`, 28 reads between them; every other one is safe for a reason read off the
handler with line numbers -- the send is awaited (`branding-page`, `coach-roster-document-emails`,
`email-list`, `new-device-approval`), it is unbranded so the push is synchronous
(`institutional-agreement-sign`), or the test calls the awaited notifier directly
(`terms-reacceptance`, whose five ABSENCE assertions would otherwise be the worse bug -- an
unwaited absence check fails GREEN and nothing announces it).

**THE RATCHET DISCOVERS THE HAZARD FROM THE SOURCE** rather than listing what was fixed:
`an-unawaited-branded-send-lands-late.test.ts` finds every unawaited `sendEmail` carrying
`brandForUserId` (comments stripped, bounded by the call's own parens, `sendEmail`'s own
declaration excluded) and forbids an itest reading `testOutbox` directly unless it carries a reason
naming why that send cannot land late. It is a `.test.ts`, so it runs on every `npm test` with no
Postgres -- the same argument `the-reset-survives-an-unawaited-write.test.ts` makes.
**Six mutations; the fifth was NOT caught by the first draft and is worth keeping:** inverting the
scan to look for AWAITED branded sends left every case green, because `auth.ts` holds both kinds,
so "the set is non-empty and mentions auth.ts" is true either way. `terms-change-notice.ts` is the
directional landmark now -- branded and awaited, so it appears only under an inverted scan -- pinned
by filename, not line. **And the comment strip is proven in the DANGEROUS direction**: a comment
quoting `waitForEmailTo(` above a direct read leaves the scan green with the strip removed and reds
it with the strip in, so prose cannot excuse the very thing being scanned for.

**THE OTHER HALF OF SCOTT'S INBOX WAS ME, NOT THE CODE, AND THIS FILE ALREADY SAID SO.**
- **Every commit was mirrored to the development branch, so every red was doubled.** 12 commits x 2
  refs = the 24. The "CI red that is not a test failure" section says it in as many words: "The
  cheaper cure is not to mirror the branch on every commit. Push it when it has actually diverged,
  not after every merge to main." Mirroring per commit buys nothing and doubles the noise.
- **13 CodeQL cancellations were rapid pushes superseding each other.** CodeQL runs on `main` with
  `cancel-in-progress: true`, so five pushes in ninety minutes leave its matrix half-cancelled and
  the check reads failure. That is the setting working; the remedy named here is fewer rapid pushes
  to main, and I made five.

**AND PRODUCTION WAS NEVER BEHIND, which is the thing to check first and I checked it late.** Render
is `autoDeploy: yes`, `trigger: commit` on `main`, so it deploys independently of the `deploy` job:
all twelve commits deployed and the newest went live. A skipped `deploy` beside a red CI is noise
here, not a blocked release -- confirm it from the Render deploy list rather than inferring it from
the job graph.

**THE LESSON I OWE THIS ENTRY: a green local run is not a green suite.** I reported "849 integration
tests pass" and pushed, and the failing test was in that run -- it passed because the race is
1-in-3. One run of a suite is evidence about one run.

**AND MY FIRST VERSION OF THAT LESSON SAID "run it several times, or do not call it proven", WHICH
THE SWEEP THEN MEASURED AND DISPROVED.** Driving the real login route 25 times, the unawaited
branded "New login" send was readable on the very next line **15 times out of 15, maximum lateness
0ms** -- because an HTTP round trip is longer than two WARM awaits. **Repetition does not surface
this class.** The hazard bites only where `await import(...)` is a genuinely COLD load, which is
exactly why only the first of four cases ever failed and why 1-in-3 was as reproducible as it got.
So the honest rule is not "run it more": it is **a test that reads a side effect of an unawaited
write must wait for it, whether or not repetition ever caught it** -- the guard has to be
structural, because the evidence that you need one is nearly undetectable by running the test.

**THE HAZARD SURFACE IS LARGER THAN THE SCAN SEES, AND THE FORBIDDEN-FORM CASE IS WHAT ACTUALLY
PROTECTS.** `sendsThatLandLate()` finds unawaited DIRECT `sendEmail(` calls carrying
`brandForUserId` -- four today, all in `auth.ts`. It does NOT find the INDIRECT shape: an unawaited
call to a function that internally awaits a branded send. The sweep named four more of those in the
same file -- `sendVerificationEmail`, `issueGuardianInviteIfNeeded`, the guardian consent
confirmation, and `trackNewSession`'s "New login" continuation (which is explicitly never awaited).
A transitive scan was considered and not built: it would have to follow calls through helpers and
would rot, while the `FORBIDS an itest reading the outbox directly` case already covers every one
of them, because it is a rule about the TEST and so does not care which send is behind the read.
Read the discovery scan as a diagnostic aid and the forbidden form as the guard.

**AND THE SAME COLD-IMPORT MECHANISM EXISTS OUTSIDE EMAIL, WHERE IT IS ALREADY HANDLED.**
`recordDeliveryAttempt` (`health-probes.ts`) is unawaited and its `withPool` does
`await import("./db")` -- the identical shape -- and `job-health.itest.ts` already polls for it,
as `system-events.itest.ts` does for `recordSystemFailure`. Those two hand-roll their own `until`
helper, which is the duplication `wait-for-email.ts` should absorb if a third appears. Several
other deliberately-unawaited writes have NO test exposure at all (`recordAiUsage`,
`touchSessionLastSeen`, the two AI knowledge logs, the MFA secret's self-upgrading re-encrypt, the
background ingest workers), so they are latent rather than broken.
**Recorded and NOT fixed:** `job-health.itest.ts` fires two unawaited writes, waits for only one
and reads the other, which is fragile by construction -- it relies on `pg.Pool` dispatching
FIFO, which the test never states. Measured 700/700 clean, including 300 runs with the pool
saturated, so it is not a live fault; reordering those two lines would make it one.

### AND ONE MORE THAT IS REAL: A DEADLOCKED TRUNCATE IN THE TEST HARNESS (2026-10-09)

Run 1757 on `b88d8850`. **`deploy` hangs off the integration job, so one aborted TRUNCATE stopped
the commit reaching Render** -- same consequence as the audit above, different cause, and it
presents as a plain red test rather than as anything about the deploy.

Read the ANNOTATION, not the step name. Postgres named the cycle itself: "Process 693 waits for
AccessExclusiveLock on relation 20622; blocked by process 694. Process 694 waits for
AccessShareLock on relation 20606; blocked by process 693." One side is `resetDatabase`'s TRUNCATE
(AccessExclusive on every table at once) and the other a plain reader. **The reader is deliberate
product behaviour**: several writes in this app are documented as best-effort and never awaited
(the AI usage counter, the session store's `touch()`, the fire-and-forget sends), so a request
that already returned 200 can still have a statement in flight when the next test's `beforeEach`
fires. `fileParallelism: false` does not help -- the race is inside one file, not between two.

**This is the one place a retry is the cause-level fix and not a shrug**, and the distinction is
worth keeping because "flake is not a root cause" is otherwise the rule. The cause is known and
intended; the harness is what has to tolerate it; the competing statement finishes in
milliseconds, so the re-sent TRUNCATE finds the locks free. `server/test-support/retry-on-deadlock.ts`
retries on **SQLSTATE 40P01 alone**, is bounded at five, and rethrows the ORIGINAL error
untouched, so nothing real can hide behind it. `resetDatabase` also takes its table list
`ORDER BY tablename` -- which does not prevent the deadlock (a reader locks in its own order
regardless) but stops an unordered `pg_tables` scan making the same race appear and vanish for no
visible reason. `the-reset-survives-an-unawaited-write.test.ts` is a `.test.ts`, NOT an itest, so
it runs on every `npm test` with no Postgres; mutation-tested seven ways. **Its two "gives up"
cases throw a sentinel after twenty times the bound** on purpose: an unbounded retry whose sleep
resolves immediately is a tight async loop that starves the timer queue, so the suite HANGS
instead of failing, and a hang in CI is a 25-minute job timeout that reads as something else.

### AND THE THIRD: "Docker pull failed with exit code 1" -- FIXED BY REMOVING THE REGISTRY

Same day, runs 1759, 1760 (and its re-run) and 1761. `Initialize containers` failed in 12-19
seconds with that message, retried three times with backoff by the runner itself, on **three
consecutive commits across four attempts over ~35 minutes**. No step after it ran, so nothing
about the code was tested either way and `deploy` was skipped each time. **A job that fails at
step 2 in under 20 seconds has not run a test; check the step NUMBER before reading a red
integration job as a broken one.**

**AND THE FIRST VERSION OF THIS ENTRY SAID "NOT something a workflow change fixes", WHICH WAS
WRONG.** It is true that nothing fixes Docker Hub from here -- and that is the argument for not
depending on it. `services: postgres: image: postgres:16` put an unauthenticated Docker Hub pull
on the critical path to the Render deploy, and Actions runners share outbound IPs while Docker
Hub rate-limits anonymous pulls per IP, so this is neither rare nor ours to fix at the registry.
The runner image already ships PostgreSQL 16, installed and stopped, so a step that starts it
costs a few seconds and removes the registry from the path entirely -- the same shape as the
local recipe in the Tests section, which has always used the sandbox's own Postgres. The DSN is
unchanged (host service, default port), so nothing downstream of the job knows the difference,
and the step FAILS LOUDLY with a named remedy if a future runner image stops shipping Postgres
rather than falling through to a cryptic connection error forty lines later.

**AND THAT GUARD CRIED WOLF ON HALF OF 2026-10-10's RUNS, FOR A REASON WORTH KNOWING BY HEART.**
Runs 1768, 1774, 1776 and 1778 on main (and 1765, 1771, 1775 on the branch) died at step 2 in
one second with "No postgresql service on this runner image" -- on the SAME image version
(ubuntu-24.04 20261004.327.1) that passed the step on 1770, 1772 and 1777. Scott: "I've gotten
alot of ci errors." The log's line above the error says it: `Failed to print table: Broken
pipe`. The guard was `systemctl list-unit-files | grep -q '^postgresql'` under `set -o
pipefail`: `grep -q` exits on its FIRST match and closes the pipe, systemctl then dies writing
the rest of its table, the pipeline is non-zero, and `if !` reads that as "not found". Whether
it fires depends on whether systemctl finished writing before grep quit -- a race, hence half.
**`pipefail` and `grep -q` do not belong in the same pipeline**; read to EOF (`grep` without
`-q`, output to /dev/null, or test the captured string). Reproduce in any shell:
`set -o pipefail; yes | grep -q y; echo $?` prints 141. Nothing about the code was tested on
those runs and `deploy` was skipped, but Render auto-deploys on push, so every commit still
reached production -- the red was noise, loud noise, and the only cost was Scott's inbox.

## CI red that is not a test failure

Added 2026-10-05, after six of them in one evening. **Check the REF and the SHA before reading a
red CI run as a broken build.** Three separate causes, none of them a failing test, all of them
caused by how this repo is pushed to:

- **One commit, two refs, two runs.** Every commit goes to `main` AND to the development branch,
  so GitHub starts two identical runs of the same SHA. On `b9f0f6d3`, run 1666 on main SUCCEEDED
  and deployed while run 1667 -- the same commit on the branch -- was cancelled at 15:02. The
  concurrency group in `ci.yml` is keyed on `github.sha` now, so the two share a group and the
  second waits instead of competing. `cancel-in-progress` stays FALSE on purpose: true would let
  a branch push cancel main's in-flight run, and `deploy` hangs off that job, so the commit would
  silently never reach Render.
  **The cheaper cure is not to mirror the branch on every commit.** Push it when it has actually
  diverged, not after every merge to main.
- **A run cancelled at exactly 15:0x is not a timeout.** `build-and-migrate`'s limit is 25
  minutes (raised from 15 the same day, for a real timeout). A cancellation at 15:01 is runner
  contention or a superseding run; a cancellation with NO steps recorded is a job that never got
  a runner at all. Read `started_at` / `completed_at` on the JOB, not the run's wall clock, which
  includes queue time.
- **CodeQL goes red on GitHub's own infrastructure, twice over, and neither is a code problem.**
  Added 2026-10-07, run 1108 on `9c66b332`: three of five legs failed while CI on the same SHA
  succeeded and deployed. **Read the ANNOTATIONS, not the step list** -- every leg failed at
  "Perform CodeQL Analysis", which looks like a real finding and was not:
  `gh api repos/{owner}/{repo}/check-runs/<id>/annotations` said so in one line each.
  - `Analyze (swift)`: "The job was not started because it repeatedly failed to be acquired (5
    attempts)", beside a notice about macOS arm64 capacity. It never got a runner -- the same
    thing as the no-steps-recorded cancellation above, reported differently.
  - `Analyze (javascript-typescript)`: "attempted to run with improved incremental analysis but it
    did not complete successfully ... possible reason is disk space constraints ... **This failure
    has been recorded in the Actions cache, so the next CodeQL analysis will run without improved
    incremental analysis.**" It is GitHub's own optimisation running out of disk, and it SELF-HEALS
    -- the re-run does not use it. A re-run of the failed jobs is the whole fix and is the one
    legitimate re-run (the job died before analysing anything).
  **Nothing hangs off CodeQL.** `deploy` hangs off CI's `build-and-migrate`, so a red CodeQL beside
  a green CI means the commit reached Render. Check that before reading a red check as a blocked
  deploy -- it is one `gh api .../jobs` call on the CI run.
- **CodeQL goes red when a newer push supersedes it.** It runs only on `main` pushes with
  `cancel-in-progress: true`, so several pushes in a few minutes leave half its matrix legs
  cancelled and the check reads failure. That is the setting working; the fix is fewer rapid
  pushes to main, not a workflow change.

How to tell in one command: list the recent runs with their `head_branch` and conclusion. If the
same SHA shows a success on `main` and a failure elsewhere, nothing is broken.

## Tests

- Two suites, deliberately separate. `npm test` needs no database and must stay
  that way -- nobody should need Postgres installed to check that a readiness
  score is computed correctly. `npm run test:integration` (`*.itest.ts`,
  `vitest.integration.config.ts`) runs against a real Postgres, because
  `server/storage.ts` is ~21k lines of queries and mocking the Drizzle builder
  well enough for an assertion to mean anything would amount to asserting
  against the mock.
- This sandbox has no database running by default but Postgres 16 IS installed.
  To get one (the integration suite provisions its own database on top of it,
  and CI already runs one as a service container):
  ```
  mkdir -p /var/lib/postgresql/forge-test && chown -R postgres:postgres /var/lib/postgresql
  su postgres -c "/usr/lib/postgresql/16/bin/initdb -D /var/lib/postgresql/forge-test -U postgres --auth=trust"
  su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/postgresql/forge-test -o '-p 5433 -k /tmp' -l /tmp/pg.log start"
  export TEST_DATABASE_URL="postgresql://postgres@localhost:5433/forge_integration_test"
  ```
  `initdb` refuses to run as root, hence the `su postgres`. With a database in
  hand, `npm run db:reconcile` against a throwaway one is also the fastest way
  to prove a migration edit actually executes -- worth doing for any change to
  `server/reconcile-schema.ts`, since a broken statement there fails the deploy.
- **A NEGATIVE SOURCE ASSERTION MUST STRIP COMMENTS FIRST. THIS COST FOUR FALSE RESULTS IN ONE
  DAY (2026-10-22) AND IS THE MOST REPEATED SELF-INFLICTED FAILURE IN THIS REPO.**
  A POSITIVE assertion is safe against raw source: a comment mentioning the right thing while the
  code does the wrong thing fails for other reasons. A NEGATIVE one is not -- **prose about what
  the code no longer does is indistinguishable from the code still doing it**, and the comment
  explaining a fix is exactly where the old form gets quoted.
  The four, all on the same day, three of them in tests written that day:
  - the camera ratchet's first draft asserted a FILE contained `TRACKER_FOR_TRACKING_LEVEL`, and
    the comment above the call contains those words -- so replacing the call's mapping with a bare
    `"jump"` literal left the test GREEN (2026-10-20);
  - `height-ruler-uncertainty.test.ts` went red because a comment quoted the removed
    `uncertaintyFraction: 0.05`;
  - `the-filming-roles-are-one-set.test.ts` went red because its own comment quoted the
    `["athlete","coach","admin"]` array it was documenting the removal of;
  - and the inverse, which is worse because nothing announces it: `/export \{ X \}/` unanchored
    matched `// export { X };`, so commenting the export out passed under mutation. Anchor to line
    start (`/^export \{ X \};/m`).
  **The cure is two lines and belongs in any test with a `.not.toMatch` or `.not.toContain` on
  source:** strip `/* */` blocks, then strip `//` to end of line, then match. Mutation-test every
  negative assertion -- a negative that has not been broken on purpose is not known to work.
- **AND A SCAN THAT ENUMERATES ACCEPTED FORMS FAILS ON EVERY CORRECT CHANGE, THEN GETS "FIXED" BY
  LENGTHENING THE LIST.** State what is FORBIDDEN instead; it accepts every correct change and
  refuses every wrong one. `height-ruler-uncertainty.test.ts` went red TWICE on correct changes
  because it listed two accepted spellings of the height row and the fix each time was to add a
  third; `coach-profile-response.test.ts` -- itself a monument to this lesson, with a long comment
  about a regex that "encoded the shape of the single instance that prompted it" and so "certified
  five live leaks as absent" -- had the identical flaw in two more cases, asserting the literal
  `toPublicUser(updated)` and going red on a change that served its purpose strictly better. Both
  now assert the rule.
- **AND NEVER BOUND A SOURCE SCAN BY A CHARACTER COUNT.** `routes.slice(start, start + 2000)` is
  how `coach-profile-response.test.ts` found a route's handler, and a nine-line comment pushed the
  `res.json` past the window. CLAUDE.md already records this as `stripe-checkout.test.ts`'s bug
  including the half that is worse than a false red -- a fixed window also PASSES for a match that
  sits inside it but belongs to an unrelated handler further down the file. Bound by the next
  `app.<verb>(` (see `handlerFor` in that file), which is what "this route's handler" actually
  means. Proven by mutation: deleting the route's own call reds it instead of finding the next
  one's.
- **NEVER RUN TWO INTEGRATION SUITES AGAINST ONE DATABASE.** `TEST_DATABASE_URL` names the
  database, every test file's `beforeEach` TRUNCATEs every table in it, and nothing coordinates
  two `vitest` processes -- so a quick four-file run started while a full run is in flight
  truncates tables under it and both sides report failures that are not there. Cost an hour on
  2026-10-14: twelve tests in `add-on-entitlements.itest.ts` failed with 401 on every request
  (the session rows had been truncated mid-file), read as a real regression, and passed 20/20 the
  moment they were re-run on a database of their own. A 401 or an empty read on EVERY case in a
  file is the signature; the fix is a second URL
  (`...localhost:5433/forge_itest_adhoc`), which the harness creates and reconciles on first
  use. Keep the full run on `forge_integration_test` and send every ad-hoc run elsewhere.

## Working alongside other Claude sessions

- Split by FILE OWNERSHIP, never by task. Several findings living in the same
  file means constant conflicts; worse, work in this repo is often ordered
  (a backfill before the reads that depend on it), and out-of-order here means
  data loss rather than a merge conflict.
- `server/storage.ts` and `shared/schema.ts` take one owner and cannot be
  shared -- everything imports the schema. Natural disjoint slices are
  `server/auth.ts`, the `*-job.ts` files, the client camera trackers
  (`client/src/lib/*-tracking.ts`, the tracker dialogs, `ios/`), and new test
  files.
- Everyone branches from the same commit, rebases before pushing, and pushes
  small and often. A session that needs a schema column or a server route
  outside its files should ask the owner rather than reach across.

## Camera tracking

- **ON A CALIBRATION DAY, READ THE STATUS BOARD BEFORE ANYTHING ELSE**, then the ledger:
  `docs/camera-tracking-notes.md` opens with "STATUS BOARD" (what works and must not be touched,
  what is known not to work and is not tried again, what the latest evidence points at) and
  `shared/accuracy-ledger.ts` holds one replayable row per sensor-paired take. Scott, 2026-10-29:
  "I want you keeping a running log ... so we don't keep going in circles with what works and
  what doesn't, when your feed goes stale you don't remember what you fixed yesterday in the
  camera or last week." **Every session ends by updating the board and adding its rows to the
  ledger, before the push.** A take that is not a ledger row is not measured; a fix that is not
  on the board will be re-proposed.
- **Read the camera architecture section below first.** Three parts -- body
  tracker, object tracker, overwatch -- and everything here sits inside that
  shape. This section is the older, mode-specific notes; it is not the design.
- Read `docs/camera-tracking-notes.md` before changing anything in the tracking
  pipeline or adding a capture mode. Two constraints in particular are not
  visible from the code and will produce plausible, wrong numbers if missed:
  **Olympic lifts need their own path model** (bar-path deviation and peak
  velocity both assume a straight vertical line, which a correct clean or
  snatch deliberately is not), and **camera angle decides which axis is
  measurable** (filming from behind puts forward-back drift on the estimated
  depth axis, the least reliable number the tracker produces).
- Trust scores exist for every mode now, but every threshold in them is
  uncalibrated. Treat a score as a relative signal until someone has run real
  footage through it.
- Only back squat, Pendlay row, bench press and box jump have been tested
  against real lifts. Everything else is unvalidated.
- **Every calibration finding names the piece of code it belongs to.** Scott, 2026-09-28: "make
  sure you're taking notes too, what code is supposed to do what, so if something screws up we
  know exactly which piece it was." `docs/camera-tracking-notes.md` carries one dated section per
  sensor comparison, and each symptom in it points at a function. The diagnostics export
  (`/api/admin/tracking-report/captures/recent`, the last twenty captures) is the evidence those
  sections are written from; when a fix needs a number the export does not carry, add the field
  to the export in the same change, or the next comparison cannot be made.

## RULE #5: ALL THREE CAMERA SYSTEMS RUN ON EVERY SINGLE LIFT. NO EXCEPTIONS.

Scott, 2026-10-05, after the fourth calibration session in a row where the object witness was
thrown away and the scale fell back to body rulers alone:

> "it should also be detecting the barbell in the barbell and exercises. And in the medball
> throw it needs to be detecting the medball along with the body, we need to be detecting both
> object and body in every single lift, make that rule in Claude.md. Camera system has two
> systems, object and body detector, they need to work in unison always to produce a truly
> trusted number. And never reject. We have talked about this at least 100 times now."

And immediately after, correcting the count:

> "That's what the ai overwatch is for too, so rule should be 3 camera systems, all working
> hand in hand for the most trusted numbers, or something like that, but for every single lift."

**BODY TRACKER, OBJECT TRACKER, OVERWATCH. ALL THREE, EVERY LIFT, EVERY TAKE.** He has said this
at least a hundred times and it keeps being lost, so it gets its own number. Rule #3 says no
sensor is ever switched OFF and the architecture section says what the three parts are; this
says the quieter thing that keeps happening instead -- a system that is nominally part of the
design is simply not asked for on a given tracker, or runs and has its reading discarded on
every take, which is indistinguishable from being off and is worse, because the diagnostics
read as though it was there.

**A number corroborated by one system is not a trusted number, it is an assertion.** Body
rulers agree with each other by construction -- they are built from the same landmarks -- so a
blend of body rulers alone can return `scaleCorroborated: true` and be 8% wrong, which is
exactly what the 2026-10-04 pairing did. The object is the only ruler in the scene whose real
size is KNOWN, and overwatch is the only thing that can hold the two against each other. Take
either away and the remaining system has nothing to be checked by.

### What the 2026-10-04 pairing actually showed

Read off `trackingDiagnostics.objectDetection` and `.objectLock`:

| Take | Object detected | Lock held | Secondary lock | Overwatch |
|---|---|---|---|---|
| Back Squat | **18 of 840 frames (2%)** | 32/840 (4%) | **0 frames** | ran |
| RDL | 391 of 585 (67%) | 390/585 (67%) | **0 frames** | ran |
| Box Jump | **0 frames** | `objectLock: null` | n/a | **never ran** |
| Med ball throw | never reached the server | | | |

- **The box jump had NO object system and NO overwatch.** `av-jump-tracker-dialog.tsx` passes no
  `trackingMode`, so `AvCoreMlImplementDetector.targetLabel` returns nil, the detector is inert,
  `objectLock` comes back null and overwatch has one witness and nothing to arbitrate. Scott
  jumped onto a box and the system that is supposed to find the box was not running. This is the
  clearest violation of this rule in the repo.
- **The squat found its barbell on 2% of frames**, with 90 candidates rejected on confidence and
  39 on size. The plate scale that did emerge was then rejected outright
  (`plateRejectedReasons: ["size_vs_grip", "aspect_ratio", "too_large_for_a_plate"]`).
- **The secondary barbell witness has never once held a lock** on either barbell take --
  `framesLockHeld: 0` on both. The second class exists precisely so a take with unrecognised
  plates still has an object, and it is contributing nothing.
- So on both barbell lifts the scale was decided by body rulers ONLY. **The 0.05 -> 0.1 refit of
  `HEIGHT_RULER_UNCERTAINTY` is a stopgap over this, not a fix for it**, and is to be read that
  way: it makes today's numbers land while the object system is failing to produce a usable
  reading. The real work is the detector.

### What this means for any change

- **A tracker that does not ask for an object class is broken, not simple.** Every capture mode
  names the object it expects, and if the scene genuinely has no implement (jump, sprint,
  mechanics, horizontal_load) it names what it DOES have -- a box, a ground plane -- or records
  explicitly that it has none, so overwatch's silence is a recorded fact and not an absence.
- **A rejected object read is a BUG REPORT, not a successful guard.** Three rejection reasons
  firing on one squat plate, 90 candidates refused on confidence, a secondary that never locks:
  those are detector problems. A guard that fires on every take has replaced the sensor it was
  meant to check.
- **"The object was rejected" is never a finished answer to a wrong number.** The next question
  is what the detector was looking at. `referenceObject`, `plateMeasuredPx` and the
  `candidatesRejectedBy*` counters exist for that and are to be read, not skipped.
- **Never fit a body-ruler constant without first saying what the object system produced.** If
  the answer is "nothing", the work is the detector, not the constant.
- **AND IT STILL NEVER REJECTS THE TAKE** (Rule #1). All three failing is a take with a number,
  a caveat and a `trackingDiagnostics` blob -- never a withheld number. Mandatory means
  mandatory to RUN and to RECORD, never mandatory to succeed.
- **Neither detector leads** (Rule #3). This rule adds no hierarchy. It says all three must be
  PRESENT so overwatch has something to arbitrate. One witness is not unison.

## THE FOUR ROLE "PROFILES" ARE NOT FOUR, AND THE SPLIT HE WANTED IS ALREADY THERE 446 TIMES

Added 2026-10-22. Scott, after the camera registry: "There's 4 unique 'profiles' each with
profile setting, calendar settings, so on and so forth ... I want there to be 4 different
heights, one for free agent, one for athlete, one for coach, one for admin ... if I want to
adjust the admin profile, I don't want it to change the free agents profile settings. Does that
work? **We aren't 'calibrating' anything, but would it be better to keep it the same?**"

**HIS OWN PARENTHESIS IS THE ANSWER.** A read-only survey of all 260 role conditionals (22
agents, 0 errors; `docs/role-conditional-survey-2026-10-22.md`) says do not split, for five
reasons, and found one live defect that **has no role conditional in it at all**.

- **TWO OF THE FOUR ARE NOT WHAT THEY LOOK LIKE.** `shared/schema.ts:88` is
  `pgEnum("role", ["coach","athlete","admin","guardian"])`. **"Free agent" is not a role** -- it
  is `role === "athlete" && coaches.length === 0`, recomputed per request -- so a record keyed on
  it is keyed on a LIVE DERIVED STATE: an athlete who joins a program would switch which record
  they read mid-account, and their height would appear to change. No migration, no event, nothing
  logged. **"Guardian" IS a role**, with its own dashboard and its own profile surface, and it was
  missing from the four. Three slices found this independently.
- **THE SEPARATION ALREADY EXISTS, 446 TIMES, IN THE GATES.** `requireRole` is 284 `"coach"`,
  162 `"admin"`, 154 `"athlete"`, 2 `"guardian"`, plus 95 `ProtectedRoute` declarations each
  naming one role. **Coach and admin are not two settings of one surface; they are 446 disjoint
  gates.** Giving an admin a coach capability is 284 edits, not a set-membership change.
- **NOTHING HERE IS FITTED**, which is this file's own test for a split. Height is typed by a
  person; no measurement, no drift, nothing to leak.
- **FOUR COPIES WOULD MULTIPLY THE LEGAL SURFACE BY FOUR.** Profile surfaces carry the biometric
  release, research consent, the terms snapshot, `trackingOptOut`, the guardian link and the date
  of birth that gates under-13. A legal surface has failed silently FIVE times on record here. A
  wrong camera number is a caveated number; a wrong consent flag is unlawful collection from a
  child.
- **AND THE CAMERA REGISTRY'S OWN COST IS NOW MEASURABLE**: 270 records shipped 10-06, and the
  10-20 audit found `cameraTunablesFor` was read by 1 of 15 trackers with `FITTED_OVERRIDES`
  still empty. Two weeks to learn it was mostly unwired, for a problem that needed the shape.
- **74% OF THE BRANCHING IS CORRECT.** Of 194 classified: 143 correctly inert, 24 visibly
  degraded, 17 silently wrong, 10 unreachable. The concentration is permission gates (73) and
  data shape (46), not profile settings (27).
- **THE SEPARATION THAT DOES EXIST IN PROFILE CODE IS PER-ACTION, AND THAT IS THE BETTER AXIS.**
  Three `heightIn` validators -- `signupSchema` and `claimProvisionalAthleteSchema` at `min(1)`,
  `updateProfileSchema` at `min(0).nullable()` -- because signup must REQUIRE what a later edit
  may CLEAR. `min(0)` is benign (`!heightIn || heightIn <= 0` is guarded in six places in the
  camera code, so 0 is fail-closed). `updateProfileSchema` is ONE role-agnostic write path.
  Four roles x three actions would be twelve validators for a field nobody measures.

**WHAT TO DO INSTEAD, AND IT IS ALREADY THE REPO'S OWN PATTERN:** separate the DECLARATIONS,
share the MECHANISM. `ROLES_THAT_FILM_THEIR_OWN_TRAINING` is the model -- one named set in
`shared/`, read by the flag and the writer, held in step by a test. That was the fix for the
2026-10-19 bug and it is the fix for this class. 12 further sites want that same set; the
survey lists the rest.

### THE LIVE DEFECT: A RESPONSE THAT CARRIED THE CALLER'S IDENTITY AND NOT THEIR FLAGS

`toPublicUser` (exported) strips secrets and returns the row. `toPublicUserWithSections` (which
was NOT exported) calls it and attaches twelve flags needing storage. So **every user object
`routes.ts` handed back was flag-free by construction**, and three client dialogs seed the
`/api/auth/me` cache from exactly those responses with a wholesale `setQueryData` replace.

**A coach or admin opens Edit My Profile, types their height, saves -- and the response unsets
`biometricReleaseRequired`.** The workout screen stops asking for the release, the capture gate
goes on dropping their traces, nothing logs it. **The recovery path built for bug #2 of 10-19
re-armed bug #1 of the same day.** `isPrimaryCoach` rode the same write, so a primary coach who
saved a notification preference read "ask your primary coach" on billing and Coaches Corner until
a refetch, and `hiddenSections` stopped hiding -- the exact failure `auth.ts:281-293` warns about
in words.

**IT HAS NO ROLE COMPARISON IN IT**, which is why seven slices of `role ===` greps were blind and
the completeness critic is what found it. Two things kept it invisible: the twelve flags are
declared OPTIONAL on `PublicUser`, legitimately, so "not applicable to you" and "not computed on
this response" are the same value; and the one test over these serializers asserted what must be
STRIPPED and was blind to what must be ATTACHED.

**SIX ROUTES CARRY THE FLAGS NOW, NOT THREE AND NOT SEVEN.** The survey named three; three more
had the same defect. `PATCH /api/coach/roster/:athleteId/profile` is deliberately left flag-free:
it returns the ATHLETE's row to a coach, where the flags are meaningless to the reader and a leak
of that athlete's consent state (its body is discarded anyway).
`every-self-response-carries-the-flags.test.ts` discovers every `toPublicUser(` and holds each to
one of two readings -- **a rule about whose row it is, never an exception list**, because a list
rots and this one would rot toward the bug.

**Also shipped:** both client hooks read the filming set instead of re-typing it (a divergence
there is SILENT -- the hook decides whether to ASK the server); the 14 `requireRole([...])` gates
are deliberately NOT rewritten, because `requireRole` is typed against the `Role` union so a
`ReadonlySet<string>` would trade a compiler check on a permission gate for cosmetics, and a
divergence there is LOUD -- a ratchet holds them equal instead; `admin/users.tsx` and the
`z.enum` role-change schema name the same three strings and answer a different question (which
roles an admin may ASSIGN) and the test asserts they stay separate;
`shared/home-route-by-role.ts` replaces two hand-written four-way chains, each with a trailing
`return "/athlete"` that silently absorbed any role it had not been told about; the signup height
DISCARD is fixed while the athlete-only REQUIREMENT stands (whether the coach form should ask is
acquisition friction and is Scott's); and an empty profile patch is a read rather than a drizzle
throw that hangs the request -- `updateCoachBranding`'s bug of 10-11, one table over.

**STILL OPEN, NAMED SO IT IS NOT MISTAKEN FOR DONE:** nine silently-wrong findings survived both
adversarial lenses and seven are unfixed. Three are one job in `storage.ts` -- account deletion,
the video retention cap and the stale-account purge are all scoped `role = 'athlete'`, so a coach
or admin who films their own training is exempt from the cap the $9.99 add-on raises and leaves
files behind on deletion; they want the filming set at all three sites and were left because each
changes what gets DELETED, which wants its own commit and its own itest. And
`documentAudienceFor` serves a **guardian** the athlete document checklist, because `/documents`
is open to every signed-in role and that helper has three audiences and tests two. 17 files no
slice reached, `debug-console.tsx:80` among them: the camera is granted to {athlete, coach, admin}
and the only on-phone diagnostic readout is admin-only, so a coach filming their own training
cannot see a save outcome. Server-side except four client files: `verify_build`.

### THE THREE RETENTION PATHS ARE DONE (2026-10-22), AND THEY TURNED OUT TO BE FOUR PLUS A LINK

Scott: "Fix the paths too." The three named above now read
`ROLES_THAT_FILM_THEIR_OWN_TRAINING` -- `deleteUserRecord`, `sweepVideoRetentionCap`,
`sweepStaleAccountVideos` -- plus a **fourth of the same shape the survey did not name**,
`getVideosEligibleForRetentionPurge` (the MINOR tier purge, 30 days under 13 / 90 days 13-17).
That fourth was the only one where the role word was defensible, and the reason it still moved is
worth keeping: `shared/roles-that-film-their-own-training.ts` says a coach or admin is "an adult
account by construction", which is a CONVENTION and not an enforcement -- `signupSchema` requires
a date of birth from a coach exactly as it does from an athlete and nothing refuses a minor coach.
That sweep is DOB-gated anyway, so for every real coach it is a no-op; a minor's
data-minimisation promise is the wrong place to rest on a convention.

**`deleteUserRecord`'s TWO BRANCHES WERE EXCLUSIVE AND A COACH WHO FILMS IS BOTH.** The athlete
branch cleans the account's OWN training files (set clips in `form-videos`, skeleton traces in
`set-traces/<id>/`, skill clips, the comment media on their assignments); the `else` cleans what
the account UPLOADED ABOUT SOMEBODY ELSE (authored comment video and stills, the brand logo).
Those answer different questions and a coach needs both, so they are two sequential `if`s now,
not an if/else. **The second branch is still `!== "athlete"` rather than coach-or-admin**, on
purpose: narrowing it would silently stop cleaning up for a GUARDIAN, and a branch that used to
run for a role must not stop running for it as a side effect of widening the branch above.
`retainSubjectAfterDeletion` is widened too and is INERT today -- it refuses without a
`researchSubjectId` and the mirror is athlete-scoped -- so it is there against the day mirror
membership changes, which is a CONSENT decision and not that function's to make.

**AND THE WIDENING COULD NOT SHIP WITHOUT A NEW MODULE, BECAUSE THE WARNING'S LINK IS
ATHLETE-ONLY.** The cap warning says "tap the heart within 7 days to keep it" and the grace clock
starts the moment the notice is DELIVERED -- and `/athlete/day/...` and `/athlete/calendar` are
`<ProtectedRoute role="athlete">`, so a coach handed that link is REFUSED while the countdown
runs. That is a silent deletion with a notice attached, which is the shape Rule #1 exists to
refuse. `shared/own-training-routes.ts` is the fix: athlete `/athlete/...`, coach `/coach/my/...`,
admin `/admin/my/...` (all three already routed; the coach and admin pages are `my-calendar.tsx`
and `AdminMyWorkout`), built from the account's own role, which both sweeps now select alongside
the id. **NOT merged into `shared/home-route-by-role.ts`**, which names the same three roles and
answers where signing in LANDS somebody -- the same QUESTION test the camera registry uses.
A skill warning still links to the calendar, because no role has a standalone skill-day URL.

**WHAT THIS CHANGES IN PRODUCTION, SAID PLAINLY BECAUSE IT IS SCOTT'S OWN ACCOUNT.** Enforcement
is on and `isBetaAccount` has defaulted false since 10-11, so from the next deploy the nightly
sweep really does cap a coach's and an admin's own training videos at **10 unfavorited per
exercise** (5 favorited exempt, 20/10 with the $9.99 add-on), with a 7-day warned grace. The
calibration account is an admin that films the same four lifts over and over, so it is the one
account on the platform likely to cross that. Two things take the edge off and one lever closes
it: **purging a video never touches its metrics** (the numbers, `trackingDiagnostics`, the scale
blend and the skeleton trace all survive -- the export that calibration is actually read from is
unaffected), the warning now links somewhere an admin can open, and ticking **Beta account** or
**Extra video storage** for that account makes it unlimited again -- **which was NOT true when
this was written and is now**: that tick had nowhere to be made for an admin until 2026-10-24
(see "THE CAP THE 10-22 WIDENING APPLIED TO SCOTT'S ADMIN ACCOUNT COULD NOT BE LIFTED" below),
and it is on the account's own row under More -> Users, not on `/admin/billing`. The
stale-account sweep cannot touch it at all (12 months inactive). Nothing is deleted on the deploy
itself: the first run only warns.

`server/a-coach-who-films-is-swept-too.itest.ts` (11 cases on real Postgres: a coach and an admin
over the cap, a coach under it, a GUARDIAN never swept, all three link shapes, the files really
gone on deletion for each role, and the rows proven present first),
`shared/own-training-routes.test.ts` (reads `App.tsx` and asserts every path is routed FOR THAT
ROLE -- a path typed in the map and not in the router is a link that refuses, and nothing else
would notice) and `server/the-retention-paths-cover-every-filming-role.test.ts`, which states
what is FORBIDDEN rather than listing the sites that were fixed, so a fifth retention path
written next year fails the day it is added. Nine mutations, each caught by the right case, and
under the three that revert a fix the ATHLETE cases stay green -- which is exactly what made this
invisible for as long as it was.

### AND THE FOURTH ROLE WAS ASKED FOR A PHYSICIAN'S CLEARANCE TO TRAIN (2026-10-22)

The role survey named "guardian" as the role missing from Scott's four. Two defects on the one
surface that asks a person for paperwork, both found by a read-only panel and verified against
the code before anything moved.

**`documentAudienceFor` TESTED TWO ROLE STRINGS WHERE THE pgEnum HAS FOUR**, so a guardian fell
through to the ATHLETE branch -- and the two halves then disagreed about WHICH athlete. The page
resolved `athlete_rostered` (it passes `hasCoach: isFreeAgent !== true`, and `useIsFreeAgent`
returns false for any non-athlete, so that is the steady state and not a flicker); both server
call sites resolved `athlete_free_agent` (they pass `hasCoach: false`). A parent saw "Your forms"
over two red REQUIRED rows about their own training and a footer counting two things for them to
do. **Both halves of acting on it were broken in OPPOSITE directions**: the participation waiver
-- the row the page PRE-SELECTED -- 400'd, because the server had resolved a different audience;
the medical clearance did NOT, so an adult's own physician's letter entered the admin review queue
of children's medical records, where the query joins `users` for an `athleteName` with no role
filter.

**A GUARDIAN'S CORRECT CHECKLIST IS EMPTY, and that is a positive answer from this file's own
rules rather than an omission.** They do not train (`ROLES_THAT_FILM_THEIR_OWN_TRAINING` is
athlete, coach, admin), so no clearance and no school waiver describes them; they do not supervise
through Forge, so the credential list is not theirs either -- `background_check`'s own `why` reads
"You coach minors through Forge", which is false of a parent. What a guardian signs is accepted IN
the app and lives in the consent ledger, which the page already rendered for them correctly, and
their child's paperwork is filed against the CHILD at `/documents/:athleteId`.

**AND THE SAME FIX CAUGHT A COACH BUG ONE LINE AWAY.** `documents.tsx` defaulted the upload kind
to the literal `"participation_waiver"`, which is not among a coach's four credentials either --
so the selector drew an empty box for every coach and a file picked without touching it POSTed a
kind the route refuses. The kind is derived from the audience now. **`"other"` survives on every
profile including a guardian's**, because it is the escape hatch for a form no list anticipated
and taking it away would be a refusal nobody asked for.

**AND A GUARDIAN COULD NOT SEE ANY NOTIFICATION FORGE HAS EVER WRITTEN THEM.** The bell is
rendered in `AppShell` for coach | athlete | admin, and a guardian never renders `AppShell` --
every other `ProtectedRoute` redirects them to `/guardian`, which draws its own header.
`GET /api/notifications` and its unread count are plain `requireAuth`, so the rows were being
written and shown to nobody. **What that cost is not hypothetical**: `storage.requestDocuments`
writes a `documents_requested` row to each linked guardian and then tries the email, and when the
email cannot go -- no address, Resend unconfigured, a send that failed on a mistyped address -- it
returns `delivery: "in_app_only"` and the coach's toast reads "the email couldn't be sent". That
asserts a delivery that reached nobody, so the coach stops chasing and the parent is never told
their child's medical clearance and participation waiver are missing.
**THE SAME PASS HAD ALREADY MADE THIS ARGUMENT IN THIS FILE AND MISSED THE BELL.**
`guardian-dashboard.tsx`'s own comment reads "a guardian had no way to change their password, see
or revoke their active sessions, report a problem, or delete their account: the routes all accept
them (`requireAuth`), only the doors were missing" -- one control over. And `storage.ts` records a
THIRD pass that fixed that notification's LINK to point at the child's page rather than the
guardian's own empty checklist. Three layers of one fix, each done partially.

**TWO DROPPED BY THE ADVERSARIAL LENSES AND NOT ACTED ON**, which is the panel working: the
admin-only debug console is a DECIDED state with no code change to make, and the two `storage.ts`
role-check findings are real but their proposed patch was refused as unsafe -- the third of its
three parts regresses something. Those stay open and named rather than half-fixed, along with the
17 files no slice reached.

The ratchet discovers roles from `roleEnum` and states what is FORBIDDEN (no role lands on an
athlete audience unless it trains), the audience type and the checklist map are held EQUAL rather
than one iterating the other, and two itest cases drive the real upload route and the real
compliance route. Client halves: `verify_build`.

### A ZERO ORPHAN COUNT IS NOT A GREEN LIGHT: THE FK REPORT PRINTS THE CASCADE IT WOULD EXPOSE

Added 2026-10-23, from the orphan cleanup's own follow-up. `reconcile-schema.ts` is additive-only
and `CREATE TABLE IF NOT EXISTS` is a no-op on a table that exists, so a `REFERENCES` clause
written inside such a block **never reaches the one database that is never fresh**. CI's drift
check passes trivially against an empty database, which is why `4 of 225 declared foreign keys are
MISSING` on production went unnoticed.

**THE 0-ORPHAN KEY IS THE DANGEROUS ONE, WHICH IS THE OPPOSITE OF HOW A CENSUS READS.** The
census found `assignment_correctives.assignment_id` with 9 orphans, `program_day_id` with 9, and
`exercise_id` with **0**. Nine orphans means the constraint cannot be added until they are
cleaned; zero means it can be added **right now** -- and adding it completes
`exercises -> assignment_correctives -> workout_log_entries -> workout_set_entries ->
video_review_requests`, every hop declared CASCADE, with `deleteExercise` an unguarded bare
DELETE. One line away, `workoutLogEntries.exerciseId` is deliberately `set null`. **The missing
constraint has been protecting production from its own declaration**, and the FK added for
`workout_set_entries` extended that latent chain by one hop.

So `server/fk-drift-job.ts` prints the orphan census AND the deepest CASCADE path each missing key
would open, and `cascadePathsFrom` is pure and declaration-only (cycle-safe by recording the
repeat and not following it). **The three `assignment_correctives` decisions are Scott's and were
reported, not acted on.** And nothing the server imports may `process.exit` -- the drift CLI did,
so importing it from `index.ts` would have crash-looped the service on the very drift it reports;
the logic is in `server/foreign-key-drift.ts` now and a test forbids the path.

## "CAPTURE THIS FRAME" DID NOTHING ON THE PHONE, AND IT IS THE THIRD FILE WITH THIS BUG

Added 2026-10-24. The native page origin is `capacitor://localhost` and every upload is served
from the API host, so a `<video src={resolveApiUrl(...)}>` is CROSS-ORIGIN there. Plain playback
does not care. The moment a canvas `drawImage`s that element the canvas is **tainted**, and
`toDataURL` throws "the operation is insecure" rather than returning anything.

**`video-analysis-dialog.tsx` and `video-pose-analysis.ts` BOTH carry `crossOrigin="anonymous"`
with a comment explaining exactly this.** `video-annotation-dialog.tsx` did not -- and it had no
try/catch either, so the throw left an onClick handler, which React logs to a console **that does
not exist on a phone.** A coach tapping **"Capture This Frame"** got nothing: no toast, no error,
no state change, ever. The web build is same-origin, so it worked in every browser. **A
correction wired to two of three paths**, invisible because the paths that WERE taken worked --
the shape this file has now recorded eight times.

**THE ATTRIBUTE IS SAFE HERE, AND THAT HAD TO BE ESTABLISHED RATHER THAN ASSUMED**, because
withholding credentials usually breaks a gated fetch. The `/uploads` gate is
`verifyMediaUrl(path, exp, sig)` -- a **signed URL, not a cookie** -- and its own comment in
`routes.ts` says signed media URLs exist "precisely because the session cookie doesn't reliably
travel with a bare `<video src>` fetch on iOS native". So `crossOrigin="anonymous"` withholds a
credential the request never sent; the app-wide `cors()` already allows `capacitor://localhost`;
and the audit-log middleware beside it is best-effort and already documented as logging nothing
on native for the same reason. **Playback cannot break.**

**AND THE CAPTURE SAYS SOMETHING IF IT EVER FAILS ANYWAY.** The attribute is the fix; the
try/catch is what makes the NEXT failure legible on a device with no console. A sentence beats a
silent no-op even where the cause is not fixable from the client.

`a-video-read-into-a-canvas-is-cross-origin.test.ts` states the rule -- a `<video>` whose frames
are read back into a canvas must declare `crossOrigin` -- and discovers the files from the client
directory, scoped to a JSX element whose `src` goes through `resolveApiUrl` (a video built in JS
from a freshly recorded blob is same-origin and not this class, which is why the scope is not
every `drawImage` in the app). Elements are bounded by **matching their own angle bracket**, never
a character window. Four mutations, each caught by the right case -- including removing the
attribute from the SIBLING, which proves the scan sees both files and not just the one it was
written for, and the comment strip, which is load-bearing here because the paragraph above quotes
every pattern it matches.

**Also checked and NOT a finding:** `image-colors.ts` (the Branding page's pull-colours-from-a-logo)
reads `getImageData` inside a try/catch and degrades to no swatches, which is a visible
degradation rather than a silent throw.

## A PERMANENT REFUSAL WAS DRAWN AS AN INVITATION, AND TOASTED AS "TRY AGAIN"

Added 2026-10-24. `program-ai-chat-panel.tsx` handled exactly **one** status, 402, under a comment
stating the right principle in its own words -- "an expected, permanent state, not a transient
failure, so it gets its own quiet locked-state card instead of an error". Every other status fell
through to the normal render, where `messages` is undefined, so the **empty state** drew: "Tell me
what you want to build ... I'll ask if I need anything else before building your program." The
athlete types, and `send`'s `onError` says **"Couldn't send that, try again"** -- a transient
sentence for a permanent condition, so they try again, and again.

**404 IS REACHED WITH NOBODY DOING ANYTHING ODD.** The athlete programs route deliberately returns
a Free Agent their own programs PLUS every Forge-official one, so a template opens in the builder
with this panel beside it -- while the panel's own route resolves through
`assertCoachOwnsProgram`, which a template fails: 404 "Program not found".

**THE CARD NAMES WHAT DOES WORK, which is the half that makes it a fix rather than a refusal.**
Duplicate is drawn **unconditionally** on the program list -- unlike Edit, which sits behind
`p.editable` -- titled "Duplicate as a new editable program", and it POSTs a copy owned by the
athlete that the AI can then edit. A refusal naming no alternative is what Rule #1 is about.

`a-permanent-refusal-is-not-try-again.test.ts` holds both statuses as a closed list (the set is
decided by the route's own middleware, so a third should fail here deliberately) and asserts each
returns BEFORE the main render, so the composer is never drawn in that state and the generic "try
again" toast can only ever describe a real transient -- which is what makes keeping that toast
correct rather than lazy. **Its first draft asserted source ORDER between a render guard and a
mutation callback**, which decides nothing; recorded in the file, because the mistake is easy to
repeat and the corrected property is the interesting one. Two mutations caught; the comment strip
is defensive today and the file says so instead of implying coverage.

## "FORM CHECK VIDEO SENT TO YOUR COACH", TO SOMEBODY WITH NO COACH

Added 2026-10-24. `videoCheckMode` is `"comment" | "ai" | "off"` and all SEVEN places that
dispatched a form-check video were the same TWO-way branch over it --
`if (mode === "ai") aiFormCheck(...); else postFormVideo(...)` -- so **"off" took the COACH
path.** "off" is exactly the case with no coach in the loop for this day and no AI-authored
program: a Free Agent on a hand-built self-assigned program, or a coached athlete on a day they
assigned themselves. Three things followed and not one reads as a failure:

- a `workout_comments` row written to a thread **the page never mounts**, because the thread is
  drawn behind `hasCoachForThisProgram` -- the same flag that made the mode "off";
- a self-assignment's `coachId` is the athlete's OWN id, so the notification went to them;
- and the toast **"Form check video sent to your coach"**, to somebody who has no coach.

The POST succeeds, so there is no error; the comment is real, so nothing is lost; the only wrong
thing on screen is a sentence that sounds like success. **The CLIP was never affected** --
`onUpdateSet` attaches it before any of this, and "a tracked set always keeps its clip whatever
the form-check switch says" -- so "off" has nothing left to do but say so honestly.

**THE FIX IS ONE FUNCTION, NOT A THIRD BRANCH AT SEVEN CALL SITES.** Seven copies of a two-way
test over a three-valued union is how this happened once; the eighth caller would get it wrong the
same way. All seven now call `submitFormCheck`.

**AND THE DECISION IS A PURE MAPPING IN ITS OWN MODULE, BECAUSE A SCAN COULD NOT PROVE IT.**
`client/src/lib/form-check-destination.ts` maps the mode to `ai_feedback` / `coach_comment` /
`saved_to_set_only` in an EXHAUSTIVE switch with no default, so a fourth mode is a compiler error
here rather than a silent fall-through at seven sites. The reason it is a module and not a local
helper is a mutation that got past the first ratchet: that version asserted the helper's body
contained `=== "ai"`, `=== "comment"` and an `else`, and a mutation routing "off" into the comment
branch (`=== "comment" || true`, with the real third branch left behind `else if (false)`)
satisfied **all three and passed**. **A scan over a decision can only see the words the decision
is written with; it cannot see which way the decision goes.** So the test calls the mapping
instead -- three mappings, distinctness, and `formCheckDestination("off") !== "coach_comment"` as
the bug in one assertion -- and keeps one scan for the thing worth scanning: each mutation's
`.mutate` has exactly ONE caller, so a new call site cannot re-implement the branch.

Four mutations, each caught by the right case, including the one the scan version missed.
Client-side: `verify_build`, and it batches -- no camera number moves.

## A FREE AGENT WAS TOLD THEY HAD A COACH, AND SHOWN NO LIST OF WHAT THEY HAD SAVED

Added 2026-10-24. Three findings of one family, all client-side. **"Does this athlete have a
coach" arrives over the network**, so every surface branching on it has a THIRD state, and
`useIsFreeAgent`'s own doc already names it: "`undefined` while the answer isn't known yet --
callers should treat that as 'not yet', not as 'no'."

- **`athlete/progress.tsx` collapsed the tri-state and then read the boolean in BOTH polarities.**
  `useIsFreeAgent() === true` is correct for the `isFreeAgent` reads -- which is what it was
  written for -- and INVERTED for the `!isFreeAgent` ones: while the answer is unknown
  `!isFreeAgent` is TRUE, so a Free Agent was shown "Coach reviews" and "Ask your coach to check a
  lift" until the request landed. **The cards this repo deleted on 2026-09-22 because they
  "described something that could not happen" came back for the length of one fetch.** The two
  polarities are two names now: `hasCoach = coachKnown && !isFreeAgent`, and nothing about a coach
  is drawn before there is an answer.
- **`athlete/classes.tsx` guarded on `coachesFailed` and not `coachesLoading`** -- and
  `coachesLoading` was already destructured and already guards the catalog twenty lines further
  down the same file. All four queries fire in parallel on mount, so whenever `my-classes` won the
  race a Free Agent read **"Your coach hasn't enrolled you in a Class yet."** The comment above
  that guard shows the author reasoning about the FAILED case and missing the IN-FLIGHT one.

**AND THE ONE THAT IS NOT A FLICKER: A BUTTON WITH NO LIST.** `mode="self"` -- the ONLY surface in
the whole client that lists an athlete's own video reviews, one grep hit -- sat inside
`!isFreeAgent`, while the Video workbench that CREATES them is shown **only** to a Free Agent.
`VideoWorkbenchCard` passes `subject={{ kind: "self" }}`; video-compare's "Save as review" button
renders for every subject except a guardian; for a self subject it POSTs to
`/api/athlete/self-reviews`, which is `requireRole("athlete")` with no `requireFreeAgent`, so it
SUCCEEDS. A Free Agent on AI Coach + Video could save a review, edit it in that one dialog, and
never reach it again.

**That is the exact inverse of the bug video-compare's own comment records fixing** -- "both
saved-review lists promised something no button could produce" -- and it was invisible, because a
persisted row and a row that never saved look identical from the screen. The card's own comment
argued the other way ("the sending is the point ... whether they should get a self-comparison tool
INSTEAD is an open product question"), and that argument was true when it was written: **the
workbench, added later, is what answered the open question**, and nobody went back to the card.
`canSend` keeps the original point honest -- with no coach there is no "Send to coach" button in
the editor and the empty hint does not promise one -- and it takes `hasCoach`, not `!isFreeAgent`,
so it cannot flash while the answer is unknown.

**THE RATCHET'S RULE IS THE GENERAL ONE: the surface that LISTS a thing is reachable by whoever
can CREATE it.** `a-free-agent-is-never-told-they-have-a-coach.test.ts` discovers
`mode="self"` from the client directory rather than naming the file, forbids a coach-only block
guarded on a bare `!isFreeAgent`, requires the two-sentence card to consult `coachesLoading`, and
requires the Send button to sit behind `canSend`. Bodies are bounded by **matching the block's own
parens**, never a character window. Four mutations, each caught by the right case -- and the fifth
is the comment strip, which no mutation of the code could exercise, so it was proven directly: a
JSX comment quoting `{!isFreeAgent && (` leaves the scan green and reds it with the strip removed.

Client-side: `verify_build`, and it batches -- no camera number moves.

## EVERY ATHLETE A COACH ONBOARDED WAS WELCOMED AS A FREE AGENT

Added 2026-10-24, the third fix off the sweep. **"Is this athlete coached" was carried by a
NULLABLE DISPLAY NAME**, which is blind-spot form 4 from the role survey -- a coach's name standing
in for the relationship -- and it is why seven slices of `role ===` greps were blind to it.

`buildWelcomeEmail(user, coachName)` branches on `coachName` being truthy, and the claim handler
passed a literal `null` -- while `coachId` sat destructured TWO LINES ABOVE it, and
`claimRosterSeat(provisional.coachId, user.id)` had already run inside the storage call, so the
athlete is on that coach's roster by the time the email is built. The direct-signup route one
branch up has always passed `coach?.name ?? null` correctly, so this is **the same correction wired
to one of two paths** -- the shape this file has now recorded seven times.

**It is the only path by which a coach-provisioned athlete is ever created**, so every athlete
onboarded the way a school actually onboards one -- intake sheet, claim link -- got the FREE AGENT
body, which is wrong in four sentences and right in none:

| what it said | what is true |
|---|---|
| "You're training on your own for now" | they are on a roster |
| "Build your own programs by hand or duplicate a Forge template" | `FreeAgentGate` refuses them that builder |
| "the AI coach, the camera and the skills library are paid upgrades you can add whenever you want them" | `cameraAccessFor` and `skillsAccessFor` already grant a coached athlete both FREE, and the AI coach is not purchasable by them AT ANY PRICE -- a coached athlete deliberately gets no AI assistance and the tier checkout carries `requireFreeAgent`, so following that sentence ends in a refusal |
| "If you join a coach later using their invite code" | they just did |

and it omitted the one thing the coached branch exists to say: that whatever their coach assigns
appears on their calendar automatically. **This is the "a change that alters what the app CLAIMS
about money" class** -- it offered purchases to the one role that cannot make them -- which the
build-686 entry says ships on its own rather than waiting behind the batch counter.

**NOTHING SHOWED IT.** The send is fire-and-forget (`sendEmail` never throws), the body is never
logged, and the one test over this surface --
`welcome-email-promises-only-what-you-have.test.ts`, which is thorough and has caught this family
twice -- exercises exactly the three argument pairs somebody chose to pass the function:
coach/null, athlete/"Marcus Delacroix", athlete/null. **The function was never wrong.** The bug was
in which pair a call site handed it, and no case in that file looked at a call site.

**AND MY OWN READ FOUND A THIRD CALL SITE THE REPORT DID NOT NAME.** `routes.ts:8879`
(`POST /api/coach/branding/test-email`) passed `buildWelcomeEmail(user, user.name)` -- the
recipient's own name as the coach's. Not the same bug: a coach hits the `role === "coach"` branch,
which never reads the argument, so it was inert. But that route's own comment calls it "the one way
to see what an ATHLETE's inbox will show without inviting one", and it rendered the COACH
onboarding text, correctly branded and about the wrong person. It renders as the athlete now, with
the coach's own first name in the greeting (right for a test landing in their own inbox) and
themselves named as the coach. A Free Agent's copy is deliberately not previewable there: the route
exists to show a PROGRAM its own branded mail, and a Free Agent has no program.

**THE SCAN STATES WHAT IS FORBIDDEN: a literal `null` for `coachName` in server production code.**
Not a list of the two call sites, which would rot. A literal null is not "this reader has no coach",
it is "nobody looked", and the function cannot tell those apart; a COACH recipient never reads the
argument, so there is no legitimate reason to hard-code it -- which is precisely why the one that
did looked deliberate. `server/a-claimed-athlete-is-told-they-have-a-coach.itest.ts` drives the
real claim route and reads the real outbox (three of its four cases red against the pre-fix code;
the fourth asserts the PREMISE -- that the athlete really is on the roster when the email is built
-- and correctly passes either way, because if the claim ever stopped joining the roster the Free
Agent body would become the correct one and every other case would be arguing for the wrong thing).
**And the comment strip is proven load-bearing rather than assumed**: with a comment quoting
`buildWelcomeEmail(user, null)` the scan stays green, and with the strip removed it reds -- the
failure this file calls its most repeated self-inflicted one, demonstrated instead of guarded
against on faith.

## ONE SCHOOL'S EXECUTED CONTRACT WAS A BUTTON-TAP AWAY FROM ANOTHER SCHOOL

Added 2026-10-24, from the same sweep. **The most serious thing it found, and I refuted it wrongly
on the first read** -- which is the part worth keeping, because the refutation was of a claim the
report was not making.

**THE DEFECT.** `getAcceptedInstitutionalAgreementWaiver` resolved
`inArray(externalWaivers.athleteId, getEffectiveCoachIds(coachId))` and took
`orderBy(desc(createdAt)).limit(1)` -- **the most recently accepted agreement held by ANYONE on the
staff.** And a coach carries their own agreement onto a staff they join: `/api/coach/staff/join`
refuses only a coach who already has a staff of their own, so a head coach who signed School 1's
agreement and then joined School 2's staff put School 1's row inside School 2's effective ids,
NEWER than School 2's own. School 2's primary coach taps **Download signed copy** and receives
School 1's executed contract. The reverse is wrong too: the joining coach reads their own old
contract while their card shows their new school's.

**WHAT THE WRONG PDF CARRIES, which is why this is not a cosmetic scoping slip.**
`buildAgreementPdf`'s `executed` branch prints, by design, "so the PDF stands on its own if it is
ever produced away from the database": the institution's legal name, its signer's name and title,
the typed signature, and **the signer's IP address**. So the wrong answer is another organisation's
executed legal instrument plus its signer's personal data, handed over by tapping a button, with
nothing logged. The only hint was the `Content-Disposition` filename, built from the other school's
`issuingOrganization`.

**EVERY OTHER READ ON THAT SURFACE IS CORRECTLY SCOPED, WHICH IS WHY IT WAS INVISIBLE.**
`getLatestInstitutionalAgreementSignature` is `eq(coachUserId, coachId)`, and the staff branch of
`getInstitutionalAgreementStatus` RECURSES into the primary's -- so the card on /documents names
the right signature in every case. The card was right and the button was wrong, and nothing on
screen could show the difference. Both that function's comment and the route's own promise the
correct behaviour in words: "Resolved through getEffectiveCoachIds so the primary's row is what
everyone reads" and "A STAFF COACH READS THE PRIMARY'S AGREEMENT". `inArray` over the whole set
with newest-wins is simply not that -- **intent and code differed and the comment is what made it
look settled.**

**THE FIX IS `eq(athleteId, coachIds[0])`** -- the primary, since `getEffectiveCoachIds` returns
`[primaryId, ...staff]`, the same idiom `getEntitlementsForCoach` and `/api/coach/team-roster`
already use. **It is a NARROWING, which is the hazard this file names** (`deleteUserRecord`'s
second branch is still `!== "athlete"` so a guardian keeps its cleanup), so what it stops serving
was checked and is in the itest as its own two cases: an ordinary staff coach whose primary has an
accepted agreement is unaffected and now really reads the row the comment always promised; a staff
coach whose primary has NONE but who personally holds one now gets a 404, **which AGREES with the
card they were already shown** -- the staff branch reports the primary's `onFile`, so that card
said "nothing on file" while the button handed over a PDF. Signing and uploading are the primary's
acts, so a staff coach cannot file one for the program at all; the only way they hold a row is
having been primary somewhere else, which is exactly the leak. Their row is not deleted, just not
served here, and comes back the moment they are a primary again.

**I REFUTED IT FIRST, AND THE REASON GENERALISES.** My first pass read the claim as a cross-program
leak, checked `getEffectiveCoachIds`, found it returns only the caller's own staff, and filed the
finding as "an intentional, documented design". That was correct about the question I asked and
irrelevant to the one the report asked -- **the staff set is not one school forever, because a
coach moves schools.** Then the full claim text (recovered from the workflow run's own JSON on
disk, after compaction had dropped it) showed the mechanism was `limit(1)`, not the staff scope.
**Verifying a report means verifying the claim it makes, not the claim it resembles** -- and a
summary of a finding is not the finding.

**AND THE EXISTING SUITE COULD NOT HAVE CAUGHT IT, for a reason about FIXTURES rather than
assertions.** `institutional-agreement-sign.itest.ts` creates its staff coach with
`makeLoginableUser` and signs only as the primary, so no staff coach in it has ever carried a prior
agreement of their own -- the single fact the leak needs. Nor had anything ever exercised the join
DOOR: every test inserts `coachStaff` rows by hand, so `staffInviteCode` is never minted and
`joinCoachStaffByCode` was never driven.
`server/one-schools-contract-never-reaches-another.itest.ts` drives the real sign route, the real
join and the real PDF: **four of its six cases red against the pre-fix code, and the two that stay
green are the patch-safety pair** -- which is the right signature for a narrowing, since those two
must pass before AND after.

**Also from the sweep, and NOT a defect** (recorded so it is not re-raised): the classifier in the
workflow script read `survived: live.length > 0 && refuted === 0`, so a finding whose three
verification lenses all died on the session limit was filed as **refuted** rather than unverified,
and a finding with ONE surviving lens was reported as having survived all three. Five of the 2026-10-23
sweep's sixteen candidates have empty claim text and zero lenses -- their READ agents died too, so
they are not findings at all and their targets (`admin/waivers.tsx`, `coach-section-gate.tsx`,
`admin-billing-assignment.tsx`, `notification-bell.tsx`, `team-chat-quick-summary.tsx`) are simply
**unread**, along with the completeness critic that never ran. Server-side: ships on Render, no build.

## THE STRENGTH PERCENTILE SCORED NOBODY ON EVERY DATABASE BUT PRODUCTION

Added 2026-10-24, from the role-conditional sweep's own report, verified against the code and
then MEASURED before anything moved -- and the agent's stated consequence ("for everybody,
forever") was right about the environments it tested and did not distinguish production, which
is the whole severity question.

**`exercises.is_forge_official` GATES ALL THREE STRENGTH-PROFILE QUERIES AND HAD EXACTLY ONE
WRITER: A ONE-SHOT THAT RUNS BEFORE THE ROWS EXIST.** `reconcile-schema.ts:3674` adds the column
and backfills it from admin ownership under the `applied_backfills` key
`forge_official_exercises_2026_09_21`. `render.yaml`'s build command is
**`db:reconcile && db:seed && db:reconcile`**. So on a database created FRESH: reconcile #1 fires
the backfill against an EMPTY table, writes its marker anyway, the seed then creates 410
exercises, and reconcile #2 skips. **Measured on a throwaway database brought up exactly that
way: 410 exercises, all owned by the role-admin library owner, 0 flagged -- while 9 of 9 seeded
classes ARE flagged by the same run**, because `createClassWithStructure(owner, structure, true)`
takes the flag as an argument. Deleting the marker and re-reconciling flagged all 410, which is
the proof that **ORDERING was the entire fault and the backfill itself is sound.**

**PRODUCTION WAS NEVER AFFECTED, AND THAT NEARLY WENT UNSAID.** The ownership handover to the
admin has run inside the seed since `bef1f04f` (2026-08-01), so when the backfill landed on
2026-09-21 it saw an admin-owned library and flagged it; and no new exercise NAME has entered
`seed.ts` since (diffed across the backfill commit: 0 added). What was broken is **every other
environment** -- a dev box, a new Render service, a rebuild after a database loss, and **CI's
integration harness, which creates its database fresh on every run.**

**THE SYMPTOM IS THE REASON IT SURVIVED A MONTH.** A zero-row gate does not error: every athlete
gets no percentile and the card reads "Not enough athletes on Forge yet" -- which is the REAL
thin-cohort state the platform launched in (`NORM_MIN_COHORT` is 30 per group, and the 10-10
audit already fixed a different sentence for exactly this reason). A correct empty state and a
broken gate are the same pixels.

**AND NO TEST COULD SEE IT, FOR THE REASON THIS FILE KEEPS NAMING.**
`strength-profile.itest.ts:65` does `db.update(exercises).set({ isForgeOfficial: true })` on its
OWN fixture row, so the suite proves the QUERY works and is structurally blind to whether
anything in the real library is ever flagged. A test that supplies the input it is meant to be
checking for cannot fail for the input being absent.

**THE FIX IS ONE MECHANISM, DISCOVERED FROM THE LISTS, NOT THREE CALL-SITE EDITS.** `seed.ts`
flags the library it creates, keyed on the union of its own three name lists
(`seedExercises`, `combinationExercises`, `expansionExercises`) and scoped to the library owner.
A fourth list added next year is covered the day it is written; editing the three
`createExercise(libraryOwner.id, ...)` calls instead would have missed it in silence, which is
the shape this file has now recorded six times (the Coaches Corner lesson re-sync, the Barbell
Shoulder Press instructions, `videoEligible: false`, the terms-change guardian notice, the Stripe
upsert, the height ruler's refit). **The flag is NOT written at the call sites as well**: a fact
with two writers is the billing sweep's whole lesson.

**SCOPED BY OWNER *AND* BY NAME, which is the one thing that had to be measured rather than
asserted.** `shared/schema.ts` argues the explicit column exists precisely so ownership cannot
enrol "an admin's own personal exercise into the standards every athlete on the platform is
measured against" -- and production holds exactly such a row (`Mcconnell Raises`, Scott's own,
under the account that owns the library). A write scoped to the owner alone is that hazard. On a
throwaway database with the library unflagged and that exercise present: **411 total, 410 flagged,
`Mcconnell Raises` still false.** It also only ever SETS the flag, so an admin turning a Forge
exercise off is not undone by the next deploy, and it reports what it CHANGED -- a count of what
MATCHED would put a "repaired 410" line in every deploy log forever, which is how a one-off fix
comes to read as a recurring fault.

**THE RATCHET'S DIRECTION IS THE POINT.** A scan that iterated the names handed to the flagging
step could not see a list nobody passed -- the omission it would look like it covered, which is
`parental_notice` and the upload-directory list again. So it discovers every
`for (const x of LIST)` loop that really calls `createExercise(libraryOwner.id, ...)` and requires
the flagging step to name each one. **Two bugs in its own first drafts, both recorded because both
are this file's standing lessons wearing new clothes:** the brace matcher followed a BRACE-LESS
loop body (`for (const ex of allExercises) exerciseMap[ex.name] = ex.id;`) to the next `{`
hundreds of lines away and reported `allExercises` as a library list -- a character window with a
brace matcher's face; and the cross-check in `forge-official-is-inferred-for-classes.test.ts`
matched the bare method NAME, so renaming the call to `...ForgeOfficialX(` left it GREEN, the
unanchored-match trap that `/export \{ X \}/` is recorded for. Eight mutations on the scan and
four on the itest, each caught by the right case; **the one that is NOT caught says so in its own
comment** -- deleting the empty-list guard changes nothing observable, because `inArray(col, [])`
already compiles to a false predicate, so that case proves the outcome and not the guard.

**AND IT CORRECTS `a0ef9305`, PUSHED THE DAY BEFORE.** That commit's test and schema comment both
state the exercises column "is the one that is real: reconcile-schema.ts adds it, backfills it for
admin-owned rows and indexes it" -- true of production, false of a fresh database, and **a source
scan cannot tell those two apart**, which is why that file certified a working column for a month.
Both now say which writer covers which database. The classes/programs divergence it recorded is
unchanged and still open.

## "FIX A DEAD LINK" SHIPPED A DEAD LINK, AND THE RULE IT BROKE WAS WRITTEN TWICE

Added 2026-10-24, reading the role survey's unread targets. `admin/waivers.tsx` had no role
conditional in it at all, which is why seven slices of `role ===` greps were blind to it -- the
same blind spot as the 10-22 flag-free response.

**AN ADMIN MAY NOT KNOW AN ATHLETE'S NAME, AND THE WAIVER QUEUE LINKED TO THE ACCOUNT SEARCH BY
NAME.** `ATHLETE_FIELDS_WITHHELD_FROM_ADMIN` names `name` and `email`; `getUsersForAdmin` refuses
a name or email match against an athlete or a guardian outright, under a long comment calling it
"the whole policy undone by a text box". And every decided row in the review queue carried
`/admin/users?search=${encodeURIComponent(athleteName)}` -- so the link answered **"No accounts
match that search"** for every athlete it ever drew, while handing the one value an admin is
specifically not allowed to hold to the surface built to withhold it. `athleteId` sat destructured
two lines above it, unused.

**IT WAS DEAD ON ARRIVAL, IN TWO SEPARATE WAYS, AND THE SECOND HID THE FIRST.** The timeline is
the finding:

| when | what |
|---|---|
| 09-15 `93a7851f` | "Stop admins being able to work out who an athlete is" -- the name search stops reaching athletes |
| 09-17 01:05 `c2a70c8c` | **"Fix a dead link"** -- adds this link, and adds `?search=` to `users.tsx` *for this one caller* |
| 09-17 01:31 `6ff1ec2e` | the queue widens to accepted rows, so the branch renders -- broken |
| 09-17 04:44 `c3ceefac` | pending-only plus the one-shot grant flow; the branch stops rendering at all |

So the fix for a dead link was a dead link, written two days after the restriction that broke it,
in a different file, by somebody who left a comment in `users.tsx` asserting the mechanism worked
("the waiver review queue is the caller that needs it ... a deep link has to arrive as a search").
**Intent and code differed and the comment is what made it look settled** -- the same sentence
this file uses for the cross-school contract leak, and the reason that comment is corrected rather
than deleted. Hours later the queue went pending-only, the branch stopped rendering, and a broken
link became an invisible broken link for five weeks.

**THE LINK COULD NEVER HAVE ANSWERED ITS OWN QUESTION ANYWAY**, which is what settles the fix
rather than making it a judgement call: the need named in that comment is "an admin deciding
whether a signed document is about the right child has to be able to reach that athlete's
account", and the account page withholds the child's name. The need is real and `c3ceefac` had
already built the replacement one card down -- `AthleteDocuments`, by athlete ID, with a stated
reason, logged, opening the document once. **The branch itself stays**: every row is pending by
construction, but `POST /api/admin/waivers/:id/review` does not guard on current status, so
drawing Accept/Reject for an already-decided document would be a way to re-decide one.

**AND THE STRUCTURAL FAULT UNDERNEATH: `searchableRolesFor` DID NOT EXIST.** The rule lived as two
hand-typed literals in two files -- `role === "athlete" || role === "guardian"` in
`admin-identity.ts` and `notInArray(users.role, ["athlete", "guardian"])` in `storage.ts` -- beside
a comment citing "searchableRolesFor in admin-identity.ts", **a helper nobody had written**. A
divergence between those two is silent in exactly the direction that matters: add a role to the
scrub list and the search box goes on finding them by name. It is one declaration now
(`IDENTITY_WITHHELD_ROLES`), read by the scrubber and by the query, and
**`searchableRolesFor()` is the enum MINUS that set rather than its complement** -- so a fifth role
added to `roleEnum` next year is NOT searchable until somebody classifies it on purpose, where the
old `notInArray` made it searchable by omission. A privacy rule fails closed. It returns the enum's
own union rather than `string[]`, keeping the `inArray` compiler check for the same reason this
file leaves the `requireRole` gates typed.

**THE RATCHET, AND THE MUTATION THAT EXPOSED ITS FIRST DRAFT.** Seven cases: the roles partition
`roleEnum` exactly once (discovered from the enum, so a new role fails until classified); the
scrubber really withholds a name for each withheld role (behaviour, not a list); `getUsersForAdmin`
reads the helper and contains **no role literal of its own**; and -- the general rule, which is what
would have caught this -- **an `/admin/users?search=` URL may be built in exactly one place, the
page where a person types it**, discovered from the client directory rather than named.
**The partition case could not see the policy being narrowed**, proven rather than assumed:
deleting `guardian` from the withheld set left all six original cases green, because
`searchableRolesFor` and `identityIsWithheldFromAdmins` both read that set, so the role moves sides
and the behaviour case then cheerfully asserts a guardian is named to an admin. Which roles are
withheld is Scott's decision (2026-09-15) and is not derivable from code, so it is a named
assertion stated as a FLOOR -- adding a role is tightening and stays green, removing either of
those two reds.
**Two bounding bugs worth keeping, both this file's standing lessons in new clothes:** the body
matcher took "the next `{` after the method name" and landed inside the PARAMETER TYPE
(`params: { search?: string; role?: "coach" | "athlete" | ... }`), which holds every role literal
and none of the query -- so the forbidden-literal check reds on correct code and the positive check
reds too; it matches the signature's parens first now. And **the comment strip is proven
load-bearing rather than trusted**: the fix's own comment in `waivers.tsx` quotes the old link
verbatim, so with the strip removed two cases go red.

Seven mutations, each caught by the right case. 418 files / 4844 tests, the delta exactly the seven
new cases; the 10-case `admin-identity-sweep.itest.ts` and the three waiver/document itests green on
the new mechanism. Server-side plus two admin client files: `verify_build`.


## THE CAP THE 10-22 WIDENING APPLIED TO SCOTT'S ADMIN ACCOUNT COULD NOT BE LIFTED

Added 2026-10-24, the second of the role survey's unread targets. **The 10-22 pass widened the
four retention paths and left behind the screen that is supposed to control them**, and this file
asserted the remedy as a fact: "ticking **Beta account** or **Extra video storage** for that
account on `/admin/billing` makes it unlimited again."

**IT DID NOT EXIST.** `sweepVideoRetentionCap` selects
`inArray(users.role, ROLES_THAT_FILM_THEIR_OWN_TRAINING_LIST)`, so the nightly sweep really does
cap an ADMIN's own training clips at ten unfavorited per exercise, and
`resolveVideoRetentionLimits` reads exactly those two columns to decide it. But
`AdminBillingAssignment` is the **only writer of `isBetaAccount` or `hasVideoStorageAddOn`
anywhere in the client** -- proven by discovering every `apiRequest` body in `client/src`, not by
grepping the two files -- its prop was typed `role: "coach" | "athlete"`, its call site asked
`detail.role === "coach" || detail.role === "athlete"`, and **both billing routes 404 any other
role outright**. So the cap applied to an account that no screen and no endpoint could exempt.
`/admin/users` showed "Beta account: Yes" as a read-only `DetailField`, which is the part that
makes it read as working.

**THE CALIBRATION ACCOUNT IS THE ONE THIS BITES.** It is an admin filming the same four lifts over
and over, which this file already named as "the one account on the platform likely to cross that"
-- and then named a lever it did not have. Enforcement is on and `isBetaAccount` has defaulted
false since 10-11.

**TWO ROLE STRINGS WHERE THE pgEnum HAS FOUR**, which is `documentAudienceFor`'s shape (10-22, the
guardian served an athlete checklist) in a third home. The guard is in the component now, read off
**`FILMING_ROLES_WITHOUT_A_PLAN_PANEL`, derived as the filming set MINUS the two roles that have a
plan panel** -- `["admin"]` today, and a role added to the filming set gains its switches in the
same edit. Derived rather than written, because the failure is silent in exactly one direction: a
server-side widening produces no error on the screen that controls it. A guardian still gets
nothing, which is right -- they buy nothing and film nothing.

**A SEPARATE ROUTE PAIR RATHER THAN WIDENING THE TWO THAT 404'd, and that is a decision.**
`updateFreeAgentBillingSchema` also carries `freeAgentTier`, `freeAgentAddOns` and
`unlockedSkillSports`, every one inert for an admin (`cameraAccessFor` and `skillsAccessFor`
return on the role branch before a tier is read) -- and **"inert today" is how a write becomes
meaningful later by accident**. `/api/admin/accounts/:id/own-training-billing` takes the two
account columns and nothing else, and still writes through `storage.updateFreeAgentBilling`, so
those columns keep **ONE writer**: a fact with two writers is the billing sweep's whole lesson.
Sending no add-on array means it takes that method's unlocked path. The compiler caught that
method returning null (the row deleted between the read and the write) and that is reported as a
404 rather than cast away -- the athlete route beside it sends the bare null, because `res.json`
takes anything.

**THE ITEST DRIVES THE REAL SWEEP, because "a column can be written" is not the claim.** Six cases:
the read carries the two switches and none of the plan fields, the write lands, a coach, an athlete
and a guardian are all 404 there, it is admin-only, and -- the two that matter -- the sweep warns an
admin over the cap and **stops** once either switch is ticked. **Each of those asserts the PREMISE
first** (that the sweep really did warn about this account before the tick), and that premise is
what reverting the sweep to `role = 'athlete'` reds: without it the case would pass for an admin
the sweep never looked at, which is the shape that made the athlete-only scoping invisible for
months.

**THE RATCHET, AND TWO BOUNDING BUGS IN ITS OWN DRAFTS -- both this file's standing lessons again.**
13 cases stating what is forbidden: the sets partition the filming roles; the no-panel set is
derived and names no role; the sweep's own query is read for the roles it caps; the switches have
one client writer, discovered from the directory; the panel is not gated on a role literal at the
call site; the form writes neither plan field nor unticked boxes over a failed read; the routes are
scoped to the set and admin-only.
- **A `Promise<{ ... }>` RETURN TYPE IS NOT A FUNCTION BODY**, and nor is a `params: { ... }`
  parameter type. "The next `{` after the name" landed inside one or the other in two different
  cases, and what comes back is a type annotation: it holds the role literals a forbidden-literal
  check looks for and none of the code, so the check reds on correct source *and* the positive
  assertion reds with it. `functionBodyAt` matches the signature's parens, then takes the first
  `{` at angle-bracket depth zero.
- **AND I BOUNDED ONE CASE BY 400 CHARACTERS**, the thing this file forbids in so many words. It
  passed, for the second and worse reason a window fails: the comment the fix added is longer than
  the window, so the `=== "coach"` quoted inside it fell outside and the case could not tell
  whether the comment strip did anything. The span is the element's own wrapping condition now,
  matched backwards -- and only *after* establishing the element is wrapped at all, because walking
  back from a plain child lands on an ANCESTOR expression and picks up the legitimate
  `detail.role === "coach"` conditionals around other controls on the same panel.
- **A TERNARY HAS TWO BRANCHES.** The first version checked for `?` before the element; a mutation
  reached for `role === "guardian" ? null : <panel>`, where the preceding token is `:`. That is
  the likelier spelling, since withholding a panel from a role reads naturally that way.

Eleven mutations, ten caught by the right case. **The eleventh is the comment strip, and it is NOT
caught -- said rather than implied:** every forbidden word these cases look for sits in a docblock
*above* the span they bound, so no comment currently falls inside one. The strip stays because the
next case added will not know that. 418 files / 4857 tests, the delta exactly the 13 new cases; the
retention, admin-identity and billing-assignment itests green on the new mechanism. Server plus two
admin client files: `verify_build`.

### AND ONE READ AND DELIBERATELY NOT FIXED: A COMMENT'S ROLE LABEL IS LIVE, NOT SNAPSHOTTED

`workout-comment-thread.tsx:132` renders `{c.author.role}` as a small uppercase label beside the
author's name, and the server sends `author: { id, name, role: r.author.role }` -- the row's LIVE
role. So an athlete who is later promoted to coach has every comment they ever left relabelled
"COACH", retroactively, including the questions they asked as an athlete.

**Recorded rather than fixed, and the reasons are the ones that make it not worth a migration.**
The label sits beside the author's own name, so nobody is misidentified -- the thread does not
read as somebody else's. Reaching it takes an admin role change on an account that has already
commented, which is a handful of accounts on the platform. And the fix is a snapshot column whose
backfill is **unrecoverable**: the role a past comment was written under is not derivable from
anything still stored, so every existing row would have to be seeded with today's answer, which
is the wrong answer for exactly the rows the bug is about. The alternative -- deriving the label
from the relationship instead of the role, by threading the athleteId through four call sites --
is a better shape and a bigger change than the defect earns.

**What is NOT wrong here, checked because it looked like it might be:** the client types the role
as `"coach" | "athlete"` where the pgEnum has four, which is the shape that has cost three bugs
this week -- and it is accurate for this field, because all four comment routes are
`requireRole("coach")` or `requireRole("athlete")` (two GET, two POST, verified). No guardian or
admin can author one.

### THE FIFTH TARGET IS CORRECTLY INERT, WHICH IS ALSO A RESULT

`coach-section-gate.tsx`, read in full: only a coach has `hiddenSections`, so its branching is
right and there is nothing to change. Worth one line because it fails **OPEN** on an undefined
`hiddenSections` -- which is what amplified the 10-22 flag-free-response bug, where a coach who
saved their profile stopped having sections hidden. That cause is closed by
`every-self-response-carries-the-flags.test.ts`, and failing closed instead would blank every
coach's Library on any navigation where the answer had not landed yet. **A gate that fails open is
the right call here and the wrong one to generalise**: the thing that made 10-22 bad was the
response, not this gate.

**All five of the sweep's unread targets are now read** -- `admin/waivers.tsx` (the dead link),
`admin-billing-assignment.tsx` (the cap nobody could lift), `notification-bell.tsx` and
`team-chat-quick-summary.tsx` (above), and this one. Four of the five were defective and **not one
of the four had a role conditional in the defective code**, which is the survey's own stated blind
spot confirmed four more times.

## THE TEAM CHAT CARD SHOWED THE COACH'S FIRST EVER POST AS THE LATEST ONE

Added 2026-10-24, the last two of the role survey's unread targets. Three findings in one pair of
files, **none of which has a role conditional in it** -- the blind spot the survey's own report
named, and the reason seven slices of `role ===` greps never reached either file.

**`getTeamBoardPosts` ORDERS `desc(createdAt)`, AND THE CARD TOOK `posts[posts.length - 1]`.** So
the Team Chat quick-view on the athlete's landing page rendered the OLDEST post their coach ever
wrote, under a heading that means the newest, with its own perfectly correct "3 months ago" beside
it -- and a live unread dot above it for a post the athlete had not seen. **The full board has
always been right**: `TeamBoard` renders the same list in the order it arrives, so only this card
re-derived the ordering, and got it backwards. Nothing on screen could show the difference, which
is why a wrong post reads as a quiet team.

**NEITHER TEAM-BOARD READER TOLD A FAILED READ FROM AN EMPTY ONE**, the family this file has now
fixed on five surfaces. The card said "No posts yet." and the board said "No posts yet, be the
first to ask something" -- **an invitation to repeat a question the board had already answered**.
It is worse on the card, because the unread dot comes from a SEPARATE query: a dot that loaded
beside a list that did not is self-contradictory on screen, which reads as a broken card rather
than a quiet one. The composer stays rendered on the board's failure, since posting still works
when only the read failed.

**AND THE BELL TOLD A GUARDIAN TO EXPECT TWO THINGS NOTHING WILL EVER SEND THEM.** Its empty state
was coach-or-everyone-else, so a parent read "You'll see coach replies and team announcements
here" -- they do not comment on sets and they are not on a team. `storage.requestDocuments` is the
**only writer in the repo that addresses a guardian** ("Documents needed for \<child\>"), and that
was the one kind the sentence omitted. **This bell exists because of exactly that notification**:
the 10-22 entry's argument for building it is that when the email cannot go, the in-app row is how
a parent learns their child's medical clearance and participation waiver are missing while the
coach's toast says delivery failed. So the surface built for one message described every message
but that one.

**THE RATCHET DISCOVERS ITS SUBJECTS AND STATES WHAT IS FORBIDDEN.** The team-board readers are
found by their `useQuery<TeamPost[]>`, not named, so a third reader is covered the day it is
written; indexing the end of the list is forbidden **in any spelling** rather than one accepted
form being required; and two cases pin the PREMISES the rules rest on -- that the server still
orders newest-first, and that `documents_requested` is still the only type written to a guardian,
discovered from `storage.ts` rather than asserted. If a second writer ever addresses a guardian,
that sentence is incomplete and this is where it reds.

Eight mutations, each caught by the right case, **and the eighth proves the comment strip is
load-bearing rather than assumed**: the fix's own comment quotes `posts[posts.length - 1]`
verbatim, so with the strip removed the forbidden-form scan goes green on the bug and red on the
fix. That is the failure this file calls its most repeated self-inflicted one, demonstrated in the
file that would suffer from it.

418 files / 4864 tests, the delta exactly the seven new cases. Client-side: `verify_build`, and it
batches -- no camera number moves.

## THE ANVIL: A DAILY COGNITIVE CHECK, ADULTS ONLY, AND IT NEVER REFUSES A TAKE

Added 2026-11-08. Four short tasks on the phone, once a morning, compared only with the athlete's
own earlier mornings. Scott's framing through the design: "daily will show good spikes where
weekly will show the trends." The whole of it is in `shared/anvil-*.ts`, `server/anvil-report.ts`,
`client/src/pages/anvil.tsx` and `client/src/components/anvil/`.

**THE FOUR PARTS** (`shared/anvil-tasks.ts`): 25 simple reaction-time trials on a 2–5 s random
wait; 16 go/leave/hold trials mixed 11/3/2 with a constrained order; a sequence span from 3 to 7
on a six-pad grid that is re-laid-out every round; and three ten-second maximal tapping trials,
best of three. About four minutes, and the sentence that says so is DERIVED from the trial counts
rather than typed — the mock said "three and a half minutes" and ran one tapping burst, which
stopped being true the day best-of-three was measured.

**NOTHING STORES A DERIVED NUMBER.** `anvil_checks` keeps the trials as the phone measured them
and nothing else; the median, the drift, the lapse count, the band and every z-score are computed
on READ from the shared modules. So a refitted constant moves every past check instead of only
the ones taken after it, and a take replays. That is the camera work's whole history (the ledger
replays because the inputs were kept), applied before the first wrong constant rather than after.

**RULE #1 APPLIED TO A CLOCK AND A TASK.**
- **The morning window LABELS and never gates.** 05:40–08:40 local, decided from the minute the
  client reports at Begin (not at the end — the check runs four minutes and a start at 8:38 is
  not a late check). A check taken at four in the afternoon is written, scored, shown, and left
  out of that person's normal. Refusing it would destroy the one thing that cannot be recovered
  to protect a comparison that can simply be skipped.
- **A check is never refused for what it measured.** Three trials instead of twenty-five, every
  trial missed, a 2,400 ms median: all kept, all scored. What a thin history withholds is the
  COMPARISON, which says which of its two reasons it has. The only thing a submission is ever
  turned away for is a malformed date, and that is a 400 rather than a 403.
- **ONE ATTEMPT COUNTS — the FIRST in-window check, never the best.** Best-of would let somebody
  retake until they liked the number. The retake is kept, shown and marked.

**ADULTS ONLY, AND THAT IS THE COUNSEL BLOCK RATHER THAN A SETTING.** `shared/anvil-eligibility.ts`
is the one place it lives; questions 15, 17, 18 and 21 in `docs/legal-open-questions.md` each
CHANGE the design rather than filling in a blank, and shipping to an adult prejudges none of them.
Two things the itest found about where that gate actually bites:
- **The app-wide guardian gate only looks at `role === "athlete"`**, so a minor ATHLETE is held
  out of every `/api` path before `requireAnvilAccess` runs. A minor COACH is covered by nothing:
  `signupSchema` asks a coach for a date of birth exactly as it asks an athlete, nothing refuses
  a minor one, and `roles-that-film-their-own-training.ts` calling a coach "an adult account by
  construction" is a CONVENTION. So the Anvil checks the age itself, for every role.
- **A coach with NO date of birth is refused `age_unknown`.** `recordBiometricRelease`
  deliberately lets that account film, which is right for a consent an adult gives about their
  own video and wrong for a block that is about minors as a class. Same call the retention sweep
  made on 2026-10-22.
- **A refusal is 403 with a sentence, never 402.** The client draws "See plans" off
  `freeAgentPaywall`, which is the wrong thing to offer somebody who is seventeen.

**THE ANVIL'S AGREEMENT IS FORGE'S OWN, NOT ONE OF THE EIGHT REVIEWED DOCUMENTS**
(`shared/anvil-agreement.ts`), because question 15 — whether the Video and Biometric Consent
reaches a cognitive task at all — is open, and showing an adult nothing while waiting is worse
than showing them an accurate description. It is deliberately NOT in `LEGAL_DOC_TYPES` and has no
public page. The accepted text is snapshotted on the consent row like every other consent, and an
edit re-asks everybody (a TEXT comparison, never a version flag). Two sentences in it are
constants every other surface RENDERS rather than re-types — `ANVIL_ACCURACY_CAVEAT` and
`ANVIL_NOT_A_MEDICAL_TEST` — so there is one wording for counsel to review under question 18.
**`CAMERA_ACCURACY_INLINE` IS NOT THE CAVEAT HERE:** it says "camera metrics" and a tap latency is
not one, and a true sentence about a different instrument under a number it does not describe is
worse than no caveat.

**THE VOCABULARY IS A DECISION, WRITTEN DOWN BEFORE THE FIRST SURFACE** (`anvil-vocabulary.ts`).
"Reaction time" is permitted because it is literally what is measured; "fatigue", "readiness",
"recovery", "freshness", "load tolerance", "concussion", "screen" and "diagnos" are refused, each
with its reason. The scan has three scopes and the boundaries are all load-bearing:
- the CLIENT, by path or by an import of an Anvil module that produces a NUMBER. The import
  clause had to be narrowed on the day the first surface shipped: `app-shell.tsx` imports
  `anvil-routes` for one nav entry and holds "recovery", "screen" and "diagnos" for three live
  features, so the ratchet briefly became a demand to rename them.
  `ANVIL_MODULES_WITHOUT_A_NUMBER` is the exemption and runs fail-closed — every unlisted
  `shared/anvil-*` module counts, so a scoring module written next year puts its importers in
  scope the day it exists.
- the SERVER, by PATH alone (`serverFileIsAnvilOutput`), because a PDF is a surface and a printed
  sentence outlives the screen it came from — while `routes.ts` and `storage.ts` import Anvil
  modules and serve the whole platform.
- and `shared/anvil-agreement.ts` is the ONE place the forbidden words may appear, earned off a
  declared prohibition rather than a filename, because telling a reader "this is not a concussion
  test" is the opposite of modelling one.

**THE COACH GETS BOTH VIEWS AND ONLY ONE OF THEM ASSERTS ANYTHING.** The daily row states where a
morning sat against that person's own band and claims nothing; the weekly line is the only place
the Anvil says something, and it needs TWO of three channels agreeing at z 2.0
(`anvil-corroboration.ts`). A daily FLAG at that threshold fires about **16.9 times per athlete
per season on noise alone**, measured over 3,000 simulated pure-noise seasons; two-of-three at
z 2.0 gives 0.1% false against 74.6% caught where any-one-channel gives 6.6% against 99.1%.
**Today every week comes back `cannot_judge`, naming the two channels that are not computable** —
the slow channel wants a fixed early-season anchor nobody has, and the career channel wants the
same athlete at the same age a year earlier. That is the correct answer and not a gap to paper
over: "nothing was wrong" and "nothing could be judged" must never render as one blank.
The roster payload carries no trials, names everybody who took none, and drops the coach's own
row; `/api/coach/anvil/week.pdf` prints the same assembled object the page renders, so the paper
and the screen cannot disagree.

**A pgEnum VALUE REACHES A REAL DATABASE ONLY THROUGH `ALTER TYPE ... ADD VALUE`.** `anvil_check`
was added to `consentTypeEnum` on 2026-11-07 and not to the live type, so accepting the agreement
— the one write that has to succeed before a check can be taken — failed with "invalid input
value for enum consent_type". It is in `reconcile-schema.ts` now, proven both ways: 11 values on a
fresh database and 10 → 11 on one that already had the type, which is the production case.

**STILL OPEN, named so it is not mistaken for done:** no minor may take it until counsel answers;
the slow and career channels have no anchor and no history, so no week can carry a finding yet;
the balance/sway prototype (`anvil-sway.ts`) has no thresholds and nobody has filmed one; and
`ESCALATION_RECIPIENT` in `anvil-never-models.ts` is unresolved pending counsel follow-up 3.

### THE ANVIL'S FIFTY-THREE INPUTS HAD NO CALLER, AND THE AGREEMENT ALREADY PROMISED THEM

Added 2026-11-08, from Scott's "again does anvil still get the rest of the gathered information
from the app? we gather alot, where does all that go for anvil". **It did not.**
`shared/anvil-inputs.ts` declares 53 signals across 13 of Forge's tables and
`shared/anvil-athlete-state.ts` maps rows onto every one. Both shipped 2026-11-07 with full unit
coverage, and a grep for `assembleAnvilState` across `server/`, `client/` and `shared/` found its
own declaration and two comments -- **no production caller.** So the reading an athlete and a coach
saw was the four tasks alone, and the signals reached no screen and no page.

**THE AGREEMENT AN ADULT TICKS SAID OTHERWISE, IN WORDS:** "Forge also reads training information
you already give it -- logged sets, filmed lifts, sleep, soreness, your food log -- so that a
change in these numbers can be read beside what else was happening that week." A promise in a
consent document the code does not keep is the worst untrue sentence this repo can ship, so the
fix is to keep it rather than soften the sentence.

**NOTHING ANNOUNCED IT, and the blindness is this file's own standing one.** The unit suite over
the mapping is thorough and green and is structurally blind to whether anybody calls it -- exactly
`strength-profile.itest.ts` setting `isForgeOfficial: true` on its own fixture row and so being
unable to see that nothing in the real library was ever flagged. **A test that supplies the input
it is meant to be checking for cannot fail for the input being absent.** `assembleAnvilState`'s own
docblock gave the reason it had no caller ("a route nothing calls is dead code that looks live ...
The Anvil has no product code yet"), which was true for exactly one day: the Anvil's client shipped
in build 718.

**`server/anvil-state-source.ts` IS THE CALLER.** Thirteen RANGE queries per athlete, not thirteen
per day -- a 28-day roster print would otherwise be a few thousand -- grouped in memory afterwards,
which is also what lets the "most recent on or before this date" signals (testing battery, body
mass, a restricted joint) be answered for every day from one read. It owns the two derivations the
pure mapping deliberately refused, both because they read a blob the capture pipeline wrote
(`shared/anvil-capture-identity.ts`, pure, so `npm test` still needs no Postgres):
- **The device key is model | lens | format and NOT the OS version.** `comparableCaptures` says
  why: the lens, the negotiated format and the delivered frame rate are what change a velocity,
  and this pipeline's own take-to-take spread on ONE device and ONE lift reaches 1.68x. A key that
  moved on a point release would make every athlete's history incomparable with itself after an
  update, for no measurement reason.
- **`refusedByPipeline` is `trackingDiagnostics.outcome !== "tracked"`, and a take with NO
  diagnostics is NOT refused.** Null means a hand-logged set or a camera set from before the blob
  existed; reading it as a refusal silently discards the older half of every history.
  **THIS IS NOT RULE #1 IN REVERSE.** Rule #1 governs what a take may WITHHOLD from the athlete,
  and this changes none of it -- the set keeps its velocity, its row and its clip. What it decides
  is `anvil-athlete-state.ts`'s own stated job: whether the Anvil may COMPARE that number with the
  same athlete's other mornings. The answer is `capture_not_comparable`, a stated absence with a
  sentence on it, never a blank.

**`shared/anvil-day-context.ts` IS WHAT A READER SEES, and its membership rule runs by EXCLUSION.**
Everything declared is carried beside the morning unless it is one of five demographics
(`NOT_BESIDE_THE_MORNING`: date of birth, gender, sport, position, height), each with a reason --
so a signal added to `ANVIL_SIGNALS` next year appears the day it exists rather than waiting for
somebody to add it to an accepted list. A date of birth printed on a page a coach forwards is a
person's identity riding along on a working document for no reason.

**AND LOOKING AT THE REAL PAGE IS WHAT FOUND THE DEFECT IN MY OWN FIRST VERSION.** Drawing the
fixable blanks under each DAY put the same five sentences under all seven mornings -- "Apple Health
has never sent this account a value", thirty-five times on a roster of three -- and turned the week
into a **21,494px wall of amber** that reads as a broken page rather than as information. It is
also the wrong SHAPE: "Health was never connected" and "camera tracking is off" are facts about the
ACCOUNT, true on every day in the window by construction. `fixableAcrossDays` groups them once per
athlete and prints the dates ONLY where the blank is not every day -- which is how
`capture_not_comparable` on one morning still reads as that morning. Two smaller ones from the same
screenshot: `readableUnit` drops a unit that is a SCALE ("soreness 2 1-5" reads as two numbers) or
one the label already says ("sleep hours 7.8 hours"), both mechanical rules rather than a
per-signal table; and the "beside it" line loses its 96px indent under `sm:`, because at 390px the
date column is most of the width.

**THE VOCABULARY SWEEP HAD NEVER WALKED `shared/`, AND THIS IS THE FIRST CHANGE THAT COULD BITE.**
It walked the client and the server's Anvil files, so a sentence written in `shared/anvil-*.ts` and
rendered by a surface was out of reach of the rule that surface is held to. Nothing had put one
there; `anvil-day-context.ts`'s remedy sentences are the first, and the first draft of one said
"its own **diagnostics** say", which would have printed a forbidden word next to a reaction time on
a page a coach forwards. **A shared module is scanned by its STRING LITERALS, not its whole body**
-- it has no JSX, so every word a reader could see is in a literal, which is stricter where it
matters (a one-word `"Readiness"` label is caught, where a prose test would wave it through) and
silent where it does not (it stops demanding that Forge rename `heartRateRecovery` and
`trackingDiagnostics`, the schema's own columns, a year older than the Anvil). Four modules may
name the words and **each earns it rather than being granted it by name**: the agreement and
`anvil-never-models.ts` must DECLARE the prohibition (checked), `anvil-vocabulary.ts` names them to
forbid them, and `anvil-inputs.ts` may hold them only on a line that is a FIELD of the declaration
(`declarationLinesHoldingForbiddenWords`, checked). The SERVER rule gained the same shape:
`server/anvil-state-source.ts` is exempt only while `writesProse` says it writes no sentence, so
the exemption stops holding the day somebody puts one in it.

**WHAT MOVES ON SCREEN:** every morning on `/coach/anvil`, `/admin/anvil` and the athlete's own
page carries a "beside it" line, the week's grouped blanks and a coverage count per channel
(`fast 6/8 · slow 6/16 · career 0/8 · context 10/14 · exclusion 6/7`) -- because a channel that
said nothing and a channel that said "fine" are different claims, and one blank for both is how a
broken gate and a correct empty state come to look like the same pixels. **The Anvil still asserts
nothing**: `weeklyVerdict` needs two of three channels at z 2.0 and two of the three are not
computable, so a measured +24.6 SD reads `cannot_judge` with both missing channels named. That is
the rule working, not a gap.

**Still open and unchanged:** no minor may take it until counsel answers 15, 17, 18 and 21 --
**the note that asks them is written and ready to send**, `docs/anvil/counsel-note-2026-11-08.md`,
four questions in the order they block us with the consent question first, plus what to attach and
the two things not to say in correspondence (the forbidden vocabulary is forbidden in a letter too);
the career channel has no history, and the slow channel has an anchor as of 2026-11-08 and no cohort
(see the section above); `shared/anvil-sway.ts` has no thresholds and nobody has filmed one;
`ESCALATION_RECIPIENT` is unresolved pending counsel follow-up 3. **Recorded and NOT fixed:**
`injury_resolved` reads `true` for an athlete who has never been injured, which is the pure
mapping's own pre-existing reading and is not in `BESIDE_IN_ORDER`, so it reaches no line today.

`server/the-anvil-reads-what-forge-collects.test.ts` (17 cases, six mutations; the sixth -- a
remedy written for `no_data` -- survived the first draft because `assembleAnvilState` already keeps
it out of `fixableAbsences`, so the case was asserting a property somebody else guaranteed, and it
drives `dayContextFrom` directly now: **a guard you cannot reach is a guard you cannot prove**) and
`server/the-anvil-reads-the-app.itest.ts` (11 cases on real Postgres, five mutations; the fifth --
a tie on the usual phone -- was not caught until it got its own case). **The comment strip is
load-bearing and proven, not assumed:** `dayContextFrom`'s own comment names three signal ids on
purpose, so the "no list of its own" case reds with the strip removed. Server plus three client
files: `verify_build`, and it batches -- no camera number moves.

## THE SLOW CHANNEL HAS AN ANCHOR NOW, AND IT IS THE WHOLE CHANNEL

Added 2026-11-08. `weeklyVerdict` needs two of three channels agreeing, and two of the three were
not computable, so **every week the Anvil has ever produced reads `cannot_judge` by
construction**. The career channel wants the same athlete at the same age a year earlier, which
nothing anybody builds shortens. The slow channel wanted "a fixed early-season anchor, which
nobody has" -- and that was the half that was buildable. `shared/anvil-slow-channel.ts`.

**THE ANCHOR IS NOT A DETAIL OF THE CHANNEL, IT IS THE CHANNEL.** `tools/anvil-sim/randomanchor.py`
turns the ACWR test on it -- Carbone et al. 2022 killed the acute:chronic workload ratio by
replacing its chronic denominator with a random number and watching it predict just as well -- over
twelve seasons and 1,389 athletes: as shipped **16% / 23%** of slow / fast decliners caught against
a 10% clean floor; shuffled across athletes 10% / 10%; drawn at random 10% / 8%; **no anchor at all
9% / 9%**. A late-season mean alone is nothing.

**IT IS A COUNT AND NOT A CALENDAR, AND THAT WAS MEASURED RATHER THAN ASSUMED.** Every simulation
anchors on days 8%-32% of the season. Forge cannot: an athlete's season phase is one reported word,
not a calendar, and somebody who starts the check in week nine has no early-season readings at all.
`tools/anvil-sim/countanchor.py` tests the anchor Forge CAN build in all three worlds:

| world | anchor | slow | fast | clean |
|---|---|---|---|---|
| football | days 8%-32% of the season | 16% | 23% | 10% |
| football | **the athlete's first 20 readings** | **19%** | 21% | 10% |
| football | the 20 readings before the window | 10% | 10% | 10% |
| baseball | days 8%-32% of the season | 25% | 20% | 10% |
| baseball | **the athlete's first 20 readings** | 25% | 22% | 10% |
| baseball | the 20 readings before the window | 10% | **0%** | 10% |
| basketball | days 8%-32% of the season | 26% | 26% | 14% |
| basketball | **the athlete's first 20 readings** | **30%** | 21% | 14% |
| basketball | the 20 readings before the window | 18% | 11% | 14% |

The count-based anchor matches or beats the calendar one in every world, needs no season, and scores
one more athlete per football season because it has no early-season requirement to fail. 14, 20 and
30 are within a point of each other, so 20 is taken to match `BASELINE_WINDOW` and be one fewer
number.

**AND THE ROLLING ANCHOR DETECTS NOTHING, WHICH IS WHY "FROZEN" IS A MEASUREMENT AND NOT A
PREFERENCE.** The third row of each block is the anchor somebody reaches for when an athlete's first
checks look unrepresentative -- the twenty readings immediately before the window, so it moves with
it -- and it sits at its own clean floor everywhere. An anchor that re-learns itself is the fast
channel's own measured defect one timescale up: the fast channel's rolling baseline flags 16.3% of
days in an athlete's first three and 0.0% by days 16-18.

**THE ANCHOR AND THE WINDOW ARE DISJOINT, AND THAT GUARD IS NOT THEORETICAL -- IT FIRES ON EVERY
ATHLETE'S FIRST TEN WEEKS.** The ACWR's acute week sits inside its own chronic window, so its
numerator and denominator share data; the Anvil's must not. The guard is what makes the drift a
difference rather than partly a number minus itself, and the live demo roster proves it is the
common case: three athletes with 28 consecutive mornings each read **"0 of 20 anchor checks before
the window"**, because every check they have is inside the 45-day window. **An athlete needs about
66 days of checks before the slow channel has a drift at all** (one burn-in, twenty anchor, then a
window that opens after the anchor closes). That is the channel's timescale, not a gap: the sims'
own anchor and window sit the same 66 days apart.

**THE COHORT IS LOAD-BEARING, MEASURED, AND IS WHY THE CHANNEL STILL CANNOT SPEAK.** The obvious
way to score a lone athlete needs no roster: the drift is a difference of two means, so its standard
error is their own day-to-day sigma times `sqrt(1/n_window + 1/n_anchor)`, and the fast channel
already estimates that sigma. `tools/anvil-sim/ownsigma.py` at a fixed z of 2.0: the cohort form
gives 7% / 4% / **3% clean** in football and 8% / 12% / **1%** in baseball; the own-sigma form gives
**0% / 0% / 0%** in football and **58% / 65% / 54% CLEAN** in baseball. Both failures are one cause
-- the spread of the drift ACROSS athletes is not one athlete's day-to-day sigma scaled by
`sqrt(1/n)`, because a season has a common drift that everybody shares, and the cohort median is
what removes it while the cohort MAD sets its scale. An autocorrelation correction (effective n from
the lag-1 coefficient) moves 54% to 50%, which is the same answer.

**SO THE FLOOR IS SET BY THE WORST COHORT DRAWN, NEVER THE AVERAGE ONE, AND THAT DISTINCTION IS THE
TRAP.** `tools/anvil-sim/cohortfloor.py`, 400 seeded draws per size: a cohort of **six** has a mean
clean rate of 3-5% -- respectable -- and a worst draw that flags **100%** of its clean athletes.
At 20 the worst draw is 24-36%, at 30 it is 17-28%, at 60 it is 7-14%, and **90 is the smallest size
whose worst draw stays at or under 10% in all three worlds**, which is the rate
`anvil-corroboration.ts` assumed of each channel when it measured two-of-three at 0.1% false weeks.
Below it the slow channel corroborates by noise, and **a second witness that fires on noise is worse
than one witness, because the rule trusts it.** It is a cohort to ESTIMATE from rather than a roster
to be scored inside -- `pooled.py` measured that pooling does not make the channel finer (sigma is a
property of the population: 0.34 at 18 athletes, 0.33 at 720) but that a small roster's threshold is
wild (0.54 to 4.38 off one 18-man team against 1.14 to 1.48 at ten teams).

**THE DETECTOR FORM IS CHOSEN BY A RULE, NOT A FITTED BOUNDARY.** `form_by_sport.py` measured that
the better form is roster-shaped -- at 18% load spread (football) regressing on the athlete's own
load HURTS, at 39-40% (baseball, basketball) it wins, and in baseball the cohort-median form detects
**0%** of the slow declines, so getting it wrong costs the whole channel. Shipping a boundary between
18% and 39% would fit a threshold to two points, which is the enumerate-the-accepted-forms shape
this file refuses. So both residuals are computed on the cohort in hand and the **strictly tighter**
one kept (`formrule.py`: it picks the regression in 100% of baseball and basketball cohorts and 21%
of football ones, landing on the better form everywhere with no sport table). A tie keeps the simpler
form, because the regression spends a degree of freedom and a tie is where it bought nothing;
measured both ways and the direction is inside the sampling noise, so it is the reasoning that picks
it.

**WHAT CHANGED ON SCREEN, AND IT IS THE ONE THING THAT WOULD OTHERWISE HAVE ROTTED.** The slow
channel's absence used to be the fixed string `"no early-season anchor on this account yet"` -- true
when written, and it would have gone on printing after the anchor was built. It is computed per
athlete now: either the anchor's own count ("0 of 20 anchor checks before the window ... frozen") or,
once the anchor exists, **the drift itself plus the real blocker** ("a drift of +12ms from this
athlete's own anchor, with no cohort of 90 to score it against"). `verdictSentence` and
`channelsNotBuilt` already carry the verdict's reason, so the drift reaches the coach's page and the
PDF with no further wiring -- which is what stops it accumulating invisibly, the camera registry's
own lesson (270 records shipped, read by one tracker of fifteen).

**WHAT IS DELIBERATELY NOT WIRED, named so it is not mistaken for done:** `slowChannelCohort` ships
measured and tested and has NO production caller. Wiring it needs a 45-day training-load read per
athlete and a pooled cohort of ninety athletes each with 66 days of checks, and writing those today
would be fitting plumbing against zero data -- the registry's "two weeks to learn it was mostly
unwired". `SLOW_WINDOW_MIN_CHECKS` is 31, the sims' `W * 0.7` expressed as the count it really was
at daily cadence; an athlete checking five mornings a week clears it at 32 and four mornings a week
does not, and it is **the first number to re-measure once there is real cadence data**, which there
is not. The career channel is unchanged and still a year away.

`shared/anvil-slow-channel.test.ts` (20 cases, ten mutations) and four cases in
`server/anvil-report.test.ts` (three mutations). **Two mutations survived the first drafts and both
were fixture weaknesses worth recording:** the disjointness guard could not be broken because the
fixture put the anchor and the window 180 days apart, so the case that catches it is now the one that
matters -- an athlete's first 52 consecutive mornings, which is the state the live demo roster is
actually in; and "ignores checks after the day it is asked about" passed with a single stray future
reading, because one outlier does not move a median of 31. Server plus shared: ships on Render, no
build, no camera number moves.

## THE GROWTH SIGNAL HAD NO INPUT TO READ, AND THE INPUT DID NOT EXIST ANYWHERE IN FORGE

Added 2026-11-08. `shared/anvil-growth.ts` shipped 2026-11-07 fully unit-tested with **no
production caller**, and the reason was not that nobody wired it: **Forge collected no dated
height.** `users.heightIn` is one current integer, and the only other three `height_in` columns
(`provisional_athletes`, `archived_athletes`, `research_subjects`) are the same single value on a
person-shaped row. A velocity needs two measurements four months apart, so there was nothing to
differentiate. Recommended as a wait-for-counsel item and built on Scott's "Build the growth
input."

**WHY IT IS ITS OWN TABLE AND NOT A COLUMN ON `body_metrics`, WHICH IS THE DATED BODY LOG.**
`body_metrics.weight` is `notNull`, so a height-only entry needs it nullable -- and
`bodyweightAtLiftSql` takes "the most recent `body_metrics` entry on or before the lift's date" as
the **strength percentile's DENOMINATOR**. A height-only row with a null weight becomes that
most-recent entry and returns null, which silently removes that athlete's percentile: a correct
empty state and a broken gate being the same pixels, in the one place in this app whose numbers
are simply true. `athlete_heights` keeps that column required. An itest case pins that a recorded
height writes no `body_metrics` row.

**ONE ROW PER ANSWER, NOT PER CHANGE**, which is why it is a table and not a snapshot on the
profile edit. A 14-year-old who measures again and is the same height has produced the most
reassuring reading this signal can give -- a velocity near zero, "not in a spurt" -- and a
change-triggered history throws exactly that away. The unique index on (athlete, date) makes a
second answer the same day a **correction** (`onConflictDoUpdate`), because a typo past the range
check poisons every velocity for up to two years otherwise.

**IT DOES NOT WRITE `users.heightIn`, AND THAT IS THE LOAD-BEARING DECISION.** That column has one
writer (signup and the profile edit) and it is what the camera's height ruler divides by:
`HEIGHT_RULER_UNCERTAINTY` is the heaviest lever on two of the three lifts under test, and the day
`heightIn` first reached the admin account it moved **eight numbers at once**, the rep gates
included. A weigh-in-shaped surface writing it would be a fact with two writers (the billing
sweep's lesson) AND would re-scale every subsequent capture from a screen that says nothing about
the camera. An athlete who has really grown edits their profile, deliberately.
`server/the-dated-height-never-moves-the-camera.test.ts` holds both halves: no camera file --
discovered from `client/src/lib/*-tracking.ts`, the tracker dialogs, `pose-tracking.ts`,
`camera-tunables-by-lift.ts` and `tracker-arbiter.ts`, never a list -- may mention the series, and
none of the three storage methods that touch it may reference the `users` table at all.

**THE RANGE CHECK IS TIGHTER THAN THE PROFILE'S, ON PURPOSE.** `updateProfileSchema` accepts
`min(0).nullable()` because a profile height is read by rulers that already guard a non-positive
value in six places, so a bad one degrades. A dated height is read as a DIFFERENCE over months:
typing 7 where 70 was meant is roughly **-190 cm/yr** on a coach's page, a number that reads as a
medical emergency and is a missing digit. 36-96 inches covers a ten-year-old at three feet and an
eight-foot adult and refuses both halves of that typo.

**ASKED MONTHLY, MEASURED OVER FOUR MONTHS, AND THE TWO NUMBERS ARE NOT IN TENSION.**
`HEIGHT_ASK_CADENCE_DAYS` (30) was declared and read by nothing; `heightAskDue` is its caller. The
minimum SPAN is 120 days because half-inch quantization divided by too few days is noise; the
asking cadence is monthly because an athlete asked every four months answers roughly never, and
monthly answers build a series whose own endpoints are far enough apart. It returns a REASON, not a
boolean -- "never asked" and "answered three weeks ago" are the same `false` and want different
sentences.

**ONE COMPONENT FOR BOTH SURFACES.** `StandingHeightPanel` is on `/athlete/progress` beside the
weigh-in and on the coach's athlete-detail metrics tab, differing only by `fetchUrl`, exactly as
`BodyMetricsPanel` beside it does -- because two copies of a prompt is how a correction reaches one
surface and not the other, the shape this file has recorded nine times. A ratchet requires
`heightAskDue` to have **exactly one caller** in the whole client. It is deliberately NOT on any
Anvil surface: the Anvil READS this series and must not collect it, and a body measurement typed on
the page that shows a cognitive reading is the start of what "the camera measures the athlete and
the athlete never types a body measurement for it" exists to refuse. **It guards a failed read**:
with no guard a read that failed would render the ask as "never recorded" and write a second row
over a history nobody could see.

**AND WIRING IT FOUND THAT THE READING WOULD HAVE BEEN INVISIBLE -- THE REGISTRY'S OWN FAILURE,
CAUGHT BEFORE IT SHIPPED.** `besideLine` prints the first FIVE present fields of
`BESIDE_IN_ORDER`, and growth sat eleventh: on any morning with a check-in it was never drawn, and
on a quiet morning with no check-in it WOULD be -- the same fact appearing or vanishing depending
on how many unrelated fields that day happened to have. That is 270 camera records read by one
tracker of fifteen, in a new home, plus an inconsistency that is worse than either. It is also the
wrong SHAPE: a rate over four months holds one value across any week.
**`BESIDE_THE_WEEK_NOT_THE_MORNING` is the third membership class**, the present-reading sibling of
`fixableAcrossDays`, and `weekBeside` draws it **once per athlete** above the grouped blanks on the
page and in the PDF. **NOT a constancy check over the data, which was the first design and is
wrong**: a week in which an athlete happens to sleep 7.8 hours every night is not a week in which
sleep stopped being news about each morning. Whether a signal CAN change between two mornings is a
property of the signal, so it is declared with its reason like the five in
`NOT_BESIDE_THE_MORNING`.

**THE ATHLETE DOES NOT SEE THEIR OWN RATE, AND THAT IS A DECISION.** A growth velocity is a
sentence about a child's body, and the strength-profile section already refuses those -- "every
coaching line names a MOVEMENT, never a body part. Forge has thirteen-year-olds on it." It exists
so a COACH does not misread a flag; the athlete typed the height and cannot act on the rate.
`besideLine`'s filter makes that automatic and a case pins that `anvil.tsx` calls neither
`weekBeside` nor names the signal.

**A REAL DEFECT IN THE COLUMN RATCHET, FOUND BY THE NEW TABLE TRIPPING IT.**
`the-anvil-reads-everything-forge-collects.test.ts` discovers every column of every signal table
and skipped constraint declarations by **the key NAME ending in `Idx`** -- this repo's own
enumerate-the-accepted-forms trap, under a comment claiming indexes were classified by builder. My
unique index is keyed `athleteDateUnique`, an ordinary name, so a correct schema addition was
reported as an unclassified COLUMN; and the same filter would have **silently skipped a real column
somebody called `lastIdx`**, which is the half that does not announce itself. It skips on the
BUILDER now (`index`, `uniqueIndex`, `primaryKey`, `foreignKey`, `unique`, `check`), which the
regex was already capturing and throwing away. Proven in the dangerous direction: a bogus
`sneakyIdx: real(...)` on `body_metrics` is now caught where it used to pass.

**ONE ABSENCE FOR THE MODULE'S FOUR REASONS.** `needs_two_dated_heights` is a new `AnvilAbsence`,
and the four-way detail stays on `growthVelocity` for anybody who wants it: what a reader can DO is
identical in every case -- record a standing height -- so the fixable line names the SPAN and is a
next action rather than a taxonomy. Deliberately not `no_data`, which reads as "they did not do the
thing today" about something months long. It is in `FIXABLE`, so `fixableAcrossDays` groups it once
per athlete rather than printing it under all seven mornings (the wall-of-amber lesson, same day).

**What was measured:** `npx tsc --noEmit` clean; 465 files / 5473 passed, the delta exactly the 19
new cases, and the one failure is the pre-existing shallow-clone guard in
`live-document-migration.test.ts`; `npm run build` green; both CI audit gates 0 at or above
moderate; the reconciler proven on a fresh database and idempotent on a second run, with the FK
drift check reading **227 declared / 227 present**; 10 itest cases on real Postgres
(`a-dated-height-reaches-the-anvil.itest.ts`) plus the three neighbouring Anvil and strength-profile
itests, 67 cases, on a database of their own. **Eleven mutations, ten caught by the right case**:
a camera file reading the series, a height method touching `users`, the signal declared as a slow
input, growth added to `BESIDE_IN_ORDER` (two cases), a second prompt implementation, the athlete
page drawing it, the inches-to-centimetres conversion, the upsert becoming a plain insert, the
on-or-before filter, and the coach route's roster check. **Two survived first drafts and both were
weak fixtures:** `besideLine`'s week filter is belt where the disjointness case is braces (removing
the filter changes nothing observable, because `besideLine` walks a list growth is not in -- said in
the file rather than implied), and the on-or-before filter could not be broken by a SINGLE-day range
because the query's own `lte(date, to)` already excludes a later answer, so that case is a real
week now. **The comment strip is DEFENSIVE today and the file says so** rather than claiming
coverage: removing it leaves all eighteen other cases green, because no scanned file writes a
forbidden token in a comment.

**STILL OPEN, named so it is not mistaken for done:** no minor may take the Anvil until counsel
answers questions 15, 17, 18 and 21, so the one population this signal exists for cannot yet
produce a series -- the input is built and its reader is adults-only. An athlete who never opens
`/athlete/progress` and whose coach never opens the metrics tab is never asked. `maturityStatus`
still returns its stated reason and the Moore et al. 2015 variant is still unimplemented on
purpose. Server plus three client files: `verify_build`, and it batches -- no camera number moves.

## THE DEVICE-APPROVAL STORM: A GUARD WHOSE LIFETIME WAS THE MOUNT, NOT THE TOKEN

Added 2026-11-08, clearing the item queued on 2026-10-29. After approving a new device from the
email, Scott's phone POSTed `/api/auth/device-approval/complete` about **fifty times in one
second** -- one 200, then 409s, then 429s off `deviceApprovalLimiter` -- and then showed the
Sentry "Something went wrong" screen; Reload signed in. Read off the Render log 19:46:45.
It was parked for "not reproduced yet (no DOM test environment in the unit suite)", and that
reason expired twice over: a real browser driving the real server and a real Postgres is the
reproduction harness, and the fix needs no DOM at all.

**TWO DEFECTS, EACH SUFFICIENT ON ITS OWN, AND NEITHER IS THE OSCILLATION.**
- **The claim was guarded by a `useState` inside `DeviceApprovalStep`.** The approval is spent
  exactly once on the server (`consumeApproval`), so the fact being recorded is the POLL TOKEN's
  and the guard's lifetime was the COMPONENT's. A remount resets it -- and the status query's
  `"approved"` is still CACHED on a remount, so each remount claimed **with no network round trip
  in between**, which is how fifty fit inside one second. `client/src/lib/device-approval-claim.ts`
  is the guard now: a module-level `Set` of poll tokens, deliberately not a ref (a ref dies with
  the mount, which is the lifetime that was wrong) and deliberately **unbounded** (a page load
  mints a handful of tokens and the set dies with the page, while any cap would make an evicted
  token claimable again -- the hole it exists to close).
- **Nothing cleared `loginMutation.data` after a successful claim**, and `devicePending` on both
  login pages is read off it. So for the life of the page the step stayed DRAWABLE on an approval
  that had already been consumed. `useDeviceApprovalCompleteMutation` takes the login mutation's
  own `reset` and calls it on the branch that establishes a session -- **not** on the `mfaRequired`
  hand-off, because both pages read the authenticator step off this mutation's data and clearing
  there would break the code step's Back.

**THERE IS NO RELEASE, AND THAT IS A DECISION.** A claim the server ANSWERED has spent the
approval, 409 included. A claim that never reached it leaves the approval unspent -- but the
effect re-runs on the mutation's own state change, so releasing on failure re-fires immediately
and writes a tight retry loop in place of the burst. The way back in is the button that was
already there: **"Send the email again" mints a fresh approval and a fresh token**, and the step
now SAYS so ("Approved, but we couldn't finish signing you in. Send the email again...") instead
of spinning on "Signing you in…" forever. Rule #1's shape: nothing withheld, the way out named.

**WHAT IS NOT CLAIMED: the parent oscillation that did the remounting.** Driving the real route in
a real browser -- sign in, read the approval email out of an intercepted Resend call, approve it in
a second tab -- claims **exactly once** and lands on the dashboard; so does the resend path; and
breaking `/api/auth/me` afterwards does not reproduce it either. The burst needs a remount AND a
guard that forgets, and only the second half is reproducible from here. So the guard is made
**structural rather than waited for**, which is this file's own standing rule
(`wait-for-email.ts`: "the guard has to be structural, because the evidence that you need one is
nearly undetectable by running the test"). **"Reload signed in" is the clue that places it**: the
server session was valid the whole time, and a reload clears `loginMutation.data`, which is
exactly the second defect.

**AND BACKING OUT OF THE CODE STEP WAS A DEAD END FROM ONE OF THE TWO WAYS IN.** Two paths reach
`MfaLoginStep` -- straight from the password, or after the email approved a new device -- and only
the first puts the hand-off on `loginMutation`. The second puts it on
`deviceApprovalCompleteMutation.data`, and both pages' Back reset only the login mutation, so
`mfaPending` stayed truthy and Back did nothing. Both reset both now.

**NO DOM TEST ENVIRONMENT WAS ADDED, ON PURPOSE.** `jsdom` is one of the five OPTIONAL vitest peers
this file records as **the thing that crashes npm 10.9.7's arborist** on any ideal-tree rebuild, so
adding it to fix a login bug would put every future `npm audit` fix behind the
newer-npm-from-a-scratchpad recipe for no measurement reason. Instead the decision lives in a pure
module and is DRIVEN directly -- the `form-check-destination.ts` lesson: a scan over a decision can
only see the words the decision is written with, never which way it goes -- with scans kept for the
things worth scanning (the claim has exactly ONE caller in the whole client, and exactly one place
may mark a token claimed, because a second marker would **strand** the real claim rather than guard
it, which is worse than the burst).

`client/src/lib/the-device-claim-fires-once.test.ts`: 14 cases, a `.test.ts` so it runs on every
`npm test` with no Postgres. **Eight mutations, each caught by the right case** -- the per-mount
guard restored, the clear removed, the hook constructed with nothing, the clear moved above
`applyLoginSuccess`, the clear moved onto the `mfaRequired` branch, admin-login's Back narrowed, a
second `.mutate(` caller, and **the comment strip**, which is load-bearing and proven rather than
assumed: the claim module's own docblock names `useState` while explaining the bug, so the
"holds the guard outside any component" case goes green with the strip removed.
Client-side: `verify_build`, and it batches -- no camera number moves.

## RULE #4: A VIDEO SHOWS THE REAL APP. NOTHING IN IT IS INVENTED.

Added 2026-10-02, after a build-a-program reel shipped with a program builder nobody has ever
seen. Scott, looking at it beside the real screen: "That's not what it looks like" / "Those are
what our builds look like, with the slider button, everything else" / "I don't want to post
something that isn't in our actual code, anytime you make a video, only use our code, no
inventing things."

**EVERY SCREEN IN A VIDEO IS A COPY OF A SCREEN THAT EXISTS.** Not an impression of one, not a
tidier version, not what the screen probably looks like from reading its labels. The layout,
the controls, the order of the fields, the empty states and the words are the ones in the
repo.

What went wrong is worth naming, because it felt like diligence at the time: the reel's copy
was assembled by grepping for strings -- "Program name", "Add Day", "Add Exercise", "Sets",
"Reps" -- and every one of those words was real. The STRUCTURE around them was invented. The
real builder has an AI Program Builder card, Training Blocks with a periodization note, a
Rest day checkbox, a drag handle and a delete on every exercise, a REST toggle reading
"Between Each / After The Group", a Back and an Add to My Calendar button beside Save Program,
and a "No days yet" empty state. The reel had none of them, and invented a "Week 1" header and
a bare row of four boxes instead. Real words in a made-up frame is still a made-up screen, and
it is worse than an obviously rough mock because it looks authoritative.

- **Read the COMPONENT, never just grep its strings.** A grep tells you a label exists. It does
  not tell you what sits beside it, what wraps it, what state it starts in, or what the screen
  does when it is empty. Open the page and the components it renders.
- **Ask for a screenshot when one would settle it.** Scott can take one in thirty seconds. That
  is cheaper than a reel that has to be rebuilt, and far cheaper than one that gets posted.
- **A feature the video claims must be the feature the code has**, at the tier the code gates
  it to. The AI Program Builder edits the program from inside the builder; the AI Training
  Chat is a separate screen behind `requirePaidAiAccess`. They are different things and a
  video may not blur them.
- **No camera accuracy claim, ever** -- the numbers are uncalibrated and carry
  `CAMERA_ACCURACY_PURCHASE_WARNING`. A marketing video is exactly where that warning cannot
  be attached, so the claim does not go in one.
- **This applies to anything that leaves the building**: reels, screenshots, teasers, App Store
  captures, a deck. If it shows Forge, it shows Forge as built.

## RULE #3: EVERY CAMERA SENSOR IS A PEER. NONE LEADS. OVERWATCH IS THE ONLY ARBITER. NONE IS EVER SWITCHED OFF.

Scott, 2026-09-28, after the 3D body pose was turned off to save five seconds of analysis:

> "We have 3 camera systems and they need to work in unison, when one fails the other is
> there to pick it up. If we build the 3d model, then we will have 4 camera systems which is
> fine, but all are working toward the same unison goal. Neither one takes over, neither one
> is the leader, neither one is in control except for the ai overwatch, we built that because
> the cameras will get fixated and lock on one frame and won't let go, the overwatch makes it
> let go."

What this means in code, each one a thing that has already gone wrong:

- **A sensor is never turned off to save time.** The 3D body pose was disabled for the bar and
  jump trackers on 2026-09-28 because "nothing on those paths reads it", against a comment on
  that very request saying thin it, never delete it. Hours later it was proposed as a scale
  ruler. The cost of a sensor is paid by THINNING (a sparse stride, a smaller frame), never by
  removal. If a sensor is expensive, run it on every thirtieth frame; do not make it absent.
- **Adding a sensor adds a PEER under overwatch, never a leader and never a fourth referee.** A
  3D pose, a plate detector, a grip ruler, a box ruler: each is one more witness whose reading
  is held against the others. It does not get to decide anything on its own, and it does not
  get its own private checks (that is how the object tracker went wrong the first time).
- **No sensor takes over by rule.** A name-based switch that hands the bar's position to one
  witness ("on a back squat the shoulders ARE the bar", 2026-09-28) is a leader wearing a
  rule's clothes. It fixed the head-on squat, and it is still the wrong shape: the choice of
  which witness to believe on a frame belongs to overwatch, made from agreement, not to a
  regex on the exercise name. That switch stays until overwatch can make the choice, and
  making it so is open work, not a settled design.
- **Overwatch exists to make a sensor let go.** A tracker that locks on a frame and will not
  release is the failure every sensor here has shown. Overwatch's job is to notice, from the
  OTHER sensors, and break the lock. It owns no sensor. It never becomes one.
- **When one fails, another picks up.** That is the whole reason there are several. A frame
  where the hands are hidden is a frame for the shoulders or the plate; a take where the plate
  is a rack is a take for the body rulers; a take with no flat jump is a take for the box.
  Nothing is allowed to be the single point of failure, which is the same thing as saying
  nothing is allowed to be the leader.

- **Analysis time is cut by SPEEDING UP, never by CUTTING.** Scott, same day: "We need to cut
  analysis time not by cutting things, we need to cut analysis time by speeding it up, having
  it start when I hit record, things like that." The levers are: start the work at Record (the
  live path), hand Vision smaller frames (the file path already decodes at 1280; the live path
  still hands it 1920x1080), run the expensive sensors on a stride, and keep the encode and
  the upload running while the analysis does. Hand pose off for the bar tracker (2026-09-28,
  build 557/558) was a cut, not a speed-up, and is to be reversed into a stride the same way
  as the 3D pose.

**LIDAR IS THE ONE EXCEPTION, BY SCOTT'S WORD (2026-11-30): "make lidar the main ruler with the
other cameras supplementing and adding to it".** It is the only ruler that measures the distance;
the body rulers swung 30-90% between takes of one lift. In `reconcileScaleEstimates` a LiDAR
reading anchors the scale and every ruler that agrees with it is averaged in. Overwatch is still
the arbiter (same day: "the ai overwatch should be able to lock and unlock a camera when its not
sure of its accuracy"): it unlocks LiDAR on a take only when no ruler agrees with LiDAR and two or
more independent rulers agree with each other. Nothing is refused either way; `scaleBlend` records
`lidarLed`, `scaleWithoutLidar`, `joinedLidar`, `lidarSteppedOut` and `scaleIfLidarLed`. No other
sensor leads. Do not put the lone-LiDAR step-out back.

Before changing anything under `ios/`, `client/src/lib/*-tracking.ts` or a tracker dialog, say
which sensor it touches and confirm the change removes nothing and appoints nothing. If it does
either, it is wrong as written.

## THE CAMERA MEASURES THE ATHLETE. THE ATHLETE NEVER TYPES A BODY MEASUREMENT FOR IT.

Added 2026-09-30, when the typed grip width was removed from the profile. Scott: "Get rid of
the wrist width ... Every bench will be different. Different arms different lengths different
widths, we need to measure regardless." And: "we want to stay anonymous, sort of, that makes
it harder."

- **No profile field exists for the camera's benefit.** Height and body weight were on the
  profile before the camera and are training facts; a grip width, a limb length, a shoulder
  breadth, anything the camera would use as a ruler, is measured by the camera or not at all.
  `users.gripWidthIn` is retired (column kept until a migration drops it; nothing reads it),
  the form field, the two dialogs' mapping, the signup and profile validators and the tracker
  prop are gone. `gripWidthScaleFromFrames` stays for a grip the CAMERA measures.
- **Why not just ask:** a bench grip differs from a row grip differs from next week's bench,
  so one typed number is wrong for most of the sets it would scale (the row filmed 2026-09-30
  had a 0.64m span against the bench's 0.72m). And every measurement stored against an account
  is one more thing Forge holds about a person; the anonymity stance argues for fewer, not
  more. A ruler the camera takes on the take describes the take and is stored with it, as
  diagnostics, not against the athlete.
- **What replaces it** is the scale work already under way: the plate detector (a known
  object, the right ruler), the body rulers weighted by evidence (`reconcileScaleEstimates`),
  and a per-take grip span learned from a take that had a real ruler (`measure-limbs.ts`,
  `users.bodyModel`, which is learned by the camera and is the shape this rule allows).
- **Do not re-add a "just type it" field for any body dimension**, however much a calibration
  session would benefit from one. The sensor comparisons are done with the OVR beside the
  bar, not with a tape on the athlete.

## THE CAMERA ARCHITECTURE: three parts, answering to each other

**This is how the camera system works. Not one fix among several -- the shape
the whole pipeline is built to, and the shape anything added to it has to
fit.** Ratified by Scott 2026-09-19: "camera should work cohesively, all three
parts, body tracker tracking body things, object tracker tracking object,
overwatch making sure both are working properly, everything is cohesive" /
"that should be how our camera system works."

Added 2026-09-19, revised the same day when the first version turned out to be
one-way. These are invariants, not preferences. Read
`docs/camera-tracking-notes.md` ("The two trackers now share one referee")
before touching any of it.

**Before adding a capture mode, a tracker, or a check, say which of the three
parts it is.** A change that does not fit one of them is either in the wrong
place or is a fourth part nobody agreed to, and a fourth part is how this got
into trouble the first time: the object tracker grew three checks of its own,
each perfectly reasonable, none of which could see the athlete. If a new signal
genuinely belongs to none of the three, that is a design conversation, not a
commit. The four modes with no implement in the scene (jump, sprint, mechanics,
horizontal_load) are the standing exception and are documented as such -- they
have a body tracker and nothing for overwatch to hold it against, which is a
known ceiling rather than a gap to fill.

The three parts and their jobs, which do not overlap:

1. **Body tracker** (`VNDetectHumanBodyPoseRequest`) — where the athlete is.
   Joints, grip span, posture. It does not know what equipment is.
2. **Object tracker** (`AvCoreMlImplementDetector`) — where the equipment is.
   One classification, then a tracked pixel region. It does not know where the
   athlete is.
3. **Overwatch** (`shared/tracker-arbiter.ts`, ported to `AvTrackerArbiter`) —
   whether to believe either of them. It owns no sensor of its own, on purpose:
   everything it knows comes from holding the other two against each other.

- **Overwatch judges BOTH, in both directions.** The first version only judged
  the object against the body, which is a hierarchy, not cohesion — and it
  introduced its own bug, because making the body the ruler let a jumped wrist
  landmark break a perfectly good object lock. `arbitrate()` checks the body
  first and returns one of four outcomes: `agree`, `object_suspect`,
  `body_suspect`, `cannot_judge`. Anything that only ever blames one tracker is
  the old bug wearing a new name.
- **The response is ASYMMETRIC and must stay that way.** A suspect object loses
  its lock, because a better answer exists — re-detect. A suspect body gets an
  abstention: the frame is not judged and the lock is left alone. **Since 2026-12-22 (Scott:
  "Yes") a held lock is still FOLLOWED on such a frame and its box reported, unjudged**: in a
  jacket the body was suspect on 416 of 1,028 bench frames, the plate went silent with it (43 of
  457 trace points) and the set fell to the hands at half its range. Nothing on that frame may
  confirm or break the lock (`framesReportedUnjudged` counts them; `tracker-arbiter.test.ts`
  holds the branch). Uncompiled when written and not yet run on a phone.
  There is no better body available, and convicting the object on a measurement
  just declared untrustworthy is the worst of both.
- **The body is checked FIRST, before the object gate AND before any fresh
  detection.** Every statement overwatch can make about the object is measured
  with the body's ruler, so a ruler that just changed length cannot convict
  anybody. Skipping the detection matters as much: a jumped wrist drags
  `regionOfInterest` with it, so a detection seeded on that frame searches the
  wrong part of the image.
- **Each part is checked by a signal the other cannot influence.** The object is
  judged by grip width, which the object tracker has no hand in producing. The
  body is judged by the constancy of its own span — the distance between an
  athlete's wrists is fixed for a set, so it can only foreshorten as they
  rotate, which is slow. Neither check borrows the other's sensor. That is what
  makes them independent rather than two opinions from the same source.
- **A rejected body reading never joins the history it was judged against.**
  Otherwise a run of bad landmark frames teaches the stability check to accept
  them, and the guard dissolves exactly when it is needed most.
- **The threshold is in the athlete's grip widths, never pixels or frame
  fractions.** Grip width is measured every frame, needs no calibration, and
  scales with camera distance and zoom exactly as the scene does. That is what
  makes one number correct at every framing. Every earlier attempt used a frame
  fraction and needed per-setup tuning it never got.
- **A frame overwatch cannot judge PASSES.** No body reading is not evidence the
  object is wrong. It fires only on a positive finding. Inverting this
  reproduces the over-eagerness it exists to cure, somewhere new.
- **Candidate filtering happens BEFORE the most-confident pick.** Choosing first
  and validating after discards a good second-place detection of the real
  implement whenever a better-lit duplicate exists in the room — which, for the
  `plate` class in a gym, is most takes. The order is the fix.
- **Every unlock and every abstention is recorded.** `AvObjectLockTelemetry` ->
  `TrackingDiagnostics.objectLock` -> the admin tracking report, including
  `framesBodySuspect` so a body-tracking problem cannot be mistaken for an
  object-tracking one. Every threshold here is an admitted guess, and this was
  audited three times with no evidence to revise them against because the
  unlocks were silent. A guard that cannot be shown to have fired is a guard
  nobody can tune.
- **The Swift port is a port.** Overwatch must act mid-clip and there is no
  Swift test target, so the constants live twice. `shared/tracker-arbiter.test.ts`
  reads the Swift source and fails when they diverge, when the body check stops
  preceding the object gate, or when a rejected span could reach the history.
  Change one, change both.

## Pending TestFlight batch

Flagged 2026-09-19. What is on `main`, verified, and NOT yet in a build anyone
can install. Delete entries as a `beta` ships them.

**THE CURRENT BUILD NUMBER IS NOT IN THIS SECTION. IT IS IN "THE BUILD NUMBER IS THE iOS
WORKFLOW'S `GITHUB_RUN_NUMBER`" BELOW, AND THE RUN LIST BEATS BOTH.** Four entries here read
"is the newest TestFlight build" until 2026-10-09 -- 493, 576, 578 and 609 -- which cannot all
be true and none of which was; each is now past tense with its date. The cause is the drift this
file warns about three times: an entry is written when a build goes out and never revised when
the next one does. Everything below is a HISTORY of what shipped in which build, which is its
real value; read it that way and take the current number from the run list.

- Build **493** was the newest build on 2026-09-21, cut from `8d1a4920`.
  It carries #158: the tap-a-muscle lift history (Forge-official only), the
  reader's-unit display with the date window, the demo-account device exemption,
  and bodyweight-at-the-time scoring.
- Build **492** was cut from `4f245a8` on 2026-09-21. It carries #157: the
  athlete's own cohort filter (gender and sport, on top of the age band).
- Build **491** shipped from `1d5ecc8` the same day with #156: the strength
  profile -- the shared body map, the tap-a-muscle exercise filter, and the
  age-band percentile.
- Build **490** shipped from `d924540` the same day and cleared the queue that had
  been waiting since 488: #154 (SEO fixes, the 35% smaller eager bundle with lazy
  tracker dialogs and vision runtimes, server request memo and cache headers) and
  #155 (video review Phases 4b.1-4b.5, Phase 5 export, and the Phase 4 polish).
- Build **609** was the newest build on 2026-10-04, cut from `9503d966` (608 was the
  verify_build run) on Scott's "lets launch what we have so far": twenty-nine commits since
  600. Coaches Corner (Ask the library, scored quizzes, paths, the board, the digest, analytics,
  the eleven new tracks), the whole athlete classes batch (flashcards, four quiz shapes, notes,
  the coach's view, reading level, streak, certificate, eight repo classes), Scott's fifteen-item
  list (Coaches Corner cards and shapes, coach notes, flag-with-reason, Continue rows, release
  dates, apply-to-roster, certificate wall; the catalog by sport, Continue into the reader, the
  review deck, Fundamentals), Barlow Condensed loaded, read-aloud built and switched off. NOT in
  609: the All Classes add-on (`4eafc80a`), the builder's pricing notice, the assistants reading
  the whole library again (server-side anyway). Server halves ship on Render.
- Build **600** was the previous build, cut 2026-10-03 from `24c984a3` (599 was the
  verify_build run): Full Personalization end to end -- the Branding page at `/coach/branding`,
  the background hue/strength and heading font, the remembered brand on the login screens, the
  branded invite and public page, `--chart-2`. Server halves (branded emails, the slug, the
  test-email route) shipped on Render with the same push.
- Build **598** was the previous build, cut 2026-10-03 from `5338c7aa`: every program
  day picks its own date with its workout on screen (the weekday picker is gone from both
  Assign Program and the builder's self-assign, and each day's date is sent explicitly rather
  than inferred), every Free Agent gets the Exercise Bank in their Library (the Skill Bank
  stays behind the skills entitlement), and the superset Link chip no longer touches the card
  above it -- that was structural, one wrapper per exercise holding card, chip and Rest chips
  with only the wrappers spaced. Also RULE #4 in this file. Build **597** was the previous
  build, cut the same day from `eb11c72b` (Coaches Corner sold in the app), and it carried the
  queue that had been waiting: the under-13 card verification's client half (the guardian
  dashboard card, the athlete holding screen's second message, `guardianVerificationRequired`)
  and the Apple Health switch reading counsel's disclosure.
- Build **595** was cut 2026-10-02 from set 2 beside OVR
  (docs/camera-tracking-notes.md "Set 2 beside OVR, 2026-10-02"): the row's pickup is not a rep
  (`EDGE_OVERSIZED_AMPLITUDE_RATIO`), the live path thins the 3D pose and hand pose at the same
  rate as the file path (`strideIndex`), a wrist under the visibility floor is used at its own
  confidence (`lowVisibilityWristConfidence`), a tracked set always keeps its clip whatever the
  form-check switch says, the debug console logs every video outcome, and the export carries
  `hasVideo` / `videoCheckEnabled` (server-side, Render). Calibration work: uploaded on commit.
- Build **594** was the previous build (593 was a verify_build run), cut 2026-10-02 from the three sensor-paired lifts
  (bench, Pendlay row, push press; docs/camera-tracking-notes.md "Three lifts beside OVR,
  2026-10-02"): `bent_over` posture (no height ruler, no stature check on a hinged row; the row's
  scale goes from 0.64 to 1.11 of the sensor), a lone uncorroborated plate steps out of the scale
  vote (Rule #3; the "plate" was the torso in all three paired sets it appeared in),
  `MAX_PLATE_ASPECT_RATIO` 1.7, `inferMovementType` for a program row with no type, and the
  live path sampling by time with a largest-gap gate so a 120fps take stops re-reading its own
  clip (untested on a phone; `analysisPath` in the next capture's diagnostics is the answer).
  Also Reduce Transparency honoured. Calibration work: uploaded on commit.
- Build **592** was the previous build, cut 2026-10-02 from `4913f052`: Reduced Motion
  honoured app-wide (one global `prefers-reduced-motion` rule in `index.css`) and Larger Text
  on iOS (`client/src/lib/dynamic-type.ts` scales the root font from the system body size, 1.0
  at the default setting). `accessibility-claims.test.ts` pins the three features ticked on
  the App Store Connect accessibility page: Dark Interface, Reduced Motion, Larger Text. Nothing
  else is ticked there and nothing else should be until it is true and pinned.
- Build **591** was the previous build, cut 2026-10-02 from `4eb622e7` (590 was a
  verify_build run). It carries #209 (the launch email list: "Notify me" on the coming-soon card
  and the footer, the admin mailing screen), #210 (`DEMO_ACCOUNT_PASSWORD` on Render sets the
  three demo accounts' password for App Review; the seed is server-side, the build only rides
  along) and Opus's dialog fix (`grid-cols-[minmax(0,1fr)]` on `DialogContent`, the Assign
  Program date input bounded, `dialog-cannot-outgrow-the-screen.test.ts`).
- Build **589** was the previous build, cut 2026-10-02 from `335cf566` the moment
  `forgeperformancesystems.com` answered on Render with a certificate (GoDaddy: A `@` ->
  216.24.57.1, CNAME `www` -> forge-ebhd.onrender.com; the root's first certificate attempt
  stuck on "Certificate Error" and was cleared by removing and re-adding the domain in Render).
  It carries #208 (the native API base on the production domain, the iOS web-credentials
  entitlement with both hosts, the Android Health Connect privacy URL), #207 (the coming-soon
  gate, inert until `PUBLIC_SIGNUPS_OPEN` and `SIGNUP_INVITE_CODE` are set on Render), #206 and
  #205 (the dash sweep). Still to set on Render by Scott: `PUBLIC_ORIGIN`,
  `PUBLIC_SIGNUPS_OPEN=false`, `SIGNUP_INVITE_CODE`; and the domain verified in Resend.
- Build **585** was the previous build, cut 2026-10-01 from `e9705daa` when Scott
  lifted the hold ("Hold is lifted, upload everything"). It clears the queue: height typed as
  feet and inches (`shared/height-units.ts`), the store-launch items from #201 (the AI Training
  Chat's not-medical-advice line, the paywall never-steer scan, Android RECORD_AUDIO and
  POST_NOTIFICATIONS, the Apple Health switch's AI sentence, the Smart App Banner injected from
  `VITE_APP_STORE_ID`), #202 (Health Connect on Android, the Android app sells nothing until
  `GOOGLE_PLAY_BILLING_LIVE`, `ACCEPT_UNDER_13_SIGNUPS`), and #203 (Google Play Billing end to
  end). Launch checklist: https://claude.ai/artifact/QAkD4pcu9E4zo9jKfsNTZB
- Build **584** was the previous build, cut 2026-10-01 from `d2e8b361`: the password rule
  (`shared/password-rules.ts`: six characters, a number and a special character, held by ONE
  `passwordField` across all six schemas that set a password) and the live red-to-green checklist
  on every screen where one is chosen. Login keeps `min(1)` on purpose -- every existing account
  fails the new rule, so enforcing it at sign-in would lock out the platform in one deploy.
- Build **583** was cut 2026-10-01 from `c43da72b`: the dashes gone from the signup screens, the
  Free Agent welcome dialog, the Invite Athletes card and all three emails, and the welcome email
  no longer promising a Free Agent the AI program builder (two tiers up at $9.99). Both are also
  server-side and already live on Render.
- Build **582** was the previous build, cut 2026-10-01 (581 was a verify_build run): the jump's countermovement read
  off the hip (`measureCountermovement`, `JumpRep.countermovement`: dip depth, eccentric and
  concentric durations and velocities, the window a hip-mounted OVR reads), and the tracker that
  films a set following the exercise (`resolve-tracking-mode.ts`: a generic "full" on a
  med-ball-named exercise runs the med-ball tracker, which the 2026-10-01 sensor-paired throw did
  not). See docs/camera-tracking-notes.md, "Queued: the loading dip and the drive" and "Queued:
  the tracker that films a set".
- Build **580** was the previous build, cut 2026-10-01 for the next two sensor pairings:
  each med-ball rep carries `peakHorizontalSpeedMps` (the axis a horizontal tether reads) and
  the ball and wrist witnesses before the blend. The export now carries `jumpBreakdown` and the
  med-ball columns (server-side, Render). See docs/camera-tracking-notes.md, "Build 580".
- Build **579** was the previous build, cut 2026-10-01 from the first sensor-paired
  squat: the reported concentric window is the drive (`trimPhaseToDrive`,
  `DRIVE_ONSET_FRACTION` 0.07) while the filters keep the travel margin, the set's mean and mean
  power are distance over time, and the typed grip width is gone from the profile and the
  tracker. See docs/camera-tracking-notes.md, "Build 578 beside OVR, the first squat".
- Build **578** was the newest build on 2026-09-30 (evening), cut from set 11: the two 3D-pose
  rulers are one vote in `reconcileScaleEstimates`, the blend is inverse-variance weighted, and
  the 3D-pose uncertainties are set from seven sensor-paired benches (0.2). See
  docs/camera-tracking-notes.md, "Build 577 beside OVR, set 11".
- Build **577** was the previous build, cut 2026-09-30 from set 10: a rep's peak bounded
  by its own mean (`MAX_PEAK_TO_MEAN_RATIO`), the set's peak as the reps' average (the sensor's
  definition), both counted in `trace.repPeaksFlooredToMean` / `repPeaksCappedToMeanRatio`.
  See docs/camera-tracking-notes.md, "Build 577".
- **Set 10 on build 576 landed on the OVR sensor** (10 reps, 0.80 against 0.78 m/s, range of
  motion within 3%): docs/camera-tracking-notes.md, "Build 576 beside OVR, set 10". Ground
  truth and fixture only; nothing waiting on an upload from it.
- Build **576** was the newest build earlier on 2026-09-30, cut from set 9: the movement axis is
  gravity (`reconcileMovementAxis` reads CoreMotion's `cameraRollDeg`; `axisSource: "gravity"`),
  the grip's axis recorded beside it, and set 9 as ground truth. See
  docs/camera-tracking-notes.md, "Build 575 beside OVR, set 9".
- Build **575** was the previous build, cut 2026-09-29 night from set 8: the grip axis
  held against the image vertical (`reconcileMovementAxis`, `axisSource: "vertical_over_grip"`,
  `gripAxisFromVerticalDeg`), the replay harness no longer rotating a stored trace twice
  (`STORED_TRACE_ALONG_AXIS`), and set 8 as ground truth. See docs/camera-tracking-notes.md,
  "Build 574 beside OVR, set 8".
- Build **574** was the previous build, cut 2026-09-29 night from #188: the depth ruler as a zeroed candidate
  (`source: "depth"`, `DEPTH_RULER_BIAS` 0.9 from sets 5, 6 and 7), body rulers blended when
  nothing anchored is present, the travel margin keyed by lift (a press at 0.75cm), set 7 as
  ground truth, and the head-on toast moved into `trackingDiagnostics.cameraView`. See
  docs/camera-tracking-notes.md, "Build 573 beside OVR, set 7" and "Build 574".
- Build **573** was the previous build, cut 2026-09-29 night from #187: the depth
  ruler recorded (`body3DRuler.depthRulerScale`, `frameWidth`, `frameHeight`) and sets 5 and
  6 as ground truth. See docs/camera-tracking-notes.md, "Build 572 beside OVR, set 6".
- Build **572** was the previous build, cut 2026-09-29 night from #186: the set 5
  segmentation rules (`isImplausiblyFast`, `splitMergedPhases`, count-informed isolation) and
  a 400-held set never given up on. See docs/camera-tracking-notes.md, "Build 571 beside OVR,
  set 5".
- Build **571** was the previous build, cut 2026-09-29 night from #185: a 400 from the
  server holds a queued set for a week instead of deleting it, the lone-hand carry by the recent
  half-span (`carryHalfSpan`), and the per-point witness tag (`PathTracePoint.s`). The schema
  cap fix in the same PR is server-side and shipped on Render. See docs/camera-tracking-notes.md,
  "Build 569: the set that was counted right and never saved".
- Build **569** was the previous build, cut 2026-09-29 night from #184: the 3D ruler's
  in-plane method (camera-space joints from the plugin, `body3DRuler.method`), the
  longest-projection fallback demoted below the shoulder ruler, the grip as a plausibility
  yardstick, and the count-trim rule for the settle after the un-rack. See
  docs/camera-tracking-notes.md, "Build 566 beside OVR".
- Build **566** was the previous build, cut 2026-09-29 evening from #183: the camera
  audit (neutral copy on every tracker, fallback rulers for jump, kettlebell and med ball, no
  take thrown away), the 3D ruler taking the median across bones with every bone recorded
  (`calibration.body3DRuler`), the edge-under-movement-floor rack rule, the plate size cap at
  2.0 grips, and 120fps ranked first again with a binned 4:3 middle step. See
  docs/camera-tracking-notes.md, "Build 564 beside OVR".
- Build **564** was the previous build, cut 2026-09-29 from #182: the 3D skeleton as a
  scale ruler (`body-3d-ruler.ts`, `body_3d`, corrected by the athlete's height when Vision
  scaled to a reference stature), and the plate detector shown the whole frame on every other
  unlocked search (`fullFrameSearches`). See docs/camera-tracking-notes.md, "Rulers the camera
  finds by itself".
- Build **562** was the previous build, cut 2026-09-29 from the oblique bench against OVR:
  the 4:3 frame ranked above 120fps (shape before rate, `applyHighestFrameRate`), the athlete's
  rep count choosing among the segmenter's candidate gates (`expectedReps`), the isolated-run
  rack-move rule, and the scale-suspect banner gone from the athlete's screen (Rule #1).
- Build **560** was the previous build, cut 2026-09-29 from the Rule #3 reversal and the
  file-backed save queue: the 3D pose and hand pose back on for every tracker as STRIDES
  (`AvFrameContext(body3DStride:handPoseStride:)`, never off), live frames scaled to 1280 before
  Vision (`AvLiveFrameScaler`), the detector re-searching every third frame while unlocked, and
  a queued save's body written to a file on the phone so the 5MB localStorage quota can never
  trim it again (`pending-log-files.ts`).
- Build **558** was the previous build, cut 2026-09-28 evening (#177): the height and
  shoulder rulers are averaged when they are the only rulers (fitted on three OVR sets), hand
  pose off for the bar tracker, replayable traces (`PathTracePoint.c`, movement axis, scale
  correction), one-rep jump chips. 557 was cancelled before upload on Scott's instruction.
- Build **556** was the previous build, cut from `7870358c` on 2026-09-28 (#174): the
  shoulders carry the bar on bar-on-back lifts, the box is a scale ruler, takeoff velocity on
  every jump rep, the unmount re-queue only when dirty.
- Build **555** was the previous build, cut from `711d65d1` on 2026-09-28 (#172): the
  box-landing gate needs a corroborated box top, hand pose off for jumps, the debug console
  survives a force close.
- Build **554** was the previous build, cut from `32087376` on 2026-09-28 (#169). It
  carries the equipment's vote on bar position, the CoreMotion camera tilt, the torso-stillness
  fix, the plate size gate, the jump gravity correction, the best-effort jump (Rule #1), the
  box-contact rule, the 409 catch-up after a lost response, the 403 queue rule, and the 3D pose
  opt-out for bar and jump. See docs/camera-tracking-notes.md, "Build 553 on the phone".
- Build **553** (`48505970`, #167 + #168): the 720p upload copy encoded during the recording, the
  sensor-fitted concentric window, the jump-decision and live-fallback diagnostics.
- Build **611** was cut 2026-10-05 from `ed3f57c9`, the first sandbox purchase run (610 was a
  verify_build run). Basic on TestFlight showed "Couldn't complete that purchase, try again" with
  nothing in the debug console. Two fixes: every StoreKit step logs to the debug console
  (`logDebug("IAP", ...)` in `client/src/lib/apple-iap.ts`: request, transaction, the server's
  verify status and message, finish, restore count) and the upgrade page's toast carries the
  server's sentence; and `verifyAppleTransaction` recognises every product sold at Apple
  (`KNOWN_APPLE_PRODUCT_IDS`), where it had asked `tierForAppleProductId` alone and so refused
  All Classes and Coaches Corner with a 502 after Apple took the money. Also carries the queue:
  the All Classes add-on, the builder's pricing notice, the card fix, and the coach plan band
  following the plan onto the Stripe subscription (`syncCoachSubscriptionBand` in
  `server/billing.ts`, up prorates, down waits for the next invoice).
- **The first sandbox purchase on 611 read, off the debug console:** `server verify refused
  ...basic_v2: 422 No subscription found for this account.` Apple had confirmed the purchase and
  `applyAppleIapVerification` updated a `subscriptions` row the athlete never had (the row is
  only created by `createTrialSubscription`, which a Free Agent who never trialled never meets).
  Behind it a second gap: the Apple and Google Play paths wrote the subscriptions row only, and
  the entitlements read `users.freeAgentTier` (`hasAthletePaidForAiAccess`), which the Stripe
  webhook has written since that bug was found there and the store paths never did. Both fixed
  server-side (`upsertSubscriptionByUserId`; `updateFreeAgentBilling({ freeAgentTier })` on
  verify and on an Apple renewal), proven by `server/apple-iap-grant.itest.ts`, shipped on
  Render, no build needed. Note for the audit: with `BILLING_LIVE` off, `cameraAccessFor`
  answers false for EVERY Free Agent except the comped demo address, whatever they hold.
- Build **612** was cut 2026-10-05 from `18c033c9`: the two AI tiers on their `_v3` product ids,
  all three tiers in one Apple subscription group. On it every tier bought, swapped and recorded
  in sandbox.
- Build **613** was cut 2026-10-05 from the end of that run, three things the console showed:
  a StoreKit transaction replayed at cold start before the session was known met a 401 and is
  now HELD and re-sent after sign-in (`flushAppleIapTransactionsHeldForSignIn`, called from
  App.tsx); a downgrade comes back from Apple as the CURRENT product (a downgrade waits for the
  renewal) and the toast now says so instead of "You're upgraded" (`TierPurchaseResult.deferred`);
  and the upgrade screen marks the current plan (`freeAgentTier` on `/api/athlete/entitlements`).
  Also, server-side: **THE TWO DEMO ACCOUNTS ARE ALWAYS SOLD TO** for All Classes and Coaches
  Corner (`DEMO_ACCOUNTS_ALWAYS_SOLD_TO` in routes.ts; Scott: "lock the classes and the coaches
  corner for both free agent and the coach"). Beta and enforcement-off comp every add-on for
  every account, so these two could never show the wall or be bought in sandbox; now they answer
  from the purchase record alone and nothing else. `coach@forge.app` left
  `COMPED_COACHES_CORNER_COACHES` (now empty). The Free Agent's camera comp stays for App Review.
  `server/demo-accounts-are-sold-to.itest.ts` proves both.
- **BUILD 643'S CONSOLE PROVED ALL CLASSES AND EXPOSED FOUR ZOMBIE TRANSACTIONS** (2026-10-08).
  Scott: "i only did sandbox for the free agent profile, how do we know it worked". Off his
  console: `purchase requested: ...addon.all_classes_v1` -> `StoreKit transaction ... verifying`
  -> `server recorded ...all_classes_v1, finishing with StoreKit`, and the Classes page opened
  with every chapter. The 613 hold-until-sign-in also worked on its first real cold start:
  `signed in, re-sending 6 held transaction(s)`. **But four of the six were refused 502 "Apple
  In-App Purchase isn't set up yet"** -- sandbox transactions for `ai_coach_v2` and
  `ai_coach_video_v2`, the gravestone ids recreated as `_v3` on 10-05. The server did not know
  them, so it refused; the app never finishes a refused transaction (the right rule for a real
  purchase the server does not know yet, build 611's bug); so StoreKit replayed them at every
  launch, forever, and the message blamed configuration. Three fixes, each its own thing:
  `RETIRED_APPLE_PRODUCT_IDS` in `shared/free-agent-tiers.ts` names the gravestones as data;
  `verifyAppleTransaction` returns a REASON instead of null and `appleVerifyRefusal` maps it --
  502 is now reserved for the verifier being unconfigured, an unknown product is 422 and stays
  unfinished, a retired product is **410 with `retired: true`**; and the phone finishes a
  transaction ONLY on that 410 (`verifyAndFinishOnce`), with nothing granted, so it never comes
  back. `apple-product-ids.test.ts` pins the list, the statuses and that 410 is the one branch
  that finishes. Client half needs a build; server half ships on Render.
- **A PRODUCTION SERVER STILL VERIFIES A SANDBOX PURCHASE, OR APP REVIEW FAILS** (2026-10-08).
  Found writing the launch-day instructions. Apple's `SignedDataVerifier` is bound to ONE
  environment and throws `INVALID_ENVIRONMENT` for a payload signed in the other, and
  `getVerifier` built exactly one from `APPLE_IAP_ENVIRONMENT`. So the moment Render was
  switched to `production`, every sandbox-signed purchase would have been refused -- and App
  Review tests in-app purchases in the SANDBOX, as does every TestFlight tester and every
  sandbox Apple ID. The reviewer would have paid at the sheet and been told the purchase could
  not be verified. Apple's own guidance is production first, sandbox on a mismatch, and that is
  `verifyWithFallback` now: one verifier per environment, built lazily, the configured one
  tried first, sandbox only on `INVALID_ENVIRONMENT` (a bad signature is never retried), and a
  notification's nested transaction decoded by the verifier that accepted the outer payload.
  The grant records the environment Apple stamped, so a sandbox purchase on a production server
  is distinguishable forever, and a `console.warn` names each one. While configured for
  sandbox nothing changes (the production verifier needs `APPLE_APP_APPLE_ID` and is not
  tried). `apple-verifier-falls-back-to-sandbox.test.ts` fakes the library's verifier with the
  same constructor contract and exception and drives both paths through every configuration.
  **THE FOUR RENDER VARIABLES FOR LAUNCH DAY ARE FOUR, NOT THREE:** `APPLE_APP_APPLE_ID` (the
  numeric Apple ID on the app's App Information page; the production verifier refuses to
  construct without it, legibly, in the log), `APPLE_IAP_ENVIRONMENT=production`,
  `APPLE_IAP_LIVE=true`, `BILLING_LIVE=true`. Set the first one any time; it is inert in sandbox.
  Server-side: ships on Render, no build.
- Build **614** was cut 2026-10-05 right after 613, from the locked demo Free Agent's screen:
  the All Classes card read "Free while Forge is in beta" with nothing to tap, because it gated
  the PHONE on `BILLING_LIVE` too. Both rails now follow their own switch, the split the tier
  cards already had: the store sheet opens on `APPLE_IAP_LIVE` / `GOOGLE_PLAY_BILLING_LIVE`,
  the web checkout on `BILLING_LIVE`. The Coaches Corner upsell card on `/coach/coaches-corner`
  had only the web checkout (refused from a native platform) and now buys through StoreKit on
  iOS like the coach billing page does.
- Build **617** was cut 2026-10-05 from `ed540193`, from the four lifts filmed beside the OVR on
  2026-10-04 (docs/camera-tracking-notes.md, "Four lifts beside OVR, 2026-10-04"): scale
  candidates carry `uncertainty` and `weightPct` so the 8% low range of motion on both barbell
  lifts can be attributed to a ruler (`reconcileScaleEstimates` returns the per-voter weights;
  the report prints them -- server-side half ships on Render), the box jump no longer tells the
  athlete "Did not clear the box" (Rule #1: a performance claim from a number 28% low), and a
  unilateral prescription reads "3 × 5 each side" (`shared/prescription-laterality.ts`).
  **NO correction constant was applied**, and the evidence says not to: range of motion, the
  whole RDL and the box jump all read LOW, so "calibrate these numbers down" would make three
  of the four comparisons worse. Calibration work: uploaded on commit.
  Also build **616** was the All Classes / Coaches Corner sandbox build.
- Build **619** was cut 2026-10-05 from `d3a6e205`. It clears the whole queue AND fixes a
  regression 618 shipped.
  **THE 3D POSE WAS SWITCHED OFF IN 618, BY ACCIDENT, BY THE CHANGE MEANT TO MAKE IT CHEAP.**
  The phase offset that stops the 3D pose and the hand pose sharing a frame was `1`, and on the
  live path `strideIndex = thisFrameIndex * sampleEveryNthFrame`, so with the sample stride of 4
  it only ever takes multiples of 4 and `4k % 120 == 1` has no solution. Measured off the
  2026-10-05 export: every capture before 618 carried 20-36 3D frames, both 618 takes carried
  **0**, and with them went the body_3d ruler, the depth ruler and the 3D ankle ruler that same
  build existed to test. The offset is now derived from the sample stride (the first multiple
  that is not also a hand-pose frame), and
  `expensive-sensors-never-collide.test.ts` proves REACHABILITY -- the old test passed
  throughout, because a gate that never fires collides with nothing.
  Also in 619: **the gravity ruler stands down on a box set** (it models a jump that lands where
  it took off; the 618 box jump's box ruler had five clean reps and put the scale at 0.636 of
  truth -- net rises of 38.1/37.2/39.6/39.3/38.8cm onto a 61cm box -- and was overruled), the
  **Rule #5 audit** of all eight trackers (the kettlebell and swing live paths ran no object
  detection at all; six trackers ran hand pose on EVERY frame by omission; the swing tracker had
  one scale ruler), **`rotation3D`** (the native 2D landmarks carry `z: 0`, so hip-shoulder
  separation has been exactly 0 or 180 degrees on every iPhone frame -- recorded as a peer, not
  substituted), and the **accuracy batch** from the 10-04 telemetry: `minDetectionConfidence`
  0.4 -> 0.25 (the squat had 90 of 130 candidates refused by that floor), the static-decoy rule
  (a rack does not move and a barbell does), the source-agreement gap read at last, and
  scale-drift-per-rep. Calibration work: uploaded on commit.
- **THE CoreML MODEL WAS UNDERTRAINED AND IS RETRAINED AS OF 2026-10-09. HISTORY KEPT BECAUSE
  THE SYMPTOM IS QUOTED ALL OVER THIS FILE.** All eight classes existed and the mapping was
  right, but it was trained on 43 labelled boxes across 41 images -- med_ball 10, plate 12,
  kettlebell 12, **barbell 3**, dumbbell 1. That is why the barbell class never produced a single
  detection on any take (`candidatesSeenOfClass: 0` on both barbell lifts, across 60 full-frame
  searches), why the secondary witness never held a lock, and why `plateScaleIfAdmitted` was
  1.9-4.7x too small on every sensor-paired take. **Do not reason from those numbers as the
  current state** -- see the 2026-10-09 retrain entry below for what shipped and what is still
  unproven.
- Build **620** was cut 2026-10-05 from `660b025d`, off Scott's debug console, and it is the one
  to film on. **EVERY FINISHED CAMERA SET WAS RE-UPLOADING EVERY EARLIER SET'S SKELETON
  FRAMES.** From one session's console: `sending 10472KB (traces 10362KB)` ok in 7712ms, then
  `11961KB` ok in 10228ms, then `13340KB` ok in 10512ms, then `13383KB` FAILED 409, plus two
  `NetworkError: Can't reach Forge`. Beside them, from the keystroke path that had omitted since
  it was written: `sending 118KB (traces 0KB)` ok in 2460ms. The payload grew all session because
  `autosaveNow` -- the path a finished camera set takes -- sent the whole day in full. A 13MB
  upload from a phone is a payload problem, not a network one, and it is where that night's Back
  Squat and med ball throw went. `autosaveNow` now omits the captures the server has CONFIRMED
  and sends the new one in full; the safety is `capturePersistedRef`, which a set joins only
  inside `if (synced)`, so the set just filmed is never omitted. Keys are omitted, never nulled
  (the server reads an absent key as "keep what you have" and a null as "clear it").
  **AND EVERY QUEUE SKIP NOW SAYS WHY.** The same console showed `flush: 1 queued day(s)` six
  times and not one `flush ok`, `flush retry`, `flush HELD` or `flush DROPPED` after any of them.
  Three bare `continue`s did it -- another account's entry, a day the open workout screen has
  claimed, and a held entry on its slow clock -- each legitimate, each indistinguishable from the
  others and from a crash. All three name themselves now and the held one says how long until its
  next retry. Calibration work: uploaded on commit.
- Build **621** was cut 2026-10-05 from the four lifts filmed on 620 beside the OVR
  (docs/camera-tracking-notes.md, "Four lifts beside OVR, build 620, 2026-10-05"). Two fixes, each
  measured against the sensor:
  **THE ROMANIAN DEADLIFT WAS CLASSIFIED AS A STANDING LIFT.** It is the textbook hip hinge, and
  `bent_over` (2026-10-02) got the eleven rows and Good Morning and not the hinge. Its height
  ruler read 16% below the scale the sensor requires while carrying 44.4% of the blend weight;
  dropping it takes the RDL from **-7.0% to 0.0%** of the OVR, and the Back Squat -- a standing
  lift, which keeps its ruler -- is untouched (dropping the squat's reads 25% HIGH, which is the
  control). The 10-02 note's "it starts and finishes upright so the median carries it" argument
  was wrong for a hinge for a reason it missed: `calibrateFromFrames` corrects one-sided
  COMPRESSION, and a hinge rotates the torso OUT OF PLANE, lengthening the apparent nose-to-ankle
  span. A conventional deadlift stays standing on purpose.
  **A 61CM BOX JUMP REPORTED 238.4CM.** Its seven reps were
  `[70.6, 71.5, 2.4, 71.7, 70.3, 67.5, 265.5]` -- five inside 1.6cm of each other (the box ruler
  working), plus two measured from a baseline that had walked off, each following a
  `baseline_reanchored` event. **Both were already flagged** by `outlierAgainstSet`;
  `bestJumpHeightCm` was a bare `Math.max` over every rep and did not read the flag, so the set's
  headline number was the worst rep it had. `repsForSetBest` now prefers the unflagged reps and
  the set reads **61.1cm against the 61cm box**; it falls back to every rep when every rep is
  flagged, so nothing is withheld (Rule #1) and every rep keeps its row and its flag. Same shape
  as build 577's `MAX_PEAK_TO_MEAN_RATIO` for the bar; the next place to look for it is any other
  set-level `Math.max` over reps.
  **NOT changed, and the notes say why at length:** the `shoulder_width` ruler is the highest
  candidate on 19 of 19 captures (median 1.29x) and the cause is measurable --
  `BIACROMIAL_HEIGHT_FRACTION` is 0.23, the anatomical breadth, but the span it divides is
  between Vision's shoulder LANDMARKS, which the 3D skeleton puts at 0.1934 of stature. Refitting
  it takes the RDL from -7.0% to -13.8%, because that bias was COMPENSATING for the hinge bug
  above. It is refittable only once a standing lift is read against the sensor with the hinge fix
  in -- the thing to look for in the next export.
  Also confirmed working on the phone from this export: the 3D pose is back (24/17/25 frames
  against 618's 0), the 13MB autosave is fixed (134KB per save after the first), and the barbell
  detector now finds its object on 124/51/16 frames where 10-04 had 18 of 840. Calibration work:
  uploaded on commit.
- Build **622** was cut 2026-10-06 from the three lifts filmed on 621 beside the OVR
  (docs/camera-tracking-notes.md, "Three lifts beside OVR, build 621, 2026-10-06").
  **THE UN-RACK WAS COUNTING AS REP 1 ON A BENCH, AND IT COST 15.7% OF THE SET MEAN.** The
  bench's range of motion was the best this pipeline has produced -- 37.4cm against the sensor's
  37.1, +0.9% -- and its mean read 0.81 against 0.70. None of that was scale: the segmenter
  returned TWELVE reps for a ten-rep set, and reps 1-3 were the bar coming off the hooks, the
  settle and the hold. `repConsistency` flagged the settle (20.1cm against a 39.2 median) and
  could NOT flag the un-rack, whose 44.4cm is perfectly ordinary -- it is impossible only in
  SPEED, 2.48 m/s against a set median of 0.70. The count-trim's oddness score weighed amplitude,
  the whole window and the ECCENTRIC's speed, never the concentric's own, so the un-rack looked
  like a rep to every term that was scored. `concSpeed` is now a fourth log-ratio term, and
  `MAX_COUNT_TRIM_PER_EDGE` goes 2 -> 4 behind it. Bench reads ten reps and 0.73 (+4.3%).
  **The cap alone is wrong and a sensor-paired take proved it:** at 4 without the speed term it
  takes set 10 from ten reps to nine, because the scorer cannot separate that set's real last
  press from this set's un-rack (oddness 1.34/1.61 against 1.39/1.61). It also closes
  `bench-rerack-is-not-a-rep.test.ts`, `it.fails` since build 575, whose own note said the day it
  drops the re-rack it gets rewritten as a plain assertion -- that re-rack is a speed outlier too.
  **Rule #1 proved, not asserted:** the trim loop stops AT the athlete's own count and cannot go
  under it, and `count-trim-never-empties-a-set.test.ts` replays all 20 corpus captures and
  asserts each still produces numbers. Five return fewer reps than logged; all five fail
  identically with this change reverted, so they are the segmenter, not the trim, and are pinned
  as a list that shrinks.
  **NO correction constant, third pairing running, and this time the sweep proves it:** every
  bias variant is worse on rms and the larger ones blow the squat to +28% by flipping which
  agreement cluster wins. **And the blend beats every ruler it is built from** -- median absolute
  error 7.0% against 13-17% for each voter, the first direct evidence that inverse-variance
  weighting is earning its keep. **This also CORRECTS the 10-05 note:** `shoulder_width` looked
  1.29x high against the other candidates, but against the SENSOR it is the least biased of the
  four (+5.5% median). The other rulers were low, not the shoulder high. Not refitting it on
  10-05 was the right call for the wrong reason. Calibration work: uploaded on commit.
- Build **623** was cut 2026-10-06 right after 622, from Scott reading the comparison:
  **THE BARBELL SHOULDER PRESS WAS MAPPED `seated` AND IS STANDING.** Scott: "Make barbell
  shoulder press standing, I am doing it standing, a barbell seated shoulder press is something
  different." Not cosmetic: `postureAllowsHeightCalibration` is false for seated, so every
  Barbell Shoulder Press ever filmed was denied its height ruler and scaled on the shoulder and
  3D rulers alone -- the exact candidate list the 10-06 take carried when it read range of
  motion +15.6%. The library's own instructions said "Seated, bar at collarbone", so the app was
  telling him to sit down for a lift he does standing; that text and the camera profile's framing
  note are fixed with it. **Same class as the RDL hinge, opposite direction** -- there a ruler
  was wrongly PRESENT (-7.0%), here wrongly ABSENT.
  **AND THE FRAMES NOW SAY WHAT POSTURE THEY SAW.** Two posture mislabels in two days, each
  costing a ruler, neither visible in any export, because posture has only ever been read off
  the exercise NAME. `measurePostureFromFrames` records `calibration.measuredPosture` beside
  `calibration.posture`: `torsoFromVerticalDeg` (near 0 upright, approaching 90 on a hinge --
  would have caught the RDL) and `heightToShoulderRatio` (separates SEATED from STANDING, which
  the angle cannot since both are upright -- would have caught the shoulder press). **It
  measures and overrides nothing**: one mislabelled take is not evidence enough to let the
  frames outvote the library, and a posture that flipped mid-pipeline would move every ruler
  under it at once. Both are angles or ratios, so neither needs a scale -- the point, since they
  must be readable on a take whose ruler is in question. Declared in
  `trackingDiagnosticsSchema` (zod strips undeclared fields silently; this has bitten twice) and
  the export selects the whole column, so they arrive with the build and need no Render deploy.
  Also ruled out, which saved chasing it: **the row's -18.6% is not a projection error.** Per
  rep, across-axis travel is 0.6-4.7cm against 41-60cm along it, so the full 2D path magnitude
  would raise the set's range of motion by 1.3%, not 19%. It is a genuine scale error with every
  ruler low (-13.0%, -36.3%, -45.2%) and NO mechanism is proposed, because one paired take
  against 31.9/56.0/51.3 from an earlier session is not enough to fit to. Next to film.
  Calibration work: uploaded on commit.
- Build **625** was cut 2026-10-06 from Scott's 623 console (run 624, `d619c07d`, was a
  verify_build; the beta went out as run/build **625** from `0daa3e6e`), and it is a SAVE-PATH
  build, not a calibration one. **This is the build that landed on the phone**; the posture sweep
  is in 626 behind it. Scott: "it rejected my video, which is a direct fucking violation of rule 1."
  The videos were in fact fine -- every set that reached the server carries `hasVideo: true`, so
  the video retry queue did its job -- but a SET did not reach the server, and he found that out
  by reading a debug console, which is the part that is indefensible. Two real bugs behind it,
  and the 620 logging did not cause either: it made both visible, which is the only reason they
  were found.
  **A CAPTURE COULD BE MARKED SERVER-HELD BY A SAVE THAT NEVER CARRIED IT.** `capturePersistedRef`
  decides what later saves may OMIT (620), and it was filled inside `if (synced)` from
  `itemsRef.current` -- the state when the RESPONSE lands, not what the REQUEST held. So: a
  payload is built while set 3 has no capture; set 3's analysis finishes and lands in state; the
  save succeeds and the loop marks set 3 persisted; every later save omits it and its frames are
  never sent. Silent and permanent. This file recorded `if (synced)` as the safety and it is
  necessary, not sufficient. Fixed by recording the keys WHERE OMISSION IS DECIDED, inside
  `buildLogPayload`, into a `WeakMap` keyed by the payload object -- which `onSuccess` already
  receives as the mutation's variables, so it needed no new plumbing. A payload with no record
  (a replay off the queue) marks nothing, which costs a re-send and cannot lose anything.
  **AND THE SCREEN THAT LOCKS OUT THE GLOBAL FLUSH COULD NOT RESCUE ITS OWN DAY.** The workout
  screen claims its `dayKey`, so `flushPendingLogs` skips it ("the open workout screen has
  claimed this day"). While that screen is open its own listeners are therefore the ONLY thing
  that can replay a queued save -- and they were `online` alone, the one trigger
  `startOfflineLogSync` documents at length as insufficient. A request that dies with
  `TypeError: Load failed` never went offline, so no `online` event follows. On 2026-10-06 a
  1510KB save failed exactly that way, queued, and every flush after it logged SKIPPED. The
  resolver now listens on the same three signals the global flush does (`online`,
  `networkStatusChange`, `resume`) and removes all three on unmount.
  `a-capture-is-never-marked-sent-unless-it-was.test.ts` pins both; mutation-testing each back to
  the old shape turns four of its seven cases red.
  **The lesson worth keeping: a guard stated as "X happens only inside `if (synced)`" is about
  TIMING, not CONTENT.** Both bugs were a correct-looking guard that answered the wrong
  question -- was the save successful, rather than did this save contain this thing.
- Build **626** carries the posture sweep (2026-10-06): all 413 library exercises run through
  `postureForExercise`, and **twenty-two were resolving to the default, "standing", while being
  done face-down on a bench, folded into a plank, hinged at the hip or hanging** (Seal Row, Spider
  Curl, Frog Pump, Renegade Row, Stir the Pot, McGill Curl-Up, Machine Row, Pec Deck, Bent-Over
  Rear Delt Raise, Cable Pull-Through, Jefferson Curl, both Kickbacks, the two deadlift-to-row
  combinations, Toes-to-Bar, Nordic Curl, Adductor Rock Back, Dead Hang). Each offered the height
  ruler a stature span measured across a torso that is not upright -- the Romanian deadlift bug
  of 2026-10-05, which cost 7%. **NO constant moved**: these are labels, and the ten sensor-paired
  lifts resolve exactly as before (`the-posture-sweep-2026-10-06.test.ts` pins both halves).
- **ONE CODE PATH, PER-LIFT VALUES: a constant fitted on the squat MOVES the bench.** Asked
  directly by Scott 2026-10-06 and worth keeping at hand. Bench, squat, row and press are all the
  SAME tracker (the bar tracker). Only six things are looked up per exercise -- `postureForExercise`
  (whether the height ruler may vote), `romBucketForExercise`, `TRAVEL_ONSET_MARGIN_BY_ROM_KIND_M`,
  `firstMoveForExercise`, the film guidance, and the `movementProfiles` DB row. **Everything else
  is shared**: `reconcileScaleEstimates` and all eight ruler uncertainties, `HEIGHT_RULER_UNCERTAINTY`,
  `BIACROMIAL_HEIGHT_FRACTION`, the count-trim scorer, `MAX_COUNT_TRIM_PER_EDGE`,
  `MAX_PEAK_TO_MEAN_RATIO`, `DRIVE_ONSET_FRACTION`, the plausibility gates and the segmenter. So
  the only safe way to make a lift its own is to make the thing that differs a LOOKUP, not a
  constant -- posture is the model: the hinge fix took the RDL from -7.0% to 0.0% and left the Back
  Squat bit-identical. Any constant fitted on one lift is checked against the others before it
  ships, as the 10-06 `concSpeed` term was. See docs/camera-tracking-notes.md, "The posture sweep".
- **ONLY 54 OF THE 413 LIBRARY EXERCISES CAN BE FILMED, AND THE LIST ALREADY EXISTS.** Corrected
  2026-10-06 the same day, after this file briefly said every exercise was filmable -- it is not,
  and the reason is video storage. Scott: "we don't need to film clamshells or bicep curls, tricep
  extensions for example, we don't need that video storage."
  `CANONICAL_VIDEO_ELIGIBLE_NAMES` in `server/seed.ts` is the set: 22 strength lifts (the canonical
  version of each main-lift pattern only -- Bench Press but not Board/Spoto/Larsen Press), all 24
  Olympic lifts (each a distinct skill, not a variant) and 8 plyometrics. Everything else is
  backfilled `exercises.videoEligible = false`, the coach's toggle is not drawn for it, and
  `resolveVideoCheckEnabled` in `storage.ts` refuses to turn video on for it whatever the client
  sent -- so the gate is real on both sides. **`VideoTrackingToggle` itself excludes nothing**,
  which is what made the wrong claim look true; the gate is the column, not the control.
  Nullable on purpose: null and true both read as eligible and only an explicit false restricts,
  so the backfill can never silently re-restrict one an admin flipped back on. Storage cost scales
  with how many DISTINCT exercises are eligible, not with library size.
  Skill drills have their own eligibility, by skillType rather than by name
  (`MECHANICS_ELIGIBLE_SKILL_TYPES`, `SPRINT_TIMING_ELIGIBLE_SKILL_TYPES` plus twelve named
  footwork drills); sprint and mechanics are in the SKILL library and are not among the 413.
  `every-filmable-lift-is-profiled.test.ts` pins the 54 and asserts each has a posture, a ROM
  bucket, a first move and film guidance, so a lift added to the list cannot land on the DEFAULTS
  unnoticed. **One known gap, recorded not filled: Hip Thrust has no ROM bucket** and so uses
  `DEFAULT_MIN_ROM_FRACTION`; nobody has filmed one beside the sensor.
  **AND THE POSTURE SWEEP ABOVE TOUCHED NOTHING FILMABLE** -- none of its twenty-two exercises is
  on this list, so it is a correctness fix against the day one of them becomes eligible, not a
  change to any number anyone can produce today.
- **ONE SET OF NUMBERS PER FILMABLE THING: 270 records** (54 exercises + 216 skill drills),
  `shared/camera-tunables-by-lift.ts`, 2026-10-06. Scott: "every single thing that can be filmed
  needs its own system, because again, if we're testing let's say a 40 yard dash, it shouldn't
  change any bench press numbers" / "Don't change the numbers that are already there, just make
  sure they are their own separate individual numbers" / "So copy and paste."
  Twelve constants are now per-lift -- the rep gate (min/max ROM fraction, travel onset), the
  headline numbers (`maxPeakToMeanRatio`, `driveOnsetFraction`, deviation ceiling), segmentation
  (`maxCountTrimPerEdge`, `minCountTrimOddness`) and four ruler uncertainties.
  `cameraTunablesFor(name, romBucket)` returns a FRESH record every call plus a `sources` map
  saying whether each number is shared, from the ROM bucket, or FITTED on this lift;
  `summarizeTrackedSet` reads all twelve off it and the bar dialog resolves it once per take.
  **NOTHING MOVED**, proved three ways: `camera-tunables-are-a-copy.test.ts` pins every value
  against the constant it was copied from (those are now EXPORTED from `bar-tracking.ts` for that
  purpose -- change one, change both, like the Swift arbiter); the OVR fixtures and the 20-capture
  replay corpus are green and unchanged; and `every-filmable-thing-has-its-own-numbers.test.ts`
  resolves all 270, asserts no two share a record, and scribbles on one to prove the other 269 are
  untouched -- with Scott's example as a named assertion.
  **THE GATES ARE SPLIT TOO** (Scott, same day, overruling the first version: "Split those too,
  every single thing should be the same but separate, if we change the gate on med ball throws it
  might change the gate on a golf swing and yes they are similar but very different"). He is right
  and the argument for leaving them shared was wrong: a gate is only "physics" once you have fixed
  WHICH movement it is about -- 3 m/s is impossible for a bar and ordinary for a thrown med ball.
  Eleven more fields, copied from each tracker's own constant via `GATES_BY_TRACKER`
  (`maxPlausibleSpeedMps` bar 3 / kb 8 / golf and bat 15 / mechanics 20 / med ball 25, the accel
  and velocity-change gates, `minTrackingConfidence`, both occlusion windows, and overwatch's four
  yardstick gates). `robustPeakSpeed`, `plausibleMean` and `rejectImplausibleAccelerationSpikes`
  take their gate as a defaulted parameter.
  **THE ARBITER IS PLUMBED (2026-10-06).** `AvTrackerArbiter.Tunables` + `static var active`,
  reset from `arbiterTunables` on EVERY capture at both native entry points (live and from a
  file), sent by the bar dialog at Record and at Stop. The `static let`s stay as the defaults and
  as what `tracker-arbiter.test.ts` pins against the TypeScript constants, so the two cannot drift
  on the value they share; an absent or non-positive value falls back to the DEFAULT, never to the
  last take (a stale static would be exactly the leak this exists to stop, and invisible).
  `the-arbiter-reads-this-lifts-numbers.test.ts` is the ratchet and was mutation-tested in both
  directions. Native change: needs `verify_build`.
  **VERIFIED SEPARATE ON 2026-10-16, AND THE WORD "SEPARATE" NEEDS ITS LIMITS SAID OUT LOUD.**
  Scott: "make sure each camera is actually separate." The 270 fresh records, the twelve lift
  numbers and the eleven per-tracker gates are real and the tests hold (38 cases). But
  `FITTED_OVERRIDES` is EMPTY, so every record holds the same values today -- the registry lets a
  bench-only fit stay bench-only; it is not evidence the bench was calibrated apart from the
  squat. And seven constants are STILL SHARED by design and read straight off their modules
  (`BIACROMIAL_HEIGHT_FRACTION`, `BIACROMIAL_TOLERANCE_FRACTION`, `MAX_SCALE_AGREEMENT_TOLERANCE`,
  the three `BODY_3D_*_UNCERTAINTY` values, `COREML_BOX_LONG_EDGE_UNCERTAINTY`,
  `EDGE_OVERSIZED_AMPLITUDE_RATIO`); each has its reason in docs/camera-tracking-notes.md, "State
  of the per-lift registry, verified 2026-10-16". **The one to watch is
  `BODY_3D_CORRECTED_UNCERTAINTY` (0.2)**: fitted on seven paired benches on 2026-09-30, before
  the registry existed, and shared -- by this file's own test it belongs in the registry the way
  `maxShoulderSpanSpread` was moved there (`12eb33ac`, 2026-10-08). Next candidate to move; not
  moved on a filming morning. The three 2026-10-08 commits that had no note (`12eb33ac`,
  `894849c8`, `45bd0815`) are written up in the same section.

  **AND THE 2026-10-20 PROVENANCE AUDIT ANSWERED "HOW MANY LEAK" WITH A NUMBER: SEVEN, SIX OF THEM
  A BENCH.** Scott, on the 10-19 RDL comparison: "Why did you ship pendlay rows? We are only
  testing squat, box jumps, and rdls, you don't have data to ship to pendlay." Then: "I want
  everything separate, everything needs its own place."
  **Nothing has ever shipped a Pendlay-specific number** -- `FITTED_OVERRIDES` is empty. The leak
  runs the OTHER way: values fitted on lifts he is not filming decide the three he is. Sixteen
  agents, one per file per lens, each claim challenged on PROVENANCE and on REACHABILITY; 60
  constants, 105 claims. **Two earlier counts were both wrong and the reasons generalise**: "two"
  searched for the word *Pendlay* and the leak is mostly *bench*; "thirty-six" counted shared RULES
  and first-principles anthropometry as leaks, which this file's own rule says they are not.
  **The seven, worst first, with sensitivities replayed on his own 10-19 candidates:**
  `DEPTH_RULER_BIAS` 0.9 (4 benches; **RDL ±2.6% per 0.1**, and it divides the depth value that is
  half the collapsed pair the RDL's whole +12% comes from), `VELOCITY_SMOOTHING_MS` 165 (**ONE**
  bench take, never swept), `BIACROMIAL_TOLERANCE_FRACTION` 0.2 (9 takes, bench+row+press; the only
  one reaching **all three**, box jump +4.3% at 0.1), `BODY_3D_CORRECTED_UNCERTAINTY` 0.2 (7
  benches; box jump the live one at +3.3%), `MAX_PEAK_TO_MEAN_RATIO` 2.0 (60 bench reps, and its own
  comment concedes a squat's is higher), `maxPlateSizeInYardsticks` 2.0, and
  `EDGE_OVERSIZED_AMPLITUDE_RATIO` 1.6 -- the one Pendlay number, and only its upper bound.
  **FIVE WENT INTO THE REGISTRY AND NO NUMBER MOVED.** Three of the seven already had their own
  place; the four that did not are fields now, plus `maxScaleAgreementTolerance`, which HAD to
  follow `biacromialToleranceFraction` because it is derived from it -- written as a hardcoded
  `0.2 * SCALE_AGREEMENT_MULTIPLE` whose comment claims it tracks the floor. A sentence is not a
  link, so the copy test now asserts the product. All five are DEFAULTED PARAMETERS (the
  `robustPeakSpeed` pattern), so every un-plumbed caller keeps today's value; 401 files / 4717
  tests identical to the baseline, OVR fixtures and the 20-capture corpus included.
  **DO NOT "FIX" THESE -- each looked like a leak and is not:** `HEIGHT_RULER_UNCERTAINTY` 0.1 was
  fitted jointly on HIS squat and HIS RDL and is the heaviest lever on two of the three;
  `PHANTOM_OVERSHOOT_RATIO`'s value was measured on **back squat and box jump** (the bench only
  showed the fault existed); `RELATIVE_REP_AMPLITUDE_FRACTION` predates every sensor pairing;
  `MAX_COUNT_TRIM_PER_EDGE` and `MIN_COUNT_TRIM_ODDNESS` as module constants **do not exist** (they
  are function-local aliases, double-counted by the readers); `travelOnsetMarginM` is already
  genuinely split (squat/RDL/jump 0.01, bench/row 0.0075 -- the one field of the twelve that is not
  identical everywhere); `MAX_SCALE_AGREEMENT_TOLERANCE` is a ceiling that can only tighten and was
  **inert on all four 10-19 takes** (an earlier reply called it Pendlay-fitted; that was wrong).
  **AND THE STRUCTURAL FINDING, WHICH IS THE BIGGER ONE: `cameraTunablesFor` IS CALLED BY ONE
  TRACKER OF FIFTEEN.** `av-bar-tracker-dialog.tsx` and nowhere else; `jump-tracking.ts` has no
  reference to `tune` at all. The separation ratified 10-06 was built as a data structure and wired
  to one tracker, so **the Box Jump under test and all 216 skill drills run entirely off shared
  module constants.** That is why `MAX_SHOULDER_SPAN_SPREAD` reaches his lifts by two routes -- the
  squat and RDL from their own record, the box jump from the raw constant, same 0.4, and no export
  says which. The 10-16 check verified the records were real and never asked who READ them.
  **NEXT, named so it is not mistaken for done:** wire the other fourteen dialogs, Box Jump first
  (it moves no number -- every record is identical today), with a ratchet in the
  `NOT_PUBLIC_ON_PURPOSE` shape so the unplumbed list must shrink.
  **Also corrected in the notes:** the 10-19 session note attributed that day's movement to the
  scale rulers alone, and `heightIn` arriving also moved every rep gate (squat 20.00 -> 19.05, RDL
  20.00 -> 22.86, box jump floor 15.00 -> 16.30). No count changed, but eight things moved on one
  input and the note caught five -- the 5%-then-40% mechanism exactly.
  See docs/camera-tracking-notes.md, "The provenance audit, 2026-10-20". Calibration work: uploaded
  on commit.

  **AND THE STRUCTURAL FINDING IS HALF FIXED, 2026-10-20: FIVE OF FIFTEEN TRACKERS READ THE
  REGISTRY NOW, UP FROM ONE, AND WIRING THEM FOUND A SIX-WEEK-OLD DEFECT.** Scott: "I want
  everything separate, everything needs its own place."
  **THE HEIGHT RULER'S REFIT NEVER REACHED THE MED BALL OR THE KETTLEBELL TRACKER.** Both dialogs
  state its uncertainty as a bare literal `0.05`, written `2436110b` (2026-09-29) when
  `HEIGHT_RULER_UNCERTAINTY` was also 0.05; `812becb7` (2026-10-05) refit the constant to 0.1 and
  **a refit cannot reach a literal**. So for six weeks those two trackers have stated the heaviest
  voter in the blend as twice as confident as the pipeline believes -- **four times the weight**.
  **Sixth instance of the class this file keeps naming** (the Coaches Corner lesson re-sync, the
  Barbell Shoulder Press instructions, `videoEligible: false`, the terms-change guardian notice,
  the Stripe upsert): a correction wired to one path, invisible because the path that IS taken
  looks like it worked. **NOT corrected** -- that moves a number on two trackers inside a commit
  claiming to move none, and 0.1 was fitted on a bench and a squat, so applying it to a thrown
  ball is the same leak pointing the other way. Copied into `GATES_BY_TRACKER` at TODAY'S value
  (0.05 those two, 0.1 elsewhere) where a grep finds it, and the copy test pins it **as it is, not
  as it should be** -- the assertion somebody changes the day a med ball is filmed beside the
  sensor.
  **WIRED: av-jump, av-kb-swing, av-medball, av-swing**, so **all five scale-blending dialogs**
  resolve their own record. Those are the five that matter, because each decides a take's SCALE --
  the error every pairing since 10-04 has chased. The **Box Jump under test** was reading
  `MAX_SHOULDER_SPAN_SPREAD`, `BIACROMIAL_TOLERANCE_FRACTION`, `BODY_3D_CORRECTED_UNCERTAINTY` and
  `HEIGHT_RULER_UNCERTAINTY` off the raw constants, three of the four fitted on a bench, and no
  export said which route a number came by. Golf and baseball resolve as separate identities off
  the `sport` prop (always separate in `FilmingTracker`, never at the call site).
  **ONE NEW FIELD, `boxRulerUncertainty`**, which was a bare `0.05` in the jump dialog's box-scale
  candidate with no name and no comment -- the TIGHTEST uncertainty any ruler here states, tighter
  than the CoreML detector's own measured 0.056, so it decides a box jump's scale almost by
  itself. NOT `COREML_BOX_LONG_EDGE_UNCERTAINTY` (a detector property, correctly shared): this
  ruler divides a typed box height by a Vision box-top read against a tenth-percentile ankle
  floor. Unmeasured either way, and findable now.
  **NO NUMBER MOVED**: every separation is a defaulted parameter (the `robustPeakSpeed` pattern),
  `bodyScaleFallbacks` gained an optional `tunables` argument as the one place the three ruler
  numbers reach the four newly-named trackers, and `FITTED_OVERRIDES` stays empty. Whole unit
  suite identical to the baseline, OVR fixtures and 20-capture corpus included.
  **THE RATCHET AND THE FLAW IN ITS FIRST DRAFT.**
  `every-tracker-reads-its-own-numbers.test.ts` reads the dialog DIRECTORY; every file resolves a
  record or sits in `NOT_PLUMBED_YET` with a reason over eighty characters naming a file, field,
  gate, module or blocker (ten entries), and **a wired dialog must LEAVE the list** -- the
  direction whose absence let the registry look finished on 10-16.
  `TRACKER_FOR_TRACKING_LEVEL` is exhaustive over the pgEnum (held equal in the test; the union is
  hand-written because that module is in the client bundle) because **`cameraTunablesFor` DEFAULTS
  to `"bar"`** and a dialog that omits its tracker gets a 3 m/s ceiling on a thrown ball.
  **The default case's first version asserted the FILE contained `TRACKER_FOR_TRACKING_LEVEL` --
  and the COMMENT above the call contains those words, so a bare `"jump"` literal left it GREEN.**
  The `stripe-checkout.test.ts` lesson inverted: there prose turned a test red, here prose turned
  one green, which is worse because nothing announces it. It paren-matches the call's own
  arguments now. Five mutations, each caught by the right case.
  **STILL NOT DONE, ten dialogs, grouped by what blocks them. THE FIRST GROUP'S REASON WAS WRONG
  IN THREE WAYS AND IS CORRECTED BELOW (2026-10-23); the sentence it replaces read "four
  web/Android halves (bar, kb-swing, medball, swing) are the same shape as their wired twins and
  wait only on a device to test on -- `medball-tracker-dialog.tsx` carries the same stale 0.05",
  and every clause of that is false:**
  - **They are not an Android path.** `isAvPreviewPlatform()` is
    `Capacitor.isNativePlatform() && getPlatform() === "ios"`, so all four run in EVERY BROWSER,
    on the live website, today. "Android is parked" excused them and made them sound unreachable,
    which is why nobody read them for three days.
  - **They are not the same shape as their twins.** `kb-swing-tracker-dialog.tsx` and
    `swing-tracker-dialog.tsx` declare no registry-eligible constant at all (no scale blend, no
    ruler uncertainty), and `medball-tracker-dialog.tsx` declares exactly one -- its 25 m/s ball
    gate, which already equals the registry's `med_ball.maxPlausibleSpeedMps`. Wiring the two
    empty ones would be cosmetic AND would take them off the list under false pretences.
  - **`medball-tracker-dialog.tsx` does not carry the stale 0.05.** It runs no scale blend, has
    no height ruler, and contains no 0.05. The claim was carried from its iOS twin by assumption.
  - **AND THE REAL FINDING UNDERNEATH, which the wrong reason hid: the bar's per-frame
    plausibility gate exists THREE times at TWO values.** `bar-tracking.ts` reads
    `tune.maxPlausibleSpeedMps` (the registry, bar = 3); `av-bar-tracker-dialog.tsx:567` has a
    function-local `MAX_PLAUSIBLE_VELOCITY_MPS = 3`; `bar-tracker-dialog.tsx:298` has a
    module-level `MAX_PLAUSIBLE_VELOCITY_MPS = 4`. Neither dialog reads the record and they
    disagree, so the same gate is **3 on a phone and 4 in a browser**, and neither value has a
    comment justifying it. **RECORDED, NOT CHANGED:** wiring the web one moves a number on a path
    no capture has ever been filmed on beside the sensor, which is Rule #6 exactly. A new case in
    the ratchet forbids any exemption from blaming Android and reads that premise off
    `native-av-preview.ts` rather than asserting it.

  The rest of the list stands as written: mechanics (both halves)
  needs the wrist gate threaded through `mechanics-tracking.ts` first, where it is applied;
  sprint and horizontal load (both halves each) have nothing in the record to read -- a timed
  sprint runs no scale blend and its gate is in yards per second, a sled push scales off a known
  distance, so each needs its own number put in the registry in its own units, which for
  horizontal load is the same one job as the open half of Rule #5 for that mode.
  **And `FITTED_OVERRIDES` is still empty: five trackers CAN be calibrated apart, none HAS been.**
  Two claims, and this advances only the first. See docs/camera-tracking-notes.md, "Fourteen
  trackers were handed their own numbers and never asked for them". Calibration work: uploaded on
  commit.
  **AND THE JUMP SAYS WHOSE NUMBERS IT READ NOW.** `calibration.scaleBlend` has been on the bar
  since build 635 and never on the jump, which is exactly why the 10-19 Box Jump was
  unattributable: every field was equally consistent with its own record and with the shared
  constants it was really reading. It carries `identity` plus the seven ruler uncertainties the
  take was handed, `boxRuler` among them -- **no schema change**, because `rulerUncertainties` is
  `z.record(z.string(), z.number())`, so a ruler only one tracker has is reportable without
  touching `trackingDiagnosticsSchema` (zod strips what it does not declare, silently; that has
  cost two diagnostics).
  **AND `height-ruler-uncertainty.test.ts` WENT RED FOR THE SECOND TIME ON A CORRECT CHANGE.** It
  listed two accepted SPELLINGS of the height row's uncertainty; mine was a third. Its own comment
  records instance one (10-08, the bar dialog moving to the registry) and the fix then was to **add
  a spelling** -- the patch that guarantees a third failure. It states the RULE now: on every
  height row in every dialog the uncertainty must be a NAME, never a number typed on the row, read
  off the DIRECTORY rather than two named files. **The general lesson, paid for three times in one
  commit** (that test twice, and this commit's own ratchet, whose first draft was satisfied by a
  COMMENT): a scan enumerating accepted FORMS fails on every correct change that uses a new one and
  gets "fixed" by lengthening the list; a scan stating what is FORBIDDEN accepts every correct
  change and refuses every wrong one.
  Also inverted rather than deleted: `the-blend-reads-this-lifts-uncertainties.test.ts`'s
  "RECORDED, NOT FIXED" case, exactly as its own comment instructed. One of its three gaps stays
  open and the reason is not neglect -- `ankle3DRulerUncertainty` is inert because the ankle ruler
  is computed AFTER the scale vote closes, so **the gap to close first is the order, not the
  constant.**
  402 files / 4728 tests, the delta exactly the 11 new cases; no pre-existing test changed result.

## WHAT "ITS OWN NUMBERS" MEANS, AND WHAT IT DOES NOT MEAN

Scott, 2026-10-06, settling it in one sentence: **"the overwatch is fine, it can learn to
understand the difference, what mattered was calibrating numbers not leaking to other numbers."**

That is the whole principle behind the 270-record registry, and it cuts both ways, so read both
halves before splitting anything else:

- **WHAT MUST NEVER LEAK IS A FITTED NUMBER.** A threshold measured on a med ball throw, a bench
  press or a 40-yard dash belongs to that movement and may not move what any other movement is
  judged by. That is the entire reason `shared/camera-tunables-by-lift.ts` hands out a fresh
  record per identity and the tests scribble on one to prove the other 269 are untouched.
- **JUDGEMENT IS ALLOWED TO BE SHARED, AND SHOULD BE.** Overwatch stays ONE referee across every
  movement -- it can and should learn to tell a thrown ball from a swung club. Splitting the
  arbiter itself into 270 arbiters is NOT what this asked for and would break Rule #3 (one
  arbiter, owning no sensor, judging both trackers). The same goes for the body tracker, the
  object tracker, the segmenter and the scale blend: one implementation, many movements.
- **So the test of any future split is: "is this a NUMBER somebody could fit from one take?"** If
  yes, it is per-lift. If it is a RULE, a mechanism or a piece of reasoning, it stays shared and
  gets better for every lift at once. The RDL hinge, the box jump's flagged rep and the bench
  un-rack were all fixed by changing a rule or a label, and every lift got the benefit -- that is
  the shape to keep, not something to split away.
  **`FITTED_OVERRIDES` has TWO entries as of 2026-10-29 -- the Romanian Deadlift's `depthRulerUncertainty`
  0.6 and `maxPeakToMeanRatio` 2.5, and from round two the Back Squat's `heightRulerUncertainty`
  0.11 -- and the test that used to assert the list was empty now asserts every entry carries
  `FITTED_OVERRIDE_EVIDENCE` naming its date, its sensor and its takes.** It was costed on every ledger row before it shipped (RDL median 12.0% -> 6.7%, every
  squat row identical), which is the only way an entry gets in: the registry is machinery for
  fitting one lift safely, not permission to guess. See docs/camera-tracking-notes.md, "Second
  pass, 2026-10-29".
- Build **633** was cut 2026-10-06 from the three lifts filmed on 632 beside the OVR
  (docs/camera-tracking-notes.md, "Three lifts beside OVR, build 632, 2026-10-06"). The build-632
  diagnostics answered their own open question on the first take, which is what they were for.
  **THE BARBELL SHOULDER PRESS READ -1.8% ON THE MEAN AND -1.9% ON RANGE OF MOTION** -- the best
  standing-lift result this pipeline has produced, three witnesses, the height ruler voting at
  66.7% because build 623 stopped calling it seated. It is the control, and nothing in 633 touches
  it.
  **THE BENCH'S -39.3% IS NOT A SCALE ERROR, AND THE EXPORT PROVES IT.** Reaching the sensor needs
  5.942e-3 m/unit; the highest candidate the take produced was 3.881e-3 and the best 3D bone
  3.497e-3, so no blend of what it measured can get there -- same shape as the box jump's 28%.
  Camera pitch is ruled out (7.5 degrees, cos 7.5 = 0.991).
  **AND `subjectFacing` LIED ABOUT THE ANGLE -- CORRECTED THE SAME DAY.** This entry first said the
  bench was filmed from the head end, on the strength of `cameraView.subjectFacing: "facing_camera"`.
  Scott: "No I did not film the bench from head end, I have filmed every single bench press from
  this angle, every single one." He is right; the pipeline misread its own geometry.
  `assessSubjectFacing` divided shoulder spread measured along the IMAGE's horizontal by a torso
  length measured in any direction -- the same on an upright athlete, meaningless on a SUPINE one,
  whose body's long axis is horizontal so every landmark error ALONG the body is counted as
  shoulder breadth. That is why the bench's span read 112.9 against the same athlete's 81.2
  standing, and why 2026-09-22 saw 88.0 and 115.3 on two bench sets minutes apart. The spread is
  now the component PERPENDICULAR to the torso's own axis; **no threshold moved** and an upright
  athlete is bit-identical, so every standing lift is unchanged.
  `a-supine-athlete-is-not-head-on.test.ts`, mutation-tested. **Third instance in three days of one
  error class** (the RDL's height ruler, the shoulder press's posture label) and the first fixed by
  making the measurement rotation-invariant rather than by labelling the posture -- the better
  shape where it is available, since it needs no label to be right.
  **Do not reason from that field's old verdicts: a supine athlete read as head-on on every bench
  before this fix.**
  **The -39.3% is still OPEN, and two fixes were tried and rejected for measured reasons.**
  Measuring the shoulder RULER across the body is the identical bug and is correct, but the
  across-body span of a side-on supine athlete is near zero, so the ruler vanishes, the bench falls
  to body_3d alone and reads **-43.9%** -- a refusal before its replacement, which Rule #1 forbids
  and this repo has shipped once already. And the bench's object system DID find its plate (18
  frames, 0.88-1.00 confidence, aspect 0.80, a disc) and both gates that threw it away measure it
  against the GRIP, the one yardstick a supine side-on athlete cannot provide -- Rule #5's "a
  rejected object read is a bug report" exactly -- but that box was 457px, and a 45cm plate at
  457px reads the set at 5.9cm, so the gate was right on this take with a suspect yardstick.
  So three measurements ship instead of a guess, all `appliedCorrection: false`:
  `calibration.axisForeshortening` (off the 3D pose already running; on a SIDE-ON bench the travel
  should be fully in the image plane, so ~1.0 says the 39% is a scale error after all and ~1.65
  says the camera could not see the movement), and `calibration.objectGate` --
  `gripAcrossBodyFraction` (is the yardstick every object gate is judged by intact, or collapsed
  down the lens?) and `plateScaleIfAdmitted` (what the refused plate would have produced, without
  which three sessions of `plateRejectedReasons` have been unscoreable against the sensor).
  **Read all three on the next bench before anything acts on them.**
  **AND THE ROW'S SHOULDER RULER WAS REFUSED FOR THE WRONG REASON AND WAS RIGHT BY ACCIDENT.** Span
  68.5 units against an `impliedBodyLengthUnits` under 149 on an athlete folded at the hip, so the
  stature ratio cleared 2 -- the Romanian deadlift bug of 2026-10-05 in its second home. The
  refusal was still correct (that span disagreed with ITSELF by 46.4%; reinstating the ruler takes
  the row from -15.3% to +17.5%), and a guard that is right by accident cannot be tuned. So the
  body-length yardstick is consulted only where a body length IS a stature, `MAX_SHOULDER_SPAN_SPREAD`
  (0.4) refuses on the span's own self-disagreement, and the ruler states its own measured noise,
  `max(BIACROMIAL_TOLERANCE_FRACTION, spanSpreadFraction)` -- floored, so the spread can only ever
  LOOSEN it. **It moves nothing measurable today** (press under the floor, bench 0.1cm, row
  refused) and that is the point: every future take's weight is attributable to a number the export
  carries. Whole unit suite, OVR fixtures and 20-capture replay corpus unchanged.
  Open and NOT fitted: the row's +11.9% mean beside a -15.3% ROM, which cannot both be scale.
  Calibration work: uploaded on commit.
- Build **635+** was cut 2026-10-07 from the three lifts filmed on 634 beside the OVR
  (docs/camera-tracking-notes.md, "Three lifts beside OVR, build 634, 2026-10-07").
  **THE BENCH IS A SCALE ERROR AND `axisForeshortening` SETTLED IT FIRST TAKE: 1.009**, where 1.65
  would have meant the camera could not see the movement. The geometry chase is closed. Two more
  confirmed the same way: `subjectFacing` reads `side_on` on the bench (the rotation-invariant
  facing fix works on real footage), and `gripAcrossBodyFraction` is 0.956-0.999 on all three, so
  the object gate's yardstick is intact and the collapsed-yardstick hypothesis is dead.
  **SCALE AND TIMING ARE TWO DIFFERENT ERRORS AND EVERY EARLIER SESSION READ THEM AS ONE.** The
  bench's ROM is 26% LOW while its mean is 20% HIGH, which cannot both be scale. The concentric
  window is short on all three (-13.5%, -22.9%, -22.7%) and the drive window the mean is computed
  over is 38% short on the bench. Proof in one line: the bench's true ROM over the sensor's time
  is 0.690, the OVR's mean exactly -- the velocity computation is sound, both its inputs are wrong.
  `windows` (already exported) says the TRAVEL trim does the cutting, not `DRIVE_ONSET_FRACTION`.
  That is the next fit and it is now well-posed. **NOTHING was refitted this round**: a constant
  fitted at the end of a long session is how a bad one gets in.
  **AND WHAT COULD NOT BE SEEN WENT INTO THE EXPORT RATHER THAN BEING GUESSED AT.** The bench
  recorded `body_3d` 100% / `shoulder_width` 0%; replaying the blend on that take's own candidates,
  on 634's commit, returns 50/50, and nothing in between was visible. Scott: "So if you can't see,
  and can't guess, then put it in the export file I download, that way we can exactly see what's
  happening." `calibration.scaleBlend` carries the inputs exactly as passed (a take replays offline
  with no phone), the tolerance, the collapsed 3D witness, the voters, the winning cluster AND ITS
  ANCHOR, every pair in both directions, and the blended/plateSteppedOut flags -- plus `identity`,
  `romBucket` and the ruler uncertainties THIS lift was handed, since the record is per capture and
  each capture is one of the 54. The mechanism stays shared; the numbers it was given are what get
  written down. **It records and gates nothing** (Rule #1), pinned by
  `the-blend-shows-its-work.test.ts`.
  **Recorded, not fixed: the agreement test is ASYMMETRIC.** `|other/anchor - 1| <= tol` reads
  differently each way; the bench's pair clears 0.4 anchored on the larger and fails anchored on
  the smaller, and on a two-candidate take that decides everything. `pairwise` now shows both
  directions. Calibration work: uploaded on commit.
- Build **638+** was cut 2026-10-07 from a screen recording and the traces already in the repo --
  no new filming on either half. Scott: "calibrate the numbers so we can get more accurate without
  lifts, build what you need, then upload."
  **THE COACH'S SAVED VIDEO HAS BEEN RUNNING AT 6.0 FRAMES A SECOND.** Scott: "the video is very
  choppy, almost glitchy or laggy on playback." Measured off his screen recording of the real
  player: 75% of consecutive frames in the video region are pixel-identical, and the distinct-frame
  rate lands on exactly 1/6s at every threshold from 0.5 to 3.0 grey levels. **The camera is fine
  and the 120fps `.mov` is fine** -- Scott pushed back on the first explanation and was right, the
  export says `captureFrameRate: 120` on every take. What is thin is the DATA-OUTPUT feed:
  `AVCaptureVideoDataOutput` discards a frame arriving while `liveAnalysisQueue` is busy with
  Vision, which is what `liveDropRate` near 3.0 has always meant (90 of 120 dropped as late, so
  the delegate fires ~30 times a second), and `AvUploadCopyWriter` then kept one DELIVERED frame
  in `round(120/30) = 4`. **The stride landed twice.** It samples on the presentation timestamp
  now, the same fix the live analysis cadence took in build 594, which is right at any delivery
  rate where a fixed divisor is right at one. It does NOT touch any number: the copy and the
  analysis are independent consumers of the same callback.
  **AND NO EXPORT HAS EVER DESCRIBED THE SAVED FILE.** `skippedNotReady` was counted into the debug
  console alone, so the question had to be answered from a screen recording. `videoAsset` carries
  the delivered/appended/skipped counts, the target and MEASURED frame rate, the largest gap and
  the span, on BOTH analysis paths, declared in `trackingDiagnosticsSchema` and printed as a
  "Saved video" row. Records and gates nothing (Rule #1).
  **`DRIVE_ONSET_FRACTION` 0.07 -> 0.04, FITTED ON THIRTEEN SENSOR-PAIRED SETS, REPLAYED.** The
  quantity fitted is the SENSOR's own concentric time (its range over its mean), which carries none
  of Forge's scale -- the separation build 634 made is what let this be fitted at all. On the
  athlete-facing mean, excluding the four sets whose rep count is wrong (a miscounted set has a
  different fault and may not choose a timing constant): median error 17.2% -> 10.4%, rms 21.4% ->
  19.0% (the minimum), bias +0.9% -> -4.4%. 0.03 and below buy median by paying in BIAS, which is
  the worse error. Leave-one-out picks 0.03 or 0.04 with every set withheld in turn and never 0.07.
  **It cannot change which reps exist and that is checked**: every fraction from 0.10 to 0.01
  returns the same rep count on all thirteen. SHARED, not per-lift -- fitted across five movements,
  so all 269 move together and `FITTED_OVERRIDES` stays empty.
  **Two sets move the wrong way and are recorded, not smoothed over** (squat set 2, 0.83 -> 0.80 of
  the sensor; this session's row). **Still open**: the bench's -23.9% window does not respond,
  because its segmented PHASE (0.464s) is already shorter than the sensor's concentric (0.504s) --
  a ceiling no trim can lift, and the next thing to look at. Calibration work: uploaded on commit.
- **EVERY CAPTURE MODE NOW SAYS HOW WELL IT WAS SAMPLED, AND TWO WORSE GAPS TURNED UP DOING IT**
  (2026-10-07). Scott: "if you're leaving things open and not guessing, add the diagnostic to the
  export so we can hammer it down, make sure every skill and exercise video capture export gives
  the same diagnostic as well."
  **A REP MEASURED ON FIVE SAMPLES READS LIKE A REP MEASURED ON TWENTY**, in every field any
  export has ever carried. Replaying the 10-07 Pendlay row, rep 8 spans 0.550s on FIVE points and
  rep 7 0.759s on nine, on a take whose median cadence is 29.4Hz -- effective rates of 9-15Hz
  inside single reps, and every number for them computed over those points.
  `client/src/lib/trace-sampling.ts` is the one measure (samples, span, median interval, effective
  Hz, largest gap, dropouts past 3x the median, seconds lost in them, `cadenceHeld`), derived from
  timestamps the trace already carries so EVERY mode can report it -- native, web and Android
  alike -- and a replay offline computes the identical thing. It is NOT `liveCoverage`, which
  counts frames the CAPTURE discarded against a nominal rate and is native-only.
  **AND THE PHASE EDGES ARE ON EVERY REP** (`windows.openSpeedFraction`, `closeSpeedFraction`,
  `gapBeforeSeconds`, `gapAfterSeconds`, `phaseSamples`, `sampleIntervalSeconds`), because the
  phase is a CEILING on every window inside it and nothing could see where its edges landed. The
  fractions divide by the denominator `trimPhaseToDrive` itself thresholds on (`speedsMps` at the
  peak index), never `wholePhasePeak.peak`, which is read off a different array -- mixing them
  made the first run unreadable.
  **`skill_session_logs` HAD NO `trackingDiagnostics` COLUMN AT ALL.** Nine of the fifteen tracker
  dialogs -- every sprint, mechanics and horizontal-load tracker, so all 215 skill drills -- had
  nowhere to write one. `workout_set_entries` has carried one since 2026-09-16 and the skill half
  was never built, so a skill capture that went wrong left no account of itself. Column added and
  the migration run against a throwaway database, insert path and input schema wired.
  **AND THE EXPORT WAS WORKOUT SETS ONLY**, so even with a column a skill capture would have
  appeared nowhere: `getRecentSkillCapturesForAdmin` plus a `skillCaptures` key on the download,
  its own list rather than merged (a skill capture has no load, reps, bar path or range of
  motion). Additive, so every existing reader of the file keeps working.
  **The scan found one more than the plan did**, which is why it is a scan:
  `every-capture-says-how-it-was-sampled.test.ts` reads the dialog directory rather than holding a
  list and caught `swing-tracker-dialog.tsx` setting `trackingDiagnostics: null` under a comment
  saying the blob is native-only. Half true -- the sampling is not.
  `samplingOnlyDiagnostics` is the blob for a mode with a trace and none of the native machinery,
  nulling what it cannot honestly fill rather than zeroing it.
  **Still open and still not guessed at**: the bench's phase is shorter than the sensor's
  concentric. The edges say gaps are 0.000 and the short reps are sample-starved, which is the
  first mechanism tying `liveCoverage` to the numbers rather than to the video -- a hypothesis,
  recorded, NOT fitted. Calibration work: uploaded on commit.
- **BUILD 639 BESIDE THE OVR, 2026-10-07: THE TIMING REFIT LANDED AND SCALE IS ALL THAT IS LEFT.**
  Set 3 of each lift is the first take with `DRIVE_ONSET_FRACTION` at 0.04; sets 1 and 2 of the
  same session are the pre-refit control on 637.
  **The concentric window against the sensor went from -13.5% / -22.9% / -22.7% to +1.0% / -1.1% /
  +10.6%** (press, row, bench). Two of three inside 1.1%, on takes the fit was not made on.
  **And the mean's error is now arithmetic on the scale error.** Bench ROM is 21.3% low and its
  window 10.6% long, so the mean must read `(1-0.213)/(1+0.106)-1 = -28.9%` and it reads -28.6%.
  Nothing is hiding in the velocity computation.
  **THE SAMPLE-STARVATION HYPOTHESIS IS DEAD, KILLED BY ITS OWN DIAGNOSTIC ON ITS FIRST RUN.** The
  bench reports `sampling: {samples: 787, effectiveHz: 30, dropouts: 0, cadenceHeld: 1}` -- a
  flawless take -- and its ROM is still 21.3% low. Recorded as a hypothesis last session,
  disproved this one. It earned its keep elsewhere: the press lost 18 dropouts and 3.861s
  (`cadenceHeld` 0.854, largest gap 1.868s) and returned NINE reps for a ten-rep set -- the first
  miscount to arrive with a measured cause attached.
  **THE OBJECT WITNESS IS WRONG BY A FACTOR AND THE GATES WERE RIGHT ON ALL THREE.**
  `plateScaleIfAdmitted` (added build 633 for exactly this) against the scale each take needs:
  bench 0.001149 vs 0.004477 (**3.9x too small**), row 0.000986 vs ~0.004629 (**4.7x**), press
  0.001598 vs ~0.003112 (1.9x). Admitting the plate would have made every one far worse. The gate
  is not too tight -- the detector's box is wrong, and the cause is already recorded: the CoreML
  model is undertrained (barbell 3 labelled boxes, 225 of 266 images unlabelled). **Labelling that
  data is now the highest-value camera work in the repo.**
  **NOTHING WAS REFITTED AND THE EVIDENCE FORBIDS IT.** On the bench the two body rulers AGREE
  (`shoulder_width` 0.003502, `body_3d` 0.003525, 0.7% apart) and are BOTH 27% low -- Rule #5's
  failure exactly, body rulers corroborating nothing. The row is the opposite: shoulder 0.005892
  against body_3d 0.003367, truth between them at ~0.004629. Two takes, two contradictory
  corrections; fitting either moves the other the wrong way.
  **Caveat on the press, stated not fitted:** logged as a Barbell Shoulder Press, performed as a
  push press, and `axisForeshortening.ratio` is **1.452** against 1.029/1.036 on the other two. Its
  +13.1% ROM is not cleanly scale and must not be pooled until a press is filmed without the dip.
  **The 6fps video fix is confirmed on the phone**: `videoAsset.measuredFrameRate` 25.9 / 25.2 /
  39.9 against a 30 target, `skippedNotReady: 0` on all three. The bench's 39.9 is the 0.75 cadence
  slack's ceiling (its delegate got the full 120fps); harmless, recorded, not changed.
  **AND A FIX FROM BUILD 623 HAD NEVER REACHED THE PHONE.** Scott's screenshot showed the Barbell
  Shoulder Press still reading "Seated, bar at collarbone ... more than a standing Overhead Press".
  `seed.ts` has carried the standing text for two weeks; the insert loop creates an exercise by
  NAME and **nothing re-syncs `instructions`**, so the correction only ever landed on a fresh
  database. The posture LABEL was fixed at the time and is the half that moves numbers, so no
  measurement was affected. `CORRECTED_EXERCISE_INSTRUCTIONS` fixes it keyed on the exact wrong
  text, like `LIVE_DOCUMENT_PATCHES` -- a blanket re-sync would silently revert an admin's own edit
  on every deploy, and these rows are admin-editable. **Second instance of this class in two days**
  (the other was `videoEligible: false` surviving the canonical-list swap): a seed correction is
  invisible on a fresh database, which is the only kind the tests run against.
  Calibration work: uploaded on commit.
- **THE LEARNING LOOP EXISTED AND HAD NEVER BEEN SHOWN A CAPTURE** (2026-10-07). Scott, three
  times: "How do we make it so the ai overwatch learns? It should, we tried to build it before."
  **Overwatch itself learns nothing and must not.** `arbitrate()` is a PURE FUNCTION -- this
  frame's object centre, the body yardstick, recent spans from THIS take, returning one of four
  verdicts and keeping nothing. Rule #3 makes it the one arbiter owning no sensor; a model inside
  it would make it a leader. The only thing in the pipeline that learns across takes is
  `users.bodyModel`.
  **The loop he remembered IS real and complete**: `/admin/movement-knowledge` proposes a
  versioned `movementProfile`, an admin reviews, `applyMovementProfileProposal` archives and
  publishes with revert, and `summarizeTrackedSet` reads `positionScaleCorrection` off it. What
  was missing was the INPUT -- its whole prompt was "Passages retrieved from the library", so it
  proposed CAMERA thresholds from TEXTBOOKS and had never seen a trace, a ruler or a blend.
  **`summarizeScaleEvidenceForMovement` is the fix**: per scale ruler, its distance from the
  consensus that take used -- `median` (bias on this movement) and `spread` (measured variance) --
  plus `cadenceHeld`, the drive window's share of the phase, and rep-count mismatches. Both
  proposal paths carry it; a movement nobody filmed says so rather than implying evidence.
  **RESIDUALS, NEVER A CORRECTION, and the prompt says so in words.** A blanket
  `positionScaleCorrection` has been declined six sessions because the errors contradict each
  other (bench -21% beside press +13%, same day same athlete), and handing a contradiction to a
  model to average does not make it true. `reconcileScaleEstimates` is ALREADY inverse-variance
  weighted -- it is just being handed guessed variances, so a measured one is the honest version
  of a number that is currently invented, with no new mechanism.
  **It writes nothing, touches no arbiter, never sees footage, and carries no athlete.** The admin
  apply step is still the only thing that moves a live number.
  `the-camera-loop-learns-from-captures.test.ts` pins the shape, not the model's output.
  **Next, and not yet wired:** nothing reads the residuals straight into the blend's
  uncertainties -- the version with no model in the loop, which wants evidence to accumulate
  first. Server-side: ships on a Render deploy, no build.
- **OVERWATCH NOW REPORTS ON ALL 269, AND `framesFrozen` HAD NEVER REACHED AN EXPORT** (2026-10-07).
  Scott: "they will find frames and stick for no rhyme or reason because they don't know any
  better ... the ai overwatch, when it can learn, can figure out what's happening and can guide
  the cameras ... make sure every single camera system [has] this overwatch." That framing is
  right and this file already licenses it -- recognising a stuck tracker is a RULE, not a fitted
  number, so it is shared and every movement gets it at once.
  **CORRECTION to the first reading of the audit:** `AvOverwatch.judge()` DOES run on every frame
  of every mode, before either object tracker. What was wrong is that its findings went to one
  debug log line, and the only overwatch numbers in an export rode inside `objectLock`, gated on
  `coreMlDetectionEnabled` (= `coreMlTargetLabel != nil` = `trackingMode`, which jump, sprint,
  mechanics and horizontal-load still do not pass). So on those four it ran and was DISCARDED
  every take -- Rule #5's "indistinguishable from being off and worse". And on EVERY mode,
  including the ones with an object, **`framesFrozen` -- a tracker stuck on a frame, the single
  failure overwatch exists to break -- has never reached an export in this repo's history.**
  **`AvOverwatch.telemetry` ships on BOTH paths, gated on nothing**: `framesJudged` (the
  denominator), `framesFrozen` split into `framesFrozenByImage` (camera/decoder repeating) and
  `framesFrozenByLandmarks` (Vision returning a stale answer on a moving image -- the one that
  makes a tracker stick), `longestFrozenRun` (a blink against a lock), `framesBodySuspect`,
  `framesWithYardstick`, and the threshold it was judged by. Records and gates nothing (Rule #1);
  `judge()` is untouched and still makes every decision.
  `overwatch-reports-on-every-mode.test.ts` pins both emissions, that NEITHER is wrapped in the
  detector's flag (exactly how the four went silent), the split causes, the per-capture reset, the
  zod declaration, and that the telemetry getter contains no branch -- a getter that started
  deciding would be overwatch growing a sensor.
  **Why this is the prerequisite, not the thing:** nothing can be learned from a number nobody
  writes down. With these on every take across all 269, "this tracker sticks on this movement"
  becomes measurable for the first time, and a measurable claim is the only kind the learning loop
  can be handed.
  **STILL NOT DONE, named so it is not mistaken for finished:** the four implement-less trackers
  pass no `trackingMode`, so their object detector is inert and Rule #5's "name what it DOES have
  -- a box, a ground plane -- or record explicitly that it has none" is unmet.
  Native change: calibration work, uploaded on commit.
- **EVERY CAPTURE MODE NOW NAMES ITS OBJECT SYSTEM, AND TWO MORE SILENT MODES TURNED UP**
  (2026-10-07). This closes the item the overwatch-telemetry commit named as NOT done: Rule #5's
  "name what it DOES have -- a box, a ground plane -- or record explicitly that it has none, so
  overwatch's silence is a recorded fact and not an absence."
  **FOUR TRACKERS HAD ANSWERED BY SILENCE SINCE THEY WERE WRITTEN.** av-jump, av-sprint,
  av-mechanics and av-horizontal-load pass no `trackingMode`, so `targetLabel` returns nil, the
  detector is inert and `coreMlDetectionEnabled` is false -- and nothing in any export says
  whether that is a decision or a bug, because both look like an absent key. The 2026-10-04 box
  jump is the cost: the rectangle box detector DID run (`detectBox`) and the diagnostics read as
  though no object system existed.
  `shared/capture-object-system.ts` is the declaration, one record per tracker:
  `declared` ("coreml" / "box" / "none"), the CoreML class actually asked for on THIS take
  (per-exercise on the bar, fixed elsewhere), the secondary class, whether the box detector ran,
  and a sentence of reason for whoever reads the export. `declareObjectSystem` returns a FRESH
  record per take, like `cameraTunablesFor`. It is declared in `trackingDiagnosticsSchema` (zod
  strips what it does not declare; this has bitten twice) and printed as an "Object system" row.
  **It records and gates nothing** (Rule #1) and the test asserts no dialog branches on it.
  **The scan found two the plan did not**, which is why it is a scan and never a list:
  `kb-swing-tracker-dialog.tsx` and `medball-tracker-dialog.tsx` (the web halves) wrote NO
  diagnostics at all under a comment saying the blob is native-only. Half true -- the detector is
  native-only, the sampling measure and the declaration are not. Both now send
  `samplingOnlyDiagnostics`, so those two modes have a sampling read for the first time as well.
  The two horizontal-load dialogs wrote nothing either and now do.
  `every-capture-names-its-object-system.test.ts` scans the dialog directory, checks EVERY
  `buildTrackingDiagnostics` call site rather than just the file (a dialog with six and a
  declaration on five is the real bug), names the four implement-less modes explicitly, and pins
  the zod declaration. Whole unit suite green. Client change: calibration work, uploaded on commit.
- **ALL 266 TRAINING IMAGES ARE LABELLED: 43 BOXES -> 1611, BARBELL 3 -> 146** (2026-10-07).
  The undertrained CoreML model is recorded above as the cause of the object witness being wrong
  by a factor on every sensor-paired take (`plateScaleIfAdmitted` 3.9x / 4.7x / 1.9x too small on
  2026-10-07), and 225 of the 266 images in `training-data/med-ball/raw` were unlabelled. They
  are now all labelled: plate 465, dumbbell 430, med_ball 201, kettlebell 150, **barbell 146**,
  baseball 108, golf_ball 72, tennis_ball 39.
  **The 225 are also the half that matters.** They are 1440x1920 portrait with objects at 2-15%
  of the frame -- the geometry the phone hands the detector -- against 26-56% in the 41 close-ups
  labelled before. A detector trained on close-ups predicts boxes TOO LARGE, which a scale
  pipeline reads as a scale too small: the measured symptom exactly.
  Method and its limits are in `training-data/med-ball/README.md`: every box placed by eye at
  950px on a 20-cell grid and verified by eye on a contact sheet, the ORB carry between a clip's
  frames only ever a starting point (dropped or replaced wherever it drifted), 22 honest
  negatives, and the dense dumbbell racks recorded as COARSE rather than quietly presented as
  tight. `prepare_dataset.py` runs clean on all 266.
- **THE FAST MODEL IS `claude-haiku-5-5`** (2026-10-08, Scott: "switch the fast model to haiku
  5.5 ... everywhere"). `fastModel` in `server/ai.ts` was `claude-haiku-4-5-20251001`. Haiku 5.5
  REPLACES 4.5 and is newer AND cheaper, so this is not a downgrade and no quality call was made
  on anyone's behalf: **$1/$5 per MTok becomes $0.10/$0.50** for prompts of 100K tokens or fewer,
  which every call on this lane is by a wide margin. The headline 10x overstates it -- 5.5's
  tokenizer counts the same text ~30% heavier, so the real figure is nearer 7-8x. Context goes
  200K -> 1M, output 64K -> 128K.
  **THE ONE THING THAT COULD HAVE BITTEN, AND WHY IT DID NOT.** Haiku 4.5 thought only when asked;
  5.5 runs adaptive thinking BY DEFAULT, so a response can begin with thinking blocks and those
  count against `max_tokens`. That matters more here than anywhere because `callAnthropic`
  DISCARDS any response with `stop_reason: "max_tokens"` -- a 200-token cap eaten by thinking
  would not error, it would return null and the feature would quietly do nothing, which is the
  exact silent-degradation shape this file exists to prevent. Two properties make the lane safe
  and both are load-bearing: **every helper in `ai.ts` finds its block by `type`, never by
  position** (`content.find(b => b.type === "text" | "tool_use")`), and **eight of the nine fast
  call sites go through a FORCED `tool_choice`**, which returns the tool call with no thinking
  block at all. The ninth (pdf-vision page transcription) is free text at 4096. **A free-text fast
  call with a small cap is the shape that breaks, and it breaks silently** -- keep both properties
  if you add one.
  Also now a 400 rather than a quiet failure on 5.5: `temperature`/`top_p`/`top_k` at any
  non-default value, thinking `budget_tokens`, and an assistant prefill. `callAnthropic` sends
  none of them (checked); do not add them.
  **THE RATE TABLE IS PART OF THE CHANGE, NOT A FOLLOW-UP.** `routes.ts` asks `estimateUsd` for
  the dollar figure an admin sees BEFORE authorising a 400-page transcription pass, and a model
  with no rate on file returns null by design -- so shipping the id without the rate would blank
  that quote at the moment somebody is deciding whether to spend. The 4.5 rows are KEPT, not
  replaced: rollup rows are stored against the model id that spent the money, and deleting them
  would erase the before half of the comparison. `ai-usage.test.ts` holds the ratchet, derived
  from `fastModel` rather than hand-typed (a hand-typed list is what let the id and the table
  drift), and it was mutation-tested. The pre-flight's output estimate went 1,000 -> 1,300 tokens
  a page for the heavier tokenizer; input is left alone, being dominated by a page IMAGE, which
  is tokenised by pixel area and not by the text tokenizer.
  **One known limit, recorded not papered over:** Haiku 5.5 has TWO rate cards by prompt length
  ($0.10/$0.50 at <=100K, $0.50/$2.50 above) and `RATES` is one rate per model. The cheap card is
  on file because it is the one every call lands on today; a feature that starts sending this
  model six-figure prompts would be under-reported fivefold and needs the rate keyed on prompt
  length.
  **STILL TO DO ON RENDER, AND THE CODE CANNOT DO IT:** `ANTHROPIC_FAST_MODEL` is `sync: false` in
  `render.yaml`, so if it is pinned to the old id in the Render dashboard this change does nothing
  in production. Clear it (the in-code default is now correct) or set it to `claude-haiku-5-5`.
  **NOT changed and deliberately separate:** `defaultModel` is still `claude-sonnet-5`. Its
  successor `claude-sonnet-5-5` costs the SAME ($2/$10), but **forced `tool_choice` returns a 400
  on Sonnet 5.5**, and `askClaudeStructured` / `askClaudeVisionStructured` /
  `askClaudeFileStructured` all force a tool -- so that upgrade is free in money and not free in
  work, and it is its own decision. Server-side: ships on a Render deploy, no build.
- **THE BUILD NUMBER IS THE iOS WORKFLOW'S `GITHUB_RUN_NUMBER`** (`ios/fastlane/Fastfile`), so
  **a `verify_build` run consumes a number without producing a TestFlight build** -- which is why
  the numbering in this file has drifted twice. Read the run list, not the last number written
  down: run 623 `d33f942d`, 624 `d619c07d`, **625 `0daa3e6e` (landed)**, **626 `5cdd12aa` (the
  posture sweep + the filmable-54 audit, uploaded 18:55 and processing at Apple)**, 627 the
  branch `verify_build` for the arbiter plumbing. **THE BUILD TO FILM ON IS 931** (2026-12-08, `e9088416`, built on the Intel Mac pool; 930 on `cec16cb1` was never given a runner and built nothing: round thirty-six -- on a one-arm lift the wrist places the point, a learned LiDAR version keeps to its kind of reading, a bent-over one-arm lift reads LiDAR at the feet, the first rep survives a hold after the pickup, MediaPipe reads up to three people, every trace point carries the plate's centre; no native change; not run on a phone.** Before it, 929 (2026-12-08, `3e5f248f`, a single beta run: a new Vision handler per object lock, an earned plate placing the bar over weakly seen wrists, repaired trace points marked, the working-hand distance recorded on one-arm lifts; not run on a phone.** Before it, 928 (2026-12-08 19:3x UTC, `28d48bb1`: the stored-bones record built from bones only, a trace excursion that comes back repaired before the reps are read, bench window 0.01, press peak cap 1.55; a single beta run with no separate pre-flight; the server half, one wrong diagnostics field costing only that field, went live on Render 19:23 UTC; not run on a phone). Before it, 927 (2026-12-07 20:05 UTC, `e07b6393`: the thin-floor LiDAR check, the squat's learned LiDAR version, the RDL step, the athlete's one skeleton, the lock-break counters and MediaPipe timing; 924 was the pre-flight on the round's first commit; 925 and 926 never ran, GitHub Actions was down; not run on a phone). Before it, 920 (2026-12-06, `60aca8ce`: the cameras taught by their sure frames -- learned LiDAR versions for the single-arm row and dumbbell press, MediaPipe and detector teaching frames recorded; 919 was its `verify_build`; not run on a phone). Before it, 917 (2026-12-06, `bb531e23`: MediaPipe as a second skeleton beside Apple's on all eight trackers, `recording.secondSkeleton` in the export; 916 was its `verify_build`; not run on a phone). Before it, 908 (2026-12-04, `c34654c2`: round thirty-three, the lifter not split by a second person, bench 3D 0.29, press 3D 0.045, row depth 0.65; 907 was the Hardy build before it, same camera as 901; not run on a phone). Before it, 899 (2026-12-01, `1135f5bd`, built on the Intel Mac pool: round thirty-one, LiDAR read at the working wrist on a one-arm lift, the row's window 0 and smoothing 240, the bench depth 0.103; 898, the same commit on the Apple-silicon pool, sat queued and was cancelled; not run on a phone). Before it, 896 (2026-11-30, `3e48237`: with several people in view the lifter is chosen again after the take from everyone the phone saw, squat height ruler 0.18; 893 failed at a GitHub package download, 895 was the cancelled duplicate; not run on a phone). Before it, 891 (2026-11-30, `4927b03`: with several people in view every camera system follows the person holding the object, each choice is recorded for overwatch to learn from, and time off screen no longer trips the stall watchdog; 889 was the first half of it on `667e21f`, 890 and 892 were cancelled duplicates on the slower Mac pool; not run on a phone). Before it, 888 (2026-11-30, `2320b57`: LiDAR reads a floor lift's feet where they dwell and a standing lift's hands by geometry, plus round thirty's three steps; built on the Intel Mac pool, 887 cancelled in the queue; neither LiDAR fix has run on a phone). Before it, 886 (2026-11-30, `5623b6c`: 883's camera with the bar-lift crash after Stop fixed and the crash guard; built on the Intel Mac pool after 884's pre-flight was dropped unassigned and 885 was cancelled in the queue. **883 saves no bar-lift take; do not film on it.**). Before it, 883 (2026-11-30, `dd0b783`: the camera of 878 unchanged, plus the rest timer's own notification and the video review, compare and photo import fixes; 882 was its `verify_build`, 881 the rest-timer upload before it). Before it, 878 (2026-11-30, `03a2060`: LiDAR as the main ruler with overwatch able to unlock it, the head anchor on all eight trackers, a phone on the floor, LiDAR's depth at the body for a bench with no feet in view, LiDAR-measured bones read across lifts, a stalled file read keeping its frames, the 60Hz takeoff and stance-shift jump fixes; 877 was its `verify_build`; 866, 868, 870, 872, 874 and 876 were the uploads before it the same day. No LiDAR build has been filmed on yet; read the run list for anything newer). Before it, 864 (2026-11-29, `906850c`: jump gates that stand down when they convict a majority, every declined jump candidate recorded, the box detector's and the object model's silent cases recorded; 863 was its `verify_build`). Before it, **862** (`0ea4e65`: LiDAR read where the hands are, no save refused for its data, the offline queue for sprint and mechanics, the waiting-to-send list; 861 its `verify_build`; 860 and 856 the uploads between). Before it, **854** (2026-11-29, `9dfdf19`: LiDAR in all eight trackers, LiDAR trust that follows the tripod's geometry, a last-resort scale so no take saves empty for lack of a ruler, and a reason on every failed-analysis row; 853 was its `verify_build`, 850 the LiDAR-wiring upload before it). Before it, **847** (2026-11-25 02:50 UTC, `63ec4b02`: LiDAR as a fourth ruler on the bar and jump trackers, LiDAR as a bone teacher, the body-loss counts for the 0.5x bench; 846 was its `verify_build` on the same commit, and 848 is a `verify_build` on `5f61237f` with no camera change). Read off the run list and the run logs on 2026-11-29; read them again before trusting this number. Before 847 this line named 726 for seventeen days and nineteen camera builds, which is the drift this paragraph is about. **726 was the build to film on** (2026-11-09 20:41 UTC,
  `baf487d`: round twelve's squat window, the unconditional capture salvage so a failed analysis
  still saves a row, and the traced-gap live gate; 725 was its `verify_build` on the same commit,
  the pair pattern this paragraph is about). **724 IS SUPERSEDED** -- the same round-twelve camera
  code with neither fix -- and it lasted under an hour, which is this paragraph's whole point.
  **THE BUILD ON SCOTT'S PHONE IS 720** (2026-11-08 05:30 UTC, `ac76663`: "the Anvil reads the
  rest of the app"; 719 its `verify_build`), which is what round twelve was FILMED on.
  Scott, 2026-11-09: "We are actually on build 720." **NONE OF THE FOUR ANVIL BUILDS CARRIES A
  CAMERA CHANGE** -- 718 `3e04c93` (the client half: the four tasks, the card, the coach's week,
  the print button; 717 its `verify_build`), 720 `ac76663`, 721 `5a3cbe9` (the slow channel's
  anchor) and 722 `0aa3173` (the growth input) -- so the camera in every one of them is build
  716's, and **the last camera-path commit on `main` is still `af7d4d3`** (verified with a
  `git log 1023bb6..origin/main --` over the tracker libraries, the tracker dialogs, the
  registry, the arbiter, the ledger and `ios/`: one hit, the unilateral side column, which IS
  716). So filming on 720 loses nothing against 721 or 722 whichever of those is a beta.
  Round eleven `1023bb6` is an ancestor of all four, checked rather than assumed.
  **TWO EARLIER VERSIONS OF THIS LINE WERE WRONG AND BOTH FAILED THE SAME WAY -- by naming a
  build from the last number written down here instead of reading the run list.** It said "714
  remains the one to film on", which is round TEN and misses round eleven's three fixes -- the
  supine-stature rule alone is the difference between a bench reading -12.6% and +2.5%; corrected
  to 718, which was true for ninety minutes and was already two betas stale when it was written,
  because 719/720 went out at 05:17 and 05:30 the same morning.
  **The rule this restates, twice over: the build to film on is the newest build that CONTAINS the
  newest camera commit, which is not always the newest build that ADDED one -- and the number is
  read off the iOS workflow's run list, never off this file.** The Anvil's server halves went live
  on Render with the same pushes and need no build. Before 720, **718**; before that, **716** (2026-11-06 19:59 UTC, `af7d4d3`: round eleven and the unilateral
  per-side rows; 715 was its `verify_build` on the same commit). Before it, **714** (2026-11-06
  13:33 UTC, `5003fef`: round ten -- a rep ends when the bar comes to rest, the RDL's whole window, the
  squat's 0.12 step, the jump's mean to the hip's apex -- plus the day-wipe save fix (`09b931f`)
  and the Forge-code removal for App Review's third rejection; 713 was its `verify_build` on the
  same commit, which passed Apple's own `--validate-app`). Scott lifted the hold with "Push all and
  upload". **714 is still the build to film on, and it was RESUBMITTED to App Review on 2026-11-06 in place of 695** (Waiting for Review as of 14:40 UTC, with the reply naming the removal, the Upgrade screenshot replaced, and the review notes carrying no Forge code).
  Before 714, **712** (2026-11-05 ~20:20
  UTC, `3ac2b34`: round nine -- the squat's own drive onset 0 and smoothing 130, the RDL's
  sample-starvation rule and own drive onset 0.02, the jump's hip peak on the set, `liftRecord`
  and `bodyWitnessTrace` in the export; 711 was its `verify_build` on the same commit).
  Before 712, **710** (2026-11-05 16:36
  UTC, `4c30e37`: round eight -- the direction rule corrected, every descent-fitted velocity
  override removed, the squat's own drive onset 0.02; 709 was its `verify_build` on the same
  commit). Before 710, **707** (2026-10-31 19:19 UTC, `37867e3`:
  round seven -- the bench's own peak cap 1.6, the press's own drive onset 0.12, the plate's
  confidence floor; 706 was its `verify_build` on the same commit, and 708 a `verify_build` on
  the audit fix `e58737c`); the round-seven velocity numbers in 707 were fitted on the lowering
  (see "ROUND EIGHT" below). Before 707,
  **705** (2026-10-30 20:53 UTC, `bfcc130`: round five -- a yardstick that would convict most of
  the rulers stands down, the press's own drive onset 0.08; 704 was its `verify_build` on the same
  commit). Before it, **703** (2026-10-30
  20:07 UTC, `87aa268`: round four -- the bench's own drive onset 0.03 and smoothing 200, the
  Pendlay row's own depth uncertainty 0.6; 702 was its `verify_build` on the same commit). Before it, **701** (2026-10-30
  01:00 UTC, `980fcd4`: round three -- the box ruler corrects the landing numbers only and the
  hip's drive keeps the floor scale; 700 was its `verify_build` on the same commit). Before it, **699** (2026-10-30 00:09 UTC, `ad319e1`: round
  two on 697 -- the Back Squat's own `heightRulerUncertainty` 0.11, a plate that has to agree
  from both ends before it joins the blend, the jump's uncorrected hip velocities in the export;
  698 was its `verify_build` on the same commit). Before it, **697** (2026-10-29 evening, `6d8f259`: the Romanian
  Deadlift's own numbers in `FITTED_OVERRIDES`, the weighted 3D-pose collapse, the replay harness
  reading each lift's record, the jump's raw hip peak; 696 was its `verify_build` on `ccdeba5`,
  and the beta picked up one server-only seed commit merged in between, `cc5d2bf`, which changes
  nothing in the binary). Before it, **695** earlier the same day (`039ae04`, a legal document
  opened inside the app wears the app's nav bar so it can be left; 694 was its `verify_build`),
  which is the build submitted to App Review. Before it, **693** the same day (`bcd3b74`, the in-app Privacy
  Policy and EULA links on every purchase surface for the second App Review rejection; 692 was
  its `verify_build`) -- a dead end on the phone the moment a link was tapped, which 695 fixes.
  Before it, **691** (2026-10-24,
  `52c3d89f`, the security audit's recommendations plus the role survey's client commits since 686; 690
  was its `verify_build`, and 687-689 were the other session's `verify_build` runs on its client
  commits). Before it, **686** (2026-10-23, `a0ef9305`, the eighteen-commit batch including four
  held calibration commits; 685 was its `verify_build`), and before that **673** (2026-10-15, `34574c60`, the billing sweep's client halves
  and the twenty-commit backlog; 672 was its `verify_build`), and before that **657** (2026-10-09,
  `8364564e`, the retrained detector) was the newest for six days while 658-672 were all
  `verify_build` -- which is how the app came to be twenty commits behind. 674-684 were all
  `verify_build` runs too, which is why 686 follows 673 with twelve numbers between them. Runs 652-655 were that day's four
  calibration betas and **656 was the `verify_build` on the `.mlpackage` swap** -- the archive, the
  signing and Apple's own `--validate-app` all passed on the new model before the upload was
  spent, which is what makes a native change safe to ship rather than hopeful.
- **THE QUEUE IS EMPTY AS OF BUILD 657** (2026-10-09). Five betas went out this day, each one
  calibration work and so exempt from the batch, each uploaded on commit:
  - **652** `e044c56d` -- `plateBoxToExpectedRatio` and `capture-repeatability.ts`: the diagnostic
    that says whether a detected box is the right SIZE, with no sensor needed, which is what made
    everything after it scoreable on an ordinary day.
  - **653** `cb67688a` -- a lone plate no longer takes the whole scale (the build-594 guard was
    counting voters after the 3D-pose collapse). Row set 2: **-60.5% -> -1.1%**.
  - **654** `d283ec85` -- the grip says when the shoulder span cannot be right, carried as
    uncertainty and floored. Row set 1: **+23.1% -> -7.4%**.
  - **655** `b88d8850` -- 654's own regression, found within the hour: loosening a ruler was
    buying it the power to drag others into a cluster. `MAX_SCALE_AGREEMENT_TOLERANCE`.
  - **657** `8364564e` -- the retrained CoreML detector (box 2-7x too big -> 1.01-1.03x on
    held-out data) and the plate stating the detector's own measured noise. **656 was its
    `verify_build`.** This is the build to film on.
  Across the nine sensor-paired takes of the day, median absolute error **10.6% -> 5.4%** and
  worst case **60.5% -> 20.7%**. The row is the one lift still outside 15% and the retrained
  detector is the only remaining candidate for it; what proves or disproves that is one filmed
  set, read off `plateBoxToExpectedRatio`.
- **ROUND TWO ON 697 SHIPPED THE SQUAT'S OWN NUMBER AND THE PLATE RULE, AS BUILD 699**
  (2026-10-29 evening, `ad319e1`; 698 was its `verify_build`, 699 the beta, uploaded 00:09 UTC
  2026-10-30; calibration work, uploaded on commit). Scott filmed all
  three lifts on 697: squat -1.3% (its own `heightRulerUncertainty` 0.11 is the small step, ~+1%
  on the ledger's six squat rows and nothing else), RDL -34.2% from a plate boxed 1.63x too big
  and admitted from the body rulers' end (`scalesAgree` asks a plate from both ends now; without
  it the square-on take reads -1.9%), the jump's hip velocities carried uncorrected beside the
  box-corrected ones (no number moved: the two sets disagree). Status board and
  docs/camera-tracking-notes.md "Round two, 2026-10-29" have the numbers.
  **QUEUED, NOT YET FIXED: the device-approval sign-in storm.** After approving a new device from
  the email, the phone POSTed `/api/auth/device-approval/complete` about fifty times in one
  second (one 200, the rest 409 then 429) and then showed the Sentry "Something went wrong"
  screen; Reload signed in. Read off the Render log 2026-10-29 19:46:45. The burst is a render
  loop around `DeviceApprovalStep`'s claim effect; the crash follows it. Not reproduced yet (no
  DOM test environment in the unit suite); fix queued behind the calibration round.
- **ROUND THREE, 2026-10-30: THE BOX RULER MEASURES THE LANDING; THE HIP'S DRIVE KEEPS THE FLOOR
  SCALE, AS BUILD 701** (`980fcd4`; 700 was its `verify_build`, 701 the beta, uploaded 01:00 UTC;
  calibration work, uploaded on commit). Scott, on
  round two's "the next two box sets decide which the sensor tracks": "Can we make the sensor
  track what we want it to track? Why are we leaving it up to the sensor?" He was right: the OVR
  on the hip measures the hip, full stop, and the choice was Forge's. The 697 export decided it --
  the height ruler read the SAME scale on the two box sets as on the two squats filmed from the
  same spot (0.0031-0.0034 on all four), while the box-rise ratio (1.20 / 1.22) asked the jump's
  floor to be 20% further away than the squat's. It cannot be; the ratio is the LANDING sitting
  nearer the lens than the takeoff. So `applyBoxRiseCorrection` divides the landing numbers (net
  rise, peak height, clearance, the flight-rebuilt height) and no longer the countermovement,
  which was measured on the standing frames at the floor; `applyGravityCorrection` still scales
  the drive because it measures one spot. Hip peak against the OVR: set 2 -15% -> **+2%**, set 1
  -29% -> -13%; the mean reads +15% / +7%, which is the concentric window and the next jump lever.
  A RULE about which spot a ruler measured, so `FITTED_OVERRIDES` is untouched and no squat or
  RDL number can move (the change is inside `jump-tracking.ts`; the fixture and ledger replays
  are bit-identical). `jump-countermovement.test.ts` drives both rulers and reads the source with
  comments stripped; putting the division back reds two cases. See docs/camera-tracking-notes.md
  "Round three, 2026-10-30".
- **ROUND FOUR, 2026-10-30: BENCH, PENDLAY ROW AND SHOULDER PRESS ON 701; THE BENCH AND THE ROW GET
  THEIR OWN NUMBERS, THE PRESS WAITS ON ITS SENSOR SCREEN, AS BUILD 703** (`87aa268`; 702 was its
  `verify_build`, 703 the beta; calibration work, uploaded on commit). Scott filmed set 1
  of each at 8 reps and sent the OVR screens for the bench and the row. **The bench's scale landed
  for the first time (+3.2%) because the retrained detector's plate was finally the ruler on a real
  take** (`plateBoxToExpectedRatio` 0.919, locked 251 frames, 86% of the blend) -- the 657 retrain
  read on a bench, three weeks on. Its velocities were the WINDOW: the mean has read +6..+16% HIGH
  on every clean bench take in the repo at the shared `DRIVE_ONSET_FRACTION` 0.04 (fitted 10-07
  across five movements, on duration), so `FITTED_OVERRIDES["Bench Press"]` carries
  `driveOnsetFraction` 0.03 (four clean takes: bias +10.7% -> +5.2%, every take the right way, every
  rep count unchanged; 0.02 is their zero-bias point and the NEXT step, held back because the one
  trace-poor bench in the corpus pays 15 points there and 6.5 at 0.03 -- the dropout ratchet caught
  it) and `velocitySmoothingMs` 200 (fitted on ONE take at 165; peak bias +7.2% -> +3.2%, 210+
  costs the takes that were right). A bench peak CAP was swept and rejected: it caps half the reps. **The row
  read -10.8% because its depth ruler read -64%** and the collapse carried half of it; the row's own
  `depthRulerUncertainty` 0.6 -- the RDL's hinge statement about the same instrument -- takes it to
  +0.6% and the three 10-09 rows from -7.3/-1.1/-17.5 to -2.7/-2.4/-15.2. **With the scale right the
  row's velocities get WORSE** (mean ~+39%), because the segmented phase is already shorter than the
  sensor's concentric: the bottom of a Pendlay rep is a hand at the plates (172 frames under the
  wrist floor). Trace fault, recorded, no number reaches it. **The press has no sensor numbers and
  nothing was fitted**; its eighth rep is in the trace and was folded into the downward re-rack,
  which the RDL's 7-of-8 shares -- a shared segmenter rule, next. Ledger rows for the bench and the
  row; `ovr-2026-10-30-every-lift-reads-only-its-own-record.test.ts` pins that the bench's numbers
  reach the bench trace and not the row's or the press's, and the row's depth reaches the row's
  blend and not the bench's. `the-drive-window-was-fitted-on-thirteen-sets.test.ts` replays its
  sweep at the shared smoothing on purpose. See docs/camera-tracking-notes.md "Round four".
- **ROUND FIVE, 2026-10-30: SET 2 OF THE ROW AND THE PRESS, THE PRESS'S FIRST SENSOR NUMBERS; A
  YARDSTICK THAT CONVICTS MOST OF THE RULERS STANDS DOWN, AND THE PRESS GETS ITS OWN WINDOW.**
  Scott sent the set-2 OVR screens and a fresh export (the two set-2 captures ran on 703; bench set
  2 has a sensor screen and NO Forge capture in the export). **THE PENDLAY ROW'S SET 2 SHIPPED
  +52.8% BECAUSE THE GRIP YARDSTICK THREW OUT THE TWO GOOD RULERS.** `rejectImplausibleScales`
  read a grip of 52.7 units on a 69.8-unit shoulder span -- a grip NARROWER than the shoulders
  (0.755), the only such ratio in the corpus, on a take where half the bar points were a lone hand
  carried -- and rejected the 3D bone (implied grip 7.5in) and the depth ruler (4in); the shoulder
  span shipped alone, 53% high. The two it rejected collapse to within 3% of the sensor. **The fix
  is a RULE, shared: a yardstick that would convict a strict majority of the rulers abstains**
  (the existing "never reject everything" clause, extended from unanimous to majority; a lone
  outlier at 1 of 2 or 1 of 5 is rejected exactly as before). At the row's record the take reads
  **+2.85%**; the only other rejection in the whole corpus is the 10-01 squat's plate at 1 of 5, so
  nothing else moves. Recorded as `calibration.scaleYardstickAbstained` (schema, report line
  "Yardstick stood down") so an admitted candidate and one nobody questioned are not the same
  blank. A grip/shoulder RATIO threshold was considered and rejected: a close-grip bench sits at
  0.7-0.95. **THE PRESS: set 1 ROM +1.3% with the mean -13.5%, set 2 ROM -8.1% (a trace with 28
  dropouts) with the mean -2.7%.** The OVR counted a NINTH rep on set 1 that is the bar being
  lowered to the floor (35in at 0.61 m/s); the sensor numbers are over the eight real reps.
  `FITTED_OVERRIDES["Barbell Shoulder Press"]` carries `driveOnsetFraction` 0.08 (sweep on both
  sets and the 10-02 push-press fixture: 0.04 -13.5/-2.7/-3.8, 0.08 -3.8/0.0/+2.9, 0.10
  -0.1/+2.7/+2.9; rep counts unchanged at every value; 0.10 is the next step if the next press
  reads low). Smoothing stays shared: 200 costs the press peaks 6-8 points where it bought the bench
  4. 7 of 8 on both press sets; `edgeOversizedAmplitudeRatio` and the logged count do not recover
  the eighth (and `loggedReps: null` returns 2 on set 2) -- the fold is the segmenter's downward
  re-rack, shared with the RDL, next round's rule. Ledger rows for all three sets (the row's with
  `shippedUnderDefect` and its own `shoulderSpanSpreadFraction`, which the live replay now states
  as `max(floor, spread)` the way the phone does); `scale-plausibility-grip.test.ts` drives the
  rule off the take's own numbers, the lone-outlier and exact-half cases, and the height yardstick
  by the same rule; the every-lift test pins that the press's window reaches the press trace and
  the row's record lands set 2. See docs/camera-tracking-notes.md "Round five, 2026-10-30".
  Calibration work, uploaded on commit as build **705** (704 was its `verify_build` on `bfcc130`).
- **THE QUEUE IS EMPTY AS OF BUILD 720** (2026-11-08 05:30 UTC, `ac76663`: the Anvil reading the
  rest of the app -- the 53 declared inputs get a caller, the day-context line, the grouped
  blanks; 719 was its `verify_build` on the same commit). Before it, **718** the same morning
  (`3e04c93`, the Anvil's client half -- the four tasks, the agreement, the dashboard card, the
  coach's week and the PDF button. Scott: "lets upload all to forge and see what it looks like
  when it lands", which is what a beta is for; 717 its `verify_build`). Before that, **716**
  (round eleven and the per-side unilateral rows, 715 its `verify_build`), then build 714 and the
  entry below. **721 `5a3cbe9` and 722 `0aa3173` are the slow channel's anchor and the growth
  input**, each a single run on its own commit; neither carries a camera change, so the camera on
  720 and the camera on 722 are the same code.
- **THE QUEUE WAS EMPTY AS OF BUILD 714** (2026-11-06: round ten, the day-wipe save fix and the
  Forge-code removal, held behind 712 on Scott's word and released with "Push all and upload").
  Before it, 712 (round nine), 710 (round eight), 707 (round seven) and 705 (round five); nothing
  waited behind any of them.
  Before it, **703** (round four). Before it, **701** (round three). Before it,
  build **697** (2026-10-29 evening, `6d8f259`; 696 was its
  `verify_build` on `ccdeba5`). Calibration work, uploaded on commit: the RDL's first per-lift
  record (`depthRulerUncertainty` 0.6, `maxPeakToMeanRatio` 2.5), the weighted 3D-pose collapse,
  the replay harness resolving each capture's own record, and `concentricPeakVelocityRawMps` on
  the jump. **Scott films Back Squat, Romanian Deadlift (square-on) and Box Jump on 697 beside
  the OVR; the next session reads that export against the status board's "Next" list.** His
  standing instruction for that session, 2026-10-29: "change something on all lifts after this
  round. 1.5% is good but I want to make it 0% and steady" and then "Small changes. .001%
  changes" and "If you have to do multiple changes that's fine, but until we get to 0% I want to
  keep making small adjustments on everything to remain steady and confident" -- one or several
  per-lift adjustments each for squat, RDL and jump, every one small, each costed on the ledger
  and the fixture replay to prove the other two lifts do not move, repeated take after take
  until each lift reads 0%. Before 697:
  **695** (2026-10-29, `039ae04`; run 694 was its `verify_build`,
  which passed Apple's own `--validate-app`), the App Review build. Two uploads the same night, both for the second App
  Review rejection (see "1.0 WAS REJECTED A SECOND TIME" below): **693** (`bcd3b74`, 692 its
  `verify_build`) carried the in-app Privacy Policy and Terms of Use (EULA) links and the monthly
  auto-renewal sentence on every purchase surface, the Account Settings legal row and the More
  menu's Terms & Privacy entry (`59825a1`); **695** carries `LegalPageChrome`, because on 693 a
  tapped EULA had no way out but the Forge mark (`039ae04`). Nothing else was waiting: 691 had
  cleared the queue five days earlier. **695 is the build submitted to App Review in place of
  691 and 693** (submitted 2026-10-29, nine items, not expedited). Clear this entry on the next
  upload rather than adding to it.
- **THE RDL'S +12% IS THE 3D-POSE COLLAPSE, AND NO CONSTANT MOVED FOR IT** (2026-10-19, the
  first calibration session on the admin account; three lifts beside the OVR -- Back Squat,
  Romanian Deadlift, Box Jump, and only those three).
  **THE PIPELINE DID NOT CHANGE SINCE `e40ea299` (2026-10-09); THE INPUT DID.** `heightIn` 75
  reached the athlete row for the first time today (the four-gate profile-dialog fix earlier the
  same day), which switched ON the `height` ruler and the `shoulder_width` ruler and changed
  `body_3d` and `depth` through `correction = 1.905 / 1.80 = 1.0583`. **So an RDL that read -3.7%
  on 10-08 reads +12.0% today with no code change between them** -- the 5%-then-40% shape Scott
  named, caused by a new input rather than drift, and invisible to every test because no test has
  a height on file. **The accuracy ledger is the answer to that and is BUILT as of
  2026-10-23** (`shared/accuracy-ledger.ts`; see "THE LEDGER, AND THE TWO GUARDS THAT CERTIFIED A
  BLEND NO BUILD EVER PRODUCED" below): a committed row per sensor-paired take carrying its INPUTS
  (every ruler's stated uncertainty, whether the height ruler voted, the shipped scale, both
  ranges of motion) beside its error, so the next jump is attributable in one read. Four rows
  today and none of them this session's -- these takes' own inputs are still unrecorded, and a row
  for them wants the export rather than a back-guess.
  **The collapse IS the whole error, measured.** `body_3d` is **-1.1%** of the scale the sensor
  requires and `depth` **+27.1%**; they are one sensor and vote once at their geometric mean
  (Rule #3, build 578), which is **+12.1%** against a blend of +12.0%. Set 1 repeats it exactly
  (-0.8%, +35.3% -> +15.8%, blend +16.4%). **The Back Squat is the control and reads -1.5%** only
  because a standing lift keeps its height ruler and its `shoulder_width` reads 6.6% LOW, dragging
  the blend off the same +13.5% collapse; the hinge has no witness on the other side, so it is left
  averaging a good reading with a bad one. Replays reproduce every shipped `scaleFactor` to eight
  decimals.
  **TWO FIXES WERE MEASURED AND BOTH REJECTED, and the numbers are in the notes so nobody retries
  them blind.** Carrying the in-plane value and stating the pair's split as uncertainty takes the
  RDL to 7.6% / 12.9% and **reds three pinned OVR guards** (`a-lone-plate-never-takes-the-whole-scale`
  twice, `height-ruler-uncertainty`) -- it moves takes already measured against the sensor, so its
  cost is known and negative. Widening the collapsed witness's uncertainty alone changes nothing
  (the RDL has two voters and `MAX_SCALE_AGREEMENT_TOLERANCE` already caps the window at 0.4) and
  makes set 1 worse. **`FITTED_OVERRIDES` stays empty.**
  **What ships is one diagnostic**: `collapsedPose3d.disagreement` (high over low, order-independent)
  and `.higher` (which of the pair read high -- `depth` on all four takes, which is the pattern to
  watch). Records and gates nothing (Rule #1); the collapse is byte-identical and the test asserts
  the RDL's scale with the field ignored. Two weeks of exports carried both input scales and nobody
  divided them.
  **AND `depth` READS HIGH ON ALL FOUR TAKES** (+27.1 / +35.3 / +22.1 / +13.9%), with a mechanism:
  `DEPTH_RULER_BIAS` (0.9) was fitted 2026-09-29 when no height was on file and the correction was
  1, and `inPlaneSamples` multiplies the wrist depth by the correction exactly as it does a bone.
  **A hypothesis with four same-day points, NOT a fit** (Rule #6) -- 1.0583 does not account for
  +27% alone.
  **ALSO FOUND, label not code: the box jump's gravity ruler stood down on a jump squat.** `usesBox`
  reads `boxHeightIn` on the exercise row, so a jump squat logged against Box Jump is modelled as a
  jump onto a box and the gravity ruler correctly abstains (build 619). Clear `boxHeightIn` or film
  it against an exercise with none. And **`measuredPosture.torsoFromVerticalDeg` reads 1.53 on a
  hinge** where an RDL approaches 90 -- worse than the 7.13 flagged on 10-08, and the one
  independent check that a posture LABEL matches the posture FILMED. Open, named, not fitted.
  **NOTHING IN THIS SESSION TOUCHED THE PENDLAY ROW**, asked directly by Scott ("we are only
  testing squat, box jumps, and rdls, you don't have data to ship to pendlay") and he is right.
  The leak that exists runs the other way: the grip floor (`d283ec85`) and
  `MAX_SCALE_AGREEMENT_TOLERANCE` (`b88d8850`) are NUMBERS fitted on Pendlay takes on 10-09 and are
  SHARED, so they reach all three lifts he is filming. By this file's own rule that is the defect
  shape; the lone-plate corroboration count (`cb67688a`) is a RULE and may be shared. Recorded, not
  moved on a filming morning.
  See docs/camera-tracking-notes.md, "The RDL's +12.0% is the 3D-pose collapse". Calibration work:
  uploaded on commit.

- **EVERY SET OF A UNILATERAL EXERCISE IS TWO ROWS, ONE PER SIDE, EACH FILMED ON ITS OWN**
  (2026-11-06, same session as round eleven). Scott: "I wanted to do the row to the side, but
  can't because I can't get the other side, on the videos, we need to add a way to film the right
  side and the left side individually, the exercises ask for it, we need to build that into the
  system, every set, every rep, every unilateral exercise needs to have a way to film both sides
  separately." The 11-06 row is the argument: the OVR rode the dumbbell across both arms (41.3cm on
  one, 47.1cm on the other) and nothing recorded which arm the camera saw.
  **THE SHAPE IS THE DATA MODEL'S OWN.** `workout_set_entries` is already one row per effort, so a
  unilateral prescription of "3 x 5 each side" builds SIX rows -- set 1 left, set 1 right, set 2
  left, ... -- and each carries the new `side` column (`body_side`, nullable; `shared/unilateral-
  sides.ts` is the rule: `setRowCountFor`, `sideForNewSet` -- odd rows left, even rows right, so a
  pair stays a pair however rows are added -- `pairIndexFor`, `setRowLabel`). The athlete logs each
  side's reps (a left arm doing 8 and a right doing 7 is worth knowing), the screen labels the pills
  "Set 1 · Left" / "Set 1 · Right", and the AV bar tracker is handed the row's `side` as the hand
  the athlete says is working: it is recorded as `trace.declaredSide`, the working-hand rule still
  MEASURES which wrist travelled (the measurement wins the point, the declared side fills in where
  the take cannot say), and `trace.workingHandDisagreesWithDeclaredSide` is written when they
  differ -- a Vision left/right swap and a mis-tapped side both exist and neither refuses a take.
  **A ROW SAVED BEFORE SIDES EXISTED STAYS NULL AND IS SHOWN AS "side not recorded" -- never
  back-filled**, because which arm the camera saw is a fact about the take and not a guess; a
  bilateral lift builds exactly the rows it always did and its `side` is null. The column is a
  non-camera column (`NON_CAMERA_SET_COLUMNS`), the save schema takes it optionally so an older
  client still saves, the reconciler adds it after the `body_side` type (proven on a fresh database
  and idempotent on a second run), the coach's exercise analytics and the admin capture export
  select it, the tracking report prints "left side" in the set header, and the day's read-back
  carries it relationally. `shared/unilateral-sides.test.ts`,
  `client/src/lib/a-unilateral-set-carries-its-side.test.ts` (the path, comments stripped) and
  `server/a-unilateral-set-keeps-its-side.itest.ts` (real Postgres: the parse keeps it, the insert
  writes it, the day and the export read it, the report prints it, a re-save keeps it, an older
  client and a bilateral lift store null). **What this does NOT do, named:** the coach's athlete
  views still show set rows by number (a unilateral exercise shows six), with the side only where
  the row is labelled by the helper; a second filmed row take -- the first on the working-hand rule
  with a declared side -- is what gives the row its first ledger row. Client plus a server column:
  `verify_build` then `beta` with round eleven when the hold lifts.
- **2026-11-11: VELOCITY ZONES, HARDY AND THE SHEET'S MICRONUTRIENTS SHIP IN ONE BUILD.** Scott:
  "build them both, then upload all 3 into one build." (1) Velocity zones (`velocity_zones`,
  `shared/velocity-zones.ts`, `server/velocity-zones.ts`): a target bar speed per athlete per lift;
  each camera set's mean velocity is tagged in zone / slow / fast on the open exercise card with a
  −20% drop tag and the camera caveat; a coach sets a coached athlete's zones (athlete page, Bar
  Speed tab, or a whole team) and sees a Bar Speed dashboard card listing only athletes worth a
  look; a Free Agent, coach or admin sets their own; a coached athlete cannot; Free Agents get one
  suggestion at a time that changes nothing. (2) Hardy, first version (docs/hardy/README.md): search
  for everyone, answers in a sentence for adults where AI help is already allowed, never a coached
  athlete or a minor (counsel question open), the admin report behind a floor of 10. (3) b728ac1,
  the photographed nutrition sheet reads every micronutrient. `hardy_question_events` and
  `velocity_zones` are new tables, proven on a fresh database and idempotent on a second run.
  The AI answer path was NOT exercised end to end here (no AI key in this sandbox); search, the
  refusals, the recording and the report were, in a real browser and on real Postgres.
- **2026-11-13: BUILD 754 IS VERSION 1.0.1, AND TWO THINGS STOOD BETWEEN 741 AND IT.** 749, 752
  and 753 never reached TestFlight. (1) "A required agreement is missing or has expired": Apple
  had posted an updated agreement only the Account Holder can accept (Scott, developer.apple.com
  Account / App Store Connect Business). Read the upload step's log before blaming the build:
  archive and signing passed every time. (2) Error 90062: once Apple APPROVED 1.0 the 1.0 train
  closed, so every new build needs a higher `MARKETING_VERSION` (project.pbxproj, both
  configurations). It is 1.0.1 now; the build number stays the run number. Bump it again after
  each App Store approval. 754 carries the authenticator door and the 12 commits since 741.
- **2026-11-14: FIVE THINGS OFF SCOTT'S PHONE.** (1) **Exercise search knows nicknames and typos**
  (`shared/exercise-search.ts`, used by the picker and the library page): `NICKNAMES` (rdl, ohp,
  pullup, bss, db, kb ...), one letter off at four letters and two at seven, best answer first,
  `FIRST_CHOICE` puts the plain lift on top ("shoulder press" -> Barbell Shoulder Press, "squat" ->
  Back Squat). The test reads the real names out of seed.ts, so a nickname naming nothing fails.
  Add a nickname by adding a line to `NICKNAMES`. (2) **The Add Exercise list scrolls with the
  keyboard up**: dragging the results puts the keyboard away (what was typed stays), and the sheet
  is `100dvh`. Seen working in Chromium with touch; NOT confirmed on an iPhone. (3) **Hardy's button
  is drawn on the body** (a portal), because Scott did not see it as admin on the phone; the cause
  was not reproduced, so this is the likeliest fix, not a proven one. (4) **The plans screen's
  All Classes card no longer touches Basic** in the iPhone app (`mt-6` on the store grid).
  (5) **The exempt list** (More -> Billing, top card; `exempt_emails`, `/api/admin/exempt-emails`):
  an admin types an email and that account never pays (it sets `isBetaAccount`, which every
  paywall and the plan wall read); an address with no account yet is comped at signup
  (`storage.createUser`); Remove puts the account back to needing a plan. Addresses live in the
  database, never in this repo. `the-exempt-list.itest.ts`. New table, proven on a fresh database.
  **An assistant coach on the list gets their own tools too** (2026-11-15, `coachMayUseOwnTools`
  in routes.ts): the camera, skill recording, the coach AI routes, the digest and Coaches Corner
  read the program's plan OR the coach's own comp. Athletes still follow the PROGRAM's plan
  (`athleteHasPayingCoach` keeps `coachPlanIsActive`), so comping one assistant comps nobody on
  the roster, and the head coach is untouched. A HEAD coach on the list still covers the roster.
- **2026-11-14: NO NEW ACCOUNT GETS FREE TIME BY SIGNING UP.** Scott: "no new account gets 14 days
  free, we have a 30 day coupon." `createTrialSubscription` still writes the signup row (every
  purchase path and code looks for it) with a trial that is already over, for Free Agents and
  coaches alike. So a new Free Agent is `planRequired` from the first request: the plans screen
  after signup, sent back there from any other page, training writes 402 until a plan is bought.
  Free time comes only from a code, which on the website takes a card on the order ($0 today). A new
  coach has no camera or AI tools until a plan or a code. Accounts created earlier keep the trial
  they were given. The landing page, the welcome pop-up and the plans screen no longer promise a
  trial; "Decide later" is gone. This reverses the 14-day trial lines in the 2026-11-13 entries.
  Walked through the real signup form in a browser; `a-plan-is-what-opens-the-paid-things.itest.ts`.
- **2026-11-14: AN ADMIN CAN END A CODE.** Scott: "how do i delete or expire coupon codes through my
  admin page?" There was no way. More -> Billing -> Redeem codes has an End code button per row
  (`POST /api/admin/redeem-codes/:id/end`, `storage.endRedeemCode`): the row is kept and its expiry
  set to now, so every place a code is typed refuses it, and Stripe's promotion code is switched off
  (`endStripePromoForCode`, best-effort; the coupon is left so a discount already running keeps
  running). Not undoable. A case in `the-first-week-live-fixes.itest.ts`; watched in a browser.
- **2026-11-14: THE SCREEN AFTER SIGNUP ASKS FOR THE PLAN IN WORDS.** Scott signed up on the website
  and landed on the plans (Render log: signup, then the plans screen, no plan tapped): "it didnt ask
  me what i wanted my subscription to be ... i couldn't select it". The screen was titled Upgrade
  and the order was drawn three cards below the button that opened it. With `?welcome=1` it is
  titled "Choose your plan", says "Last step: which plan do you want?", offers "Decide later" (the
  trial is unchanged), choosing a plan scrolls the order into view, and the two first-run camera
  pop-ups wait for the next screen. Walked through the real signup form at 390px and 1280px.
- **2026-11-13: A FORGE CODE CAN BE LOCKED TO ONE PLAN.** Scott named a code per plan and asked to
  "lock each code to its plan on the website." `redeem_codes.applies_to` (a Free Agent tier id,
  `coach`, or null for any plan; `PROMO_TARGETS` in `shared/promo-codes.ts`), chosen on the admin
  form ("Works on any plan" is the default, and every older code). `checkoutCodeFor` takes the
  plan being bought and refuses a code for another plan with its plan named; `redeemPromoCode`
  refuses a coach code to an athlete, an athlete plan's code to a coach, and a plan-locked code
  to an account not on that plan (so it is never turned into free time with no plan behind it).
  The Stripe coupon is created restricted to that plan's product (`applies_to.products`), so the
  same word typed into Stripe's own box on another plan's checkout takes nothing off; with no
  Stripe price for the plan no unrestricted coupon is made in its place. A code cannot be edited
  after it is created (the coupon's restriction is fixed at Stripe), so a code made before this
  stays "any plan". Four cases in `the-first-week-live-fixes.itest.ts` (three mutations caught)
  and four in `a-plan-change-keeps-the-code.test.ts`. One admin client file: `verify_build`.
- **2026-11-13: A PLAN CHANGE KEEPS THE CODE, AND THE WEBSITE STOPPED TALKING PRE-LAUNCH.** (1) A Free
  Agent already paying by CARD who picks another plan has the price changed on the subscription they
  have (`switchFreeAgentTierInPlace`, `POST /api/billing/switch/free-agent-tier`), not a second
  checkout: the discount lives on the subscription, so it carries with its end date, and the receipt
  says "Code X stays on: free until DATE" (`currentPlanDiscount`, read from Stripe). No card
  subscription: the ordinary checkout with the coupon box. Not run against real Stripe; arguments
  pinned by `a-plan-change-keeps-the-code.test.ts`. (2) The marketing footer reads "Get Forge news
  and offers" / "Sign me up" and links the App Store page from `VITE_APP_STORE_ID`; the coming-soon
  card's own wording is unchanged (it only draws while signups are closed).
- **2026-11-13: FOUR MORE FIRST-WEEK FIXES, SHIPPED TOGETHER** (Scott: "Queue them all and ship them all
  together"). (1) **An admin posts and unposts their own programs** (`programs.is_published`,
  `programIsVisibleTo` in storage.ts is the ONE rule for the list, the detail, assigning and the Free
  Agent's read; `POST /api/admin/programs/:id/published`; a Post / Unpost row on the admin program
  card). A program an admin creates starts UNPOSTED; existing ones stayed posted except the three
  Scott named, unposted once by the `unpost_admins_own_programs_2026_11_13` one-shot (name match on
  kim / lower body camera / upper body camera). Skill programs have no such switch yet. (2) **A Forge
  program is editable on screen and a save makes the reader's own copy** (program-builder.tsx:
  `ownsProgram`, "Save as my copy", POST not PUT, day ids dropped, the original never written; a
  program only looked at is not copied when added to the calendar). (3) **Signup asks first and last
  name** and stores them as one "First Last" name. (4) **A new Free Agent lands on the plans**
  (`/athlete/upgrade?welcome=1`), and on the WEB picking a plan opens a receipt with a coupon box
  (`shared/checkout-receipt.ts`, `checkoutCodeFor` in promo-codes.ts,
  `POST /api/billing/checkout/free-agent-tier/preview`). The accepted code's Stripe coupon goes on
  the checkout session (`discounts`, never beside `allow_promotion_codes`; `payment_method_collection:
  "always"` so a card is taken at $0), and the redemption is recorded when Stripe confirms. Free time
  is whole monthly bills: 30 days one, 60 two, 90 three; a 45-day code rounds to two. A Free Agent's
  code typed at signup is no longer redeemed there (that gave free time with no card); it rides to
  the receipt. A coach's signup code is unchanged. **The coupon box is never in the iPhone app**
  (Guideline 3.1.1, the third rejection): there the plans screen sells through the App Store and a
  discount is an App Store offer code. **NOT checked against real Stripe**: the session arguments are
  pinned by `checkout-session.test.ts`, no live checkout was run. `the-first-week-live-fixes.itest.ts`
  (8 cases, three mutations caught); all five screens watched in a real browser.
- **2026-11-13: THE MEDICAL CLEARANCE IS OPTIONAL FOR EVERY ATHLETE, SO A FREE AGENT NEEDS NO DOCUMENT
  TO TRAIN.** Scott, the week 1.0 went live, after a coworker signed up and could not open a workout:
  "free agents, don't need a medical waiver ... that was more just a coaches could upload to see it
  was there not necessarily a necessity." `medical_clearance` is `required: false` in
  `shared/required-documents.ts`; the row stays on both athlete checklists and can still be filed.
  A rostered athlete's participation waiver is unchanged and still required.
  `a-free-agent-trains-without-a-medical-letter.itest.ts` drives the real compliance route with
  enforcement on. Client half: `verify_build`, batches.
- **2026-11-13: THE REST OF THE COST AUDIT.** Scott: "fix the other things the audit found."
  (1) **Basic is sold as "No AI coach" and three AI features were open on it.** The meal photo
  carries `requirePaidAiAccess("strengthAi")`; the daily readiness note and the weekly summary
  answer null without it (they fire on a page load, so null and never a 402).
  `/api/athlete/entitlements` carries `aiCoach` and the food scanner's photo button reads it.
  **Left on every plan on purpose:** the exercise swap (Scott's standing decision), the pain
  substitution (the same family, and the safety case), and the goal suggestion and plain-word
  exercise search (cheap model, hundredths of a cent). **"Make this easier" is Free Agents only**
  (Scott, same day: "restrict make this easier to free agents only"):
  `/api/athlete/regress-exercise` carries `requireFreeAgent` and the workout card draws the
  button on `useIsFreeAgent() === true`. Regressions already recorded still show.
  (2) **A daily ceiling on model calls per account**, 200, asked inside `callAnthropic`
  (`server/ai-daily-limit.ts`) so a feature added later is covered. It answers empty and never
  throws (unawaited model calls would become unhandled rejections); the middleware beside it
  turns a failure caused by the ceiling into a 429 that names it. Admins and work outside a
  request are not counted. In memory, per instance: a ceiling against a runaway, not a meter.
  (3) **The six builder and teaching chats send their last 30 messages**, not the whole
  conversation (`server/ai-chat-history.ts`); each already sends the current program or
  guidelines in full beside the chat. (4) **The coach's form-flaw summary is asked once per set
  of counts** (`server/ai-answer-cache.ts`, keyed on its own prompt; a null is never kept).
  (5) **All 26 unlabelled model calls carry a `feature`**, so nothing lands under "unattributed"
  on the admin spend screen; the test discovers every call. (6) **Food name searches and found
  barcodes are remembered for a day** (a miss or an outage never is). (7) **Two dead boot tasks
  removed** from `server/index.ts`: a one-time video cleanup aimed at `athlete@forge.app` with an
  August cutoff, and a backlog count. `cleanupOrphanedVideoRows` stays (it reaches skill and
  comment files no foreign key does). `the-cost-audit-fixes-2026-11-13.test.ts` (22 cases, 13
  mutations each caught) and `the-cheapest-plan-has-no-ai.itest.ts`. One client file:
  `verify_build`, batches.
- **2026-11-13, later: EVERYTHING WITH A PRICE HAS A CHECKOUT, AND A TRIAL WARNS BEFORE IT ENDS.**
  Scott, answering the recommendation list: "there should never be a free plan"; "fix 6, should
  have a place to checkout, same with 7 make it accessible"; "a hey your account is going to run
  out in a few days you need to upgrade"; "we can't advertise that forge is online or else apple
  will get mad"; and no to ticking Beta on the App Review coach and no to an early build.
  (1) **Extra video storage is sold**: Free Agent add-on `video_storage` and coach add-on
  `coach_video_storage` (two ids on purpose: `users.addOnTerms` is one object for both sides, so
  the id sets stay disjoint). A purchase is OR-ed with the admin's tick in
  `accountHasExtraVideoStorage` (billing.ts); it never writes `hasVideoStorageAddOn`. The coach
  one covers the coach's OWN clips only. A coached athlete still cannot buy anything.
  (2) **Full Personalization is sold**: `COACH_PURCHASABLE_ADD_ON_ORDER` is
  `["full_bundle","coaches_corner","coach_video_storage"]`. This reverses "Full Personalization is
  not going to Apple" (2026-10-08). `/api/coach/entitlements` carries `unlocked`/`owned` per add-on.
  (3) **`server/trial-ending-job.ts`**: daily 17:00 UTC, one email three days ahead, once per END
  DATE (`subscriptions.trial_ending_notified_for`), only to an account the plan wall would stop.
  `plan-ended-email.ts` tells a coach when their band is cleared. **Neither email carries a link
  or names a website.** (4) `/signup?promo=CODE` fills the promo field, for the Instagram link
  (30 days = a `new_accounts` free-time code Scott creates). (5) The landing page and the plans
  screen say the trial is 14 days and a plan is needed after.
  **SCOTT'S TO DO, nothing sells until each exists:** Stripe Prices in
  `STRIPE_PRICE_FREE_AGENT_ADDON_VIDEO_STORAGE`, `STRIPE_PRICE_COACH_ADDON_FULL_BUNDLE`,
  `STRIPE_PRICE_COACH_ADDON_COACH_VIDEO_STORAGE`; App Store products `...addon.video_storage_v1`
  (its own group), `...addon.full_bundle_v1` and `...addon.coach_video_storage_v1` (Coach Add-ons
  group). The app draws a buy button only for a product the store returned, and the web checkout
  answers "not set up" without its Price. `a-price-has-a-checkout-and-a-trial-has-a-warning.itest.ts`
  (10 cases, three mutations caught). Native change (three product ids): `verify_build`, batches.
- **2026-11-13: A PLAN IS WHAT OPENS THE PAID THINGS (three fixes off the plan audit).** Scott:
  "delete the detailed tabs and fix 1, 2 and 3." (1) **A Free Agent needs a plan once the 14-day
  trial ends.** Nothing ever checked for Basic, so an unpaid account kept everything Basic sells.
  `server/free-agent-plan.ts` is the one rule: the plan wall in `routes.ts` answers 402
  `planRequired` to training writes (non-GET under `/api/athlete/` and Anvil checks, bar buying,
  codes, joining a coach, consents and settings), `/api/auth/me` carries `planRequired`, and
  `ProtectedRoute` sends the athlete to `/athlete/upgrade`, which says the trial ended. Nothing is
  deleted. **Never asked:** an athlete with ANY roster seat (parked included, so the off-season
  hold is unchanged), a comped account, a trial, any tier, and everybody while enforcement is off.
  (2) **A coach account needs a live plan** (`coachPlanIsActive`: `billingTier` on the PRIMARY's
  row, the 14-day coach trial, a comp or promo trial; an admin always) for the camera, skill
  RECORDING and the 18 coach AI routes (`requireActiveCoachPlan`); `/api/coach/digest` answers
  null. Building programs, the roster and the skill library stay open. (3) **A coached athlete's
  camera and skill recording follow the coach's plan** (`athleteHasPayingCoach`); history stays
  readable and a tier the athlete holds themselves still counts. There is NO roster cap (2026-10-11),
  so before this an unpaid coach could hand the camera to any number of athletes; an older line in
  this file saying an unpaid coach has "an athlete cap of zero" is wrong. Refusals are 403
  `coachPlanInactive` with a sentence, never 402 `freeAgentPaywall` (neither person can buy the
  program's plan on that screen, and the app may not point a coach at the web).
  **On deploy:** the beta coaches and Free Agents with no plan and no comp meet these, and the App
  Review coach account (no plan, on purpose) loses the camera and AI tools unless Scott ticks Beta
  account on it under More -> Users. `a-plan-is-what-opens-the-paid-things.itest.ts` (14 cases,
  three mutations caught); the wall and redirect were watched in a real browser. Client half:
  `verify_build`, batches.
- **2026-11-12: THE FREE AGENT'S EXERCISE LIBRARY TAB OPENS A LIBRARY, AND HARDY'S 50 A DAY IS
  ENFORCED.** Both found by the cost audit. (1) Scott gave every Free Agent the Exercise Library on
  2026-10-02 and the tab went back on the strip; `athlete/exercises.tsx` and `exercise-detail.tsx`
  went on drawing the "removed" card. They mount the shared `ExerciseBankPage` / `ExerciseDetailPage`
  on `/api/athlete` now, browse only (`showCreate={false}`, every row `editable: false`,
  `/athlete/exercises/new` goes back to the list), behind `FreeAgentGate`. Checked in a real browser
  on a seeded database. (2) docs/hardy said 50 questions a day and nothing counted.
  `takeHardyAsk` (server/hardy.ts) increments `hardy_ask_days` in ONE statement on the SERVER's day
  (never the `today` the phone sends), awaited before the logs are read or the model is asked; the
  51st answers 429 with a sentence. Search is not counted. Keyed by the report's keyed hash, so the
  row maps to nobody. New table, proven on a fresh database and idempotent on a second run. Client
  half: `verify_build`, batches.
- **2026-11-12: THE CAMERA'S MEMORY, LEARNED RULER TRUST AND THE BONE RULES -- BUILT, AND THE
  GATE ADOPTS NOTHING TODAY. HELD on the development branch (Scott: "build the rest and queue it
  I'm going to test the camera now").** Three of the four "make the cameras smarter" items; the
  fourth, labelling detector images, is his. `scripts/camera-memory.ts --write` is the one command
  a round runs after adding its ledger rows: it re-records `shared/witness-memory-on-record.json`
  (per lift, how far each ruler, each 3D bone and the object detector sat from the sensor; in the
  admin capture export as `witnessMemory`) and prints whether learned ruler trust
  (`shared/learned-ruler-trust.ts`, leave-one-out then the all-sets rule) or any 3D-bone rule
  (`client/src/lib/bone-rule-sweep.ts`, no lift may pay) may ship. **Measured on all 35 rows: both
  HOLD** -- learned trust is worse held out on every lift with five sets (squat 2.17% -> 4.58%)
  and no bone rule helps without hurting a lift. Do not re-propose either from the notes; the test
  pins the verdicts and reds when the evidence flips one. The memory's headline: an object of known
  size has voted in the scale on 7 of 35 takes and never on a squat. No camera number moved.
  Server half is one export key. See docs/camera-tracking-notes.md, "The camera's memory".
- **2026-11-12: "WHAT PEOPLE USE" (More -> What People Use, `/admin/feature-usage`).** Scott: "what if
  some of them aren't being used, can't be used, cant even be seen? ... i don't want to see who is
  doing the looking, just what they are looking at." Counts every page (as its route pattern), every
  API action (as its route template) and a fixed list of named tabs/panels (`UI_INTERACTIONS` in
  `shared/feature-usage.ts`), by kind of account and platform, with refused/failed, came-from and
  saved-from-this-page. Each row carries its likeliest WHY (no link in the code, nobody it is for was
  here, mostly refused, opened but nothing saved, too new). Gates: no account id, no id-bearing path,
  nothing typed; person-days via a daily-rotating hash deleted after the day; 7/28/90-day totals only;
  one-group views hide anything under 5 person-days (zeros always shown); admins and demo accounts
  out by default; 13-month retention; first-party only. **The counter must be mounted before ANY
  route** (`mountFeatureUsageCounter`, in index.ts and before `setupAuth` in routes.ts) -- the first
  version sat after setupAuth and the webhooks, so sign-in and Stripe/Apple were never counted;
  `feature-usage.itest.ts` reds if that order returns. The page list and its "linked" flag are built
  at build time into `dist/page-catalog.json` (`scripts/generate-page-catalog.ts`). First run found two
  pages nothing links to: `/admin/knowledge-base` and `/admin/research-exports`, both now shown as tabs
  elsewhere. Counting starts on deploy (web) and with the next iOS build (iPhone page/tab counts).
- **2026-11-11: A LIFT IS JUDGED ACROSS EVERY SET ON RECORD, NOT ITS NEWEST ONE.** Scott: "every
  week we start high, get it dialed in, then the next week they are high again." No leak (the ledger
  replay proves every sealed take holds); each round chose its step on one or two takes, and one lift
  reads 10-20% apart between takes with nothing changed. **The 5+ sets gate below was a Claude session's rule, not Scott's, and he cancelled it 2026-11-16 (RULE #7).** Rules in `shared/lift-standing.ts`: judged
  by average and spread over all sets; a scale setting moves only at 5+ sets and only if it lowers
  the average across all of them (`scripts/sweep-lift-setting.ts`, which shares the ledger's replay,
  `client/src/lib/ledger-replay.ts`); dialed in = 5+ sets all inside +-3%; bugs fixed on sight.
  `STANDING_ON_RECORD` is the ratchet. Filming stays one set of each lift per session (Scott's
  choice). And a one-arm lift's live take is re-read from the file when its working wrist was unseen
  past 1.0s (`wristGaps`, `maxLiveWorkingWristGapSeconds`); the hook also stopped dropping
  `arbiterTunables` at Record (inert: every lift holds the defaults). Native: `verify_build`, beta.
- **ROUND THIRTY-NINE, 2026-12-14 (the day's second round): SET 2 OF SQUAT, RDL, BOX JUMP ON BUILD 951, THE FIRST TAKES
  WITH ROUND THIRTY-EIGHT ON THE PHONE.** The squat's fitted-slope speed held (peak -1.1%). The RDL's arm check acted
  and the range still read 44.2cm against 56.52 (-21.8%): round thirty-eight's +0.3% was a simulation. The cause is the
  scale: the plate (known size) read right on average and was outvoted by three rulers that share the 3D skeleton (the
  stored skeleton, the 3D bone, and LiDAR's hand distance, which is floor distance times a 3D-pose ratio). **The stored
  skeleton now votes as a grain of salt until it earns its place** (Scott: "trust them as a grain of salt ... but take
  it into account"; `LIFTS_WHERE_THE_SKELETON_VOTES` empty, `SKELETON_UNEARNED_UNCERTAINTY` 0.3; earned per-lift bones
  vote first): RDL set 2 -21.65% -> -16.81%. Steps: squat depth 0.21, RDL shoulder floor 0.16, box jump 3D 0.2. **Scott's
  standard for the cameras: pure unison, every camera votes with trust it has earned, only overwatch above them.** The
  same day: **an earned plate is not outvoted** (`client/src/lib/plate-earns-its-vote.ts`): a plate that rode with the
  hands and whose box is a believable size joins the agreeing group (never alone); recorded on every bar lift as
  `calibration.plateEarnedVote`, acting only where `earnedPlateJoins` is 1 (the RDL). RDL set 2 -> -10.69%, no other
  row moves. Shipped to TestFlight with the queued multi-month billing and COACH90 work.
- **ROUND THIRTY-SIX, 2026-12-08: SET 2 OF BENCH AND PRESS, SETS 3-4 OF THE ROW, THE FIRST TAKES ON BUILD 929.**
  OVR rules (Scott): row 18 reps, the two near 0.4 m/s are set-ups, right arm reps 2-9 then left 11-18; press 13 reps,
  skip the first 3 and the last. As filmed: bench -10.6% range, +23% mean; press +10.7%; row right +93% and 7 of 8;
  row left +10.8%. **The object lock works on the phone** (held 378/379, 363/408, 611/830, 733/1002 frames; 0 before).
  Row, four causes fixed as rules: (1) a learned LiDAR version applies only to the kind of reading it was learned from
  (`readAt` in `shared/lidar-learning.ts`; the row's x1.72 was applied to a reading at the feet); (2) on a one-arm lift
  the wrist places the point and the motion tracker only fills (`client/src/lib/working-hand-point.ts`; the average of
  the two cost a quarter of the travel on every row take, which is why its rulers read 25% low for a month); (3) a
  bent-over one-arm lift reads LiDAR at the feet; (4) `trimOversizedLeadIn` reads time too (pull 1 glued to a hold).
  **The 23 row sets before this were measured on the averaged point: do not fit a row ruler against them.**
  Press: 3D ruler 0.045 -> 0.06. Bench: depth ruler 0.1 -> 0.11; its trace is not fixed (the plate's offset from the
  hands wandered 0.898 grips, cause not known, so every trace point now carries the plate's centre, `py`). MediaPipe
  followed another person on 399 of 501 bench samples; it reads up to three people now and takes the lifter. Fixture
  `ovr-2026-12-08-set-2-export.json`, test `round-thirty-six.test.ts`. See the STATUS BOARD.
- **ROUND THIRTY-FIVE, 2026-12-08: BENCH, DUMBBELL PRESS, SINGLE-ARM ROW ON BUILD 927. TWO BUGS OF MINE FIRST.**
  (1) Build 927's new `bodyModelStored` record wrote a stored lift's `history` key as a bone; the server replaced the
  whole diagnostics of all four takes with "diagnostics_unreadable", so no ruler, LiDAR, skeleton or MediaPipe record
  survives from this round and none of the four taught the skeleton. Fixed twice: the phone builds the record with
  `storedBonesForLift` (bones only, tested on a model the server built), and the server now cuts out only the wrong
  field and keeps the rest (ships on Render, so 927 takes keep their record from the deploy on). (2) The press saved
  one rep of 450cm: the hands read 3-4m away for 15 frames after the last press. Shared rule
  `repairExcursionsThatComeBack` (bar-tracking.ts); replayed, the press reads 8 of 8, +1.2% range, +2.8% mean, -1.7%
  peak. OVR rules (Scott): press skips its first 2 reps; row logged as Pendlay Row, rep 1 a set-up, right reps 2-9,
  the next nine not filmed, 0.73 a set-up, left the eight from 0.84. Results as filmed: bench -2.0% range, +37% mean
  (the trace is 43% straight-line fill; cause not known without the record); row right +18.9%, left -12.3%. Steps:
  bench window 0.03 -> 0.01, press peak cap 1.52 -> 1.55, row none (no candidates to cost a scale step). No ledger
  rows this round. Fixture `ovr-2026-12-08-export.json`. See the STATUS BOARD.
  **Same day, after Rule #2 was written:** (a) the object lock holds 0 frames on almost every take because the
  native detector kept one Vision sequence handler for the app's life and never released a tracker (limit 16); a new
  handler per lock now, with `firstTrackerError` / `trackersStarted` in the export. (b) Bench: wrists seen at 0.1-0.2
  no longer teach the plate's offset, and an earned plate places the bar on those frames (`chooseBarPoint`).
  (c) Every repaired trace point carries `r`; the downloaded `bodyWitnessTrace` carries each wrist's visibility and
  the nose/shoulder/hip x for every stored take. (d) Row: `calibration.workingHandDepth` records which arm is nearer
  the phone and the scale at that hand, not applied until the re-downloaded export shows the direction is right.
- **2026-12-07: THE ATHLETE HAS ONE SKELETON, TAUGHT BY EVERY LIFT, AND THE CAMERA USES IT.** Scott: "Is there a way for the
  other lifts to teach other lifts? ... my limb measurements shouldn't move from lift to lift, only get better" and "have the
  camera use those readings ... be open for change and correction". `users.bodyModel.skeleton` (new, started empty):
  bones measured only where the athlete stands for the lift (`framesAtTheLift`; the old whole-take measurement taught a
  0.58m upper arm from the walk-in), taught only by LiDAR, a plate, gravity or a measured grip. A reading 20% off the
  bone's share of the athlete's height, or 3% off a settled bone, is flagged and not folded in; three in a row on one
  side re-open the bone; the take is never refused. Two or more settled bones seen on a take vote in its scale as
  `body_model`; LiDAR still leads. Each lift's own settings stay its own. Bar tracker only; not filmed yet; a bone needs
  three agreeing takes before it votes. See `athleteSkeleton` in `shared/athlete-body-model.ts` and the STATUS BOARD.
- **ROUND THIRTY-FOUR, 2026-12-07: SQUAT, RDL, BOX JUMP ON BUILD 920, THE FIRST TAKES WITH MEDIAPIPE.** RDL +24.7% range,
  squat -6.1%, box jump -4.3% height (OVR reps 2-6). The RDL's cause: LiDAR leads the scale and its floor scan put the
  lens 12cm too high on 7% floor; the plate and shoulder rulers agreed with it, so overwatch did not unlock it. Fix,
  shared: a scan under 15% floor that sits 5% from the lens height the athlete's own standing height gives is replaced
  by that height (`lensHeightFromStanding`, `calibration.lidarFloor.lensHeightFrom`). Steps: RDL 3D pose 0.13; squat's
  first learned LiDAR version (bias -0.0879); box jump no number. Five LiDAR takes of squat and RDL added to the ledger
  (the 11-30 ones never were). Not shipped: the jump's feet read where they stand to jump (worse on three 11-30 takes).
  Open: the object lock holds 0 frames at 0.5x; LiDAR's floor reading scatters about 15% between takes. See the STATUS BOARD.
- **ROUND THIRTY-THREE, 2026-12-04: BENCH, ROW AND DUMBBELL PRESS, SET 1, ON BUILD 901'S CAMERA.** OVR rules (Scott): the
  press skips its first 2 reps; the row skips the two reps near 0.5 m/s (rep 1 and rep 10), right 2-9, left 11-18. Bug: the
  bench read 5 of 8 because `chooseTheLifter` split the lifter into two pieces around a second person and blanked 298
  frames; a piece sharing at most 10% of its frames with the lifter is the lifter now. Steps: bench 3D 0.29, press 3D
  0.045, row depth 0.65. LiDAR reads the row 32-50% low by putting the hand in front of the feet; next row work. See the
  STATUS BOARD.
- **ROUND THIRTY-TWO, 2026-12-01: SET 2 ON BUILD 899.** Press set 2 +0.9% range, +2.9% mean, +2.1% peak. Two bugs:
  (1) the left row's measured working hand (the braced right wrist; the rowing arm was on the far side, under the
  visibility floor) overrode the declared side, so the trace followed the bench hand. **The declared side wins now**;
  the measurement fills in only where no side was declared. (2) The still-torso guard dropped 89 bench frames in
  runs up to 1.6s; only runs of 5 frames or fewer are a jumped read now. Steps: row depth 0.6, press peak cap 1.52,
  bench depth 0.1. OVR rules: press set 2 skips reps 1-3; row skips rep 1 and rep 10. See the STATUS BOARD.
- **ROUND THIRTY-ONE, 2026-12-01: BENCH, ROW AND DUMBBELL PRESS ON BUILD 896 WITH LIDAR.** OVR rules (Scott):
  the row's 19 reps skip rep 1 and rep 10 (set-ups), right 2-9, left 11-19; the press skips its first two reps.
  **Bug, shared: on a one-arm lift LiDAR was carried to the average of both wrists**, so the braced hand pulled
  the row's distance toward the bench and, with LiDAR leading, both sides read 33-40% low (the other rulers alone
  +2.4/+5.6%). It reads the working wrist now (`workingHand`, `lidarFloor.handsMeasuredAt`); unproven until the
  next row take. **LiDAR candidates go in the ledger** (its uncertainty read off the row), so overwatch and the
  camera memory learn from LiDAR takes. Steps: bench depth 0.103; row 3D 0.198, window 0, smoothing 240. Bench
  timing swept and left (the chest hole). Press unscored: no OVR screen. See the STATUS BOARD.
- **2026-11-25: THE "95% FOR ANYONE, FIRST TRY" BUILD (no filming).** Scott: point and shoot, no
  second phone, nothing placed on the floor, 5'1" to 6'6", 0.5x stays. (1) **LiDAR is the fourth
  camera system**: `AvLidarFloorScan` reads the floor for up to 1.5s at Record (first take of an open
  camera only), `lidar-floor-ruler.ts` turns lens height + gravity + ankles into a distance and a
  ruler, voting as `source: "lidar"`. Overwatch holds it to the plate's rules: two-ended agreement,
  and a lone read steps out (`isSingleWitnessRuler`). `calibration.lidarFloor` records it; its 0.06
  uncertainty is unmeasured. (2) **`synthetic-body.test.ts`** replays every take as 61in and 78in; the
  metre thresholds now scale with `statureRatioToCalibrationAthlete` (1 at 75in, so nothing on file
  moved). (3) **Detector retrained with cheap-phone copies** (`degrade_for_phones.py`, a `val_phone`
  split); ultra-wide distortion correction set explicitly and logged. (4) **Sprint "Phone at: The
  finish line"** (`sprint-finish-view.ts`): chest crosses the tapped line, start by hinge fit, with
  `startConfidence` in `trackingDiagnostics.sprintFinishView`. From 40 yards at 0.5x the athlete is
  about 5px tall, so the start is the weak part. Native: `verify_build`, then `beta`. See the status board.
- **ROUND THIRTY SET 4, 2026-11-30: THREE PEOPLE IN THE PICTURE (BUILD 891), AND THE LIFTER IS CHOSEN AGAIN AFTER THE TAKE.**
  Squat 5 of 5, range -7.2%, mean -5.1%, peak -4.6% (LiDAR led, 8.8% under the scale the OVR needs). Box Jump 5 of 5,
  mean +1.8%, peak -9.1%, height +0.5% (OVR rep 1 skipped). RDL 4 of 8 and not scored: the phone followed a seated
  person from second 12 (a plate beside them read as held, and "both holding" kept the wrong person). Fix:
  the phone now sends up to three other people's joints on every frame (`otherBodies`), and
  `client/src/lib/the-lifter-among-several-people.ts` links them into people over the whole take and picks the one
  whose hands travelled most with the object; `recording.bodiesInView.afterTheTake` records the choice. It runs in the
  hook, so all eight trackers get it. Step: squat `heightRulerUncertainty` 0.17 -> 0.18 (-7.21 -> -7.11; the 17 squat
  rows average 2.96 -> 3.31%). No RDL or jump constant moved (RDL take unusable; the jump's three numbers disagree on
  direction). Open: the squat's LiDAR hands ratio reads 5-7% near on two takes; the jump's LiDAR read 1.54m on 58
  frames and its box ratio says the scale is 11% low. Not run on a phone.
- **ROUND THIRTY SET 3, 2026-11-30: A SECOND PERSON IN THE PICTURE (BUILD 888).** Squat 2 of 5, RDL 0 of 8,
  box jump 7 for 5: the body pose readers took `results?.first` and the trace hopped between two
  people. **The athlete is the person holding the object, and overwatch decides it** (Scott's rule):
  `AvBodyTrackingPlugin.athlete(among:objects:state:)` reads the object detector's unfiltered
  sightings against each person's wrists; then continuity; the middle of the picture only when a
  take has no object (a jump). Two people both at an object fall back to continuity. Also: the stall
  watchdog no longer counts time the app spent off screen. Nothing from these takes was scored. Not
  run on a phone. The 3D pose and hand pose follow the same person; every multi-person frame is
  recorded (`bodiesInView.choices`) and `shared/athlete-choice-evidence.ts` learns the holding
  distance from 3+ recorded takes (0 today). See docs/camera-tracking-notes.md, STATUS BOARD.
- **ROUND THIRTY SET 2, 2026-11-30: THE FIRST BAR LIFTS WITH LIDAR (BUILD 886).** Squat -13.7%, RDL +2.5%,
  box jump 0.0% / -1.0%. LiDAR read the squat's feet on the walk to the rack (lowest feet in the
  image) and carried the distance to the bar by the 3D pose (x1.145). Fixed: a floor lift reads the
  feet where they dwell (`feetWhereTheyDwell`), and a STANDING lift carries the distance by geometry
  (`handsOverFeetRatio`); replayed, the squat reads -2.05%. A hinge keeps the pose ratio (geometry
  reads the RDL -14%; one take, Rule #6). Steps: squat height 0.17, RDL 3D pose 0.14, box jump 3D
  pose 0.19; the first two cost the older takes about 0.1-0.2% on average. The scene depth is taken
  before the athlete is in place and reads the background.
- **ROUND THIRTY, 2026-11-30: BUILD 883 CRASHED EVERY BAR-LIFT TAKE AFTER STOP; THE BOX JUMP WAS THE FIRST LIDAR TAKE.**
  A squat and an RDL were filmed, their clips uploaded, and no numbers saved: `bonesAcrossLifts`
  read the stored `history` key as a bone and threw, and `stopTracking` had no catch. Fixed, and
  the five native trackers that compute numbers after Stop go through `runMetricsStep`
  (`client/src/lib/metrics-step-salvage.ts`): a throw saves the set with the error, the clip and
  the trace. **A function that reads `users.bodyModel` is tested on a model built by
  `learnFromTakeForLift`, never one typed by hand.** Box Jump: 5 of 5, peak +0.2%, mean +5.4%,
  LiDAR led and every ruler joined it; step `heightRulerUncertainty` 0.055 -> 0.05. No bar take has
  run with LiDAR on a phone yet. See docs/camera-tracking-notes.md, STATUS BOARD.
- **ROUND TWENTY-NINE, 2026-11-24: SET 4 ON BUILD 840.** Row right +0.1%, left +2.6%, press +22.7%
  (all scale: its rep timing matches the sensor), bench 4 of 8 reps because Vision lost the whole body
  for ~1s at the bottom of every press at 0.5x (no bench number moved; not the wrist floor). Steps:
  row shoulder floor 0.25, press 3D 0.05. OVR rule this round: the press skips its first 4 reps.
  See docs/camera-tracking-notes.md, STATUS BOARD.
- **ROUND TWENTY-EIGHT, 2026-11-24: SET 3 ON BUILD 838.** The lens fix works (bench depth 1.09x the
  bones, was 2.0x). Row right -1.5%, left -19.1% (its wrist depth reads an impossible 0.36m), press
  +11.8%, bench -28.5% from a short trace at low wrist confidence, not a scale (no bench number moved).
  Steps: row shoulder floor 0.24, press 3D 0.055. OVR rules: press skips reps 1-2; rows with 16 reps
  have no set-up rep (right 1-8, left 9-16). See docs/camera-tracking-notes.md, STATUS BOARD.
- **ROUND TWENTY-SEVEN, 2026-11-24: SET 2 OF ROWS, DUMBBELL PRESS, BENCH ON BUILD 836, THE FIRST AT 0.5x.**
  Row right -0.5%, left +4.3%, press +2.2% as filmed; bench +75%. Two bugs: the 3D pose request was
  never handed camera intrinsics, so at 0.5x its depths put the depth ruler ~1.9x high (native fix:
  `.cameraIntrinsics` from the format's field of view, both paths); and the disc bypass let a plate
  boxed at 0.55 of its size skip the plate-to-grip check (now a disc is excused for reading too big,
  never too small). Steps: bench 3D 0.3, press 3D 0.06, row depth 0.55. OVR rules: press skips reps
  1-2, row rep 9 is setup. See docs/camera-tracking-notes.md, STATUS BOARD.
- **ROUND TWENTY-SIX, 2026-11-24: ROWS, DUMBBELL PRESS, BENCH ON BUILD 834, IN A JACKET ON PURPOSE.**
  Not shipped. Steps: row shoulder floor 0.25, bench depth 0.105, press 3D pose 0.065. Bugs fixed: a
  one-arm lift's working shoulder is no longer in the torso-stillness anchor (it deleted the top of
  every left-row pull); the export records the lens actually filmed on (a 0.5x tap was recorded as
  "wide"); the rep-count toast is gone; overwatch's learning replay follows the phone and learns from
  every recorded take. **The camera opened on 0.5x from
  `6a1b57f7` to 2026-12-17 and opens on 1x again since (Scott's call both times, `DEFAULT_AV_LENS`); every lens still works and each take records its lens
  and zoom.** Same commit: reopening a day sent null over every earlier set's trace FILE and deleted
  it (the 11-24 press and bench); the screen omits it now and the server keeps a file when the null
  arrives beside the same bar path. See docs/camera-tracking-notes.md, STATUS BOARD.
- **ROUND TWENTY-FIVE, 2026-11-23: SQUAT, RDL, BOX JUMP ON BUILD 827, FILMED FROM BEHIND.** Bugs
  first: a squat rep that stood a whole second at lockout counted the stand (rep 5 read 0.43 vs
  0.73; `restArrivalAfterPeak` now cuts it on the reporting end); a box-jump step-down read as a
  takeoff that never landed and swallowed jump 5; a step-down spike became a 21.6cm "jump" onto a
  61cm box (`short_of_box`). The jump tracker now reads and teaches the body memory. One step per
  lift: squat height ruler 0.13 -> 0.14, RDL 3D pose 0.2 -> 0.16, box jump height ruler 0.08 ->
  0.07 (as-filmed averages better; the sealed replay reads squat and RDL slightly worse -- both in
  the evidence). **The Anthropic API account hit its spending limit: every AI feature is off until
  2026-12-01 unless Scott raises it.** The form check blamed the angle for it; fixed (Rule #1).
  See docs/camera-tracking-notes.md, STATUS BOARD.
  **Set 2 the same day on build 833:** the fixes held (squat mean +1.3%, box jump 5 of 5). The
  RDL's two walk-bys (Scott, on purpose) were left out of the set's numbers by the existing rules.
  Steps: squat height ruler 0.15, box jump height ruler 0.06, and **the body memory now VOTES on
  the Romanian Deadlift** (`LIFTS_WHERE_THE_BODY_MODEL_VOTES`), the first lift, because it sat
  closer to the OVR than the blend on all three RDL sets with a reading (+2.2% vs +13.3% today).
  **Set 3 (on 833), fixed and NOT shipped** (Scott: "fix those now but don't ship"; every found bug
  fixed, at least one fix per lift): squat height ruler 0.16 (range -4.7% -> about -3.9%), box jump
  height ruler 0.05 (rise +4.7% -> about +3.3%). RDL set 3 (fresh export): +8.0% range as filmed, 3D pose 0.16 -> 0.155;
  its clip uploaded and never reached the row because the workout screen's save queue only advanced
  on a mutate() callback, which TanStack skips after unmount (now advances on the promise).
  **Set 4 (on 834), fixed and NOT shipped:** squat +3.4% range, mean 0.0%; RDL +8.4% range (the
  first take the remembered bones voted on, +10%); box jump rise -1.6%. Steps: squat depth ruler
  0.22, RDL 3D pose 0.15, box jump height ruler 0.055. Open: the RDL's held last rep reads ~40% fast
  on sets 3 and 4 (its window starts late and ends early around the hold). Bugs fixed: the box ruler was handed in
  as "plate" (now `"box"`); the ledger replay now carries each squat take's grip-loosened shoulder
  ruler and the RDL's body-memory vote, so it agrees with the phone (squat average 3.57 -> 2.78%,
  RDL 7.32 -> 6.50%); drive and rise-to-apex window ends are read between frames (half a frame at
  most); a walk-by hole of 10+ frames holding a quarter of a rep starves it; an admin or guardian
  account no longer has another account's App Store purchases replayed at every launch (409 when
  another account holds them). Recorded, not fixed: the box detector reads the box top about 1.0m
  up on a 0.61m box from behind, and the squat plate is boxed at half size (both need frames).
- **ROUND TWENTY-FOUR, 2026-11-20: SET 3 ON BUILD 809, IN SHORTS.** Squat height ruler 0.14 ->
  0.13 (range +4.0% -> ~+3.2%); a squat window under 0.01 was refused because it brings back the
  11-09 lockout-stand bug. Box jump height ruler 0.1 -> 0.08 (mean +10.0% -> ~+7.9%). RDL set 3
  (first take at 0.5x) saved after the export was taken; it waits on the next export.
- **ROUND TWENTY-THREE, 2026-11-20: SET 2 OF SQUAT, RDL, BOX JUMP ON BUILD 807.** One fix per lift:
  squat window 0.02 -> 0.01 (range -0.2% already, mean +5.8% -> about +2.3%); RDL shoulder floor
  0.3 -> 0.28 (range -6.2% -> -5.8%; most of the gap is four short pulls, a tracking fault left
  open); Box Jump's first record, `boxRulerUncertainty` 0.05 -> 0.07 (a corroborated box ruler
  stated at 0.05 pulled the scale ~24% under set 1's; mean -5.2% -> about -2.1%). Body memory read
  a plausible scale on the squat (-4.5%), leg visibility recorded. See docs/camera-tracking-notes.md.
- **ROUND TWENTY-TWO, 2026-11-20: SQUAT, RDL, BOX JUMP ON BUILD 797, IN SWEATPANTS.** The OVR calls
  the box jump "Jump Squat" and its rep 1 is the set-up jump: compare reps 2-6 (Scott). One fix per
  lift: RDL peak cap 1.75 -> 1.66 (the OVR's own peak/mean; peak +7.4% -> +1.3%, range already
  -0.3%); squat height ruler 0.13 -> 0.14 (range -2.14% -> -1.55% as filmed). Box jump: no constant,
  because its whole error is jump 1's early takeoff split and no setting reaches it (the docs say
  why). Bugs fixed on sight: "The operation is insecure." was the AI form check reading a
  cross-origin clip into a canvas (crossOrigin on the three code-made videos); the body memory read
  back the 3mm bones of 11-16 (a stored bone outside 0.08-1.3m is never read now). New:
  `calibration.legVisibility` per take, so sweatpants and shorts can be told apart. Taught bones
  read 1.2-1.9x long from the 95th-percentile span; self-consistent, a learning model, not tuned.
  See docs/camera-tracking-notes.md, STATUS BOARD.
- **ROUND TWENTY-ONE, 2026-11-17: SET 3 ON BUILD 781.** Bench set 2 is NOT on the server (the
  dropped 409 replay round twenty fixed; the clip exists, the numbers do not). One fix per lift:
  - **Bench Press: a tracking hole, fixed per lift.** Set 3 read 6 of 8, 20.8cm against 36.3, mean
    0.29: 32 dropouts and a 0.4-0.6s gap at the bottom of every press, because the wrists at the
    chest read 0.12-0.20 visibility from the side and `LOW_VISIBILITY_WRIST_FLOOR` (0.2) dropped
    them (round sixteen's set 3 the same). New per-lift field `lowVisibilityWristFloor` (shared 0.2,
    bench 0.1), read by the bar dialog. Not replayable (the stored trace lost the frames), so no
    ledger row; the next bench is its test.
  - **Dumbbell Shoulder Press: peak cap 1.6 -> 1.5** (the sensor's own peak/mean, 1.49 and 1.50).
    Range was already -0.8%; peak set 3 +10.0 -> +7.9%, set 2 +28.1 -> +20.9%.
  - **Single-Arm Dumbbell Row: shoulder floor 0.23 -> 0.24.** No setup rep this set: OVR 1-8 right,
    9-16 left (truth reps 2-8 / 10-16). Right -15.0 -> -15.9, left +8.7 -> +7.8. Third take where
    the left reads 6-24 points above the right: a per-side depth fault no shared setting closes.
    Next row work: a per-side scale from the working wrist's 3D depth.
- **ROUND TWENTY, 2026-11-17: SET 2 ON BUILD 781, AND A QUEUED SAVE IS NEVER DROPPED AGAIN.**
  Bench set 2's clip uploaded (19:18:59) but its numbers are not in the export. Off Scott's debug
  console: the save after it landed (200) and its response was lost ("Load failed"), so the phone
  queued it with the old revision; every replay met 409, the lost-response catch-up only ran on a
  first send, and the queue DROPPED it at the next open. Scott: "NOTHING SHOULD BE REJECTED ITS
  THE FIRST FUCKING RULE" / "The server should have kept trying until it was successful,
  periodic end of story." Fixed: `client/src/lib/queued-save-rebase.ts` -- on ANY 409 (screen or
  queue, replay or not) re-read the day and re-send at the server's revision whenever the save
  still carries every set the server holds; otherwise HOLD. Nothing in the workout queue or the
  video queue is ever dropped for a refusal now; everything is held and retried on the slowing
  clock (`a-400-does-not-delete-a-set.test.ts`, mutation caught). Calibration, one step each:
  press `body3DCorrectedUncertainty` 0.08 -> 0.06 (all six press sets closer, average 10.87 ->
  9.82, set 2 +9.55 -> +9.10); row `biacromialToleranceFraction` 0.22 -> 0.23 (left +15.38 ->
  +13.77, right -1.31 -> -2.95, eight-set average 12.76 -> 12.60; the two sides need scales ~1.9x
  apart, Rule #6). All three counted 8 of 8. Bench: no capture, nothing to fit. OVR truths: row
  reps 2-8 / 11-17 (45.90 / 41.95cm), press reps 4-11 (54.04cm, mean 1.0075, peak 1.514).
- **ROUND NINETEEN, 2026-11-17: BENCH, DUMBBELL SHOULDER PRESS, SINGLE-ARM ROW BOTH SIDES ON BUILD
  772. WHAT WAS DONE TO EACH LIFT, SO THE NEXT ROUND DOES NOT REDO IT.** OVR rules from Scott: the
  press's first 3 OVR reps are set-up, the row's rep 9 is set-up, OVR "Pendlay Row" = our Single-Arm
  Dumbbell Row, **right arm always first: OVR reps 1-8 right, 10-17 left.**
  - **All three counted 7 of 8 -- a BUG, fixed (shared rule).** The first rep was glued to the
    lead-in (the row's pull from a dead hang, the press's clean) and the oversized-edge test deleted
    it. `trimOversizedLeadIn` keeps that phase's last rep of travel, only when the logged count says
    a rep is missing; the trimmed rep is counted but left out of the set's numbers
    (`windows.leadInTrimmed`). Now 8/8/8. Also recovered the 10-30 press set 3 and one rep of the
    11-10 left row. Without a logged count nothing changes.
  - **Single-Arm Dumbbell Row: a BUG, fixed, plus shoulder floor 0.2 -> 0.22.** The dialog judged
    the shoulder ruler against a "grip" from the working wrist to the braced one, which loosened it
    to 0.45 (`gripForRulers` is null on a unilateral lift now). Right -20.7% -> +0.8%, left -12.1% ->
    +6.8% (truth = OVR reps 2-8 / 11-17, the reps the phone measured). Do NOT re-try: depth 0.7/0.8
    (mixed), shoulder 0.3+ (overshoots low), 3D-pose 0.25+ (worse). Next step: shoulder 0.25.
  - **Dumbbell Shoulder Press: 3D pose 0.12 -> 0.08 and peak cap 2.0 -> 1.6.** Range +9.1% ->
    +6.9%, every earlier press take closer too (average 14.1% -> 11.1%); peak 2.00 -> 1.83 against
    the sensor's 1.59. Next step: 3D 0.06.
  - **Bench Press: depth 0.15 -> 0.10 and 3D pose 0.25 -> 0.35.** Today -23.5% -> -15.3% (no plate
    candidate was found on this take, every ruler low -- read `objectDetection` on the next bench
    before another ruler step). Six-set average 8.0% -> 7.4%; the 10-30 and 11-06 benches move away.
  - Body memory stored bench and press bones 1.4-2.6x too long; recorded, not tuned (Rule: learning
    model). Ledger rows `2026-11-17-*`, fixture `ovr-2026-11-17-export.json`, tests
    `round-nineteen-first-rep-and-one-arm-grip.test.ts`. See docs/camera-tracking-notes.md, STATUS BOARD.
- **ROUND SEVENTEEN, 2026-11-16: SQUAT, RDL AND BOX JUMP ON BUILD 764. TWO OF THREE WERE TAKES CUT
  SHORT, NOT CALIBRATION.** Scott: "Why are we so far off again? ... we start at square 1." Every
  per-lift number was in the build (`calibration.liftRecord`). The RDL read +2.0% range / +4.1% mean
  (last Monday's read -25%). The squat showed 2 of 5 reps because he left the app the moment the
  video ended and iOS interrupted the file read 15.6s into a 33s clip; `runPoseAnalysis` now waits
  for the app to return, reopens at the last frame and finishes (`recording.readerResumes`; not
  tested on a phone). The box jump showed 2 of 5 because every landing read 3-8cm above the typed
  box and was refused as floating; the gate's slack is one box height now (half still lost jumps on the three older takes replayed with the gate armed; `every-paired-take-still-counts-its-reps.test.ts` replays every paired box jump both ways)
  (`LANDING_ABOVE_BOX_FRACTION_OF_BOX`), replayed 5 of 5 at 66.8cm against the sensor's 67.3. RDL
  gets its own peak cap 1.75 (peak +19.9 -> +6.6%). **OVR's "Jump Squat" is the Box Jump; skip its
  rep 1.** iOS will not analyse video while Forge is off screen: the numbers finish when the app is
  reopened. See docs/camera-tracking-notes.md, STATUS BOARD.
- **2026-11-16: HOW ANY LIFT MOVES TOWARD THE SENSOR FROM HERE (Scott: "so we can further advance
  into the positive no matter the lift"). Read this before the next camera round.**
  1. **A bad take is a bug before it is a calibration.** Today two of three were: a file read
     cut off by leaving the app (squat, 2 of 5), and a landing gate that only arms when the box
     detector agrees with the typed height (box jump, 2 of 5). Check `recording.readerStatus`,
     the rep count and `jumpEvents` before reading any percentage.
  2. **Counts are locked by replaying real takes.** `every-paired-take-still-counts-its-reps.test.ts`
     replays every paired box jump with the landing gate on AND off; `count-trim-never-empties-a-set`
     replays every bar fixture. Each round adds its export to `client/src/lib/__fixtures__/`
     (with `setId` and `trackingLevel`) so its count can never regress unseen.
  3. **CANCELLED by Scott 2026-11-16: see RULE #7.** One fix per lift per take toward the OVR; no
     5+ sets gate.
  4. **The body memory is the tool for steadiness, and it is scored before it votes.** Every bar
     take writes `calibration.bodyModel` (what the remembered bones read) beside the blend. To
     switch a lift on: take its sensor-paired takes, compare `bodyModel.scale` and the shipped
     scale against the scale the sensor requires (shipped x sensorRom / reportedRom), and add the
     lift to `LIFTS_WHERE_THE_BODY_MODEL_VOTES` only if the model is closer on average across
     5+ takes. Measured ceiling with a perfect teacher: Pendlay 8.1 -> 4.0%, dumbbell press
     15.3 -> 6.7%, squat/RDL level, barbell press worse. A bone's pixel reading is 3-5% noisy per
     take; that is the floor the model cannot go under.
  5. **SUPERSEDED 2026-11-16:** do not refuse the model's teachers or tune it for its early
     accuracy. It is a learning model on a known curve (see "THE BODY MEASURING TOOL IS A LEARNING
     MODEL" near the top).
  6. **Not built:** the jump tracker neither teaches nor reads the body memory; the plate and
     barbell cannot teach until the detector's boxes are right (2.2x too big on the 11-16 RDL);
     bones learned today reach the phone when the app next reloads the account.
  7. **The marketing version is 1.0.2** (Apple approved 1.0.1 and closed it; error 90186/90062
     on `--validate-app` means bump `MARKETING_VERSION` again, not a code fault).
- **2026-11-16: THE ATHLETE'S BONES ARE REMEMBERED PER LIFT, AND THE MODEL RECORDS BUT DOES NOT
  VOTE YET.** `users.bodyModel` had never learned anything (its teachers were plate-only, gravity
  or tape scales; none ever happened). Any take whose other rulers agreed now teaches every visible
  bone into `bodyModel.byLift[exercise]` (median of up to 25 takes, source "consensus"); each later
  take of that lift writes what the remembered bones read to `calibration.bodyModel`. It joins the
  blend only for lifts in `LIFTS_WHERE_THE_BODY_MODEL_VOTES` (empty): replayed on 22 paired takes it
  helped some lifts and hurt others (the 11-16 RDL +2.0 -> +7.0% when taught by the 11-09 takes), so
  it joins a lift once that lift's recorded readings beat the blend. It never blocks and its early
  inaccuracy is not a defect (see the section near the top). See `shared/athlete-body-model.ts` and the STATUS BOARD.
- **ROUND SIXTEEN, 2026-11-10 EVENING: SET 3 ON BUILD 732, AND WHY THE LEFT ROW FOUND 4 OF 8.** Four
  reasons: the pickup swallowed pull 1, the working wrist was unseen for 1.36s (one pull lost in the
  hole; the live gate measures BODY gaps, not the wrist, so the take was not re-read from the file --
  next), the rep before the hole was deleted as a rack move, and the last pull merged with the
  set-down. The third is FIXED, shared: a phantom phase holding a 0.5s+ trace hole does not end the
  set's run (left 4 -> 5; the 10-02 bench 9 -> 10 of 10; nothing else in the corpus moves). Bench set
  3 read 15cm a rep because the hand vanished at the chest on every press -- a tracking hole, not a
  scale, not a ledger row. Steps: bench depth 0.15, press 3D 0.12 + window 0, row depth 0.6. The
  row's body rulers read -20% to -39% on every take; no uncertainty reaches that. See
  docs/camera-tracking-notes.md, "Round sixteen".
- **ROUND FIFTEEN, 2026-11-10 EVENING: SET 2 OF ALL THREE ON BUILD 730, ROUND FOURTEEN HELD, ONE
  MORE STEP EACH, AND THE EXPORT NOW CARRIES `side`.** Press set 2 read **+10.1%** as filmed (set 1
  +46.5% on 728) -- round fourteen's record working on a take it was not fitted on. Bench set 2 read
  -14.8% beside set 1's -8.6% (Rule #6 scatter). Bench `depthRulerUncertainty` 0.18 (every bench
  ledger row closer); press `body3DCorrectedUncertainty` 0.15 + `driveOnsetFraction` 0.01 (11-06
  +31.2 -> +25.2, s1 +31.3 -> +27.4, s2 +10.1 -> +6.5); row `driveOnsetFraction` 0.01 (set 1 only has
  a sensor screen). **The row's left/right gap is perspective, not a constant**: set 1's right arm
  travelled 203 trace units for 43.5cm where the left travelled 150 for 46.8 -- the next row work is
  a per-side scale from the working wrist's 3D depth. **Press set 2's OVR rows start at the 0.92 rep**
  (Scott), the fourth row on the screen. The capture download dropped `side` on every row (the route
  maps fields by hand); fixed server-side. See docs/camera-tracking-notes.md, "Round fifteen".
- **ROUND FOURTEEN, 2026-11-10: BENCH, DUMBBELL SHOULDER PRESS AND THE SINGLE-ARM ROW (EACH SIDE ITS
  OWN ROW) ON BUILD 728 -- EVERY LIFT TOUCHED, EVERY FIX IN THAT LIFT'S OWN RECORD.** Scott: "For
  calibration I want every lift to at least be touched ... We are trying to get to 0% deviation from
  the OVR data. Consistent 0%." Bench `body3DCorrectedUncertainty` 0.25 + `driveOnsetFraction` 0.03;
  press `heightRulerUncertainty` 0.4 + `depthRulerUncertainty` 0.6 + `driveOnsetFraction` 0.02; the
  single-arm row's first record, `depthRulerUncertainty` 0.4 + `driveOnsetFraction` 0.02. Range of
  motion: bench -10.2 -> -8.6, press +46.5 -> +31.3 (11-06 +41.8 -> +31.2, the two now identical), row
  left -9.0 -> -4.4, row right +9.2 -> +10.5 (the two sides need scales 1.45x apart, Rule #6). The
  window moves every take's mean toward the sensor with the scale divided out; no rep count moves.
  **Read the OVR for a one-side-at-a-time row as one set of twenty: reps 1-10 the left arm, 11-20 the
  right** (Scott). **The press's height ruler is not a stature on that lift**: hip-to-ankle over
  shoulder-to-hip reads 1.09-1.12 against 1.26-1.96 on every other take (seated, or the feet cropped);
  the press's remaining +31% is the 3D bone median landing on the arm while the torso reads within 6%
  -- that bone rule is next. Also in this upload: the one-set pager for a unilateral lift (`f5eba4a`,
  Set 1 / Set 2 with Film Left and Film Right inside), held earlier on Scott's word and released with
  "upload everything to Apple including what you built earlier". See docs/camera-tracking-notes.md,
  "Round fourteen". Calibration work: shipped as build **730** (`44e6722`, 2026-11-10 19:15 UTC; 729
  was its `verify_build` on the same commit). **730 is the build to film on next.**
- **ROUND ELEVEN, 2026-11-06: THE FIRST DUMBBELL LIFTS BESIDE THE SENSOR -- A SUPINE SPAN IS NOT A
  STATURE, A DUMBBELL LIFT ASKS FOR A DUMBBELL, AND A UNILATERAL LIFT IS TRACED BY ITS WORKING
  HAND.** Bench Press 135x8, Dumbbell Shoulder Press 35x8 and Single-Arm Dumbbell Row 70x8 on 714;
  Scott: "at least one fix per lift ... this is the first time we've ever tested dumbbell exercises
  though. So we need to check the object detection, are the two camera systems and the ai overwatch
  working together?" All three systems ran on all three takes (overwatch judged every frame, frozen
  0; `recording.overwatch` is where it rides); the object system asked for the right class on the
  bench and the press and the WRONG one on the row.
  **BENCH -12.6%: THE STATURE YARDSTICK CONVICTED THE ONE RULER THAT WAS RIGHT.**
  `rejectImplausibleScales` read a SUPINE athlete's nose-to-ankle span (1011 units -- a 139-inch
  man at the scale the sensor requires) as a stature and threw out the shoulder ruler (+17.8%,
  implied 163.6in), leaving the collapsed 3D pair alone at -12.5%; the three together read **+2.5%**.
  The 10-06 rule "the body-length yardstick is consulted only where a body length IS a stature" was
  coded as `bent_over` alone; it runs exactly where the height RULER may vote now
  (`postureAllowsHeightCalibration`), a shared RULE that only ever ADMITS, and the only take in the
  corpus it moves is this bench. **The plate was found (724 samples at 0.90, locked 866 of 994),
  boxed 7% SMALL (aspect 1.96, from the foot of the bench), and admitting it was built, costed and
  NOT shipped**: `referenceObjectVerdict` takes a per-lift `maxPlateAspectRatio` now (defaulted, so
  nothing moves), but at 2.0 the plate carries 73.9% of the blend and reads the take +6.2% against
  +2.5% without it. Recorded under "known not to work".
  **DUMBBELL PRESS +47%: EVERY RULER HIGH.** Shoulder +84% (the landmarks collapsed to 55% of
  breadth with the arms overhead; the 10-09 grip rule catches this on a barbell press at
  grip/shoulder 2.06 and misses a dumbbell's 1.735), height +44% (the ankle wandered 420px with the
  wrists at the top edge), the collapsed 3D pair +21% (the even-count bone median landed on the
  upper arm at +13% where the torso and shin read the sensor within 2%). The body witness's per-rep
  wrist travel IS the sensor's range at the torso's scale, so the hands are right and the 2D rulers
  are wrong. The small per-lift step: `FITTED_OVERRIDES["Dumbbell Shoulder Press"]
  .biacromialToleranceFraction` 0.4 (+47.0 -> +41.8%); loosening the height ruler instead was swept
  and reads WORSE (+49.5%), because the weight lands on the shoulder. 7 of 8, in `KNOWN_UNDERCOUNTS`
  until the scale lands.
  **SINGLE-ARM ROW: TEN REPS AT HALF THE TRAVEL, TWO RULES.** (1) The dialog resolved its CoreML
  class posture-first, so a `bent_over` lift asked for a PLATE whatever it held -- 14 frames at
  0.37, no lock on 963 -- while the detector has a dumbbell class; the equipment's own class comes
  first now, "plate" is the fallback for an implement with none (Rule #5). (2) `barPointFromSides`
  built the MIDPOINT of a braced hand and the working hand (537 carries, 84 midpoints), which halves
  the travel exactly: 21.9cm against the sensor's 41.3 (first arm) / 47.1 (second). On a lift whose
  `laterality` is `unilateral` the point is the WORKING hand (`workingHandForUnilateral`: the wrist
  with the larger 5th-95th percentile travel, decided once per take), never averaged, never carried,
  tagged `w`, counted in `trace.barPointFromWorkingHand` / `unilateralWorkingHand` (declared in the
  schema). Bilateral takes are bit-identical. **It cannot be replayed on this take** (the stored
  trace and the body witness are both the midpoint), so the row has NO ledger row this round -- a
  row would score a correct scale against a range that half-measured the hand -- and the next row
  take filmed on the rule is its test. **Which arm the camera saw is not recorded**; the sensor rode
  the dumbbell across both arms and they differ by 6cm, which is what Scott's per-side filming ask
  is for ("every set, every rep, every unilateral exercise needs to have a way to film both sides
  separately"), the next piece of work.
  Tests: `a-supine-span-is-not-a-stature`, `a-dumbbell-lift-asks-for-a-dumbbell`,
  `a-unilateral-lift-is-traced-by-its-working-hand`, `ovr-2026-11-06-every-lift-reads-only-its-own-record`,
  the aspect-parameter case in `tracker-arbiter.test.ts`; two ledger rows (the bench's carrying
  the new `rejectedAsFilmed`, which the replay re-admits where the stature yardstick no longer
  runs); three ground-truth constants; the fixture `ovr-2026-11-06-export.json`. See
  docs/camera-tracking-notes.md, "Round eleven". Calibration work, HELD on the development branch
  with the reps-keypad fix on Scott's word ("Build but queue I'm testing camera now");
  `verify_build` then `beta` when he lifts it.
- **ROUND TEN, 2026-11-05: THE RDL'S EIGHTH REP WAS A HOLD THE SEGMENTER COULD NOT SEE PAST, ON
  THREE TAKES, AND SET 1'S "REP 1" WAS THE SET-UP.** Set 2 of all three lifts on 712 (Back Squat
  135x5, RDL 135x8, box jump x5), filmed between the morning's set 1 and the autosave that wiped
  it; Scott: "Obviously rdl only recorded 7 reps when OVR says 8 so we were wrong there."
  **A REP ENDS WHEN THE BAR COMES TO REST** (`restArrivalAfterPeak`, bar-tracking.ts, a shared
  RULE): the eighth pull was in the trace, followed by a 2.2s stand at lockout with the recording
  running and an 8cm shrug, and `segmentPhases` -- which ends a phase only on a reversal -- made
  one 2.8s "concentric" of it that the overlong rack-move test deleted. Walking forward from the
  peak on the RAW series, the first sample from which the bar moves under four travel margins in
  a whole second is the rest; if the phase goes on past the rest's own top, every measurement on
  the rep reads to the rest. Inert on a rep that reverses out of its top. Four things had to be
  measured to get it right and each is in the comments: extent over the window not from its
  first sample (a held bar creeps), raw not smoothed (the Kalman smoother overshoots the arrival
  and reads as movement inside the hold -- the 10-19 take's rest was never found on the smoothed
  series), drift judged past the rest's top not its arrival (a paused lockout stays whole), and
  a phase cut at a rest after less than half a rep's movement is a settle wherever it sits
  (bench-unrack-capture's 5s settle became a 0.13s "rep" without it).
  **AND THE RULE EXPOSED ROUND NINE'S READING OF SET 1.** With its eighth pull returned (behind a
  1.7s stand) the count had nine, and round nine's "starved rep 1" -- 48.6cm with 61% of it
  inside a 0.239s hole, 2.3s before the first pull where the pulls sit 1.0s apart -- was the
  SET-UP. The count-trim kept it (0.6) and took the real eighth (0.1, its window read over the
  whole phase, hold included; it reads to the rest now). A sample-starved edge phase is the least
  rep-like thing in the set when the count says there is one too many: raised to the trim's
  floor. Set 1 and set 2 read 8 of 8 as the eight pulls, the 10-19 RDL set 2 reads 8 of 8 and
  left `KNOWN_UNDERCOUNTS`, no other take in the corpus moved; with no count logged the set-up
  reports as a ninth rep (the lesser failure, recorded in the test). **The ledger row for set 1
  is re-stated over the eight pulls** (63.4, +3.6%; round nine's 63.8 was over the seven it had)
  and the ground truth says in words that its forgeOnDevice numbers are the phone's seven plus
  the set-up.
  **RDL window 0.02 -> 0** (its own record): set 2 mean +20.0 -> +15.8%, set 1 +25.8 -> +16.1%,
  10-29 set 1 +32.2 -> +7.8%, 10-19 set 2 +25.8 -> +22.5%; peaks untouched (+19 / +30%, not
  fitted). **Squat `heightRulerUncertainty` 0.11 -> 0.12**: set 2 reads -2.7% / +2.4% / +1.6%
  rep for rep, and the six squat takes on the current pipeline all read low as filmed (-4.3 /
  -0.5 / -0.9 / -0.3 / -1.9 / -2.7 at 0.11), so the one-point step round two took; on the ledger's
  SEALED rows the live replay reads it as a wash (three better, four worse), because a sealed row
  carries the shoulder floor and not the grip-loosened 0.38-0.40 the phone stated on the 10-29 and
  11-05 takes -- the ledger's own stated limit, now costing a decision. **MEASURED AND REJECTED
  (the romCm comment in bar-tracking.ts):** reporting the rep's range off the SMOOTHED series
  lands all four sensor-paired squats inside 1% (the drive distances read the sensor's reps
  within 2% on all ten squat reps) and reads 2-12 points HIGH on every one of the fifteen other
  paired takes -- the Kalman smoother overshoots a fast reversal; the raw extreme near each
  endpoint moves no squat. Reverted before it was committed. The mean's +2.4% on both squat sets
  is one 33ms sample of phase edge on four of five reps, a mechanism and not a constant.
  **THE SENSOR'S WINDOW ON A JUMP IS SETTLED: DIP BOTTOM TO THE HIP'S APEX.** Off the
  `bodyWitnessTrace` (in the export from 712) the hip's rise from the dip bottom to its highest
  point takes 0.55 / 0.45 / 0.46 / 0.49 / 0.50s against the sensor's range over its mean, 0.50 /
  0.49 / 0.48 / 0.48 / 0.50s -- inside one hip sample on every rep -- where the drive to takeoff
  is 0.20-0.28s, which is the whole of the +24% / +28% the drive mean read on two sets.
  `measureCountermovement` reads `riseToApexCm` / `riseToApexSeconds` / `riseToApexMeanVelocityMps`
  (bounded a second past takeoff, absent when the trace ends in flight); `applyBoxRiseCorrection`
  divides the FLIGHT share of that rise by the box ratio and keeps the drive share at the floor's
  scale (the rise crosses from the floor to the box); the set's `meanVelocityMps` is
  `hipRiseToApexMeanVelocityMps` (workout.tsx), the drive mean kept beside it. On the replay through
  the stored hip trace the set reads +3.1%; the phone's own series is the next take's test. Hip
  peak +2.6% smoothed / +5.5% raw on set 2, not fitted.
  `a-rep-ends-when-the-bar-rests.test.ts` (the three rules on synthetic input, five mutations
  named in its header), the set-2 cases in `ovr-2026-11-05-every-lift-reads-only-its-own-record.test.ts`,
  ledger rows `2026-11-05-back-squat-set-2` / `2026-11-05-romanian-deadlift-set-2`, ground truth
  `OVR_*_SET2_2026_11_05`, `windows.heldAtTopSeconds` and the apex fields declared in the schema.
  See docs/camera-tracking-notes.md, "Round ten". Calibration work: held with the save fix on
  Scott's word ("queue it as I'm testing the camera") and shipped as build **714** when he lifted
  it on 2026-11-06 (713 was its `verify_build`).
- **ROUND NINE, 2026-11-05: THE FIRST TAKES ON THE CORRECTED RULE. THE SQUAT LANDS, THE RDL IS
  TRACE-LIMITED, THE JUMP'S HIP PEAK IS ON THE SENSOR.** Squat 135x5, RDL 135x8 and a box jump x5
  on 710; Scott: "only testing the 3 lifts today", "at least one fix per lift ... fix every error
  you find even if it's .001 accuracy", "Look at the export too, can you add anything to it to
  help?", "When done push to Apple."
  **Back Squat** (file path, rep for rep on the sensor's durations): ROM -1.9%, mean +4.8%, peak
  -5.5% at round eight's record. Its own `driveOnsetFraction` 0.02 -> **0** -- the sweep shows
  nothing between 0.02 and 0 moves any squat take, because a positive fraction only ever trims the
  zero-speed turnaround samples, which the sensor counts; the five paired squats go +1.2 / 0.0 /
  +2.0 / +2.2 / +4.8% -> 0.0 / -3.5 / 0.0 / -1.1 / +2.4% -- and its own `velocitySmoothingMs` 165 ->
  **130**, one notch of a 33ms-sample window (peaks -5.5 / -4.2 / -9.2 -> -3.9 / -3.3 / -8.5).
  Today's take at the new record: +2.4% / -3.9%. Recorded, not changed: the set's range is the
  mean of the reps' RAW-endpoint distances (73.0) while the drive distances the mean is built on
  average 74.4 (the sensor's 74.4), 1.5cm apart on every rep -- a rule for every lift.
  **Romanian Deadlift**: its ROM "+0.5%" was two errors cancelling -- rep 1 a 45.6cm fragment with
  a 0.239s hole holding 30cm of a 61cm pull, averaged in with seven reps at +3.6%. **THE
  SAMPLE-STARVATION RULE** (shared): a rep whose phase holds a gap past 3x the take's cadence AND
  at least half the rep's distance keeps its row (the hole written on it:
  `windows.largestGapSeconds`, `distanceInLargestGapShare`, `sampleStarved`) and leaves the set's
  aggregates, falling back to every rep when none is whole. **The gap alone was measured and
  rejected**: it sits inside 20 reps of nine stored takes and on both sensor-paired ones leaving
  the rep out moved the set away from the sensor -- a hole the bar sat still through loses
  nothing. With the distance half it fires on today's rep 1 and one 09-29 bench rep and nothing
  paired. Its own `driveOnsetFraction` 0.04 -> **0.02** (+35.5 -> +29.0% today, the two earlier
  traced RDLs +45.6 -> +32.2 and +30.3 -> +25.8; 0 next). **NOT fitted, costed**: the peaks read
  +26 to +54% on every rep with the distance right (only a 400ms blur reaches the sensor, which is
  not a peak); three of eight phases read 1.35x short behind a 0.19-0.25s bottom dwell; a
  shoulder-floor step (0.2 -> 0.21) was a wash on the six RDL ledger rows. The live path's clock
  was checked and is sound (presentation timestamps). The lift is trace-limited: per-rep distances
  scatter +-15% against a sensor whose spread is 5%.
  **Box Jump**: hip drive peak 2.89 smoothed / 2.84 raw against the sensor's 2.832 over the five
  reps (its rep 1 a setup rep, ignored on Scott's word) -- +2.1% / +0.3%; net rise 69.7 against the
  sensor's 69.3. The drive mean +28% is the sensor's wider window (past takeoff). The fix is that
  the set carries the number: `hipDrivePeakVelocityMps` / `hipDriveMeanVelocityMps` on
  `JumpSetMetrics`, written to a jump's `peakVelocityMps` / `meanVelocityMps`.
  **The export** (his ask): `calibration.liftRecord` on bar and jump captures -- the whole per-lift
  record with each number's source, so which build a capture ran on is read off the file; the
  per-rep hole fields; and, server-side, `bodyWitnessTrace` -- shoulder, hip, wrist and ankle per
  stored skeleton frame on the bar trace's clock, derived from the trace file at download
  (`server/body-witness-trace.ts`), so the RDL's hands can be held against its body and the jump's
  dip read offline. Ledger rows, ground truth and fixture for all three; 300 files / 3133 tests
  green bar the two sandbox zod ratchets. See docs/camera-tracking-notes.md, "Round nine".
  Calibration work: `verify_build` then `beta` on commit.
- **ROUND EIGHT, 2026-11-05: THE SEGMENTER HAD BEEN CALLING THE LOWERING THE LIFT SINCE 2026-09-30,
  AND EVERY VELOCITY FIT IN THIS FILE DATED BEFORE TODAY WAS MADE ON THE DESCENT.** Scott, told
  the finding and what it costs: "Fix it now." The trace is y-DOWN -- `vision-body-landmarks.ts`
  writes `y = -(joint.y * frameHeight)`, `worldVerticalSign` pins shoulders-smaller-than-hips, the
  phone projects on `IMAGE_VERTICAL_AXIS` which is the identity -- and `summarizeTrackedSet`'s
  direction rule read `y[end] > y[start]` as the bar rising. A rise in y is the bar going DOWN. So
  from the gravity axis (build 576) to 2026-11-05 every native bar take reported its lowering as
  its concentric, and every sensor pairing compared the descent to the OVR's drive: the shared
  `DRIVE_ONSET_FRACTION` 0.04 (10-07, "thirteen sets"), the bench's 0.03 / 200 / 1.6, the press's
  0.08 then 0.12, the RDL's cap 2.5, round six's set-mean costing. **It never failed loudly because
  a controlled lowering and a drive have similar speeds** -- bench set 10 "landed on the sensor"
  on 09-30 with its descent within 3% of the sensor's concentric.
  **PROVEN THREE WAYS BEFORE A LINE MOVED, because the velocities argued the other way.** On the
  inverted labels most takes sat within 10% of the sensor and the corrected ones read 20-45% high
  on the bench and RDL, which is exactly the shape that would have talked a session out of the fix.
  (1) A synthetic bench pressing UP at 0.80 m/s and lowering at 0.20, through the real summariser
  with the phone's own axis: reported mean **0.17**. (2) Every pause over 0.4s on every stored
  take sits at the end a y-down trace puts it (row and press rest at the bottom and read LARGER,
  squat, RDL and bench rest at the top and read SMALLER: 23 of 26). (3) The 10-29 squat's UPWARD
  phases read 0.88 / 0.80 / 0.85 / 0.76 / 0.72 against the OVR's 0.87 / 0.83 / 0.82 / 0.77 / 0.74,
  fatigue trend included. **Verify the direction of a label with geometry, never with how well the
  number it produces matches** -- a wrong label that happens to match is the one that survives.
  **THE HARNESS WAS RIGHT WHERE THE PHONE WAS WRONG, AND "REPRODUCES THE DEVICE" HID IT.**
  `capture-replay.ts` had stated the y-down convention in words since 09-29 and flipped an
  axis-less trace (`VERTICAL_AXIS` y: -1) to compensate; every stored take WITH an axis was replayed
  as the identity and so inverted exactly as the phone. The tests pinning "the harness reproduces
  the shipped mean" were therefore proving the harness inverted the same way. Both are the identity
  now; `the-concentric-is-the-way-up.test.ts` pins the premises, the synthetic both ways, the squat
  rep for rep, and forbids the old spelling with comments stripped; the grinding-set synthetic in
  `off-axis-segmentation.test.ts`, which was written y-UP and so agreed with the bug, emits y-down.
  **SCALE IS UNTOUCHED, VELOCITY IS RE-OPENED.** A range of motion is a magnitude, so every ledger
  row, every ruler uncertainty, the plate's MAD-to-sigma and confidence floor and the set-mean
  window fix from rounds six and seven all stand. The descent-fitted velocity overrides are REMOVED
  and kept as data with their corrected costing (`VELOCITY_OVERRIDES_REMOVED_2026_11_05`): on the
  drives the press reads **+3.5 / -2.7 / +2.4%** at the SHARED window (and +16 / +3 / +17% at
  0.08), the bench reads 20-48% high at every window because the drive trim removes a bench's slow
  start (its whole upward phases match the sensor's concentric duration), and the squat reads
  +5.0 / +1.2 / +4.0 / +3.2% at 0.04, **+1.2 / 0.0 / +2.0 / +2.2% at 0.02** -- the one per-lift step
  this round, `FITTED_OVERRIDES["Back Squat"].driveOnsetFraction` 0.02, with 0.0 the next. The
  shared 0.04 is left alone on purpose: the 10-07 method on the drives picks 0.0 (recorded in
  `the-drive-window-was-fitted-on-thirteen-sets.test.ts`), and a shared constant refitted the day
  a month of labels flipped is how a bad one gets in.
  **Rep counts moved both ways**: the 10-29 RDL, the 10-19 squat, the 10-02 row and bench set 8
  count every rep logged now; the 10-06 bench, the 10-02 bench, set 9 and bench set 3 each lose a
  grinding LAST press to `isEdgeRackArtifact`'s 2.5x duration rule (fitted on descents, which do
  not grind) -- the bench's open rule. And the press's missing rep is the FIRST (the clean, a
  pause, the press, one 2.6m phase), not the eighth folded into the re-rack as rounds four and
  five read it off the lowerings. 876 files / 3112 tests in the client and shared suites green;
  `KNOWN_UNDERCOUNTS` re-recorded on the drives. See docs/camera-tracking-notes.md, "Round eight".
  Calibration work: `verify_build` then `beta` on commit.
- **ROUND SIX, 2026-10-31: SET 3 OF ALL THREE LIFTS ON 705, AND THE EXPORT HAD BEEN LYING ABOUT THE
  SMOOTHING.** Taken over from Fable mid-session; nothing shipped a constant, which is the point.
  Three new ledger rows (bench set 3 **+5.5%**, Pendlay row set 3 **+23.2%**, press set 3 **+3.1%**),
  all three replaying as filmed to within 0.01% of the scale the phone shipped.
  **WHICH BUILD A CAPTURE RAN ON IS READABLE OFF THE EXPORT AND DOES NOT NEED THE RUN LIST.**
  `calibration.scaleYardstickAbstained` exists from 705, the row's `rulerUncertainties.depth` is
  0.6 from 703, `scaleBlend.identity` from round four. That is what settled that the three set-3
  takes are post-round-five rather than 703, which decides whether a measurement is evidence about
  the current pipeline or about a previous one.
  **THE PLATE STATES A CONSTANT UNCERTAINTY AND ITS EVIDENCE IS NOT CONSTANT.** It states
  `hypot(casting tolerance, COREML_BOX_LONG_EDGE_UNCERTAINTY)` = 0.0576 against every body ruler's
  0.2, which is **12x the inverse-variance weight**, so on both lifts where a plate was found it
  carried **86%** of the blend -- recomputed from the export's own candidates, 4.157e-3 against a
  shipped 4.15751e-3 on the bench and 4.840e-3 against 4.84026e-3 on the row. And the two plates are
  not the same instrument: the bench's lock held **256** of 865 frames with 206 plate frames at
  **0.93** confidence, while the row's held **ZERO**, with 20 plate frames of 663 at **0.44** and all
  59 fresh detections broken on low confidence. Both stated 0.0576. A median off 20 jittery frames
  clears `MIN_CALIBRATION_SAMPLES` (5) and then asserts the detector's HELD-OUT MEDIAN noise as
  though it were this take's. **That is the shoulder ruler's bug of 2026-10-09 one instrument over**,
  and the cure this repo already uses is `max(floor, this take's own scatter)`, floored so it can
  only LOOSEN; the per-frame box edges are already collected at the measurement site, so the scatter
  is a diagnostic rather than a new sensor. **NOT FITTED YET, deliberately** -- Rule #6, two takes is
  two points, and the bench's plate is the one that EARNED its weight and must not lose it.
  **ALSO: THE DIRECTION FLIPPED AT THE 657 RETRAIN.** The old model boxed 2-7x too LARGE and every
  plate was correctly refused; these are 7.3% and 19.2% too SMALL, which reads as a scale too HIGH.
  Any reasoning in this file from before 2026-10-09 about oversized plates describes a model that is
  no longer shipping.
  **`plateBoxToExpectedRatio` DID NOT CATCH IT, AND THE DENOMINATOR IS WHY.** It read **0.964** on
  the row -- which looks like a perfect box -- because it divides by the blend with the plate removed
  and that pair spans **58%** on that take, so a plate 24% high lands near its midpoint and scores as
  corroborated. The bench read 0.849 on a plate only 7.8% off, so across those two takes it is not
  even monotonic in the plate's real error. **The 10-09 note asked for exactly this take** ("near 1.0
  and the row is solved; at 1.2-1.5 the next work is a corroboration rule") and it arrived at 0.964
  with the row 23% out: **a corroboration measure whose denominator is a wide disagreement cannot
  refuse a candidate that sits inside the disagreement.**
  **AND ROUND FIVE'S YARDSTICK RULE IS NOT WHAT THE ROW'S SET 3 IS ABOUT** --
  `scaleYardstickAbstained` and `scalesRejectedAsImplausible` are both EMPTY on it, so +52.8% ->
  +23.2% across builds is a different fault rather than a partial cure. Recorded because reading an
  improvement as the last fix working is how a session loses a round.
  **AND THE BENCH'S MEAN WAS A BUG THIS FILE'S OWN COMMENT ALREADY DESCRIBED, 780 LINES ABOVE THE
  LINE THAT STILL HAD IT.** Scott: "We are only looking at bench set 3." Its three errors are ROM
  +5.5%, mean +12.1%, peak +25.3% -- and a mean error 2.5x the distance error is not scale, it is
  the clock, which is the 2026-10-06 argument word for word. `romM`'s own comment in
  `bar-tracking.ts` is headed **"THE DISTANCE AND THE TIME MUST COME FROM THE SAME WINDOW"** and
  fixed the REP's mean to `driveRomM / driveDuration`; **the SET's mean is a separate aggregation
  one function down and went on summing `romM` -- the WHOLE PHASE's distance -- over
  `driveDuration`**, the exact pairing that comment names, for twenty-five days. It did so because
  `driveRomM` was never put on the concentric record, so the set-level code reached for the only
  distance that was there; `meanPowerWatts` beside it had the same line. The fix is one field and
  two reduce callbacks. Bench set 3: **+10.4% -> +2.9%**.
  **COSTED ON ALL TWELVE TRACED SENSOR-PAIRED TAKES AND IT IS NOT A CLEAN WIN, which is the part to
  read.** Seven better, five worse, and the split is exactly on sign: **every take that read HIGH
  improved** (set 3 +10.4->+2.9, bench set 1 +8.9->+5.5, oblique +9.9->+5.1, set 10 +3.4->-1.1, the
  10-02 row +7.1->-2.1, the 10-02 push press +2.4->-1.3, set 9 +57.8->+35.0) **and every take that
  read LOW got one to three points worse** (clean -13.3->-14.2, dropout -29.0->-32.2, bench set 2
  10-02 -40.8->-41.9, squat set 1 -6.5->-9.8, squat set 2 -20.5->-22.1). Median |err| 13.3% ->
  14.2%, worst 74.2% -> 68.2%. **It ships anyway**: it is a bug with the file's own comment naming
  it, and keeping a wrong formula because it cancels another error is the shape this file refuses
  elsewhere. The honest reading of the five is that **the inflation was MASKING a genuine low read**
  on them, and those are now visible rather than hidden.
  **AND IT VOIDED A FITTED CONSTANT'S EVIDENCE WITHOUT CHANGING ITS VALUE -- the general lesson of
  the round.** Round four fitted the bench's own `driveOnsetFraction` 0.03 against this mean, and
  narrowing the window used to move only the DENOMINATOR, so a smaller fraction always dragged a
  too-high mean down. With both sums from the drive window **0.03 is INERT on both 10-30 bench
  takes** (+5.9% and +3.0% at 0.03 AND at the shared 0.04, identical to the hundredth). It is KEPT,
  because it is still the better value where the older corpus responds (oblique +5.7% against
  +8.6%, set 7 +2.6% against +7.8%, set 10 -1.3% against +1.3%), and `FITTED_OVERRIDE_EVIDENCE`
  carries the re-measured sweep rather than round four's. **Before fitting a window constant
  against a velocity, check which window that velocity's numerator and its denominator each come
  from.** Round five's press `driveOnsetFraction` 0.08 was fitted the same way and now reads -6.2%
  / -5.0%; the sweep puts 0.10 at -3.8% / -2.7%, which is round five's own named next step, and it
  is **NOT refit here** because Scott asked for the bench only and the press's set 3 carries a
  1.188 foreshortening.
  **0.02 IS STILL REFUSED, for round four's reason re-measured**: re-swept on the ten bench takes
  with a sensor mean (rep counts unchanged at every fraction) it is bias -6.1% / median 11.3%
  against 0.03's +3.1% / 14.3%, and on the five clean responsive takes it is median 1.5% / bias
  -2.4% against 3.0% / +3.2% -- tempting -- while the trace-poor bench goes -32.1% -> -42.9%. It
  closes the mean and widens the spread, which Rule #6 says is not the change.
  **THE PEAK IS OPEN AND 200ms IS ALREADY ITS BEST VALUE**, so the lever is not the one held back:
  swept on seven bench takes with a sensor peak, 165 is bias +3.0% / median 10.9%, **200 is +0.2% /
  9.3%**, 240 is -2.7% / 10.3%, 280 is -9.1% / 10.8%. Only the two 10-30 takes read high (+14.4%,
  +19.8%) where every 09-29/09-30 take sits at or below zero -- and those two are the ones where
  the retrained detector's plate decides the scale at 86% of the blend. A +5.5% scale accounts for
  5.5 of set 3's 19.8 and the other 13 is unexplained: the next thing to read on a bench.
  **WHAT THE PIPELINE ALREADY GOT RIGHT, recorded so nobody spends a round on it:**
  `repConsistency` flagged set 3's reps 7 and 8 (rep 7 is 66.3cm on a 37cm bench, 1.7x the median)
  and `setRangeOfMotion` DROPS them, which is why the range of motion reads +5.5% rather than +11%.
  The velocities do not read that flag, and excluding the two moves the set peak 1.14 -> 1.135,
  because rep 7 is high and rep 8 is low and they cancel. The outlier flag is not this take's lever.
  `the-set-mean-measures-one-window.test.ts` states what is FORBIDDEN and discovers its subjects:
  every `setConcentric.reduce(` in `bar-tracking.ts`, bounded by matching its own brackets, and
  none may sum `romM` beside a sum of `driveDuration`. One case DRIVES the real summariser on the
  real bench trace against both candidates, because a scan over an aggregation sees the names it is
  written with and never which way it goes. Five mutations, each caught; **the comment strip is
  INERT today and the file says so** -- none of the three explanations writes the reducer form the
  scan matches -- so it is exercised on a synthetic input covering all three of its passes.
  **AND BENCH SET 3'S SCALE WAS A STATISTIC, NOT A DETECTOR FAULT: A MAD IS NOT A SIGMA.**
  With the mean fixed the take is ROM +5.5% and peak +19.8%, and the ROM turned out to be a
  conversion. **The plate that caused it had done nothing wrong**, which is what made it findable:
  `calibration.referenceObject` -- carried since the shape blob was added and never compared across
  two takes -- says the bench's plate was boxed over **205 frames at 0.60-1.00 confidence with an
  aspect ratio of 0.93** (a disc seen face-on, the best plate read in the corpus) against the row's
  **6 frames at 0.50-0.89 and an aspect of 0.71**, six clearing `MIN_CALIBRATION_SAMPLES` of 5 by
  one. **Both state the same 0.0576**, so the signals that separate an earned read from an unearned
  one are already in the export and nothing reads them -- that is the ROW's lever and is still open.
  On the bench it means the box being 7.3% small is **1.26 sigma** of what the constant states, an
  ordinary draw, and the take shipped +5.5% high only because at 12x a body ruler's weight the plate
  carried **86%** of the blend while the two body rulers bracketing the truth from below (-7.7% and
  -9.3%) held 7% each. **A well-behaved ruler's ordinary noise became the set's number.**
  **THE 0.056 IS A RAW RELATIVE MAD AND IT WAS READ AS A SIGMA.** `validate_box_size.py` computes
  `median(|r - median|)` and its own comment says MAD rather than stdev is deliberate -- correct for
  MEASURING a detector whose tail must not set its spread. But the consumer is
  `reconcileScaleEstimates`, an inverse-variance blend weighting by 1/sigma^2, which needs a sigma:
  for a normal core **sigma = MAD / 0.6745 = 1.4826 x MAD**, so the raw MAD understated the plate's
  sigma by a third and **overstated its weight by 2.2x** -- 12.1 times a body ruler's where the
  measurement supports 5.7. `COREML_BOX_LONG_EDGE_RELATIVE_MAD` is the measurement now and
  `COREML_BOX_LONG_EDGE_UNCERTAINTY` is `that / 0.6745` = 0.083, the division spelled out so a
  retrain updates only the MAD, and the script's own footer says so because the next person to run
  it would otherwise paste the MAD straight back over the sigma.
  **COSTED ON ALL TWENTY LEDGER ROWS: THREE BETTER, NONE WORSE, SEVENTEEN UNCHANGED** -- only the
  rows whose plate actually joined the cluster move. Bench set 1 **+3.21% -> +2.20%**, bench set 3
  **+5.52% -> +3.58%**, Pendlay row set 3 +23.21% -> +22.68%; the other plate rows are untouched by
  construction because their plates stepped out or were refused. It widens the plate's own agreement
  window 0.115 -> 0.168 (the hazard this file names as "a change that widens an uncertainty widens a
  TOLERANCE somewhere"), both far under the 0.4 ceiling, and the twenty-row replay is what says no
  cluster flipped. **It is a FLOOR on the correction rather than an overshoot**: MAD / 0.6745
  recovers a GAUSSIAN core's sigma and box ratios are heavier-tailed than that (6% of val plates box
  past 1.25x). Nothing is fitted -- no take chose the 0.6745 -- and `FITTED_OVERRIDES` is untouched.
  **AND A CHARACTER WINDOW BROKE A TEST WHILE FIXING IT, which is the cheap half of why this file
  forbids them.** `the-plate-states-the-detectors-own-noise.test.ts` found the docblock naming the
  script with `src.slice(at - 2000, at)`; splitting one declaration into two put the long docblock
  above the FIRST and the window above the second found only the short one. Bounded by the
  docblock's own `/**` now, with a second assertion that the sigma is DERIVED and never retyped as a
  literal. Three mutations on the conversion, each caught (the raw MAD reds five cases, a retyped
  0.083 reds the derivation case, an over-conversion reds six).
  **DO NOT CHASE THE DETECTOR on a take whose `referenceObject.samples` is in the hundreds and whose
  aspect is near 1.0** -- read the sigma it is being handed instead.
  **THE RECORD WAS WRONG AND THE PIPELINE WAS RIGHT: `velocitySmoothingMs`.** Every export said 165,
  including a bench that round four gave **200** in `FITTED_OVERRIDES`. `bar-tracking.ts` reads it
  off the record correctly (`tune.velocitySmoothingMs`, the `speedsReportedMps` line);
  `av-bar-tracker-dialog.tsx` wrote the shared module constant into the blob. It was the right value
  for as long as every lift shared it, so **the first export that NEEDED the field to be true is the
  first one in which it was false** -- the ninth instance of this file's correction-wired-to-one-path
  shape. It matters more than a cosmetic field because `FITTED_OVERRIDES` exists to move one lift
  without the others, and a diagnostic reporting the SHARED value makes a per-lift fit and its
  absence identical on the row where it is read; same argument `calibration.scaleBlend` was built on.
  `a-diagnostic-states-this-lifts-own-number.test.ts` states what is FORBIDDEN: the subjects are
  DISCOVERED (every `calibrationDiagnostics.<field> =` write whose field is a key of the per-lift
  record -- 19 writes in the dialog), each must resolve `cameraTunablesFor(...)`, and a
  SCREAMING_CASE constant or a bare literal is refused. Expressions bounded by **matching their own
  brackets**, never a character count and never "the next semicolon" (the fixed value spans four
  lines and holds a call). Five mutations, each caught; **the comment strip is DRIVEN directly
  rather than mutation-proved, and the file says why** -- removing it leaves every other case green,
  because every forbidden word sits in a docblock ABOVE the bounded span, so the strip is exercised
  on a synthetic input covering all three of its passes instead of being claimed on faith.
  **THE PRESS IS ONE LIFT.** Scott, 2026-10-31: "The push press is the shoulder press, they don't
  have another name." The OVR's "Push Press" label is its own vocabulary, so all three press takes
  are one identity's evidence and round five's `driveOnsetFraction` 0.08 was fitted on this lift
  rather than across two. **This corrects the 2026-10-07 note** that held a push press out of the
  press's evidence until one was filmed without the dip: the concern there was GEOMETRY (that take's
  `axisForeshortening` was 1.452), which is a reason to weigh a take and never a reason to call it a
  different lift. Set 3's foreshortening is 1.188 (1.56m of its 2.89m travel along the lens, against
  the row's 1.007 and the bench's 1.112), so its +3.1% is partly luck and **0.08 is not stepped to
  0.10** -- round five's trigger was "if the next press still reads low" and -2.4% is not low.
  **BENCH SET 2 HAS AN OVR SCREEN AND NO FORGE CAPTURE, FOR THE SECOND EXPORT RUNNING** (0.69 /
  0.97 / 14.9in). Sets 1 and 3 are both present, so it is that one take, and it is unexplained.
  **The bench's peak is the other open item and the lever is not the one held back:** set 3 reads
  mean +12.1% AND peak +25.3% on the cleanest trace in the corpus (737 samples, cadence 0.979, 4
  dropouts, 8 of 8). The WINDOW moves the mean and the SMOOTHING moves the peak, so round four's
  held-back 0.02 window is not the answer to a peak error. Status board and
  docs/camera-tracking-notes.md "Round six, 2026-10-31" carry the evidence. Calibration work, but
  **no camera number moves**, so it batches rather than taking a beta of its own.

Two things worth saying out loud when someone tests this:
- **The gate is native, the evidence is not.** The arbiter runs in the build,
  but its telemetry is only readable on the admin tracking report, which is
  served from `storage.ts` and ships on a Render deploy. Testing report changes
  by installing a build will show nothing.
- The Institutional Service Agreement is with the attorney alongside the four public
  documents and has not been sent to any school. Since 2026-09-19 a school's primary
  coach can fill in their own details on /documents and download it as a PDF
  (`shared/institutional-service-agreement.ts` is the text, `server/institutional-agreement-routes.ts`
  fills it). Since later that day it can be SIGNED in the app: the primary coach reads the
  text on /documents, ticks that they are authorised and have read it, types their name, and
  `POST /api/coach/institutional-agreement/sign` writes the signed PDF as an ACCEPTED
  `institutional_agreement` waiver (reviewSource `in_app_signature`), an
  `institutional_agreement_signatures` row (the evidentiary record: text hash, IP, user agent,
  typed name; insert-only) and a consent record. Paper stays as the fallback. Downloading a
  copy never writes a record -- only signing or uploading does. The agreement text is still
  under attorney review; a change to it changes the hash on every later signature, which is
  the point of storing it.

## 1.0 WAS REJECTED ONCE, ON METADATA ALONE: THE EULA HAS TO BE IN APP STORE CONNECT TOO

Added 2026-10-25. Apple's only finding on 1.0, Guideline 3.1.2: the app sells auto-renewable
subscriptions and "does not include a functional link to the Terms of Use (EULA) in the app
metadata that appears on the app's App Store product page." Nothing in the binary; no new build.
The License Agreement field had been left on Apple's standard agreement (the default on every
app), which is why the product page showed no link.

**Fixed in App Store Connect, same morning, and resubmitted on the same build:** License
Agreement switched to Custom with the full Forge EULA pasted from the live site
(`/api/legal-documents/eula`, the attorney-reviewed text, all territories), and two lines
appended to the Description -- `Terms of Use (EULA): https://forgeperformancesystems.com/eula`
and `Privacy Policy: https://forgeperformancesystems.com/privacy`. **The Description also said
"Forge is in closed beta"**, two weeks after billing went live; it reads "Sign-up on the website
is currently by invite code" now, which is the half that is still true.

**So the EULA now lives in two places**, the site and App Store Connect, and an edit to the
reviewed document is an edit to both. Do not switch the field back to Apple's standard
agreement: it is the generic licence this file already rejects (one copy on one computer, no
Apple-required clauses, an entire-agreement clause over the Terms and the consents).

## 1.0 WAS REJECTED A SECOND TIME, ON THE PURCHASE SCREENS: THE LINKS GO IN THE APP, NOT ONLY THE LISTING

Added 2026-10-29. Apple's second pass on build 691 (reviewed on an iPad Air 11-inch M3) came back
with three items, and only one of them is code:

- **Guideline 3.1.2(c): no functional link to the Privacy Policy or the Terms of Use (EULA)
  INSIDE the app, and the purchase flow stated no subscription length.** The listing fix of
  10-25 put both links on the product page; the reviewer then looked for them in the app and
  found neither -- the legal pages were routes (`/privacy`, `/eula`, `/legal`) reachable from the
  marketing footer and from nowhere a signed-in person goes. `SubscriptionLegalLinks`
  (`client/src/components/subscription-legal-links.tsx`) is the one sentence and the two links,
  drawn on every surface that sells something: the Upgrade screen (both rails), the All Classes
  card (full and compact), the coach Billing screen (the add-ons card and the plan card), the
  Coaches Corner upsell card, the sport-coaches page (latent) and the per-lesson unlock (unused
  machinery, still a purchase). The links are the app's OWN routes, never an absolute URL: the
  native paywall scan refuses handing an iOS buyer to a browser for a checkout and Apple reads a
  terms link the same way. The App Store auto-renewal sentence (charged to the Apple ID, renews
  unless cancelled 24 hours before the period ends, managed in App Store settings) is drawn only
  inside the iOS app, because on the web it would be false. Account Settings carries the three
  links for every role (the guardian dashboard renders that dialog too) and the More menu has a
  "Terms & Privacy" entry on all three AppShell roles.
  `every-purchase-surface-links-the-legal-documents.test.ts` discovers the surfaces from what
  they DO (a store purchase call or a checkout POST), comments stripped, and requires the
  component on each -- commenting it out of one surface reds it. **Compliance class: its own
  `verify_build` and `beta`, not the batch.**
- **Guideline 2.1: what the promo/Forge code is and where it comes from.** Answered in words
  (the reply is in the session scratchpad, `asc/4-reply-to-app-review-2026-10-29.txt`): a
  Forge code is created on More -> Billing -> Redeem codes and handed out by Forge (mailing-list
  campaigns, onboarding, events), never obtainable in the app; it unlocks a free-time window of
  the paid Free Agent features or a percent off a card-billed subscription, and never bypasses
  StoreKit. The "App Store code" button is Apple's own offer-code sheet. **A reviewer may ask for
  a code: create a 30-day `new_accounts`/`everyone` free-time code for them and put it in the App
  Review notes**, which is where the notes template (`asc/5-app-review-information-notes.txt`)
  has a `[CODE]` placeholder.
- **Guideline 2.3.6: the Age Rating declared In-App Controls (Parental Controls, Age Assurance)
  the reviewer could not find.** Set both to **None** on App Information. Forge takes a date of
  birth and holds an under-13 account until a guardian claims it by email, which is consent
  management, not a parental-control setting or an age-assurance method in Apple's sense -- and
  claiming it invites a reviewer to go looking for a switch they cannot reach without an under-13
  signup and the guardian's inbox.

What the reply needs beside the text: a screen recording of the Upgrade screen on an iPhone on
the new build (plan cards, the sentence, each link opening), and the App Review Information notes
updated with the subscription titles, lengths and prices.

**AND THE FIRST TAP ON ONE OF THOSE LINKS IN THE APP WAS A DEAD END.** Build 693, Scott on his
phone: "once i clicked on EULA i cant exit out of it only scroll to the other documents, on every
page should be the navigation bar at the top with the 3 lines so i can easily navigate on any
page." The legal pages were written as PUBLIC pages for a browser with a back button, and the
only way out inside the native app was the Forge mark at the top, which reads as a logo.
`client/src/components/legal-page-chrome.tsx` frames a document by who is reading it: a
signed-in athlete, coach or admin gets the AppShell (nav bar, More menu, account button), a
guardian gets a "Back to your dashboard" bar (they never render the AppShell), and a visitor with
no session gets the public page exactly as before. **The AppShell is a LAZY import there on
purpose**: the legal pages are eager (public routes) and the shell carries every dialog in the
app, so a static import would put all of it on a signed-out visitor's first paint, which
`bundle-budget.test.ts` refuses; the Suspense fallback is the document itself, so nothing blanks.
Run 694 was its `verify_build` and **695 the upload**: the build that replaces 693 on the version page.

## 1.0 WAS REJECTED A THIRD TIME, FOR THE FORGE CODE: A PROMO CODE IS A PURCHASE MECHANISM

Added 2026-11-06. Apple's third pass, on build 695, one item, Guideline 3.1.1: "The app unlocks or
enables additional functionality with mechanisms other than In-App Purchase ... Specifically, the
app uses promo code to unlock or enable subscription." The screenshot was the Upgrade screen's
Forge CODE box, reading "Full access is free through 11/10/2026" above it on the review athlete.
Apple's remedy, in their words: remove the feature and any other that unlocks functionality outside
the App Store; for discounts or free access, create offer codes for the In-App Purchases.

**THE COMMENT ABOVE THAT BOX ARGUED THE OPPOSITE, AND THE 10-29 REPLY TO APP REVIEW HANDED THEM
THE CODE.** The box shipped 2026-10-15 under "It is not a store product -- it writes Forge's own
trial row, so Apple's rules on where a purchase happens do not reach it", and the reply to the
second rejection's 2.1 question described exactly how a Forge code grants the paid Free Agent
features and gave the reviewer a code to try. That is the sentence 3.1.1 is about: WHO writes the
row is irrelevant, what matters is that typing something other than an In-App Purchase turns the
paid features on. **A free-trial code is a purchase mechanism**, whatever the table it writes to.

**THE FIX IS ONE PREDICATE AND THREE CONDITIONS; NOTHING IS DELETED.** `forgeCodeEntryIsAllowed()`
in `client/src/lib/forge-code-entry.ts` is `!Capacitor.isNativePlatform()`, and the three surfaces
that take a Forge code draw their box only behind it: the Upgrade screen's card (sentence and box
both), the optional Promo code field at sign-up (`promoCodeApplies` reads it first), and the primary
coach's Redeem-a-code box in Account Settings. It asks `isNativePlatform`, not the iOS check,
because Google Play's billing policy reads the same way, so the answer is "web only" and not "not
iOS". **What stays on the phone**: the "App Store code" button (Apple's own offer-code sheet,
`redeemAppleOfferCode`) and Restore Purchases, both of which 3.1.1 wants there. **What is
untouched**: the two redeem routes, the signup handler's code check, `shared/promo-codes.ts`, the
admin screen that mints codes, and the Stripe promotion codes -- a code typed on the website works
exactly as before, and an account that redeemed one earlier keeps its trial. The web is where
Forge's codes live; the App Store's codes live at Apple.

`a-forge-code-is-never-typed-in-the-native-app.test.ts` DISCOVERS the surfaces (every client file
that posts to a redeem-code route or sends `promoCode` in a body -- a fourth is found the day it is
written), finds the code input by what it BINDS rather than a test id, walks back to the JSX
conditional enclosing it by matching brackets, and requires that condition to call the helper
directly or through a local const whose initializer does (signup's `promoCodeApplies`). It drives
the helper under a mocked Capacitor both ways. Five mutations, each caught by the right case, the
fifth being a comment quoting `forgeCodeEntryIsAllowed() && (` above an unconditional card -- the
strip is what reds it, and a case proves the raw text would have passed.

**WHAT GOES BACK TO APPLE.** Build **714** (run 713 its `verify_build`, both on `5003fef`,
2026-11-06) is the resubmission, a reply that names the change and says the only code the app
accepts is an App Store offer code, and the App Review notes with the Forge-code paragraph and the
test code REMOVED (the template in the session scratchpad, `asc/5-app-review-information-notes.txt`,
carried a `[CODE]` placeholder for exactly the thing Apple objected to). **Create the offer codes
in App Store Connect** for the three Free Agent subscriptions if a launch discount on iOS is still
wanted; that is the rail Apple allows and the button for it is already on the screen.

## THE THREE DEMO ACCOUNTS ARE BACK, EMPTY, AND THEIR PASSWORDS ARE ON RENDER, NEVER HERE

Added 2026-10-28. Scott: "reinstate those 3 accounts, but wipe all data associated with them ...
change the passwords to something random and hard to generate ... i need these 3 accounts for
social media screenshots, they have no way of taking these screenshots as they don't have access
to the actual app." `coach@forge.app`, `athlete@forge.app` and `freeagent@forge.app` exist again
on production, created fresh by the seed (the 2026-10-11 purge took every row they ever had, so
nothing of the old data survives), so a Claude session can sign in as them headless and take a
screenshot of the real app (Rule #4).

**THE PASSWORDS ARE NOT IN THIS FILE AND NEVER WILL BE. THE REPOSITORY IS PUBLIC.** They live in
ONE Render environment variable, `DEMO_ACCOUNT_PASSWORDS`, a JSON object keyed by address
(`{"coach@forge.app":"...","athlete@forge.app":"...","freeagent@forge.app":"..."}`). A Claude Code
session in this environment reads it off the service in one line, because a read-only Render API
key is injected for `api.render.com`:

```
curl -sS "https://api.render.com/v1/services/srv-d9mfqflbedkc73dlguhg/env-vars/DEMO_ACCOUNT_PASSWORDS"
```

Read it, use it, never print it into a log, a commit or a chat message. Scott reads it in the
Render dashboard under Environment.

- **The variable is the switch** (`server/demo-accounts.ts`, `ensureDemoAccounts` in `seed.ts`;
  the same shape as `SEEDED_ADMIN_PASSWORD`): while set, the seed creates the three accounts and
  re-applies each password on every deploy, so rotating one is one variable change and a redeploy;
  delete the variable and redeploy and the seed retires them through `deleteUserRecord`, exactly
  as on 2026-10-11. A malformed or partial value is refused as a whole and logged.
- **What they are:** a head coach ("Coach Riley", beta-flagged, planned headcount 10), an adult
  athlete on that roster ("Jordan Athlete") and an adult Free Agent ("Morgan Freeagent"), both
  beta-flagged and kept on the current Terms so no dialog stands in front of a screenshot. No
  program, assignment, logged set, testing number or class grant is seeded for them any more;
  whatever a screenshot needs is typed on the account by whoever takes it. **Their REQUIRED
  PAPERWORK IS seeded** (restored 2026-10-29, Scott: "just sign them so the warnings go away"):
  each account's own checklist is filed as ACCEPTED placeholders that say in words they are demo
  data (`fileUrl: seed://demo-account-placeholder`, `reviewSource: seed_demo_account`), so the
  document gate and its banner stay quiet. `document-gate-blocks-use.test.ts` holds that to the
  three demo addresses, inside `ensureDemoAccounts`, and nobody else.
- **They cannot skew anybody's numbers**, which is why they were deleted in the first place: the
  nightly cohort norms rebuild and the strength percentile's peer query exclude the three
  addresses by name (`DEMO_ACCOUNT_EMAILS_SQL_LIST`), the research mirror and the platform-trends
  dataset already require a research consent they never give, and leaderboards are scoped to the
  demo coach's own roster. `server/demo-accounts.test.ts` pins all of it.
- **They are exempt from the new-device email IN CODE** again (`DEMO_ACCOUNT_EMAILS` in
  `device-trust-policy.ts` re-exports the one list); their addresses deliver nowhere.
- **`DEMO_ACCOUNT_PASSWORD` (singular) on Render is a dead variable** from before 2026-10-11 that
  no code reads; it stays until Scott deletes it. Do not confuse the two.
- **The push gate caught a fifth production advisory on the way**: `qs` <=6.16.0 (moderate, DoS in
  `qs.stringify`, reached through express). The existing `qs` override already allowed it, so a
  plain `npm update qs` moved the lock to 6.17.0 (three lines, no package added or removed) and
  both audits read 0 at or above moderate.

## Coaches Corner: worth the $19.99, and what counsel said about the textbook

Added 2026-10-03. Scott: "we have the cscs book uploaded now ... can we add verbiage to those
classes? quizzes? build more classes? make it worth its value" and then "we bought the cscs
book, but can we profit from it?" Counsel answered the same day (docs/legal-open-questions.md,
questions 12 and 13), and the answers shape everything below.

- **An outside textbook never feeds paid content.** Copyright turns on market substitution and
  the publisher's EULA forbids ingestion; without an express licence, no retrieval over the book
  reaches a subscriber. `knowledge_sources.derivedContentLicensed` is the gate: false by default,
  set by an admin only with the licence written into `licenceNote`, and
  `searchKnowledgePassages({ licensedOnly: true })` is what the Coaches Corner draft and the
  citation pass read. **The AI assistants READ THE WHOLE LIBRARY, book included, by Scott's
  decision** (2026-10-04, reverting a same-day change that had narrowed them to licensed
  sources: "i want everything to read the book, we will be uploading others materials, and as
  long as we are summarizing we are fine"). The chat coach, both program-builder paths,
  nutrition, readiness and the class drafter retrieve across every source. Counsel's position
  (question 12) is recorded and was put to him; this is his call and it stands until he changes
  it. Do not re-narrow the assistants on counsel's note alone.
- **Paraphrasing the book is NOT the loophole** (counsel, 2026-10-04, question 14, on Scott's
  "there is no plagiarism for paraphrase"): a chapter-by-chapter paraphrase sold as a course
  copies the book's selection and arrangement and is market substitution. What IS allowed is
  what every track and class already does: Forge's own outline first, written from general
  knowledge across sources, the book used only as a fact reference. Never start a track from
  the book's table of contents, its examples, analogies or charts. The EULA point is about
  machine ingestion of the file, which is why the AI draft gate stays.
- **"Ask the library"** (`askCoachesCornerLibrary`, `POST /api/coach/academy/ask`) answers from
  Forge's own tracks and principles only, cites the lessons it used as chips that open them, and
  says when the library does not cover a question. Stateless.
- **The admin builder drafts from licensed sources** (`generateAcademyTrackDraftFromLibrary`):
  lessons, a ten-question quiz and the AI principles in Forge's own words, page citations under
  each lesson, and `server/academy-draft-guard.ts` refusing any lesson that repeats more than
  twelve consecutive words of a passage. "Find citations" attaches further reading by retrieval
  alone. `academy_lessons.sources` carries citations as page pointers, never text.
- **Quizzes are scored on the server** (`academy_quiz_attempts`, 80% in `shared/academy-quiz.ts`,
  best attempt counts); a track is complete when every lesson is read and the quiz passed, and
  only then does `GET /api/coach/academy/tracks/:id/certificate` issue a printable certificate
  that names Forge and no certifying body.
- **Twenty-four tracks.** The original seven, six written 2026-10-03 (energy systems, speed and
  agility, plyometrics, warm-up and recovery, testing, technique and safety) and eleven written
  2026-10-04 on Scott's "All of them. Every chapter" (muscle and force, biomechanics, adaptation,
  hormones and sleep, fueling, supplements and substances, writing a resistance program, aerobic
  programming, the mind in performance, women/older/returning athletes, the facility and duty of
  care), all in `server/seed-data/coaches-corner/`, each four lessons and eight questions, added
  by title on deploy. The eleven are Forge's own syllabus of the field, written from general
  knowledge with no book open (question 14); the topic list is the FIELD's, not any book's.
  Five learning paths. `tracks.test.ts` checks shape, the marks, and that no two lessons across
  all seventeen repo-written tracks share a long run.
- **No certification mark on any surface.** "CSCS-aligned" is gone from the upsell card and
  `client/src/lib/no-certification-marks.test.ts` refuses CSCS and NSCA in client pages and
  components. A coach's own credential in their bio is theirs to state.
- **Added 2026-10-04, Scott's list ("Yes 1 ... yes 15"):** every track lesson can carry
  flashcards (`academyLessons.flashcards`, no on/off switch, an empty list is off) and the
  track quiz takes the same four shapes as the class quizzes (`academyQuizQuestions.questionType`
  / `payload`, graded by `shared/class-quiz-grading.ts`; the key never leaves the server before
  grading, and the old `picks` body still grades). The quiz and flashcard editors live in
  `client/src/components/lesson-quiz-editor.tsx` and BOTH builders draw them. A coach's private
  note per lesson (`academy_lesson_notes`, nobody else's route reads it). "Flag this lesson"
  needs a reason of at least ten characters (`academy_lesson_flags`; Scott: "flagging is
  useless if they can't say why"), worked on the admin analytics page. Every track shows its
  release date and wears New for thirty days (which since 2026-10-11 is the only thing that
  tells a coach new content arrived -- the monthly digest that also named them is deleted).
  "Apply this to my roster" at the end of a track seeds Ask the library with the roster toggle
  on. The Continue row (in-progress tracks, most recently read first, opening at the first
  unread lesson) sits at the top of the library; the certificate wall (every finished track
  and path, dated) sits at the BOTTOM, on purpose.
- **Read-aloud is BUILT AND SWITCHED OFF** (`READ_ALOUD_ENABLED = false` in
  `client/src/components/read-aloud.tsx`; Scott, 2026-10-04: "remove the option, we don't know
  if anyones going to even use it, so once it becomes a need we will add it"). The code stays:
  `server/read-aloud.ts`, `shared/read-aloud-text.ts`, the routes. With the flag on, every
  class page and every track lesson has a Listen control.
  With no provider it reads with the device's own voice and SAYS SO (Scott asked for a real
  voice, and the device voice is not one). A natural voice needs `READ_ALOUD_PROVIDER=openai`
  and `OPENAI_API_KEY` on Render, which are Scott's to set; then a page is narrated ONCE, cached
  under `STORAGE_PATH/narration` keyed by provider, voice, model and text, and served public by
  URL like a lesson video. `READ_ALOUD_VOICE` (default alloy) is the one narrator for the whole
  library. The admin preview uses the device voice only. Anthropic offers no text-to-speech, so
  this is a second provider and a second bill, logged to the console per narration.

Later the same day, Scott: "what else can we build/add for the coaches corner?" and then "build
it all in order" less office hours, session plans, printable handouts, program templates and
lesson video. What landed:

- **THE PEER DISCUSSION BOARD IS GONE** (2026-10-11, Scott: "i don't want a discussion board so
  delete that too"). It existed 2026-10-03 to 2026-10-11: `coach_discussion_threads`, `_replies`,
  `_reports`, nine coach routes under `/api/coach/discussion`, six admin ones, the Discussion tab
  on `/coach/coaches-corner`, `/admin/coaches-corner/reports`, the board paragraph of the monthly
  digest draft and the two counters on the analytics page. All removed, and the three tables are
  DROPPED by `reconcile-schema.ts` (IF EXISTS, reports then replies then threads, proven on a
  database that had them and on a fresh one). **The App Store listing text for the add-on still
  reads "Coach library, programs and peer discussion"** -- that is in App Store Connect, not the
  repo, and is Scott's to edit; nothing in the app or the review notes points at a board now. Do
  not rebuild it on the strength of that listing line.
- **Learning paths** (`academy_paths`, `academy_path_tracks`): ordered sets of tracks for a kind
  of coach, three seeded (`COACHES_CORNER_PATHS_2026_10`, by track title, created once), edited
  on the admin Coaches Corner page. A path is complete when every track in it is, and earns its
  own certificate (`/coach/coaches-corner/path-certificate/:id`). `academyProgressForCoach` in
  routes.ts is the one progress computation the catalog, the paths and both certificates read.
- **THE MONTHLY DIGEST IS GONE** (2026-10-11, Scott: "remove the monthly digest i have no idea
  what that even is, just delete it in totality, no need"). It existed 2026-10-03 to 2026-10-11:
  an admin drafted "what's new in Coaches Corner" from the last thirty days, tested it on
  themselves and sent it to every coach holding the add-on with `notifyEmail` on, reusing the
  launch list's campaign table under `audience = "coaches_corner"`. All removed -- four admin
  routes under `/api/admin/coaches-corner/digest*`, `coachesCornerDigestRecipients`,
  `AdminCoachesCornerDigest` and its render on the admin Coaches Corner page, and
  `coaches-corner-digest.itest.ts`.
  **AND SO IS THE SHARED PLUMBING THAT ONLY IT USED, WHICH IS THE HALF A DELETION USUALLY
  LEAVES BEHIND.** Four `storage.ts` methods (`listCoachesForDigest`, `findRunningCampaign`,
  `createCampaign`, `listCampaigns`) had the digest as their ONLY caller -- the launch list runs
  its own inline queries in `email-list.ts` -- so they went with it, and the
  `emailListCampaigns` import with them. `runCampaign` loses its optional `recipients` list and
  its `brandForUserId` pass-through (the launch list always took the `??` fallback), and
  `CampaignRecipient.unsubscribeUrl` is `string` rather than `string | null`, because the
  nullable link was what selected the SECOND footer: "your Forge account has Coaches Corner,
  turn off email notifications". A sentence about an account entitlement in a renderer nothing
  reaches with one is exactly the stale copy that reads as live.
  **The simplification is now load-bearing, not incidental**: `email-list.test.ts` asserts every
  rendered campaign email carries an Unsubscribe anchor and neither sentence of the old footer,
  and that the nullable type has not come back -- a PUBLIC mailing with no way out of it is not
  a style choice, and before this the renderer could represent one. Two mutations, both caught.
  **What is NOT deleted, on purpose: any `audience = "coaches_corner"` row already in
  `email_list_campaigns`.** A campaign row is the record that mail really went out, and erasing
  a sending record is a different act from deleting a feature. The launch-list screen filters on
  its own audience, so those rows are invisible rather than mislabelled; say the word and they
  go in one statement. The column is plain `text` with a default and no enum or check
  constraint, so none of this needed a migration.
  **Not to be confused with the WEEKLY digest** (`athlete_digests`, `coach_digests`, the
  dashboard cards, the AI calls at 450/500 tokens), which is a different feature and untouched.
- **Ask the library takes the roster, opt in per question** (`getRosterContextForCoach`):
  aggregates only (count, ages, sports, positions, season phase, teams), never a name. The model
  does not need the names and so does not get them.
- **Completion analytics** at `/admin/coaches-corner/analytics`: per track started, finished,
  quiz attempts and pass rate, per lesson read-by, and the questions most coaches miss
  (`academy_quiz_attempt_answers`, written with every attempt). Counts only; no coach is named
  and the test asserts it.
- **Coach-submitted questions** (`coaches_corner_questions`): "This didn't answer my question"
  on any chat answer files the question and the answer that fell short; the admin reads the open
  list on the analytics page and resolves each. The next track is written from this list.
- **Migration order matters in `reconcile-schema.ts`.** Twice in this batch a new CREATE or
  ALTER referenced a table created later in the file and only a fresh `db:reconcile` caught it
  (the integration harness runs the file on an empty database). Run it against a throwaway
  database before pushing any migration edit, as the Tests section says.

## Classes for athletes: flashcards, four quiz shapes, notes, the coach's view, two new classes

Added 2026-10-04. Scott: "is there a way for us to make ai flashcards? Or have the coach set the
flashcards? Can we turn that on/off? ... Can we add like a drag and drop quiz? Or fill in the
blanks? ... we only have the one lesson, let's add some more, we cater to multiple sports" and
then "Build it all in order and what you suggested". Coaches already create classes
(`POST /api/coach/classes`); Forge-official classes stay admin-only. Nothing changed there.

- **Flashcards are per lesson and off by default** (`classLessons.flashcardsEnabled`,
  `flashcards`). Typed in the builder or drafted from the lesson's pages
  (`POST /api/classes/lesson-flashcards/draft`). The reader runs them between the reading and
  the quiz; a lesson with them off serves none, and the cards stay stored.
- **Four quiz shapes, one grader.** `shared/class-quiz-grading.ts` grades multiple choice,
  fill-in-the-blank (`___` in the text, `payload.accepted`, compared after normalising), ordering
  (`payload.items`) and matching (`payload.pairs`) on the server AND in the builder's preview.
  `athleteFacingPayload` shuffles ordering items and matching rights ON THE SERVER, so the wire
  order never carries the key. The key comes back only on the graded result. "Draft quiz from
  this lesson" (`POST /api/classes/lesson-quiz/draft`) mixes the shapes.
- **Every quiz attempt is kept** (`class_lesson_quiz_attempts`, one right/wrong per question,
  never the athlete's text). `GET /api/coach/classes/:id/insights` is the coach's view: which
  questions each athlete missed, which the roster misses most, and each athlete's notes.
  Scoped exactly as the roster is. Admin has no twin; the builder shows it under
  `/api/coach` only.
- **Notes are the athlete's, per page** (`class_lesson_notes`), written from the reader, read
  by the athlete and by the coach who enrolled them, never by another athlete. The panel says
  so. An empty save deletes the row.
- **A class carries a reading level** (`classes.readingLevel`, `shared/class-reading-level.ts`)
  that every AI draft for it reads (pages, cards, quiz) and the catalog card shows. Null reads
  as high school.
- **The reader** shows a progress bar and a minutes estimate (`client/src/lib/lesson-reading.ts`,
  200 words a minute), draws a "Key points:" block as a boxed summary and "> " lines as a
  pull-quote (syntax in the builder's hint and the AI drafter's prompt), and sizes every photo
  the same. Every hitting chapter now ends on a Key Points page.
- **A drill can carry its own clip** (`skill_program_exercises.videoUrl`, set in the class
  builder) which the drill day plays inline ahead of the drill's library video.
  `client/src/lib/video-embed.ts` is the one embed helper, shared with the reader.
- **The learning streak** (`shared/learning-streak.ts`): consecutive UTC days with a lesson read
  or a quiz sat, in any class, on the athlete's progress payload. **The class certificate**
  (`/athlete/classes/:id/certificate`) issues only once the enrollment is complete, names Forge
  and no certifying body.
- **Repo-written classes** live in `server/seed-data/forge-classes/` (`ForgeClassContent`):
  drills by NAME from the skill library (the seed throws on a missing one), six chapters each
  with pages, a Key Points page, cards and a mixed quiz. `server/seed-forge-classes.ts` creates
  each once by name and re-syncs pages, cards, level and quiz every deploy; the drill tree is
  left alone because session logs hang off it. Eight classes (Scott read the first two,
  2026-10-04: "Those two classes look good, build the rest"): Fundamentals for Every Athlete
  (first in the catalog, middle-school level, category "Fundamentals" and so no sport's),
  Pitching, Basketball shooting, Football receiving, Soccer attacking, Volleyball, Wrestling,
  Track sprinting. `classes.test.ts` pins the shape, the drill names against seed.ts, every
  question against the input schema, that no two pages share a twelve-word run, and no camera
  accuracy claim. Wrestling's top chapter defers every turn to the coach on the mat; keep that
  line. The Fundamentals camera chapter says exactly what `camera-accuracy-copy.ts` says and
  never where to stand (Rule #1); keep both.
- **ONE PRICING RULE FOR EVERY FORGE CLASS: ALL CLASSES, $19.99 A MONTH** (2026-10-04, in
  three steps the same day: "yes 14" (chapter one free, the rest with the camera plan), then
  after seeing the catalog's size "make it a monthly purchase of $19.99", then "for all free
  agents ... i want to bar athletes from it, they have access to the classes, but only the
  ones their coach gives to them"). `shared/class-pricing-rule.ts` and `ALL_CLASSES_ADD_ON_ID`
  in `shared/free-agent-tiers.ts`: a Free Agent add-on on top of any tier, Apple product
  `...addon.all_classes_v1` (its own group, never the tier group), Stripe
  `STRIPE_PRICE_FREE_AGENT_ADDON_ALL_CLASSES`. Chapter one of every Forge class is the free
  preview; every chapter after it needs the add-on. A COACHED athlete never buys it and never
  meets the wall: they read every chapter of the classes their coach enrolled them in, and
  nothing else (the catalog is Free-Agent-only already). No tier includes classes. No seeded
  chapter carries a price (the hitting class's $49.99 chapter two is cleared on deploy); the
  per-lesson purchase machinery stays, unused. The gate is `classTierGated` in routes.ts,
  passed into `getClassProgressForAthlete`, `recomputeClassProgress` and the enrol path as
  `tierGated`: a gated chapter is `locked_tier`, unreadable through the content route, never
  on the calendar, and the chapter row offers the add-on (`AllClassesCard`). Beta, a trial and
  enforcement-off open it like every add-on, so nobody meets the wall while nothing is
  charged. `server/class-pricing-rule.itest.ts` proves the gate; the class builder says the
  rule above the lessons.
- **The Classes landing and the catalog** (2026-10-04): the athlete's sport first with a "For
  your sport" label (`shared/class-sport-match.ts`, decided on the server as `forYourSport`);
  Continue on every enrolled class opens the reader at the last page read (the page index is a
  per-browser convenience in localStorage, `startAt: "resume"`) or at the quiz that is left
  (`my-classes.next`); the review deck at `/athlete/classes/review` deals every card from
  every lesson read, across classes, shuffled on the server; the streak and every certificate
  sit at the BOTTOM of the page on purpose (Scott: "yes 11 at the bottom").
- **The hitting class's chapter pages carry no video** (Scott, 2026-10-04: "remove the links
  in the search, since the videos are empty"). The YouTube search links are gone; the slot is
  `videoUrl` on the page and a real clip goes in when he sends one. An unverified id is an
  invented screen (Rule #4), so none is guessed.
- **THE 2026-10-08 PROOFREAD, AND HOW A TRACK CORRECTION REACHES PRODUCTION.** Scott: "read
  over the athlete and coaches classes, just check for spelling, grammar, and make sure the
  information actually matches." All nine athlete classes (the eight plus American Hitting) and
  all twenty-four Coaches Corner tracks were read in full, by file ownership, five sessions in
  parallel. Spelling is US everywhere now (the Coaches Corner tracks were UK-spelled in fourteen
  files: "practise", "fibre", "favour", "centre"; 87 words moved). Information fixes worth
  knowing: the corner three is NOT the shortest three on a high-school court (NFHS is one even
  arc; page, flashcard and fill-blank all said it was), a red dot is a slider's spin not a
  curveball's, a high crotch has the head OUTSIDE the hip, riding time is a college rule, a
  back-row setter may attack from behind the line, RPE is a Rating, the moment arm is the
  DISTANCE (the track called the product the moment arm, three places), the strength profile
  caps at twelve reps not six, the readiness score reads hydration, a wrestler's periods are
  folkstyle's three-by-two, and "Forge's asymmetry flags are built for exactly this read" now
  carries the camera caveat. **Rule #1 reached the classes too**: eleven sentences told the
  athlete where to film from ("from the side", "down the line and from the pitcher's view") and
  now say "the same way each time". Left as written and worth a coach's eye: the hitting class's
  "later, deeper" cue on a high pitch; soccer's "the other eighty-nine" minutes (a high-school
  game is eighty).
  **A CORRECTED TRACK LESSON NEVER REACHED PRODUCTION BEFORE THIS.** The athlete classes re-sync
  pages, cards and quiz on every deploy (`seed-forge-classes.ts`), but a Coaches Corner track is
  created by title once and its lessons never touched again, because an admin can edit them from
  the builder -- so every text fix above would have landed on a fresh database only, the Barbell
  Shoulder Press instructions bug in its third home. `server/seed-coaches-corner-lessons.ts`
  (`resyncRepoTrackLessons`, called from the track seed) overwrites a stored lesson or quiz
  question ONLY when its current text hashes to a version Forge shipped
  (`shipped-lesson-hashes.ts`: `SHIPPED_LESSON_CONTENT_HASHES`, `SHIPPED_QUIZ_QUESTION_HASHES`,
  append-only; the first 96 and 157 are the text at `00ce07df`, before the proofread). An
  admin-edited row hashes to nothing there and is left alone and named in the deploy log.
  Questions and answers are updated IN PLACE by orderIndex, never deleted, because attempts hang
  off their ids. **After editing any track, run `npx tsx scripts/record-shipped-lesson-hashes.ts`
  and commit**: `shipped-lesson-hashes.test.ts` fails until the new version is recorded, which is
  what lets the correction after this one recognise it. `coaches-corner-lesson-resync.itest.ts`
  proves all three branches on real rows. The original seven tracks moved out of `seed.ts` into
  `seed-data/coaches-corner/original-seven.ts` for this (byte-identical plus the proofread), so
  `ALL_COACHES_CORNER_TRACKS` is the one list. Server-side: ships on a Render deploy, no build.

## Full Personalization: the Branding page, and what it reaches

Added 2026-10-03. Scott: "if cal berkley used us, can they change everything to blue and gold?
every single thing", with Powered by Forge watermarked everywhere, and "make sure there is a
place to actually edit it all in the coaches/admins profiles ... in order of how the app
appears, login page first, landing page, emails, so on and so forth." One add-on, Full
Personalization at $24.99 (included for rosters over 20); the old Custom Colours and Team
Identity add-ons are folded into it.

- **One page edits all of it:** `/coach/branding` (`client/src/pages/coach/branding.tsx`), six
  sections in the order the app appears -- login, home, emails, athlete screens, public page,
  everywhere -- each previewing the REAL component in the draft brand. The shell's Branding menu
  item goes there; the org `TeamBrandingDialog` is gone from the shell and the team-scope one
  stays on the roster. Pull-colours-from-a-logo (`client/src/lib/image-colors.ts`) and a saved
  palette answer "some schools have weird colours": any hex was already accepted.
- **The look is more than two colours.** `users.brandBackgroundHue` / `brandBackgroundStrength`
  (the neutral ladder in `index.css` is `calc(N% * var(--neutral-sat))` under `--neutral-hue`),
  `brandHeadingFont` (`shared/branding-options.ts`, loaded by `ensureBrandFontLoaded`),
  `brandSlug` (the program's address: `/team/<slug>` and `/login?team=<slug>`, one per program,
  409 on a clash) and `brandSenderName`. `computeBrandingStyle` is the ONE function that turns
  a brand into CSS variables; every branded screen calls it, including the public page.
- **The screens before sign-in wear the brand the visitor last saw.** `remembered-brand.ts`
  keeps the last effective brand in localStorage and reads `?team=` on the login link, so an
  athlete's login screen is their program's, not Forge's. `BrandedMark` draws the logo and
  name there, with Powered by Forge under it.
- **Emails wear the program too, and never drop the word Forge.** `sendEmail({ brandForUserId })`
  rewrites the shared header after the fact (`server/email-branding.ts`): band colour, logo,
  team name, "Powered by Forge" in the band, buttons recoloured, "Sent by <program> via Forge",
  and a From line of "<sender> via Forge" on the verified address. Every builder keeps its
  orange header as written -- the rewrite is the one place -- and HTML without that header is
  left alone rather than half-branded. `POST /api/coach/branding/test-email` sends the welcome
  email to the coach's own inbox. The lookup is one more await before a fire-and-forget send, so
  a test clearing `testOutbox` after a sign-in filters on recipient or subject, never count.
- **Charts:** the second series is `--chart-2`, the program's secondary when set, the old blue
  otherwise. Canvas colours (`video-overlay.ts`, `share-card.ts`, the watermark) stay Forge's:
  the watermark IS the Powered by Forge mark and the overlay is diagnostic.
- **Not changeable:** the app's name and icon on the phone (Apple's build, not a setting), and
  the Forge mark that says Powered by Forge.
- `server/branding-page.itest.ts` proves the slug rule, the athlete's effective look, the test
  send and a branded password reset beside an unbranded Free Agent's.

## The launch email list

Added 2026-10-02, the night the site went up behind "Coming soon". Scott: "can we have people
signup to like a newsletter or email list? way to mass emails to everyone for discounts or
something, and then obviously before we launch have people sign up to an email list."

- **One form, two places.** `EmailListSignup` (`client/src/components/email-list-signup.tsx`)
  on the coming-soon card and in the marketing footer; `POST /api/public/email-list`. The
  rules live in `server/email-list.ts` and `server/email-list.itest.ts` proves each.
- **Joining never says whether the address was already there.** Same answer for new, repeat
  and re-join, so the form cannot be used to test who is on the list.
- **The link in the email never acts.** `/unsubscribe?token=` is a page with one button; the
  POST is what writes. Mail scanners fetch every link. Same rule as the new-device email, and
  `server/email-list.test.ts` refuses a GET unsubscribe route.
- **Unsubscribing keeps the row**, flagged. A re-join is the person's own act from the form,
  never a side effect of a send or an import.
- **Recipients are read when the send starts**, never from the count the admin screen showed.
  The send runs in the background and the campaign row carries its counters; the screen polls.
- **Admin screen** at `/admin/email-list` (nav: Email List): counts, CSV of the active list,
  send-a-test-to-myself, send-to-everyone, every mailing ever sent. Server-side; ships on a
  Render deploy, not a build.
- **The Privacy Policy does not mention the list yet.** It is a reviewed document and is not
  edited here; `docs/legal-open-questions.md` question 11 carries it to counsel.

## The site is visible, sign-up is closed: "Coming soon"

Added 2026-10-01. Scott: "we have a website, but we need to hide how people can access it ...
build like a coming soon icon where people can see it but not sign up." The marketing pages
stay up and indexable. Every way to create an account is closed to the public and reads
"Coming soon"; a person holding the invite code still signs up.

- **Two Render variables.** `PUBLIC_SIGNUPS_OPEN=false` closes it; unset or anything else is
  open, so a deploy missing the variable is the launched product, never a locked one.
  `SIGNUP_INVITE_CODE` is the code (case-insensitive, trimmed); with none set a closed site has
  no door, which is a valid state. `server/signup-availability.ts`.
- **One rule, asked by both sides.** `GET /api/public/signup-availability` tells the client
  what to draw; `POST /api/auth/signup` refuses with 403 and `signupClosed: true` without a
  valid `inviteCode` in the body. The button is presentation; the route is the gate.
- **One CTA component.** `SignupCta` and `SignupLink` (`client/src/components/signup-cta.tsx`)
  are the only things that link to /signup; `signup-is-closed-everywhere.test.ts` refuses a
  bare link anywhere else. Unknown draws the open label disabled, so the page never flashes.
- **The invite travels as `/signup?invite=CODE`** (the link to send a tester) or is typed on
  the signup page's coming-soon card, and is kept in sessionStorage so the rest of the site
  opens up for that visitor until the browser closes. Never stored on the account.
- **What stays open:** login, password reset, a guardian claiming a minor's account, an athlete
  claiming a coach-provisioned account, a staff coach joining by invite code INSIDE a signup
  that already passed the gate. None of those is public sign-up.



Added 2026-09-21. Scott wanted three things -- a comparison against other athletes, a
per-muscle map like the one in the screenshots he sent, and an interactive figure beginners
can tap to filter exercises. All three shipped in #156. The decisions, because every one of
them will read as an arbitrary constraint to somebody who wasn't here:

- **A PERCENTILE, NEVER A RANK.** "#4 of 11 in 16-17" plus a coach who knows their roster is
  a name, and `server/leaderboard-teammate-privacy.itest.ts` already records what a leaderboard
  gave away once: a hundred children's names at a named club, each with age, height, body
  weight, sport and position, readable by anyone who saw the coachCode on a flyer. A rank is
  also volatile in a way a percentile is not -- one teammate PRs and you drop three places for
  reasons that have nothing to do with you. Scott, 2026-09-21: "we don't track people by their
  names, nor do I want them to be able to."
- **Under `NORM_MIN_COHORT` (30) PER GROUP there is no number.** Not per cohort: thirty
  athletes in an age band does not mean thirty of them have ever trained calves. A percentile
  over the four who have is the thin claim the floor exists to refuse, and the existing cohort
  norms already answer this way.
- **Forge-official exercises only**, and `exercises.isForgeOfficial` is now an EXPLICIT flag.
  It was inferred from "owned by an admin", and this feature makes that inference decide what
  every athlete on the platform is measured against -- the day an admin logs a personal
  exercise it would silently join the standards. `classes.isForgeOfficial` already made this
  argument; exercises now follow it. Backfilled from admin ownership, which is what the library
  means by Forge content today. Scott: "Coaches can't edit those exercises, only admins, so in
  effect we created them."
- **Hand-logged weight and reps only. NEVER a camera number.** Everything the camera produces
  is uncalibrated and carries `CAMERA_ACCURACY_PURCHASE_WARNING`; a score built on it would
  inherit that warning and the whole feature would ship with an asterisk. Hand-logged load is
  the one measurement in this app that is simply true, and that is the entire reason this
  feature can make a claim at all. Enforced in the SQL, not at a call site.
- **Twelve reps or fewer.** Past that Epley extrapolates muscular endurance into a maximal
  claim -- a set of thirty bodyweight squats is not a 3x bodyweight single, and without the cap
  it scores as one.
- **No bodyweight means no score.** A number computed against a guessed bodyweight looks
  exactly like a real one.
- **A LIFT IS SCORED AGAINST THE WEIGHT THE ATHLETE ACTUALLY WAS ON THE DAY.** Fixed
  2026-09-21; this section used to carry it as a known gap on the grounds that a weight history
  was its own piece of work. It was not: `body_metrics` has been a dated per-athlete weight log
  since long before the strength profile, and the score simply was not reading it.
  `bodyweightAtLiftSql` takes the most recent entry on or before the lift's date and falls back
  to `users.bodyWeightLbs` -- the number the score used before, so an athlete who has never
  weighed in sees exactly what they saw yesterday. Three consequences worth keeping straight:
  a kg weigh-in is converted before it becomes a denominator; the best lift for a group is now
  the best RATIO, which is not always the heaviest bar once the denominator can move; and the
  COHORT query uses the same rule, because a mixed denominator would put the two sides of a
  percentile on different scales. `server/strength-profile.itest.ts` proves each against real
  Postgres.
- **The bands are relative to FORGE'S population, not world standards.** Forge has no validated
  standards table and inventing one would repeat the uncalibrated-numbers problem the camera
  work spent months on. The card says "ahead of 68% of athletes your age", which is a claim the
  data supports. Swapping in published per-exercise standards later needs no UI change.
- **Every coaching line names a MOVEMENT, never a body part.** Forge has thirteen-year-olds on
  it: "bring up your abs" is a sentence about a child's body, "your trunk flexion is behind
  your squatting" is a sentence about their training. `MOVEMENT_FOR_GROUP` in
  `shared/strength-score.ts` is what makes that automatic, and the test asserts the body-part
  words never reach the screen. Scott: "Love the minors and framing addition."
- **The body map never replaces text search** (Scott, explicitly). It exists for the athlete
  who does not know what a lat is; anyone who does will type "hamstring" and expect it to work.
  It drives the SAME `muscleGroupFilter` the chips use, so there is one filtering path rather
  than two that can disagree. Collapsed on a phone and open on a desktop, decided by CSS --
  a viewport read in JavaScript is wrong on a tablet, wrong after a rotation, and wrong on
  first paint.
- **THE ATHLETE NARROWS THEIR OWN COMPARISON.** Added 2026-09-21, same day, after Scott asked
  "can we create a filter? so the athlete can get a more narrow view when they want?" -- a
  17-year-old sees all 17-year-olds, then can choose males, then male football players. Two
  optional toggles (gender, sport); age band is never optional, because a fourteen-year-old
  measured against adults is not being given a percentile, they are being given a
  discouragement.
- **The earlier differencing objection to this was OVERSTATED, and that correction matters.**
  The Query Engine warning is about an ADMIN with arbitrary predicates and 50 queries a day,
  who can construct two cohorts differing by one person. An athlete has two preset toggles,
  cannot express "everyone except this teammate", and the 30 floor applies to EVERY view --
  so the smallest group any comparison can describe is thirty people, and the difference
  between two views is a fact about aggregates. Do not re-raise this as a reason to remove the
  filter; it was considered and answered.
- **A filter can only ever make the number disappear**, never make it describe a group too
  small to be a distribution. Narrowing to a thin cohort shows nothing, and the chips stay on
  screen in that state -- they are deliberately rendered OUTSIDE the empty/scored branch,
  because a filter that hides the control which undoes it strands the athlete. That exact bug
  was written and caught before it ran; `client/src/lib/cohort-filter-has-an-escape.test.ts`
  keeps it caught.
- **Gender narrows only for male and female**, and not because the other answers are less
  valid: a cohort of athletes who chose "prefer not to say" is a group defined by a privacy
  choice, and measuring somebody against it would turn that choice into a category. They get
  the broad comparison, which is the default everybody starts on. `readableGender` also exists
  so a storage word like `non_binary` can never appear in a sentence about a child.
- **A filter the athlete cannot satisfy is dropped, not applied.** Somebody with no sport on
  file asking to narrow by sport would otherwise meet "not enough athletes" forever with
  nothing to explain why. The response carries `available` so the UI hides a toggle rather
  than drawing one that does nothing.
- **The body map is a CONTROL in both places it is drawn, and the two taps do different jobs.**
  In the exercise picker a tap filters exercises; in the strength profile a tap opens what was
  actually lifted for that area (date, lift, reps x weight, nothing more). The scored list beside
  the figure opens the same sheet, because several scorable groups have no drawn region and a
  map-only entry point would make their history unreachable.
- **The muscle-group history is FORGE-OFFICIAL ONLY, and it says so on screen.** Scott,
  2026-09-21: "only forge specific exercises, not coach created exercises" -- which overruled the
  recommendation to show every lift. It is also structurally required: the history sits under the
  percentile, so if it widened to coach-created exercises a tap could show a lift heavier than the
  one the score was computed from and the score would read as broken rather than as scoped.
  Enforced in the SQL (`getMuscleGroupHistoryForAthlete`), stated in the dialog so a missing lift
  reads as a rule rather than as lost data. The history URL is DERIVED from the profile URL
  (`strength-profile` -> `muscle-history`) so a caller cannot wire an athlete's own history behind
  a coach's roster-scoped profile by getting one prop right and the other wrong.

- **A logged load is shown in the READER'S unit, and a set already in that unit is never
  converted.** Scott, 2026-09-21: "if they want to see kg let them see kilos, even if the other
  athletes put it in lbs the conversion is 2.2." `weight_lbs` is a normalised comparison column,
  so display is a separate concern: the history carries the AS-LOGGED weight and unit beside it,
  and a kg set read back in kg prints exactly what the athlete typed. `shared/weight-units.ts`
  is the one conversion. The factor is 2.20462 rather than 2.2 for one visible reason -- a kg
  lift is stored through 2.20462, so reading it back at 2.2 turns a 100 kg lift into 100.2 kg,
  a number nobody lifted.
- **The history's date window is a server-side inclusive floor** (`since=YYYY-MM-DD`), not a
  client-side slice, and "All time" is always offered so a narrow window can never be mistaken
  for an empty history. Same reasoning as the cohort chips.

- **The cohort sentence comes from the SERVER** (`cohortLabel`). A client that assembled its
  own description could drift from the group the query actually used, and the drift would be
  invisible.

## Speed and findability, 2026-09-20

- **The schema never enters the client bundle.** `shared/schema-constants.ts` carries the
  handful of constants the client reads; `shared/schema-constants.test.ts` pins each to the
  schema's value. One literal import of `shared/schema.ts` from a page used to drag 291 kB of
  schema plus zod and drizzle into the eager entry. `client/src/lib/bundle-budget.test.ts`
  holds the eager budget and `camera-pipeline-is-lazy.test.ts` refuses a static import of any
  tracker dialog, MediaPipe, onnxruntime or pose-tracking from a page.
- **Dialogs mount on first open** through `lazyDialog` and stay mounted after close, because
  tracker dialogs finish their save path after `onOpenChange(false)`. Do not swap it for a
  plain lazy that unmounts on close.
- **Per-request memo** (`server/request-cache.ts`, AsyncLocalStorage) caches getUser, staff
  links, team scope and assignment reads within one request and is cleared on any write
  statement. The HTTP test harness mounts the same scope so itests issue production's
  statements. Jobs and the seed run outside a request and see no memo.
- **Static cache policy** lives in `server/static-cache-policy.ts`: hashed assets immutable,
  model/wasm files a day with ETag, HTML always revalidated.
- **The session store** only adopts the stored JSON expiry when nothing newer is known;
  touch() moves the column, not the JSON, and re-learning the JSON caused one UPDATE per
  request after five minutes. `server/session-touch-throttle.test.ts` pins it.
- **SEO is data-driven from `shared/public-routes.ts`**: sitemap, prerender, per-page head,
  robots and JSON-LD all read it. Unknown paths get 404 with a noindex app shell. No ratings,
  social profiles or accuracy claims in structured data; `shared/seo-head.test.ts` scans.
  CLOSED 2026-10-16: the public pages' BODIES are prerendered at build time (see "The 2026-10-16
  SEO and speed pass" below); the legal documents keep an empty root because their text is the
  API's.

**Three things parked by Scott, 2026-09-20 ("flag those 3 needs, we can do those later"):**
1. **Smart App Banner: done.** `VITE_APP_STORE_ID` is set on Render (Scott, 2026-10-04); the
   banner is injected from it and shows in Safari once the app is released in the store.
2. **FAQ on /for-high-schools with FAQPage JSON-LD: DONE 2026-10-08** (`shared/high-schools-faq.ts`,
   ten questions, rendered on the page and emitted as the one FAQPage from the same list; confirmed
   on the live host 2026-10-11). The rest of this entry is the history of what it was meant to be.
   Highest search payoff of the SEO proposals. Questions come from facts in this file (FERPA does not apply; a minor's account is
   inert until a guardian claims it; where data lives; the four validated movements and the
   caveat; $4 an athlete in bands, not charging in beta; more than one coach per team; what
   deletion keeps). Scott reads the draft before it ships; `shared/structured-data.ts` has the
   place to emit the schema once the visible FAQ exists.
3. **Barlow Condensed is LOADED since 2026-10-04**: self-hosted at `client/public/fonts/`
   (600 and 700, latin, ~15KB each), `@font-face` with swap in `index.css`, the 700 preloaded
   in `index.html`. It is the "Forge (condensed)" choice on the Branding page and ships in the
   native bundle so headings draw offline.

**Video review work is planned in `docs/video-review-plan.md`** (2026-09-20). Read it before
touching `video-analysis-dialog.tsx`, `video-annotation-dialog.tsx`, `set-video-review.tsx` or
anything under a `video-review` name; it has the phase order and the checklist.

## Documents: what every role can see, sign, download and send

Added 2026-09-20 after a runtime + code audit of every document surface (Scott: "every one can
be downloaded, reuploaded, everyone can sign them, the appropriate documents get to the
appropriate profiles, coaches can email them straight to their lists, the athletes/coaches can
see whats live on their profiles and whats missing"). State of the code:

- **Every public legal document has a page and a PDF**: `GET /api/legal-documents/:type.pdf`
  for the public set, plus `research_consent.pdf` served from the reviewed constant (an explicit
  branch BEFORE the enum lookup; it must never become an admin-editable row). Nothing leaving
  the app is titled "(Draft)".
  **THAT WAS SEVEN OF EIGHT UNTIL 2026-10-08, AND IT TOOK A LIVE FETCH TO FIND THE EIGHTH.**
  `parental_notice` was in `LEGAL_DOC_TYPES` (seeded, admin-editable, attorney-reviewed) and
  absent from `PUBLIC_LEGAL_DOC_TYPES`, so both public routes 404'd where the other six served,
  for as long as the public set has existed. It is the worst of the eight to lose: every other
  document is addressed to somebody with an account, and this one is addressed to a guardian who
  may have none and no reason to make one -- so the email IS its delivery, and a guardian who
  deleted it, or who wanted to read the notice BEFORE claiming their child's account, had
  nowhere to go. Now at `/parent-notice`, and emailable to a roster, which is the right outcome
  rather than a side effect (it is the one document a coach has an obvious reason to send to
  every guardian at once). Delivery is unchanged -- still emailed, still snapshotted into the
  guardian's consent record at claim time, which is what makes it evidence.
  **NOT `/guardian-notice`**, which it was called for one commit: robots.txt disallows the authed
  prefixes wholesale, `/guardian` among them, so the page would have been sitemapped and blocked
  from crawling at once. `seo-head.test.ts` caught it on the first run.
  **THE LESSON IS THE ASSERTION'S DIRECTION, and it generalises past documents.** The one scan
  covering this iterated `PUBLIC_LEGAL_DOC_TYPES` asserting each had a page -- which cannot see
  a document that was never in the set it iterates. A subset assertion is blind to exactly the
  omission it looks like it covers. The two lists are now held EQUAL, with a
  `NOT_PUBLIC_ON_PURPOSE` list that is EMPTY and whose entries must carry a reason over forty
  characters -- the same shape as `FITTED_OVERRIDES` in the camera registry: the machinery for a
  divergence exists, the list is empty, and adding to it costs a sentence that shows up in a
  grep. The reverse direction is pinned too, so a type cannot be served publicly with no admin
  editor behind it. Five mutations, each caught by the right test.
  Also fixed with it: `parental_notice_ack` in `shared/consent-catalog.ts` carried
  `page: null, pdfType: null` because there had been nothing to point at, so "What you've agreed
  to" listed the one document addressed to the reader and offered no way to reread it.
- **A JSX STRING ATTRIBUTE IS A LITERAL, AND TWO PUBLIC LEGAL PAGES SHIPPED PROOF OF IT.** Found
  2026-10-08. The AI Terms and Research Consent pages carried
  `otherLabel="Privacy Policy \u2192"`, which renders those six characters on screen -- JSX
  processes escapes inside `{"..."}`, never inside a quoted attribute. The five older pages had
  the real character all along, and this was found by copying one of the two broken ones to make
  a third, which is how the class spreads. All three carry the character now and
  `documents-surfaces.test.ts` scans for a `\u` escape in any label or title on those pages.
- **A waiver kind has to belong on the profile it is filed against.** The upload route accepts
  the target's checklist kinds (`uploadableKindsFor`) plus "other"; the institutional agreement
  only from the primary coach the server says owes one. Before this an athlete could file a
  signed Service Agreement against themselves and it read as a school's signature.
- **"What you've agreed to"** (`GET /api/account/consents`, guardian and coach variants) is the
  only listing of consent_records for a person. `shared/consent-catalog.ts` maps each consent
  type to its page and PDF, keyed by the enum so a new type is a type error until named.
  `givenBy` is a role word, never a name. Stale is a TEXT comparison for terms and the biometric
  consent, `staleTerms` for research, false otherwise.
- **Coach email-to-roster**: "Ask" emails adults directly and minors' guardians (link to the
  child's page), keeps the 24h floor, and reports `emailed | in_app_only` per target so the
  toast says what actually left. `POST /api/coach/legal-documents/:type/email-roster` sends a
  public document as page + PDF links, roster-scoped and per-team narrowed, one email per
  address. `sendEmail` has no attachments, so links, not files.
- **A guardian gives the biometric consent after the claim** from the dashboard card; a minor's
  camera button says so instead of dropping the numbers. Withdrawal stays the existing
  withdraw-consent, because that is the software the reviewed text describes.
- **Staff coaches see the primary's signed Service Agreement read-only**; sign, upload and the
  blank download stay primary-only (`required` still gates them).
- **The admin research card cites the export cell floor from the server** (`exportMinCell`),
  never a hand-typed 10.

## The document gate now gates something, and is inert through beta

Added 2026-09-22. The gate's own dialog has said "You can look around Forge, but training,
skills and the camera stay locked until these are on file" since it was written, and
`useDocumentGuard` -- the hook that does the locking -- had NO CALLERS. The only thing wired up
was an informational banner on the athlete dashboard, so an athlete with no participation waiver
read the warning and trained anyway.

- **`DocumentsGate` wraps the athlete's workout and skill-workout ROUTES**, not each button.
  Same reasoning as `SkillsGate`: those screens are reached from the dashboard, the calendar and
  a deep link, and guarding every control that leads to one is a list somebody falls off. The
  camera lives inside those pages, so it needs no gate of its own.
- **BLOCKING REQUIRES THE SERVER'S `enforced` FLAG, and in beta it is false.** This is the part
  that matters: only `medical_clearance` is in `BETA_DEFERRED_DOCUMENTS`, so
  `participation_waiver` is outstanding for essentially every athlete on the platform right now.
  A gate reading `complete` alone would have locked the entire roster out of training the moment
  it shipped. `enforced` follows `BILLING_ENFORCEMENT_ENABLED`, the same switch billing uses, so
  the two cannot drift. `missing` is still returned either way -- the banner naming what is
  outstanding is useful whether or not it stops anything. The checklist and the wall are two
  different decisions.
- **A tap made before the answer arrives is HELD, not swallowed.** `useDocumentGuard` used to
  return early on `blocked === undefined`, which makes the button dead while the request is in
  flight with no spinner and no refusal -- so the athlete taps again and nothing happens twice.
  "Unknown is not yes and not no" is the right rule for what to DRAW (see `useCameraAccess`); it
  is the wrong rule for a press somebody has already made.
- **`DocumentsGate` renders its children while the answer is unknown**, which is the opposite of
  `SkillsGate` and deliberate. A skills page behind an unpaid tier should not flash into view; a
  training page is one the athlete is overwhelmingly likely to be allowed on, and enforcement is
  off entirely today, so a spinner on every navigation would cost every athlete a wait to catch
  a case that currently never fires.
- **Only an athlete is gated.** A coach's credentials matter as much, but locking a coach out of
  their own roster mid-season is a different decision with a different blast radius and has not
  been made. The server answers for a coach too; nothing acts on it.
- `client/src/lib/the-document-gate-actually-gates.test.ts` pins all four: the routes are inside
  the gate, blocking requires `enforced`, the held tap, and the dialog naming each document.

## A school picks its plan at signup by typing a number

Added 2026-09-19. Scott: "make schools pick a plan at signup ... can we have them type in how
many athletes they will have?" Yes: the price is already $4 an athlete in bands, so the number
IS the plan. `users.plannedAthleteCount` is what the school SAID; the roster is what they HAVE;
billing uses the larger (`getBilledAthleteCountForCoach`).

- **Coach signup requires `expectedAthletes`** and writes it to `plannedAthleteCount` -- a PRICE
  QUOTE, never an entitlement. **Signup writes `billingTier: null`.** It used to write
  `bandForAthleteCount(expectedAthletes)`, which handed a coach who typed 21 the band's paid
  entitlements (Full Personalization, multi-team) before any card; `billingTier` is now written
  only on payment (the Stripe webhook's `applyCoachSubscriptionBand`) or by an admin on purpose
  (`server/auth.ts` says why). The quote is derived from `plannedAthleteCount` wherever it is
  shown, and that number is also what offers the Service Agreement with no admin step
  (`getInstitutionalAgreementStatus` keys on `plannedAthleteCount || billingTier`, then the
  roster). `isBetaAccount` is not touched by signup and defaults false since 2026-10-11.
  Corrected 2026-11-12; this line said the opposite for a month.
- **`GET/PUT /api/coach/plan`** is the one place the plan is read and changed; PUT is primary
  coach only. The coach billing page shows planned, roster, billed band, and an `atCap` notice.
- **The Stripe webhook writes the band** on a coach subscription (`applyCoachSubscriptionBand`),
  and `plannedAthleteCount` only ever moves up from it. Nothing writes it on the Apple path.
- **At the ceiling the join is refused**, and the message says the coach must move up a plan.
  Moving up is the same $4 a head, so guessing low costs nothing. Enforcement semantics unchanged.
- **An assistant coach skips the question.** Ticking "I'm joining a program that's already on
  Forge" at signup swaps the headcount for the head coach's staff invite code
  (`staffInviteCode` on `signupSchema`). The code is checked before the account is created, the
  row gets no plan of its own, and the account lands on the staff in the same request.

## THE OFF-SEASON HOLD: A PARKED SEAT, NOT A REMOVAL, AND "FREE AGENT" IS DERIVED

Added 2026-10-29. Scott: "coaches can only delete athletes they no longer have, but what happens
in the off season? They players will come back in a few months, we need to build a database where
the coach can put the player on hold, they don't get charged for it, and all of the players data
remains for the coach when they come back."

**THE WHOLE FEATURE IS THREE COLUMNS AND ONE `WHERE` CLAUSE, AND THE REASON IS THAT NOTHING IN
FORGE STORES "FREE AGENT".** `roleEnum` is `["coach","athlete","admin","guardian"]`; a Free Agent
is `role === "athlete"` with no active coach seat, recomputed per request by
`storage.getCoachesForAthlete`, which **both** halves of the app resolve through -- the server via
`athleteHasCoach`, the client via `useIsFreeAgent` -> `/api/athlete/coaches`. So Scott's own model
("do they get reverted back to a free agent? And then when the season starts it activates their
profiles") is right about the OUTCOME and the answer is that nothing reverts and nothing
activates: `isNull(coachAthletes.heldAt)` on that one query flips every derived answer, both ways,
on the next request. **No state machine, no activation job, no reconciler, nothing to drift.**
A design that stored a second role, or deleted the row and remembered it elsewhere, would need all
four.

`coachAthletes.heldAt` / `heldUntil` / `heldByCoachId`, all nullable with no default, so **every
pre-existing row reads as the active seat it is** -- proven against the real reconciler three ways
on a throwaway database: clean from empty, idempotent on a second run, and over an EXISTING
`coach_athletes` with a live row and no hold columns (the production case: 0 columns before, 3
after, the partial index created, the pre-existing seat reading `held_at IS NULL`).
`heldByCoachId` is deliberately **not** a `REFERENCES`: it is provenance, no cascade may ever
un-hold anybody, and it stays out of the fk-drift set.

**A HOLD IS FIVE INDEPENDENT QUESTIONS, NOT ONE BOOLEAN** (`shared/roster-hold.ts`), and four of
the five agree today -- which is exactly why they are five names:

| question | parked answer |
|---|---|
| 1. billed? | no |
| 2. **may the coach read them?** | **YES** |
| 3. may the coach assign to them? | no |
| 4. counts as coached for the athlete's OWN features? | no |
| 5. in the program's current views and caps? | no |

**Question 2 is the feature.** A removal already preserves every row and takes the READ away; if a
hold does that too it is a removal with a nicer name. `shared/roster-hold.test.ts` states it as the
DISAGREEMENT -- `coachMayReadSeat(PARKED)` must differ from each of the other four -- so it reds the
day somebody collapses them into one `isHeld()`, because collapsing them makes question 2 agree too.
It CALLS the predicates rather than scanning the source they are written with, which is the
`form-check-destination.ts` lesson: a scan over a decision can only see the words the decision is
written with, never which way it goes.

**QUESTION 4 IS SCOTT'S DECISION AND HAS ONE CARVE-OUT.** In the off season they train on their
own, so the camera, skills, AI and class catalog follow their OWN tier like any uncoached
athlete's. But a class their coach ENROLLED them in stays open: gating it would lock every chapter
past the first of a class assigned in April and draw a $19.99 buy card in front of a fifteen-year-old
for content the program already bought -- a withheld thing with no replacement, which Rule #1
refuses. So the synthesis is neither "held = coached" nor "held = Free Agent" flat: **held = Free
Agent for anything they would BUY, coached for anything the program already bought and GAVE them.**
`ClassAccessGate` gains a **required** `coachGivenStaysOpen` (required, not optional, so the six
call sites were compiler errors rather than silent defaults), and `classGateStateFor` asks it
BEFORE `tierGated`, since a held athlete arrives tierGated and an exception checked after that
never fires. `classGateFor` builds it from `getCoachSeatsForAthlete` -- the raw relationship, every
seat parked or not, which is the one read that can tell a PARKED seat from no seat at all.

**THE BILLING FACT THAT READS AS A BUG AND IS THE DESIGN.** `getBilledAthleteCountForCoach` is the
LARGER of the seats held and `plannedAthleteCount`, so a program that typed "about 30" at signup
and parks its whole roster **still bills the 30 band**. They are a 30-athlete program and they will
be back. The hold's money effect is real where the roster has outgrown the estimate -- the
population `coach-band-drift-job` exists to measure -- and a school that wants the quote to fall
lowers its own number, the field directly above the held count on that screen. Pinned as its own
itest case so nobody "fixes" it.

**THE BLAST RADIUS WAS MEASURED, NOT ASSUMED: 24 methods, 31 `coach_athletes` query sites, 23 of
them hold-aware and 8 deliberately not.** Most roster-wide reads INNER JOIN the activity they
report on (wellness check-ins, workout logs), so a parked athlete contributes no rows and they
needed no change at all; what needed question 5 was the DENOMINATORS and the CAPS
(`getCoachWeeklyDigest`'s missed-workout denominator, the three CARA reads,
`bulkAddAthletesToTeam`, `getAdminPlatformStats`). **Question 5 was not in the design** -- it was
discovered by classifying the call sites, which is the argument for the ratchet:
`server/every-roster-read-is-hold-aware.test.ts` discovers every site from the source, attributes
each to its innermost owning method, derives hold-awareness from the CODE, and requires the
remaining eight to carry a reason over eighty characters. It also found a 24th method a manual
classification had missed (`setAthleteGroup`).

**`getStaffRosterAthleteIds` KEEPS A PARKED ATHLETE IN, AND THE RATCHET HOLDS IT TO THE FORBIDDEN
FORM** -- that method must NOT mention `heldAt`. Filtering there is what would turn a hold back
into a removal everywhere at once, because the 2026-10-24 audit made a current roster seat part of
`athleteIsInCoachScope`. Measured: dropping `isNull(heldAt)` into it reds NINE of the itest's cases.

**BOTH WRITERS WRITE EVERY STAFF LINK** (`inArray(coachAthletes.coachId, coachIds)`, never a bare
`eq`), after `athleteIsInCoachScope` so a narrowed assistant cannot park somebody they cannot see.
A school with an assistant holds a `coach_athletes` row per coach for the same athlete, so parking
one link alone would leave them **billed and reading coached through the assistant's row while the
primary's screen shows them under "On hold"** -- a seat parked and charged at once, with no screen
able to show the contradiction. Two itest cases drive it, because the ratchet can only see that
`inArray` is written, not which way the decision goes.

**COMING BACK IS THE COACH'S OWN ACT, WHICH IS THE PRACTICAL WIN.** Undoing a REMOVAL needs the
ATHLETE (`sendFreeAgentRequest` needs their acceptance, and the removal dialog's own copy told the
coach to have them re-enter the coach code), so a coach who removed sixty athletes in June has
sixty people to chase in August. A hold never ended their consent, so lifting it needs nobody's
permission but the program's. **And if the athlete types the coach code anyway, the hold is LIFTED
rather than doubled** -- the row already exists, so an insert would collide on the pair index and
returning it unchanged would leave them parked after re-joining, with their camera still off and
nothing to explain it. Both join paths do this (`linkAthleteToCoach` and `claimRosterSeat`, the
latter on `tx` inside the advisory lock it already took).

**A REFUSED WRITE NAMES THE HOLD, NEVER THE ROSTER.** `getRosterForCoach` deliberately still
contains a parked athlete, so the assignment route's own "Athlete not on your roster" check passes
and the refusal comes from `assertSeatIsNotHeld`, which names the athlete, the hold, the return
date and the way out of it. Demonstrated by mutation: make the roster read filter holds and the
itest fails with *"expected 'Athlete not on your roster' to contain 'Jordan Reyes'"* -- a coach
told that an athlete sitting on their own screen under "On hold" was not on their roster.
`assertSeatIsNotHeld` returns early for `requestedBy === athleteId` (a parked athlete may still
self-assign; it is the one thing the off season leaves them) and for a seat it cannot find (a
"not your athlete" refusal belongs to the check that owns it -- a wrong explanation is worse than
a missing one).

**`heldUntil` PROMPTS AND NEVER ACTS.** `seatIsDueBack` is a lexicographic date comparison, which
is why the column is `date` and the caller passes `todayIso()` rather than a timestamp -- a
timestamp on either side makes "due on the 15th" false all day on the 15th. Nothing brings an
athlete back on a schedule: a season start is a human decision and a sweep that re-billed sixty
seats on a date typed in June is the wrong kind of automatic.

**`getHeldSeatsForCoach` IS BILLING-SCOPED AND IS NEVER SERVED AS ROWS.** It resolves through
`getEffectiveCoachIds` with no team narrowing, so a route returning it would leak the names of
athletes outside a narrowed assistant's teams -- the exact leak the 2026-10-24 audit closed. I
wrote that route and removed it before it shipped; the reason is on the method. The roster screen
splits the already-narrowed `/api/coach/roster` list instead, which carries `heldAt`/`heldUntil` on
every row, so the page needs no second query.

**AND THE SKILLS SIDE GOT THE SAME CARVE-OUT, 2026-10-30.** Scott, on the one item left open
above: "let's add that." `skillsAccessFor` asked `athleteHasCoach()`, which a parked seat answers
false, so a parked athlete on no paid tier lost the five skills READS along with the writes -- the
sprint times and mechanics scores their coach's program had already produced. **What makes it
principled rather than lenient is that a Free Agent who never held a tier has NO skill sessions,
because they could never record one; this athlete has them.** So the question has two answers now:
`allowed` is "may they open the skills side", `canRecord` is "may they start something new", and
the nine routes split five reads and four writes by one gate each (`requireSkillsAccess` /
`requireSkillsRecording`). The resolver reads `getCoachSeatsForAthlete`, the same raw relationship
`classGateFor` uses, because `athleteHasCoach` resolves through `getCoachesForAthlete` where
`isNull(heldAt)` has already dropped the parked seats -- so it cannot tell a parked athlete from
somebody who never had a coach, which is the single distinction this turns on.

**PAID IS ASKED BEFORE PARKED, and that ordering is the thing no source scan can see:** a parked
athlete holding AI Coach + Video is paying for the skills side themselves and keeps all of it,
recording included. Swapping the two reds exactly one itest case and nothing else.

**THE REFUSAL NAMES THE HOLD AND NOT A PLAN** -- 403 with `heldSeat`, never 402 with
`freeAgentPaywall`, because the client draws "See plans" off the second one and a parked athlete is
not short of a plan. Their coach is the thing that fixes it.

**AND `SkillsGate` MOVED TO `canRecord`, WHICH LOOKS BACKWARDS AND IS NOT.** All five pages it
wraps are build-or-record surfaces or stubs redirecting to one, so passing a parked athlete through
on `allowed` would have handed them a New Skill Program button and an AI chat whose every write
answers 402 -- a page of dead controls. **Their history does not live on those pages**: it reaches
them through the goal picker on `/athlete/progress` and the speed leaderboard, both outside that
gate. The refusal is decided by the boolean and only the COPY by the reason, so a later reason that
cannot record is refused by default.

**THE LEADERBOARD WAS THE ONE CALL I WAS UNSURE OF AND THE CODE SETTLED IT AGAINST MY ASSUMPTION.**
A leaderboard is comparative, over other people, so it looked like it belonged with the writes.
`getSpeedLeaderboardExercisesForAthlete` returns **null** for an athlete with no ACTIVE coach and
`athlete/leaderboard.tsx` draws `<NoCoachCard />` on exactly that -- so letting a parked athlete
through produces the sentence the page was already built to produce, while refusing them leaves
`exercises` undefined, the `=== null` branch unreached, and the page drawing an empty drill
dropdown. **The refusal is strictly worse than the pass-through**, which is how a comparative
surface ended up with the reads.

**THREE BUGS IN MY OWN TEST HELPERS, all three this file's standing lessons, and the first is new
and worth knowing by heart:**
- **THE TWO-REGEX COMMENT STRIP THIS FILE RECOMMENDS DELETED 413,000 OF `routes.ts`'s 734,000
  CHARACTERS** and took all five `requireSkillsAccess,` sites with it, so a count case read 0 and
  said nothing about why. A non-greedy `/\*[\s\S]*?\*/` pairs a `/*` that appears inside a STRING
  or a regex with the next real `*/` thousands of lines away, and the `//` pass then eats the tail
  of every line holding a URL. **On a small file you never see it; on a big one it silently empties
  the haystack**, which is the failure mode that reads as "the code is wrong". The cure is
  line-aware: a block comment counts only when its opener starts its line, and an end-of-line
  comment is cut only where the `//` has balanced quotes before it. `skills-need-entitlement.test.ts`
  carries it.
- A bound that ran to the next `"See plans"` reached **past the hold branch into the tier branch
  beside it** and found that branch's upgrade link -- a character-ish window with a different face.
  Brace-matched now.
- And "the next `{` after the function name" landed inside
  `skillsAccessFor(user: { id: number; email: string; role: string })`. **A PARAMETER TYPE IS NOT A
  FUNCTION BODY**, which this file already records twice: it holds the words a forbidden-token check
  looks for and none of the code, so the negative assertion and the positive one beside it both red
  on correct source. `functionBodyAt` paren-matches the signature, then takes the first `{` at
  angle-bracket depth zero.

Fourteen mutations, each caught by the right case -- ten on the ratchet, four on the itest -- and
**removing the comment strip reds two**, because the fix's own comments quote `athleteHasCoach` and
`allowed`. The tab-strip case was RESTATED rather than patched: it asserted the literal
`useSkillsAccess()?.allowed === true` and went red on a change that served its purpose strictly
better, so it states the rule instead (whatever field it reads is compared for an explicit true).

**AND `GET /api/athlete/skill-session-logs` HAS NO CLIENT CALLER AT ALL** -- four POSTs from the
tracker dialogs, zero GETs, verified both ways. So **an athlete cannot see their own skill sessions
anywhere in the app**, parked or not; only their coach can, through
`/api/coach/roster/:id/skill-sessions` on the athlete-detail and analytics panels. That is a
product gap rather than a hold bug, and it is why the parked athlete's history reaches them only
through the goal picker and the leaderboard. Recorded, not filled.

Where things are: `shared/roster-hold.ts` (the five predicates, pure, `today` passed in and never
read from the clock), `shared/schema.ts` (three columns), `server/reconcile-schema.ts` (the ALTERs
plus a partial index on `coach_id WHERE held_at IS NOT NULL`), `server/storage.ts` (13 changed
sites, `holdAthlete`/`unholdAthlete`/`assertSeatIsNotHeld`/`getHeldSeatsForCoach`/
`getCoachSeatsForAthlete`), `server/routes.ts` (per-athlete and bulk hold/unhold, `heldCount` on
the plan payload), `client/src/pages/coach/roster.tsx` (the bulk bar and the "On hold" card with a
due-back prompt), `client/src/pages/coach/athlete-detail.tsx` (an Off-season section above the
Danger Zone), and for the skills carve-out `server/routes.ts` (`skillsAccessFor`,
`requireSkillsRecording`), `client/src/hooks/use-skills-access.ts`,
`client/src/components/skills-gate.tsx` and `client/src/pages/athlete/programs.tsx`.
Tests: `shared/roster-hold.test.ts` (17), `server/every-roster-read-is-hold-aware.test.ts`
(14, seven mutations, the comment-strip one recorded as not caught today and why),
`client/src/lib/skills-need-entitlement.test.ts` (23, ten mutations) and
`server/an-off-season-hold.itest.ts` (28, thirteen mutations). Client halves: `verify_build`, and
it batches -- no camera number moves.

**AND THE REMOVAL DIALOG STOPPED PROMISING WHAT A COACH CANNOT DO.** It read "so you can always
re-add them later with your coach code", which is the athlete's act, not the coach's. It names the
hold as the thing to use for an athlete who is coming back.

## A changed Terms of Use is accepted again, never assumed

Added 2026-09-19 on counsel's answer: "we can change the terms without telling you, and
continued use constitutes acceptance" is an illusory contract; an existing user must get
notice and an accept-or-reject step. Section 16 of the signup Terms now promises exactly that,
so the software has to do it.

- **The rule is a text comparison, not a version flag.** `storage.getTermsAcceptanceStatus`
  compares the user's `agreedToTermsText` snapshot with the live agreement, both cut at
  `HEALTHCARE_NOTICE_MARKER` so the clinician note the seed appends is not a change. Any
  other difference means "ask again". There is no "minor edit" escape hatch on purpose: an
  admin edit to the live agreement re-asks the whole platform, which is what a change to a
  contract costs.
- **Adults are blocked in the client, not the server.** `TermsReacceptanceGate` in App.tsx
  is a non-dismissable dialog with the full text, a checkbox and Accept, or sign out.
  `POST /api/auth/accept-terms` snapshots the new text and writes a `terms_of_service`
  consent record. The server only reports `needsTermsAcceptance` on the public user.
- **A minor is never locked out.** Their guardian gets one email (`terms-change-notice.ts`,
  sent after the seed applies a new version, marked on the MINOR's row by
  `termsReacceptNotifiedAt` so a redeploy does not re-send) and a card on the guardian
  dashboard; `POST /api/guardian/terms-reacceptance` accepts on the child's behalf and the
  record names the guardian. Scott's call: locking a child out for a parent's inaction is
  the wrong trade.
- **Every existing user meets the gate once** after the 2026-09-19 deploy, because counsel's
  text differs from whatever they accepted. That is the intended first run, not a bug.
- **AN ADMIN'S OWN EDIT RE-ASKED EVERY ADULT AND EMAILED NO GUARDIAN, FOR THREE WEEKS**
  (found 2026-10-11, working the launch row "edit the live agreement, every adult meets the
  dialog once, the minor's guardian gets the email"). Parts 1 and 2 of that row have always
  passed; part 3 could not. **The adult half needs nothing wired and the guardian half is a
  call somebody has to make**, and only one of them was made: `getTermsAcceptanceStatus`
  compares the live document with the snapshot on the account, so a changed document puts
  itself in front of every adult at their next request, while
  `notifyGuardiansOfTermsChange()` had exactly ONE non-test caller -- `server/seed.ts` --
  and the seed only ever upgrades a document it still recognises as a version Forge shipped
  (`nextSignupAgreement` returns null for an admin's own wording). So the moment the terms
  were edited through `/admin/documents`, the seed went silent forever and the one population
  that cannot answer for itself was the one nobody was told about.
  `PUT /api/admin/legal-agreement` calls it now: the old document is read BEFORE the save,
  both sides reduced by `coreAgreementText` (so a no-op re-save, and the clinician notice the
  seed appends, email nobody), the call is inside a try/catch because **a mail problem must
  never lose a saved legal document**, and the count comes back in the response.
  **AND THE TOAST HAD BEEN WRONG SINCE THE GATE SHIPPED**: "new signups will see this text",
  which reads as "existing users will not" -- it now says every existing account will be asked
  again and how many guardians were written to, so an admin learns it from the Save button
  rather than from the platform. Client half: `verify_build`.
  `server/an-admin-edit-of-the-terms-notifies-the-guardians.test.ts` SCANS for a write path
  with no notice beside it (seven mutations, each caught by the right case) and
  `terms-reacceptance.itest.ts` drives the real route; three of its four new cases go red
  against the pre-fix handler. **Fourth instance of one class in a week** -- the Coaches
  Corner lesson re-sync, the Barbell Shoulder Press instructions, `videoEligible: false`
  surviving the canonical-list swap, and now this: a correction or a notice wired only to a
  path nobody takes, invisible because the path that IS taken looks like it worked.

## Per-team coach assignment

Added 2026-09-19. Scott: "for a school, can they assign more than one coach to a team?"
It had been discussed and never built. `team_coaches` in `shared/schema.ts` carries the
rules as a comment; `server/team-coach-assignment.itest.ts` proves each.

- **A staff coach with no assignment anywhere sees everything, as before.** Nothing changes
  for an existing staff until the primary coach assigns somebody. The first assignment is
  what turns narrowing on, for the assigned coaches only.
- **A narrowed coach sees their teams and the athletes ON those teams**, through
  `getCoachTeamScope`. Both `getRosterForCoach` and `getRosterAthleteForCoach` are scoped,
  because every per-athlete coach route 404s through the second one; scoping only the list
  would hide a name and leave every URL working.
- **Only the primary coach assigns**, and only coaches already on the staff. An assigned
  coach widening their own assignment would make the scoping decorative.
- **`assertOwnsTeam` derives from `getTeamsForCoach`**, so the member, branding and
  challenge routes are scoped without being touched. Keep it derived.

## AI Coach + Video is ON SALE, with the accuracy warning attached

Superseded 2026-09-19 (same day). It was withdrawn that morning -- "we need to stall the $19.99
package for now, keep it in the code, but don't let it be accessible" -- and put back the same
day on the other answer: sell it, and say plainly what the buyer is getting. Scott: "list a
warning for the $19.99, while this does record video, it's not accurate purchase at your own
risk."

Both answers were defensible and the second is the one in force. The VIDEO works -- it records,
it saves, a lift can be watched back, and for a lot of people that alone is the product. What
does not work is the NUMBERS derived from it. Selling the tier with that stated up front is
honest; selling it silently is not.

- **The warning is the condition of the sale, not decoration on it.** Every surface that offers
  the tier carries `CAMERA_ACCURACY_PURCHASE_WARNING` -- /pricing, the landing cards, the athlete
  upgrade screen -- through `<CameraMetricCaveat variant="purchase" />`.
  `client/src/lib/video-tier-warns-before-purchase.test.ts` scans for a surface that pairs
  `hasVideoFormCheck` with a price and fails if it has no warning, and it names the three known
  surfaces too, so a rename cannot quietly turn the scan green.
- **The purchase variant can never be dismissed, whatever the caller passes.** Every other caveat
  tells a reader not to trust a number in front of them; this one is a material fact about what
  somebody is about to pay for, and it is not something they can acknowledge away before the
  transaction. `canDismiss` excludes the variant rather than trusting the `dismissible` prop.
- **The warning follows the ENTITLEMENT, never a tier id.** A sales surface that names
  `ai_coach_video` as a literal keeps its own idea of which tier is which -- the bug the checkout
  route already had. The test scans for that literal on all three surfaces.
- **The withdrawal machinery is KEPT, and this is why the file is still there.**
  `shared/tier-withdrawal-machinery.test.ts` (was `withdrawn-tier-stays-off-sale.test.ts`) and
  `WITHDRAWN_FREE_AGENT_TIERS` (empty today) stay because they are the difference between a tier
  being unsellable and a tier being BROKEN for the people already on it: the admin screen labels
  withdrawn entries, the checkout route refuses them, and `entitlementsForFreeAgentTier` ignores
  the list entirely so a withdrawal can never revoke a feature somebody is paying for. Next time
  something is pulled that is one line in each of two arrays, not a design exercise under time
  pressure. Do not delete the machinery because the list is empty.
- **Two lists, and the difference between them is somebody's subscription.**
  `FREE_AGENT_TIER_ORDER` is WHAT IS FOR SALE; `ALL_FREE_AGENT_TIER_IDS` is WHAT HAS EVER BEEN
  SOLD, read by everything that resolves an EXISTING subscription (Apple receipt verification,
  the stored-value schema, the admin screen). They are identical today and still separate on
  purpose.
- **Never hand-type the tier list.** The checkout route named the three ids as literals, so
  withdrawing a tier elsewhere would have left that one endpoint still selling it. It derives
  from `FREE_AGENT_TIER_ORDER`, and the test scans for the literal.
- **Nothing to do at Apple.** The withdrawal's one open action was marking the Product
  unavailable in App Store Connect, and it was deliberately deferred -- so the Product is still
  live and the tier going back on sale needs nothing doing there. If it is ever withdrawn again,
  that step comes back with it.

## Add-ons: the purchase path exists, and beta means free

Added 2026-09-19. Scott: "we are still in beta, build the framework, but keep it free for now."
Two entitlements had no purchase path at all: the three sport-coach add-ons (golf_swing, hitting,
pitching) and Coaches Corner, which the copy said came with a "Pro coaching plan" nothing sold.

- **One resolver each, asked by both sides.** `sportCoachAccessFor` and `coachesCornerAccessFor`
  in `server/routes.ts`; `GET /api/athlete/entitlements` and `GET /api/coach/entitlements` are
  how the UI asks. The client never re-derives it (the old page read raw ownership and missed
  the trial and enforcement-off cases).
- **Beta, an active trial, or enforcement off = all add-ons unlocked**, the same short-circuit
  `getEntitlements` already applies. `addOns` answers "may I open it"; `ownedAddOns` answers
  "did I pay for it". They differ for every account today.
- **Checkout is wired and dormant.** `POST /api/billing/checkout/free-agent-add-on` and
  `/coach-add-on` take `{ addOnId }` from the shared lists (never hand-typed), sit behind
  `chargingClosed()` like every other checkout, and the webhook kinds `free_agent_add_on` /
  `coach_add_on` append ownership with de-dupe. Apple: `appleProductIdForFreeAgentAddOn`, and
  `applyAppleIapVerification` recognises add-on products (without that an iOS purchase would
  verify as "unrecognized product": money taken, nothing granted). Add-on products must NOT go
  in the tier subscription group at App Store Connect: add-ons combine, tiers are exclusive.
- **Coaches Corner is sold in the app too** (2026-10-03, Scott: "we need to add coaches corner to
  apple in store purchase"): `appleProductIdForCoachAddOn("coaches_corner")` is
  `...addon.coaches_corner_v1`, in its own "Coach Add-ons" subscription group, created in App
  Store Connect that day and submitted with 1.1. `POST /api/account/apple-iap/verify` is the one
  verify route for any signed-in buyer; it scopes `applyAppleIapVerification` by role so a
  coach's receipt grants `billingAddOns` and an athlete's grants a tier, never the other way.
  The review notes say a coach can buy exactly this one thing.
  **The ATHLETE products in App Store Connect** (2026-10-05): all three in ONE group ("Basic
  Monthly Sub", levels ai_coach_video 1, ai_coach 2, basic 3): `...freeagent.basic_v2`,
  `...freeagent.ai_coach_v3` $9.99 and `...freeagent.ai_coach_video_v3` $19.99. The two
  `_v2` AI ids were created 2026-10-04 each in a group of its own, which made them unrelated
  products (the sandbox held Basic and AI Coach + Video at once); a subscription cannot change
  group and an id cannot be reused, so they were recreated as `_v3`
  (`APPLE_TIER_PRODUCT_SUFFIX` in `shared/free-agent-tiers.ts`, mirrored in
  `AppleIapPlugin.swift`, pinned by `apple-product-ids.test.ts`). The All Classes add-on
  `...addon.all_classes_v1` $19.99 is in its own group, as every add-on must be.
- **Prices confirmed 2026-10-03** (Scott: "keep them"): Coaches Corner $19.99/mo, sport coaches
  $7.99/mo each, in the shared constants. The video workbench is NOT an add-on any more (same
  day: "there are 3 tiers, built on purpose, and anyone being coached gets it already"); it
  rides with the camera entitlement through `useCameraAccess`. The Stripe Prices and the
  App Store products are created to match on launch day; `missingPriceEnvVars()` names the
  env vars.
- **Personalization is one add-on, Full Personalization at $24.99** (2026-10-03, Scott: "don't make
  them individual add ons, make them only the full personalization page"). The four pieces stay
  as ids because full_bundle resolves to them and an account granted one earlier keeps it;
  `BILLING_ADD_ON_ORDER` is what is offered, `ALL_ADD_ON_IDS` what can be owned. Admin-assigned,
  no checkout, no Apple product.
  **FLAGGED 2026-10-05 (Scott): Full Personalization still has to be ADDED TO APPLE before a
  coach can buy it themselves.** There are exactly TWO coach add-ons -- Full Personalization
  ($24.99) and Coaches Corner ($19.99) -- and only Coaches Corner is sellable today:
  `COACH_PURCHASABLE_ADD_ON_ORDER` is `["coaches_corner"]` alone, so Full Personalization has
  no checkout on either rail and `appleProductIdForCoachAddOn` is never asked for it. Making it
  buyable is four things, none of them done: an App Store Connect auto-renewable product in the
  **Coach Add-ons** group (never the tier group -- add-ons combine, tiers are exclusive), a
  Stripe Price in `STRIPE_PRICE_COACH_ADDON_FULL_BUNDLE`, `full_bundle` added to
  `COACH_PURCHASABLE_ADD_ON_ORDER` (which is what puts it in `missingPriceEnvVars()` and in
  both checkout enums, since every one of those derives from the list rather than naming ids),
  and the coach billing page's StoreKit button offering it the way it offers Coaches Corner.
  Until all four exist it stays admin-assigned, which is a working state, not a broken one.
  NOT the same as the three sport coaches: those are FREE AGENT (athlete) add-ons, not coach
  ones -- see FREE_AGENT_ADD_ON_ORDER -- and they are withdrawn and refused at checkout.
- **The locked state for a non-comped account says "not available yet"**, never "free in beta":
  that branch is reached only by an account that is not comped.
- **THE COACH PLAN ($4 AN ATHLETE IN BANDS) IS SOLD ON THE WEB AND NEVER THROUGH APPLE, AND THE
  APP MAY NOT SAY SO** (2026-10-08). Scott: "we don't need to as i want coaches to do that through
  the app [web]" and then "do a quick check and make sure nothing in the app says it so we stay
  safe." Guideline 3.1.3(c) lets a program be billed by card outside Apple, on the condition that
  the iOS app never prices that plan, links to its checkout, or tells a coach where to go and buy
  it (3.1.1). Four places did and are fixed: the coach billing screen's native copy ("Open Forge
  in a browser to subscribe" is exactly the steer; it now says the plan is set up outside the app
  and shows what it covers), the login screen's "View pricing" link (web only), the coach signup's
  band line (the band alone on the phone, the money on the web), and `requireWebCheckout`'s
  refusal, which said "pay by card" in a browser. `/pricing`, `/for-high-schools` and
  `/for-athletes` are wrapped in `WebOnlyPage` in App.tsx and go to login inside the native app;
  on the web they are untouched and still indexed. `native-paywall-never-points-at-the-web.test.ts`
  pins all of it. Do not add the coach plan to App Store Connect: a program's subscription is not
  a consumer purchase, and selling it both ways would put the roster cap and the Stripe webhook
  (`applyCoachSubscriptionBand`) on two rails.

- **RENDER WAS READ DIRECTLY FOR THE FIRST TIME 2026-10-10, AND `PAYWALLS_DISABLED=true` IS SET ON
  PRODUCTION.** A read-only Render API key is a Network secret in the Claude Code cloud environment
  (Bearer injected by the proxy for `api.render.com`), so a session can read the service's env
  vars, deploys and logs itself -- print switch values only, never a secret, and NEVER edit a
  production variable without Scott's word. The flag matters because `hasAthletePaidForAiAccess`
  returns true on it BEFORE reading `BILLING_LIVE` or the tier, and `cameraAccessFor`,
  `skillsAccessFor` and `requirePaidAiAccess` all go through it: today EVERY Free Agent has the
  camera, skills and AI chat whatever their tier. Two earlier notes in this file reasoned the
  opposite from the code alone ("cameraAccessFor answers false for EVERY Free Agent except the
  comped demo address") and are wrong while this flag is set. **UNSET 2026-10-11 with the rest
  of the launch switches** (see "BILLING IS LIVE" under the settled questions); it was the one
  that made a Basic Free Agent's record button disappear, and audit row B6 is runnable now. Also read off
  the service: `APPLE_IAP_LIVE` is ALREADY true (the sandbox runs needed it), `APPLE_APP_APPLE_ID`
  is set, `ANTHROPIC_FAST_MODEL` / `ANTHROPIC_MODEL` are absent (the Haiku 5.5 default is what
  runs), all 56 names the code reads are present or deliberately absent, and `PII_ENCRYPTION_KEYS`
  is an unread leftover beside `PII_ENCRYPTION_KEY`. **`/api/webhooks/apple` has received NOTHING
  in 72 hours of logs** across every sandbox purchase, which a sandbox subscription's five-minute
  renewals should have produced by the dozen -- the Sandbox server URL in App Store Connect is a
  separate field from the Production one and is the first thing to check.

- **THE LAUNCH IS iPHONE ONLY; ANDROID IS PARKED** (Scott, 2026-10-10: "I don't have an android
  phone to test anything on, will launch on iPhone only for now"). The Android shell, Health
  Connect, Google Play Billing (`GOOGLE_PLAY_BILLING_LIVE` unset, so it sells nothing) and the
  Play privacy URL stay BUILT and untested; nothing is removed and no Android row sits on the
  launch checklist. Do not ask for an Android device to close an audit row, and do not treat an
  Android-only path as launch-blocking. It comes back as its own pass when a phone is in hand.
  Also the same day, on Scott's word: the leftover `PII_ENCRYPTION_KEYS` was deleted from Render
  (36 variables now). `PAYWALLS_DISABLED` stays set for now by his decision ("we will handle the
  paywall stuff later"); it is still on the launch-day order.

- **THE EIGHT AUDIT ACCOUNTS EXIST ON PRODUCTION (2026-10-10), AND TWO DEFECTS CAME OUT OF THE
  FIRST HOUR WITH THEM.** Scott: "you're the only one working. Do what you need." Made through the
  real signup with the invite code in headless Chromium: a `+coach` plus-tag on Scott's inbox (primary,
  planned 34, team "Audit Varsity"), `+staff` (by staff code, assigned to that team), `+athlete`
  (adult, on the coach's code and the team), `+fa1`/`+fa2`/`+fa3` (Free Agents), `+minor` (DOB
  2015, held for `+guardian`, who does not exist until the claim). The harness and screenshots
  live in the session scratchpad, not the repo; the password is in `audit/creds.json` there.
  Delete them through the real delete path (audit row E5) once Scott's rows are done; the admin
  account was never used. What they found: **the coach billing page quoted two plans on one
  screen** (the lower "Your plan" card read `bandForAthleteCount(roster.length)` while the plan
  card read the billed count, so $160 and $20 sat together; it reads `plan.billedCount` now), and
  **Ask the library returned 503 to an ordinary question** because the answer ran past
  `maxTokens: 900` and `callAnthropic` discards a `max_tokens` result -- the right rule for JSON,
  the wrong outcome for prose. The prompt now asks for under 350 words and the cap is 1,600;
  the same question answers in 360 words with four citations. **Three things that look like
  bugs and are not:** the leaderboard caveat is on the Speed & Agility tab only, because the
  Strength tab ranks HAND-LOGGED 1RMs and carries no camera number; an adult athlete who does
  not tick the biometric box at signup starts with `trackingOptOut: true` by design and can turn
  it on later (`server/auth.ts`, the `agreedToBiometricRelease` branch); and a scoped-out athlete
  URL draws "We couldn't load this athlete's profile" for a staff coach, which is a 404 shown as
  a read failure, not a leak. **`api.resend.com` is refused by the Claude Code environment's
  network policy**, so a session cannot read sent mail; email links (claim, reset, device
  approval) come from Scott's inbox.

- **A NEW PAGE DREW THE APP'S 404 FOR EVERY EXISTING VISITOR UNTIL THEIR SERVICE WORKER UPDATED**
  (2026-10-10). Scott, tapping "Notice to Parent or Guardian" in a roster email: "Notice to
  guardian gave me a 404." The link was `/parent-notice`, the server answered it 200 with the
  right title, the route was in `App.tsx`, and none of that reached his phone: `client/src/sw.ts`
  handed EVERY navigation the index.html it had precached at install, online or not, and that
  shell names the bundle it was built with, which carries the ROUTER. So for the window between a
  deploy and the worker's background update, a route added in that deploy rendered `NotFound`
  from a router that had never heard of it -- and that window is every deploy that adds a page,
  for every visitor who had the app open before. The same mechanism explains "the confirm emails
  works" minutes later: by then the worker had updated. A signed-out headless probe could never
  reproduce it, because a fresh browser has no stale worker; the thing to suspect when a URL
  answers from `curl` and 404s on a phone is the service worker, not the route table.
  `answerNavigation` in `client/src/sw-shell.ts` is the fix: the LIVE shell from the server first
  (sent `no-cache` with an ETag, so usually a 304), the precached shell only when the network
  cannot answer -- offline, a 5s timeout, or the 502 a Render deploy serves for half a minute. A
  404 from the server is served as it came, since the server decides what is a page. Offline deep
  links work exactly as before. `the-shell-is-never-served-stale-online.test.ts` drives the
  handler with real promises and reads `sw.ts` to prove it is the thing wired in; reverting the
  worker turns two of its nine cases red. The native app is unaffected either way (no service
  worker on the `capacitor://` scheme); the web bundle still ships in it, so `verify_build`.

- **THE NUTRITION Q&A FAILED THE SAME WAY ASK THE LIBRARY DID, AND THE STRENGTH CARD TOLD AN
  ATHLETE WITH TWO LIFTS TO LOG A FEW** (2026-10-10, second hour with the audit accounts).
  `POST /api/athlete/nutrition/ask` answered an ordinary protein question with 422 "Sorry, I
  couldn't come up with an answer"; the Render log read `Claude request truncated at max_tokens
  -- discarding partial result` twice, then the 422. `answerNutritionQuestion` ran at
  `maxTokens: 500` on a prose answer, and `callAnthropic` discards a truncated result -- the
  right rule for JSON, the wrong outcome for prose, exactly the Ask the library bug of the same
  morning. Both calls in it are 1,200 now; the prompt still asks for 3-5 sentences. **The other
  free-text call sites all state a sentence count in their prompt beside a cap sized to it**
  (chat 500 for 2-4 sentences, form check 600 for 3-5); a prose call whose prompt names no length
  or whose cap has no headroom is the shape to look for. Also: `strength-profile-card.tsx`'s
  collapsed header read "Log a few lifts to see where you stand" for an athlete with a Back Squat
  and a Pendlay Row on file and a cohort of zero -- the expanded card already said the true thing
  ("Not enough athletes aged 20-24 on Forge yet"), the header did not, and every athlete at launch
  is in that state for months (`NORM_MIN_COHORT` is 30 per group). `hasOwnLifts` picks the
  sentence. The figure and the history sheet stay inside the scored branch by design; the Recent
  PRs list on the same page opens the same lift's trend, so nothing is unreachable.
  **Rows closed on evidence the same hour:** all eight public documents answer 200 as a page and
  as a PDF with no "draft" in either (the ninth, the institutional agreement, was signed in B4);
  thirteen public pages at 390px and 1280px with no horizontal overflow, no tiny text and no page
  error; an athlete's participation waiver uploads (201, "In review" on `/documents`) and an
  institutional agreement filed against an athlete is refused 400; a coach's nutrition targets
  land on the athlete's page with the food log against them and the seven-day strip.
  **A NINTH AUDIT ACCOUNT, a `+coach2` plus-tag, is a coach in a different program with
  no roster**, made to prove the athlete URLs refuse an outsider: every coach route for athlete 21
  (roster, nutrition, food log, wellness, waivers, strength profile, a nutrition write, a team add)
  answered 404 or 403 with no name, entry or number in the body, and the athlete pages drew
  nothing. **Deleted again the same evening with `+fa1`, through the real delete path**: a wrong
  password is refused, the right one answers 204, the session is dead on the next request, the old
  password no longer signs in, and the head coach's roster and programs were untouched. Seven audit
  accounts remain (row E5).
  **AI ASSISTANCE IS FOR COACHES AND FREE AGENTS; A COACHED ATHLETE GETS NONE** (Scott,
  2026-10-10, asked whether the nutrition assistant should see the athlete's food log: "the
  athlete side is fine, athletes should have no ai assistance as they will be primarily coached
  by the staff, the free agent yes, and can give recommendations"). That is what
  `athlete-ai-gating.test.ts` already pins at the routes (`requireFreeAgent`, or null for a
  coached athlete on readiness and the digest); it is now also the reason, in his words, so
  nobody re-opens it as a gap. And the Free Agent's nutrition assistant NOW READS THE LOG:
  `answerNutritionQuestion` carries today's entries and totals and the seven-day trend in the
  prompt (`foodLogBlock`), marked self-reported, with rule 1 restated inside it -- comparing what
  was logged with the targets ON FILE is two of the athlete's own numbers side by side, never a
  prescribed third. `the-nutrition-assistant-reads-the-log.test.ts` pins the reads, the block's
  place in the prompt, and the route gate. Server-side: ships on Render, no build.
  **THE BUILDER'S REST TOGGLE NEVER PERSISTED, AND DRIVING THE REAL SCREEN IS WHAT FOUND IT**
  (2026-10-10, third hour). The program-builder row was closed by driving the real builder in a
  headless browser as the audit coach: Add Day, three exercises through the picker, the Link
  chip, the REST toggle, a drag (Pendlay Row above Back Squat, PointerSensor at 4px), a delete,
  a rest day added and removed, Save Program, Add to My Calendar (201, on the coach's calendar
  the same minute) and the AI Program Builder panel, which added "Day 2: Romanian Deadlift,
  Chest-Supported Dumbbell Row" at 3x8 from one sentence. Every control worked except one: the
  REST toggle read back `restAfterGroupOnly: false` after save, and an API round-trip proved the
  server dropped it -- `updateProgramStructure`'s `exValues` (the reconciling save every Save
  Program takes) listed every other column and not that one, so a new row took the default and a
  reconciled row kept whatever it had. `createProgram` carried it all along, which is why nothing
  noticed. **The control had been cosmetic since the reconciling save was written** (build 598
  shipped the chip and the toggle together). One line fixes it;
  `every-program-exercise-field-is-saved.test.ts` reads the field list off
  `programExerciseInputSchema` and requires each in that block, so the next field added to the
  schema fails there until the save path writes it -- discover from the schema, never a list.
  Server-side: ships on Render, no build.

## Skills are part of the camera tier

Added 2026-09-19. Scott: "The 4.99 and 9.99 should not have access to the skills and skills
library, only exercise."

**Why it rides with the camera rather than sitting beside it:** a skill drill IS a camera
measurement. A sprint is timed by the camera and a mechanics drill is scored by it, so a skill
session on a tier with no camera runs a stopwatch nobody can read. `hasSkills` on
`FreeAgentTierDef` is a third entitlement rather than an alias, but
`client/src/lib/skills-need-entitlement.test.ts` asserts the set of tiers with skills EQUALS the
set with the camera -- stated that way, a future tier that adds video gets skills automatically,
and a tier that gets skills without the camera fails, which is the combination the decision
rejects.

- **Same shape as the camera gate, deliberately.** `skillsAccessFor` in `server/routes.ts` is the
  only place the question is answered -- coach or admin, coached athlete, then Free Agent tier --
  and `requireSkillsAccess`, `requirePaidAiAccess("skillsAi")` and
  `GET /api/athlete/skills-access` all delegate to it. `useSkillsAccess` asks the server and
  imports no tier table; `undefined` until answered, and every call site requires an explicit
  `true`.
- **Two server gates, not one, and collapsing them breaks something either way.**
  `requireSkillsAccess` is the three-branch rule, for routes a coached athlete also reaches;
  `requirePaidAiAccess("skillsAi")` is the Free-Agent-only one, where `requireFreeAgent` has
  already established there is no coach. One gate everywhere would either lock out coached
  athletes or stop asking about the tier.
- **The reads were gated and the writes were not**, which is the wrong way round: a Free Agent on
  a tier without skills could not LIST their skill programs but could still create, edit and
  delete them. All three writes carry the gate now and the test asserts each by verb.
- **Hiding the tab is not the gate, and drawing a tab that always refuses is worse than no tab.**
  `SkillsGate` wraps all five athlete skills pages (scanned, not listed), and
  `athlete/programs.tsx` drops the Skill Programs and Skill Bank tabs from the Library strip
  without access. `FreeAgentGate` goes OUTSIDE `SkillsGate` on the Free-Agent pages: a coached
  athlete has skills access but does not belong on the Free Agent builder, so the "you have a
  coach now" answer has to come first.
- **What Basic and AI Coach keep:** training and nutrition logging, the exercise library, and (on
  AI Coach) the AI chat coach and program builder. The landing and pricing feature lists are
  derived from the flags now -- two lines there were hardcoded and both were wrong, promising the
  AI program builder on Basic and the camera on all three.

## A new device waits on the email

Added 2026-09-19. Scott: "if we notice a device that is not trusted, then have the app send a
message saying we don't recognize this device ... then they click the email tab, then accept the
new device, or deny it, if they deny it have them be guided to a new password screen because
obviously they were hacked." Every role, every device, including athletes; decided over the
coach-and-admin-only option with eyes open to the cost (an athlete whose email a coach typed
wrong cannot get in on a new phone until it is fixed).

`server/trusted-devices.ts` owns the rule; `server/new-device-approval.itest.ts` proves every
branch through the real login route and the real email.

- **A password alone signs in only on a device this account has used before.** Anywhere else the
  sign-in waits, an email goes to the account's address naming the device and its approximate
  location, and the person approves or denies it from there. The waiting device polls and signs
  itself in the moment it is approved. Deny drops every session and every trusted device and
  lands the denier on the new-password screen with a fresh reset token.
- **The question is put to something the owner already holds, never to the new device.** A
  "trust this device?" prompt on the new device is a checkbox a thief ticks. The email is the
  only thing that can decide, and the new device can only ask and, once approved, claim.
- **Order: password, device, then the authenticator code.** The device check runs BEFORE the
  TOTP step so a stolen password meets the inbox first. `server/trusted-devices.test.ts` scans
  the login route for that order.
- **A device is an id the client made up and kept**, `client/src/lib/device-id.ts`, sent on every
  request as `X-Forge-Device-Id`. It is not the User-Agent (every phone of one model shares that;
  session-tracking.ts uses it only for the friendlier "new login" notice) and only its hash is
  stored. A sign-in that sends no id is an unrecognised device that can be approved but never
  trusted.
- **The link in the email never acts.** Mail scanners fetch every link. The email has ONE button
  to a review page; the page has the two choices; only the POST decides. The unit test counts the
  hrefs and refuses a GET decide route.
- **The timer resets.** Trust lasts 30 days from the last sign-in on that device and every sign-in
  moves it forward -- the rule the session cookie already follows. Signing out forgets the device.
  Changing the password keeps the device in hand and forgets the rest; a reset forgets all.
  The account was created on its first trusted device, so signup never meets the email.
- **The three seeded demo accounts are exempt IN CODE**, `DEMO_ACCOUNT_EMAILS` in
  `server/device-trust-policy.ts` -- `coach@forge.app`, `athlete@forge.app`,
  `freeagent@forge.app`. This used to read "exempt by email, `DEVICE_VERIFICATION_EXEMPT_EMAILS`
  on Render", and that was both the wrong shape and, on 2026-09-21, simply not true: the
  variable was never set, so Scott could not sign in to any of the three ("I can't login for the
  demo accounts ... I obviously can't get to those emails as they don't exist"). An env var is
  the right control for a decision an OPERATOR makes -- an email outage, one account -- but these
  three are a fact about the software: the seed creates them and gives them addresses nothing
  delivers to. Never move this back into the environment.
  `DEVICE_VERIFICATION_EXEMPT_EMAILS` still works and ADDS to the list, for anything else.
  Matching is exact and `server/trusted-devices.test.ts` pins the three against the addresses
  `seed.ts` really creates, so a rename cannot leave a stale literal reading as covered.
  `admin@forge.app` is deliberately NOT exempt -- the admin account is Scott's, on a real inbox.
  **THE OWNER'S OWN TEMPORARY EXEMPTION IS GONE TOO (2026-10-11).** `TEMPORARY_ACCOUNT_EXEMPTIONS`
  held Scott's address from 2026-09-21, when the approval link 404'd, with its removal condition
  written on it; Scott confirmed the emailed link reaches the approval page ("that link worked")
  and the list is empty. So his account meets the device email like everyone else, and the thing
  to know for camera testing: **a deleted-and-reinstalled app forgets its device id, so the first
  sign-in after a reinstall waits on one approval from his inbox.** That is the protection
  working, not a bug; if it ever gets in the way of a filming session, the operator route is
  `DEVICE_VERIFICATION_EXEMPT_EMAILS` on Render for the day, never this list.
  **DONE 2026-10-11, ON SCOTT'S WORD, BEFORE THE APP REVIEW RESULT** (2026-10-04 he had said "delete
  them, i will keep using the admin role, so flag for later"; 2026-10-11: "Let's do all 4 ... scrub
  every data point that has ever existed for the beta accounts, especially Jordan athlete, he was
  18 where I'm 36 and all my numbers I've ever recorded were lower weights at testing numbers
  only"). The three review accounts AND the five seeded @example.com roster athletes are retired:
  the seed creates none of them, Forge-official exercises and the flagship program are created
  under the Forge identity directly (`libraryOwner`, Scott's account or `admin@forge.app`) instead
  of under the demo coach and handed over later, and `removeSeededDemoAccounts()` at the END of
  every seed run deletes any of the eight an environment still holds through
  `storage.deleteUserRecord` -- the same cascade and file cleanup as an account's own deletion,
  minus the password check, and the only other caller it may ever have. It runs last on purpose:
  `exercises.coachId` and `programs.coachId` cascade from `users`, so deleting the demo coach
  before the handoffs would take the library with it. `DEMO_ACCOUNT_EMAILS`,
  `COMPED_FREE_AGENT_ENTITLEMENTS` and `DEMO_ACCOUNTS_ALWAYS_SOLD_TO` are empty with their
  mechanisms kept; the per-lesson comped buyer, `DEMO_ACCOUNT_PASSWORD`, the terms-snapshot helper,
  the login page's dev block and the Jordan test-program script are gone. What the cascade does not
  reach is rebuilt or swept on its own: cohort norms rebuild nightly and the research mirror's
  sweep removes an orphan that never consented. **If 1.0 is still in App Review when this deploys,
  the review notes in App Store Connect name accounts that no longer exist** -- Scott's call,
  made with that said; the replacement is a real coach and athlete login he creates, with both
  addresses in `DEVICE_VERIFICATION_EXEMPT_EMAILS`.
  **Deployed 2026-10-11 00:27 UTC: the Render log shows all eight removed** (users 1, 2, 5-10),
  the site answered 200 straight after, and the itest run that captured the emails below lost
  exactly one file -- the demo-account itest deleted out from under it mid-run, not a real red.
- **THE NINE LAUNCH-AUDIT ACCOUNTS ARE PURGED TOO (2026-10-11), AND A COACH'S LOGO OUTLIVED THE
  COACH.** Scott: "Delete all accounts that you created, there are emails that were added through
  the beta that belong to people keep those, purge every inch of data that belongs to all of your
  generated beta accounts." The nine plus-tag addresses the 2026-10-10 audit signed up were put on
  a retired list in `server/seed.ts` for ONE deploy, each handed to `deleteUserRecord` in the same
  end-of-seed pass as the demo accounts; the log carried the id and role, never the address.
  **Deployed 2026-10-11 00:56 UTC: the Render log shows users 19, 20, 21, 23, 24 and 25 removed and
  the inventory at nine accounts** -- 3 and 4 (admins), 11, 12, 15 (coaches), 13, 14, 16, 18 (Free
  Agents), all from August and September, made by people, on no list. Every program, assignment,
  logged day, waiver, nutrition row, team, consent record and upload they made cascaded or was
  unlinked with the rows. **The list was then REMOVED from the seed the same hour**, on Scott's
  "every single piece of code associated with" them: the purge had run, and the harness,
  credentials file, cookie jars and screenshots in the session scratchpad went with it, so nothing
  in the repo or the sandbox names those addresses any more. The admin-owned "Strength" program
  and "Mcconnell Raises" exercise are Scott's, not the audit's, and stay. **The gap this found:**
  `deleteUserRecord`'s coach branch removed authored comment media only, so `users.brandLogoUrl`
  and `teams.brandLogoUrl` files stayed on disk after the row and the team cascaded -- in
  `team-logos`, the one upload directory that is public by URL on purpose, so an orphan there is
  the one kind anybody could still fetch. Both are removed now. The checklist rows that used these
  accounts (device email, three tiers, under-13 claim, the guardian's URLs) are made fresh from
  `docs/pre-launch-audit-accounts.md` when Scott runs them.
- **THE SEEDED ADMIN KEEPS ITS ROW AND LOSES ITS LOGIN** (2026-10-11). Scott: "I think you created
  an admin account too? Delete just the login credentials." `admin@forge.app` is created by the
  seed on a fresh environment and is the library owner wherever Scott's own account does not exist
  (the library cascades from it), so the ROW stays; `lockSeededAdminLogin` in `server/seed.ts`
  replaces its password hash with one no password can produce (a valid hash.salt shape, so
  `comparePasswords` answers false instead of throwing) and drops its web and tracked sessions.
  **Only an account nobody has ever signed in to**: `lastActivityAt` is written by every completed
  login, so null means the seed made it and nobody used it, and a reset-and-sign-in later sets the
  timestamp and the seed never re-locks it -- an admin somebody HAS used is their credential, not
  the seed's, and the log says so instead. Proven three ways on a throwaway database (locked on
  the first run with its session row gone and another user's kept, silent on the second, left
  alone once used). **Deployed 2026-10-11 01:09 UTC: the Render log reads "Locked the seeded
  admin's login (user 4)"** -- so the seeded admin is account 4 (created 2026-08-02) and Scott's own
  admin is account 3, the reverse of what this entry first guessed; the lastActivityAt rule chose
  correctly without the guess. The way back in, if ever wanted, is the password reset to that address.
  **AND THEN REMOVED OUTRIGHT, SAME NIGHT.** Scott: "I thought I asked you to remove the
  admin@forge.app?" The row had been kept as the library owner of last resort; on an environment
  that has Scott's account it is not needed. `retireSeededAdmin` in `server/seed.ts` runs at the end
  of the seed when Scott's account exists: it reads EVERY column that points at `users.id` off
  `information_schema` at run time (never a list in the file, so a table added later is classified
  or refused, never silently cascaded), REASSIGNS the content the admin owns to Scott by plain
  UPDATE (exercises, programs, classes, uploads, knowledge, reference clips, ...), lets the
  account's own rows cascade (sessions, tokens, devices, its own audit trail, ...), and REFUSES --
  keeping the row, locked as before, and naming the table in the log -- if a CASCADE column on
  neither list still holds a row for it. And the seed creates `admin@forge.app` only when Scott's
  account does not exist, so a fresh dev database still has an owner and production never grows it
  back. Proven three ways on a throwaway database: refused while it owned a roster link, handed its
  lift and program to Scott and deleted once the link was cleared, absent on the run after.
- **AND THEN REACTIVATED FOR THE LAUNCH AUDIT, ON A SWITCH SCOTT HOLDS** (2026-10-11, later the
  same night). Scott: "reactivate the admin@forge.app with password <his choice>", after
  "build the admin login like i just stated, no excuses ... then delete the admin profile when
  everything is done." `SEEDED_ADMIN_PASSWORD` on Render is the switch and its value is the
  password HE issued (set by the session at his word, never generated by it and never in a file):
  while it is set the seed creates `admin@forge.app` beside Scott's account, re-applies that
  password on every deploy, and skips both `retireSeededAdmin` and `lockSeededAdminLogin`; the
  moment the variable is deleted and the service redeploys, the rule above runs again and the row
  is handed over and removed. Its address is in `DEVICE_VERIFICATION_EXEMPT_EMAILS` for the same
  window (an operator exemption, not a code one, because it is temporary). Proven four ways on a
  throwaway database: created when set, silent when unchanged, password rotated when the value
  changes, retired when unset. **The way to delete it is to delete the variable and the exemption
  and redeploy**, which is what closes the launch rows that needed an admin.
- **AN ADMIN-ASSIGNED TIER WAS REFUSED WITH BILLING LIVE, AND THE REVIEW ATHLETE WAS THE FIRST TO
  HIT IT** (2026-10-11, found the first time the launch audit assigned a tier through the admin
  login above). `hasAthletePaidForAiAccess`'s live branch demanded an ACTIVE `subscriptions` row
  before it would read `freeAgentTier`, so AI Coach + Video assigned on More -> Users to an
  account with no row (every admin grant ever made) or a cancelled one (account 28, after the
  live Stripe purchase and cancellation) assigned nothing: camera and skills answered
  `tier_excludes_camera` / `tier_excludes_skills` while the upgrade screen showed the tier as
  current. The row decides a TRIAL and nothing else now; a tier on file is a live purchase or an
  admin's grant, because the Stripe webhook and the Apple expired/revoked/refund path CLEAR it
  when a purchase lapses. `free-agent-tier-entitlements.test.ts` pins that the live branch has no
  `return false` and no active/past_due test. Proven on production after the deploy: Basic and AI
  Coach refused, AI Coach + Video allowed, and the review athlete is left on AI Coach + Video.
  **Had this shipped to App Review as it was, the reviewer's camera would not have worked.**
  **Rows closed with the admin login, all against production:** intake import -> claim at
  /claim/:code -> on the roster -> deleted through the real path (needs the coach on a band:
  a coach with no plan has a cap of zero, so the review coach wore the 0-5 band for the test and
  was put back to none); the three tiers on one account; the reader with All Classes on (chapter
  two reads `locked` behind chapter one's quiz, not `locked_tier`; a 60% attempt is graded and
  fails the 80% bar; six cards in the review deck; Continue points at the quiz; streak 1;
  certificate 409 until every lesson is finished) and `locked_tier` again the moment the add-on
  came off; 55 of the 58 admin GET routes answer 200 (the three 400s want a date or a path) with
  no review address on any analytics surface and no athlete email or name on the Users page; a
  same-text PUT on the EULA, a Forge exercise created/renamed/deleted (an admin-created exercise
  is `isForgeOfficial: false` until flipped, by design), a track and a class created/edited/deleted;
  the four queues answer 200 and the DMCA agent address renders on the live Terms. The review
  athlete keeps one Football-class enrolment, one read chapter and one failed quiz attempt from
  this, which is what a reviewer would leave too. **The admin login was retired the same hour**
  by deleting `SEEDED_ADMIN_PASSWORD` and its exemption and redeploying (see the entry above).
- **TWO APP REVIEW ACCOUNTS EXIST ON PRODUCTION (2026-10-11), AND THEY ARE THE ONLY TWO.** Scott:
  "what two review addresses? can you just make them?" Made through the real signup with the invite
  code: account 27, a head coach (planned headcount 10, no plan, no Coaches Corner -- on purpose, so
  the reviewer can BUY Coaches Corner in sandbox, which is what the review notes promise) and
  account 28, an adult Free Agent with the biometric consent given. Both addresses are plus-tags on
  Scott's inbox and both are in `DEVICE_VERIFICATION_EXEMPT_EMAILS` on Render (set by the API, read
  back). The logins are in the session's scratchpad `review/` and were handed to Scott as a file,
  never printed in a log or a commit. They are NOT on any retired list and the seed never touches
  them. **Still Scott's:** assign the athlete AI Coach + Video on `/admin/billing` (enforcement is
  on, so an unassigned Free Agent has no camera, and the review notes describe one), and replace the
  demo logins in the App Store Connect review notes with these two.
- **THE FIRST LIVE STRIPE PURCHASE AND CANCELLATION, 2026-10-11, AND THE TWO THINGS THEY FOUND.**
  Scott bought Basic ($4.99) on the website with his own card as the review athlete (account 28)
  and cancelled it from the Stripe dashboard minutes later. Both webhook deliveries landed on
  `/api/billing/webhook` (04:50:07 and 04:54:25 UTC, 200, no retries), the tier was written on
  purchase and the subscription row went `canceled` on the cancellation -- so the live key, the
  endpoint URL (the service's own `forge-ebhd.onrender.com` host, which is fine; an earlier note
  calling it the wrong path was wrong, the 404 it cited was a request to a different path) and the
  signing secret are all proven. **Found 1: a cancelled Free Agent kept its SKU.** The paid gates
  closed, because `hasAthletePaidForAiAccess` reads the subscription row's status first under
  `BILLING_LIVE`, but `users.freeAgentTier` was never cleared, so the upgrade screen kept marking a
  cancelled plan as current. `customer.subscription.deleted` and the Apple expired/revoked/refund
  path now clear it for a `free_agent` row (`billing.test.ts`). Account 28 still reads `basic`
  from before the fix; clear it on `/admin/billing` or leave it, it grants nothing.
  **Found 2, mine: the beta-ending one-shot sat 1,700 lines ABOVE the `applied_backfills` CREATE
  it reads**, so the reconciler failed on a FRESH database ("relation applied_backfills does not
  exist") -- production never noticed because the table already existed there, and CI's
  integration job, which starts empty, went red on `02c5bf47` and the two commits after it. Render
  auto-deploys on push, so every commit still reached production. The one-shot now sits below the
  table; the ALTER COLUMN SET DEFAULT stays beside the column. This is exactly the "migration
  order matters" rule in the Coaches Corner section, and exactly the check the Tests section says
  to run on any reconciler edit -- which was skipped that hour and cost three red runs.
  **Found 3, also mine, on the run that fixed found 2: NINE INTEGRATION FILES ASSUMED A FRESH
  ACCOUNT WAS COMPED.** The integration config runs with `BILLING_ENFORCEMENT_ENABLED=true` and
  had only ever passed because `isBetaAccount` defaulted true on every fixture row; with the
  column defaulting false, every feature test on the coach side met a real 402 (18 tests across
  academy, Coaches Corner, discussion, digest, branding, plan-at-signup). **A test account is
  comped unless the test says otherwise**: `makeCoach`, `makeAthlete` and `makeLoginableUser` set
  `isBetaAccount: true`, and the five files that test the wall itself pass `false` explicitly and
  are untouched. `plan-at-signup` now asserts a signup is billed, which is the new truth. The same
  run found a real bug: a coach WITHOUT Full Personalization saving only the gated branding fields
  arrived at `updateCoachBranding` with an empty patch, drizzle threw "No values to set" past the
  route, and the request hung. An empty patch is a read now (`branding-page.itest.ts`).
- **THE FOUR CHECKOUT ROUTES READ SIDE BY SIDE, AND THREE OF THEM TOOK MONEY THEY COULD NOT
  HONOUR** (2026-10-11). Six claims about the billing paths were put to me; I checked each
  against the code myself. **Five were real, one was not**, and the one that was not is worth
  knowing because it looks identical to the others.
  **A COACHED ATHLETE COULD BUY A FREE AGENT TIER.** `/api/billing/checkout/free-agent-tier` had
  `requireRole("athlete")` and no `requireFreeAgent` -- while the ADD-ON route immediately below
  it has carried that guard since the day it was written. So the route that takes four times as
  much was the open one: $19.99 a month for AI Coach + Video from an athlete whose camera, skills
  and AI already come from their coach, and whose gates resolve through the coached branch and
  never through `users.freeAgentTier`. Money for something they already had. The client could not
  reach it (`athlete/upgrade.tsx` is behind `FreeAgentGate`), which is exactly why it needed
  closing at the route: **hiding a button is not a permission check** is the standing rule in
  this file, and a checkout is the last place to lean on one.
  **AND AN ASSISTANT COACH COULD BUY THE PROGRAM'S PLAN AND ADD-ONS ONTO THEIR OWN ROW.** Both
  coach checkouts charged the SESSION coach and wrote the purchase to the SESSION coach's row,
  while every read resolves off the PRIMARY's: `getEntitlementsForCoach` takes `coachIds[0]` and
  `ownsCoachesCorner` looks the primary up by hand. So an assistant could pay the band price, or
  $19.99 for Coaches Corner, and the program would be granted nothing -- the band landing in a
  column nothing reads. **Not a direct-POST hole**: `/coach/billing` drew Subscribe and the
  add-on buy button for any staff coach, because that page never asked. `user.isPrimaryCoach` has
  been on `/api/auth/me` all along and only `coach/branding.tsx` read it. An assistant could do
  this by tapping. Both routes carry `requirePrimaryCoachForBilling` now, and `primaryCoachOnly`
  is the ONE implementation with the message as its parameter -- "Only the primary coach can
  change this" reads wrong in front of a card, where what an assistant needs is who to ask.
  **THE APPLE HALF IS A GRANT, NOT A REFUSAL, AND THE DISTINCTION IS LOAD-BEARING.** StoreKit
  takes the money before the server is ever asked, and the phone does not finish a transaction
  the server refuses -- so refusing an assistant's purchase would leave it replaying at every
  launch forever, which is build 611's bug and the reason `RETIRED_APPLE_PRODUCT_IDS` exists. The
  web route refuses before any money moves; `applyAppleIapVerification` now writes a coach add-on
  to `getPrimaryCoachId(userId)`, the row that can carry it, with the buyer kept in the audit row
  (`grantedToPrimaryCoachId`) since the add-on is the program's and the receipt is theirs. The
  Coaches Corner upsell withholds its StoreKit button from an assistant, which is what stops them
  paying by accident in the first place.
  **A FREE AGENT UPGRADING ON THE WEB WAS BILLED FOR BOTH TIERS, FOREVER.** `subscriptions.userId`
  is UNIQUE, so one account has one row and that row holds the TIER's Stripe subscription (an
  add-on's lives in `users.addOnTerms`, which is what makes the fix safe). The handler overwrote
  that id with whatever had just been bought and **nothing cancelled what it replaced** -- Basic
  -> AI Coach + Video on the web meant $4.99 AND $19.99 a month with nothing left in Forge that
  could find the older one. **Apple cannot do this to us, and that comparison is what makes it a
  bug**: all three tiers share ONE App Store subscription group precisely so a swap replaces
  instead of stacking, which is why the two AI ids were recreated as `_v3` on 2026-10-05. The web
  rail had no equivalent. `cancelSupersededStripeSubscription` cancels it with
  `prorate` + `invoice_now`, and is best-effort with an audit row naming what an operator must
  finish by hand -- the purchase has already succeeded and throwing here would roll back access
  somebody paid for to fix a billing duplicate. Same posture, same reason, as the
  guardian-verification refund a few lines above it.
  **AND THE SAME HANDLER COULD NOT RECORD THE SUBSCRIPTION ID AT ALL FOR AN ACCOUNT WITH NO ROW
  -- SIX DAYS AFTER THE APPLE HALF OF THAT WAS FIXED.** `updateSubscriptionByUserId` is a plain
  UPDATE; the row is created at signup by `createTrialSubscription`, which a COACHED athlete
  never meets, so an athlete who later lost their coach is a Free Agent without one. The tier was
  still granted (`updateFreeAgentBilling` writes `users.freeAgentTier`, which is what every gate
  reads), so **the purchase looked fine** -- and `stripeSubscriptionId`, the handle every later
  event matches on, was never written. So `customer.subscription.deleted` found nothing, the SKU
  was never cleared, and a cancelled or refunded tier went on working forever: the bug found on
  the first live cancellation, in the one case where the fix for it cannot fire at all. It
  upserts now, exactly as `applyAppleIapVerification` has since 2026-10-05, and clears
  `cancelAtPeriodEnd` so an account that cancelled and came back is not carrying the flag off the
  subscription it replaced. **Fifth instance of the class this file keeps naming**: a correction
  wired to one of the two paths, invisible because the path that IS taken looks like it worked.
  **EXTRA VIDEO STORAGE WAS PRICED AT $9.99/mo ON `/pricing` WITH NOTHING BEHIND IT.**
  `users.hasVideoStorageAddOn` has no Stripe Price, no checkout route, no App Store product and
  no control on the athlete's own upgrade screen -- an admin ticks a box on `/admin/billing` and
  that is the only way it has ever been granted. It is **the same bug as the three withdrawn
  sport coaches a few lines above it on the same page**, which the 10-08 price sweep caught; that
  sweep could not catch this one, because it scanned for `SPORT_COACH_ADD_ON_IDS` -- the thing it
  already knew about. The page now states the included caps (5 favorited / 10 total, every plan)
  and no price. `every-public-price-can-be-bought.test.ts` **discovers** the prices instead: it
  reads `shared/` for everything that defines a `monthlyPriceCents`, reads each public marketing
  page, and requires every price a page renders to be BUYABLE with its rail named or listed in
  `PRICED_WITHOUT_A_CHECKOUT` with a reason over eighty characters. There is one such entry --
  Full Personalization at $24.99, admin-assigned by Scott's decision ("we won't be adding to
  apple, which is fine", 2026-10-08) -- so the machinery exists, the list is nearly empty, and a
  third entry costs a sentence that shows up in a grep. Same shape as `FITTED_OVERRIDES` and
  `NOT_PUBLIC_ON_PURPOSE`.
  **THE ONE THAT WAS NOT A DEFECT, recorded so it is not re-raised**: the store verify paths map
  every add-on in `FREE_AGENT_ADD_ON_ORDER`, withdrawn ones included, so an Apple transaction for
  a withdrawn sport coach would be honoured. That is the DECIDED design, not an oversight --
  `ALL_FREE_AGENT_TIER_IDS` exists precisely because "what is for sale" and "what has ever been
  sold" are two questions, and `entitlementsForFreeAgentTier` ignores the withdrawal list "so a
  withdrawal can never revoke a feature somebody is paying for". A withdrawal stops new SALES
  (the checkout refuses, `addOnIsOffered` draws no card, the product is pulled at Apple) and
  never refuses or revokes a purchase. The three sport coaches have no App Store product anyway.
  **AND A TEST WENT RED FOR A COMMENT, WHICH IS ITS OWN LESSON.**
  `stripe-checkout.test.ts` asserted `requireWebCheckout` appeared within `idx + 220` CHARACTERS
  of each route's path; the paragraph explaining the new guard pushed it past 220. A window
  measured in characters fails for prose and, worse, PASSES for a route whose guard sits 219
  characters away in an unrelated handler. It reads the middleware list now -- from the path to
  the handler's own `async (`, which is exactly the middleware and nothing else -- the same way
  the new checkout scan discovers it.
  Four files of tests, every one mutation-tested: `one-account-never-pays-twice.test.ts` (9 cases,
  three mutations), `a-checkout-only-takes-money-it-can-honour.test.ts` (9, four mutations) and
  its `.itest.ts` twin driving the real routes against Postgres, where each refusal asserts **403
  and not 503** -- a refusal about WHO is asking has to come before anything about whether Stripe
  is configured, or the guard is decorative on a correctly-configured server and nowhere else;
  503 is what all three returned before this. Server-side except the two coach surfaces and
  `/pricing`: `verify_build`.

## THE 2026-10-14 BILLING SWEEP: EVERY PLACE A FACT ABOUT MONEY LIVES TWICE

Scott, with every Apple and Stripe price in place and one real posted purchase and refund behind
us: "sweep it then ... people can purchase our product, everything works from sandbox and a real
posted purchase with a refund." The happy path is proven; this is what the sweep found around it.
**ONE SHAPE ACCOUNTS FOR MOST OF IT, and it is the same shape the 10-11 sweep found: a fact about
money lives in TWO places and a writer touched one of them.** The pairs, each load-bearing:
`users.freeAgentTier` beside the `subscriptions` row; `freeAgentAddOns`/`billingAddOns` beside
`users.addOnTerms`; and the subscriptions row's own per-rail handle columns. Before adding a
writer to any of them, say which other place the same fact lives in.

- **AN ADMIN COULD NEVER RE-GRANT A REFUNDED ADD-ON.** The admin billing panel is the only way an
  add-on is ever comped, and it wrote the owned ARRAY alone -- while `addOnIsActive` reads the
  TERM beside it, where a refund stamp is final and a cancellation's `accessUntil` can be in the
  past. So ticking All Classes for a refunded account saved cleanly, read back ticked, and granted
  nothing, **for good**: no other write in the repo clears `refundedAt`. `reconcileAdminAddOnSave`
  in `shared/add-on-terms.ts` is the rule, beside `addOnIsActive` and with `nextAddOnTerms` moved
  there unchanged so it is a pure function testable with no database. **AN ADMIN GRANT IS NOT A
  PURCHASE** and that decides its shape: the stamps that make the grant inert are cleared, and
  nothing is invented in their place -- no fresh `purchasedAt` (it would open a 72-hour refund
  window on money nobody paid) and no provider handle (Forge sold nothing here). **And a removal
  is REPORTED, never acted on**: un-ticking closes access, the provider keeps charging, and this
  server does not cancel somebody's subscription as a side effect of a checkbox -- so the writer
  warns with the subscription id, logs `add_on.removed_by_admin_still_billing`, and the panel
  names it in a 30-second toast. Same posture as the self-serve cancel route's
  `alsoCancelInAppStore`: say it plainly rather than report a cancellation that did not happen.
  `an-admin-grant-reaches-the-add-on.test.ts` + `.itest.ts`, nine mutations.
- **ONE SUBSCRIPTIONS ROW, TWO RAILS: EITHER ONE ENDING TOOK THE OTHER'S TIER AWAY.** The row is
  UNIQUE on userId and has a column per rail, and neither purchase path cleared the other's. Buy
  Basic in the app, upgrade on the web, then stop the App Store subscription in iOS Settings --
  which is exactly what moving rails looks like -- and Apple's EXPIRED found the row by its Apple
  id and nulled `users.freeAgentTier`, so the athlete paying Stripe $19.99 a month lost the
  camera. The other direction is likelier still: cancel the web one in the Stripe portal and
  `customer.subscription.deleted` nulls the SKU Apple is paying for. **THE RULE IS NOW: A PURCHASE
  TAKES THE ROW, AND THE ROW NAMES ONE RAIL.** The loser's handle is cleared; a superseded Stripe
  subscription is cancelled (Forge can), an App Store one is warned about and recorded (only the
  person can, in iOS Settings) and the web upgrade screen says so BEFORE the second charge. A row
  carrying both is a legacy account and **neither revocation branch clears its SKU** -- withholding
  access from somebody who may be paying is the worse error. **The old comment on the checkout path
  had named this case and left it alone**, judging it a cosmetic duplicate; the access loss is what
  makes it a bug, and the objection it rested on (clearing the Apple id blinds the notification
  lookup) is answered by the app's own verification writing the handle back at the next launch.
- **`billing_audit_log.stripe_event_id` IS UNIQUE, AND `revokeEverythingForSubscription` PASSED ONE
  DELIVERY'S ID TO TWO INSERTS.** It is the idempotency check `handleStripeWebhookEvent` makes, so
  the second insert throws, 500s the refund webhook, and leaves Stripe retrying a delivery that has
  already done half its work. Both halves can find something (an add-on's subscription id lives in
  `users.addOnTerms`, matched by a text LIKE; a tier's in the subscriptions row). One row per
  delivery claims the id now; the rest carry it in their detail. **Mocked storage has no constraint
  to violate, which is why no unit test could see it** -- the itest drives the real handler against
  real Postgres, and that is the general lesson: a uniqueness rule is only testable where the index
  exists.
- **AN APPLE REFUND REACHED ONE OF SEVERAL ACCOUNTS HOLDING THAT TRANSACTION.**
  `appleOriginalTransactionId` carries no unique constraint and one subscription can land on two
  accounts (detected and warned about since 10-13, never refused -- Apple has taken the money by
  then). The handler took `[row]` off an `UPDATE ... RETURNING` that cancelled every row, so the
  refund cleared one SKU and left the other account a free tier; the renewal branch granted the
  tier to one of them for the same reason. Both branches loop every holder
  (`subscriptionRowsForAppleTransaction`).
- **FIXED 2026-10-15, WITH A LOCK RATHER THAN THE SQL THE SWEEP SKETCHED: every writer of
  `users.addOnTerms` was a read-modify-write of the WHOLE json object.** `addFreeAgentAddOn`, `addCoachBillingAddOn`,
  `scheduleAddOnRemoval`, `restoreAddOn`, `revokeAddOnAfterRefund` and the admin save all
  `getUser` then `set({ addOnTerms: nextAddOnTerms(...) })`, and the owned ARRAYS are written the
  same way -- so two writes landing on one account inside the same few milliseconds lose one of
  them entirely. The collision is across add-ons, not just within one: a Free Agent add-on and a
  coach add-on write different array columns and the SAME terms object. **The consequence is this
  file's recurring shape**: a lost term is an add-on whose `stripeSubscriptionId` was never
  recorded, so nothing can ever cancel or refund it, silently and for good; a lost array append
  is an add-on that was paid for and not granted. **The sketch in the first version of this entry was the
  worse answer and is kept because the reasoning is what decided it**:
  `jsonb_set(coalesce(add_on_terms::jsonb,'{}'), ARRAY[$id], $term::jsonb, true)::json` writes one
  key and cannot clobber another add-on's, plus a containment-guarded `||` append for the array --
  but it is fiddly on a `json` (not `jsonb`) column, it needs two statements, and **it does
  nothing for the narrower same-id race**, because a purchase's term is COMPUTED from the prior
  record (it clears `accessUntil` and `refundedAt`). That last clause is the answer: the thing
  wanted was a transaction, so the transaction is the whole fix.
  **`mutateAddOnsAtomically` in `storage.ts` is it** -- one `db.transaction` that reads the row
  `.for("update")` and writes it on the transaction's own handle, with a PURE `decide` callback
  returning the patch plus whatever the caller reports. All seven writers go through it
  (`addFreeAgentAddOn`, `addCoachBillingAddOn`, `scheduleAddOnRemoval`, `restoreAddOn`,
  `revokeAddOnAfterRefund` and both admin saves), in the idiom `publishMovementProfile` already
  used. The read deliberately does NOT go through `getUser`: that is memoised per request, and a
  memo filled before the lock was taken is exactly the stale read this exists to stop.
  **The admin saves BRANCH, and that is load-bearing.** `updateFreeAgentBilling` is also how the
  Stripe and Apple paths write `users.freeAgentTier` -- the hot path every purchase takes -- so
  only the branch carrying an owned array (the admin panel's PATCH, the only caller that sends
  one) takes the lock; the WHOLE patch goes inside it, since writing the arrays and the terms in
  two statements leaves them able to disagree. The returned row is built from the locked row plus
  the patch rather than from a RETURNING clause, so what it reports is exactly what that
  transaction wrote.
  **`two-add-on-writes-never-lose-one.itest.ts` is REAL concurrency**, not a simulation:
  `Promise.all` over the actual methods against real Postgres, twelve rounds a case. Remove the
  `for("update")` and SEVEN of its eight cases go red -- the transaction alone is not the fix, the
  lock is. The eighth states the same-id property and says in its own comment that it still passes
  without the lock, so nobody reads it as proof.
  `every-add-on-write-takes-the-lock.test.ts` is the ratchet beside it and DISCOVERS the writers
  from the source: an `addOnTerms:` write anywhere outside the named seven fails it, which is the
  assertion direction this file keeps having to relearn.
- **FIXED 2026-10-15: a Free Agent who self-enrolled in Forge classes and later joined a coach
  read every paid chapter free.** `classTierGated` asked the ATHLETE ("do they have a coach")
  where Scott's rule is about what the COACH gave ("only the ones their coach gives to them"), and
  the catalog being Free-Agent-only was what did the work -- a coached athlete had no other way to
  hold a Forge enrolment they were not given.
  **THE DECISION IS PER ENROLMENT NOW, NOT PER ATHLETE**, which is what a boolean could not
  express: `classGateFor` returns a `ClassAccessGate` (`shared/class-pricing-rule.ts`) and
  `classGateStateFor` applies it against `classEnrollments.coachId`, which equals the athlete for
  a self-enrolment. One account can hold one of each and they are gated differently, which an
  itest case asserts head-on.
  **The state is `locked`, NOT `locked_tier`** -- the half the 10-14 note correctly named as the
  blocker. `locked_tier` renders `AllClassesCard` and `requireFreeAgent` refuses that purchase to
  a coached athlete on both rails, so gating them that way is a dead buy button; plain `locked` is
  the ordinary not-open-yet state and the thing to do about it is ask their coach. No new state,
  no client change, server-only deploy. The copy is the generic one, which is the known cost.
  **AND THE ADD-ON IS CHECKED BEFORE THE COACH**, which is what keeps the fix from costing
  somebody something: All Classes was sold as "the whole catalog, current and future, for any
  athlete on any plan or with any coach", so an athlete who BOUGHT it and then joined a program
  keeps every chapter. Closing a free-access hole by taking away chapters somebody paid for would
  be the worse bug, and asking about the coach first does exactly that -- there is a mutation test
  for the ordering. `shared/a-class-the-coach-did-not-give.test.ts` (pure, four combinations plus
  the ordering scan) and three new cases in `server/class-pricing-rule.itest.ts`.
- **AND FOUR MORE, 2026-10-15, FINISHING THE SWEEP'S OWN LIST.** Each one the sweep had either
  named as open or not reached at all:
  **A RETRIED CHECKOUT GRANTED A TIER NOBODY WAS PAYING FOR, PERMANENTLY.** Stripe retries a
  failed delivery with backoff for up to three days and promises no ordering BETWEEN event types,
  so a `checkout.session.completed` can be re-delivered long after the subscription it created was
  cancelled or died in dunning -- and that subscription's `customer.subscription.deleted` can be
  processed FIRST, match on an id this handler has not written yet, find nothing, and do nothing.
  Either way the retry grants with no live subscription behind it and **nothing is left that can
  ever take it back**: the revocation already ran, and `wasStripeEventProcessed` refuses to run it
  twice. Free access for good, out of one transient 500. `stripeSubscriptionIsDead` asks Stripe
  for the CURRENT status (terminal only -- `past_due` is dunning still trying and `trialing` is a
  live subscription that has not charged), and the guard sits ABOVE every subscription-mode branch
  rather than with the tier: an add-on has its own Stripe subscription, its id lives in
  `users.addOnTerms`, and both add-on revocation paths match on that id, so it is the same hole one
  table over. **FAIL-OPEN** on an unreadable answer or no Stripe client, in the direction that
  costs Forge rather than the buyer -- the common delivery is the first one, seconds after a
  successful checkout, and refusing on unknown lets an API blip take away access somebody just
  paid for. Same posture as the guardian-verification refund. The delivery's id is claimed on the
  refusal row so Stripe stops retrying. `a-grant-needs-a-live-subscription.test.ts`, 15 cases,
  four mutations.
  **A FAVORITED DRILL CLIP WAS EXEMPT FROM THE CAP THE STORAGE ADD-ON RAISES.** Two retention
  rules, two places. The TOTAL cap is the nightly sweep and has always covered both sides (its
  rows carry `source: "set" | "skill"`); the FAVORITED cap is a synchronous trim on save --
  because un-favoriting deletes nothing and so needs no grace window -- and it read workout tables
  only, with one caller, `submitWorkoutLog`. So an athlete could favorite every drill clip they
  ever recorded. That is the cap the $9.99 add-on raises (5 -> 10), which makes an unenforced cap
  on one side something somebody paid for and did not get, and on a minor's account it is a
  data-minimisation promise going unkept for every drill. `enforceSkillVideoRetention` is the
  twin, and two things about it are load-bearing: it filters on `skillSessionLogs.athleteId`
  rather than joining through `skillDayLogs`, because `skillDayLogId` is NULLABLE and
  `createSkillSessionLog`'s plain-append fallback leaves it null (the mutation that passes every
  other assertion); and it runs at all THREE exits from that method and on every save, not only
  one carrying a video. `the-favorited-cap-covers-drills-too.test.ts` + `.itest.ts`, seven
  mutations; the unlimited no-op is scan-only on purpose, since with the guard gone the comparison
  is `length > Infinity` and nothing observable changes.
  **A PROMOTED COACH RAN A ROSTER AND WAS NEVER ASKED FOR THE INSTITUTIONAL SERVICE AGREEMENT.**
  `getInstitutionalAgreementStatus` keyed on `plannedAthleteCount || billingTier` -- what the
  school SAID or what they PAID, both statements -- and three ordinary paths produce a primary
  coach with neither: `setUserRole` (an admin's "Change role") writes no plan; an assistant who
  joined by staff invite code is deliberately given none and becomes primary the moment they
  leave the staff; and a coach can clear their own number. Each then builds a roster and the
  documents page draws nothing, which is a **legal surface failing silently** -- the shape this
  file has now found five times. The roster is consulted LAST and only when both columns are
  absent, so neither existing behaviour moves (a school that stated a number and added nobody
  still owes it), and ONE athlete is enough, because the agreement is about handling a program's
  athletes at all. A staff coach still reads the primary's and never signs their own.
  `a-roster-is-asked-for-the-agreement.itest.ts`. No money impact; it is the paperwork.
  **AND THE SKILL BANK / SELF-ENROLMENT / `addOnTerms` ITEMS the sweep left open are closed in
  the entries above.**
- **AND THREE MORE ON THE ADD-ON RAIL, 2026-10-15, FROM AN AUDIT THAT DIED HALFWAY.** The panel
  lost 29 of 63 agents to a session limit, including its completeness critic, so one finding
  reached both verification lenses and the rest arrived unverified. Every claim below was checked
  against the code before anything moved, and **one of the three was reported against the wrong
  route** -- the consequence held and the mechanism was one route over, which is the argument for
  never acting on an agent's report directly.
  **AN APPLE ADD-ON PURCHASE CANCELLED THE CARD SUBSCRIPTION AND THEN REVOKED WHAT IT HAD JUST
  SOLD.** `nextAddOnTerms`' purchase branch is `{ ...prior, purchasedAt, accessUntil: undefined,
  refundedAt: undefined }` -- it resets the two stamps and carries every OTHER key of the prior
  term through, the other rail's handle among them. So buying All Classes or Coaches Corner in the
  app on an account that had bought it on the web left BOTH handles on one term:
  `supersededStripeSubscriptionId` then names the old Stripe id (an Apple purchase passes no
  `provider.stripeSubscriptionId` to compare against), the route cancels it, Stripe sends
  `customer.subscription.deleted`, and `endAddOnsForDeletedStripeSubscription` matches
  `term.stripeSubscriptionId === S` -- still S -- and ends the add-on just paid for. The TIER has
  had both halves of this rule since 10-14; the add-on had neither, one table over, which is why
  the sweep that fixed the tier missed it (its itest exercises a TIER product and the term was
  never in scope). The clear is guarded on the purchase NAMING a rail, so an admin grant -- which
  passes no provider -- never wipes the handle of a subscription still billing, that handle being
  the only thing that can ever cancel or refund it. The superseded APPLE id is handed up and
  recorded, never acted on: only the person can stop an App Store subscription.
  **AND THE PAID MONTH HAD NEVER ONCE BEEN HONOURED.** `billing.ts` read `current_period_end` off
  the `Subscription`, and Stripe REMOVED that field and moved it to `SubscriptionItem` (SDK
  22.5.0, API 2026-07-29.dahlia; the CHANGELOG says so in two lines and the installed interface
  carries only `cancel_at_period_end` -- there is now a case asserting that against the package on
  disk). An `as unknown as` cast silenced the one compiler error that would have said so. So the
  read was ALWAYS undefined, `addOnAccessUntil` ALWAYS `new Date()`, and every Stripe add-on
  cancellation took the `accessUntil <= now` branch: `revokeAddOnAfterRefund`, which strips the
  add-on AND stamps `refundedAt`. A coach who cancelled Coaches Corner in the Stripe portal lost
  it that second instead of at the end of the month they had paid for, and the stamp meant
  `restoreAddOn` could not give it back -- only an admin tick clears that. The exact inverse of
  Scott's rule, under a comment that had promised the paid month since the day it was written.
  **A COACHED ATHLETE'S RECEIPT REPLAYED AT EVERY LAUNCH, FOREVER, WHILE APPLE CHARGED.**
  `POST /api/account/apple-iap/verify` -- the route the app actually calls -- answered 403 "A
  coached athlete's plan is their program's", a true sentence and the wrong act. `verifyAndFinishOnce`
  finishes on exactly 410 and 409, the two refusals that can never become a grant; a 403 fell to
  the bare `throw`, so StoreKit re-sent it at every launch indefinitely. Reachable with nobody
  doing anything odd: buy a tier as a Free Agent, then join a program. **Finishing it would have
  been the wrong fix** and that is why this is a GRANT: unlike 410 and 409 this refusal is
  TEMPORARY -- leave the program and the subscription is grantable again -- so finishing it
  discards a subscription somebody is still paying for. Same answer CLAUDE.md already settled for
  an assistant coach's add-on receipt. **Recording it grants nothing extra**, which is what makes
  it safe rather than a free-access hole: `cameraAccessFor` and `skillsAccessFor` return on the
  coached branch BEFORE the tier is read, so `users.freeAgentTier` sits inert and stops being
  inert the day they leave the program -- the right outcome for money they paid. The warning and
  the `apple_iap.coached_athlete_purchase` row say they are paying Apple for what their program
  already covers; a sentence, never a refusal. **The panel reported this against
  `/api/athlete/apple-iap/verify`**, whose `requireFreeAgent` guard would do the same thing and
  which NOTHING calls -- a test now pins which route the client uses, because the day that flips
  the dead guard becomes live and the bug returns.
  **AND CLEARING A PLAN NOW WARNS, WHICH THE ADD-ON HALF DID AND THE TIER NEVER DID.** The last
  item on the panel's list, and the mildest: an admin setting `freeAgentTier` or `billingTier` to
  null closed access correctly and said nothing, while the provider went on charging. Un-ticking
  an add-on has warned since 10-14 with exactly this rule -- "a removal is REPORTED, never acted
  on" -- so the asymmetry was the whole defect. `liveSubscriptionHandleFor` is the narrower
  sibling of `liveBillingHandlesForRoleChange`: that one asks what the NEW role stops reading and
  needs a role to compare against, this one asks the question an admin clearing a plan has, where
  the role is not changing and only the row matters. Only a LIVE status counts (a cancelled row
  and a row with no provider id are nothing to chase, and a warning about those is the kind
  nobody reads twice), it fires only on a CLEAR rather than on every save, and the panel's toast
  names the RAIL -- a Stripe subscription an operator can end in the dashboard, an App Store one
  only the buyer can stop in iOS Settings. Client half: `verify_build`.
  **AND A 1-IN-5 FLAKE IN THE BILLING SUITE, found on the way and worth the detour** because one
  of its two tests is "the beta gate refuses every checkout path". `checkout-session.test.ts`
  restored env with `process.env = { ...savedEnv }`, which REPLACES the process-wide object rather
  than editing it; vitest runs several files per worker and `vi.stubEnv` records its restores
  against the reference it saw, so swapping the object out from under a sibling stranded that
  bookkeeping and this file and `billing-enforcement-flip.test.ts` failed together. Every write in
  it goes through `vi.stubEnv` now; eight full runs clean after. **I first said a new test file
  caused it, on one run each way, and that was wrong** -- one run either way proves nothing about
  a flake, and the hazard was never in the new file.
- **SEVEN FROM THE 2026-10-15 SECURITY REVIEW, ALL ON THE MONEY PATH, NONE REACHABLE BY AN
  OUTSIDER.** Scott: "can we run security checks" and then "great fix what you can." Three review
  passes over `1085235d..fe0ea07c` found no authorization hole, no cross-account read, no mass
  assignment, no injection, signatures verified on all three provider rails, idempotency sound and
  the add-on writers all under the lock; what they found was Forge's own billing doing the wrong
  thing with money somebody really paid. Every claim was read off the code before anything moved,
  and one of the seven was reported against the wrong route (the dead `/api/athlete/apple-iap/verify`
  guard, which nothing calls; a test now pins which route the client uses).
  **A join through an ASSISTANT coach's code was never re-billed.** Both callers in `auth.ts` hand
  `rebillCoachBandAfterJoin` the coach resolved from the typed code, a staff coach has a code of
  their own, and `syncCoachSubscriptionBand` read `getSubscriptionForUser(assistant)` -- no row,
  `no_stripe_subscription`, silent no-op. The seat counted against the program (both seat reads use
  the effective ids) and the Stripe quantity never moved until the primary opened the plan page. It
  resolves `getPrimaryCoachId` first now, and the audit row names the code it came through.
  **A full refund or a dispute revoked access and never cancelled the subscription at Stripe.**
  Refunding an invoice in the dashboard does not cancel the subscription; that is a second click,
  the one skipped on a goodwill refund. So the row went `canceled` and the SKU came off while the
  card went on being charged every month, and the next `customer.subscription.updated` (every
  renewal is one) wrote the live status straight back with nothing re-granting the tier.
  `revokeEverythingForSubscription` now cancels at Stripe after revoking -- best-effort, no
  proration (the money already went back), an audit row either way, never thrown -- and carries the
  cross-rail guard the cancellation path already had.
  **An assistant's in-app Coaches Corner receipt cancelled the PROGRAM's card subscription.** The
  grant correctly lands on the primary's row (10-11), and that write went through the purchase
  branch like any other: it set the assistant's Apple handle on the program's term, cleared the
  program's Stripe handle, handed it up as superseded, and the verify route cancelled it with
  proration -- leaving the program's add-on riding an App Store subscription on an assistant's
  personal Apple ID that nobody at the program could see or stop. The one-rail rule is about ONE
  ACCOUNT on two rails; two people paying for one program is not that. `addCoachBillingAddOn`
  takes `boughtBy`, and when the buyer is not the row's owner and the row already holds the add-on
  LIVE from a provider it writes nothing and reports `programAlreadyPays`; the verify path records
  `apple_iap.program_already_pays` with `alsoCancelInAppStore` and returns ok, the same posture as a
  coached athlete's tier receipt. An admin grant (no handle) or a lapsed term is still taken over.
  **A subscription that died in dunning handed its add-ons the whole UNPAID month.** The period
  Stripe reports on an `unpaid` subscription is the period of the invoice that was never paid, and
  `endStripeSubscription` passed it down as the paid month while the tier on the same event ended at
  once. `unpaid` ends the add-ons now; a cancellation still honours the month that was paid for.
  **The Apple holder check counted ENDED rows.** Apple keeps the same `originalTransactionId` when
  a subscription in a group is bought again after it expired or was refunded, so a family Apple ID
  subscribing on a second account met the 10-15 enforcement's 409, the phone finished the
  transaction, and a paid subscription entitled nobody, for good. `accountsHoldingAppleTransaction`
  counts only rows the subscription still entitles (not `canceled`; an add-on term matched EXACTLY
  and active, where the text prefilter alone also matched a numeric id that is a prefix of
  another), and `releaseAppleTransactionFromEndedRows` nulls the handle on other accounts'
  `canceled` rows at the grant -- because `applyAppleServerNotification` loops EVERY row naming
  the id on a renewal and would otherwise revive the dead one.
  **The self-serve cancel route wrote the end date onto whatever term existed by then.** Read the
  term, call Stripe, write -- three steps, and a purchase landing between them replaced the term
  with a new subscription whose paid month the end date then closed. `scheduleAddOnRemoval` takes
  the handles the caller decided on and compares them UNDER the lock; a mismatch writes nothing
  and the route answers 409. The webhook caller passes none: it matched by the id Stripe ended.
  **Cancelling an add-on bought before terms were recorded invented a purchase time of now**, so a
  months-old purchase answered `refundable: true` the second it was cancelled.
  `PURCHASED_BEFORE_TERMS_WERE_RECORDED` (the epoch) is what `nextAddOnTerms` records instead:
  outside every window, honest, and it parses.
  `the-security-review-fixes-2026-10-15.test.ts` (mocked billing.ts behaviour with controls, plus
  the source scans) and its `.itest.ts` twin (the three lock-and-SQL rules on real Postgres, 17
  cases). Whole unit suite and the neighbouring itests green. Server-side: ships on Render, no
  build (`shared/add-on-terms.ts` gains one export the client never references).
  **Open and Scott's:** the repository is PUBLIC on GitHub.
- **NO FREE AGENT TIER COULD BE ASSIGNED BY AN ADMIN, AND THE FIRST ATTEMPT AFTER LAUNCH FOUND
  IT** (2026-10-11). Scott, on More -> Users with the App Review athlete expanded: "This is all I
  see" -- Reset MFA and Change role, no billing panel. `AdminBillingAssignment`'s athlete form
  looked the account up through `GET /api/admin/athletes/lookup?email=`, and the Users page
  withholds every athlete's email from admins on purpose (`admin-identity.ts`, "identity withheld
  from admins" is the anonymity rule, not an age flag), so the form was handed "", the route
  answered 400, and `if (!data) return null` made the whole panel vanish without a word. The coach
  form never had the problem because a coach's email is shown. The read is by id now
  (`GET /api/admin/athletes/:id/billing`, the same id the page used to draw the row, returning the
  billing fields and nothing a person could be recognised by, so no access-log row); the email
  lookup stays for the support case it was written for.
  `admin-assigns-a-free-agent-tier-without-an-email.itest.ts` reads, assigns and reads back, and
  scans the panel so it can never be pointed back at the email route. Client change: `verify_build`.
- **THE DAILY CHECK-IN OPENED THE HEALTH PERMISSION SHEET BEFORE COUNSEL'S DISCLOSURE, AND NOW
  THE DISCLOSURE READS FIRST ON EVERY PATH** (2026-10-11). Scott, closing the launch row "Apple
  Health switch: counsel's disclosure reads before the permission sheet": "build that out." The
  Settings switch had the sentence beside its checkbox since build 597 and was fine. The other two
  ways into HealthKit were not: `WellnessGate` called `promptHealthSyncOnce` on an athlete's first
  check-in, which opened the OS sheet by itself with nothing read first, and its Sync button called
  `enableHealthSync` straight away when sync was off -- so an athlete who never opened Settings met
  the permission before the disclosure, every time. The sheet lists what Forge READS; counsel's
  sentence says where it GOES (the third-party AI provider), which is the part Apple reads a
  health app for. `shared/apple-health-disclosure.ts` is the one constant, verbatim from the
  Privacy Policy's section 7 and pinned against it; the Settings switch renders it, and the
  check-in now raises a card (the sentence, Turn on, Not now) in both cases -- `enableHealthSync`
  is called from the card's Turn on alone, and Not now is recorded through `markHealthSyncPrompted`
  so the card does not return every day and never reaches the sheet. `promptHealthSyncOnce` is
  gone. `client/src/lib/apple-health-disclosure-reads-first.test.ts` scans every file under
  `client/src` that can reach `Health.requestAuthorization` and requires the constant on each;
  mutation-tested both ways. Client change: `verify_build`.
- **A GUARDIAN INVITE LINK BOUNCED A SIGNED-IN PARENT TO THEIR OWN DASHBOARD** (2026-10-11, the
  first under-13 run of the launch audit). Scott, tapping the emailed "set up your account" link on
  the phone he is signed in on: "it brings me to my admin profile, but when i hover over it it gives
  me this" -- the mail preview (no session) drew the claim form; the tap (his session) did not.
  `guardian-claim.tsx` redirected ANY signed-in user to their own home, which is exactly the parent
  who also has a Forge account -- a coach who signs their own child up, the commonest guardian a
  school program will produce -- and it said nothing about the invite. The page now shows the
  invite on the signed-in branch (who it is for, who you are signed in as) with one button, sign
  out and continue: the logout keeps the URL, so the token survives and the claim form renders in
  place once the session is gone. The preview query is no longer gated on `!user` (it is public
  and the card needs the address). `a-guardian-link-opens-while-signed-in.test.ts` scans the page:
  no redirect, no navigation on that branch, the preview not gated on a session. **`claim.tsx`
  (an athlete claiming a coach-provisioned account) has the same redirect and is left alone** --
  a coach-provisioned athlete has no account to be signed in as, so the bounce there is a stray
  tap, not a parent locked out. Client change: `verify_build`.
  **AND THAT FIX BROKE THE SUCCESSFUL CLAIM, FOUND ON THE FIRST REAL ONE (2026-10-15).** The
  render-time redirect it removed was also the only thing that carried a JUST-CLAIMED guardian
  off the page. Off the Render log: preview 200, claim 201, then three seconds later the preview
  again -> 404, because a claimed token is consumed -- and the page drew "Link not valid" over a
  claim that had worked (Scott, screenshot: "It did work but."). The claim's `onSuccess` now sets
  the session and `setLocation("/guardian")`; a signed-in GUARDIAN opening any invite link gets a
  "Guardian access is set up" card with one button to the dashboard, checked BEFORE the sign-out
  card so a parent re-tapping their own email is never told to sign out; and the invalid-link copy
  names the athlete's own resend (`POST /api/account/guardian-invite/resend`), since a Free Agent
  minor has no coach to ask. The test now forbids a render-time `<Redirect` only and requires the
  post-claim navigation. **The guardian account and link were created correctly both times**; the
  server was never wrong, the page was. Client change: `verify_build`.
  **Also from this run, both on production with plus-tag accounts:** the device email is proven
  both ways (approve from Scott's pasted link signed the waiting device in and trusted it; deny
  from his inbox dropped every session, refused the waiting device and put him on the new-password
  screen -- "it said everyone was signed out and made me change my password" is the design), and
  the under-13 signup holds the minor with `guardian_link_required` on the camera route until the
  guardian claims, which is where this bug was met.
- **THE VIDEO RETENTION SWEEP RUNS NIGHTLY ON PRODUCTION AND HAS NEVER HAD ANYTHING TO PURGE**
  (2026-10-11, read off the Render log when the launch row was closed). `video-retention-cap-sweep`
  starts 09:00 UTC every day and finishes ok in ~25ms; it logs a line only when it warned or purged
  something, and no such line exists, because nobody has more than the cap's ten unfavorited videos
  on one exercise yet. The purge keeping every number is proven by `minor-video-retention.test.ts`
  and the "Purging a video never touches its metrics" invariant, not by a production event; the
  first real purge will be the first time it is watched, and the log line to look for is "Video
  retention sweep: warned N, purged N."
- **NINETEEN EMAILS RENDERED AT PHONE WIDTH, NONE OVERFLOW** (2026-10-11). The 10-09 read covered
  the words; nobody had drawn them at 390px. Method, reusable: run the integration suite with a
  setup file that wraps `testOutbox.push` and writes every captured body to disk (the suite sends
  real emails through the real routes into that array), then render one per subject in headless
  Chromium at a 390px desktop-mode viewport with a viewport meta injected -- `isMobile: true`
  lays an email out at the 980px legacy width and hides every overflow, which is the first
  thing the first run got wrong. Nineteen distinct subjects, no horizontal overflow, the Forge
  band on all, no text under 12px bar one footer line. The progress report is the one email the
  suite never sends and was not rendered. One thing to know when reading a captured guardian
  email: its "Notice to Parent or Guardian" body is EMPTY in the test database because no legal
  document is seeded there; on production it carries the notice.
- **THE DROPPED-FIELD SWEEP FOUND ONLY THE ONE** (2026-10-11): `every-program-exercise-field-is-saved.test.ts`
  now holds the program, program-day, skill-program, class-lesson and academy-lesson saves
  against their input schemas, discovered from the schema source; the builder's exercise save
  was the only hole. And every free-text AI call (readiness 350, athlete digest 450, coach digest
  500, chat 500, form checks 600, library 1,600, nutrition 1,200, page transcription 4,096)
  states a sentence count in its prompt beside a cap sized to it, which is the property that
  keeps `callAnthropic`'s discard-on-truncation rule from eating a prose answer.
  `DEVICE_VERIFICATION_DISABLED=true` is the kill switch for an email-provider outage. With no
  email provider configured at all (a dev box) the gate stands down and says so once.
- **THE AUTHENTICATOR APP IS THE SECOND DOOR** (2026-11-13, Scott, with Outlook delivering the
  approval emails an hour late: "have email be the default but have there be a button that
  switches to Authenticator"). An account with an authenticator app set up (coach and admin) sees
  "Use my authenticator app instead" on the new-device step; the code approves the SAME approval
  row through `decideApproval` + `consumeApproval` (`POST /api/auth/device-approval/authenticator`,
  `mfaCodeLimiter`), so the emailed link can no longer decide it and the device is trusted on the
  same condition as the email path. Password + code is the same two factors as password + inbox.
  If the email cannot be sent at all and the account has an authenticator, the step opens on the
  code instead of the old 503. An account with no authenticator is never offered it and is
  refused 400. Three cases in `new-device-approval.itest.ts`; accepting a wrong code reds one.
- **The test harness pre-trusts its client.** `loginAs` calls `trustClientDevice` first, so the
  sixty-odd HTTP tests that are not about this gate never meet it. Under vitest `sendEmail`
  captures to `testOutbox` instead of returning not_configured, which is how the approval test
  reads its own link.
- **Existing sessions were not touched by the rollout.** Nobody was signed out; the first sign-in
  after a session ends or a sign-out goes through the email once, and that device is trusted
  from then on.

## Who may use the camera, and who is told not to trust it

Added 2026-09-19. Scott: "they can use it for form checks, but the data can't be trusted yet, and
look at our other two free agent profiles, they should not have access to the camera."

**ACCESS -- one rule, asked by both sides.** `cameraAccessFor` in `server/routes.ts` is the only
place the question is answered: a coach or admin filming their own training always may, a coached
athlete always may (their video is bounded by the team retention cap, not a tier), a Free Agent
may only on a tier with `hasVideoFormCheck` -- `ai_coach_video` alone, which is on sale and
carries the purchase warning (see the section above). `requireVideoTrackingAccess` and `GET /api/athlete/camera-access` both delegate to it.

- **The client never re-derives it.** Two copies of a three-branch rule disagree silently, and the
  disagreement is only visible to the person it strands: a button nobody can use, or a hidden
  button somebody paid for. `useCameraAccess` asks the server.
- **Hiding a button is not a permission check.** The upload routes keep their own gate. A client
  is a thing anybody can edit, and `client/src/lib/self-training-video-upload.test.ts` asserts
  the routes never come to rely on the UI having asked first.
- **Unknown is not yes and not no.** `useCameraAccess` returns `undefined` until answered and
  every call site requires an explicit `true`. Defaulting to yes flashes the button at someone
  who cannot use it; defaulting to no flashes its absence at a coach who can.
- **What this fixed:** nothing client-side asked at all. The record button was drawn on
  `trackingLevel !== "none"` alone, so a Basic or AI Coach Free Agent filmed a set, watched it
  analyse, and hit a 402 only when the clip tried to save -- numbers on screen, video gone. Worst
  possible order to meet a paywall, and it reads as a bug rather than a price.
- **Both workout pages, not one.** `skill-workout.tsx` runs the sprint and mechanics trackers and
  was missed on the first pass. `client/src/lib/camera-needs-entitlement.test.ts` counts the gate
  against the `trackingOptOut` checks in both files, so a control added to one branch and
  forgotten on the others fails.
- **Watching a clip you already recorded is never gated.** The form-check button previews an
  existing video or records a new one, and only the second is a purchase. Hiding the first takes
  something away rather than withholding something unbought, and it would bite hardest on sets
  filmed before a subscription lapsed.

**THE BIOMETRIC RELEASE IS ASKED OF EVERY ROLE THAT FILMS, NOT OF ATHLETES ALONE** (2026-10-19,
the first calibration session on the admin account). Three lifts saved beside the OVR, every save
200, every clip 201, and the capture export came back EMPTY. Four athlete-only gates in a row:
`captureField` withholds the trace with no release on file (right); `toPublicUserWithSections`
computed `biometricReleaseRequired` for athletes only, so a coach or admin was offered Record and
never asked; `recordBiometricRelease` refused any role but athlete; and the export's query asked
for a non-empty trace, the one thing the gate withholds. `shared/roles-that-film-their-own-training.ts`
is the set {athlete, coach, admin} that `cameraAccessFor` already grants, both flags and the
recording method read it (adult test role-first: an admin row may have no birthday), and
`cameraCaptureEvidence()` is the ONE membership rule for the report AND the export -- a trace-less
capture is a row with `traceAbsentBecause` naming the consent, never an absent row. **Today's
three traces are gone for good (correctly); the numbers and diagnostics are not** and arrive in
the next export download. **Scott accepts the release once on the admin account and every set after
carries its trace.** Also: the 20-capture corpus of 10-09 was filmed on the purged demo athlete and
is gone from production (1213 orphan `workout_set_entries` rows holding frames, 0 foreign keys --
cleanup awaits his word); the repo's replay fixtures are unaffected. Server-side: ships on Render.
See docs/camera-tracking-notes.md, "Three lifts beside OVR, 2026-10-19".

**TRUST -- the caveat goes on every surface that shows a camera number.**
`shared/camera-accuracy-copy.ts` is the one copy module and still exists to be deleted when
calibration lands. What was missing was any check that it had been PUT everywhere.
`client/src/lib/camera-caveat-coverage.test.ts` scans `client/src/pages` rather than holding a
list -- same reasoning as the tracker-dialog scan below -- and immediately found five surfaces
with no warning at all: both leaderboards, the admin query engine, and the skill workout page.

- **A leaderboard is the worst place to miss it.** A chart is one athlete's trend read by someone
  who knows that athlete. A leaderboard is a comparative claim about PEOPLE: it puts names in an
  order, and an order invites a decision about who runs with the ones. Camera timing has never
  been checked against a stopwatch, so the gap between adjacent rows may be entirely measurement.
- **Both leaderboards and the query engine are PERMANENT, not dismissible.** The dismissal flag is
  shared across every dismissible instance, so a coach who cleared it once on their own workout
  screen would never have seen it on the ranking page -- a dismissible caveat there would have
  been a no-op for exactly the people who use the app most.
- **An exemption needs a reason, and the reason must be "no reader sees a number here."** Never
  "this one is fine". `movement-knowledge.tsx` is exempt because its bar-path number is a
  THRESHOLD somebody is setting, not a measurement of an athlete.

## Capture diagnostics

Added 2026-09-16, after a bench set that failed three separate ways left no
record of any of them. These are invariants, not preferences -- the same
standing as the athlete-data ones below. If a change makes one false, the
change is wrong.

- **A capture that fails is the one whose record matters most.** When a
  tracker cannot trust its numbers it does not discard the take: it writes an
  empty or scale-free metrics row, a `trackingDiagnostics` blob saying why,
  and saves the clip for the coach. That blob is the only account of what went
  wrong, and the admin tracking report over those blobs is the entire feedback
  loop for this pipeline. Nobody can fix a camera problem from a set that
  silently came back empty, so losing the explanation costs more than the
  failed capture did.
- **Every exit from a save path hands the metrics up.** Ten tracker dialogs
  shared one shape: if the video upload threw, the catch toasted and stopped --
  no `onCapture`, no close -- so a failure in a separate concern took the
  diagnostics with it and left a set indistinguishable from one where record
  was never pressed. Six more did the same thing under a comment reading
  "genuinely nothing left to salvage", which was backwards: the failure IS the
  thing to salvage. `client/src/lib/refused-capture-survives.test.ts` enforces
  it -- if a `try` calls `onCapture`, its `catch` must too. The one escape is
  writing `diagnostics-exempt: <why>` in the catch, which costs a sentence of
  justification and shows up in a grep.
- **The test scans the directory; it never holds a list.** That file began as
  a hand-written list of the eight dialogs known to have the bug. Rerun as a
  scan over `*tracker-dialog.tsx` it immediately found six more. There are
  fifteen and the next one will not be on anybody's list.
- **A field the client sends must be declared in `trackingDiagnosticsSchema`.**
  A zod object strips what it does not declare, silently, with no error
  anywhere -- three takes were filmed specifically to read the scale-source
  diagnostics and the insert had already dropped them. This has happened
  twice. `shared/tracking-diagnostics-roundtrip.test.ts` derives the field
  list from the client type rather than restating it, for the same reason the
  dialog test scans rather than lists.
- **The report never drops a set for lacking diagnostics.** Membership in
  `getRecentTrackedSetsForAdmin` is any camera-derived column, not the
  diagnostics blob, and an entry that arrived without one says so. A capture
  that lost its own explanation has to be visible AS that, because "invisible"
  and "never happened" are the same thing to whoever is reading the page.
- **Report membership is decided by the SET, never by the program row beside it.**
  The membership test used to also require `programExercises.trackingLevel` to be
  present and not `'none'`. That column is live and editable, and turning
  tracking off on an exercise is exactly what somebody does after a few takes
  come back unusable -- so that one click removed every past capture on it from
  the report, the failed ones that prompted it first among them. The takes worth
  reading about were the takes it hid. It was redundant too: a hand-logged set
  has no camera-derived column and never reaches the filter. Anything that
  narrows membership by what the program says TODAY is the same bug again.
  `server/capture-diagnostics-round-trip.itest.ts` turns tracking off after the
  set is logged and asserts the entry is still there.
- **Membership is EVERY camera-derived column, from one classified list.** It was four --
  diagnostics, peak velocity, bar path deviation, jump height -- which between them
  describe bar-path and jump captures and nothing else. Kettlebell swing, med ball,
  the golf/baseball swing, sprint and sled push write none of the four, so five
  capture modes never appeared on this page at all, and the page gave no sign:
  an absent row and a mode nobody filmed look identical. `CAMERA_DERIVED_SET_COLUMNS`
  in `shared/schema.ts` is now the single list, and
  `shared/camera-columns-are-classified.test.ts` reads the table's real columns and
  fails on any that is in neither it nor `NON_CAMERA_SET_COLUMNS` -- so a new capture
  mode cannot skip the report. `formCheckVideoUrl` stays OUT deliberately: a
  hand-uploaded form video is not a capture.
- **Nothing about the set's identity is inner-joined.** `workoutLogEntries.exerciseId`
  is nullable (`resolvedExerciseId ?? fallbackExerciseId ?? null`), and the report
  inner-joined `exercises` on it -- which does not produce a row with a missing name,
  it produces no row, for a capture that really happened. It is a LEFT join and the
  entry reads "(exercise no longer resolves)". Three silent drops have now been found
  in this one query; treat any narrowing of it as guilty until tested.
- **One end-to-end test backs the two scans.** The dialog scan and the schema
  round-trip are both text scans -- they catch the two ways this has actually
  broken, and neither runs a line of the pipeline. Between the dialog and the
  report sit a zod parse, an insert, a json column and a WHERE clause, and the
  `trackingLevel` hole above lived in the last of those with both scans green.
  The itest submits a REFUSED take through the real parse and reads it back off
  the report. Keep all three; they fail for different reasons.
- **The tracking report is server-side.** It is served from `storage.ts`
  through `/api/admin/tracking-report/entries`, so a fix to that query ships on
  a Render deploy, not in a TestFlight build. Worth saying out loud when
  someone is testing report changes by installing a build.

## A set that was logged and a set that reached the server

- **A transport failure must never be an `ApiError`.** `fetch()` rejects with a
  bare TypeError for anything that never reached the server. Wrapping that in a
  readable message was right; wrapping it in an `ApiError` with status 0 was not
  and it cost a logged set: the autosave classifies with
  `err instanceof ApiError && err.status !== 401 && err.status < 500`, status 0
  satisfies both halves, so a save that failed because the phone blinked was
  filed as a payload the server would keep refusing -- thrown instead of queued,
  never retried, and the offline rescue that exists for exactly this case could
  not run. The rule is structural rather than a better number: `NetworkError`
  extends `Error`, so every `instanceof ApiError` branch in the app behaves as
  it did before the wrapper existed, including ones nobody thought to check.
- **`client/src/lib/transport-failure-is-retryable.test.ts` guards it two ways,
  on purpose.** Three assertions scan the source, because the classifier lives
  inline in `workout.tsx` and cannot be reached without rendering the screen.
  Three more stub `fetch` into rejecting and evaluate that same condition
  against the error that actually comes out. A regex is satisfied by a file
  containing the right words; the bug was about what `apiRequest` threw.
- **A queued save's BODY lives in a file on the phone, never in localStorage.** Added
  2026-09-28 after two tracked squat sets were lost: a merge to `main` redeployed Render while
  Scott was testing, the saves queued, each carried ~6MB of skeleton frames, and the web view's
  localStorage quota is about 5MB and cannot be raised. The queue trimmed the replay to fit and
  the sets never reached the server. `client/src/lib/pending-log-files.ts` writes the body to
  the app's Data directory through the Capacitor Filesystem (the same place the video queue
  keeps its files, bounded by the phone's free space); only the index entry stays in
  localStorage, so the synchronous callers keep working. On the web there is no Filesystem and
  the inline path is what it always was. A file that cannot be written falls back to inline; an
  index entry whose file is gone is dropped rather than retried forever; `takePendingLog` is
  async because it has to read the file. `offline-queue-file-backed.test.ts` drives a 6MB body
  through a 5MB store. Also: **never merge to `main` while Scott is testing a build** -- the
  deploy restarts the server and that is what put the saves in the queue to begin with.
- **The debug console logs every save outcome, and that stays.** `logDebug("SAVE", ...)`
  fires on the POST succeeding, on it failing with the status, on the
  classification, and on a queue. Whether a set reached the server was the first
  question asked when one disappeared and there was no way to ask it -- the
  cause sat undetected for four builds. There is no console to read on an
  iPhone, so this is the only instrument.
- **THE DAY SCREEN HYDRATED FROM THE CACHE AND WROTE AN EMPTY DAY OVER THREE FILMED SETS**
  (2026-11-05, 19:11 UTC, read off the Render log). Scott filmed set 1 of Back Squat, Romanian
  Deadlift and Box Jump on 712 between 19:00 and 19:07, every save 200, every clip 201. At
  19:11:29 a GET of the day returned 30,428 bytes (three sets, three traces); at 19:11:38 and
  19:11:40 two POSTs returned 200; at 19:12:02 the same GET returned 3,734 bytes. **Rows, clips
  and traces gone, by the app's own autosave, with nothing refused and nothing logged as an
  error.** Set 1's numbers survive only because the morning export had already been read into the
  repo's fixture, ledger and ground truth; the server has nothing left of them.
  **TWO HALVES, BOTH NECESSARY.** (1) `workout.tsx`'s hydration effect was the hydrate-in-an-effect
  shape this file already names, with a twist the paragraph does not cover: React Query serves the
  CACHED day synchronously on remount (in-memory and the `forge-query-cache` persister, 24h) before
  the `refetchOnMount: "always"` refetch lands, so `if (data && !hydrated)` latched on an 18:59 copy
  of the day with NO log in it, took `baseRevisionRef` null, and ignored the refetch that arrived a
  moment later carrying the three sets. The next autosave sent three exercises with no sets and no
  `baseRevision`. The effect now hydrates only from a fetch that landed AFTER the screen mounted
  (`dataUpdatedAt >= hydrateFromFetchesAfterRef.current`, the stamp reset in the 409 handler so a
  catch-up also refetches), the loading gate waits on `!data || !hydrated`, and a save that carried
  a capture invalidates the day query so the cache is never older than the server by one set.
  (2) `submitWorkoutLog` let a payload with NO revision claim through against a day that has a
  log -- the "older client" clause the survival itest used to assert in words. There is no older
  client; a save with no claim against a revisioned day is a stale screen, and it gets the same
  409 a wrong claim gets, which the client already recovers from. The first save of a day (no log,
  nothing to claim) is unchanged. `server/test-support/save-at-current-revision.ts` is how the
  itests save a day a second time now, and the five files that re-saved without a claim read it.
  **THE DOUBLE 409 ON EVERY RETURN TO A DAY WAS THE SAME BUG WITH THE REVISION PRESENT.** Where
  the cache held a revision, the stale hydration was refused (20:41:29/30, 20:42:07/08,
  20:48:09/14 in the same log: two 409s a second apart each time) and the 409 handler rehydrated
  from the same stale `data`, so the second save was refused too. Harmless there and the tell for
  the mechanism; it reads as the cache being one revision behind, which is exactly what it was.
  **RECORDED FACTS FROM THE SAME LOG, NOT BUGS:** the `visibilitychange` beacon save 401s in 1-3ms
  on every background (the native app authenticates with a bearer token in localStorage, which
  `sendBeacon` cannot carry, and ITP drops the cookie) -- fire-and-forget by design, and the
  queued flush is what actually carries that save; and the device-approval sign-in storm (49
  `complete` POSTs in a second, one 200, the rest 409/499) fired at 18:58:45 and 20:41:06, both
  after a fresh install, still queued behind the calibration round.
  `client/src/lib/the-day-hydrates-from-a-fetch-not-the-cache.test.ts` (8 cases, six mutations
  each caught) states what is FORBIDDEN -- `if (data && !hydrated) {` with no fetch stamp, a 409
  branch that rehydrates without resetting the stamp, a loading gate that draws before `data`, a
  throw condition that still reads `input.baseRevision != null &&` -- with comments stripped.
  Server half ships on Render; client half is a build. Held on Scott's word ("queue it as I'm
  testing the camera") because a Render deploy restarts the server under a filming session, and
  shipped 2026-11-06 in build **714** when he lifted it.

## The AI knowledge library

- **Domain tags live on the PASSAGE, not the source.** A strength and
  conditioning textbook has a nutrition chapter in it; tagging the file
  forced a choice between hiding that chapter from the nutrition assistant
  and handing it every page of bar-path material. Retrieval matches
  `knowledge_passages.topics` where set and falls back to the source's
  domains where not, so pre-tagging passages keep working. Do not "simplify"
  this back to a source-level filter.
- **Transcription is checkpointed and must stay that way.** Pages are written
  and `transcribedThroughPage` moved after every batch. The first build held
  400 pages in memory and wrote at the end, so a redeploy at page 390 lost
  the run and charged twice. The checkpoint advances even for a batch that
  produced nothing, or unreadable pages are retried on every resume forever.
- **Transcription and conflict detection run on the cheap model.** Both are
  mechanical and both are once-per-page or once-per-passage across a whole
  book. Moving either to the expensive model multiplies a real bill.
- **Usage is recorded in `callAnthropic` and nowhere else.** That is the one
  point every model call passes through, so a new feature cannot spend money
  invisibly. The write is best-effort and never awaited -- the opposite of
  the aggregate-data access log, which is awaited because it doubles as a
  budget. Nothing depends on this counter.

## Population norms

- **`NORM_MIN_COHORT` is 30 and is not the anonymity floor.** Five stops a
  chart identifying somebody; thirty is the minimum for a percentile to mean
  anything. Different questions, do not merge them.
- **Norms are rebuilt wholesale every night, never updated in place.** That
  is what lets an athlete change age band on their birthday with no
  bookkeeping. An incremental update reintroduces exactly the maintenance
  the design removes.
- **A cohort too thin to widen returns nothing.** A percentile from eleven
  people is a different kind of claim, not a weaker one. Every rendering
  carries the sample size, which dimensions were dropped, and the fact that
  Forge's athletes are not a random sample of anything.
- **Nutrition uses norms for description only.** The cohort says what an
  athlete of this description looks like; the published guidance supplies the
  recommendation. Intake norms come from self-reported food logs, so deriving
  a target from them recommends under-fuelling back to a population that is
  already under-fuelling.

## Athlete data leaving the platform

Added 2026-09-07, after an audit found the admin analytics surfaces were
not actually de-identified. These are invariants, not preferences -- if a
change makes one of them false, the change is wrong.

- **Nothing that resolves to a person leaves an analytics surface.** The
  Query Engine used to return `users.id` on the reasoning that a bare id
  isn't identifying; `/api/admin/users/:id` turns exactly that id into a
  name, email and date of birth, so it was. Rows carry a `subjectCode`
  instead: an HMAC under a salt generated fresh per query, stable within
  one result and different across two, mapped nowhere. The tracking report
  shows "Athlete 1", "Athlete 2" for the same reason.
- **Extracts are built from the research mirror, never from live rows.**
  `server/research-mirror.ts` writes consenting athletes into
  `research_subjects` and its two child tables ahead of time, with the
  identifying columns absent rather than stripped on the way out, and
  `queryResearchCohort` in `storage.ts` reads only those. That function is
  a near-duplicate of `queryTrackedCohort` on purpose -- merging them
  behind a flag would put the export path one SELECT away from live
  athlete rows. `users.researchSubjectId` is the one pointer, and it has
  to exist: without it a withdrawal could not remove anyone from the
  mirror. So the honest claim is anonymous at the export boundary,
  pseudonymous inside Forge, and the PDF says exactly that.
- **The admin side is anonymous; the coach side is not.** A coach sees
  their own athletes by name because that is what coaching is. Everything
  on an admin analytics surface, and everything that leaves, is group
  numbers over the mirror. Do not "improve" an admin screen by resolving a
  code back to a person.
- **Two suppression floors, deliberately different.** 5 inside Forge
  (`PLATFORM_TRENDS_MIN_COHORT`, `QUERY_ENGINE_MIN_COHORT`), 10 in anything
  that leaves (`RESEARCH_EXPORT_MIN_CELL`). Five is reasonable for an
  operator looking at their own platform; it is thin for a document leaving
  the organisation, where a reader may hold outside knowledge that narrows
  a group further. Don't "tidy" these into one constant.
- **Research consent is opt-IN and separate from `trackingOptOut`.** Those
  answer different questions: one governs collection for the athlete's own
  coaching, the other governs inclusion in an extract prepared for an
  outside party. A minor's answer comes from a guardian, relayed by a coach
  who must name who they are relaying from. Withdrawal writes its own dated
  consent record.
- **The aggregate-data access log write is awaited on purpose.** It used to
  be fire-and-forget with a comment saying an audit write must never make a
  query fail. It is now also the query budget counter, and a budget a
  failed insert can bypass is not a budget. A query that cannot be logged
  does not run. The comment in `storage.ts` says so; don't revert it back
  on the strength of the older reasoning.
- **The query budget exists for differencing, not for load.** 50 per admin
  per rolling 24 hours. Suppression only ever sees one query at a time, so
  a sequence of overlapping queries can still isolate an individual by
  subtraction. The number is a judgement call, not a derivation.
- **Purging a video never touches its metrics.** Velocity, ROM, jump
  height, bar path, skeleton frames, trust scores and the PR flag all
  survive; only the file and two video-specific flags are cleared. That is
  what makes the retention policy defensible AND keeps the research data
  intact. Both properties depend on it.

## Hydrate-in-an-effect, save-the-whole-state

A shape that turned up FOUR times in one audit, in four different files, with
two different symptoms. Worth recognising on sight rather than rediscovering.

```
const [content, setContent] = useState("");        // or [], or a DEFAULT_ constant
const { data } = useQuery(...);
useEffect(() => { if (data && !hydrated) { setContent(data.content); ... } }, [data]);
// ...and a Save that PUTs the whole of that state back.
```

**On a failed read the effect never runs**, so the state keeps its empty initial
value, and then one of two things happens:

- **The destructive one.** The editor renders anyway, showing empty, and Save
  writes that emptiness over the real record. `manage-roster-groups-dialog`
  (a rename would PATCH the default Group A/B/C over the coach's real groups),
  `SignupAgreementEditor` and `LegalDocEditor` (an empty box over the live
  signup agreement or a legal document), `academy-track-builder` (Save
  deletes every lesson and quiz question in the track). Nothing is corrupted
  here -- a whole record is REPLACED, which no field-level validation catches.
- **The invisible one.** The page guards on `isLoading || !hydrated`, and
  `hydrated` never becomes true, so it spins forever. `program-builder`,
  `skill-program-builder`, `class-builder`, and the compliance snapshot on
  `admin/documents`. A spinner that never resolves reads as a slow page rather
  than a broken one, so nobody retries it and nobody reports it.

The fix is the same either way: give the query `isError` and render
`<ReadFailed>` BEFORE the editor or the spinner. The editor does not open until
the read lands.

**There is no scan for this one, deliberately.** grep cannot separate "an effect
that copies query data into state which is later saved wholesale" from any file
that merely contains a read, an effect and a write -- an attempt matched thirty
files, most of them fine. A ratchet with thirty false positives is worse than
none, because people stop reading it. This section is the substitute; if
somebody finds a reliable way to detect the shape, a scan beats a paragraph.

## Every legal document ALREADY EXISTS. Nothing needs writing.

Written down after an hour was spent generating a second EULA in Rocket Lawyer
for a document Forge has had since 2026-09-16, live at /eula. The cause was a
list headed "four documents under review", which meant "these need a lawyer's
eyes" and read as "these need producing". Do not repeat that: when asked what
legal work is left, say the state of each document before naming any task.

**Eight documents, all with usable text, none carrying draft language**
(`server/seed-data/documents-are-not-drafts.test.ts` enforces the last part). **EVERY ONE OF
THEM WAS BUILT THROUGH ROCKET LAWYER WITH FORGE'S ATTORNEY THERE.** Scott, 2026-10-01: "all of
those were built on rocket lawyer, label them as such." Some started from a Rocket Lawyer
template and were modified by the attorney (the Service Agreement, the AI Terms, the Privacy
Policy), some the attorney wrote because no template fit (the Terms of Use, the research
consent, the Assumption of Risk, the biometric consent); the file headers record which. The
distinction is history, not standing: the attorney is Rocket Lawyer's, every text is theirs,
and a question about any of them goes back to that attorney through Rocket Lawyer.

| Document | Where | Built on Rocket Lawyer |
|---|---|---|
| Privacy Policy | `legal-documents-draft.ts` | Yes, attorney-reviewed |
| Notice to Parent or Guardian | `legal-documents-draft.ts` | Yes, attorney-reviewed |
| EULA | `legal-documents-draft.ts` | Yes, attorney-reviewed |
| Terms of Use (signup AND /terms) | `signup-agreement.ts` | Yes, attorney's rewrite |
| Video and Biometric Consent | `biometric-release.ts` | Yes, built with the attorney |
| Assumption of Risk | `assumption-of-risk.ts` | Yes, attorney's opinion on the text |
| AI Terms of Use | `ai-terms-of-use-draft.ts` | Yes, template modified by the attorney |
| Research consent | `shared/research-consent.ts` | Yes, attorney's rewrite |
| Institutional Service Agreement | `shared/institutional-service-agreement.ts` | Yes, drafted with the attorney |

The Institutional Service Agreement is the ninth document here and was always on Rocket
Lawyer; it is listed with the eight because the question "which documents are the lawyer's"
has one answer, and a list that leaves one out invites a second EULA being generated for it.

The `_DRAFT` suffixes are historical variable names, not banners. The remaining
`DRAFT --` strings in the repo are the `from` side of LIVE_DOCUMENT_PATCHES,
which strip that language out of documents an older installation stored; they
have to stay.

There used to be nine. Scott merged the two Terms on 2026-09-19 ("merge them, just one less
document that gets in the way"): `TERMS_OF_SERVICE_DRAFT` is retired, six of its clauses were
carried into `SIGNUP_AGREEMENT` in its own words, and /terms now serves the document people
actually accept. Do not add a public Terms of Service back.

**Every document is attorney-reviewed as of 2026-09-20, and counsel's answers to the open
questions arrived 2026-10-01** (Scott: "ive gotten counsel answers, the documents are in";
among them, under-13 athletes are accepted, so `ACCEPT_UNDER_13_SIGNUPS` stays unset). Fold
each answer into the clause it changes as a registered version, and move the question out of
`docs/legal-open-questions.md` when it is. Nothing needs writing and nothing is waiting on a
lawyer. The Video and Biometric Consent (built with counsel,
2026-09-17), the Assumption of Risk (counsel's opinion 2026-09-19, question 8), the AI
Terms of Use (lawyer-modified from the Rocket Lawyer draft), the research consent
(counsel's rewrite, live verbatim 2026-09-19, question 9; one word changed to "age" with
counsel's approval 2026-09-20, version 2026-09-20) and the signup Terms of Use (counsel's
rewrite with their five answers folded in, live 2026-09-19, question 10) were reviewed
2026-09-19; the Privacy Policy, the EULA, the Notice to Parent or Guardian and the
Institutional Service Agreement were confirmed reviewed by Scott on 2026-09-20 ("yes the
others are attorney reviewed"). Counsel's second round of answers (2026-10-03, questions 1, 2, 3, 5, 6 and 11) is folded in
verbatim and registered in `shipped-versions.ts`; question 5's mechanism is built the same day: an
under-13 account is held after the guardian claim until a linked guardian's card is charged 50
cents and refunded (`createGuardianVerificationCheckout`, `needs_guardian_verification`),
which is not a sale and does not sit behind `BILLING_LIVE`. The Stripe webhook on Render is
what writes the record, so a Stripe outage holds a child's account, never releases one. Changing any of these is
changing a reviewed document: register a version, never edit in place.
A change to the research consent text re-asks everyone; the deletion-retention gate
recognises the disclosure under the current heading and every prior one
(`PRIOR_DELETION_RETENTION_HEADINGS`), so an earlier yes keeps counting for what it said.

**Do not regenerate a document in Rocket Lawyer to "improve" one of these.** A
generic template is a worse fit, not a better one. The EULA is the proof: the
Rocket Lawyer version licenses "one copy on one computer", forbids multi-user
networks (a roster IS one), offers an archival copy on non-hard-drive media,
refunds "exclusive of shipping and handling", carries NONE of the five
Apple-required clauses, and has an entire-agreement clause broad enough to
argue it supersedes the Terms, the Privacy Policy and the biometric consent.

## Settled questions that keep getting re-litigated

Written down because they have come up more than once and been answered the
same way each time. Re-opening one costs a round trip; if the answer changes,
change it HERE rather than arguing it again from scratch.

- **FERPA and "school records" do not apply.** Raised as a gap at least twice,
  and wrong both times. Forge receives name, gender, age, sport and position --
  the textbook definition of directory information, which is what schools
  disclose about athletes routinely. No GPA, no majors, no transcripts, no
  disciplinary records, nothing out of a student information system. A school
  official addendum or a data-processing agreement is procurement paperwork a
  particular school may hand Forge; it is not a document to write in advance.
  Scott, 2026-09-17: "why would we be handling school records? ... we are not
  getting GPA, we aren't getting majors".
- **Render holds everything.** Postgres on Render is the database and
  `STORAGE_PATH` on Render is where every video and uploaded document lives.
  Stripe sees payment details, Apple sees sign-in. Anthropic receives the text
  of a prompt at the moment of a model call and stores nothing -- it is not
  where the data lives, and saying so to a school would be wrong.
- **Coaches supply athletes, not data about themselves.** What Forge holds for
  a coach is their team and their card. A separate coach acceptable-use
  agreement is not needed. The one real edge: a coach uploads OTHER people's
  documents (`medical_clearance`, `emergency_authorization` are minors'
  records), so the warranty that they had the right to upload it belongs in the
  upload flow, not in a new agreement.
- **No child medical consent form and no emergency contact field.** Forge is
  never present at a session, so a treatment authorization has no recipient,
  and an emergency contact is a third party's personal data with no operational
  path. The coach knows who to call. Asked and answered, 2026-09-06.
- **BILLING IS LIVE AS OF 2026-10-11. THE BETA IS OVER.** Scott: "Set all billing as live,
  everything true, the beta is over." This entry used to say payments stay off through beta (Scott,
  2026-09-17 and 2026-09-19) while the Terms described the paid plans for launch; the Terms were
  right and the launch position is now the only position. What was done, all in one hour: on
  Render, `BILLING_LIVE=true` (the card rail), `BILLING_ENFORCEMENT_ENABLED=true` (a tier
  restricts), `APPLE_IAP_ENVIRONMENT=production` (`APPLE_APP_APPLE_ID` was already set), and
  `PAYWALLS_DISABLED` UNSET -- and taken out of `render.yaml`, where it had been pinned to
  "true" as a blueprint value that a sync would have re-applied. In the code, `isBetaAccount`
  defaults FALSE (schema and `ALTER COLUMN ... SET DEFAULT`) and every existing row was flipped
  ONCE behind the `beta_ended_2026_10_11` marker in `applied_backfills`, so the admin billing
  panel's "Beta account" tick still comps one account deliberately and is never undone by a
  deploy (proven on a throwaway database: flipped once, a re-ticked row survives a second run, a
  new row defaults false). And every sentence that told a reader Forge was in beta or that nothing
  was charged is gone -- `BETA_NOT_CHARGING_NOTICE` and its three public surfaces, plus six
  in-app sentences the old test never knew about; `shared/the-beta-is-over.test.ts` scans pages,
  components and shared for the phrases so none returns. **What this means for the accounts that
  exist:** the seven beta people (three coaches with no tier, four Free Agents with no tier) are
  no longer comped; a coach with no tier has an athlete cap of zero (the roster they have stays,
  new joins are refused until a plan is bought on the web) and a Free Agent with no tier has
  logging and the library and buys the camera, skills and AI in the app. **NOT touched, each its
  own decision:** `PUBLIC_SIGNUPS_OPEN` is still `false` and is HELD by Scott until the app is live
  in the store (2026-10-11: "Don't open public signups yet, the app isn't live, I won't want Apple
  getting pissed"; the hold lasts until he lifts it) and `GOOGLE_PLAY_BILLING_LIVE` is still unset (Android is parked). The Stripe keys
  on Render are whatever Scott put there; a TEST-mode key with `BILLING_LIVE` on charges fake
  cards, a LIVE-mode key charges real ones, and only the dashboard says which.

## What deletion keeps, and what it does not

**BUILT, 2026-09-17, commit `90f925e`.** This section used to say "not yet done" and
stayed that way after the work landed, which cost a session on 2026-09-19 that set
out to build it again. State of the code, so nobody re-derives it:

- `deleteOwnAccount` is still a total wipe of the `users` row and everything that
  cascades from it. What changed is one call before the delete:
  `retainSubjectAfterDeletion` in `server/research-mirror.ts` marks the athlete's
  `research_subjects` row `retainedAfterDeletion = true` when ALL of: they are in the
  mirror (`researchSubjectId` set), `trackingOptOut` is false, `researchDataConsent`
  is true, and the research-consent text they actually signed (snapshotted in
  `consent_records.documentText`) carries the `IF YOU DELETE YOUR ACCOUNT` section.
  Anyone who consented under the older text is NOT retained retroactively.
- The nightly sweep selects only `retainedAfterDeletion = false` rows when deriving
  orphans, so a retained subject can never be reaped or re-linked. There is no FK
  from `research_subjects` to `users`; the only pointer is `users.researchSubjectId`,
  which dies with the user.
- `shared/research-consent.ts` says it in the text: the scrubbed record survives
  deletion because consent was given as an account holder; withdraw FIRST, then
  delete, to leave nothing. `shared/research-consent-disclosure.test.ts` pins the
  heading; `server/research-retention-on-delete.itest.ts` proves every branch.
- Extract denominators report `formerAthletes` separately so a cohort never reads
  "12 of 8" against the live-row count.

**Two flags, and the mirror requires BOTH.** `trackingOptOut` is collection for
the athlete's own coaching; `researchDataConsent` is opt-IN inclusion in the mirror.
"Didn't opt out" and "consented to research" are different populations. Any plan
that says "keep the non-opted-out athletes' data" means widening mirror membership,
which is a consent question, not a deletion change.
- **THE APP TOLD A HINGE TO BREAK PARALLEL** (2026-10-08). Scott, on a Romanian Deadlift filmed
  135lb x 5: "For the deadlift, knees only reached -148? What's that number, and where did it come
  from?" It was **148 DEGREES**, not -148 -- the dash was the app's own `~`. The number is the
  interior hip-knee-ankle angle at the deepest point of the set, the 5th percentile across every
  tracked frame (`frameKneeAngles` -> `percentile(kneeAngles, 0.05)`); it cannot go negative,
  `worldAngleAtVertex` is an `acos`.
  **The sentence beside it is the bug.** "Aim to break parallel" is squat coaching, and the RDL's
  own library instruction reads "Soft knees, push hips back". 148 degrees IS a correct RDL, and an
  athlete who followed that cue would turn a hinge into a bad squat. `LOWER_BODY_MOVEMENT_TYPES`
  (`{Squat, Hinge, Lunge}`) answers "are the legs doing work here" -- right for the ROI landmarker
  and for the faults that describe the legs, wrong for the two faults whose WORDS assume a squat.
  `SQUAT_PATTERN_MOVEMENT_TYPES` (`{Squat, Lunge}`) gates `shallow_depth` and its twin
  `forward_lean` ("excessive forward lean at the bottom" -- on a hinge, a folded torso IS the rep).
  Knee valgus, pelvic drop and heel rise describe something real on a deadlift and KEEP the wider
  gate; taking them too would be a refusal nobody asked for. A RULE, not a fitted number, so it is
  shared and `FITTED_OVERRIDES` stays empty. **Third instance of one error class in four days**
  (the RDL's height ruler 10-05, the shoulder press's seated label 10-06) and the first where what
  was wrong was a SENTENCE rather than a ruler.
  **AND THE NUMBER HE ASKED ABOUT HAD NEVER REACHED AN EXPORT**, which is why it had to be
  reconstructed from the code: `faultEvidence` carried `bar_path_drift` and `bar_tilt` and nothing
  else. All five lower-body faults now note what they read and what they were judged against,
  firing or not, with `suppressedBecause: "movement_is_a_hinge"` on a held sentence. Records and
  gates nothing (Rule #1). `a-hinge-is-not-a-shallow-squat.test.ts`, mutation-tested both ways.
  Known gap, recorded not filled: only `av-bar-tracker-dialog.tsx` passes an evidence array.
  **`forward_lean` did not fire on this take and that is NOT a reason to leave it** -- it stayed
  quiet only because `measuredPosture.torsoFromVerticalDeg` read **7.13** on a hinge over 436
  frames, where an RDL should approach 90. A second measurement problem is not a gate. That 7.13
  is open and is the next thing to read on a hinge.
  **The same session is the refit case 2026-10-05 asked for, and NOTHING was refitted.** Back Squat
  ROM -6.9% / mean -12.0% / peak +1.6%; RDL ROM **-3.7%** (the hinge fix holding, no height ruler
  in its candidate list); Box Jump 67.2cm onto a 24in box, the first one in range. On the squat the
  `height` ruler carries **66.7%** of the blend and reads **-15.8%** against the scale the sensor
  requires, while `body_3d` (+4.7%) and `depth` (+8.0%) bracket it -- but 10-06 measured
  `shoulder_width` as the LEAST biased voter and this take puts it at +15.7%, so one standing take
  is not a fit. **And the RDL's peak velocity is unusable**: `trace.repPeaksFlooredToMean: 4`, all
  four reps' instantaneous peak came out BELOW the rep's own mean and was set equal to it (hence
  peak == mean == 0.72 against the OVR's 1.70), beside 4 reps found on a 5-rep set and an eccentric
  reading faster than the concentric -- three signs pointing at the drive window landing on the
  wrong phase for a movement that starts by going DOWN. Named, not fitted.
  See docs/camera-tracking-notes.md, "Three lifts beside OVR, build 639, 2026-10-08".
  Calibration work: uploaded on commit.

## The 2026-10-16 SEO and speed pass, read off the live host

Scott, with 1.0 in App Review and no sensor to film beside: "let's do some search engine
optimization, we did do this before, but let's check again, and then can we try to speed up the
app at all?" Everything below was MEASURED on forgeperformancesystems.com first (curl for
headers and sizes, headless Chromium at 390px for paint timings and the request waterfall, the
Render API for the instance and the database) and fixed second. What the measurements said:

- **The server is idle.** Render Starter in Oregon, one instance, CPU under 1% and memory
  170-280 MB of 512 over the last day. Nothing here is compute; every cost is a round trip, and
  a round trip to Oregon is 250-700 ms from the east coast because NOTHING is edge-cached:
  `cf-cache-status: DYNAMIC` on every response, hashed `/assets/*` included. Render's own
  Cloudflare layer does not cache a web service's responses. **The one lever this repo cannot
  pull is Scott's: put Cloudflare (free plan) in front of the domain** -- nameservers moved from
  GoDaddy, proxy on, SSL "Full (strict)" -- and the immutable assets, fonts and screenshots are
  served from the edge, which takes ~300 ms off every asset for everyone outside Oregon. Render
  documents the setup. Not done; a DNS change is his to make.
- **Every page load was reporting a CSP violation.** The inline theme script in index.html
  (added after the CSP comment that said there were no inline scripts) failed `script-src
  'self'` under the report-only policy, so every visitor POSTed /api/csp-report once per page
  and the server logged a warning per visit. Allowed by its SHA-256 now
  (`server/csp-inline-scripts.ts`); the test DERIVES the hash from client/index.html, so an edit
  to the script -- even its indentation -- fails until the constant is updated. **That is the
  rule for the one inline script**: hash, never `'unsafe-inline'`.
- **Fonts, the marketing screenshots and the root icons were `no-cache`** and re-asked for on
  every visit (a conditional request each, a 304 each, a round trip each). A day now, like the
  pose runtimes (`static-cache-policy.ts`).
- **The home page painted nothing for a whole round trip.** `HomeRedirect` drew a full-screen
  spinner until /api/auth/me answered, for a FIRST-TIME visitor -- the one person the marketing
  page is for; first contentful paint measured at 2.5 s with the HTML at 0.6 s. It paints the
  landing page through the check now, on the web, unless `lib/session-hint.ts` says this browser
  has signed in before (set on a signed-in answer, cleared on a signed-out one, so a coach whose
  24 h persisted cache has aged out keeps the spinner and never sees the marketing page flash).
- **THE BODY OF EVERY PUBLIC PAGE WAS `<div id="root"></div>`.** The 2026-10-02 prerender baked
  the head only, by design ("the deliberate cheap 90%"). To Google that is a page rendered later
  in its queue; to Bing, DuckDuckGo, the LLM-backed engines and every link unfurler it was a site
  with titles and no words. `client/src/entry-prerender.tsx` renders the REAL page components
  with react-dom/server (a second Vite build, `vite.prerender.config.ts`, into dist/prerender;
  `scripts/prerender.ts` puts the markup inside the root). Ten routes carry their body: the
  landing, pricing, for-high-schools, for-athletes, camera-validation, the movement index and
  the four movement pages. The legal documents do not and cannot: their text comes from the
  API, where an admin edits it. Three things keep it from being a worse experience than the
  spinner it replaces, each pinned by `public-pages-prerender-their-bodies.test.ts`:
  - **The home page's body goes to `home.html`, served at "/" by `servePrerendered`; index.html
    keeps an empty root.** index.html is what the native app boots from, and a landing page in
    its body would flash inside the app before React sends it to the login screen.
  - **The public pages are EAGER imports now** (+40 kB / +9.4 kB gzipped on the entry; the
    budget in `bundle-budget.test.ts` is raised by exactly that with the reason). A lazy page
    would replace content the visitor is already reading with a Suspense spinner for one more
    round trip. The native app pays those 9 kB for pages it never shows; known, and the reason
    nothing larger goes eager on the same argument.
  - **The first mount holds still** (`lib/prerendered-boot.ts`, read by the router's page
    transition) so the content does not blink out and fade back in; and a browser with the
    session hint gets `html.had-session` from the same inline script, under which index.css
    hides the prerendered markup until React mounts -- that person is on their way to a
    dashboard.
  React mounts with `createRoot().render()`, not `hydrateRoot`: the markup is replaced, not
  hydrated, which costs nothing visible (identical output) and avoids every hydration mismatch
  the providers would produce. Verified on the built dist in headless Chromium: with JavaScript
  off, every prerendered route carries its H1 and 1,100-4,900 characters of text and /terms
  carries none; with it on, React mounts over all of them with no console error and no spinner.
- **THE PRODUCTION DATABASE IS 61% FULL WITH NO USERS.** Off the Render metrics API: forge-db
  (basic_1gb, Postgres 18, Oregon, point-in-time recovery available from 2026-10-08) holds
  623 MB of a 1,020 MB disk, and nothing in Forge could say what. `server/database-size-job.ts`
  logs one line at every boot and daily at 08:00 UTC -- total size and the twelve largest tables
  by `pg_total_relation_size` with row estimates, sizes only, never a value -- so the next
  deploy's log answers it. Read that line before anything else: if it is the skeleton traces, the
  retention sweep needs a row cap; if it is the knowledge library, the plan goes up. A full disk
  stops every write on the platform at once.
  **ANSWERED ON THE FIRST BOOT (2026-10-16 20:02 UTC):** `Database size: 488.6 MB total;
  workout_set_entries 450.5 MB (~17,643 rows); knowledge_passages 13.1 MB; everything else under
  1 MB.` One table is 92% of the database, and it is the one that carries `skeleton_frames`, the
  per-capture skeleton trace that the build-620 console measured at ~10 MB a set. The 134 MB
  between that total and Render's 623 MB of disk is WAL and dead tuples, which is ordinary.
  **The video retention sweep never touches this column** -- "purging a video never touches its
  metrics" is the standing rule and the skeleton frames are among what survives -- so the table
  grows by the trace of every filmed set, forever, and never shrinks. At ~10 MB a take, the
  remaining ~400 MB of the 1 GB disk is roughly forty more filmed sets, which is a calibration
  week. **Two moves, Scott's call, not made:** the cheap one is the next Render disk size
  (basic_4gb); the right one is to keep a capture's trace where its video is kept -- a file under
  `STORAGE_PATH`, with the row holding its path -- which is the shape `pending-log-files.ts`
  already uses on the phone for the same object and the same reason. The research mirror, the
  replay harness and the admin tracking report read the column, so that is a migration with
  readers to move, not an evening.
  **DONE THE SAME NIGHT, SERVER-SIDE, ON SCOTT'S "PUSH NOW"** (a server deploy cannot touch the
  binary Apple is reviewing). `server/set-trace-files.ts`: a new capture's frames go to
  `UPLOADS_ROOT/set-traces/<athleteId>/<logId>-<exerciseKey>-<set>-<random>.json`, the row carries
  the `/uploads/...` path in the new `skeleton_frames_path` column and `skeleton_frames` null.
  The three rules the inline column had (an omitted key carries the prior forward, an explicit
  null clears, no consent on file means nothing new lands) are kept exactly -- "forward" is now
  the PATH, a string, where it used to be ten megabytes re-inserted on every save of the day. A
  retake writes a new file and deletes the old after the commit; a rollback deletes what it
  wrote; the ledger (`uploaded_files`) is told about each. `set-traces` is in `GATED_UPLOAD_DIRS`
  and nothing ever signs or fetches one: both readers (`getSetClipFramesForAthlete`, the replay
  export) open the file on the server and answer the same frames as before, and the clip list
  counts either column. Account deletion removes the athlete's directory. The retention sweep
  is untouched: a trace is a metric and lives as long as its row.
  **`server/set-trace-offload-job.ts` moves the old rows**, five at a time for a minute at boot
  and daily at 07:00 UTC, each nulled by an UPDATE guarded on the column still being non-null,
  and runs a plain `VACUUM (ANALYZE)` after a batch that moved anything. The Render disk-usage
  number does NOT fall after it -- the space is reusable, not returned; that needs a `VACUUM FULL
  workout_set_entries` in a quiet hour, by hand, which takes an exclusive lock on the busiest
  table in the app and is why the job never runs it. Read `[job:set-trace-offload]` in the log:
  "moved N ... M still in the table" until M is 0.
  **AND THE DISK NUMBER DID NOT FALL, SO RENDER MAILED "NEARING ITS STORAGE LIMIT" ON 2026-10-23.**
  The offload finished on the 16th ("0 still in the table" every run since); the table still
  measured 447 MB for ~114 live rows, all of it dead space a plain VACUUM frees for reuse and
  never hands back. Render's metric read 0.64 GB of 1.02 GB with a 0.79 GB peak when the mail
  went out, so there was no outage coming, only a number that would never go down.
  `server/set-entries-vacuum-full.ts` is the by-hand step made automatic, under the conditions
  that made it safe: boot only, under the job lock, behind the dated marker
  `vacuum_full_set_entries_2026_10_24`, and ONLY when no row still holds frames inline and the
  live rows are estimated under 50 MB (a rewrite of 114 rows is seconds, at boot, with nobody
  talking to the table; a big live table goes back to being a quiet-hour job and the log says
  so). A skip writes NO marker so the next boot tries again; the marker goes on AFTER the vacuum.
  Log line to look for: `[job:set-entries-vacuum-full] vacuumed: workout_set_entries 447.x MB
  -> ~1 MB`. Unit test drives the four branches on a fake db; the itest runs the real
  `VACUUM (FULL, ANALYZE)` through the pool. Server-side: ships on Render, no build.
  **One vitest lesson from writing it: `beforeEach(() => mock.mockReset())` returns the mock,
  and vitest calls a hook's returned FUNCTION as its cleanup** -- so the runner itself invoked
  the fake with no arguments and every case read as a bug in the code under test. Braces. `skeleton-frames-live-on-disk.itest.ts` (8
  cases on real Postgres and a real disk: the write, the carry-forward with an untouched file,
  the retake, the null, no consent, both readers plus the clip list, the offload and its second
  idempotent run, the account deletion) and the `.test.ts` scan beside it. Sixteen neighbouring
  itests (90 cases) green on the same database.

  **AND THE OFFLOAD JOB MOVED ZERO ROWS FOR A WEEK, BECAUSE ALL 1,213 WERE ORPHANS. CLEARED
  2026-10-22 ON SCOTT'S "DO IT ALL", AND IT WAS NOT A SPACE SAVING.** Off the log the job itself
  started printing: `1213 rows hold frames but none joined to a day ... the table has 0 foreign
  keys, 19797 sets in all, 19683 with no entry`. The offload cannot move a row whose entry is
  gone -- it resolves the athlete id through the day to name the file -- so it reported `moved 0`
  every boot while 451 MB of a 489 MB database sat in that one column.
  **THE ROWS BELONG TO ACCOUNTS THAT WERE DELETED, AND THE CASCADE THAT SHOULD HAVE TAKEN THEM
  HAS NEVER EXISTED ON PRODUCTION.** `shared/schema.ts` declares `logEntryId` with
  `onDelete: "cascade"`; the live table had ZERO foreign keys. `server/check-schema-drift.ts` had
  already written down why: the reconciler is additive-only, `CREATE TABLE IF NOT EXISTS` is a
  no-op against an existing table, so a `REFERENCES` inside one of those blocks only ever reached
  databases where the table did not yet exist -- and production is the one database that is never
  fresh. The set ids reference entries 2..6595 while entries only exist from 6229, so everything
  below is residue of the accounts retired 2026-10-11. **A deleted account's skeleton trace is the
  one leftover this repo's deletion promise does not allow** (Scott that day: "purge every inch of
  data"), so this is a deletion finishing, not a disk tidy.
  `server/orphan-set-rows-cleanup.ts` does both halves in ONE order and that order is the whole
  design: the orphans go first, the cascade goes on second, and **the cascade is attempted only
  once the orphan count is zero** -- the guard `check-schema-drift.ts` demands in words ("adding a
  cascade to a table that has accumulated orphans will either fail outright or start deleting rows
  that survived precisely because the constraint was missing"). It is a JOB rather than SQL in the
  reconciler because two of the columns are FILES (`skeleton_frames_path`, `form_check_video_url`)
  and SQL cannot unlink one; a row removed with its path on disk trades a database orphan for a
  filesystem orphan plus an `uploaded_files` row pointing at nothing.
  **`cleanupOrphanedVideoRows` IS WHY THERE WERE 1,213 AND NOT 1,078.** That method found this
  exact class in 2026-08, nulled the video columns, kept the rows and never added the constraint
  -- and `check-schema-drift.ts` names the episode as the mistake not to repeat. A cleanup without
  the constraint comes back.
  **RAN ON PRODUCTION 2026-10-23 00:19 UTC:** `cleaned: 19683 orphan set rows deleted (19683
  found, 1224 held skeleton frames, 11 files removed); 0 remain; foreign key ADDED.` The Render
  disk number does NOT fall from this -- the space is reusable, not returned; that still wants a
  `VACUUM FULL workout_set_entries` by hand in a quiet hour.
  Ten itest cases on real Postgres, each **dropping the cascade first** because the test database
  HAS it -- the same asymmetry that hid this for months. The guard case needed a TRIGGER to reach
  at all (an orphan re-inserted as the last one is removed, which is the real race), and without
  that case nothing noticed when the guard was taken out. Five mutations, each caught by the right
  case.

  **AND THE DRIFT CHECK HAD NEVER ONCE RUN AGAINST PRODUCTION, WHICH IS WHY NONE OF THIS WAS
  VISIBLE.** `npm run db:check-drift` is wired into CI's "Check for foreign-key drift" step, and
  CI runs it against a database the same job created minutes earlier, where every constraint was
  written by the `CREATE TABLE` that made the table. **It passes trivially there, every time.**
  `server/fk-drift-job.ts` runs the same comparison at every boot and daily and **repairs
  nothing** -- a boot job IS a build step, which is exactly what that file says must not decide
  this. First run, 2026-10-23: **4 of 225 declared keys missing** -- the `workout_set_entries` one
  above, plus THREE on `assignment_correctives` (`assignment_id`, `program_day_id`, `exercise_id`)
  that no audit had ever looked at. It also counts what each missing key WOULD take with it, per
  key, because "missing" alone does not separate a one-line migration from a 19,683-row deletion;
  a count that cannot be taken reads "could not count" and never zero.
  **ONE BUG FOUND IN WRITING IT THAT WOULD HAVE CRASH-LOOPED THE DEPLOY**, and it is the reason
  for the three-file split: the job first imported `check-schema-drift.ts` to reuse its
  comparison, and that file is a CLI -- `main()` at module scope, `process.exit(1)` on drift. The
  server importing it would have connected, compared and killed the process on any database with
  drift, and **production has drift, which is the entire reason the report exists.** Caught as an
  unhandled "process.exit unexpectedly called with 1" in the unit run. The logic is its own
  side-effect-free module now (`server/foreign-key-drift.ts`), the CLI keeps its exit code, and a
  test forbids `process.exit`, a top-level `main()` and any path from the server to the CLI.
  **THE GENERAL RULE: NOTHING THE SERVER IMPORTS MAY EXIT THE PROCESS**, and `reconcile-schema.ts`
  and `seed.ts` are the other two files in this repo with a bare top-level `main()`.
- **Recorded, not changed:** the sitemap's `lastmod` is the commit date (fine); the HTML ships
  ~2.5 KB of its own comments, which brotli makes nearly free; `/api/auth/me` and the two
  Capacitor web-plugin chunks are the only requests between the entry and the first React paint.
- **Could not be checked from this sandbox:** the domain's mail authentication (SPF, DKIM,
  DMARC) -- DNS is refused by the environment's network policy. The Resend dashboard's domain
  page says whether the records are verified; if they are not, every email to a parent is a
  spam-folder candidate. Scott's to read.

## FORGE STUDIO: THE ART MOD, 2026-10-24

Scott: "lets just add pure art to you, such as smoothing out the body map, upgrading your
capability to draw and smooth and render" / "build them all in order". It is a Claude Code mod
(a plugin of function hooks) checked into the repo at `.claude/skills/forge-studio/`, so every
session on Forge -- this one and the Opus one -- loads the same tools. Nothing in it reaches the
app: no build, no Render deploy.

- **`/studio`** opens a pane beside the chat showing the current render with a strip of earlier
  versions and three buttons: **Approve** (recorded on the version, and Claude is told to treat
  it as the keeper), **Redo** (fills the prompt with "another pass on ...", Scott finishes the
  sentence) and **Compare** (the previous version beside the current one).
- **`/tune knob value [knob value ...]`** reruns the body-map FINISH stage with those knobs,
  shows the result in the pane and asks Claude to republish the review artifact
  (https://claude.ai/artifact/547k9BLoUmuYF12LvyA3dM is in `register.tsx` as `ARTIFACT`).
  `/tune list` prints the fourteen knobs with defaults; `/tune reset` goes back to them.
- **Tools Claude calls:** `render` (the pipeline, any stage, with knobs), `show` (any image file
  into the pane), `cloudinary_enhance` (improve / upscale / enhance / background_removal through
  Cloudinary; needs `CLOUDINARY_URL` as a secret and `api.cloudinary.com` + `res.cloudinary.com`
  on the network policy, neither set yet -- the tool says so and exits 2 without them).
- **`tools/body-map/`** is the pipeline that produced the body-map artifact, moved out of the
  session scratchpad so it survives the container: `pipeline.py --work DIR --stage all|hd|preview
  --set knob=value` runs extract -> components -> assign -> cleanup -> face -> hd -> preview and
  prints one `RESULT {json}` line; the four source renders are in `source/`; the artifact page
  in `page/`. A full run is ~75 s here; `hd` alone is the fast path `/tune` takes. Renders land
  in `.studio/` at the repo root, git-ignored.
- **Loading:** a project plugin in `.claude/skills/` loads with the session; this session also
  symlinked it into its mods folder. `claude plugin validate` and `claude plugin test` both
  pass (two tests, four surfaces); the hooks module type-checks against the 2.1.310 API with
  the tsconfig recipe in the types file header. Two things that cost a round each: an `atom`
  ref's plugin and key must be STRING LITERALS (the scan reads them), and a tool hook's answer
  is `{ result, text }` or `{ isError: true, result, text }`, never `{ text, isError }`.
- **THE BODY MAP IS WIRED INTO THE APP AS OF 2026-11-10** (Scott: "upload the body map we're good
  where its at"). `client/src/components/body-map.tsx` draws the artifact's own tiles from
  `client/public/body-map/` on a canvas, with `client/src/lib/body-map-manifest.json` as the group
  index, behind the same props the SVG had, so the picker, the strength profile and the Muscle
  Load Map changed no call site. The head is the real Z-Anatomy head musculature
  (`tools/body-map/head_render.py`) and carries NO muscle group, so nothing taps or scores on a
  face (`body-map-regions.test.ts` reads the label maps). Female/Male is the VIEWER's choice kept
  in this browser, never `users.gender`. The CC BY-SA credit is drawn on every figure large
  enough to hold it. **To change the figure, re-run `tools/body-map/pipeline.py --stage
  realistic`, republish the artifact, and copy `site/img3d`, `site/lab3d` and
  `site/manifest3d.json` over the app's copies** -- the app reads files, not the artifact.

## The 2026-11-30 audit of video review, compare and photo imports (about 50 findings, fixed)

Scott: "fix everything they find". Five commits on main (`854a9140`, `82d42e21`, `b9a753b4`,
`1b632e3f`, `dd0b7838`); tests named `*-2026-11-30.*` and `review-files-are-cleaned-up.itest.ts`.
- **Photo imports** are AI readings of a PHOTO (no CSV parsing). `readPhotoRows` (storage.ts) keeps a
  row when one cell is misread and names rows it could not read (`unreadable`, drawn by
  `PhotoImportUnreadRows`). `PHOTO_IMPORT_MAX_TOKENS` is 8,192 (2,048 cut a 20+ row sheet off and the
  whole reading was discarded). A blank box is never a write: `applyTestingDayRow` writes only the
  numbers present, and a sheet dated before today goes into `testing_results` on its day and becomes
  the current numbers only when nothing newer is on record. Weigh-ins, injuries and device printouts
  photographed twice are stored once (`alreadyOnFile`). Player-intake blanks are stored as null, the
  batch is one transaction, the same sheet returns the same claim codes, and the claim prefers a
  non-empty value (`||`, not `??`).
- **`video_reviews.purged_at` had no writer.** `stampReviewsWhoseClipIsGone` marks a review whose clip
  is stamped deleted in `uploaded_files`; both nightly jobs and a withdrawal call it.
  `deleteUserRecord` removes voice-overs, audio cues, review-only uploads, the coach's reference
  clips and export files; a revoked export deletes its file.
- **A day re-save re-creates set rows**, so anything keyed on a set id must be carried across
  (`priorRequestsByKey` in `submitWorkoutLog` does it for review asks). A saved review does NOT store
  a usable set id for this reason, so its player draws no skeleton: that needs a lookup by clip path
  and is not built.
- **Review access follows the current roster** (`coachStillReachesReviewAthlete`); a self-review is
  sent to the coach the athlete has now; a coach or admin may self-review their own lifts.
- **Clients:** Retake opens the tracker on a tracked exercise; `VideoAnalysisDialog` takes `framesUrl`
  and fetches the saved skeleton; `FormVideoRecorderDialog uploadNow` for a clip with nowhere to be
  attached later; a review saved in Overlay stores opacity as 0 to 1 and replays overlaid; the
  Reference tab lists and uploads to the staff library; live share links can be withdrawn.
- **Left alone, with the reason:** the events save is still whole-log last-write-wins (two editors
  on one review is rare and needs a merge design); trim in Overlay mode and trim against the link
  are unchanged (a design question, not a bug with one right answer); a narrowed assistant's
  claimed athlete joins their FIRST team (a waiting slot has no team column yet).
- None of the client changes was watched in a browser or on a phone.

## The rest timer, 2026-11-30

Scott: "doesn't stay when i lock my phone, doesn't give me a notification when it goes off".
- The countdown is the time left until a fixed end (`secondsLeft` in `rest-timer.tsx`), re-read on
  `visibilitychange`; it used to take a second off per tick and froze while the phone was locked.
- The alert is the PHONE'S OWN notification (`client/src/lib/rest-timer-notification.ts`,
  `@capacitor/local-notifications`, scheduled at the start of the rest, fixed id, no server and no
  signal needed). Only when the phone will not schedule it (web, notifications not allowed, an
  older build) does the server push stand in. The app takes the phone's alert back in the last
  second when it is on screen, so the in-app ring and the notification do not both go off.
- The two server routes (`/api/athlete/rest-timer/schedule-push`, `cancel-push`) admit athlete,
  coach and admin; they were athlete-only, so an admin or coach logging their own training got a
  403 nobody read. The server push is still held in memory and is lost on a restart.
- Not checked on a phone. First rest on a phone that has never been asked shows iOS's
  notification permission prompt.

## The top-twenty list, 2026-10-15: what Scott decided and what shipped

Scott handed over a table of the twenty biggest consumer fitness apps (Hevy, Fitbod, Strong,
MyFitnessPal, Cronometer, Caliber, Ladder, RP, Fitness+, NTC, Peloton, Future, JEFIT, Freeletics,
FitOn, Centr, SmartGym, Down Dog, pliability, Garmin Connect) and asked how Forge matches up.
None of them is what Forge is -- a coach-and-roster platform with a Free Agent lane -- and the
real competitors (TeamBuildr, TrainHeroic, Bridge, Volt) were not on it. The fifteen-item read-out
and his answer to each, so none is re-opened:

- **Watch app: not now.** Asked whether people actually log from a watch -- a minority do; the
  wrist's real uses are the rest timer and live heart rate, and the athletes here are teenagers
  logging on phones in a weight room. Apple Health is already read after the fact.
- **Android: parked** (no device; "I'm not going to blind launch it"). Still built, still untested.
- **Exercise demo media: in progress.** Mobility and warm-up content comes AFTER the video library,
  maybe as a class or as something the AI learns to program; flagged, not built.
- **AUTOREGULATION IS FOR FREE AGENTS ONLY, SHIPPED.** Scott: "lets have it auto regulate for the
  free agent classes, not the athletes as they are controlled by the coach."
  `shared/autoregulation.ts`: today's readiness (the check-in's 0-100 score) overlaid on the lift's
  last RPE -- red 10% off, yellow 5% off, green plus 2.5% after an easy session, repeat after a
  hard one, 5% off after a 10, nothing without a check-in. Attached per exercise in
  `getWorkoutDayDetail` ONLY when `getCoachesForAthlete` is empty, and drawn on the workout card
  as a sentence with a Use button beside the existing last-session suggestion. It never rewrites
  the prescription; `autoregulation-is-for-free-agents-only.itest.ts` proves the same athlete gets
  nothing the moment a coach_athletes row exists. No camera number is read.
- **No free tier.** "I don't need it free to start, we will be offering limited coupon codes at
  launch and other holiday things." **AND NOTHING ACCEPTED A CODE**, which is fixed:
  `allow_promotion_codes: true` on the five sale checkouts (never the guardian's 50-cent card
  check), and on iOS a "Have a code?" button on the upgrade screen that opens Apple's own offer
  code sheet (`redeemOfferCode` in `AppleIapPlugin.swift`, iOS 16+). The code is never seen by
  Forge; the transaction it produces comes back through the existing watcher and is verified like
  a purchase. **Still Scott's: create the offer codes per subscription in App Store Connect and the
  promotion codes in Stripe.** `a-launch-code-can-be-redeemed-on-both-rails.test.ts`.
  **AND THE LAUNCH CODE ITSELF IS FORGE'S OWN, BUILT THE SAME NIGHT** (Scott: "I want 30 days
  free so new users whenever they sign up get 30 days from their original signup date, if they
  sign up October 17th they have until November 17th, if they sign up the 23rd they have until
  November 23rd and so on"). It is the existing redeem-code machinery (`redeemCodes`, created on
  `/admin/billing`, default now 30 days) generalised from head coaches to every new account, and
  two things in his sentence decide the arithmetic in `shared/promo-trial.ts`: **the anchor is
  the signup, never the day the code is typed** (`promoTrialFor(user.createdAt, trialDays)`; typed
  at signup or a week later it ends on the same date, and typed after the window has closed it
  unlocks nothing and says why), and **"the 17th to the 17th" is a calendar month, not 30 x 24
  hours** -- October has 31 days, so a whole number of thirties runs that many months, same day
  and time, clamped to the month's last day; any other count is literal days. A head coach's
  trial is `users.trialExpiresAt` as before; **a Free Agent's is the `subscriptions` row's
  trialing end**, because that is the one thing `hasAthletePaidForAiAccess` lets a trial decide
  (the camera, skills and AI tiers), and `users.trialExpiresAt` stays the coach's. The code is
  checked BEFORE the account exists (`findRedeemableCode` in the signup handler: a typo, an
  expired or a spent code is a 400 with no account), refused for a staff-joining coach and an
  athlete signing up under a coach's code (the program is their plan), and a paying Free Agent is
  left on their plan. Surfaces: the optional field on `/signup`, the Forge-code box on
  `/athlete/upgrade` (beside the renamed "App Store code" button, which is Apple's sheet and a
  different thing), the coach's existing box in account settings,
  `POST /api/athlete/redeem-code`, and `trialEndsAt` on `/api/athlete/entitlements` so the page
  says "free through". **The code VALUE is never in this public repository**: Scott creates it on
  More -> Billing -> Redeem codes. `a-launch-code-is-thirty-days-from-the-signup.itest.ts` drives
  all of it through the real routes (anchoring the window to the redemption instead turns five of
  its eleven cases red); `shared/promo-trial.test.ts` pins his two examples. Client halves:
  `verify_build`.
  **AND A CODE FOR EXISTING USERS IS A DIFFERENT CODE, SO THE ADMIN PICKS TWO THINGS** (2026-10-16,
  Scott: "one month free for new users would be different than 50% off for existing users, a 4th
  of July sale might be 50% off where a new years/Christmas sale might be one month free for all
  users" / "Obviously they have to type the code in to redeem it, but, gives us the option").
  `shared/promo-codes.ts` is the vocabulary: AUDIENCE `new_accounts` (the window after signup, free
  time counting from the signup) or `everyone` (any account, free time counting from the
  redemption, on top of a trial still running); KIND `free_time` or `percent_off`
  (`percentOff` for `discountMonths`). `server/promo-codes.ts` (`redeemPromoCode`) is the ONE
  place the rules meet, called by signup and both redeem routes; storage keeps the queries
  (`findRedeemableCode`, `hasRedeemedCode`, `recordCodeRedemption`, `extendCoachTrial`,
  `extendFreeAgentTrial`) because it cannot import billing. **The card rail is where "existing
  users" live**: a code is created at Stripe WITH the Forge code (`createStripePromoForCode` --
  a coupon, 100% for a free-time code's months, plus a promotion code of the same name so the
  web checkout accepts it; best-effort, the admin toast says when Stripe was not reached), and a
  redemption on an account Forge bills by card puts the coupon on every live Stripe subscription
  (`liveStripeSubscriptionIdsFor`: the tier or coach plan row plus each active add-on's handle)
  -- NEVER a trialing row over a live plan. A percent-off code on an account with no card plan is
  told to type the same code at checkout and spends no redemption. **A plan billed through the
  App Store is Apple's to discount**: either kind is refused with the App Store sheet named, the
  admin copy says to create the same code as an App Store offer code, and nothing is spent. A
  redemption row is written only when something was given. `promo-codes.test.ts` (server, Stripe
  faked) drives the card branches; the itest drives the database ones (17 cases);
  `shared/promo-codes.test.ts` pins the sentences. Migration: six columns on `redeem_codes`,
  proven on a fresh database and on one that had the table. Client: the admin form's two
  selectors and the toasts carry the server's sentence. `verify_build`.
- **ZERO COMMUNICATION BETWEEN USERS WHO ARE NOT BEING COACHED.** "keep the social layer all the
  way out, we will have underage athletes and i want 0, absolute 0 communication between users
  when they aren't being coached." Already true (the discussion board went 10-11) and now a
  ratchet: `no-athlete-to-athlete-communication.test.ts` discovers every table from the schema and
  every athlete write route from the source; a table named like a message must be an AI
  transcript by SHAPE (a role enum whose values include "assistant", one person, no recipient),
  and no table anywhere may carry two people and a body. The eight `*_messages` tables are all
  person-to-model.
- **Widgets, Live Activity, Siri: asked for recommendations**, given in chat: a Live Activity rest
  timer first (lock screen and Dynamic Island, the one thing used mid-set), a Today widget (next
  session, readiness tap) second, Siri through App Intents last. All three need a WidgetKit
  extension target in the Xcode project fed through an App Group by a small plugin; built by the
  same fastlane lane, verified by `verify_build`, tested only on Scott's phone.
- **Camera calibration: coming, slowly.** Demo clips: in progress. Mobility library: in progress.

## Closing the TeamBuildr gaps, 2026-11-21

Scott, after a comparison with TeamBuildr: "for everything we lose in, how do we upgrade them to
wins?" then "build everything except for the android portion". Five things shipped together:

- **Device data** (`server/device-integrations.ts`, `server/device-adapters.ts`, the coach's
  Devices page, "Device data" on the athlete Testing tab). Hawkin Dynamics and GymAware sync for
  real every 10 minutes from a key the school pastes in (stored encrypted, never sent back).
  VALD, Perch and Catapult are wired and say "awaiting partner access": **Forge has to apply to
  each, and that is Scott's** (VALD: support@vald.com; Perch/Catapult: their customer success).
  OVR, Vitruve and any other device come in by CSV upload with column mapping. Device athletes
  match by email then exact name; the unmatched are listed for the coach, never guessed. Nothing
  is stored for an athlete with tracking off or no biometric consent on file (the camera's gate;
  loosen only on Scott's word). Readings keep the raw payload and derive every number on read.
  **The admin calibration export pairs camera sets with the device's reading of the same set**
  (same athlete, within 20 minutes): a sensor school's every filmed set becomes a calibration
  take with no screenshots. It records only; nothing reads it into a camera number. Counsel
  question 26. Nothing has run against a real Hawkin or GymAware account yet: the first
  connection is the test of the field parsing.
- **Weight-room station and TV board** (`server/weight-room.ts`, `/coach/weight-room`). One
  tablet under the coach's session; athletes tap a first-name tile and log today's sets through
  the same `submitWorkoutLog` and revision rule as the phone (a phone-filmed set is never
  overwritten). Leaving needs the coach's password; it is an app lock, so the setup page points
  at iOS Guided Access for the device. The TV is a revocable, hashed, read-only, team-scoped
  display link with hand-logged boards only and every field named explicitly.
- **Program import** (`server/program-import.ts`, `server/spreadsheet-reader.ts`). .xlsx (read
  by hand, no library), CSV, PDF and photos become a DRAFT in a review dialog; unmatched rows are
  flagged, never mapped silently; the builder's own Save is the only write. **The real model has
  never run on it** (no AI key in the sandbox): the first real whiteboard photo is its test.
- **Coach messaging** (`server/coach-messages.ts`, Messages for coach and athlete, read-only on
  the guardian dashboard). One thread per coach and athlete, only inside a live coaching
  relationship; held and ended threads are read-only; a minor's guardian reads every thread and
  both parties are told; no edit, a "remove" that hides the text from the other party only.
  `no-athlete-to-athlete-communication.test.ts` states the new rule: a two-person message table
  must be keyed on a coach and an athlete and every insert needs a permit only the relationship
  guard mints. Counsel question 25.
- **CSV export** on the coach's report cards and both leaderboards; a file carrying camera
  numbers carries the accuracy caveat on its first line. And **"One app instead of four"** on
  `/for-high-schools`, a list of what a coach's plan does today, naming no competitor.

**ANDROID IS FLAGGED FOR LATER, NOT BUILT.** It needs a phone bought and tested (Scott: "obviously
needs to be purchased and tested"). When one is in hand: run the existing Android shell, Health
Connect, Google Play Billing (`GOOGLE_PLAY_BILLING_LIVE`), and check the four features above on it
-- the station on an Android tablet, the TV link, messaging push, and the program import's photo
path. Until then nothing here is claimed for Android, and the high-schools list says "iPhone".

## Launch-checklist decisions, 2026-10-08 (Scott, working the next ten)

Recorded here because every one of them is a question somebody will otherwise re-open, and two
of them look like bugs to a fresh reader.

- **THE FAST MODEL IS WHATEVER CLAUDE'S FASTEST IS, AND TODAY THAT IS HAIKU 5.5.** Scott: "i
  want the fastest models that claude offers, which is haiku 5.5." The code default is already
  `claude-haiku-5-5`. **The remaining step is NOT in the code**: `ANTHROPIC_FAST_MODEL` is
  `sync: false` in `render.yaml:158`, so a value pinned in the Render dashboard silently wins.
  Clear it or set it to `claude-haiku-5-5`, or the switch does nothing in production and the
  bill stays 7-8x. When a faster model ships, this is a one-line change plus a `RATES` row --
  see the Haiku 5.5 entry for the two properties (`tool_choice` forced, parse-by-type) that
  keep the lane safe.
- **THE COACHES CORNER TRACK QUIZ KEEPS SENDING ITS ANSWER KEY, DELIBERATELY. DO NOT "FIX" IT.**
  Scott, asked directly: "keep it how it is, expand the answer after." `routes.ts` spreads the
  question row so multiple-choice answers keep `isCorrect`, which means a coach can read the key
  in the network tab before answering. That was raised as a finding, put to Scott with the
  recommendation to strip it, and he declined. The reason the key is there is the behaviour he
  wants: `academy-quiz.tsx` opens an answer's explanation on tap AFTER submitting ("Tap a
  multiple-choice answer to see why"), which is self-development material working as intended.
  The athlete class reader is the opposite and stays that way -- it strips the key before it goes
  out, because a class quiz is a coach's view of an athlete. Two libraries, two answers, both
  chosen.
- **FULL PERSONALIZATION IS NOT GOING TO APPLE.** Scott: "we won't be adding to apple, which is
  fine." It stays admin-assigned at $24.99, `COACH_PURCHASABLE_ADD_ON_ORDER` stays
  `["coaches_corner"]`, and the four-step order trap recorded in the add-ons section is now moot
  rather than pending. This is a working state, not an unfinished one.
- **`INSTITUTIONAL_AGREEMENT_SIGNER_NAME` / `_TITLE` stay at the defaults**, "Scott Morrow" and
  "Founder". Confirmed, not assumed.
- **The six newer Forge classes are read and accepted** (Fundamentals, football receiving,
  soccer attacking, volleyball, wrestling, track sprinting). Scott: "done."

**RESOLVED, SAME DAY: COACHES CORNER STAYS ON APPLE, AND IT IS THE ONLY COACH-SIDE APPLE
PRODUCT.** Scott, when the flag below was put to him: "coaches corner is the only thing listed on
apple for the coaches side." Correct, and verifiable in one line --
`COACH_PURCHASABLE_ADD_ON_ORDER` in `shared/billing-tiers.ts` is `["coaches_corner"]`, and every
checkout enum, `missingPriceEnvVars()` and the Apple product map derive from it rather than
naming ids. So "everything paid for by coaches will be through the website" was about what is NOT
being ADDED to Apple (Full Personalization) and about the coach plan, which was always web-only.
Nothing changes. Do not re-raise this as a contradiction.

What was flagged and why, kept because the distinction is the part that will be re-litigated:
the statement taken literally would have meant unselling something already built, tested,
submitted and proven in sandbox, during an open review -- so it was written down rather than
acted on.
- The COACH PLAN ($4 an athlete in bands) is web-only and always was -- Guideline 3.1.3(c)
  allows a program to be billed by card outside Apple, and the app may not price it or point at
  it (`native-paywall-never-points-at-the-web.test.ts`). Nothing to change.
- COACHES CORNER IS SOLD THROUGH APPLE. `client/src/pages/coach/coaches-corner.tsx:176` calls
  `purchaseCoachAddOn("coaches_corner")` through StoreKit on iOS, the product exists in the Coach
  Add-ons group, it was submitted with 1.1, the review notes say a coach can buy exactly this one
  thing, and build 643 proved the purchase in sandbox.
- **The two are different rules, not one, and that is why both can be true at once.** A
  program's roster subscription is a B2B purchase a school pays by card; Coaches Corner is a
  digital subscription a coach CONSUMES INSIDE THE APP, which 3.1.1 requires to be sold through
  IAP. Moving it to the web and pointing the app at a browser is the exact steer that guideline
  forbids and that the scan above exists to catch. If it is ever genuinely wanted it is its own
  decision, taken after 1.0 is approved, and it means removing the in-app purchase path
  entirely rather than adding a web one beside it.

## The launch audit's reachable rows, run 2026-10-08 against the live host

Scott: "look over the rest of the audit, now that you have access to the url can you fix some of
the other things on your own?" Six dimensions probed read-only against
`forgeperformancesystems.com` (GET and HEAD only; no write was ever sent to production, and no
real athlete's clip was fetched to establish anything below -- every upload probe used a
made-up filename, which is enough because the gate answers 403 before the file lookup and an
ungated path answers 404).

**A MINOR'S FORM-CHECK CLIP WAS PUBLIC BY URL THE MOMENT A COACH SAVED IT AS A REFERENCE.** The
one finding that mattered. `POST /api/coach/reference-clips/from-athlete` calls
`copyUploadedFile(videoUrl, "reference-clips")`; the source is in `form-videos` and gated, and
`reference-clips` was in no list, so the copy was served with no session, no signature and no
expiry, forever. The row records `source: "from_athlete"` and `sourceAthleteId`, so the server
knew whose footage it was. `knowledge-sources` -- the purchased textbook -- was unclassified the
same way. Both gated; signing is a global `res.json` sweep keyed on the same predicate, so
nothing needed rewiring and nothing broke.
**THE HAND-WRITTEN LIST WAS THE REAL DEFECT.** `media-url-signing.test.ts` is thorough about the
scheme and named four of six gated directories by hand; a list cannot fail for a directory nobody
put on it. `every-upload-directory-is-classified.test.ts` now DISCOVERS all fourteen (both
spellings -- the `path.join(UPLOADS_ROOT, "x")` destination and the `/uploads/x/` stored URL,
because a scan knowing only one would have missed this exactly where it mattered) and requires
each to be gated or listed public with a reason. It also asserts `copyUploadedFile` only ever
writes into a gated directory, which is the general rule: **a copy of a gated file is still that
file.** The six left public each carry their reason; `team-logos` and `team-branding` cannot be
gated at all, since they draw on `/team/:slug` and the login screen before there is a session.

**A PURCHASED TIER WAS NOT HONOURED WITH `BILLING_LIVE` OFF, AND THE TWO SIDES OF THE APP READ
OPPOSITE SWITCHES.** Worth keeping at hand, because each reads as the other's bug:
- **Coach** (`getEntitlements`): `!ENFORCEMENT_ENABLED || isBetaAccount || trialActive` ->
  everything unlocked. With `BILLING_ENFORCEMENT_ENABLED` unset, flipping `isBetaAccount` off on
  one coach changes NOTHING; the global switch short-circuits first.
- **Free Agent** (`hasAthletePaidForAiAccess`): never consulted `isBetaAccount` at all. It asked
  `BILLING_LIVE`, and with it off returned false for EVERY Free Agent -- no camera, no skills, no
  AI chat, whatever they held -- bar the hardcoded `freeagent@forge.app`.
So a tester who bought AI Coach + Video in the StoreKit sandbox had the purchase verified, the row
written and build 613's upgrade screen marking it their current plan, and still saw no record
button. Builds 612-614 proved those purchases were RECORDED; nothing proved they were HONOURED.
A tier on file is now honoured either way (`tierGrants`, one function for both branches). It grants
only what an admin or a verified purchase put there, and signup never writes `freeAgentTier`, so
no real account's experience changed. **FOUR AUDIT ROWS WERE UNRUNNABLE BECAUSE OF THIS** -- B6,
D1, D9 and F2 all say to flip `isBetaAccount` to see a Free Agent gate, which could never have
worked. B6 works now; the coach-side rows still need the global enforcement switch.
**Do not set `BILLING_LIVE=true` to run the audit** -- it also opens every web checkout
(`chargingClosed`) against real Stripe prices.

**THREE WITHDRAWN SPORT COACHES WERE PRICED AT $7.99/mo ON `/pricing`**, live, in the sitemap at
priority 0.9, while `createFreeAgentAddOnCheckout` refused all three. `athlete/upgrade.tsx` had
filtered correctly all along and carries the argument ("A card saying $7.99, coming soon is still
an offer"), which makes the other two surfaces an oversight. `/pricing` now filters, heading and
all. `athlete/sport-coaches.tsx` is fixed DIFFERENTLY on purpose: that page is how somebody who
HOLDS one opens it, so the card stays and only the price and buy button go. Latent there, because
`billingOpen` is false today. `tier-withdrawal-machinery.test.ts` had no add-on half at all --
that is why nothing caught it -- and now scans every surface mapping `SPORT_COACH_ADD_ON_IDS`.

**AND NO PUBLIC PAGE SAID NOTHING WAS BEING CHARGED.** This file asserted that "the pricing page
still says Forge is not charging yet" and row F3 repeated it; the only such sentence in the repo
was `/pricing`'s `<meta name="description">`, which no reader sees, plus one hardcoded clause in a
`/for-high-schools` FAQ answer. `BETA_NOT_CHARGING_NOTICE` is now one constant on all three
surfaces, which is the load-bearing part: at launch the sentence has to leave all three at once.
**The Terms are deliberately excluded** -- s11 describes the paid plans on purpose, and
`beta-pricing-notice.test.ts` says so in words so nobody sprays the constant over every
money-mentioning surface.

**TWO AUDIT ROWS NOW PASS ON EVIDENCE, and one warning goes with them.**
- **E1's signed-out quarter.** All 280 registered `GET /api` routes fetched with no cookie: 274
  returned 401, and not one returned a name, an email, a date of birth, a stack trace or a 500.
  Only nine have no auth middleware on the line and all nine are deliberately public. Zero
  unguarded write routes (from source -- no write was sent). The authed page prefixes all return a
  byte-identical 4,884-byte SPA shell. Traversal holds; `X-Forwarded-For` cannot bypass the rate
  limiters (`trust proxy` is 1, not `true`); the waiver directory is gated. The other three
  quarters of E1 need real credentials and are still Scott's.
- **G2, better than the two validators would have answered it.** 20/20 JSON-LD blocks parse, every
  @type real, **zero invented property names**, and the no-ratings rule verified on the LIVE output
  rather than the source. Open Graph complete on all 24 pages with every declared
  `og:image:width/height` matching the real PNG IHDR; `og:url` == canonical, `og:title` == title,
  `twitter:image` == `og:image` throughout. Titles 35-59 chars and distinct, descriptions 59-149
  and distinct. **The Smart App Banner is confirmed on the live host for the first time**:
  `<meta name="apple-itunes-app" content="app-id=6801950011">`. `facebookexternalhit`, `Twitterbot`
  and `Googlebot` each receive the same prerendered HTML as an anonymous fetch.
- **THE WARNING: Google's Rich Results Test WILL report the Software App item as missing required
  fields, and that is CORRECT.** The `SoftwareApplication` node carries no `aggregateRating` and no
  `review` because Forge has none. Do not "fix" it by inventing one -- `seo-head.test.ts` refuses
  exactly that, and it would be a fabricated rating on a public page.

**Recorded, not fixed:** CSP is report-only by documented decision (`/api/csp-report` is
collecting the signal); and `ratelimit-remaining` moves non-monotonically across requests, which
reads as per-instance in-memory counters on Render -- so the effective limit is multiplied by the
instance count, which matters only once there is real traffic.

## Reading all sixteen email bodies, 2026-10-09

Five findings, each one a surface nobody had read end to end. Worth keeping because three of them
are the same shape -- a scan that discovers by the wrong signal -- and because two of the emails
are the ones a parent or a school sees first.

- **EVERY IN-APP NOTIFICATION EMAIL WAS SILENTLY UNBRANDED.** `notify.ts` passed
  `brandForUserId: userId` and emitted two bare `<p>` tags. `applyEmailBranding` opens with
  `if (!FORGE_EMAIL_HEADER_RE.test(html)) return html` -- it leaves a body it does not recognise
  alone rather than half-branding it, which is the right rule and was also a silent one. So the
  From line wore the program and the body wore neither the program nor "Powered by Forge", which
  is the deal Full Personalization is sold on. It was left alone because there was nothing in it
  to recognise.
- **THE INSTITUTIONAL SIGNED-COPY CONFIRMATION HAD NO FORGE WORDMARK ANYWHERE** -- the only email
  in the system without one, sent to the notice address named in a signed agreement. It is
  deliberately NOT branded by program (no `brandForUserId`): the agreement is between the school
  and Forge, so the confirmation of what was signed with Forge wears Forge.
- **`server/email-shell.ts` is the one shell now**, moved out of `email-roster-documents.ts`
  BYTE-IDENTICALLY (`email-shell.test.ts` asserts that against the previous implementation, so
  none of the thirteen working emails changed shape) and beside a new `FORGE_EMAIL_HEADER`
  constant. **The regex RECOGNISES a band; the constant is the one to WRITE**, and the test
  asserts the regex matches the constant -- the day they drift is the day a builder emits a header
  nothing matches and goes silently unbranded, which is what notify.ts did by emitting none.
- **THE COACH'S PROGRESS REPORT EMAILED CAMERA-TIMED COMBINE NUMBERS WITH NO CAVEAT.**
  `recordCameraTimedCombineResult` writes a video-timed 40, pro agility or three-cone straight
  into `users.fortyYardDash` and friends, and `snapshotTestingResults` is shared with a coach's
  manual edit -- so there is **no provenance column** and a number in that table may be either.
  The sentence says a time **may** have been camera-timed, which is the only honest claim; a flat
  "these are camera numbers" would be wrong for a stopwatch time. `CAMERA_ACCURACY_INLINE`, never
  a retyped sentence, because `shared/camera-accuracy-copy.ts` exists to be deleted in one place
  when calibration lands. **`camera-caveat-coverage.test.ts` could never have caught this**: that
  scan reads `client/src/pages`, and no email was ever in its scope. CLAUDE.md's rule is that an
  exemption needs the reason "no reader sees a number here", and an emailed progress report is the
  opposite of that.
- **`/pricing` HAD NO NAV AND NO FOOTER**, the only one of the six marketing pages outside
  `MarketingShell` -- a bare `min-h-screen` div. It is indexable at priority 0.9 and reached from
  the login screen, the signup footer and the nav on every other page, so a visitor who landed
  there had the back button and nothing else. The footer is also the internal link graph (see
  `MarketingNav`'s own comment, written when the audience pages were orphans), so a page outside
  the shell is outside that graph in both directions.
- **AND THE CLAIMS SCAN HAD NEVER READ THREE REAL EMAIL BUILDERS**, because it discovered them
  with a `/email.*\.ts$/` FILENAME glob: `progress-report.ts`, `terms-change-notice.ts` and the
  institutional confirmation say nothing about email in their names. It scans the **UNION** of
  that glob and the band itself now -- the band alone would drop `email-roster-documents.ts`,
  whose band comes from the shared shell and whose file no longer holds the literal, so either
  signal alone has a blind spot and the union has neither.
  **Third instance in two days of one shape**: the public legal-doc assertion iterating the set it
  was meant to police (`parental_notice`), the upload-directory list that could not fail for a
  directory nobody added, and now a glob that cannot see a file named something else. **The
  direction of the assertion is the bug every time**, and the cure is always the same -- discover
  from the real world (the table's columns, the filesystem, the emitted band) and require every
  member to be classified.
- **`every-marketing-page-has-a-way-out.test.ts` exists because mutation-testing the /pricing fix
  turned nothing red anywhere.** It classifies every route in `PUBLIC_ROUTES` as a marketing page,
  a legal document (ONE shared reason, because nine copies of "a legal document, as /terms" is
  padding that a per-entry length check would have forced) or deliberately chrome-free with a
  reason over 50 characters, and it refuses a second `min-h-screen` nested inside the shell --
  which is exactly what the first draft of the /pricing fix did. Both mutations caught.

## THE LEDGER, AND THE TWO GUARDS THAT CERTIFIED A BLEND NO BUILD EVER PRODUCED

Added 2026-10-23. This is the accuracy ledger the 10-19 session asked for, and it is here in this
shape because of the defect found while verifying whether it was needed.

**A SEALED COMPARISON MAY NOT READ A LIVE CONSTANT. THAT IS THE WHOLE RULE.**
`height-ruler-uncertainty.test.ts` and `four-lifts-beside-ovr-2026-10-05.test.ts` each hand-rolled
their take's blend from real export candidates, typed the shoulder ruler's uncertainty as `0.1`,
and imported `HEIGHT_RULER_UNCERTAINTY` **by name**. Each half was right when it was written.
Together they are a comparison that is a record of nothing: the sealed half cannot move and the
live half is rewritten by every refit.

**A REVIEW CALLED THE `0.1` STALE AND PROPOSED DELETING IT. THAT IS THE WRONG HALF, AND THE REPLAY
SAYS SO IN ONE NUMBER.** At the uncertainties the ledger now records, all four takes reproduce the
scale the phone really shipped to **0.0000%**. `BIACROMIAL_TOLERANCE_FRACTION` was 0.1 from
`2a19782c` (2026-09-09) until `e70cc096` (2026-10-06) made it 0.2 **and a floor**, so the literal
is faithful history and the IMPORT is the defect. Deleting it would have replaced four records
with four fictions. **This is why an agent's report is verified against the code before anything
moves** -- the consequence it named was real and its cause was backwards.

| take | as filmed | the guard asserted | pipeline today |
|---|---|---|---|
| 10-04 Back Squat | -7.98% | **+1.21%** | -5.97% |
| 10-04 RDL | -7.91% | **-2.26%** | +3.58% |
| 10-05 Back Squat | +5.97% | +5.97% | -3.58% |
| 10-05 RDL | -6.98% | -6.98% | -1.95% |

The 10-04 pair asserted "within 2.5% of the sensor" and passed 5/5 for seventeen days on a blend
that was never on a phone. **It could not have failed**: the one input a refit could reach was
typed by hand. And the 10-05 squat **changed sign** across `e70cc096`, so "the squat reads high"
and "the squat reads low" are both true of one take depending which build is asked -- Rule #6
exactly, from a constant rather than from scatter.

**A THIRD FINDING, AND IT IS IN THE LIVE PIPELINE RATHER THAN A TEST: THE HEIGHT RULER IS NOW
FOUR TIMES AS CONFIDENT AS THE SHOULDER RULER.** That file's first case forbade precisely this --
both are body spans off the same landmarks, so neither has earned the tighter claim -- and it
passed as an EQUALITY between the frozen `0.1` and `HEIGHT_RULER_UNCERTAINTY`, two numbers that
stopped being the same on 2026-10-06. Against the live floor it is 0.1 against 0.2, which is 4x
the inverse-variance weight. **NOT FIXED**: `HEIGHT_RULER_UNCERTAINTY` was fitted jointly on
Scott's squat and his RDL and the 10-20 provenance audit calls it the heaviest lever on two of the
three lifts under test, while the shoulder's 0.2 was fitted across nine takes and is a FLOOR that
can only loosen. Refitting either to restore a symmetry argument, on a day with no sensor beside
the bar, is how a bad constant gets in. The case is **inverted** to assert the asymmetry as it is,
so the day either constant moves somebody decides deliberately which way the relation should go.

**HOW A ROW WORKS.** `shared/accuracy-ledger.ts` carries, per take: the candidates as the export
gives them, **the uncertainty EVERY ruler stated**, whether the height ruler voted (a separate
fact from its uncertainty, because a posture LABEL decides it -- both RDLs shipped WITH a height
ruler and today's pipeline admits none), the shipped scale, and both ranges of motion. **No
imports on purpose**: the replay needs `reconcileScaleEstimates`, which `bundle-budget.test.ts`
keeps out of the eager entry, so importing it from `shared/` would be a route into that bundle for
every page. Each take is replayed **twice**:
- **as filmed**, which must reproduce the scale the phone shipped. That is what makes a row a
  record rather than a reconstruction, and it is the check that proved the `0.1` was history.
- **through the live constants**, whose answer is recorded as `liveErrorPct`. A refit moves it,
  the replay reds, and updating it is where a constant's cost on every already-measured take lands
  in the diff instead of seventeen days later.

**`liveErrorPct` IS PINNED TO A TWENTIETH OF A POINT, NOT TO A THRESHOLD.** A threshold is what
let this sit still: "inside 2.5%" is satisfied by a wide band of wrong answers, and the point is
to notice a MOVE, not to clear a bar. Red here is information, not a failure.

**STATED LIMITS, so the file is not read as more complete than it is.** The four rows were rebuilt
from what those two tests happened to keep, so they carry no `heightInOnFile`,
`spanSpreadFraction`, grip ratio, `cadenceHeld` or rep count -- those are in the export and are to
be filled in for the next take filmed beside a sensor, **never back-guessed**. A sealed row has no
frames, so the replay can only know the shoulder ruler's FLOOR, not what the spread or the grip
floor would have loosened it to. And the hybrid scan does not follow a value computed inside a
helper function.

**THE SCAN STATES WHAT IS FORBIDDEN** -- a frozen value beside a live constant in one
`reconcileScaleEstimates` call -- bounds each call and each property value by **matching its own
brackets** rather than a character window, discovers the live names from each file's OWN import of
`./pose-tracking`, resolves local `const X = <number>` declarations, and strips comments first.
**Its first draft captured the first token after the colon**, so
`c.source === "height" ? HEIGHT_RULER_UNCERTAINTY : 0.1` read as neither frozen nor live -- the
enumerate-accepted-forms trap in a new guise, since matching one spelling of an EXPRESSION passes
for every spelling nobody thought of. Containment over the whole value catches all three
spellings. A counterfactual literal beside a LEDGER lookup stays legal: the row is frozen, so
"what would 0.05 have given on this take" is well-posed, and that is the only comparison in the
height file that ever was.

Eight mutations, each caught by the right case: one row's `liveErrorPct` reds one case; an
as-filmed uncertainty reds the faithful-record replay; **the `e70cc096` refit itself reds FIVE**;
undoing the height refit reds four; the hybrid reds the scan in all three spellings; dropping the
posture gate reds the two RDL rows; a bracket matcher that finds nothing reds the floor. **The
first draft of `liveUncertainty` typed `0.2` for the two 3D rulers** -- the same defect, in the
file that exists to catch it -- so all four are read by name.

Records and gates nothing (Rule #1). No constant moved, no capture is refused, `FITTED_OVERRIDES`
stays empty. A ledger is a MECHANISM, so it is shared across every movement -- the test the
"what 'its own numbers' means" section sets. Tests plus a shared module nothing in the client
bundle references: no build.

## RULE #6: MEASURE THE SCATTER BEFORE FITTING THE BIAS

Added 2026-10-09. Scott, after three sessions of comparisons against the OVR: **"I just feel like
we're starting over everytime."** He was right, and it gets its own number because every
calibration session for a week walked into it.

**THE SAME LIFT DISAGREES WITH ITSELF BY AS MUCH AS IT DISAGREES WITH THE SENSOR.** Same athlete,
same lift, same load, across the 20 captures in the 10-09 export:

| Lift | Load | ROM across takes | hi/lo |
|---|---|---|---|
| Pendlay Row | 135 | 42.6, 46.9, **71.6** | **1.68x** |
| Bench Press | 135 | 25.7, 28.4, 32.0, 32.5 | 1.26x |
| Shoulder Press | 65 | 63.0, 68.1, 71.4, 75.4 | 1.20x |

**It is not drift between builds and it is not me forgetting what I changed** -- the first thing
to rule out, and it is ruled out by the takes that share a build. On 2026-10-07 sets 1 and 2 of
each lift were both the pre-refit control on build **637** (set 3 was the first on 639, so the
three-set groups are NOT one build -- an earlier draft of this entry said they were, and that was
wrong). Sets 1 and 2 on that one build, minutes apart:

| lift | set 1 | set 2 | hi/lo |
|---|---|---|---|
| Bench Press 135 | 25.7 | 32.5 | **1.26x** |
| Shoulder Press 65 | 71.4 | 63.0 | 1.13x |
| Pendlay Row 95 | 35.2 | 32.6 | 1.08x |

A quarter of the bench's range of motion, between two sets, with no code change between them.
The scatter is in the measurement.

**So every session since 10-04 has been fitting a BIAS of 10-25% out of a signal whose
take-to-take SPREAD is 6-24%.** That cannot converge. Each new session's single take lands
somewhere in the cloud and reads as a win or a regression depending where it fell, which is
exactly what "starting over" feels like from the outside. **Before proposing any correction
constant, say what the spread is.** If the spread is the same size as the bias, the honest move
is to reduce the spread, not to fit the mean of it.

`shared/capture-repeatability.ts` computes this over whatever captures the export holds and rides
in the admin capture download as `repeatability`. It records and gates nothing (Rule #1). The
worst group sorts first, and `sameDay` marks the groups that rule out a build change.

Per-ruler scatter, same 20 captures (median CV across lift/load groups, lower is steadier):
**height 7%, body_3d 7%** (present 20/20), **shoulder_width 12%, depth 12%**. On the Pendlay Row
body_3d's spread is **1%** and shoulder_width's is **17-21%**.

- **This does NOT weaken "its own numbers".** The spread is a property of the shared MECHANISM,
  not a number to split 270 ways. Read it beside that section: a RULE gets better for every lift
  at once, and this is a rule about when a fit is admissible.
- **It does not license a correction either.** `FITTED_OVERRIDES` is still empty.

### The shoulder ruler is one span, and the span foreshortens

Measured the same day. It is `BIACROMIAL_HEIGHT_FRACTION x height / measuredSpan` and nothing
else -- scale x span came to **0.438 m** on all three takes, so it is wholly at the mercy of one
measured span, and that span shrinks as the athlete turns while the metres it divides do not.

| take | grip px / shoulder span | shoulder ruler vs sensor |
|---|---|---|
| Bench | **1.47** | **+1.4%** |
| Push Press | **2.06** | **+49.1%** |
| Pendlay Row | **2.91** | **+62.0%** |

Exact ordering on 3/3. A bench grip is ~1.5x biacromial breadth, so 2.91 is a shoulder span read
at half size, not anatomy. **`subjectFacing` read "oblique" on all three and separated none.**
`calibration.shoulderRuler.gripToShoulderSpanRatio` records it and **NOTHING READS IT**: each take
was a different lift and so a different grip, and three confounded points cannot choose an
uncertainty. What settles it is one lift filmed square and oblique.
**`spanSpreadFraction` does not predict this error** -- the press had the TIGHTEST spread (0.042)
and the second-worst error. First evidence either way on a measure added 10-06 for this job.
**Refusing the ruler is not available:** it is the only good voter on the bench (+1.4% against
body_3d's -29.7%), so a blanket refusal takes the bench to -29.7%. Rule #1.

### THE SET-2 PAIRING SETTLED IT, AND A LONE PLATE WAS TAKING THE WHOLE SCALE

Scott filmed a second set of each lift an hour later. The sensor reports its own repeatability
beside Forge's, which is what makes this the pairing that proves the rule above:

| lift | OVR set1 -> set2 | FORGE set1 -> set2 |
|---|---|---|
| Bench 135 | 1.01x | 1.14x |
| Push Press 65 | 1.05x | 1.14x |
| Pendlay Row 135 | **1.03x** | **3.21x** |

**THE ROW SET 2 READ -60.5% BECAUSE A PLATE NOBODY AGREED WITH TOOK 100% OF THE SCALE.**
`body_3d` was -2.7% and `depth` was +0.4%, both at 0% weight; the plate was 60% low at 100%.
The guard for exactly this (build 594, "a plate nobody agrees with is not a plate") tested
`voters.length >= 3`, and `voters` is counted AFTER the 3D-pose collapse folds body_3d and depth
into one witness -- so the commonest ruler set there is, {plate, body_3d, depth}, arrives with
TWO voters and the guard sleeps. **The collapse is right about agreement and wrong as a
corroboration count.** It counts independent non-plate READINGS now, before the collapse; one
non-plate ruler still leaves the plate its rank, which is the tie the original comment protected.

**Replayed over every capture: ONE moved, 13 bit-identical.** After it, all three of the latest
takes are inside 1.5% of the sensor -- bench +1.5%, press +1.3%, row -1.1%.
`a-lone-plate-never-takes-the-whole-scale.test.ts`, mutation-tested three ways. A RULE, not a
fitted number; `FITTED_OVERRIDES` stays empty.

**AND THE BOX DIAGNOSTIC SHIPPED THAT MORNING WAS CIRCULAR.** `plateBoxToExpectedRatio` divided
by the take's final scale, so on a take where the plate WON it returned the plate's own box and
read **1.000** -- a perfect score on the plate that was 60% wrong. It divides by the blend with
the plate removed now. A diagnostic that scores a ruler against itself is worth nothing exactly
when the ruler is the problem; check for that shape in any future "is this sensor right" measure.

### AND THE GRIP SAYS WHEN THE SHOULDER SPAN CANNOT BE RIGHT

Six paired takes, confound broken by filming each lift twice. grip/shoulder 1.47 -> +1.4%, 1.74
-> +8.3%, 2.06 -> +49.1%, 2.16 -> +25.8%, 2.91 -> +62.0%, 3.20 -> +69.2%; five of six order
exactly and the two ROW sets are the same lift and the same grip. Anatomy bounds that ratio --
the widest barbell grip is ~0.81m against 0.23 x stature, a ceiling of 1.85 for this athlete --
so a ratio past it is a shoulder span read too small, and the excess is how much.

Carried as UNCERTAINTY, never a correction, FLOORED so it can only loosen, and the ceiling is
DERIVED per athlete from two constants that already exist. `FITTED_OVERRIDES` stays empty.
**The mechanism is NOT settled and the comment says so**: rotation foreshortens grip and
shoulders together and would leave the ratio invariant, so the likelier cause is the shoulder
landmarks collapsing on a hinged or supine athlete. What is established is that it is measured
from a signal the ruler does not produce and tracks its error across six takes.

Two of fourteen captures move: Pendlay Row set 1 **+23.1% -> -7.4%**, and the 10-08 Back Squat
**-6.9% -> -9.0%**, which is recorded rather than smoothed over. Median absolute error across the
six paired takes 6.1% -> 4.5%.

### AND LOOSENING A RULER MUST NOT LET IT VOUCH FOR ANYONE (the 654 regression)

Set 3 of each lift, same day, found this within an hour of 654 shipping. The grip floor correctly
put the shoulder ruler at 0.587 -- and the agreement tolerance was the looser ruler's uncertainty
DOUBLED, so it became **1.174**. At that width the shoulder ruler "agreed" with a plate 3.5x away
and a body ruler 1.85x away; all three formed ONE cluster anchored on the vaguest witness, and the
plate (stated 0.0133 = 5,625x a body ruler's weight) took **99.5%** of the blend.

**A ruler that cannot tell 1.85x from agreement is abstaining, and an abstention must not vouch
for a third witness.** `MAX_SCALE_AGREEMENT_TOLERANCE` caps the window at 0.4, what a
normally-stated ruler already asked for, so it can only ever make the test STRICTER. The loosened
ruler still loses weight, which is the floor's whole purpose.

**Nine paired takes: median absolute error 10.6% -> 5.4%, worst case 60.5% -> 20.7%.** Only the
three rows and the 10-08 squat move; ten captures bit-identical.
`a-vague-ruler-cannot-vouch-for-anyone.test.ts`. The "stricter only" assertion needs
`corroborated`, NOT `agreedSources` -- two body rulers that disagree are averaged by the fallback
anyway, so the weaker assertion cannot tell a real agreement from that rescue.

**THE LESSON WORTH KEEPING: a change that widens an uncertainty widens a TOLERANCE somewhere.**
Before loosening any ruler again, ask what reads its uncertainty besides the weighting.

### THE BARBELL IS THE RULER SCOTT WANTS AND THE BOX IS 2-7x TOO BIG

Scott, same day: "what happens when the camera can't find my shoulders, it should still be
relying on the barbell which can get an accurate frame almost everytime." Correct, and it is
Rule #5 word for word -- the object is the only ruler whose real size is KNOWN. **The barbell is
found**: the implement appeared on 438 / 135 / 431 frames of the three takes. **Sizing it is what
fails.** Boxed 145x263, 164x314, 418x759 px where a 45cm plate at each take's own scale would be
126 / 111 / 113 px: **2.09x, 2.81x, 6.73x too big**, all aspect ~0.55, all refused on
`aspect_ratio`, and all three refusals correct.

`calibration.objectGate.plateBoxToExpectedRatio` now ships that ratio on **every** take with no
sensor needed -- `plateScaleIfAdmitted` (build 633) is a scale and could only ever be scored
beside the OVR, which is why three sessions of it were unreadable on ordinary days. Near 1.0 is a
box the right size. **It is the number that says whether the retrain worked.**

**THE CAUSE WAS ALREADY WRITTEN DOWN AND THE FIX WAS NEVER RUN.** 10-07 predicted this exactly
from the training data -- "a detector trained on close-ups predicts boxes TOO LARGE, which a
scale pipeline reads as a scale too small" -- and said training was the next step. It had still
not been run. All 266 images are labelled (1611 boxes, barbell 146, plate 465) and
`prepare_dataset.py` splits them 225/41 clean.

### AND IT IS RUN NOW: THE RETRAINED DETECTOR DRAWS BOXES 1.01-1.03x, MEASURED ON HELD-OUT DATA

Scott, on the three rows still being the one lift outside 15%: **"Why didn't you fix everything?
It's no use testing the camera if everything isn't fixed and now we're wasting more time. Fix the
row. Then reupload."** He is right, and the row is not fixable by weighting body rulers, which is
why the three fixes above did not reach it: on set 3 the candidates BRACKET the truth (`body_3d`
and `depth` -21%, `shoulder_width` +46%) and no combination lands on it. Fitting a bone preference
to close that gap is one number fitted on one lift, and every ruler uncertainty is SHARED, so it
would move the bench and press that are already inside 5%. What the row needs is the ruler whose
real size is KNOWN, and that is the object.

Trained on all 266 images / 1,611 boxes. 100 epochs requested, stopped at **epoch 84** by its
time limit; best checkpoint **epoch 59** (mAP50 0.4755), and the 25 epochs after it never beat it,
so the run had plateaued and `best.pt` is the artifact rather than a truncation.

**mAP IS THE WRONG HEADLINE FOR THIS MODEL AND `scripts/med-ball-detector/validate_box_size.py`
EXISTS BECAUSE OF IT.** The pipeline divides a plate's nominal diameter by the box's long edge in
pixels, so a box 2x too large reports a scale 2x too small -- and a detector posts a respectable
mAP with systematically oversized boxes, because a 0.5 IoU threshold tolerates that much slack.
That is exactly what the old model did. So the measurement is the ratio of LONG EDGES against
IoU-matched ground truth, at the pipeline's own `minDetectionConfidence` of 0.25, on the 41
held-out val images: **plate 1.01 at 80% recall (96 boxes), barbell 1.03 at 63% (30)**, dumbbell
1.00 at 43%, all classes median 1.03 over 145 matches. The two rows that carry the barbell lifts
are the two that matter, against a shipped model whose boxes were 2.09x / 2.81x / 6.73x.

**Three caveats, none optional.** `med_ball` (n=2) and `golf_ball` (n=4) medians mean nothing --
the val split was fixed before anybody knew which classes were thin. Recall is modest and that is
the acceptable half of the trade: a box the pipeline refuses is worth nothing and the old boxes
were refused on every take, so 80% of plates at the right size beats 100% at 2x (Rule #1 is
unaffected -- a take with no object still writes its numbers off the body rulers with the
caveat). And this measures `best.pt`, not the shipped `.mlpackage`: `coremltools` converts on
Linux but cannot `predict()`, which needs macOS, so the export is the same graph at fp16 and the
difference is real if small.

**NOTHING HERE SAYS THE ROW IS FIXED.** It says the row's remaining error has one candidate cause
left, that cause is measurably better on held-out data, and the take that settles it has not been
filmed. **No constant moved, no gate loosened, no ruler reweighted** -- if the new boxes are still
wrong the gates refuse them exactly as before and the row reads what it reads today. That is
correct and is why the gates were not touched in the same change. **The shipped proof is
`plateBoxToExpectedRatio` near 1.0** in the next filmed set's `trackingDiagnostics.objectGate`
(in the export since 652), beside `plateScaleIfAdmitted` against the sensor's required scale and
`candidatesSeenOfClass` for the barbell, which is the secondary witness that has never held a
lock.

**A RETRAIN REPLACES THE `.mlpackage` IN PLACE AND NEEDS NO XCODE** -- `project.pbxproj` holds it
as a path reference already in the App target's Resources phase, so `cp -r` is the whole step and
all three files inside it are tracked. It IS a native change: `verify_build`, then `beta`. The
README's old "drag into Xcode" step is corrected.

**`shared/the-shipped-detector-knows-every-class-we-ask-for.test.ts` is the ratchet, and the
failure it exists for is silent.** `targetLabel` hands Vision a class NAME; a name the model does
not carry produces no error, no log and no detection, so the diagnostics read EXACTLY as they do
for a mode that passes no `trackingMode` -- Rule #5's "indistinguishable from being off and
worse". A retrain is where a class gets renamed, dropped or reordered, because the dataset yaml
decides the list and nothing downstream complains. It scans both directions and holds no list of
its own: modes out of the Swift allow-list, classes out of the shipped model's own protobuf label
vector, every mode must be a class. It matches the **tagged** protobuf form (`0x0A <len>
<bytes>`), not a bare substring, and that is load-bearing -- each name also appears twice in the
model's metadata, so on a doctored model with `barbell` dropped from the label vector the bare
search PASSES and the tagged search fails. Four mutations caught. It also pins the class ORDER
and the 640x640 input, so a retrain that moves either has to say so.

### THE PLATE RULER CLAIMED TO BE FOUR TIMES MORE PRECISE THAN THE DETECTOR IT READS

Found 2026-10-09 while projecting what the retrained detector does to the row, which is exactly
when it matters: the retrain is what makes the plate's weight consequential.

`computeReferenceObjectScale` returns `knownRealSizeM / measuredPixelSize` and propagated the
**numerator's** error only -- the plate's casting tolerance, 6mm on 450mm, **1.3%** -- and treated
the denominator as exact. That denominator is a CoreML box's long edge, whose relative MAD is
**0.056** measured on 77 held-out plate boxes. The blend weights by 1/sigma^2, so understating the
noise fourfold overstated the plate's weight **~18x**: 225x a body ruler's where the measurement
supports 12x. **That is the mechanism behind build 653's bug, not a separate one** -- it is why a
plate 60% wrong could carry 100% against two body rulers agreeing to 3%.

`measurementUncertaintyFraction` is the missing term, in quadrature (the two are independent: how
big the disc is, how well it was boxed), **defaulting to zero** so a coach's own tape measure
still states 0 and no other caller moves. A measurement replacing a term that was ABSENT -- the
same move as the grip floor, and what the learning-loop note already argues for in words.
**A property of the DETECTOR, not a movement**, so shared across all 269; `FITTED_OVERRIDES` stays
empty. **Re-measure it on every retrain** -- `validate_box_size.py` prints it.
**Nothing in the corpus moves**: every take whose plate carried weight had it stepped out by
653/655. `the-plate-states-the-detectors-own-noise.test.ts`, mutation-tested six ways.

**AND THE TAIL IS OPEN, WITH NO GATE INVENTED FOR IT.** Projected on row set 3's own candidates,
the blend FOLLOWS the plate at every box size the guards admit -- 1.03x -> -4.3%, 1.16x -> -14.3%,
**1.25x -> -20.1%, worse than the -14.0% the body rulers give alone** -- and the step-out only
fires at ~2.4x. 6% of val plates box past 1.25x. Three reasons that is recorded rather than gated:
the band has never been seen on a real take (every plate so far was 2-7x off and correctly
refused, and a gate fitted to a projection is how the refusals this repo unshipped got written);
`plateBoxToExpectedRatio` reports it directly and has not yet been read on one; and the obvious
lever, a tighter agreement tolerance, is the width the body rulers need to cluster at all.
**What to read on the next filmed set: `plateBoxToExpectedRatio`, then `plateScaleIfAdmitted`.**
Near 1.0 and the row is solved. At 1.2-1.5 the next work is a corroboration rule that can tell a
25% disagreement from agreement -- written against a measured take, never against that table.

## THE 2026-10-24 SECURITY AUDIT: PROFILES, MINORS, CONSENT, AND WHAT LEAVES

Scott: "you are going to be my security expert ... audit our profiles, especially the athletes
profiles ... how we collect data ... if someone were to try to steal this data, how are we
protected? i don't want any data leaks." Then: "build your recommendations in order then push all
to main." Four read-only sub-audits, every finding re-read in the code before anything moved, the
report in the session scratchpad. What shipped, in the order it was recommended, each with a test
that goes red with the fix reverted:

- **Four authentication holes, the only outsider-reachable ones found.** CSRF let `Origin: null`
  through (a sandboxed iframe's request, with the SameSite=None cookie attached); the `/uploads`
  signature gate matched gated directories on the RAW path, so `form%2Dvideos` needed no
  signature and `express.static` decoded it -- every clip public by filename; an uploaded SVG ran
  script on the app origin; and when the device gate stood down (an exempt account, the kill
  switch, no email provider) a first-seen device was trusted BEFORE the authenticator code, so a
  stolen password needed two attempts. `csrf-protection.test.ts`, `media-url-signing.test.ts`,
  `new-device-approval.itest.ts`.
- **A CURRENT ROSTER SEAT IS PART OF BEING IN SCOPE.** `athleteIsInCoachScope` and
  `athleteIdsInCoachScope` answered from team scope alone, and a primary coach was in scope for
  everybody -- so every read keyed on `assignments.coachId` (assignments, skill assignments,
  analytics, both leaderboards, recent PRs, the calendar, the day-comment writes) kept answering
  for an athlete who had LEFT the roster, and `getAssignmentsForCoach` handed back the whole users
  row minus passwordHash: calendarToken, mfaBackupCodeHashes, researchSubjectId. Assignments are
  never deleted (workout_logs cascade from them), so the roster is the relationship and the
  helpers read it now; the athlete on an assignment list is `projectAssignmentAthlete`, a LIST of
  the fields the screens read, so a secret cannot ride along by default.
- **A narrowed staff coach could widen their own scope** by creating a team (owned teams count as
  scope) and bulk-adding the staff roster onto it; the bulk route is team-narrowed now like the
  single add. Waivers follow the same scope.
- **The documents give some switches to the guardian and the code gave them to the coach.** A
  guardian's withdrawal never touched `users.researchDataConsent` or the mirror, and its
  WITHDRAWN row (which quotes the whole consent, heading included) made
  `retainSubjectAfterDeletion` keep the rows past deletion -- `withdrawGuardianConsent` withdraws
  the research consent too and `researchConsentDisclosesDeletionRetention` refuses a WITHDRAWN
  text. A coach can no longer turn tracking ON for an under-13 (Notice section 4) or relay
  research consent for an adult or for a minor whose guardian is on Forge (consent text
  section 7); OFF is never refused.
- **The two controls the documents promised and nothing offered.** An adult turns camera tracking
  off in Account Settings (`POST /api/athlete/tracking-opt-out`: the WITHDRAWN biometric_waiver row,
  the opt-out, out of the mirror; back ON is the release again from the workout screen) -- the
  release text's section 7 described a switch that did not exist. A guardian deletes the child's
  account from the dashboard (`.../delete-account`, their password plus the child's name; the only
  "Delete account" there deleted the GUARDIAN's account), and the guardian's withdrawal, which had a
  route and no button, has one.
- **Copies of a minor's footage outlived every deletion path.** Reference clips a coach copied
  (`reference_clips.source_athlete_id`) and burned-in review exports were in no purge, no
  withdrawal and not in `deleteUserRecord`. `purgeDerivedFootageForAthlete` runs from all three
  and `purgeDerivedFootagePastRetention` from the nightly retention job. The copy route also
  checks the clip is THAT athlete's upload: it checked the athlete and not the path.
- **A filename was a permission.** `res.json` signs every `/uploads/` string in every response, so
  any path a signed-in user got reflected came back playable. The ownership checks that were
  missing are in: review creation (both clips, by uploader or by reference-clip ownership), the
  attach-video refusal no longer RECORDS the other person's path, comments carrying a video meet
  the opt-out, and `setHasTrackedData` reads `CAMERA_DERIVED_SET_COLUMNS` instead of four fields.
  **STILL OPEN AND NAMED:** the hook itself. Signing only what a route is entitled to return is
  architectural; until then a remembered filename plus any echo of it is a link for a signed-in
  user, which is why the ownership checks matter.
- **Smaller:** an unrelated admin gets no `athleteName` from the waivers route (every admin
  surface that hands out ids was a name lookup); Squad Quests shows teammates as the leaderboard
  does (first name, last initial, no id, `isYou` for the viewer); the detector-training clips are
  research-consenting adults only and logged through `logRecordAccess`; a failed guardian email is
  no longer counted as sent (`terms-change-notice.ts` read a never-thrown exception, the consent
  confirmation ignored `{sent:false}`); `scripts/backup.sh` encrypts both files at rest when
  `BACKUP_ENCRYPTION_PASSPHRASE` is set and says loudly when it is not.
- `server/security-audit-2026-10-24.itest.ts` drives all of it through the real routes (14
  cases); the roster-scope and bulk-add fixes were mutation-tested.
- **AND THE HTTP TEST HARNESS COULD NOT SEE A THROWN REFUSAL.** `test-support/http-app.ts` mounted
  neither `express-async-errors` nor an error middleware, so a storage method that THROWS
  (`ForbiddenReferenceError`, status 400) rejected a promise nobody listened to and the request
  never answered: three review itests read a 20-second timeout where production answers 400.
  The harness has both now, in index.ts's shape, which is what "the status a refusal carries" --
  the thing the harness exists to observe -- needs. A review may hold only the named athlete's
  footage, the coach's own upload, or a staff reference clip; two itests that reviewed a coach's
  unattached upload as if it were the athlete's were corrected rather than the rule.

**Two for counsel, not code:** the research text says no linking key exists and
`users.researchSubjectId` is one; the privacy policy says the AI provider receives request text and
`waiver-reader.ts` also sends it uploaded medical documents.

- **2026-11-19: ITMS-90725 IS A WARNING, NOT A REJECTION.** Apple's email on build 797 (1.0.2): from
  April 2027 uploads must be built with the iOS 27 SDK (Xcode 27). Builds made with Xcode 26 are
  accepted until then. Nothing changed. The workflow step "Use Xcode 26 or newer" keeps the runner's
  default Xcode when it is 26+, so it moves to 27 when GitHub makes Xcode 27 the `macos-latest`
  default. Before April 2027: read `xcodebuild -version` in a `verify_build` log; if it still says
  26, make that step select `/Applications/Xcode_27*.app` (never a beta), and run `verify_build`.

- **2026-12-06: THE MOVEMENT SCREEN GETS A PAIN BOX, A SIDE RULE PER TEST, Y-BALANCE BY LEG LENGTH,
  LAST-VERSUS-THIS AND A TEAM FLAG BOARD.** Scott approved the plan ("everything out sounds good").
  `movement_screen_results.pain` (a pained graded test is saved as 0, every pained test is flagged);
  `movement_screen_battery_tests.asymmetry_unit` / `asymmetry_threshold` (`asymmetryRuleFor` in
  `shared/movement-screen.ts`: a test's own rule, else Y-Balance anterior 1.6 in apart, else 10%),
  edited per Left/Right test in the battery editor; `movement_screens.leg_length_in` (typed or the
  LiDAR ruler) gives each Y-Balance reach as a percent of leg length and a composite, computed on read;
  the screen detail names the previous screen and each result's change and flag change; the Movement
  Screens page has a team flag board (`GET /api/coach/movement-screens/flag-board`, season roster,
  roster-scoped). Not yet: pain on a photo-imported sheet, the camera graders for single-leg squat,
  lunge, push-up and landings (next, on the 3D skeleton every frame and LiDAR).
  `movement-screen-fixes.itest.ts`, `shared/movement-screen-fixes.test.ts`. Client: `verify_build`.
- **2026-12-06: THE OVERHEAD SQUAT CAMERA READS THE FEET AND SAYS WHAT EACH ANGLE CAN SEE.** Scott: "Seeing an
  ankle roll is easy it's tibia angle to foot, it's a joint." Apple's body pose has no foot points, so
  `client/src/lib/movement-screen-feet.ts` reads MediaPipe's heel and toe (already shipped): ankle rolling in or
  out (shin against the ankle-to-heel line, across the body, against the athlete's own standing angle), feet
  turned out, heels lifting. On the phone it runs on the clip just recorded, on the device, after the body grade
  shows (`analyzeVideoPose` on a blob URL; `resolveApiUrl` now passes `blob:`/`data:` through). Every check is
  marked seen-fine / seen-flagged / not visible from this angle / not seen (`ScreenCheck`), the filming angle is
  stated as a fact (`filmingViewOf`), and a foot fault counts toward the suggested grade. Rule #1: the browser
  camera no longer refuses to record until a full body is in frame, and a take with no body says there is no
  suggested grade and the coach enters it (it used to say "record it again"). Every threshold is an uncalibrated
  guess (`ANKLE_ROLL_FAULT_DEG` 8, `FEET_TURNED_OUT_FAULT_DEG` 30, `HEEL_LIFT_FAULT_DEG` 10). Not built: the
  Apple-vs-MediaPipe ankle comparison, LiDAR depth at the foot, the other screen tests. Not checked on a phone or
  a real foot. `movement-screen-feet.test.ts`. Client: `verify_build`.
- **2026-12-06: Y-BALANCE LEG LENGTH IS MEASURED WITHOUT ARKIT, AND MEDIAPIPE RUNS BESIDE EVERY CAMERA SYSTEM NEXT.**
  Scott: "No ARKit, it doesn't work well with other systems" and "Yes to both". The leg-length button now opens
  `av-leg-length-capture-dialog.tsx`: a 3-second standing take, Apple's hip and ankle joints times the LiDAR floor
  ruler's metres per pixel (`client/src/lib/leg-length-from-take.ts`). It measures hip joint to ankle joint, which reads
  a little short of the ASIS-to-inner-ankle tape; no correction is applied, the coach can change the number, typing
  always works, and no LiDAR or no legs seen gives a sentence, never a number. The hop and Y-Balance distance buttons
  still use ARKit (`ar-measure.ts`) until the skeleton-plus-LiDAR distance step replaces them. The overhead squat's
  MediaPipe pass logs its time and frame count (`SCREEN` in the debug console): Scott's first take on a phone answers
  whether MediaPipe can run beside all eight trackers. Agreed order after that: MediaPipe as a second skeleton on every
  tracker's clip (recorded only), overwatch reading both, LiDAR depth at MediaPipe's feet and hands (needs saved depth
  images), MediaPipe hands against the object tracker. MediaPipe never replaces Apple's tracker (Rule #3). Nothing
  here has run on a phone.
- **2026-12-06: THE CAMERAS ARE TAUGHT BY THE FRAMES THEY WERE SURE OF.** Scott: "Can we have media pipe and lidar
  learn? Ai overwatch is there can we have ai overwatch teach it? When any camera system is like 90% confident maybe we
  mark those frames and say this is what we're looking for." Neither model changes on the phone; what learns is how Forge
  reads each one, per lift, between takes, and a confidence alone never teaches (a second witness must agree).
  (1) **LiDAR, taught by the OVR**: `shared/lidar-learning.ts` (versions in `lidar-versions-on-record.json`, applied by
  `applyLearnedLidar` in the bar and jump dialogs and `lidarFloorWitness`, recorded as `calibration.lidarFloor.
  learnedVersion` / `scaleBeforeLearning`), scored by `client/src/lib/lidar-learning-score.ts` through the ledger's blend:
  a lift's bias and uncertainty floor adopted only when they bring its takes closer, held out and all in, 3+ takes. The
  ledger replay applies the version too (`ReplayOptions`), so it never certifies a blend no phone produces. First run
  adopted two: single-arm row (32.5% -> 18.8% held out; standing 14.01 -> 11.57% over 23 sets) and dumbbell press
  (5.3 -> 4.6%; 8.22 -> 8.07% over 13); bench waits (2 takes). (2) **MediaPipe, taught by joints both skeletons were 90%
  sure of and agreed on**: `second-skeleton.ts` records `teaching` per take (measured on MediaPipe's RAW read, so a
  version never teaches itself); `shared/second-skeleton-learning.ts` learns each lift's joint gaps and agreement line,
  adopted only when they shrink the gap held out; the hook passes `liftName` and records `learnedVersion`. 0 takes carry
  it yet. (3) **The object detector**: `client/src/lib/detector-teaching.ts` marks up to 12 frames per take where the box
  was 90%+ sure and within a grip width of a hand (`recording.detectorTeaching`, numbers only); the admin's
  detector-training page offers "N sure frames, labelled", which pulls exactly those frames with a YOLO label each, to
  be checked before they join the training photos. That page lists research-consenting adults only, so Scott's own
  account needs research consent on file for his takes to appear. Run `scripts/teach-the-cameras.ts --write` each round.
- **2026-12-06: MEDIAPIPE IS A SECOND SKELETON BESIDE APPLE'S ON ALL EIGHT NATIVE TRACKERS.** Scott: "nothing rejects so
  if media pipe doesn't know ai overwatch should be searching for something that's accurate, if media pipe does know then
  we can use it. All camera systems work separately but together." `use-av-body-tracking.ts` starts
  `startSecondSkeleton` on the saved 720p copy beside Apple's file read and joins it before the replay frames are built
  (`second-skeleton-runner.ts`: an even pass at 15 reads a second, then a search of every moment Apple lost the lifter or
  saw a key joint faintly, trying the frame either side; at most 10s after Apple finishes, plus 3s grace; any failure keeps
  Apple's frames and records why). `second-skeleton.ts` is overwatch's rule: used only when the skeletons agree (median
  0.2 torso, rotation and a 0.2s clock shift searched); fills lost frames and faint joints from the same person only;
  replaces an Apple joint only when it jumped and MediaPipe's did not; MediaPipe alone when Apple saw almost nothing.
  `recording.secondSkeleton` is in the diagnostics (schema declared), filled frames carry `filledBy: "mediapipe"`, and the
  overhead squat takes its feet from the same read (one pass per take). MediaPipe loads only when the clip is read
  (`every-tracker-gets-the-second-skeleton.test.ts`). Not run on a phone or in a browser; every threshold is a guess.
  Still to build: LiDAR depth at MediaPipe's feet and hands, MediaPipe hands against the object tracker.
- **2026-12-07: THE EXPORT SAYS WHEN MEDIAPIPE STEPPED IN.** Scott, before a filming session: "does everything we
  have running show up in the diagnostic export?" Every system's record was already declared in the schema
  (`recording.secondSkeleton`, `detectorTeaching`, `bodiesInView`, `overwatch`, `objectLock.frames`,
  `calibration.lidarFloor` with its learned version). Missing: WHERE in the take MediaPipe filled, and what it did to
  each joint's blind time. `recording.secondSkeleton.effect` (`client/src/lib/second-skeleton-effect.ts`): frames
  before and after, per key joint the longest unseen stretch with Apple alone and with MediaPipe, and runs of fills
  (`frame` / `joint` / `jumped`, seconds on the bar trace's clock, at most 150). The debug console's MediaPipe line
  ends with the wrists' before and after. Records only. `tracking-diagnostics-roundtrip.test.ts` does NOT catch a
  nested field being stripped; `the-second-skeleton-record-survives-the-save.test.ts` does (mutation caught). Read on
  the next bench: fills at the bottom of each press and a shorter wrist gap mean the chest hole is closing. Not built:
  the take's numbers with Apple alone beside the numbers with MediaPipe. Calibration work: beta on commit.
- **2026-12-07: A SMALL LINE UNDER AN EXERCISE COMPARES THE SET JUST TYPED.** Scott: "Build it, small, out of the
  way, just like train heroic, it's not the main part of exercise, but just an added thing." On the workout screen
  (athlete, coach and admin own training) the open exercise card shows one grey line under "Prescribed": "245 lbs × 5:
  ahead of 50% of lifters aged 25+ on this lift, for body weight" (`client/src/components/set-comparison-line.tsx`,
  `GET /api/athlete/set-comparison`, `storage.getSetComparisonForUser`). It takes the best completed set on the card
  by estimated max and asks 0.9s after typing stops. Same rules as the strength profile: hand-typed weight and reps,
  Forge-official lift, 12 reps or fewer, estimated max over body weight on the day, same age band only, 30 OTHER
  people or nothing, a percentile and never a rank or a name; ticked-out, opted-out and demo accounts are not peers.
  The difference from the profile: peers are compared on the SAME exercise, not the muscle group, and the caller is
  not among the peers. It draws nothing when there is no answer, the read failed, or the group is under 30, which is
  every lift on production today. Case in `strength-profile.itest.ts`; watched in a browser at 390px. Client:
  `verify_build`, batches.
- **2026-12-06: COACHES AND ADMINS COUNT IN THE COMPARISONS, WEIGH-INS FEED THEM, AND A TICK LEAVES AN ACCOUNT OUT.**
  Part three of six (Scott: "if we need weight then make it mandatory"). `rebuildCohortNorms` selects every role in
  `ROLES_THAT_FILM_THEIR_OWN_TRAINING_LIST` and reads body weight as the newest weigh-in, the profile number
  otherwise. The strength percentile's peers accept a weigh-in in place of a profile weight. Both leave out
  `users.exclude_from_comparisons`, set on More -> Users, "Leave out of comparison numbers"
  (`POST /api/admin/users/:id/comparison-exclusion`); Scott ticks his own admin account, since his email cannot go
  in this public repo. A coach or admin with no weight on file meets `OwnWeightRequired` (a step that cannot be
  dismissed, saved as a weigh-in) on My Training, My Progress and their own workout day; it is not asked at coach
  signup, and a failed read never shows it. Athletes were already required at signup. The cohort norms can still
  widen past the age band when a group is thin (the page says what was dropped); the strength percentile never does;
  the oldest band is 25+. `coaches-count-in-the-comparison.itest.ts`. Watched in a browser. Client: `verify_build`.
- **2026-12-06: WEIGH-INS ARE FOR EVERY ROLE THAT TRAINS, AN ENTRY CAN BE CORRECTED, BODY FAT IS HIDDEN FOR MINORS.**
  Scott: "coaches could log weights that's fine", "hide 3 for minors". Part one of six (then: weigh-ins feed the
  age-and-sport comparison and coaches count in it, Scott's own admin account left out; goals for coaches and
  admins; goal edit; the PR share card on the new page; coaches get AI suggestions for their own goals; share
  cards keep the full name; no goal-hit card). `/api/athlete/body-metrics` (GET/POST/PATCH/DELETE) is open to
  athlete, coach and admin, own rows only; a coach corrects a roster athlete's entry with
  `PATCH /api/coach/roster/:athleteId/body-metrics/:id` (no delete). `shared/body-metrics-rules.ts`
  (`bodyFatIsHiddenFor`): under 18 by date of birth, or an athlete with no birthday; storage drops it on write
  and blanks it on read, the screens do not draw the box. One card for all three roles
  (`own-weigh-in-card.tsx`, list and edit in `weigh-in-list.tsx`); the coach's view of an athlete now tells a
  failed load from an empty log. New page `/coach/my/progress` and `/admin/my/progress` (`pages/my-progress.tsx`),
  linked from both own calendars, in `own-training-routes.ts` and the Hardy map. The dated height stays
  athlete-only. `a-weigh-in-is-for-every-role-that-trains.itest.ts` (10 cases); watched in a browser as a coach
  at 390px. Client and server: `verify_build`, batches.
- **2026-12-05: A PRINTOUT PHOTO IS KEPT, EDITABLE AND COUNTED.** Scott asked for three changes to the
  coach's OVR/Perch photo import. (1) The picture is kept (`testing_data_photos`, gated `testing-data-photos`
  dir, `server/testing-data-photos.ts`) with the device the screen names (the model reads it, the coach can
  change it), who uploaded it and when; each row keeps `photoRead` (what the reader returned) so a typed value
  is told from a read one. A photo goes when no row points at it (the same sheet saved twice; the last athlete
  on it deleted). (2) The review screen has "Add a row the photo missed"; after saving, the coach edits a row
  on the athlete's Testing tab (`PATCH /api/coach/roster/:athleteId/testing-data-import/:rowId`,
  `editedAt`/`editedByUserId`). (3) Photo rows join "Device data" with a per-exercise summary
  (`summarizeReadingsByExercise`); a printout's single velocity is `velocityMps`, never filed as mean or peak.
  Still open: the AI read was faked in the browser check (no key here) and no real printout has been read.
  `a-printout-photo-is-kept-and-counts.itest.ts`. Client: `verify_build`, batches.
- **2026-12-05: COUNSEL'S RULE FOR EQUIPMENT READINGS (device sync, CSV, photographed printout).**
  `deviceReadingDecision` (shared/device-integrations.ts) is the one rule, decided per athlete on every
  call by `deviceReadingDecisionFor` (server/device-integrations.ts). 13 or older: always STORED, shown to
  the coach and, for a minor, their guardian (new: `/api/guardian/athletes/:id/device-readings`, the
  Device data card on the guardian dashboard); with tracking off, no biometric consent, or a guardian who
  withdrew (no link now + a WITHDRAWN row by someone else), `hiddenFromAdmins` and left out of every admin
  surface: the calibration export, the admin device-connections counts, and the Anvil when an admin reads
  it. Under 13: nothing stored without a linked guardian's card check (`hasGuardianPaymentVerification`;
  a withdrawal removes the link, so it fails). **No date of birth: nothing stored, and the athlete is locked out
  until it is set** (Scott: "athletes cannot use the account until bday has been set"; the guardian gate
  in routes.ts, `date_of_birth_required`, and `DateOfBirthRequiredPage`, already built). A refused photo row is named back in `notSaved`, never dropped; a refused athlete's saved row
  cannot be edited (403). A new admin surface that reads `device_readings` or `imported_testing_data`
  must filter with `athletesHiddenFromAdmins`. Documents carry counsel's wording: Privacy s2 and s7,
  Notice s3 and s4, Video and Biometric Consent s3, s6, s7 (all registered versions; the consent change
  re-asks everyone who films). `device-integrations.itest.ts`, `a-printout-photo-is-kept-and-counts.itest.ts`.
- **2026-12-04: A COACHED ATHLETE LOGS A MEAL BY PHOTO ON THE COACH'S PLAN.** Scott: "So we should add the
  photo food logging, that is just a quick thing". The one exception to "a coached athlete gets no AI"
  (2026-10-10): `POST /api/athlete/food/analyze-photo` is gated by `mealPhotoAccessFor` (routes.ts) --
  a coached athlete on a coach with a live plan, or a Free Agent on an AI plan (a tier the athlete holds
  still counts). A coach with no live plan gives 403 `coachPlanInactive`, never the paywall. The chat
  coach, AI form check, readiness note and weekly digest stay Free Agent only. `/api/athlete/entitlements`
  carries `mealPhoto` and the scanner's photo button reads it. Site copy says so on /pricing and the
  landing page. `the-cheapest-plan-has-no-ai.itest.ts`. Client: `verify_build`, batches.
- **2026-12-03: HARDY KNOWS EVERY PAGE AND TAKES PEOPLE THERE.** Scott: "hardy bring me to my nutrition",
  "which athlete are you talking about or, just bring me to the page?", "It should be a master on forge."
  `shared/hardy-app-map.ts` lists every signed-in page per role (what it does, who or which plan, everyday
  words), held to App.tsx by `hardy-app-map.test.ts`: **a new page fails that test until it is added to the
  map** (or to `HARDY_PAGES_LEFT_OFF` with a reason). "Take me to X" is answered with no model, for every
  plan, in Search and in Ask; a coach gets "the page, or one athlete's?" with athlete buttons. AI answers
  now get the map, the account's own facts (`accessFactsFor` in routes.ts) and a coach's roster and
  programs. Who may ask in a sentence is unchanged. See docs/hardy/README.md. Client: `verify_build`.
- **2026-12-01: A NEW ACCOUNT CONFIRMS ITS EMAIL BEFORE IT GETS THE APP.** Scott, after an athlete
  mistyped his address at signup and landed in a dashboard under it: "check your email to accept and
  once they go and approve in their email the message auto leaves". `users.emailConfirmationRequired`
  (default FALSE, so every older account is untouched) is set by signup and by the intake-slot claim
  (a claim link is handed over, not emailed, so the typed address is unproven). While it is true and
  `emailVerified` is false, `ProtectedRoute` shows `pages/check-your-email.tsx` and nothing else: the
  address in bold, a 6-digit code box (the code is in the same email, hashed, 5 wrong guesses per email
  then a new email is needed), Resend (60s wait), "Wrong address? Change it" (sends a new email to the
  new address), Sign out. It re-reads the account every 5s, on focus and on app resume, so it moves on
  by itself when the link is tapped anywhere. A guardian's invite arrives by email and is never asked.
  The support fix is More -> Users -> **Mark email confirmed**. Changing to an address on the exempt
  list now comps the account. `a-new-account-proves-its-email.itest.ts`. An old iPhone build has no
  screen, only the banner, so the step reaches the phone with the next build.
- **2026-11-21: AN EXEMPT ACCOUNT IS TOLD SO, AND IS NOT ASKED FOR A PLAN.** The exempt list worked
  (either order: listed first is comped at signup, listed after is comped at once; emails are
  matched lower-case), but a new exempt Free Agent was still sent to the plans screen and read
  "Training on Forge needs a plan". `/api/auth/me` carries `planCoveredByForge` (the athlete's
  `isBetaAccount`); signup skips the plans screen for it, and the welcome pop-up and the plans
  screen say "Your account is covered by Forge. You do not need to pick a plan or pay." Listing
  an account does NOT cancel a plan it already pays for (Stripe or App Store keeps charging).
  `an-exempt-account-is-not-asked-for-a-plan.test.ts`. Not watched in a browser. Client:
  `verify_build`, batches.

- **2026-11-21: ADDING A PAYING ACCOUNT TO THE EXEMPT LIST CANCELS ITS CARD PLAN AND REFUNDS THE MOST
  RECENT PAYMENT.** Scott: "most recent payment only, build it out." `stopBillingForExemptAccount`
  (server/billing.ts), called from `POST /api/admin/exempt-emails`: for every live Stripe
  subscription on the account (plan and add-ons) it reads the latest paid invoice, cancels the
  subscription with no proration, then refunds that one payment. Never throws; a failure is named
  in the response and the audit log (`exempt.*`) for the Stripe dashboard. An App Store plan cannot
  be stopped or refunded by Forge: the admin screen says so, the buyer cancels in iPhone settings
  and asks Apple. The admin toast states what was cancelled and the amount.
  `an-exempt-account-stops-being-charged.test.ts` (7 cases, fake Stripe). NOT run against real
  Stripe: watch the first one in the dashboard. One admin client file: `verify_build`, batches.

- **2026-11-21: FIVE MORE ON THE EXEMPT LIST** (Scott: "lets do 1, 2, 5, 6, and 7").
  (1) **An exempt account is offered nothing to buy.** `refuseExemptBuyer` (routes.ts) answers 409
  `coveredByForge` on the six sale checkouts and the plan switch; the guardian card check and the
  billing portal are not purchases and stay open. The athlete plans screen draws only the covered
  line for it, and the coach billing page hides its buy buttons. An App Store purchase cannot be
  refused by the server, which is why the buttons are hidden. (2) **Each list row says what the
  account still pays for** (`livePaidPlansFor`, `paying: { card, appStore }`): an App Store plan
  stays flagged until the buyer cancels with Apple; a card plan is cleared by adding the address
  again. (5)(7) **The person is emailed when added and when removed** (`server/exempt-list-email.ts`,
  awaited, `emailed` in the response and the admin toast; the add email states a refund amount or
  an App Store plan to cancel). No link, no website named. An address with no account yet gets no
  email. (6) **`planCoveredByForge` is set for a coach too** and the coach billing page says so.
  `the-exempt-list.itest.ts` (5 cases), `exempt-list-email.test.ts`. Not mutation-tested and not
  watched in a browser. Client: `verify_build`.

- **2026-11-21: THE HOME PAGE STOPPED SAYING "FREE", AND THE APP STORE BUTTON IS IN THE HERO.**
  The hero read "Get Started Free" / "Free to get started, no credit card required" a week after
  a new Free Agent started needing a plan at signup. Buttons read "Get Started"; the line under
  them reads "Coaches start free. Athletes training on their own pick a plan from $4.99 a month."
  with the price read from `FREE_AGENT_TIERS.basic`. `AppStoreButton` (marketing-shell.tsx) is
  drawn under the hero buttons from `VITE_APP_STORE_ID`; it is a plain button, not Apple's badge
  artwork. Checked on the built prerendered page at 1280px and 390px. Web only (the native app
  never shows the landing page), so no build is needed for it.

## 2026-11-22: SHEETS, ATTENDANCE, THE PARENT EMAIL, THE EQUIPMENT ROOM, ONE SEARCH

All on main, pre-flight checked, not yet in a TestFlight build (Scott is holding the upload).
- **Weight-room sheets** (`/coach/weight-room`, `shared/weight-room-sheet.ts`, `server/weight-room-sheets.ts`,
  `server/weight-room-sheet-pdf.ts`). A printed team sheet filled from Forge's own data (max, target from the %,
  last time, plates, PR star), edited in place like a spreadsheet, EVERY element optional except branding
  (display only, from the Branding page). Upload any filled sheet (ours, a whiteboard, a notebook): the model
  only TRANSCRIBES; Forge matches names to the in-scope roster and lifts to the day, never guesses, and logs
  through the station's merge so a phone-logged or filmed set is skipped, never overwritten. The team's first
  names and last initials ARE sent to the model as hints (Scott, 2026-11-22: "I want it to get it ... but I
  don't want it to save it"); Forge stores no photo and no read-off text, the upload row is keyed by athlete id.
  Attendance from a sheet comes from the numbers only: a set written = present, otherwise not marked, never
  absent (no sign-in box; Scott removed it). Never run with a real model in the sandbox: the first real photo
  is its test.
- **Attendance + who trained today** (`server/attendance.ts`, the coach dashboard Today card and Week tab).
  P/A/E marks per athlete per day per program; held athletes left off; "Mark all present" never overwrites
  A or E.
- **Weekly parent summary email** (`server/parent-weekly-summary*.ts`, daily 14:00 UTC, sends Mon-Wed only).
  One email per minor per week to the linked guardian: sessions, attendance if marked, hand-logged PRs, no
  camera numbers; per-child toggle on the guardian dashboard. Counsel question 27.
- **Equipment room** (`shared/equipment-profile.ts`, `shared/exercise-needs.ts`, `server/equipment-room.ts`).
  Program default and per-team gear lists; no bench listed = every bench press out, Floor Press in. The AI
  draft, chat, swaps and picker respect it; an exercise the coach placed by hand is kept with a marker.
- **Tags and one search** (`shared/exercise-tags.ts`, `shared/exercise-search.ts`, `shared/program-search.ts`).
  Exercises and programs carry joints, purposes (warmup/care/return_to_training), positions; exercises also
  cautionNote (the `youth_safe` column still exists and NOTHING reads it since the proficiency rule below).
  One search understands nicknames ("acl", "rotator cuff", "rehab", "pre season") and typos (only on words
  of 5+ letters for tags). Nothing is filtered or flagged by age. "Add care drills" on a
  builder day proposes, never adds without a tap. No real exercise is tagged yet: the tags come from the
  research review, not guesses.
- **The research** is in the artifact https://claude.ai/artifact/SPtw36pRmhH6aueGRcp4M8 (548 PubMed sources,
  every finding fetched and cited). The textbook was read for its program-design rules only; nothing of its
  text reaches the app, and the app never says CSCS or NSCA.
- **The library review is applied (Scott: "a, apply all of them").** HIDDEN, NEVER DELETED:
  `exercises` and `skill_exercises` carry `retired_at`, `merged_into_name` and `restored_at`. 134
  exercises (94 merged, 40 retired) and 39 skill drills (37 merged, 2 retired) are hidden on the
  library owner's rows by exact name (`server/library-review.ts`, run by the seed on every deploy,
  reporting only what it changed); a coach's own row of the same name is never touched. Hidden =
  out of the bank, the pickers, search, swaps and AI drafts (`getVisibleExercisesForCoach` and its
  skill twin filter it); a program or logged set that already holds one still loads it by id and
  name. An admin restores one from the Forge Library's (or Skill Bank's) Hidden filter; `restored_at`
  stops the seed hiding it again. The "unsure" 8 + 6 are untouched. A merged name is a search
  nickname (`MERGED_EXERCISE_ALIASES`, derived from `shared/library-review-2026-11-22.ts`).
  Added: 32 exercises (warm-up, care, return-to-training, each tagged; return-to-training ones carry
  the clinician caution) and 26 skill drills (new skill type "Warm-Up", not camera-eligible), in
  `server/seed-data/library-review-2026-11-22.ts`; 48 existing exercises tagged where the review's
  reason named the joint and role (only empty fields filled). "Cone Weave Dribbling" is now
  "(Basketball)" and "(Soccer)"; the Form Tackle cue is head-up, shoulder contact, head out.
  FILMABLE: Standing Long Jump left `CANONICAL_VIDEO_ELIGIBLE_NAMES` (53 now, Broad Jump kept); the
  per-identity count is 53 exercises + 200 drills = 253. No camera constant moved.
  `a-hidden-exercise-keeps-its-history.itest.ts`.

## 2026-11-22, LATER: WARM-UPS, SEASON SETUP, THE CALENDAR, THE LIBRARY REVIEW, THE RESEARCH, AND THE SEASON PROGRAMS

All on main, not yet in a TestFlight build (Scott is holding the upload).
- **Every program day has a warm-up block** (`program_days.warmup`, `shared/program-day-warmup.ts`,
  `server/program-day-warmup.ts`): ordered library drills with sets, reps or seconds and a note.
  Shown first on the workout screen with ONE "Warm-up done" tick (`workout_log_warmups`, same
  revision rule), which never blocks the main work. The coach's Today card, the Week tab, the
  parent email and the printed sheet read it. AI drafts, chat days and imports get a RAMP warm-up
  from tagged warm-up drills the room can do, or nothing when nothing is tagged.
- **Season setup** (`shared/season-plan.ts`, `server/season-setup.ts`, the "Plan a season" step on
  Assign Program and Add to my calendar): phases proposed from the first and last game, every date
  editable, nothing assigned until confirmed; position from the profile; girls/boys/mixed team
  (suggested, never shown back as anybody's gender); a return-to-training program needs the
  clinician clearance ticked (the ONE requirement; restrictions shown under every exercise);
  throwing workload (Pitching (Game), Bullpen, Catching (Game)); a year-round single-sport note.
  Stored per assignment in `assignment_season_setups`. Counsel q28.
- **The calendar**: events anyone adds (a coach can add one to a team), never training; sync both
  ways (the ICS feed carries Forge events; a pasted Google/Apple/Outlook address is fetched under
  an SSRF guard, stored encrypted, refreshed every 3 hours). A coached athlete's PERSONAL events
  stay out of the feed their coach holds.
- **The library review is applied** (see the entry above): hidden, never deleted; a merged name is
  a search alias (`MERGED_EXERCISE_ALIASES`).
- **The research** is one knowledge-library source, "Forge research review" (706 passages, PMID
  citations, licensed for derived content), and **seven Coaches Corner tracks** were written from it
  (warm-ups, throwers, landing and cutting, hamstrings and groins, return to training, girls'
  teams, heat and in-season load) plus a "Keeping Athletes Healthy" path.
- **THE FORGE SEASON PROGRAMS, UNPOSTED UNTIL SCOTT POSTS EACH ONE.** `server/seed-season-programs.ts`,
  called by the seed after the library review, reads EVERY `*.json` in
  `server/seed-data/season-programs/` (drop a file in, no code change) and creates each entry as a
  Forge program under the library owner with `is_published` false and its tags. CREATE ONCE BY EXACT
  NAME: a program the owner already has is never touched again, so a corrected file reaches only a
  database without that program (an admin edits the rest in the builder). Conversion is
  `server/season-program-structure.ts`: blocks -> training blocks (the lighter week named, its rule
  in the block note; a return-to-training stage with no weeks becomes one week named for the stage,
  its move-on criteria in the block note), the day's focus and skill notes in the warm-up note (a
  return-to-training day's stop rule lives there), main work in order, then the care drills marked
  "End-of-session care"; a post-season entry is a short program of optional sessions with the
  guidance in the description. Every name must be a visible library exercise: strict (throws)
  under vitest, skipped with a log line in production. **Position and team LAYERS** live on
  `programs.layers` (`shared/season-program-layers.ts`, `server/season-program-layers.ts`) and are
  applied on read in `getWorkoutDayDetail` from the assignment's season setup: a position swap
  replaces only an exercise the day holds (the athlete's own swap still wins), its care drills show
  after the main work (display only, not logged), a girls' team gets the extra warm-up drills;
  labels "Position: pitcher" / "Girls' team". The coach's day dialog shows the same
  (`GET /api/coach/assignments/:id/days/:dayId/layers`). The program rows are never changed. A
  logged set on a swapped slot snapshots the slot's original exercise id, exactly as an athlete's
  own swap already does. `season-programs.test.ts` (every name in every file against the visible
  library), `season-programs.itest.ts`. Client: `verify_build`.

## 2026-12-16: A MINOR IS LOCKED UNTIL A PARENT LINKS, AND THE COACH IS NOW TOLD SO

Scott, on a coach email reading "Gabi Gilbert may need a guardian waiver on file" about a
17-year-old: "Should be gabi gilbert needs a guardian ... it should be mandatory." It already was:
every athlete under 18 is held out of every /api path until a parent or guardian finishes their own
linked account (`storage.athleteGateStatus`, the gate in routes.ts; under 13 also the card check).
The coach-facing text was the August "recommend a waiver, mark it done" nudge, written before the
gate. Now `shared/guardian-hold-notice.ts` is the one notice both signup paths send ("needs a parent
or guardian before training on Forge"), the profile badge reads the gate itself (`hold`:
waiting_on_guardian, waiting_on_card_check, needs_date_of_birth, clear) and has no button, and the
coach "acknowledge" route is gone (it never unlocked anything). Old `parental_notice_ack` records
stay. `shared/guardian-hold-notice.test.ts`, `server/a-minor-is-locked-and-the-coach-is-told-so.itest.ts`.
Client half (the badge): `verify_build`, batches.

## 2026-12-16: THE SEO PASS -- 298 PAGES WITH THEIR WORDS IN THE HTML, AND NOTHING INVENTED

Scott's brief: index the marketing pages correctly, rank for coach search terms, be quotable by AI
search, "do not invent facts, numbers, testimonials or features".
- **Home page:** title "Strength & Conditioning Software for Coaches | Forge" (`fullTitle` leaves a
  title ending "| Forge" alone; seo-head.test.ts allows it for "/" only), a keyword H1 with the old
  slogan as a tagline, one quotable summary paragraph, a VISIBLE pricing table (rows stack on a
  phone; the camera plan's row keeps the purchase warning), a five-question FAQ with FAQPage JSON-LD
  from the same list (`shared/home-faq.ts`), links to every hub. The analytics section no longer sells
  a camera number; `/camera-validation` carries a status line. Web pages allow zoom; `index.html`
  (the native app's entry) keeps the locked viewport (`renderRouteHtml(..., allowZoom)`).
- **New pages, generated from the app's own data, never written for the web:** `/exercises` and
  `/exercises/:slug` (the visible library in server/seed.ts plus the 32 drills of server/seed-data/library-review-2026-11-22.ts, 308 pages; cues are its instruction text, and a return-to-training drill shows the app's clinician caution word for word), `/sports`
  and 7 `/sports/<sport>-strength-and-conditioning` (Forge's season programs), `/ncaa-cara-hour-tracking`
  (the CARA code as it stands), `/about`. Run `npx tsx scripts/generate-public-library.ts` after editing
  the library or the season programs; `shared/public-library.test.ts` fails while the committed JSON and
  a fresh build differ, and refuses a cue the seed does not say. These routes live in
  `shared/public-library-routes.ts` (ALL_SEO_ROUTES), NOT in PUBLIC_ROUTES, which is on the first paint.
- **They are lazy chunks.** `PrerenderedOrSpinner` (App.tsx) redraws the server's markup until the
  chunk lands, so a visitor never sees a spinner over a page they are reading
  (`prerenderedHtmlFor` in lib/prerendered-boot.ts).
- **Proof is Scott's:** `shared/site-proof.ts` starts empty; an empty slot draws "[ADD PROOF]" only in
  development or with `?proof` in the address, never in the prerendered HTML. Never fill it with
  anything but real words given with permission.
- `sameAs` (App Store, Instagram) and `SITE_SUPPORT_EMAIL` are in `shared/site-facts.ts`;
  `FORGE_CONTACT_EMAIL` (the legal documents' address) is unchanged.
- **Speed:** screenshots carry width/height and 800w/1600w WebP srcset
  (`scripts/make-responsive-marketing-images.py`, sizes in `shared/marketing-images.json`), the hero
  preload has imagesrcset; a metric-matched "Barlow Condensed Fallback" face (size-adjust 67.46%, from
  fontTools); the signup chunk is fetched on "/" only when a pointer, finger or focus reaches a signup
  link. Eager budget 588 kB / 179 kB gzipped, cause in bundle-budget.test.ts.
- **The sport pages, same day, second pass:** all 20 sports with season programs have a page
  (`PUBLIC_SPORTS` in shared/public-library.ts is slug and name only, because the home page is on
  the first paint; what the generator needs per sport is in shared/public-sport-defs.ts). Each page
  shows every block, day, warm-up, set, rep, load and rest, the position versions, the girls'-team
  drills, the post-season guidance and the PubMed papers the programs cite (from
  server/seed-data/research-review). Each sport's data is its own file and chunk
  (shared/public-library/sports/<slug>.json, loaded by client/src/lib/sport-program-data.ts). The
  questions at the bottom are built from the program data by shared/sport-faq.ts and are the
  FAQPage markup word for word (sport-faqs.json). Titles are "<Sport> Strength & Conditioning
  Program | Forge" (60 characters or fewer). Print opens every day and prints dark on white.
  Exercise pages link to the sport programs that use them (`inSportPrograms`).
- **Third pass, same day:** each exercise page loads its own detail file
  (shared/public-library/exercises/<slug>.json, `client/src/lib/page-data-loader.ts`): how every
  season program prescribes it, the position swaps that use it, and the library's ExLib demo video
  (a picture until tapped, then youtube-nocookie). **Position pages:** `/sports/<sport>-strength-and-conditioning/<position>`
  for the 41 position or event versions that swap or add something (a version that changes nothing
  would repeat the sport page); the swaps are applied to the main work and the care drills added
  after it, as `shared/season-program-layers.ts` does in the app. `llms.txt` is generated with
  robots.txt and the sitemap (`llmsTxt` in shared/seo-files.ts): each line is a page's own title and
  description, opening with the home page summary (`FORGE_SUMMARY`, held equal to landing.tsx).
- **Not code:** http://www takes two hops because Render redirects at its edge before the server sees
  the request; one hop needs Cloudflare (or similar) in front of the domain.

## 2026-11-22: THE ATHLETIC TRAINER IS A KIND OF STAFF MEMBER, NOT A FIFTH ROLE

Scott approved it: a school's athletic trainer joins the program like an assistant coach (the head
coach's staff invite code, at signup or in Coaching Staff, "I'm joining as the athletic trainer"),
so the account is a `coach` on that staff and is scoped exactly as an assistant is (roster, team
narrowing). `coach_staff.staff_kind` ("coach" default | "athletic_trainer") is what makes them a
trainer; the head coach changes it in the Coaching Staff dialog (`PATCH /api/coach/staff/:id/kind`,
primary only by its WHERE clause). The role pgEnum is untouched. `shared/staff-kinds.ts`.
- **What a trainer may do:** read the roster and athlete pages (every coach GET), mark hurt or
  healthy, set or clear an assignment's return-to-training clearance and restrictions
  (`PATCH /api/coach/clearances/:assignmentId`, new, open to every coach on the staff, because the
  clearance could only be ticked while ASSIGNING, which a trainer may not do; shown on the athlete
  page as "Return-to-training clearance"), record injuries and range of motion, ask for and file
  medical documents (`/api/waivers/:athleteId`, unchanged), and message athletes.
- **THE GATE FAILS CLOSED** (`server/athletic-trainer-gate.ts`, the pure decision in
  `server/athletic-trainer-policy.ts`, mounted right after `setupAuth`, before every route): any
  POST/PUT/PATCH/DELETE under `/api/coach/`, `/api/billing/`, `/api/classes/` or
  `/api/my/season-assignments` is refused to a trainer (403 with `ATHLETIC_TRAINER_REFUSAL`) unless
  it is on `ATHLETIC_TRAINER_MAY_WRITE`, each entry with its reason. A coach write route added
  later is refused to a trainer until somebody allows it on purpose. The path is lower-cased first,
  because Express routes case-insensitively.
- **The client only hides** (`ATHLETIC_TRAINER_HIDDEN_NAV_HREFS`: Library, Billing, Branding,
  Devices, Weight Room, My Training) and lands a trainer on the roster instead of the dashboard;
  `/api/auth/me` carries `isAthleticTrainer`. A trainer who LEAVES the staff is an ordinary solo
  coach account again, same as an assistant who leaves.
- `server/an-athletic-trainer-cannot-build-programs.test.ts` discovers every write route under the
  gated prefixes and drives the decision against each, forbids the program, assignment, billing,
  branding and staff families from ever being allowed, and pins the mount order (two mutations
  caught: an allowed program route, the mount removed). `an-athletic-trainer-on-the-staff.itest.ts`
  (9 cases, real Postgres). Counsel question 29 (HIPAA business associate, state law, the
  documents); the feature is not held on it. Server plus client: `verify_build`.
## AGE DOES NOT MATTER IN THE WEIGHT ROOM: PROFICIENCY DOES (2026-11-22)

Scott: "underage athletes can do whatever they want, as an exercise professional, age doesn't matter
in the weight room, its about weight room proficiency, a 12 year old can back squat the bar if a) they
are strong enough to hold 45lbs on their backs, and b) they can show that they can do a back squat
correctly and safely, thats the only 2 things that matters." And: "yes change the line for the
underage athlete."

**Forge never filters, sorts, labels or caps an exercise or a load by an athlete's age.** What changed:
- The under-14 machinery is gone: `YOUTH_SAFE_MIN_AGE`, `keepForAge`, `heldBackForAge`,
  `YOUTH_HELD_BACK_NOTE`, `storage.programIsForYouth` / `knownAgeOf` / `youngestKnownAge`, the three
  `/programs/:id/youth-audience` routes, the picker's sort and note, the builder's row note, the care
  drills' filter, the tag editor's "Athletes under 14" control and display, and the season setup's
  under-14 note (replaced by `PROFICIENCY_LOADING_NOTE`, shown to everyone). The AI draft, the swap,
  the pain swap and drafted warm-ups offer the whole library (room rules unchanged).
- `exercises.youth_safe` STAYS (no destructive migration) and nothing reads it for a decision; the
  library-review seed data still writes it. `server/no-exercise-is-filtered-by-age.test.ts` is the
  ratchet (comments stripped; mutation-tested by putting a `youthSafe` filter back in storage.ts).
- The programming AI's age bands (children / adolescents / adults) are replaced by
  `TRAINING_READINESS_PRINCIPLES` and `SKILL_READINESS_PRINCIPLES` in storage.ts: load once the athlete
  can hold the weight and do the lift correctly and safely; technique first for anybody NEW to a lift;
  overuse and a stated growth spurt are about the body and the workload, never a birthday.
  `ageLineForAi` states the age as a number with no "MINOR" instruction.
- The 138 season programs' audience lines drop every age statement ("Not for athletes under 14",
  "(14 and older)", "high school"); the 65 that load a barbell say "Load a lift once the athlete can
  hold the weight and do the lift correctly and safely." Production holds them already, so
  `rewriteSeasonProgramAgeLinesOnce` (marker `season_program_age_lines_2026_11_22`) rewrites a stored
  description or layer note only where it still equals the old text
  (`server/seed-data/season-program-text-before-2026-11-22.ts`, frozen); an admin's edit is left alone.
- The Coaches Corner plyometrics lesson ("Strength Prerequisites, Young Athletes and Surfaces") and its
  quiz question 6 now judge a young athlete by landings, pain-free jumping and strength, never by age;
  recorded in `shipped-lesson-hashes.ts`. The other tracks' age mentions are research findings, not rules.
- Every season program training block carries a periodization phase (off-season block 1 accumulation,
  block 2 intensification, pre- and in-season realization, post-season active rest deload;
  `seasonBlockPhase`), and `fillSeasonBlockPhasesOnce` (marker `season_program_block_phases_2026_11_22`)
  fills it on stored programs where the block still has the file's name and no phase.

**NOT changed, on purpose, because they are law about DATA, not the weight room:** the under-13
guardian claim and card check, the date-of-birth gate, the privacy tiers and a minor's video retention,
the Anvil's adults-only rule, the guardian emails, and a minor not ticking their own clinician clearance
for a return-to-training program (`RETURN_TO_TRAINING_MINOR_SELF`, a medical attestation). Published
pitch-count guidance for young pitchers (`shared/throwing-workload.ts`, the pitching coach prompt) is
throwing workload, not a weight-room rule, and is unchanged. Client and server: `verify_build`.
## 2026-11-22: FORGE IN ENGLISH AND SPANISH, AND EVERY PAGE MOVES TOWARD IT

Scott: "can we have the athlete select which language they want, and the app automatically
translates? and they can go back and forth?" and "make sure every single page hits this, it won't be
translated perfectly yet as we aren't native spanish speakers." **Read `client/src/i18n/README.md`
before adding or changing any text a reader sees.** The foundation and the shell are done; the rest
of the app converts page by page against a ratchet.
- **The choice** is `users.language` (`en` | `es`, null = English; `shared/languages.ts`), picked in
  Account Settings by every role, saved by `PUT /api/account/language` (a self response with the
  flags), carried on `/api/auth/me`. **The top-bar flip** (`LanguageFlipButton`: AppShell, the
  guardian header, login, signup) shows the other language for this device until the app is closed
  and never changes the saved choice. Before sign-in the browser's language decides.
- **Rules for text:** the English IS the key, `const t = useT()` then `t("Save program")`,
  `t("{count} athletes", { count })`, `t.plural(n, one, other)`, `t.exercise(name)` for a Forge
  library name, `t.date`/`t.number`, `msg("...")` where a label is defined and `t(label)` where it
  is drawn, `translate(...)` outside a component. One whole sentence per key, never fragments.
  Missing keys fall back to English. **Never translate** a person's own words (use
  `<TranslatableText>`, which asks `POST /api/translate`, the fast model, cached in server memory
  only), a legal document (they stay English with one sentence above them; counsel question 30), the
  brand name, or a program's own branding words.
- **The ratchet** (`client/src/i18n/every-page-is-translated.test.ts`): a per-file count of untranslated
  reader-facing English in `client/src/pages` and `client/src/components`
  (`untranslated-baseline.json`, AST scan, comments never counted) may only go DOWN; every literal
  key must be in `es.json`; placeholders must match. Scripts: `scripts/i18n-wrap.ts <file>` (first
  pass), `scripts/i18n-missing.ts --json`, `scripts/i18n-baseline.ts` (rewrite after converting;
  `--top 20`, `--file`). Started at 7,477 across 353 files.
- **The Spanish catalogs are lazy chunks** loaded only when Spanish is on screen. `exercise-es.json`
  covers all 696 visible library exercises and drills (`every-library-name-is-translated.test.ts`).
  Exercise INSTRUCTIONS and cues have no catalog yet and show in English.
- **The weekly parent email** goes out in the guardian's `users.language`
  (`parent-weekly-summary-email.ts`, `WORDS`); every other email is still English.
- **Not done, named:** every page outside the shell (wave 2), the iOS native login screen (native
  code), server error sentences (shown through `translate()`, so a known one translates once it is
  in `es.json`), exercise instructions, and searching the library by a Spanish name. The AI
  translation path has not run against the real model here (no key in the sandbox). Client and
  server: `verify_build`.

## 2026-11-23: OVERWATCH LEARNS ITS SETTINGS BETWEEN TAKES, AND THE DETECTOR'S PHOTOS ARE ON ROBOFLOW

Scott: "a 1000 takes later and we can make the over watch a master videographer why aren't we?"
then "yes build it, and set up roboflow too".
- **During a take nothing changed**: overwatch judges each frame from that take alone with fixed
  settings, so a take still replays the same and it still owns no sensor (Rule #3).
- **Its three settings are now learned between takes, per lift** (`shared/overwatch-learning.ts`).
  The phone records, per box, what each object check measured (`AvOverwatchFrameLog` in the Swift
  plugin, shipped as `objectLock.frames` / `objectLockSecondary.frames`, declared in the schema).
  `npx tsx --tsconfig tsconfig.json scripts/overwatch-learn.ts [--write]` replays the lock-distance,
  plate-size and body-span checks on every sensor-paired take that carries a record, rebuilds the
  plate's scale, re-runs the real scale blend and scores it against the OVR
  (`client/src/lib/overwatch-learning-score.ts`). A lift gets a new numbered version in
  `shared/overwatch-versions-on-record.json` only with 3+ recorded takes and a setting that lowers
  the mean error on all of them AND held out. The bar dialog sends the newest version for its lift
  (registry values when none) and every capture records `calibration.overwatch.version`; the
  tracking report prints it. Run the script with `scripts/camera-memory.ts` each round.
- **What the replay cannot see**, stated in the module: what Vision would have tracked after a lock
  the phone broke, and the box on an abstained frame (counted as `unreplayable`). Only the plate
  votes in the scale, so dumbbell and bar takes are recorded, not scored.
- **Today: 0 takes carry the record**, so every lift reads "recording, not deciding yet". The first
  build with the Swift change is where it starts. Native: `verify_build`, then `beta`.
- **Roboflow**: private project "Forge Equipment Detector" (scotts-workspace-gnykq), all 266 photos
  from `prepare_dataset.py` uploaded with their YOLO boxes (244 labelled + 22 deliberate empty
  photos; 51 boxes running past the photo edge were trimmed by Roboflow). Training and the CoreML
  export stay as they are; Roboflow is for adding and correcting labels. Only Scott's own takes go
  there, never an athlete's or a minor's footage.

## 2026-11-23: BUILD 827 CARRIES THE DETECTOR RETRAINED ON OUTLINES

Run 826 was its `verify_build`, 827 the beta, both on `5cf37430`. Every training label is now the
tight box around an object's outline (`training-data/med-ball/outlines.coco.json`, from the
Roboflow project "Forge Equipment Outlines", cleaned and checked by eye). Val box size: plate
0.994 / relMAD 0.030, barbell 1.013 / 0.022 (old model: plate 1.011 / 0.056). The plate-tree
pole is no longer a barbell, the coloured balls in the ball rows are weighted baseballs, the cone
tops are unlabelled. **`COREML_BOX_LONG_EDGE_RELATIVE_MAD` stays 0.056 on purpose**: the val
split leaks frames of training videos, so no camera number moves until a filmed take's
`objectGate.plateBoxToExpectedRatio` earns a lower one. Read that field first on the next
filmed set. Details: `scripts/med-ball-detector/README.md`.

## 2026-11-23: THE EXLIB SHEET IS IN THE LIBRARY: 1,106 NEW EXERCISES AND 153 VIDEOS

Scott handed over "ExLib 1.0" (1,471 strength and conditioning rows, each with a YouTube demo):
"if we have it great works done, copy the video over ... add the exercises we are missing such as
the iso holds, and their videos". `server/seed-data/exlib-2026-11-23.ts` is GENERATED from it
(regenerate, never hand-edit): `EXLIB_EXERCISES` (1,106, created once by name, Forge-official,
not camera-eligible, Spanish names in `exercise-es.json`) and `EXLIB_VIDEOS_FOR_EXISTING` (146
exercises and 7 skill drills). `server/exlib-videos.ts` writes those videos ONCE (marker
`exlib_videos_2026_11_23`, at the very end of the seed because skill drills are created late),
replacing only a search placeholder or the channel backfill's own write, never a hand-set URL.
The matching rule: loading equipment (barbell, dumbbell, kettlebell, bodyweight) is the same
exercise when Forge has one plain entry; a bracketed variation (isometric hold, eccentric, chains,
banded ...) and equipment that changes the movement (landmine, Smith machine, flywheel, machine,
GHD ...) are their own exercises. Left out: the Testing sheet (49 protocols), 9 rows that are not
one exercise, and Sissy Squat and Decline Bench Press (retired by the 11-22 review). The room now
knows Smith Machine, Safety Squat Bar, Flywheel, GHD, Stability Ball, Slider, Hurdle, TRX, Rings.

- **2026-11-29: LIDAR IS ASKED FOR BY ALL EIGHT NATIVE TRACKERS.** It was wired into the bar and the
  jump only. `client/src/lib/lidar-floor-witness.ts` is the one helper the other six call. Kettlebell,
  med ball and swing: LiDAR votes in the scale (a lone read steps out, as on the bar). Mechanics:
  height stays the scale and LiDAR is recorded beside it; with no height ruler LiDAR supplies the
  scale. Sprint and sled: recorded only, they compute no scale. The first take of an open camera
  waits up to 1.5s at Record for the scan. Nothing has run on a phone; LiDAR's 0.06 is still
  unmeasured. `every-native-tracker-asks-lidar.test.ts` scans the dialog directory. See the STATUS
  BOARD in docs/camera-tracking-notes.md.
- **2026-12-07: AN ATHLETE BRINGS THEIR LIFT HISTORY FROM ANOTHER APP, LABELLED.** Scott: "pr uploads
  will be incorporated too, but make sure they are labeled, it's more for history ... Some apps don't
  offer export, screenshots?" Full Lift History has a "Before Forge" card and "Bring your history"
  (`client/src/components/lift-history-import-dialog.tsx`): the app's CSV or Excel export is read with
  no model when its date, exercise, weight and reps columns are found by heading
  (`shared/lift-history-import.ts`); screenshots (up to 10) or an unrecognised file go to the model
  (`server/lift-history-import.ts`, feature `lift-history-import`). The athlete matches each lift
  ("Bench Press (Barbell)" is tried as "Bench Press"; a flagged lift defaults to the best guess, marked),
  dates any undated set, then saves. Rows live in `imported_lift_records`, NEVER in
  `workout_set_entries`, so the percentile, cohort norms, leaderboards, trophies, PR digests, the camera
  and the Anvil never see them; `imported-history-stays-out-of-forge-numbers.test.ts` fails if any file
  but its module reads the table. Shown, always as "Imported from <app>": the best set per lift, volume
  by month, a dotted line on the trend, and "Best before Forge" under a lighter Forge PR. A whole import
  can be removed. Any athlete may use it (a record, not coaching). The model path has not run against
  the real model (no key here); the first real screenshot is its test. Client: `verify_build`.
- **2026-12-10: A PERSON CAN MOVE A DAY OR REMOVE A PROGRAM ON THEIR OWN CALENDAR, AND TWO BUGS OFF A USER'S
  SCREENSHOTS.** (1) "Data request failed ... /programs/477/chat ... Program not found": the AI panel asked for the
  chat of a Forge program the reader does not own (the route always answers 404) and the native first-failure alert
  showed it. `ProgramAiChatPanel` takes `ownedByReader` and never sends that request; it also asks nothing when a
  Free Agent's plan has no AI. (2) "Nothing prescribed for this day yet." was printed on a warm-up-only day; 50 Forge
  programs ("... Warm-Up (Quick/Full)", "... Game-Day Warm-Up") are warm-up only by design and none is empty. The
  sentence now shows only when the day has no warm-up either. (3) `server/own-calendar.ts` +
  `edit-my-calendar-dialog.tsx` ("Edit schedule" on the athlete, coach and admin own calendars): a program the
  reader added themselves (assignment athlete = assigner) lists its upcoming days with a date box, and Remove from
  calendar. A moved day is stored in `dateOverrides` under `"<program_day_id>@<calendar week>"`
  (`occurrenceOverrideKey`), so any cycle of a repeated program can move. Remove deletes the assignment when nothing
  was recorded; otherwise it sets the new `assignments.ended_on` / `skill_assignments.ended_on` and
  `resolveAssignmentDate` returns null past it (it now returns `Date | null`; every reader handles it). "Logged" means
  a set with data, a warm-up tick or a completed day: OPENING A DAY SAVES AN EMPTY LOG, which moves with the day and
  never blocks a delete. The calendar shows only the NEWEST program on a date (`reconcileOverlappingAssignments`), so
  a warm-up program and a main program added for the same dates hide each other; the dialog marks a hidden day. A COACH
  DOES THE SAME FOR A ROSTER ATHLETE ("Edit schedule" on the athlete's page,
  `/api/coach/roster/:athleteId/calendar/*`): only programs the coach's staff assigned, never one the athlete added
  themselves; the roster read (`getRosterAthleteForCoach`) is the gate, so another program's coach or a narrowed
  assistant gets 404; an athletic trainer is refused by the trainer gate; a parked athlete's days are not moved (the
  hold refusal), the program can still be removed; the athlete gets one in-app notification (`calendar_changed`, no
  email) per change. `own-calendar.itest.ts` (11 cases, five mutations caught); both screens watched in a browser at
  390px. Client: `verify_build`.
- **2026-12-10: THE WEIGHT ROOM STATION WITH A TABLET AT EVERY RACK IS BUILT.** Design, decisions and the
  built / not built / not checked lists are in `docs/weight-room-station/README.md`; read it before touching the
  station. A coach starts practice for a team (`/coach/weight-room`, Start weight room) and gets a code like
  CAL-5786. A tablet with NOBODY SIGNED IN opens Weight Room Entrance (`/weight-room`) and types it; the server
  gives it a token (hash stored, `weight_room_devices`) that opens that one practice and no other route
  (`server/weight-room-practice.ts`, header `x-station-token`, read only by the station's own routes). Every set
  goes through the 2026-11-21 station's merge and `storage.submitWorkoutLog` as the practice's coach, so a filmed
  set is never overwritten and two tablets add to each other. Shared rules (code, plates, kinds of lift, blocks)
  are `shared/weight-room-station.ts`. The older single-tablet station (`/coach/weight-room/station/:teamId`) is
  unchanged. iPhone: only the station turns sideways (`AppDelegate.weightRoomStationOpen`, set through
  `AppIconPlugin.setStationOpen` because a new Swift file would need adding to the Xcode project by hand).
  New tables: `weight_room_practices`, `_devices`, `_rack_places`, `_athlete_days`, `_set_marks`, `_guests`;
  three columns on `teams`. `weight-room-practice.itest.ts`, `shared/weight-room-station.test.ts`; every screen
  driven in a browser against real Postgres. Not run on a tablet or a phone.
- **2026-12-11: COACH AND FREE AGENT PLANS RUN 1 TO 12 MONTHS.** Scott, through another session,
  with the live Stripe prices already made (lookup keys `coach_per_athlete_Nmo`,
  `personalization_Nmo`, `coaches_corner_Nmo`, `video_storage_Nmo`, `free_agent_basic_Nmo`,
  `free_agent_ai_coach_Nmo`, `free_agent_ai_video_Nmo`, N = 2..12; month 1 is the env Price).
  `shared/plan-terms.ts` is the rule and the quote (`quoteCoachPlan`, the same numbers on screen
  and on the bill). The coach billing page has a plan builder (`coach-plan-builder.tsx`):
  athletes (never below the billed count), months, add-ons not already held (Full
  Personalization included at 50+, Coaches Corner at 100+), the total, and a box that must be
  ticked: "Removing athletes or pausing gives a credit toward your next bill. No refunds."
  (`agreedToCreditTerms`, 400 without it). Add-ons go on the plan's subscription at the plan's
  length and are granted on its handle. **More athletes mid-term are charged now for the months
  left (`always_invoice`); fewer are a credit (`create_prorations`); nothing is ever refunded.**
  The per-athlete line is found by PRODUCT, not one price id. **Pause** (`/api/coach/plan/pause`)
  stops collection on every live subscription, credits the unused share of the term to the Stripe
  customer balance (less any coupon's percent off), sets `users.planPausedAt`, and the team loses
  every paid tool (`PAUSED_ENTITLEMENTS`, `coachPlanIsPaidFor` false) until **resume**, which
  starts a fresh term. **Auto-renew** is on by default; off is `cancel_at_period_end`.
  `subscriptions.termMonths` records the length (null = 1). A Free Agent picks the same lengths
  on the plans screen. **Codes are monthly only**: Stripe's code box and Forge codes are offered
  on a 1-month plan, and a coupon is never put on a longer one (a 30-day code would make a
  7-month bill free). The billing portal is Stripe's default configuration; Stripe sends the
  renewal reminders. **Not run against real Stripe**: the first real multi-month checkout, pause
  and resume are their test. `server/coach-plan-terms.test.ts`. Client: `verify_build`.
  **COACH90 WORKS ON EVERY COACH PLAN** (Scott, same day: "90 days free for whatever roster size
  and plan length they choose"). A FREE-TIME code typed in the plan builder
  (`coachCheckoutCodeFor` in `server/promo-codes.ts`, `POST /api/billing/checkout/coach/code`)
  goes on the Stripe subscription as `trial_period_days`, never as a coupon, so it is the same at
  every length; the card is taken today, $0 is due, and the plan built is billed when the days
  end. The builder shows "Due today $0.00" and what the card is charged on that date. While the
  days last, "Change plan" on the billing page changes athletes and length in place
  (`changeCoachPlanDuringFreeTime`, no proration, free days kept, add-ons move to the new
  length); after them it answers with a sentence. A PERCENT-OFF code stays a monthly coupon and
  says so on a longer plan. The redemption is recorded when Stripe confirms the checkout.
  `coach90-works-on-every-plan.test.ts`. The Stripe promotion code named COACH90 (100% for some
  months) is NOT what the builder uses; only Stripe's own box on a 1-month plan would apply it.
- **2026-12-11: THE NINE STATION ITEMS, A LIVE OUTAGE, AND REPORT / STOP MESSAGES.** (1) **THE USERS TABLE MAY
  HOLD AT MOST 100 COLUMNS.** Postgres passes 100 arguments to one function, and a query that loads a user
  inside another row (`with: { athlete: true }`) names every users column as one argument. A 101st column
  (`plan_paused_at`) made teams and exercise lists fail on the live site with "cannot pass more than 100
  arguments to a function" (36 integration files red). The retired `gripWidthIn` left the table definition (the
  database column stays); `shared/the-users-table-fits-in-one-query.test.ts` counts the columns. A new users
  fact goes in its own table, or a retired column comes out. (2) Messages: Report on the other person's message
  (and on a parent's card), filed in the admin's Reported problems inbox under path `message:<id>` with ids and
  roles; Stop messages / Allow messages again per thread (`coach_message_blocks`), which stops BOTH sides while
  on (App Store guideline 1.2). (3) The nine station items are in `docs/weight-room-station/README.md`
  ("ADDED 2026-12-11"); test `server/weight-room-station-follow-ups.itest.ts`. The next App Store version is
  1.0.3 (`MARKETING_VERSION`); 1.0.2 was submitted on build 936.
- **2026-12-11: EVERY TRACKER READS ITS OWN RECORD; MECHANICS BLENDS ITS RULERS. Shipped with round thirty-seven
  (below).** Scott: "Make every camera system work on every lift, also make sure they are separate but
  equal." All fifteen tracker dialogs resolve `cameraTunablesFor` (the unplumbed list is empty); all eight native ones
  send overwatch's settings at Record and Stop and record `liftRecord` / `overwatch` in the export
  (`client/src/lib/take-record.ts`). New fields `maxPlausibleSprintSpeedYps` and `browserFrameSpeedGateMps`. Mechanics
  runs the shared ruler blend (its three scaled numbers move, unvalidated either way) and asks the detector for the
  drill's ball where the model knows it (`shared/drill-object-class.ts`). Test:
  `shared/every-lift-and-drill-is-separate-but-equal.test.ts`. Still open: no object class for sprint, sled or a flat
  jump (needs a retrain); the skeleton is bar-only; sprint and sled compute no scale; nothing learns on a drill until
  it is filmed beside a sensor. Not run on a phone. See the STATUS BOARD.
- **ROUND THIRTY-SEVEN, 2026-12-11: BENCH, DUMBBELL PRESS, ROW RIGHT THEN LEFT, AT 0.5x. READ THE STATUS BOARD ENTRY
  FIRST; it lists what works, what was tried and does not, and what is open.** OVR rules (Scott): the press skips its
  first 3 reps; the row is "Pendlay Row" on the OVR, 18 reps, the two near 0.5 m/s are set-ups, right 2-9, left 11-18.
  The right row saved 2 reps of 272.7cm: the wrist read 4.4m away for 2.4s before pull 1 and the excursion repair
  stopped at 1.5s. Fixed as rules: a jump of at least the athlete's height that comes back is repaired whatever its
  length; the scale is taken at the working hand on a bent-over one-arm lift (`workingHandDepth`, applied; right
  +11.8% -> -0.8%, left +9.3% -> -3.0%); when the count was met the lead-in is still tried and taken if its reps are
  clearly more alike (the right's eight were pulls 2-8 and the stand-up); a suspect take sends its skeleton frames.
  Steps: bench peak cap 1.45 and its first learned LiDAR version; press 3D 0.06 -> 0.07 (cost: press average 8.56% ->
  8.74%). OPEN: bench mean +22% (the wrists sit still at the chest, the slow start of each press is missing; window,
  margin, smoothing and plate-placing were all tried and do not move it); MediaPipe found nobody on 3 of 4 takes
  (the one-person model is now asked, and each take records why a read found nobody). Standings: bench 6.17% over 12
  sets, press 8.74% over 15, row 12.46% over 27.
- **2026-12-11: THE NEXT TAKE CAN BE FILMED WHILE THE LAST ONE IS READ.** `client/src/lib/take-read-queue.ts`: reads
  run one at a time; a recording made while a take is waiting for or in its read is not analysed live and is read
  from its file in turn; each take's state is its own. The five dialogs that close at Stop (bar, jump, kettlebell,
  med ball, swing) show a small note in place of the "Analyzing" cover and keep Start Set. Sprint, mechanics and
  sled are not changed (their dialog stays open for review). No Swift change. Not run on a phone.
- **2026-12-11: iOS RUN 943 FAILED AT "agvtool left App/Info.plist unreadable", AND IT WAS THE PLIST.** fastlane is
  not pinned (`ios/Gemfile`), and 2.243.0 (2.242.0 on run 942) re-reads Info.plist after setting the build number.
  Info.plist had two dashes in a row inside three comments, which is not valid XML. Fixed in the file;
  `shared/the-ios-plists-are-well-formed-xml.test.ts` keeps it. Never write "--" inside a plist comment. A lane
  that dies in step 12 within a minute has compiled nothing: read the job log before blaming the code.
- **ROUND THIRTY-EIGHT, 2026-12-14: SQUAT, RDL, BOX JUMP ON BUILD 947. READ THE STATUS BOARD ENTRY FIRST.** OVR rules
  (Scott): the box jump is "Jump Squat" on the OVR and its rep 1 is a set-up (reps 2-6); the RDL is "Deadlift". As
  filmed: squat -3.3% range, 0.0% mean, +17% peak; RDL -14.5% range, -30% mean; box jump mean +13.6%, hip peak +2.3%.
  The RDL's cause: the bar point is the middle of two wrists and the right wrist was misread up the arm at the bottom of
  the pulls (its arm 42-50cm against the left's 62-68cm); the plate travelled the full range and was never asked. Two
  new overwatch checks, per-lift lines, counted on every bar lift in `trace.handChecks` and acted on only by the RDL:
  `maxArmLengthMismatch` 0.15 (`arm-length-watch.ts`) and `plateOverHandsDisputeGrips` 0.08 (`PlateRiding` in
  `equipment-bar-point.ts`). Simulated on the stored take: +0.3% range, 0.0% mean, -3.3% peak; NOT run on a phone.
  Shared rules: a creep into a hold ends the rep (`creepStartBeforeRest`), a jump's apex needs two samples under it
  (`APEX_DESCENT_SAMPLES`). Squat: the peak read high because the reported speed differenced a moving average over
  unevenly spaced live frames; the squat now reads speed as a fitted slope (`speedLineFit` 1, per lift; peak +17% ->
  +3.7% with no cap; a 1.6 cap was tried and removed). RDL scale: first learned LiDAR version and the learned ruler
  trust (3D 0.09, shoulder 0.17, depth 0.3). Box jump: no number moved. Standings: squat 3.15% over 21 sets, RDL 6.53%
  over 19 (was 7.89%).
- **2026-12-11: THE BUILD TO FILM ON IS 947** (`a94d7c1`, version 1.0.3: round thirty-seven, every tracker on its own
  record, and filming the next take while the last is read). 945 was its pre-flight; 943 failed on the plist, 944 and
  946 were cancelled duplicates. Not run on a phone. Read the run list for anything newer.

- **2026-12-15: THE STEP GATE. A SETTINGS STEP SHIPS ONLY IF IT MAKES THE LIFT MORE ACCURATE ACROSS EVERY SET ON RECORD.**
  Scott: "only if it makes it more accurate, we're not just changing random shit." Rule #7 still means a step every take,
  but `client/src/lib/setting-step-gate.ts` decides which: average over all the lift's sets down, wobble not up, and held
  out still better. Every scale step is recorded in `shared/setting-steps-on-record.json`, and
  `a-setting-step-must-make-the-lift-more-accurate.test.ts` fails on a scale setting that changed with no step, or a
  latest step that no longer earns its place. Run `scripts/sweep-lift-setting.ts` to find a step; if none passes, the
  lift gets bug fixes only that round. Window and speed settings (velocity) are not in the ledger yet, so the gate covers
  the five scale settings. See the STATUS BOARD.
- **2026-12-15: THE TERMS ARE SIGNED WITH TYPED INITIALS WHEN AN ACCOUNT IS CREATED.** Scott, after
  signing up a coach: "it auto accepted terms of use? I never had to click through ... Make them put
  their initials." Signup, a coach's claim link and a guardian's invite each now require the Terms to
  be scrolled to the end (`useReadToEnd`, which takes a callback ref and a `textIsReady` flag so a
  scroller that mounts late or a "Loading..." line can never count as read) and two to five typed
  initials (`termsInitialsField` in shared/schema.ts, the same rule as the re-acceptance dialog).
  The server refuses a website signup without them (400, no account); the App Store build that
  predates the box (origin capacitor://localhost) is still let through with signed_initials null
  (`requireTermsInitials` in server/auth.ts) -- REMOVE that allowance once a build with the box is
  the live App Store version. Initials are stored in
  `consent_records.signed_initials` on the terms_of_service row; documentText stays the exact text.
  A Tier 1 claim row is the coach's attestation and carries no initials. Also: "organisation" is
  "organization" in every UI string and server refusal (US spelling; the reviewed legal documents
  are untouched). `the-terms-are-signed-with-initials-at-signup.itest.ts`. Client: `verify_build`.
- **ROUND FORTY, 2026-12-15: BENCH, DUMBBELL PRESS, SINGLE-ARM ROW RIGHT THEN LEFT. READ THE STATUS BOARD ENTRY FIRST.**
  OVR rules (Scott): the press is "Push Press" on the OVR, skip its first 3 reps; the row is "Pendlay Row", 17 reps, rep 9
  a set-up, right reps 1-8, left 10-17. Two shared rules: a rep starts the last time the bar leaves the bottom
  (`lastDepartureFromBottom`, bench rep 1 0.29 -> 0.71, the set 0.59 -> 0.68 against 0.695) and a last phase that starts
  1.5 rep-lengths from where the reps start is not a rep (`trimDisplacedTrailingPhases`, the press's set-down). Steps:
  bench shoulder floor 0.18 and plate bias 1.05 (`plateScaleBias`, the near plate reads low), press peak cap 1.58, row peak
  cap 1.6. Standings: bench 6.22% over 13 sets, press 8.54% over
  16, row 11.76% over 29. The filming-guidance card is gone (Rule #1). Not run on a phone.
- **ROUND FORTY-ONE, 2026-12-15: SET 2 OF BENCH AND PRESS ON BUILD 959. READ THE STATUS BOARD ENTRY FIRST.** Bench: the
  wrists were lost at the chest, 7 of 8 at -31.6%; overwatch now reads the set from the plate's own track when the hands
  miss the count and the plate meets it with reps more alike (`chooseBarTrack`, shared); 8 of 8, -9.6%; step plate bias
  1.06. Press: press 1 glued to the clean and the set-down counted; the count-met rescue now takes a candidate nearer the
  count outright; 8 of 8; step depth 0.8; the remaining +23.7% is perspective (hand travel 1.68x set 1, body 1.35x), now
  recorded as `body3DRuler.wristDepthAbove/BelowShouldersM`. Row set 2 was held on the phone through the redeploy and arrived later: right +0.2%, left +3.9%, 8 of 8 each; step 3D 0.196. **My push of the
  multicam test redeployed the server 20:05-20:07 UTC while Scott filmed: do not push to main during a filming session.**
- **2026-12-15: THE 0.5x-WITH-LiDAR TEST IS BUILT AND QUEUED (no beta; Scott: "build the test but queue it").**
  `AvMultiCamProbe` in AvBodyTrackingPlugin.swift: the phone's own list of camera pairs it can run at once, and once per
  app launch a one-second live try of 0.5x video beside LiDAR depth inside the floor scan's pause. Export field
  `trackingDiagnostics.recording.multiCam`. Records only. It ships in the next beta; until then it is on main and
  passed `verify_build`.
- **RULE #2 IS ENFORCED BY A STOP HOOK (2026-12-15).** Scott, after round forty was handed over with an "OPEN" list: "I
  told you twice leave nothing open." `.claude/settings.json` runs `scripts/hooks/no-open-findings.mjs` whenever a session
  tries to end a turn: a last message that reports something as open, unfixed or waiting on another take is refused unless
  each such item is a line starting "NO FIX:" with what was tried, the measurement, and what the next take must record.
- **2026-12-17: BUILD 976 CARRIES A RETRAINED OBJECT DETECTOR** (`8f174d51`; 975 was its pre-flight). Trained on
  the cleaned outlines (249 scrap outlines and the plate tree labelled as a barbell removed) plus 600 synthetic
  plates (`synth_plates.py`, real plates cut from our own photos, exactly tight boxes). On the 41 held-out photos
  its box size matches the old model's within noise and it finds plates 87% of the time against 83%. No camera
  constant moved. What proves it: `objectGate.plateBoxToExpectedRatio` and `objectDetection` on the next filmed
  bar lift. Comparison table in `scripts/med-ball-detector/README.md`.
- **ROUND FORTY-TWO, 2026-12-17: FIVE SETS EACH OF BACK SQUAT, RDL, BOX JUMP (30in box) ON BUILD 976. READ THE STATUS
  BOARD ENTRY FIRST.** OVR rules (Scott): RDL is "Deadlift", all 8 reps; box jump is "Jump Squat", skip rep 1 (reps 2-6).
  Squat within 4% on every number of every set. RDL scatter -17% to +15% on range (LiDAR and the 3D pose err together; the
  fix is LiDAR running through the take). Box jump peak +13% with the rise +4%. Two shared bug fixes: a count-trimmed rep
  the camera did not see goes before one it saw (RDL set 3), and a too-long flight that held still then rose restarts
  from the stillness (box jump set 5's lost jump). And a retake now clears the set's "already sent" mark (RDL set 5:
  an empty first take was saved, so the real take's bar path was never sent; Scott's debug console showed it). Steps through the gate: RDL depth 0.28, squat shoulder floor 0.195; box jump
  none (no ledger rows). Ledger rows `2026-12-17-*`, fixture `ovr-2026-12-17-export.json`, test `round-forty-two.test.ts`.
  Five full sets per lift worked: one export download held all 15 captures.
- **THE LEG TAKES ARE PINNED UNTIL LEGS ARE FILMED AGAIN (Scott, 2026-12-17: "make sure the fixes you did today last
  until Monday ... we've been going in circles").** `the-legs-hold-until-they-are-filmed-again.test.ts` fails if a change
  moves any 12-17 squat or RDL take's reps, range, mean or peak, or a leg lift's own settings. On an upper-body day, a red
  here means a shared rule moved the legs: keep the change off them, or re-record with the take and the amount named in the
  commit. Never re-record only to get green. Do the same for each day's lifts: pin them until they are filmed again.
- **2026-12-17: THE REP RULES' CUTOFFS ARE PER LIFT; THE RULE CODE IS SHARED.** Scott: "Every lift gets separate rules
  until we find a bug then it gets fixed for everything?" Yes. The seven cutoffs that lived inside `summarizeTrackedSet`
  (blip duration, rack-move size, speed and duration at the ends, mid-set overlong and oversized, isolated run) are fields
  in each lift's record (`phantomDurationRatio` ... `isolatedRunMaxFraction`), copied at their old values, so nothing moved.
  Tune a box squat's or an incline bench's cutoff in its own `FITTED_OVERRIDES` entry; the back squat and flat bench are
  untouched. A bug in the rule code is fixed once for every lift, and must keep every pinned take green:
  `the-legs-hold-until-they-are-filmed-again.test.ts` (12-17) and `the-upper-body-holds-until-it-is-filmed-again.test.ts`
  (12-15). When a day's lifts are filmed again, re-pin them from that day's export.
  `a-bench-change-never-moves-the-legs.test.ts` proves it, not in theory: it pushes eight bench-only settings far
  off, the bench takes move, and every squat, RDL, press and row take reads exactly the same. The bench stays locked
  until it is filmed again (Tuesday, Scott, 2026-12-17).
- **2026-12-17: THE DEPTH NOTE.** Scott: "Hey we noticed you were 6 inches higher this week on back squat". Under a
  filmed exercise on the workout screen, one grey line: "Range of motion 6 in less than last time (Dec 17)" plus the
  camera caveat (`client/src/components/depth-note-line.tsx`, rule in `shared/depth-note.ts`, last session from
  `GET /api/athlete/previous-range-of-motion` / `storage.getPreviousRangeOfMotion`: own sets, same exercise only, the
  most recent earlier day with filmed sets). Says nothing unless the change is 15% of last time AND 5cm, so camera
  scatter is never a note. Inches for a lbs lifter, cm for kg. `the-depth-note-reads-the-last-session.itest.ts`.
- **2026-12-17: A TAKE TEACHES THE SKELETON ONCE. IT HAD BEEN TAUGHT ON EVERY SAVE OF ITS DAY.** Scott: "why has it never
  been saved? ... my limbs don't suddenly get longer or shorter." It was saved, too often: `submitWorkoutLog` folds every
  set of the day on every save, and the screen saves after every set and edit, so one take filled the 25-reading
  history. The 12-17 export: femur per lift 0.43 / 0.45 / 0.49 / 0.55m, each "26 takes, spread 0"; the forearm and shin
  refused on all ten leg takes against bones settled on one take. Fix: `takeTeachingKey` (day, slot, set, store, bones)
  on `bodyModel.skeleton.taughtTakes`; a re-save teaches nothing, a retake does. `repairRepeatedBoneReadingsOnce` (seed,
  marker `repeated_bone_readings_2026_12_17`) keeps one copy of each stored reading, so bones count their REAL takes and
  most will need three more takes to settle again. `a-take-teaches-the-skeleton-once.itest.ts` (removing the check gives
  five copies of one reading). A reading that disagrees with a SETTLED bone is still refused at 3%; with the copies gone a
  bone settles on three real takes, not one.
- **2026-12-17: THE CAMERA OPENS ON 1x AGAIN.** Scott: "60fps will drop our accuracy ... let's just make 1x the default
  again. That way we can run 120 for accuracy and lidar." His phone runs 0.5x and LiDAR together only at 60fps (the
  multi-camera probe, `recording.multiCam`). Whether LiDAR's own camera gives 120fps video WITH depth is not known: the
  probe now records `devices.lidar.maxFpsWithDepth` / `formatsWithDepthAt120` / `sizeAtMaxFpsWithDepth`. Read those on
  the first export before building LiDAR through the whole take.
- **2026-12-18: THE OWN-CLIP READER: THE CALIBRATION ACCOUNT'S OWN SET VIDEOS, READ BY A KEY.** Scott: "can you build that
  in that just my one admin video storage you can see?" `server/own-clip-reader.ts`:
  `GET /api/own-clip-reader/clips?from&to` lists that account's own sets with a video, and
  `GET /api/own-clip-reader/clips/:entryId/video` streams one. It is OFF (404) unless both `OWN_CLIP_READER_KEY` (12+
  characters, a secret Scott makes) and `OWN_CLIP_READER_USER_ID` are set on Render, and it reads only that account, only
  while it is an admin; another person's set id answers 404 in SQL. The key travels in the `x-clip-reader-key` header,
  added by the session's network proxy (request_credential for forgeperformancesystems.com), so it is never in the repo,
  a log or a chat. Every read is in the record-access log. Clips pulled for a test stay in the session scratchpad and are
  deleted after; never into the repo or Roboflow. `the-own-clip-reader-sees-one-account.itest.ts`. Server only.
- **2026-12-18: RTMPOSE, A THIRD SKELETON, RECORDED ONLY.** Scott approved. Every native tracker's saved clip is read by
  RTMPose-m (OpenMMLab, Apache-2.0; `client/public/models/rtmpose-m-body7.onnx`, weights stored float16, see the README
  beside it) after Apple and MediaPipe, cropped around Apple's joints, in an 8s budget, through onnxruntime-web
  (`third-skeleton.ts` pure, `third-skeleton-runner.ts`, `rtmpose-reader.ts` loaded on demand, started in
  `use-av-body-tracking.ts`). It writes `recording.thirdSkeleton` (schema declared): wrists seen, longest unseen per joint,
  the leg ruler in trace units, `legRulerScale` once thigh and shin have settled, and agreement with Apple's and
  MediaPipe's wrists. **It votes in nothing**: `the-third-skeleton-never-votes.test.ts` fails if any file but the ones that
  build, carry or declare it names it. A failure or a slow phone records why; the take saves as before. Whether the leg
  ruler earns a vote is decided on the accuracy ledger, not on the two takes that motivated it. Not run on a phone.
  **Build 982** (beta, `24dd89b6`) carries it. The vite 6.4.5 -> 6.4.6 audit fix after it (`ee3fab2a`) passed `verify_build`
  as run 983 and rides the next beta.
- **2026-12-21: THE BENCH IS READ FROM THE PLATE, MEASURED BY ITS OWN HEIGHT. READ THE STATUS BOARD ENTRY FIRST.** A plate
  reader runs the detector on the saved clip in the web view (`plate-reader.ts`, `plate-reader-runner.ts`, model
  `client/public/models/plate-reader.onnx`), `plate-ruler.ts` follows the plate that moves and turns its top edge and its own
  45cm height into a bar path in metres, and `plate-ruler-read.ts` decides between that reading and the hands'. Per lift:
  `plateRulerLeads` (Bench Press 1, every other lift 0; both readings are recorded on every plate lift as
  `calibration.plateRuler`, the read itself as `recording.plateReader`). On the five 12-18 bench clips, in a real browser:
  8 of 8 on all five, range +0.6 to +4.1% of the OVR (as filmed -21.5 to +36.9%, one set 7 of 8); mean speed +6 to +13%.
  Chosen on those same five sets, not run on a phone, no Swift change. Test `plate-ruler.test.ts`, fixture
  `plate-reads-2026-12-18-bench.json` (boxes only). Not built from the 12-20 plan: the per-frame wrist/plate handoff, the
  spotter test, the dumbbell lock, the row's detector frames.
  **THE BUILD TO FILM ON IS 987** (`06febf1`, 2026-12-21; 986 was its pre-flight on the first commit). The cut-short
  case (the quick pass alone, a slow phone) read +0.3 / -4.3 (7 of 8) / -3.0 / -3.3 / -12.1% on the five clips. First thing
  to read on the next bench export: `recording.plateReader` and `calibration.plateRuler`.
- **2026-12-21, LATER: PRESS AND ROW. READ THE STATUS BOARD ENTRY FIRST.** No take filmed. (1) **A learned LiDAR version
  belongs to one lens** (`LidarLens` in shared/lidar-learning.ts; ledger rows carry `lidarLens` from 12-18, older LiDAR
  rows are 0.5x). The press's 0.5x version over-corrected every 1x set; the learner adopted
  `lidar-dumbbell-shoulder-press-v2` for 1x: the five 12-18 sets 10.17% -> 7.01% (8.62% held out), standing 9.29% ->
  8.56% over 22 sets. A lift with no version for the take's lens keeps the one it has. (2) **`driveDistanceFromRaw`**,
  a per-lift switch, 1 on Bench Press, Dumbbell Shoulder Press and Single-Arm Dumbbell Row, 0 on the legs: a rep's mean
  speed divides the raw travel, the series its range is read off (the smoothed travel ran 3.2-6.7% long on all twenty
  12-18 takes). Bench from the plate: mean +6-12% -> +1-7%. Row: lean +4.9% -> +0.5%. Reps and ranges do not move. The
  12-15 upper-body pin, five press ledger rows and six older velocity assertions were re-recorded with the reason in
  each file. Not run on a phone. Open, each a NO FIX line on the board: the row's left-arm mean (+10% on two sets), the
  last row rep running into standing up, the row's dumbbell missed by the detector, the spotter lock.
  **THE BUILD TO FILM ON IS 989** (`426969c`, 2026-12-21; 988 was its pre-flight). It carries 987's bench plate reader as well.
- **2026-12-21, EVENING: OVERWATCH'S FRAME-BY-FRAME RULE IS BUILT FOR EVERY TRACKER AND LEADS ON NO LIFT YET. READ THE
  STATUS BOARD ENTRY FIRST.** Scott: "the one with the most confidence wins the frame as long as it's correct ... If they
  are even confidence they both win". `client/src/lib/frame-handoff.ts` (the rule), `frame-handoff-read.ts` (the bar
  tracker's sources and the decision), `frame-handoff-native.ts` (the record every native tracker writes from the shared
  hook), `frame-handoff-learning.ts` (per-lift trust, learned held out). Each wrist is a source of its own; an object has
  to move with the lift before it may win a frame, however sure the detector is. Per lift: `frameHandoffLeads` (0
  everywhere: on the twenty 12-18 takes it matched the current readings and did not beat them), `handoffHandTrust`,
  `handoffObjectTrust`. Export: `calibration.frameHandoff` (bar lifts, in metres, with a per-frame log) and
  `recording.frameHandoff` (all eight trackers, picture units). Bench: `plateRulerBias` 0.975 (the plate's reading ran
  2.5-3.3% long on all five 12-18 sets; held out 2.46% -> 1.61%). All twenty 12-18 upper-body takes are pinned
  (`the-upper-body-of-12-18-holds-until-it-is-filmed-again.test.ts`). Expected start for the next bench: range about 1
  to 2% from the OVR. Not run on a phone.
- **2026-12-21, LATER STILL: THE SPOTTER LOCK AND THE ROW'S DUMBBELL FRAMES. READ THE STATUS BOARD ENTRY FIRST.** When two or
  more people hold the bar and follow it, the lifter is the one under it (shoulders at or below the hands), not the one
  whose hands travelled most (`the-lifter-among-several-people.ts`; export fields `afterTheTake.handsAtTheBar` /
  `decidedBy`, per person `followsTheObject` / `shouldersOverHands`). Synthetic frames only; no clip on record has a
  spotter. 61 row frames with whole-dumbbell boxes are in Roboflow (forge-equipment-detector-v3, tag
  `row-2026-12-18-to-check`) for Scott to check; no training run was started.
  **THE BUILD TO FILM ON IS 991** (`a931903`, 2026-12-21; 990 was its pre-flight on `fa12592`). It carries 989's press and row work and 987's bench plate reader.
- **ROUND FORTY-FOUR, 2026-12-21: FIVE SETS EACH OF SQUAT, RDL, BOX JUMP ON BUILD 991 AT 1x. READ THE STATUS BOARD ENTRY FIRST.**
  OVR rules (Scott): RDL is "Deadlift", all 8 reps; box jump is "Jump Squat", skip rep 1; set 2 of every lift had a second
  person in the picture on purpose and is not scored. Squat range within 2% and peak within 5% on all four clean sets; its
  mean read 9.2% high and reads 7.6% with `driveDistanceFromRaw` 1 (12-17's five sets 2.2% -> 0.8%). RDL range -8.9 to +5.9%
  (scale; no setting earns). The 12-17 scale steps (squat shoulder 0.195, RDL depth 0.28) no longer earn and are withdrawn.
  New learned LiDAR versions at 1x for squat and RDL. A box jump set with a blank box height reads the set before it. Each
  person's path is recorded when several are in view. The legs are pinned again from today's sets
  (`the-legs-of-12-21-hold-until-they-are-filmed-again.test.ts`); the 12-17 pin stays. Four NO FIX lines on the board (RDL
  scatter, box jump hip peak, squat mean, a person crossing in front). Not run on a phone.
- **2026-12-22: LIDAR'S FLOOR READING IS BEING CHECKED THREE WAYS, AND THE CAMERA LEARNS THE ATHLETE'S DUMBBELLS. ALL
  RECORD-ONLY. READ THE STATUS BOARD ENTRY FIRST.** (1) `lidarFloorDepthAtFeet` reads the floor's depth at the feet
  straight off the Record depth picture (`lidarFloor.feetSpotAnkleDepthM`, beside `distanceM`). (2) The depth picture
  is saved with the take (`lidarFloor.sceneGrid`). (3) A later take of one open camera scans the floor again at Record
  (`lidarFloor.recheck`); the first scan still gives the distance. CORRECTED the same day (round forty-five): every set
  opens its own camera, so this never fires; `lidarFloor.previousTake` is the take-to-take comparison. Not at Stop: a new camera pause there is unproven and
  could collide with the next take. (4) `shared/held-object-memory.ts`: each take teaches the size of the dumbbell at
  that weight into `users.bodyModel.heldObjects`, once per take; the phone records the scale that size gives
  (`calibration.heldObject.learned`). None of it votes until it is scored against the OVR. Not run on a phone.
- **ROUND FORTY-FIVE, 2026-12-22: FIVE SETS OF BENCH, FIVE OF DUMBBELL PRESS, FIVE PAIRS OF THE SINGLE-ARM ROW ON BUILD 1000
  AT 1x. READ THE STATUS BOARD ENTRY FIRST.** Sets 1-2 in a jacket, 3-4 in shirt and shorts, set 5 with a second person in
  the picture; nothing left out (Scott: "we don't know what an athlete will be wearing but we have to be prepared for
  anything"). OVR rules (Scott): bench all 8 reps; press ("Push Press") the last 8 OVR reps of each set; row ("Pendlay
  Row") drops every rep under 0.8 m/s, the first 8 kept are the right arm, the rest the left, set 3's left is OVR reps
  10-16. Range as saved: bench jacket -45.7% and a 3-of-8 set, shirt -7.4 / +3.6%, second person -7.0%; press +3.2 to +7.4%
  on sets 1-4, +20.8% with the second person; row -3.3 to +12.7%, every take 8 of 8. Fixed the same day ("Fix storage
  first", "Fix all in order"): per-set RPE and right side first (`db36f186`), offline storage (`4e716c55`, `62af869b`), the
  bench plate reading (`548dd36d`), record size and the LiDAR take-to-take record (`5a0a89ee`). Steps through the gate:
  bench depth 0.105, press 3D 0.08, row depth 0.9. Standings: bench 6.26% over 16 sets (was 6.49% over 14), press 8.30%
  over 27 (8.56% over 22), row 8.30% over 51 (8.96% over 41). 17 ledger rows `2026-12-22-*` (bench sets 1, 2, 5 have none:
  their ranges were not made by the blended scale). All twenty takes are pinned
  (`the-upper-body-of-12-22-holds-until-it-is-filmed-again.test.ts`); the 12-18 and 12-15 pins stay. Eight NO FIX lines on
  the board. The build to film on is still 1000: runs 1002 and 1003 were `verify_build` only, so none of the day's fixes
  is on TestFlight.
- **2026-12-22, EVENING: DEPTH THROUGH THE WHOLE TAKE IS BUILT AND RECORDS ONLY. READ THE STATUS BOARD ENTRY FIRST.** Scott:
  "Build depth and put it in". The debug console has a "Depth" button (kept on the phone, off by default). On, a 1x take is
  filmed on the LiDAR camera at 60 frames a second and the distance at each wrist, ankle, shoulder, hip and the object's
  box is read on every live frame (`AvDepthThroughTake` in the plugin, `client/src/lib/depth-through-take.ts`, export
  `recording.depthThroughTake`). It votes in nothing until it is scored against the OVR. Same evening: dumbbell press peak
  cap 1.52, saves send only what changed, the debug console keeps failure lines, the lock's per-frame record is packed.
  Not run on a phone.
- **2026-12-22: THIRTEEN MED BALL THROWS CAN BE FILMED (66 filmable exercises, 266 filmable things; corrected 12-23: the fourteenth name, "Rotational Med Ball Scoop Throw", is a hitting DRILL in the skill library, not an exercise, which is why the deploy promoted 13).** Scott: "they
  already exist as exercises just give me the option to track them with video". Added to
  `CANONICAL_VIDEO_ELIGIBLE_NAMES` in server/seed.ts (chest passes, overhead throws, rotational and scoop throws); the
  seed promotes them on deploy, and the med ball tracker films them (`resolveTrackingMode`). Medicine Ball Slam is left
  off (no release speed). The tracker has been beside a sensor once and is uncalibrated.
- **2026-12-23: THE VIDEO HOME, IMPORT AND "SEND TO ATHLETE".** Scott: "a way to just take a video of whatever's in front
  of you" and, for a coach at a computer, "save their edits, and then email ... the athlete". `/coach/video`,
  `/admin/video`, `/athlete/video` (`client/src/pages/video-home.tsx`, rules in `server/video-home.ts`): film (the
  recorder with `uploadNow`) or import a clip, or pick an athlete's clip, and it opens in the review editor on that ONE
  clip (a review with no right side; the server already allowed it). Who may open and add is answered by
  `GET /api/video-home/access`: coach and admin open it, a Free Agent opens it, a coached athlete does not; adding needs
  the camera the account already has; an athletic trainer reads only. A clip added here is an `own_video_clips` row:
  `ownerId` and `aboutAthleteId` (a coach must say who it shows, or nobody). Imports go to the gated `own-clips`
  directory. A clip that shows an athlete is refused when their camera collection is off or (a minor) no parent or
  guardian video consent is on file, may only go in a review about that athlete, and is removed with that athlete's
  footage (withdrawal, deletion, the minor windows of 30 and 90 days, run by the nightly retention job).
  `POST /api/coach/video-reviews/:id/send` shares the review in the app and emails a sign-in link (no public link):
  adult -> the athlete; 13 to 17 -> the athlete and the linked guardian; under 13 -> the guardian only; the answer says
  `emailed` or `in_app_only` per recipient. `/athlete/video-reviews/:id` and `/guardian/video-reviews/:athleteId/:id`
  are new routes: the share notification had pointed at the first since it was written and nothing answered it. Also
  fixed: a comparison that used a reference clip could not be saved (both clips were sent as "set"), and the video
  analysis card said "Forge keeps no copy". `server/video-home.itest.ts` (18 cases, seven mutations caught). Watched in
  a browser at 1280px and 390px on a local server; not on a phone, and the email was not sent for real.
- **2026-12-23: ONE EDITOR TOOLBAR ON EVERY CLIP, SAVED WITH THE REVIEW.** Scott: "be able to edit everything, give me
  an undo button too". The saved-review editor (`video-review-editor.tsx`, `review-stage.tsx`, pure rules in
  `client/src/lib/review-geometry.ts`, `review-history.ts`, `review-recording.ts`) has Select (move or delete one mark),
  Angle, Set the scale and Measure, Joint angle, Stopwatch, Grid (off / thirds / fine), plumb and floor lines, undo and
  redo (buttons and Ctrl/Cmd+Z), "show for N seconds", speeds 0.1x to 2x, frame step, loop, zoom, pan, flip and quarter
  turns, marks on either clip, and a skeleton on any clip (saved one first, else MediaPipe reads the clip;
  `use-clip-skeleton.ts`, a coach asks the coach frames route). New event kinds `measure`, `calibration`, `stopwatch`,
  `view` and optional `clock` / `videoT` in `shared/video-review.ts`; an old review replays as before. Voice-over: a mark
  made while talking keeps the video time it was drawn at, and pauses, speed changes and jumps are logged. A measured
  length is labelled as the maker's own measurement, not a Forge camera number. Driven in a browser at 1280px and 390px;
  not on an iPhone. The export does not draw zoom, flip, turn, grid or skeleton. `the-review-editor-tools.test.ts`.
- **2026-12-23: 76 SPORTS, ONE SPELLING EACH.** Scott: "make sure those names show up everywhere, especially in our
  exports for data the admin can create". `SPORTS` in `shared/exercise-taxonomy.ts` is the one list (A to Z, Other last);
  signup, the claim link, the profile editor (now a picker, it was a typed box) and the exercise and drill pickers read it.
  A sport is stored as text, so `canonicalSport` gives every saved sport the list's spelling ("xc", "cross country" ->
  "Cross Country"; an unlisted sport is kept as typed) in the signup, claim, profile, coach-edit, intake and program
  validators; `server/sport-spellings.ts` re-spells stored rows on deploy; the admin query filter and the platform trends
  match either spelling. Adding a sport = one line in `SPORTS` plus its Spanish name in `es.json`
  (`shared/every-sport-has-one-spelling.test.ts` fails without it). `PUBLIC_SPORTS` (the public sport pages) is a
  separate list of sports that have season programs. Not watched in a browser.
- **2026-12-23, LATER: THE NINE FOLLOW-UPS TO THE VIDEO AND SPORTS WORK.** Scott: "Yes build 1-9". (1) A saved review
  can be DELETED by the person who made it (`storage.deleteVideoReviewByAuthor`,
  `DELETE /api/coach/video-reviews/:id` and `/api/athlete/self-reviews/:id`, `delete-review-button.tsx`, two taps).
  Its voice-over and exports go; a clip uploaded only for it goes unless the Video page or another review still holds
  it; a set, skill or reference clip is never touched. No route deleted a review before. (2) The guardian review
  routes use `requireGuardianAccess`, so a parent whose own account is a coach or athlete opens the emailed link;
  `reviewLinkTarget` picks the guardian route from the address, not the role. (3) The deploy log always prints
  "Stored sports: checked N ..." (`alignStoredSportSpellings` returns counts). (4) The admin query shows the list's
  spelling of a sport in its rows and CSV. (5) "Rotational Med Ball Scoop Throw" is a hitting DRILL, not an exercise,
  and left the filmable list (66 exercises); the three pitch-count exercises (Bullpen, Pitching (Game), Catching
  (Game)) were filmable by omission and are set not filmable where no answer was on file
  (`seed-throwing-exercises.ts`). Checked: signup and profile sport pickers and the whole Video flow on the live site
  (headless, desktop); the admin query and the Delete button on a local server. Not checked on a phone.
  Review editor, same day: a clip's saved skeleton is found by clip PATH (`getSetClipFramesByPathForAthlete`,
  `/api/coach/roster/:athleteId/clip-frames-by-path`, `/api/athlete/clip-frames-by-path`), so a review started from
  the Video page draws it; the loop is saved in the `view` event (`loopFrom`/`loopTo`) and the player repeats it;
  the stopwatch and cues go on either clip; the export draws zoom, pan, flip, turns, grid, plumb and floor lines and
  the skeleton (`paintReviewClip`), proven on one single-clip export in headless Chromium. An overlay-mode review
  still exports side by side.
- **2026-12-23, EVENING: SIX COMPARE TOOLS.** Scott: "Upload an athlete and maybe a pro athlete and look at them side by
  side with angles and matching the time? Can we slow down time? Maybe an easy slider ... Fast click to make it return
  to normal speed", and on pro footage: "I don't care about rights ... instructional use only". (1) **Speed slider**
  (0.07x to 2x, a 1x button, Hold to slow) and (2) a **frame wheel** (drag = one frame per notch, both clips), one pair
  of controls (`playback-controls.tsx`) on the compare screen, the review editor and the player. The slow end is 0.07x
  because a browser THROWS on a rate under 0.0625x; never hand a video element less. (3) **Match more than one moment**
  ("Match this moment" on the compare screen): `SyncMarks.points` in `client/src/lib/video-sync.ts`; between two matched
  moments the follower's speed is stretched (`linkRate`, `followerPlaybackRate`) so both clips reach each together; one
  mark is the old single offset. Saved with a review in `video_reviews.sync_points` and replayed by the editor and
  player (`savedRightTime`, `savedRightRate`). (4) **Auto-match** (`client/src/lib/compare-moments.ts`): start, turn
  and finish of the first rep, read off hips-over-ankles or hands-over-shoulders IN TORSO LENGTHS (a lifter walking
  toward the camera is not a rep), only on a tap, cleared with one tap. (5) **Joint angle on both clips** with the
  difference, read on the better-seen side of the body; a clip with no saved skeleton is read on the device, ONE READ AT
  A TIME (`oneReadAtATime` in use-clip-skeleton.ts: two at once break the shared reader). A skeleton's times are
  milliseconds from the iPhone and seconds from the browser (`secondsPerFrameTick`). (6) **Forge reference library**:
  an admin uploads model clips at `/admin/reference-library` (`server/forge-reference-library.ts`,
  `reference_clips.is_forge_library`); every coach sees them in the picker's Reference tab, a Free Agent sees only
  them; any review may use one; they pass to another admin if the uploader's account is deleted. On a phone the
  compare screen scrolls. Checked in headless Chromium at 1280px and 390px with test clips, and the rep detection on
  the skeletons of two of Scott's own squat clips (first squat found on both, knee 172 to 34 to 179 degrees). Not run
  on an iPhone. Tests: `the-compare-tools-2026-12-23.test.ts`, `forge-reference-library.itest.ts`.
- **2026-12-23, NIGHT: THE VIDEO SCREENS ARE WATCHED SIDEWAYS.** Scott: "can we force it into landscape? Record in
  either and then be able to view in landscape ... one video full screen with tools overlaid and then when there's two
  videos have them be side by side with tools overlaid", and "it would look best landscape on iPad too".
  `client/src/lib/video-landscape.ts`: `useVideoLandscape(open)` holds the iPhone AND iPad app's screen in landscape
  while a compare screen, review editor or review player is open (counted, so the editor opened over the compare
  screen does not turn it back early); `AppIconPlugin.setVideoLandscape` and `AppDelegate.videoLandscapeOpen` do it,
  checked before the station's flag. `useStageLayout()` picks the layout: "stage" (picture fills the screen, tools
  laid over it, a Tools button for the rest, an eye button that hides every overlay) in the app and on any touch
  device held sideways; a desktop browser keeps the tools under the picture. Filming is unchanged. The weight room
  station is no longer the only screen that turns. A browser cannot be turned by a page. Native change:
  `verify_build`, then `beta`. Test `the-video-screens-are-watched-sideways.test.ts`. Not run on an iPhone or iPad.
- **2026-12-23, LATE: BUILD 1010 IS ON TESTFLIGHT, AND THE ACCESSORY CAMERA PROGRAM EXISTS.** Build 1010 (`1229ec45`;
  1009 was its pre-flight) carries the nine video follow-ups, the six compare tools and the sideways video screens
  (first Swift change since 1007). **THE BUILD TO FILM ON IS 1010.** "Accessory Camera" is an unposted program on the
  library owner's account (`server/seed-admin-camera-programs.ts`, created once by name; add another by adding an
  entry): Push Jerk 5x3, Med Ball Chest Pass 5x5, Medicine Ball Rotational Throw 5x5, camera on. None of the three has
  a sensor-paired take yet. Stored video measured on 128 of Scott's own clips: 720p, 0.507 MB per second, 13.2 MB a
  typical clip, 1.68 GB for seven weeks; filming at 120 does not change the stored size; the saved copy's frame rate
  ran 10 to 40 a second between clips (cause not traced). The video disk is 10 GB at $0.25 per GB a month. Scott's
  storage idea, not built: drop the per-exercise clip limits for a size limit, 1 GB free for a Free Agent, a program's
  pool shared by its roster (flat 5 GB or 5 GB plus 1 GB per athlete is undecided), $5 per extra 5 GB. Audit fix in the
  same push: es-toolkit 1.54.0, postcss-selector-parser 7.2.1.
- **2026-12-28: PROGRAM FAVORITES, AND A PROGRAM WRITTEN FOR ONE ACCOUNT.** (1) Every program card has a heart
  and the list has an All / Favorites switch under the search (`server/program-favorites.ts`, table
  `program_favorites`, `GET /api/program-favorites`, `PUT /api/program-favorites/:programId`; athlete, coach, admin).
  A heart is the person's own, only a program their own library lists can be marked, and it goes with the program.
  The library opens favorites first, then A to Z (`client/src/lib/library-program-order.ts`; it was newest first);
  the order follows the hearts as they stood when the library opened, and the hearts are asked from the server on
  every open (the device's saved copy drew a new heart empty after a reload). Skill programs and the exercise bank
  have no heart yet. (2) `server/seed-account-programs.ts` creates a hand-written program ONCE on a named account
  (named by the SHA-256 of its email, never the address; `renamedFrom` renames it once). Used when the AI program
  builder had no credit. A missing account or a refused create is logged, never thrown. (3) The nutrition page's
  7-day bars no longer rise over their heading. Tests: `program-favorites.itest.ts`,
  `a-program-is-made-for-one-account.itest.ts`, `library-program-order.test.ts`. Checked in a phone-sized browser as
  a Free Agent; not on a phone, and not as a coach or admin in a browser.
  **Skill programs have the same thing (2026-12-28):** table `skill_program_favorites`, `GET /api/skill-program-favorites`,
  `PUT /api/skill-program-favorites/:skillProgramId` (same file, library = `getVisibleSkillProgramsForCoach`), and
  `skill-program-list.tsx` has the heart, the All / Favorites switch, favorites first then A to Z, and a search box
  (name and description; it had none). Checked in a phone-sized browser as the local demo coach. The Exercise Bank, the Skill Bank and both
  Classes pages got it the same day (Scott: "do the favorites tab for everything"): one shared hook and two
  components in `client/src/hooks/use-library-favorites.tsx` (heart, All / Favorites switch, order by the hearts as
  they stood at open), `GET /api/{exercise,skill-exercise,class}-favorites` -> `{ids}` and `PUT .../:itemId` in
  `server/program-favorites.ts` for athlete, coach and admin, only on an item the person's own library lists.
  Exercises and skill drills reuse the old coach-only star's tables (`favorite_exercises`,
  `favorite_skill_exercises`; `coach_id` is simply the person), so a coach's old stars are their hearts and the
  pickers' `isFavorite` still reads them; classes use the new `class_favorites`. Banks: favorites first, then A to Z
  (they were newest first). Classes: favorites first, then the sort the page already offers. A Free Agent has no
  Skill Bank page (a stub since before this), so there is nothing there to mark. Checked in a phone-sized browser on
  a local server as coach, Free Agent and admin.
- **ROUND FORTY-SIX, 2026-12-28: FOUR SETS EACH OF SQUAT, RDL, BOX JUMP ON BUILD 1016 AT 1x. READ THE STATUS BOARD ENTRY FIRST.**
  OVR rules (Scott): RDL is "Deadlift", all 8 reps; box jump is "Jump Squat", first reps are set-ups; set 3 he hit the
  box and fell (reps 2-5 and 8 are the jumps). As saved the squat's range read -11.9, +12.7, -24.9, +16.1%. Cause:
  LiDAR led the scale and read the athlete 1.55 to 2.24m away on a thin floor scan and 3.1 to 4.16m from the scene's
  depth when the scan saw no floor; he stood about 2.8m away, and LiDAR's own depth at the feet read 2.60 to 2.89m. Two
  shared rules in `lidar-floor-ruler.ts`: on a lift done on the feet a scene-anchored reading does not vote (recorded
  only; the bench keeps it), and a thin scan more than 10% from the depth at the feet takes that depth as its distance
  (`lensHeightFrom: "feet_depth"`, no learned version). Through them the squat reads +4.5, +0.7, +1.3, +4.3% and the
  RDL -11.6, -6.2, -18.7, +4.0% (its scatter is the trace). Steps: squat shoulder floor 0.21, RDL shoulder floor 0.15.
  `lidar-back-squat-v3`. Standings: squat 1.97% over 35 sets, RDL 7.54% over 33. Legs pinned again
  (`the-legs-of-12-28-hold-until-they-are-filmed-again.test.ts`). Five NO FIX lines on the board. Not run on a phone.
- **2026-12-28: AVERAGE OR PEAK BAR SPEED, ONE CHOICE FOR EVERY EXERCISE.** Scott: "have there be a toggle between peak
  and average m/s ... have that transfer over from one exercise to the next". `client/src/lib/speed-view.ts`
  (`useSpeedView`, `speedToShow`): kept on the device, shared by every exercise card. On the workout screen a filmed
  bar or jump set shows a small Average / Peak switch under its pill; the pill, the rep chips and a jump's speed chip
  follow it. Both numbers were always stored; nothing about saving changed. Not opened in a browser or on a phone.
- **2026-12-28: THE BUILD TO FILM ON IS 1018** (`cfca1aa0`: round forty-six's two LiDAR rules and the average / peak speed switch). 1017 was never given a Mac by GitHub and built nothing. Not run on a phone. Read the run list for anything newer.
- **2026-12-28, LATER: OVERWATCH LETS LIDAR GO WHEN THE OTHER RULERS OUTVOTE IT, ON THE SQUAT AND RDL ONLY.** Per-lift field
  `lidarOutvotedBeyond` (0 = off; Back Squat 0.1, Romanian Deadlift 0.1): when two or more other rulers agree with each
  other and LiDAR sits more than that from their blend, LiDAR steps out of the take and is recorded
  (`scaleBlend.lidarOutvoted`). Before, one ruler inside LiDAR's 40% window kept it leading, which is why 12-28's squats
  started 12-25% off. Squat's LiDAR sets as filmed 6.36% -> 2.50%; RDL 7.54% -> 7.37% over 33 sets. Do NOT share it: the
  row goes 8.0% -> 11.4% and the press gets worse (LiDAR is the better ruler there). The morning's RDL shoulder step 0.15
  is withdrawn (0.16). Not run on a phone. See the STATUS BOARD.
- **2026-12-29: THE FOURTEEN-ITEM LIST AFTER THE 12-28 LEG DAY: BUILT AND TESTED ON THE BRANCH, NOT SHIPPED. READ THE STATUS BOARD ENTRY FIRST.**
  Scott: "do all of them, test them all and come back, don't ship anything yet". No take filmed. Kept: (1) `plateRulerSetsScale`
  (per lift; 1 on Back Squat and Romanian Deadlift): the hands keep the count and timing, the distance is the plate's own
  45cm height from the saved clip's plate read when it gave three alike reps on half its reads, even when the read was cut
  short. 12-28 squat range -11.9 / +12.7 / -24.9 / +16.1% as saved, -2.0 / +0.5 / -1.9 / -1.6% through it; RDL +18.7 / +23.2 /
  +8.8% -> +1.9 / +3.3 / +2.6%. Held out on the 12-21 and 12-28 clips with the app's own reader: squat 1.31% (blend 1.65%),
  RDL 4.65% (blend 7.71%). (2) Ledger rows carry `plateRuler` and `errorPctFor` reads it; standings squat 1.81% over 35,
  RDL 6.54% over 33. (3) **My 12-28 bug:** the ledger replay's blend did not pass the lift's outvote line; fixed. (4) The
  bad-LiDAR stress test (`client/src/lib/lidar-stress.ts`, `shared/lidar-stress-on-record.json`) and
  `scripts/start-of-day.ts` (run it before a filming day; `--write` re-records the stress numbers). (5)
  `lidarOutvotedBeyond` 0.2 on Bench Press and Dumbbell Shoulder Press. (6) Floor-scan counters in the phone code
  (`recording.lidarFloorScanCounts`); the pre-flight passed on the branch (run 1021, no upload). (7) 48 edge-on plate frames in Roboflow, tag
  `edge-on-plates-2026-12-29-to-check`. (8) Overwatch's learner needs 0.1 of a point held out to adopt
  (`MIN_HELD_OUT_GAIN_PCT`). The squat's 0.21 shoulder step is withdrawn (0.2). Tested and not kept: the live edge-on
  plate voting, depth at the feet on thick scans, a row outvote line, the frame hand-off leading, the RDL read whole from
  the plate's path, an RDL overwatch version. The row has no LiDAR guard and the press half of one (NO FIX lines on the
  board). Not run on a phone.
  **Later the same night** ("build all of them, test them, don't ship yet"): (9) the single-arm row is checked against
  the body (`lidarBodyCheckBeyond` 0.25, `lidarOverBodyExpected` 1.184): 8.30% -> 7.87% over 51 sets, a 30% LiDAR push
  36.5 / 26.5% -> 18.4 / 11.1%; it acts on two 12-04 takes, one far better and one worse. Left off the press (costed).
  (10) The plate reader has the clip first on the squat and RDL and the take waits up to 65s for its first look to
  finish; a thinner first look that spans the clip was tried and removed (squat 3.1% against 1.2%). (11) Overwatch's
  learner replays each take at the settings it was filmed with. Still branch only.
- **ROUND FORTY-SEVEN, 2026-12-29 (BENCH ONLY SO FAR): FIVE BENCH SETS FILMED INTO LOW SUN, BUILD 1020 AT 1x. ON THE BRANCH, NOT SHIPPED (Scott: "Hold for now"). READ THE STATUS BOARD ENTRY FIRST.**
  Scott left the door open on purpose ("we should still be able to get a picture"). As saved the bench read -46.0 / +57.5 / -64.9 /
  -58.0 / -36.6% of the OVR's range: the shared detector could not see a black plate at an angle in the haze, so the hands read
  every set. Kept: (1) the bench reads its saved clip with its own detector (`plateReaderModel` 1; `plate-reader-bench.onnx`,
  retrained on four of the five clips, set 4 held out): -7.3 / +0.1 / -1.5 / +4.6 / -2.8%, 8 of 8 on all five; 12-22 2.58% against
  2.90%, 12-18 1.03% against 0.97%. The squat and RDL keep the shared detector (the retrained one read them worse). (2) A lost
  plate that comes back a different size and stays that size is picked up again (`resizedPlateBox`, shared). (3) The plate reader
  starts after the phone's own read of the take, not beside it (39 and 20 seeks went unanswered on sets 1 and 2). (4)
  `recording.plateReader.hazeLevel` on every take. (5) The left-arm row's working-hand scale no longer uses a LiDAR distance
  overwatch let go. Tried and not kept: a contrast boost, haze removal before the detector, following boxes under the confidence
  line, the retrained detector for every lift. OVR rules: bench all 8; press ("Push Press") the last 8 of each set; row ("Pendlay
  Row") skips reps under 0.8 m/s, right arm first; sets 1-2 of each in a jacket. Not written yet: ledger rows, fixture, truth and
  pin for the 20 takes; the row and press have had a first read only. Nothing here has run on a phone.
- **2026-12-29: THE CALENDAR GETS WEEKDAY REPEAT, A THREE-LINE MENU AND A "+" ON EACH DAY. QUEUED ON THE WORK
  BRANCH, NOT ON MAIN** (Scott: "build it but queue it"; "Don't upload"). Scott, after a Free Agent's "Add to my
  calendar" listed every day and put "Day 6, WK 1, Monday" on a Saturday: "let's make it a calendar view" with
  "Repeat every:" weekday boxes and an end date picked on a calendar. (1) `shared/weekday-schedule.ts` lays a
  program on chosen weekdays from a start to an end date: rest days take no slot, a day whose title names one
  ticked weekday lands on that weekday, logged days keep their dates. It writes only `durationWeeks` and one
  `dateOverrides` entry per occurrence; `"skip"` (SKIPPED_OCCURRENCE) takes an occurrence off the calendar
  (resolveAssignmentDate returns null; throwing-workload filters it). No new column. (2) The picker
  (`repeat-schedule-picker.tsx`: start date and end date on a small month calendar, Mon-Sun chips pre-ticked from
  the day titles, a summary line, a calendar preview) replaces the per-day list in the builder's Add to my
  calendar, the program list's Add to my calendar and the coach's Assign Program. With no chip ticked the program
  runs as written. `repeat` is a new optional field on `/api/{coach,my}/season-assignments`. (3) The menu
  (`calendar-entry-menu.tsx`, on day, 3-day and week views; the "+" on every view): Open workout, Change day,
  Repeat, Skip a week, Swap program from this day on, Copy this week to next week, Delete (this day / this and
  after / whole program). Server: `/api/my/calendar/{repeat,skip-week,delete-days,swap-program,copy-week}` and the
  same under `/api/coach/roster/:athleteId/calendar/` (roster read is the gate, the athlete is notified). A logged
  day never moves and is never deleted. A coached athlete's own calendar gets notes only, no menu. The "+" offers
  Add a program, Game, Rest day (new event label `rest`), Travel, Other. (4) **Two programs on one date both
  show now**: reconcileOverlappingAssignments keeps every training day and drops a rest day only when another
  program trains that date. `calendar-menu.itest.ts` (8), `weekday-schedule.test.ts` (8). Watched in a browser at
  390px as a Free Agent. Not on a phone; the coach roster calendar's menu was not opened in a browser.
- **2026-12-29: A MISSING DOCUMENT NEVER STOPS TRAINING** (Scott, on a private client with no participation
  waiver to give: "make it so the coach knows she doesn't have one, but don't limit her from any activity").
  `MISSING_DOCUMENTS_BLOCK_TRAINING = false` in `shared/required-documents.ts`: the compliance route answers
  `enforced: false`, the weight room station and sheets never refuse a save for paperwork, the station tile carries
  `missingDocuments`, and the coach's "needs you today" and the athlete's checklist still name what is missing.
  Server-only for the unblock (the client gate already reads `enforced`). Queued on the work branch with the
  calendar; it reaches Sophia only when main is deployed.
- **2026-12-29: AN ATHLETE WITH CAMERA TRACKING OFF COULD NOT SAVE ANY WORKOUT.** Sophia (a minor, no parent video
  consent, so `trackingOptOut`) typed 15 lb for her first set of lunges, went back, and it was gone: every
  `POST /api/athlete/log` from her phone answered 403. The workout screen sends `medBallRepBreakdown: []` on every
  set, and `setHasTrackedData` read `!= null`, so an empty list counted as camera data and the route refused the
  WHOLE save. Fixed three ways: an empty list or object is not camera data (`holdsData`); with tracking off the route
  drops only the camera fields (`withoutCameraData`) and saves the typed sets, answering `cameraDataNotKept: true`;
  the screen sends null instead of an empty throw list, and reloads the day when a save held on the phone lands
  (before, it kept showing the server's older copy, so the set looked lost). `tracking-off-still-saves-typed-sets.itest.ts`
  (403 on the old code). Saves refused before the fix are held on the phone and go through on the next retry.
- **2026-12-30: OPUS'S FOUR COMMITS CHECKED, ONE CORRECTED, AND THE BRANCH SHIPPED.** Checked: a missing document never
  stops training, the calendar's repeat-on-weekdays and per-workout menu, the program builder's button row, and tracking
  off no longer refusing a save. Corrected: that last fix set every camera column of every set to null when tracking was
  off, so opening an old filmed day (opening saves it) wiped its stored camera numbers. `withoutNewCameraData`
  (routes.ts) with `storage.getStoredSetsForDay` now keeps what a set already holds and takes out only new camera data;
  `cameraDataNotKept` is true only when something new was dropped. Third case in
  `tracking-off-still-saves-typed-sets.itest.ts`. CI on main was red at step 10 (tar <=8.1.8 high, ua-parser-js
  2.0.10 moderate): lockfile only, tar 8.2.3 and ua-parser-js 2.0.11, with the newer-npm recipe. The camera branch
  (the 12-29 fourteen-item list and round forty-seven's bench work) went to main with it. None of it has run on a phone.
- **2026-12-30: POSITION IS OPTIONAL AT SIGNUP AND ON A CLAIM LINK.** Scott: "someone who is a skier doesn't have a
  position so they have to double put in skiing". The box reads "Position (optional)"; a blank is stored as null; sport
  is still required (`server/auth.ts`, `claimProvisionalAthlete` in storage.ts, signup.tsx, claim.tsx).
  `position-is-optional-at-signup.itest.ts`. The claim link's screen was not opened in a browser.
- **2026-12-30: A YOUTUBE DEMO PLAYS THROUGH FORGE'S OWN PLAYER PAGE.** Scott's phone: the demo's picture, then "This
  video can't play in Forge." The video allows embedding. YouTube's player refuses a request that names no referring
  website (its error 153, reproduced in headless Chromium), and neither side named one: helmet's default sent
  `Referrer-Policy: no-referrer` on every page of the website, and the app's page is capacitor://localhost. Fix:
  `GET /embed/youtube/:videoId` (`server/youtube-embed.ts`, public, mounted before the routes) is a page on Forge's
  https host that frames the youtube-nocookie player and passes messages both ways; every YouTube frame in the client
  goes through `youTubeEmbedSrc` (`client/src/lib/youtube-embed-src.ts`: the demo player, the public exercise page,
  `getEmbedUrl` for lessons and drills). The site's referrer policy is `strict-origin-when-cross-origin`. Proven in a
  browser from a no-referrer page on another origin: plays, pauses, plays again. NOT run on an iPhone: whether
  WebKit honours `frame-ancestors capacitor:` and starts playback inside the nested frame is the first thing to check
  on the build. Never frame youtube.com directly from the client again.
- **2026-12-30: A DEMO VIDEO GOES IN AND OUT OF FULL SCREEN AND TURNS WITH THE PHONE.** Scott: "make sure that page can
  rotate into landscape mode and click in and out of full screen" and "can we make it auto rotate when the screen
  rotates?" `exercise-video-player.tsx`: a corner button fills the screen and leaves it; while a demo plays the iPhone
  app lets the screen follow the phone (`useVideoFreeRotate`, `AppIconPlugin.setVideoFreeRotate`,
  `AppDelegate.videoFreeRotateOpen`, nothing forced sideways, upright again when the video closes); turning the phone
  sideways fills the screen and turning it back returns it (`demoFillsTheScreen`). The full-screen video is drawn on
  the page body, so the frame is loaded again when it moves and starts at the second it had reached. Checked in
  headless Chromium at phone size, muted (it would not play with sound there): fills on the button and on turning,
  returns, resumed at 4s and 9s. The Swift is uncompiled until the build and NOT run on an iPhone; on iOS the reloaded
  frame may wait for a tap on Play.
- **2026-12-30: THE BUILD TO FILM ON IS 1025** (`aea7ff73`, built on the Intel Mac pool; 1022, 1023 and 1024 were cancelled
  as each later change landed). It carries the camera branch (the 12-29 fourteen-item list, round forty-seven's bench
  work), Opus's calendar and tracking-off work with the correction, optional position, and the demo video player page,
  full screen and turning. Not run on a phone. Read the run list for anything newer.
- **2026-12-31: A COACH BRINGS IN OLD LIFTING HISTORY FOR THE ROSTER.** Scott: "if they scan old programs, or
  screenshots from an excel on a computer or whatever, that needs to be collected ... I want the coach to be able to
  pull it up and for the history to belong where it belongs so date, date needs to correspond to the workout."
  Two doors: Roster -> Import Photo -> **Old Lifting History** (one file can hold the whole team), and the coach's
  athlete page -> **Before Forge** tab -> Bring in old history. Rules in `shared/coach-history-import.ts`, routes in
  `server/coach-history-import.ts`; the table is still read only by `server/lift-history-import.ts`. A spreadsheet or
  CSV with date, exercise, weight and reps columns is read with no model (an Athlete and a Workout column are found
  by heading); scans, photos, screenshots and other files go to the model (feature `coach-history-import`, needs the
  program's plan). The coach confirms three things before Save: who each name is (proposed from THEIR roster only by
  `matchSheetAthlete`; never saved to anyone off it), the date of each workout the sheet did not date, and each
  lift's library match. Stored in `imported_lift_records` on the athlete and the date, with four new columns:
  `imported_by_user_id`, `program_name`, `workout_label`, `position`. So it stays out of percentiles, leaderboards
  and PR notices like an athlete's own import. The history card (`imported-history-section.tsx`, now on both the
  athlete's Full Lift History page and the coach's athlete page) has a **By workout** list: each day's sets together,
  in the sheet's order, under the workout's name. Whoever brought an import in removes it: the athlete cannot remove
  a coach's, the coach cannot remove the athlete's own. The scan or file itself is NOT kept, only the numbers. An
  athletic trainer can read it and cannot upload. `a-coach-brings-in-old-history.itest.ts` (7 cases, two mutations
  caught), `shared/coach-history-import.test.ts`. Watched in a browser at 390px on a local server with CSV files
  (the coach's review, save, both history pages). The photo/scan read has NOT run against the real model (no key
  here): the first real scanned sheet is its test. Not on a phone. Not built: old workouts on the calendar, keeping
  the scan, editing one set after saving, one page listing every upload for the team.
- **2026-12-31: CI STEP 10 AGAIN (glob <=15.0.13 and minimatch 11.0.0-11.0.24, both moderate, dev tree).** Overrides
  moved to `glob ^15.0.14` (resolved 15.0.20) and `minimatch ^11.0.25` (11.0.33), lockfile written with the newer npm
  from the scratchpad. Two packages left the tree and both trace to it: `minipass` (glob 15 and path-scurry 4 no longer
  use it; nothing else declares it) and path-scurry's own `lru-cache`. Proven: `npm ci` on CI's npm, both audits 0,
  `npm run build` green with the service worker (756 precache entries), `npx cap sync ios` clean with no file changed.
- **2026-12-31, LATER: THE HISTORY IMPORT HAS ONE LOOK-OVER BEFORE SAVE.** Scott: "they double check the weights
  also, but make it easy one look over, not 785 buttons they have to press, have it look like our log they can go
  over and easily change and easily accept." `client/src/components/history-sets-review.tsx`, in BOTH the coach's and
  the athlete's import: every set that will be saved, under its athlete, workout and date, each lift's name on its own
  line with Sets, Reps and Weight boxes typed over in place and a ✕ to take a line off. Nothing is pressed per set;
  the one Save keeps what reads on screen. `applyRowEdits` and `weightsWorthChecking` in
  `shared/coach-history-import.ts`: a weight over 1.6x or under 0.25x the same person's usual on that lift in the
  upload (3+ sets) is outlined, never changed; a line with an emptied or zero box is marked and not saved. Shows the
  first 150 lines with "Show all". Driven in a browser at 390px (type over a weight, empty a box, take a line off,
  date a workout, save, read back). A weight over 2,000 lb is still dropped by the reader with a notice, before the
  look-over.
- **2026-12-31, NIGHT: NOTHING AN IMPORT READS IS DROPPED; THE SCAN IS KEPT; OLD WORKOUTS ARE ON THE CALENDAR.** Scott:
  "nothing should be dropped, if the scan can't fully read it leave the line blank that the coach can fill in, but we
  should know there's at least something there ... the coach should be able to add a line too", plus the scan beside
  the list and old workouts on the calendar. (1) `keepAndCollapse` returns `incomplete` (a line with no weight, no
  reps, or a number that is not a lift); both drafts carry it and the look-over lists each with its unread boxes
  empty and red. The only line not carried is one with no lift name AND no number. Both reader prompts now say
  report every line. An unfilled line is not stored at Save (a set with no weight cannot be a row), and the screen
  says how many. (2) In the look-over: **Add a set** under a lift, **Add a lift the sheet had** under a workout
  (name typed in place). (3) `server/history-import-files.ts`, table `lift_history_import_files`, gated directory
  `history-import-files`: after Save the coach's files are sent to `POST /api/coach/history-import/:importId/sheets`
  and kept (pictures, PDF, CSV, xlsx; anything else is never written). Shown as "Sheet N" links on the coach's
  Before Forge tab, and NEVER to the athlete (a team sheet has teammates on it). Removed when the upload is off every
  athlete, and on account deletion. During the look-over the pictures are shown from the screen's own copy: beside
  the list on a wide screen, pinned above it on a phone with hide/show and a full-screen view
  (`history-sheet-viewer.tsx`). The athlete's own import keeps no file. (4) `imported-workouts-on-calendar.tsx`: on the
  ATHLETE's own calendar an imported workout is a grey "Before Forge" entry on its date that opens a read-only list
  of its sets; never training, never counted. Not on the coach's calendars. Tests: 8 coach and 8 athlete database
  cases, `shared/coach-history-import.test.ts` (17). Driven in a browser with a stand-in reader (a misread 2450 fixed,
  a blank weight filled, lines added, the sheet kept and opened, the calendar entry opened). The real AI read of a
  photo is still untried.
- **2027-01-01: CI STEP 9 WENT RED ON A DATE, NOT AN ADVISORY.** `scripts/npm-audit-allowlist.json` held `braces`
  (GHSA-vfj7-8cjw-p6xm) with `expires: 2026-12-31`, and an expired entry fails the gate by design. Re-checked as the
  message asks: `npm audit` now reports 0 advisories on both trees (neither the braces nor the picomatch advisory is
  listed against the installed versions any more), so both entries were removed and the list is empty. If either
  comes back the audit fails on it by name. A red step 9 whose log reads "allowlist entry ... expired" is this.
- **2026-12-31, NIGHT: 424 MORE FORGE PROGRAMS (UNPOSTED), AND A DEMO VIDEO FIX.** Scott: "pre mid and post for
  the other sports ... single days, multi days, chest days, leg days, full body days, accessory days, dumbbell only
  workouts, barbell only workouts, kb only workouts, beginner intermediate and advanced for all of them ... upper body
  (20 minutes) upper body 45 minutes, upper body 60 minutes ... I want Olympic lifts in there too." All are files in
  `server/seed-data/season-programs/`, created once by name on deploy and UNPOSTED until an admin posts each one.
  (1) **334 general ones, written by `scripts/generate-general-programs.mjs`** (hand-written exercise pools per
  movement and level; run it again after changing a pool; `the-general-programs-cover-every-level.test.ts` fails when
  the committed files differ from what it writes): 13 body-area days and 5 one-piece-of-equipment kits (dumbbell,
  barbell, kettlebell, bodyweight, bands; full, upper, lower) in three levels and three lengths, named like
  "Upper Body (Beginner, 20 min)" and "Dumbbell Only Full Body (Advanced, 60 min)"; Snatch Day, Clean and Jerk Day,
  conditioning, speed, jump, circuit and finisher days; and 49 multi-week programs (splits, Build Muscle, Get Stronger,
  Powerlifting, Olympic Weightlifting, 30-Day Challenge, one per kit, First 8 Weeks, Test Week, Back From Time Off,
  Deload Week). (2) **90 sport programs for 18 sport families** (group-e to group-j: off-, pre-, in- and post-season
  and a competition-day warm-up each), covering the signup sports that had none. Each program's audience line names
  its member sports, which is how a search for "skiing" or "judo" finds it. They have no web page yet
  (`SEASON_SPORTS_WITHOUT_A_PAGE` in shared/public-sport-defs.ts): a sport page links every drill to an exercise
  page, and the public exercise pages cover the original library only. The programs may use ExLib exercises (seeded
  before them). Not built: a level tag on programs (the level is in the name), the level question, the "Start here"
  row, and the Workout Picker in the app (a prototype is an artifact:
  https://claude.ai/artifact/5QQoxyQCt9GPcxp6Cko1vK, source in the session scratchpad only). Checked: names against
  the library, the real seed on a local database (424 created, none skipped), search by member sport. Nobody has
  trained a session from them. (3) **Demo video:** the Play button stayed over a playing video on the phone because
  the player was told once that the page was listening, before its script was ready; the player page and the app now
  tell it again until it answers, and a moving clock counts as playing. The full screen button now turns the screen
  itself (`useVideoLandscape`), for a phone with its rotation lock on. Server half is live on deploy; the button's
  turn needs a build. Not run on a phone.
- **2026-12-31, LATE: THE WORKOUT PICKER IS IN THE APP, AND HARDY AND THE AI COACH USE IT.** Scott: "build the
  picker into the app with these additions, for Free Agents, coaches and admins only." Pages
  `/athlete/workout-picker`, `/coach/my/workout-picker`, `/admin/my/workout-picker` (one page,
  `client/src/pages/workout-picker.tsx`; a button on each Programs list). The rules are
  `shared/workout-picker.ts` and use NO AI: every pick is a row of the person's own exercise library.
  **Every number and word pattern the rules use is data in `shared/workout-picker-rules.json`** (the code
  checker refuses numbers and patterns typed in the TypeScript); tune a workout there. Choices: body area,
  time (20/30/45/60), level, goal, equipment (11 chips, Sled its own), four "leave out" filters (labels say
  what is left out, never that the rest is safe), lighter today. Level, goal, equipment and leave-outs are
  kept per person in the new table `workout_picker_preferences` (its own table: the users table is at its
  column limit). The outline can be dragged, swapped (same muscle and movement), added to, locked (Shuffle
  keeps a locked lift), and its sets, reps and rest changed; it avoids lifts logged in the last 2 days and
  shows the last weight. Start now / Add to my calendar / Save as a program all save a one-day program
  (warm-up in the day's warm-up block) through `createProgramWithStructure` and `createAssignment`; an
  admin's is unposted. A coached athlete is refused with a sentence on every route; an athletic trainer's
  writes are refused (mayUsePicker, and the trainer gate). **A sentence that asks for one workout** ("I have
  20 minutes and dumbbells") is read by `shared/workout-picker-request.ts` with no model: Hardy (search and
  ask) answers with the picker opened on those choices; the AI coach's chat answers with a card
  (`athlete_chat_messages.picker_query`, `workout-picker-card.tsx`) and changes it on a follow-up ("shorter",
  "no barbell", "swap the lunges"). A sentence that mentions pain or injury, or asks for weeks of training,
  is never read this way. The AI coach's prompt also names the picker and lists up to 80 posted multi-week
  Forge programs (rule 9: never name one off the list). Tests: `shared/workout-picker.test.ts` (runs every
  area, length and level on a copy of the library), `shared/workout-picker-request.test.ts`,
  `server/workout-picker.itest.ts` (three mutations caught). Driven in a phone-sized browser as Free Agent,
  coach, admin and coached athlete on a local server. Not run on an iPhone; the AI coach's two new prompt
  rules have not run against the real model (no key here). Not built: the level question after signup, the
  "Start here" row, a level tag on programs. Client and server: `verify_build`.
- **2027-01-01: PAIN IS A WARNING FROM THE AI COACH AND THE PICKER, NEVER A REFUSAL.** Scott: "hey you should get
  that checked out but, here's some workouts and we don't take fault if you hurt yourself worse ... they don't have to
  click yes just have the ai give them a warning" and "they are just gonna exercise anyways, but they will use
  something else to get it". (1) The AI coach's rule 1 (`sendAthleteChatMessage`, storage.ts): on pain, an injury or
  feeling unwell it opens with a warning (get it checked; Forge's training is not treatment; their own choice and
  risk), then helps. It still never diagnoses or calls a movement safe; chest pain, fainting, a head injury, numbness
  or trouble breathing get "stop and get medical help" and no training. (2) The chat is Free Agents only, so rules 2,
  3, 6 and 7 no longer say "your coach"; rule 3 never promises privacy (a coach joined later can read the transcript).
  (3) A workout sentence with pain words is read by the picker like any other; Hardy's answer and the AI coach's card
  message start with `INJURY_NOTICE` (shared/workout-picker-request.ts). "My knee hurts" still leaves knee-loaded
  movements out. "Sore" is off the pain list. The part that hurts is not read as the part to train (area, level and
  goal come from the clauses without pain words). Chest pain, fainting, a head injury, numbness or trouble breathing
  (`request.urgent` in workout-picker-rules.json) is never read into a workout and goes to the AI. With a workout
  already shown, a pain sentence changes it only when it asks for a change in words; a question goes to the AI. Hardy's own AI rule 7 (see a doctor, no other advice) is unchanged.
  Counsel question 31 (minors; the Assumption of Risk). Not run against the real AI (no key here). Server only.
- **2027-01-01, LATER: THE FIRST FIVE OF SCOTT'S "BUILD ALL OF IT IN ORDER" LIST.** (1) **Start here and the
  level question** (`shared/program-level.ts`, `start-here-card.tsx` on the Programs page): asks level and goal once
  (the ones the Workout Picker already keeps in `workout_picker_preferences`), then names up to three programs from
  the person's own list; a program's level is read from its name, so there is no level column; Beginner /
  Intermediate / Advanced chips filter the list. Drawn only when `GET {picker}/choices` answers `allowed: true`, so a
  coached athlete no longer sees a Workout Picker button that refused them. **It names only POSTED programs: the
  general programs are unposted until Scott posts them, and until then the card says so and offers the picker.**
  (2) **The AI coach's chat answers four things with no AI and carries buttons** (`shared/coach-chat-actions.ts`,
  `server/coach-chat-actions.ts`, `athlete_chat_messages.actions`, `chat-action-buttons.tsx`): what is on today (an
  Open button), moving today's workout (a button that posts to the calendar's own move route when tapped; nothing
  moves before the tap), a percent of a weight with the plates a side, and how to do a library exercise (its own
  instructions and a link). A posted Forge program an AI reply names gets an Open button. Pain sentences are never
  read here. The chat sends the phone's own date. (3) **The picker builds a whole week**
  (`shared/workout-picker-week.ts`, `POST {picker}/weeks`, `workout-picker-week.tsx`): 2 to 5 days as a split, each
  day shuffled on its own, saved as ONE program and put on the calendar by date. (4) **26 goal programs**, unposted
  (`scripts/generate-general-programs.mjs`): Lean and Strong, Three 20-Minute Sessions a Week, Arms / Glutes / Core /
  Shoulders Add-On (three levels each), Bigger Bench Press / Squat / Deadlift (Intermediate, Advanced), First
  Pull-Up and First Push-Up (Beginner). (5) **A coach saves a picked workout and assigns it**: "Save and assign to
  athletes" opens the Programs page's Assign dialog on it (`?assign=<id>`). Found on the way: the Assign dialog's
  season read refused more than 300 programs, which the library passes once the new programs are posted; the cap is
  5000. The AI coach's program list now puts general programs before sport programs (120 names). Driven in a
  phone-sized browser on a local server; not on an iPhone; the AI's use of the new buttons with the real model is
  checked on the live site after deploy. Not built yet from the list: the rest of the AI coach items (swap in
  today's workout from chat, weekly review chat, goal memory beyond the picker's), the other picker items (presets
  for places, sport flavor, session style, focus lift, warm-up only, 10 minutes, conditioning and mobility sessions,
  week balance from the log, starting weights, favorites, never-show list, repeat last, templates, print), the
  other programs (life situation, more sport, equipment, recovery), next-step-after-a-program, workout of the day,
  and the web pages for the 18 new sport families.
- **2027-01-01, EVENING: THE REST OF THE "BUILD ALL OF IT" LIST.** Scott: "Keep building in order ... when done
  with all upload to Apple." (1) **Workout Picker** (`shared/workout-picker.ts`, numbers in
  `workout-picker-rules.json`): two new body areas with no lifts, Conditioning (finishers in a row) and Mobility
  (warm-up drills, gone round two or three times); a 10-minute length; "Whole session / Warm-up only / Finisher
  only" (`part`); Straight sets / Supersets / Circuit (`style`: supersets pair the accessory lifts with no rest
  inside a pair, a circuit shortens the rest; both are notes and rest, not a superset group on the saved program);
  "Build around" a lift by word (`focus`; says so when none fits); Sport (exercises the library tags with it are
  picked more often); the person's own favorites are picked more often (`fav` from `favorite_exercises`); a
  never-show list kept per person (`never`, the Ban button on a row, removable chips in setup); place presets (Hotel
  room, Outdoors, Crowded gym); "Do <last workout> again today" (`POST {picker}/repeat`); a one-line hint for the
  body area trained longest ago from the person's own log (`shared/workout-picker-balance.ts`); Print on the web.
  The new choices are OPTIONAL fields on `PickerChoices`, so an older saved row or address still reads. "Bullpen"
  and "(Game)" entries are never a finisher. (2) **AI coach chat, no AI**: "swap the lunges in today's workout"
  gives a button that posts the program's own swap for a lift in a workout of the person's OWN planned today; "how
  was my week" answers with the weekly summary; the prompt now carries the level, goal and equipment the person set.
  (3) **46 more programs, unposted**: a Machines and Cables Only kit (27 days and 3 programs), Travel Program,
  In-Season Maintenance 2 Days a Week, General Athlete Off-Season, Run and Lift (three levels each), Daily Mobility
  10 Minutes, Desk Worker Reset, Combine Prep (Intermediate), Fitness Test Prep (Beginner). (4) **Start here**:
  "<program> has N workouts left. Next:" names the same program one level up (or full-body work after First 8
  Weeks; `nextProgramAfter`), and a **Workout of the day** button (`workoutOfTheDay`: the person's own setup, the
  body area from a seven-day rotation, the picks from the date). (5) **The 18 sport families have web pages**
  (38 sport pages): their programs use the wider exercise sheet, whose exercises have no written instructions and
  so no page, so those drills are named without a link (`public-library.test.ts` holds that rule;
  `SEASON_SPORTS_WITHOUT_A_PAGE` is empty). NOT built, with the reason: pregnancy and return-after-birth programs
  (want the attorney and a clinician first), programs named for an age group (age is not a weight-room rule here),
  position versions for the 18 new families, sandbag / single kettlebell / single dumbbell / trap bar / suspension
  trainer kits (the library is thin for a whole program on each), and suggested starting weights in the picker (it
  shows the last weight). Checked in a phone-sized browser on a local server and by the rule and database tests;
  not on an iPhone.
- **2027-01-01: TESTFLIGHT BUILD 1033** (`51599290`; 1032 was the pre-flight on `6da35216`) carries the Workout
  Picker and everything in the two 2027-01-01 entries above, plus the demo video full-screen turn. No camera code
  changed since build 1025. Not run on a phone. Read the run list for anything newer.
- **2027-01-01, LATER: THE 496 NEW PROGRAMS ARE POSTED, ONCE, AND THE PAIN WARNING IS GIVEN ONCE PER MENTION.**
  Scott, told the programs and the attorney question were waiting on him: "yes they are set so do it."
  `postSeasonProgramsOnce` takes a marker; the seed runs it a second time under
  `POST_PROGRAMS_2027_01_01_MARKER`, posting every file program still unposted. After that run an admin's
  unpost is never undone, and a program added to the files later arrives unposted. The attorney item is
  recorded in docs/legal-open-questions.md question 31 as Scott's word; no wording from counsel was given
  and no document changed. The warning (`INJURY_NOTICE`) shows only on a reply to a message that mentions
  pain; the AI coach's rule 1 now says not to repeat it in later replies unless pain is mentioned again.
  `the-new-programs-are-posted-once.itest.ts`. Server only.
- **2027-01-01, EVENING: A SUGGESTED STARTING WEIGHT, THE ATHLETE'S OWN DRILL HISTORY, AND A SPANISH REVIEW OF THE
  WHOLE APP.** (1) The Workout Picker shows "Suggested start: 195 lbs" under "Last time" for a lift the person
  has logged (`shared/workout-picker-start-weight.ts`, numbers in workout-picker-rules.json under `startWeight`):
  the last set carried to the top of today's rep range by the Epley estimate, never more than 10% over the last
  weight, 10% off on a lighter day, rounded down to 5 lb or 2.5 kg; nothing for a lift never logged, a timed
  set, or reps past 12. Hand-logged weight only. (2) An athlete sees their own sprint times and drill numbers:
  `GET /api/athlete/skill-session-history` (`storage.getOwnSkillSessionHistory`, every session of their own,
  whoever assigned the drill; the skills READ gate, so a parked athlete keeps it) drawn by `SkillsTrendsPanel`
  (`ownUrl`) under "Your drill history" on the athlete's Progress page, under the camera caveat.
  `an-athlete-sees-their-own-drill-history.itest.ts`. Both watched in a phone-sized browser on a local server.
  (3) Every pair in es.json (8,124) and exercise-es.json (1,802) was read against its English by reviewers
  working from one brief; 146 app lines and 64 exercise names were corrected. House terms are now held: roster
  = plantel, athletic trainer = entrenador atlético, weight room = sala de pesas, taper = afinamiento, Coaches
  Corner kept in English, Full Personalization = Personalización Completa. DeepL was used as a second opinion
  on the contested terms and is NOT reliable for gym words on its own (it gave "conjuntos de tramas" for
  tracked sets and "preparador físico" for athletic trainer). Left as they are and worth a Spanish-speaking
  coach's eye: check-in (chequeo / registro diario, mixed), quiz (prueba / cuestionario), "Apple Salud",
  "tumbado" against "acostado", Tantrum. No reviewer is a native speaker. (4) The first-load size line went
  595 -> 596 kB: main was already 844 bytes over from the three picker routes and 18 new sport-page names on
  the home page, and nothing had rebuilt to see it. (5) NOT done: the 12-29 camera leftovers. The 12-29 capture
  download is not on this machine (only the OVR numbers and the plate reads are), and the ledger rows, fixture,
  pin and the bench fallback all need it. Also corrected: every one of the 1,106 ExLib exercises already has
  written instructions; an earlier reply said they had none.
- **ROUND FORTY-SEVEN, FINISHED 2027-01-01 FROM THE 12-29 EXPORT. READ THE STATUS BOARD ENTRY FIRST.** The capture
  download Scott sent on 12-29 was in the uploads folder (`/root/.claude/uploads/<session>/`): look there before
  saying a download is missing. All twenty takes are a fixture, a truth file and a pin; 15 ledger rows (press and row;
  the bench has none). Kept: the bench falls back to the live plate's scale when the saved clip gives no plate and the
  hands met the count (`hands_count_live_plate_scale`; 12-29 sets 3-5 range -65 / -58 / -36% -> -21 / -23 / -0.4%);
  a scene LiDAR reading has its own kind and teaches nothing; steps: press height ruler 0.44, row depth 0.95.
  Standings: press 8.32% over 32 sets, row 7.77% over 61. Not kept: the fallback on a take that missed the count; the
  learned dumbbell size as a ruler (-16 to -71%). Four NO FIX lines on the board. Not run on a phone.
- **2027-01-02: FIVE SMALL FEATURES AND THE MULTI-FILE PROGRAM IMPORT.** Scott: "finish all 7 and upload", then
  "can they mass upload? Selecting multiples at once?" and "Build multi-file import".
  (1) **"I missed a week"** in the AI coach chat, answered with no AI (`MISSED_WEEK` in
  `shared/coach-chat-actions.ts`, `missedWeekAnswer` in `server/coach-chat-actions.ts`): one button per program
  with missed days that posts the calendar's own skip-week; nothing moves before the tap.
  (2) **End-of-program summary** (`shared/program-summary.ts`, `GET /api/my/calendar/finished-programs`,
  `finished-program-card.tsx` above Start here): workouts logged, sets, up to three lifts first-to-last weight;
  hand-logged numbers only; shown for 14 days after the last planned day, needs 4 workouts.
  (3) **Whole team** buttons in both Assign dialogs (`whole-team-buttons.tsx`, `lib/assign-whole-team.ts`).
  (4) **History Uploads page** `/coach/history-uploads` (`GET`/`DELETE /api/coach/history-import/uploads`),
  linked from the roster's Import dialog; every staff upload, its athletes, sheets, and Remove.
  (5) **Weekly goal** (`weekly_goals` table, its own because users is at its column limit;
  `shared/weekly-goal.ts`, `/api/my/weekly-goal`, card on every Progress page): workouts a week, Monday to
  Sunday, and weeks in a row.
  (6) **Program import takes up to 12 files** (`MAX_IMPORT_FILES`, 15 MB each, 60 MB together). The route takes
  `file` (one, what older builds send, same answer as before) or `files` plus `as`: `"one"` (default) reads the
  files as pages of ONE program, joined in the order chosen (`joinRawDrafts` in `shared/program-import.ts`: a
  page that opens on the day the last page ended on continues that day; file order beats a page's own
  numbering); `"each"` gives a draft per file. Each file is its own model call, three at a time. A file that
  cannot be read is named in `unread` with its reason and the others go ahead. In the builder the dialog is
  pages-of-one. On the Programs list **Import Files** (`mode="programs"`) lets the coach choose each-its-own or
  pages-of-one, steps through "Program 2 of 5" with a name box, Save this program / Skip this one, and saves
  each accepted program at once (`lib/imported-program-payload.ts`, held to `programStructureSchema` by its
  test). Tests: `shared/program-import.test.ts`, `imported-program-payload.test.ts`, three cases in
  `program-import.itest.ts` (two mutations caught), `the-january-additions.itest.ts`. Watched in a browser at
  390px and 1280px with a stand-in reader; the real AI has not read several files (no key here), and none of it
  has run on a phone. NOT built: the lock-screen rest timer (needs a widget extension with its own App ID and
  signing profile, which only Scott's Apple account can make).
- **2027-01-02: TESTFLIGHT BUILD 1035** (`927a3c61`, a single beta run on the Intel Mac pool) carries round
  forty-seven's finish (the bench's live-plate fallback, the press and row steps), the five 2027-01-02 features and
  the multi-file program import, plus the 2027-01-01 evening work that 1034 only pre-flighted. **THE BUILD TO FILM
  ON IS 1035.** Not run on a phone. Read the run list for anything newer.
- **2027-01-02: THE LEVEL CHECK, AND THE PHONE'S LEVEL READING WAS WRONG ON 12-28 AND 12-29. READ THE STATUS BOARD ENTRY FIRST.** Scott:
  "can lidar not tell depth because lidar can't tell if we're level?" `client/src/lib/lidar-level-check.ts` fits the floor from
  LiDAR's saved depth picture alone and records `calibration.lidarFloor.levelCheck` beside the motion sensor's tilt (records only).
  On the 52 takes with a depth picture: 12-22 agrees within 2.2 degrees on all twenty; 12-28 and 12-29 disagree by 15 to 32 degrees
  on all thirty-one with a clear floor, and a frame of the 12-28 squat clip shows the floor is right. The wrong tilt is why the floor
  scan found 5 to 8% floor and a lens height of 0.5 to 0.8m on a tripod at about 1.5m. The cause of the wrong tilt is not known; the
  phone code now records the level reading in full (`recording.cameraTiltDetail`, with the raw accelerometer's tilt). No camera number
  moved. Two NO FIX lines on the board. Test `lidar-level-check.test.ts`. Phone half: `verify_build`, then the next beta.
- **2027-01-02: THE BUILD TO FILM ON IS 1037** (`89cfa12d`, a single beta run on the Intel Mac pool; it compiled the
  new phone code for `recording.cameraTiltDetail`). It carries the level check and everything in 1035 and 1036. Not
  run on a phone. On the first take read `calibration.lidarFloor.levelCheck` and `recording.cameraTiltDetail`. Read
  the run list for anything newer.
- **2027-01-02, LATER: THE WRONG LEVEL READING FITS ONE FIXED OFFSET IN THE PHONE'S MOTION SENSOR.** Scott: "Nothing changed" (phone,
  case, mount). The level reading's code is identical in the 12-22 and 12-28 builds, iOS is 27.2.1 on every take since 11-30, the lens
  is the same. On 25 of 31 takes of 12-28 and 12-29, at two camera angles, the phone's reading equals the floor's gravity plus one
  offset of 0.48 to 0.54 g along the screen axis (12-22: 0.00 to 0.04 on all twenty). That points at the phone's sensor, not the app;
  it is not proven until a take records the raw reading (`recording.cameraTiltDetail`, build 1037). Every take now records
  `lidarFloor.levelCheck.sensorOffsetAlongScreenAxisG` (`sensorOffsetAlongScreenAxis` in lidar-level-check.ts, records only). Quick
  check with no filming: phone flat on a table, Measure app, Level, should read 0. The squat and RDL are already protected from this
  (depth at the feet, round forty-six). No camera number moved. Client only; rides the next build.
