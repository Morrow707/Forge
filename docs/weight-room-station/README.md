# Weight room station: proposed design (2026-12-10)

Not built. `mock.html` is the working mock Scott approved piece by piece in one session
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
