/** WHICH OBJECT A MECHANICS DRILL ASKS THE DETECTOR FOR (2026-12-11).
 *
 *  Scott: "Make every camera system work on every lift." The mechanics tracker passed no class,
 *  so the object detector was inert on every throwing, hitting and swing drill and overwatch had
 *  one witness. The shipped model knows eight classes (med_ball, plate, baseball, golf_ball,
 *  tennis_ball, kettlebell, dumbbell, barbell); a drill whose ball is one of them asks for it.
 *
 *  Keyed by the drill's skill type, and ONLY where every drill of that type uses the same ball.
 *  "Throwing" covers baseball, football, volleyball and water polo, and "Shooting" covers four
 *  sports with four different balls the model has never seen, so those ask for nothing: asking
 *  for a baseball on a quarterback drill would lock onto whatever looks most like one. A drill
 *  that asks for nothing records that it has no object (shared/capture-object-system.ts).
 *
 *  The detection is a witness only. No mechanics number is read from it; it gives overwatch a
 *  second system to hold the body against and puts the lock's record in the export. It never
 *  refuses a take (Rule #1) and appoints no leader (Rule #3). */
const CLASS_BY_SKILL_TYPE: Record<string, string> = {
  Hitting: "baseball",
  Pitching: "baseball",
  Fielding: "baseball",
  Catching: "baseball",
  "Full Swing": "golf_ball",
  Groundstrokes: "tennis_ball",
  Serve: "tennis_ball",
};

export function objectClassForSkillType(skillType: string | null | undefined): string | null {
  if (!skillType) return null;
  return CLASS_BY_SKILL_TYPE[skillType] ?? null;
}

/** Every class this mapping can ask for, for the test that holds it to the shipped model. */
export const DRILL_OBJECT_CLASSES: readonly string[] = [...new Set(Object.values(CLASS_BY_SKILL_TYPE))];
