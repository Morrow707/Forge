// Forge's own functional-movement screen -- the same kind of battery
// FMS(R)/Y-Balance popularized, built and named independently since those
// are trademarked, certification-gated systems. This file is the single
// source of truth for the seeded "Forge Standard Screen" battery (read by
// server/seed.ts and reconcile-schema.ts) and the flagging/formatting rules
// every consumer (coach UI, corrective suggestions, AI context, admin feed)
// shares, so they can never quietly disagree about what a score means.

// Free text, not a closed union -- a coach types whatever grouping label
// makes sense to them (see the battery editor's Category field). Nothing
// downstream keys logic off a specific value, purely a display grouping.
export type MovementScreenScoreType = "grade_0_3" | "distance_in" | "time_sec" | "asymmetry_pct";
export type MovementScreenSide = "bilateral" | "unilateral";

export type MovementScreenTestDef = {
  testKey: string;
  label: string;
  category: string;
  scoreType: MovementScreenScoreType;
  // The coach's own typed unit label (e.g. "reps," "0-3," "sec") -- see
  // resolveMovementScreenUnitLabel. Omitted on the seeded Forge tests since
  // their generic movementScreenScoreUnit(scoreType) label is already
  // correct ("in," "/ 3").
  unitLabel?: string;
  side: MovementScreenSide;
  instructions: string;
  // Which FAULT_CORRECTIVE_KEYWORDS key (shared/fault-correctives.ts) to
  // suggest correctives from when this test comes back flagged.
  faultCode: string;
};

// The initial 10-test battery, covering all four categories. A coach who
// forks this can add, remove, or reword any of these freely -- nothing else
// in the app hardcodes this list, it's only ever read to seed the Forge-
// official battery once.
export const FORGE_STANDARD_SCREEN_TESTS: MovementScreenTestDef[] = [
  {
    testKey: "overhead_squat",
    label: "Overhead Squat",
    category: "postural",
    scoreType: "grade_0_3",
    side: "bilateral",
    instructions: "Feet shoulder-width, arms overhead, descend as far as comfortable. Watch for heel rise, knee valgus, excessive forward lean, or arms falling forward. 3 = clean depth with no compensation, 2 = one compensation, 1 = multiple compensations, 0 = pain.",
    faultCode: "hip_mobility_limited",
  },
  {
    testKey: "inline_lunge",
    label: "In-Line Lunge",
    category: "postural",
    scoreType: "grade_0_3",
    side: "unilateral",
    instructions: "Heel-to-toe stance on a line, back knee lowers to touch the floor. Watch for loss of balance, torso lean, or the front knee drifting off the line.",
    faultCode: "hip_mobility_limited",
  },
  {
    testKey: "single_leg_squat",
    label: "Single-Leg Squat",
    category: "postural",
    scoreType: "grade_0_3",
    side: "unilateral",
    instructions: "Single-leg stance, squat to ~60 degrees of knee flexion. Watch for hip drop, knee valgus, or excessive trunk lean.",
    faultCode: "hip_mobility_limited",
  },
  {
    testKey: "ankle_dorsiflexion",
    label: "Ankle Dorsiflexion (Weight-Bearing Lunge)",
    category: "mobility",
    scoreType: "distance_in",
    side: "unilateral",
    instructions: "Knee-to-wall lunge test, record the farthest distance (inches) from the wall the big toe can be while the knee still touches the wall, heel flat.",
    faultCode: "ankle_mobility_limited",
  },
  {
    testKey: "shoulder_mobility_reach",
    label: "Shoulder Mobility Reach",
    category: "mobility",
    scoreType: "distance_in",
    side: "unilateral",
    instructions: "One hand reaches over the shoulder, the other up the back, record the gap (inches) between fingertips. Smaller is better.",
    faultCode: "shoulder_mobility_limited",
  },
  {
    testKey: "trunk_stability_pushup",
    label: "Trunk Stability Push-Up",
    category: "power",
    scoreType: "grade_0_3",
    side: "bilateral",
    instructions: "From a push-up position, the whole body rises as one unit with no lag in the spine. Watch for hips sagging or hiking before the chest clears the floor.",
    faultCode: "core_stability_limited",
  },
  {
    testKey: "rotary_stability",
    label: "Rotary Stability",
    category: "power",
    scoreType: "grade_0_3",
    side: "unilateral",
    instructions: "Quadruped position, opposite hand/knee extend and touch together underneath. Watch for loss of balance or an inability to keep the spine neutral.",
    faultCode: "core_stability_limited",
  },
  {
    testKey: "y_balance_anterior",
    label: "Y-Balance, Anterior Reach",
    category: "balance",
    scoreType: "distance_in",
    side: "unilateral",
    instructions: "Single-leg stance, reach the free foot as far forward as possible without losing balance or touching down. Record the reach distance in inches.",
    faultCode: "balance_asymmetry",
  },
  {
    testKey: "y_balance_posteromedial",
    label: "Y-Balance, Posteromedial Reach",
    category: "balance",
    scoreType: "distance_in",
    side: "unilateral",
    instructions: "Same setup as the anterior reach, reaching diagonally back and toward the midline.",
    faultCode: "balance_asymmetry",
  },
  {
    testKey: "y_balance_posterolateral",
    label: "Y-Balance, Posterolateral Reach",
    category: "balance",
    scoreType: "distance_in",
    side: "unilateral",
    instructions: "Same setup as the anterior reach, reaching diagonally back and away from the midline.",
    faultCode: "balance_asymmetry",
  },
];

export function movementScreenCategoryLabel(category: string): string {
  const labels: Record<string, string> = {
    postural: "Postural",
    balance: "Balance",
    power: "Power",
    mobility: "Mobility",
    other: "Other",
  };
  return labels[category] ?? category;
}

export function movementScreenScoreUnit(scoreType: string): string {
  const units: Record<string, string> = {
    grade_0_3: "/ 3",
    distance_in: "in",
    time_sec: "sec",
    asymmetry_pct: "%",
  };
  return units[scoreType] ?? "";
}

// A coach's own typed unit label wins over the generic one for its
// scoreType -- see the unitLabel field's own comment on MovementScreenTestDef
// for why this exists (the battery editor's Score Type field is a plain
// text box, not a picker, so whatever they typed should actually show up).
export function resolveMovementScreenUnitLabel(scoreType: string, unitLabel?: string | null): string {
  const trimmed = unitLabel?.trim();
  return trimmed ? trimmed : movementScreenScoreUnit(scoreType);
}

export function formatMovementScreenScore(scoreType: string, value: number, unitLabel?: string | null): string {
  if (scoreType === "grade_0_3" && !unitLabel?.trim()) return `${value}/3`;
  return `${value}${resolveMovementScreenUnitLabel(scoreType, unitLabel)}`;
}

// Turns whatever a coach types into the battery editor's Score Type field
// (a plain text box, e.g. "0-3," "reps," "sec," "% asymmetry") into the one
// canonical scoreType the rest of the app actually needs to know -- which
// absolute-value flagging rule applies (see MOVEMENT_SCREEN_LOW_GRADE_THRESHOLD)
// and how the manual-entry number input behaves. Their exact text is kept
// separately as unitLabel for display; this only decides behavior, and
// defaults to the generic numeric bucket (no absolute-value flagging, just
// the L/R asymmetry check every unilateral test already gets) for anything
// that doesn't look like a grade, a percentage, or a time.
export function inferMovementScreenScoreType(text: string): MovementScreenScoreType {
  const t = text.trim().toLowerCase();
  if (!t) return "distance_in";
  if (t.includes("0-3") || t.includes("0 to 3") || t.includes("grade")) return "grade_0_3";
  if (t.includes("%") || t.includes("asym")) return "asymmetry_pct";
  if (t.includes("sec") || t.includes("time") || t === "s") return "time_sec";
  return "distance_in";
}

// A grade of 1 or 0 (out of 3) is the same "clear compensation present"
// threshold the classic 0-3 movement-screen scale is built around -- not
// something to tune per test, it's what the scale itself means.
export const MOVEMENT_SCREEN_LOW_GRADE_THRESHOLD = 1;

// Limb symmetry index red-flag convention used broadly in return-to-play
// literature -- a starting default, not a clinical cutoff for any one
// athlete. Applied when a unilateral test has both a left and right result
// in the same session (see createMovementScreen in storage.ts).
export const MOVEMENT_SCREEN_ASYMMETRY_FLAG_PCT = 10;

export function testKeyFromForgeStandardScreen(testKey: string): MovementScreenTestDef | undefined {
  return FORGE_STANDARD_SCREEN_TESTS.find((t) => t.testKey === testKey);
}

// ---------- Side-to-side rule, per test ----------
// One flat 10% rule misses the gaps coaches actually flag: a Y-Balance
// anterior reach is usually judged on an absolute gap of about 4 cm (1.6 in)
// between legs, and a percentage of a long reach lets a bigger gap through.
// So every test can carry its own rule. A test with none set takes the rule
// Forge's own standard screen gives its test key, and anything else keeps the
// old 10%.
export type MovementScreenAsymmetryUnit = "pct" | "in";
export type MovementScreenAsymmetryRule = { unit: MovementScreenAsymmetryUnit; threshold: number };

export const Y_BALANCE_ANTERIOR_GAP_IN = 1.6;

const STANDARD_ASYMMETRY_RULES: Record<string, MovementScreenAsymmetryRule> = {
  y_balance_anterior: { unit: "in", threshold: Y_BALANCE_ANTERIOR_GAP_IN },
};

export function asymmetryRuleFor(
  testKey: string,
  unit?: string | null,
  threshold?: number | null,
): MovementScreenAsymmetryRule {
  if ((unit === "pct" || unit === "in") && threshold != null && threshold > 0) return { unit, threshold };
  return STANDARD_ASYMMETRY_RULES[testKey] ?? { unit: "pct", threshold: MOVEMENT_SCREEN_ASYMMETRY_FLAG_PCT };
}

// The gap between the two sides in the rule's own unit: inches apart, or the
// difference as a percent of the bigger side.
export function sideGap(rule: MovementScreenAsymmetryRule, left: number, right: number): number {
  const diff = Math.abs(left - right);
  if (rule.unit === "in") return diff;
  const bigger = Math.max(left, right);
  return bigger > 0 ? (diff / bigger) * 100 : 0;
}

export function sidesAreAsymmetric(rule: MovementScreenAsymmetryRule, left: number, right: number): boolean {
  return sideGap(rule, left, right) > rule.threshold;
}

export function describeAsymmetryRule(rule: MovementScreenAsymmetryRule): string {
  return rule.unit === "in" ? `more than ${rule.threshold} in apart` : `more than ${rule.threshold}% apart`;
}

// ---------- Y-Balance by leg length ----------
// Reach divided by leg length, so a tall and a short athlete can be compared,
// and the composite: the three reaches added up and divided by three times the
// leg length. The raw inches stay on the results; this is computed on read.
export const Y_BALANCE_DIRECTIONS = [
  { testKey: "y_balance_anterior", label: "Anterior" },
  { testKey: "y_balance_posteromedial", label: "Posteromedial" },
  { testKey: "y_balance_posterolateral", label: "Posterolateral" },
] as const;

export type YBalanceSide = {
  side: "left" | "right";
  reachPct: { testKey: string; label: string; pct: number }[];
  compositePct: number | null;
};

export function yBalanceByLegLength(
  results: { testKey: string; side: string | null; scoreValue: number }[],
  legLengthIn: number | null | undefined,
): YBalanceSide[] {
  if (!legLengthIn || legLengthIn <= 0) return [];
  const out: YBalanceSide[] = [];
  for (const side of ["left", "right"] as const) {
    const reachPct = Y_BALANCE_DIRECTIONS.flatMap((d) => {
      const r = results.find((x) => x.testKey === d.testKey && x.side === side);
      return r ? [{ testKey: d.testKey, label: d.label, pct: Math.round((r.scoreValue / legLengthIn) * 1000) / 10 }] : [];
    });
    if (reachPct.length === 0) continue;
    const compositePct =
      reachPct.length === Y_BALANCE_DIRECTIONS.length
        ? Math.round((reachPct.reduce((sum, r) => sum + r.pct, 0) / Y_BALANCE_DIRECTIONS.length) * 10) / 10
        : null;
    out.push({ side, reachPct, compositePct });
  }
  return out;
}

// ---------- This screen against the last one ----------
// Which way is better depends on the score type: a higher grade, a longer
// reach and a smaller side-to-side gap are all better. A time can go either
// way (a hold you want longer, a hop you want shorter), so it gets no verdict.
export type MovementScreenChange = {
  previousValue: number;
  change: number;
  direction: "better" | "worse" | "same" | "unknown";
  wasFlagged: boolean;
};

export function changeFromPrevious(
  scoreType: string,
  current: { scoreValue: number },
  previous: { scoreValue: number; flagged: boolean },
): MovementScreenChange {
  const change = Math.round((current.scoreValue - previous.scoreValue) * 10) / 10;
  let direction: MovementScreenChange["direction"] = "unknown";
  if (change === 0) direction = "same";
  else if (scoreType === "grade_0_3" || scoreType === "distance_in") direction = change > 0 ? "better" : "worse";
  else if (scoreType === "asymmetry_pct") direction = change < 0 ? "better" : "worse";
  return { previousValue: previous.scoreValue, change, direction, wasFlagged: previous.flagged };
}

export function resultKey(r: { testKey: string; side: string | null }): string {
  return `${r.testKey}:${r.side ?? "both"}`;
}
