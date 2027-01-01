import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getJson } from "@/lib/queryClient";
import { prepareLibrary, type PickerChoices, type PickerExercise, type PreparedExercise } from "@shared/workout-picker";

/**
 * What the Workout Picker's page and the AI coach's workout card both read from the server: the
 * person's own exercise library, their saved choices, what they lifted lately and today's
 * check-in. The rules that turn this into a workout are shared/workout-picker.ts.
 */

export type LastLift = { weight: number; unit: string | null; reps: string | null; date: string };
export type PickerLibraryPayload = {
  exercises: PickerExercise[];
  choices: PickerChoices;
  /** Nothing saved yet: the page opens with level, goal and equipment showing. */
  firstVisit: boolean;
  recentBases: string[];
  last: Record<string, LastLift>;
  readiness: "green" | "yellow" | "red" | null;
  starter: { id: number; name: string } | null;
  /** The last one-day workout saved from the picker, offered to do again. */
  lastPicked: { id: number; name: string } | null;
};

const API_BY_ROLE: Record<string, string> = {
  athlete: "/api/athlete/workout-picker",
  coach: "/api/coach/my/workout-picker",
  admin: "/api/admin/my/workout-picker",
};
const PROGRAM_PAGE_BY_ROLE: Record<string, string> = { athlete: "/athlete/programs", coach: "/coach/programs", admin: "/admin/programs" };

export const pickerApiFor = (role: string | undefined): string => API_BY_ROLE[role ?? ""] ?? API_BY_ROLE.athlete;
export const programPageFor = (role: string | undefined, programId: number): string => `${PROGRAM_PAGE_BY_ROLE[role ?? ""] ?? PROGRAM_PAGE_BY_ROLE.athlete}/${programId}`;

export function usePickerLibrary(role: string | undefined, enabled = true) {
  const api = pickerApiFor(role);
  const query = useQuery<PickerLibraryPayload>({ queryKey: [api], queryFn: () => getJson(api), enabled: enabled && role !== undefined });
  const lib: PreparedExercise[] = useMemo(() => prepareLibrary(query.data?.exercises ?? []), [query.data?.exercises]);
  const recent = useMemo(() => new Set(query.data?.recentBases ?? []), [query.data?.recentBases]);
  return { ...query, api, lib, recent };
}

export type PickerProfile = { allowed: boolean; choices: PickerChoices; firstVisit: boolean };

/** The person's saved level, goal and equipment, without the exercise library: what the Programs
 * page reads for its "Start here" card and its Workout Picker button. */
export function usePickerProfile(role: string | undefined) {
  const api = `${pickerApiFor(role)}/choices`;
  return useQuery<PickerProfile>({ queryKey: [api], queryFn: () => getJson(api), enabled: role !== undefined && role in API_BY_ROLE });
}
