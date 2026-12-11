# Weight room station (designed and built 2026-12-10)

BUILT the same day on Scott's "build it all out and upload". The app's station is at `/weight-room`
(`client/src/pages/weight-room.tsx`, `client/src/components/weight-room/`, `weight-room.css`),
its data layer is `client/src/lib/station-api.ts`, the shared rules are
`shared/weight-room-station.ts`, and the server is `server/weight-room-practice.ts`. See
"What is built, and what is not" at the end of this file.

`mock.html` is the working mock Scott approved piece by piece in one session
(published as a Claude artifact). Open it in a browser wrapped in a plain HTML page, or
republish it. Its last tab, "Build plan", is the build order.

Decisions Scott made, in his words where short:
- Plate pad: one row of plates and a small Load switch that slides to red Deload.
- Reps open at what the coach programmed; a changed rep count is saved for that athlete only.
- Missed rep, Out today, Limited today and Rotate are all a quick double tap.
- Every change saves by itself. Undo for ten seconds. Tap a saved set to fix it.
- lb and kg switch. No sound. Screen stays awake, with no label saying so.
- Racks are set by the coach ("strong athletes will lift with strong"); Forge never assigns.
  An athlete who walks up picks their name from the team list.
- No guest account. "Weight Room Entrance" on the sign-in screen, small, then a code:
  three letters the coach types once (editable by tapping them) and four numbers Forge makes
  per practice, like CAL-5786, plus a QR square.
- Night mode is the Scoreboard look, Light mode is Daylight. Ombre buttons and soft ombre
  tabs on the station only. Team colours follow Full Personalization.
- Blocks: each rack is on a block of the program; Rotate (double tap) and Back on every view.
- Big view keeps a small row of athlete pills with sets done.
- Coach's phone view: every rack's progress and the list of tablets.
- No leaderboard on the rack tablet. No spotter order. Max day is just a programmed day.
- Later, not now: bar speed at the rack, numbers only, no video.

Added later the same day:
- Lifts with no barbell: dumbbells take the weight in each hand, bodyweight lifts take reps only.
- Other bars in one tap (35, 15, trap bar, kilo bars).
- A new best updates the athlete's max by itself. Scott: "the system should auto update, no manualness
  needed, we already track prs automatically."
- One tap for how a set felt: easy, right, hard.
- A limited athlete can be given a different lift for the day.
- The station follows the device's language, English or Spanish (the mock is English only).
- End practice is a small double tap button on the coach's phone; it closes the code.
- No tablets: "Weight Room Entrance" in the menu of a phone that is already signed in turns the phone
  into a rack screen with the same code. Nobody is signed out; "Leave weight room" puts their own
  profile back.
- Each rack is on a block of the day's program. Rotate and Back are both a double tap.
- Works upright and sideways. Sideways on a tablet: weight on the left, reps and Save on the right, one screen.
- Phones turn too. Scott: "i only want this one thing to rotate, the weight room station, i don't
  want any of the rest of the app to rotate." Today `ios/App/App/Info.plist` allows landscape on
  every iPhone screen and there is no orientation plugin, so the build has to lock the rest of the
  app upright and let the station route alone follow the device. A web browser cannot be locked.
  Scott, same day: "same rule for ipads, lock everything but the station." iPad allows all four orientations today.
  Then, final: "actually, no, let everything rotate on ipad." So: iPhone locks everything but the station; iPad is left as it is, every screen free to turn.

Twelve more, all yes ("yes to all even the smaller ones"):
- Every set records which tablet or phone entered it.
- A new best typed on a student's phone still updates the max by itself (Scott wants no manual step);
  it is marked "from a phone" and the coach can undo it in one tap. This reading of his "yes" to a
  two-way question was my choice; he has not confirmed it.
- Two athletes with the same name show a jersey number.
- Someone not in Forge yet can be added by name for today; their sets are linked to an account later.
- Supersets: a block can hold two lifts, with an A/B switch.
- Timed work counts seconds instead of reps.
- The coach can change sets and reps for every rack mid-practice from their phone.
- An athlete with no max opens at the empty bar; their first set starts it.
- A tablet that joined before can reopen with no connection. Several teams: one code each.
- A short first-time walk-through. Included in the coach plan, no extra charge.
- Rack tiles and athlete names are soft pills with the ombre on the selected one, like the tabs. The walk-up button reads "+ Add athlete".
- The "Block 1 of 4 · next" line is white at night (dark in Light); the lift name is the team orange.
- No "every change is saved" label. The name across the top is bigger, the coach sets it (Falcons Football, Cougars Baseball), and it stays on one line, growing or shrinking to fill the space.

## On-screen notices (Scott, 2026-12-10)

Removed, do not add back: the screen-awake label; "Tap the number to type a weight"; "Coach programmed N"
(the changed-reps line "Saving 4 for Name only" stays); "Tap a saved set to fix it"; "Plates are each side";
the typed-weight note; "Double tap. One tap does nothing"; the whole-rack and Big view explainer lines; "You
place every athlete..."; the hints under the team name and the code letters; "Forge makes the numbers"; the
"This tablet is a guest" paragraph; the two start-screen explainer lines; the summary's "already in that
athlete's app" line.

Kept: "fixing set N", "Too late to undo", the wrong-code message, "Nobody was signed out", the bodyweight and
timed-lift lines, "Their first set starts it", and "No account needed" under Weight Room Entrance.

## What is built, and what is not (2026-12-10)

Built and run in a real browser against a real database: Weight Room Entrance on both sign-in
screens and in a signed-in phone's menu; Start weight room (the coach's Weight Room page, linked
from the dashboard's Today card); the code (three letters the coach can change, four numbers Forge
makes) and its QR square, which opens `/weight-room?code=...`; pick a rack; the plate pad with
Load and Deload, other bars, pounds and kilos; reps, missed rep, easy / right / hard; Save and
next; undo for ten seconds; fixing a saved set; dumbbell, bodyweight and timed lifts; blocks with
Rotate and Back; supersets; Big view; Whole rack; Out and Limited today; a different lift for a
limited athlete; add an athlete to a rack; a walk-up name for today and linking it to an athlete;
Set the racks; the coach's phone (racks, tablets, change today, new numbers, team name, rack
count); End practice and the summary; both looks; team colours from Full Personalization; a set
typed with no connection waits on the device and sends when the connection returns; a gold "new
best" tag on a saved set; a three-step walk-through.

ADDED 2026-12-11 (Scott: "build the nine things you left out"), each run on a real database
(`server/weight-room-station-follow-ups.itest.ts`) and looked at in a browser:
- Coach note chips on One athlete (Depth, Knees in, Bar speed good, Go up next week), kept for the
  day on `weight_room_athlete_days.notes`, listed under Coach notes in the summary.
- A set typed on a phone that joined with the code reads "from a phone". A new best from a phone
  has Undo in the summary: the set stays as logged, it stops showing as a best
  (`weight_room_set_marks.best_undone`, and `is_pr` is cleared on the set) and it no longer raises
  the max at the rack. LIMIT: if the athlete later re-saves that day from their own app, Forge's
  own best flag can come back on that set; the station keeps ignoring it.
- Film this set: opens the device camera; the clip is sent after the set is saved
  (`POST /api/public/weight-room/film`), filed as the athlete's own video and attached to that set.
  Refused for an athlete whose camera collection is off. A clip is not kept on the device, so with
  no connection it is not sent and the screen says so; the set is unaffected. Not for walk-up names.
- Jersey numbers: `team_members.jersey_number`, typed on Set the racks after tapping an athlete.
  Shown only where two athletes would read the same ("Caleb D. #12"); with no number they still
  get more letters of the last name.
- Scan the code on the entrance: the device camera reads the coach's QR square (the same reader the
  food scanner uses, loaded only when asked for).
- Set the racks lists the strongest first with each best, on the day's first barbell lift, from
  sets logged before today.
- A walk-up name's sets are listed at the rack and can be fixed like anybody's. They have no target:
  the weight opens at the empty bar.
- Out today and Limited today mark the athlete present on the attendance page for that day, unless
  the coach already marked the day there.
- Bar speed at the rack, numbers only: a reading from a bar sensor the school owns (Devices) shows
  on its set in m/s, against the speed zone the coach set, with a "slowed N%" flag past 20% and a
  suggested next weight (5% down when slower than the zone, 5% up when faster: a first rule, not a
  fitted one). The k-th reading of that lift that day is the k-th set. No camera number shows.
  Sensor sync runs every ten minutes, so a reading can appear some minutes after the set.

NOT checked: a real tablet or iPhone (the iPhone turning and the native sign-in link are
compile-checked only), Spanish on screen, reopening a tablet that was fully closed while offline,
the camera opening for Film this set and Scan the code (a headless browser has no camera; the
scanner showed its "could not be opened" line), and bar speed against a real sensor account.
