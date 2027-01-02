import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AssignProgramDialog } from "@/components/assign-program-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CaraCompliancePanel } from "@/components/cara-compliance-panel";
import { TeamChallengesSection } from "@/components/team-challenges-panel";
import { GameDaysSection } from "@/components/game-days-panel";
import { TeamBrandingDialog } from "@/components/team-branding-dialog";
import { TestingDayImportDialog } from "@/components/testing-day-import-dialog";
import { WeighInImportDialog } from "@/components/weigh-in-import-dialog";
import { NutritionSheetImportDialog } from "@/components/nutrition-sheet-import-dialog";
import { InjuryIntakeImportDialog } from "@/components/injury-intake-import-dialog";
import { TestingDataImportDialog } from "@/components/testing-data-import-dialog";
import { PlayerIntakeImportDialog } from "@/components/player-intake-import-dialog";
import { CoachHistoryImportDialog } from "@/components/coach-history-import-dialog";
import { ProvisionalRosterPanel } from "@/components/provisional-roster-panel";
import { ManageRosterGroupsDialog } from "@/components/manage-roster-groups-dialog";
import { toggleInSet } from "@/components/filter-chip-group";
import { Skeleton } from "@/components/skeleton";
import { Sparkline } from "@/components/stat-tile";
import {
  HealthStatusToggle,
  WellnessBadge,
  AcwrBadge,
  type HealthStatus,
} from "@/components/athlete-status-badges";
import type { ReadinessLevel } from "@shared/wellness";
import type { AcwrRiskLevel } from "@shared/load";
import { resolveRosterGroups, type RosterGroup } from "@shared/roster-groups";
import { seatIsHeld, seatIsDueBack } from "@shared/roster-hold";
import { todayIso } from "@/lib/local-date";
import { apiRequest, getJson, ApiError, resolveApiUrl } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { toast } from "sonner";
import { toCsv } from "@/lib/csv";
import { shareOrDownloadBlob } from "@/lib/share-file";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/hooks/use-auth";
import {
  Users,
  UserPlus,
  Send,
  Plus,
  X,
  Search,
  Copy,
  HeartPulse,
  HeartCrack,
  Camera,
  ClipboardList,
  Scale,
  Apple,
  Stethoscope,
  Gauge,
  UserPlus2,
  History,
  Palette,
  Trash2,
  Download,
  CheckSquare,
  ArrowRightLeft,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  Loader2,
  BellRing,
  Tags,
  AlertTriangle,
  PauseCircle,
  RotateCcw,
} from "lucide-react";
import { ReadFailed } from "@/components/read-failed";
import { msg, useT } from "@/i18n";

type PhotoImportKind = "testing-day" | "weigh-in" | "nutrition" | "injury" | "testing-data" | "player-intake" | "lift-history";

const PHOTO_IMPORT_OPTIONS: { kind: PhotoImportKind; label: string; description: string; icon: typeof Camera }[] = [
  {
    kind: "testing-day",
    label: msg("Testing Day Results"),
    description: msg("40yd, vertical, broad jump, bench/squat/deadlift maxes"),
    icon: ClipboardList,
  },
  { kind: "weigh-in", label: msg("Weigh-In Sheet"), description: msg("Team body weights, all at once"), icon: Scale },
  { kind: "nutrition", label: msg("Nutrition Sheet"), description: msg("Macro/target sheet from a coach or RD"), icon: Apple },
  {
    kind: "injury",
    label: msg("Injury History Intake"),
    description: msg("Pre-participation physical / injury form"),
    icon: Stethoscope,
  },
  {
    kind: "testing-data",
    label: msg("OVR / Perch Printout"),
    description: msg("Velocity-based training device output"),
    icon: Gauge,
  },
  {
    kind: "player-intake",
    label: msg("Player Intake Sheet"),
    description: msg("New tryout/sign-up sheet, creates claim codes"),
    icon: UserPlus2,
  },
  {
    kind: "lift-history",
    label: msg("Old Lifting History"),
    description: msg("Old program sheets or a spreadsheet of what athletes lifted"),
    icon: History,
  },
];

type RosterEntry = {
  id: number;
  name: string;
  email: string;
  sport?: string | null;
  position?: string | null;
  healthStatus?: HealthStatus;
  groupId?: string | null;
  /** THE OFF-SEASON HOLD (shared/roster-hold.ts). Optional because the teams endpoint reuses this
   *  type for its member rows and does not select them; `/api/coach/roster` always sends both. */
  heldAt?: string | null;
  heldUntil?: string | null;
};
type TeamMember = { athlete: RosterEntry };
type TeamEntry = {
  id: number;
  name: string;
  code: string | null;
  members: TeamMember[];
  // Which coaches on the staff are assigned to this team (see teamCoaches
  // in shared/schema.ts). Empty means everyone on the staff sees it.
  coaches: { id: number; name: string; staffTitle: string | null }[];
  brandLogoUrl: string | null;
  brandPrimaryColor: string | null;
  brandSecondaryColor: string | null;
};
type ProgramSummary = { id: number; name: string };
type StaffResponse = {
  primaryCoachId: number;
  staff: { id: number; name: string; staffTitle: string | null }[];
};

type RosterSortColumn = "name" | "sport" | "position" | "health" | "email";

// Kept in sync with the hook call below -- shared so the indicator's own
// "have we crossed the threshold yet" styling matches what actually
// triggers the refresh.
const PULL_REFRESH_THRESHOLD = 60;

const ROSTER_SORT_COLUMNS: { column: RosterSortColumn; label: string }[] = [
  { column: "name", label: msg("Name") },
  { column: "sport", label: msg("Sport") },
  { column: "position", label: msg("Position") },
  { column: "health", label: msg("Health") },
  { column: "email", label: msg("Email") },
];

// Sentinel used for both the group filter chips and the group-select's own
// current value whenever an athlete's groupId is null, or no longer
// matches any group in the coach's current (resolved) list -- e.g. that
// group was since removed. Never sent to the server as a real groupId;
// setGroupMutation translates it back to null.
const UNASSIGNED_GROUP_KEY = "__unassigned__";

// Which chip/select value an athlete currently reads as -- a stale groupId
// (the group it pointed at got deleted) reads exactly like never having
// been assigned one, per coachAthletes.groupId's own comment in
// shared/schema.ts.
function athleteGroupKey(athlete: RosterEntry, groups: RosterGroup[]): string {
  return athlete.groupId && groups.some((g) => g.id === athlete.groupId)
    ? athlete.groupId
    : UNASSIGNED_GROUP_KEY;
}

// String key each column sorts by -- blanks (no sport/position on file)
// always sort to the end regardless of direction, rather than clumping at
// the top on an ascending sort the way an empty string naturally would.
function rosterSortValue(a: RosterEntry, column: RosterSortColumn): string {
  switch (column) {
    case "name":
      return a.name;
    case "sport":
      return a.sport ?? "";
    case "position":
      return a.position ?? "";
    case "health":
      return a.healthStatus ?? "healthy";
    case "email":
      return a.email;
  }
}

export default function CoachRoster() {
  const t = useT();
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const {
    data: allSeats = [],
    isLoading: rosterLoading,
    isError: rosterFailed,
    refetch: refetchRoster,
  } = useQuery<RosterEntry[]>({
    queryKey: ["/api/coach/roster"],
  });
  /* ONE LIST FROM THE SERVER, SPLIT HERE, AND `roster` KEEPS ITS OLD MEANING.
   *
   * getRosterForCoach carries `heldAt` on every row rather than answering two queries, because
   * two lists is how a parked athlete becomes invisible to a surface nobody remembered -- and it
   * is already team-narrowed, which a second endpoint would have had to re-scope (see
   * getHeldSeatsForCoach, which is billing-scoped and deliberately never served as rows).
   *
   * Every existing reader of `roster` on this screen means the ACTIVE roster: the tab's count,
   * the healthy/hurt split, who is missing today's check-in, the group counts, the CSV. So the
   * binding is renamed and `roster` is the active seats, which leaves all of them correct with
   * no edit each -- shared/roster-hold.ts question 5, and the alternative was fifteen call sites
   * each deciding for itself. */
  const parked = (a: RosterEntry) => seatIsHeld({ heldAt: a.heldAt ?? null });
  const roster = allSeats.filter((a) => !parked(a));
  const heldSeats = allSeats.filter(parked);
  const [holdUntilInput, setHoldUntilInput] = useState("");
  /* DUE BACK DRIVES A PROMPT, NEVER AN ACTION (shared/roster-hold.ts, seatIsDueBack). Bringing a
   * seat back starts billing it, and money does not move unattended here -- coach-band-drift-job
   * ships the measurement and leaves its switch unset for the same reason. It is also the better
   * product: a coach who parked sixty in June brings back fifty-five in August because five
   * graduated, so one confirmable list they can uncheck beats fifty-five silent auto-lifts.
   *
   * `todayIso` rather than toISOString().slice(0,10) -- the return date is a calendar date the
   * coach typed, and local-date.test.ts records what the UTC version gets wrong at the edges. */
  const today = todayIso();
  const dueBack = heldSeats.filter((a) =>
    seatIsDueBack({ heldAt: a.heldAt ?? null, heldUntil: a.heldUntil ?? null }, today),
  );
  const { data: teams = [], refetch: refetchTeams } = useQuery<TeamEntry[]>({
    queryKey: ["/api/coach/teams"],
  });
  // Who is on this coach's staff, and whether this coach is the staff's
  // primary -- same signal CoachingStaffDialog uses (primaryCoachId ===
  // my id). Only the primary may assign coaches to a team; everyone else
  // just reads the assignment off the card.
  const { user: currentCoach } = useAuth();
  const { data: staffData } = useQuery<StaffResponse>({
    queryKey: ["/api/coach/staff"],
    queryFn: () => getJson("/api/coach/staff"),
  });
  const isPrimaryCoach = staffData?.primaryCoachId === currentCoach?.id;
  // Coach-named roster subdivisions (see shared/roster-groups.ts) -- raw
  // stored value comes back null until a coach customizes it, so this page
  // (like ManageRosterGroupsDialog) applies resolveRosterGroups itself
  // rather than ever depending on the server having written the default.
  const { data: rosterGroupsData } = useQuery<{ rosterGroups: RosterGroup[] | null }>({
    queryKey: ["/api/coach/roster-groups"],
  });
  const groups = resolveRosterGroups(rosterGroupsData?.rosterGroups);
  const { data: programs = [], refetch: refetchPrograms } = useQuery<ProgramSummary[]>({
    queryKey: ["/api/coach/programs"],
  });
  const { data: wellnessToday = [], refetch: refetchWellnessToday } = useQuery<
    {
      athleteId: number;
      sleepHours: number;
      soreness: number;
      stress: number;
      score: number;
      level: ReadinessLevel;
    }[]
  >({
    queryKey: ["/api/coach/roster-wellness"],
    refetchInterval: 60_000,
  });
  const wellnessByAthlete = new Map(wellnessToday.map((w) => [w.athleteId, w]));
  // Roster athletes with no row in wellnessToday -- same "absent means not
  // checked in yet, not a real zero" convention getRosterWellnessToday
  // itself documents -- backs both the "Nudge N athletes" toolbar button's
  // count and its disabled state below.
  const missingWellnessCount = roster.filter((a) => !wellnessByAthlete.has(a.id)).length;
  const { data: acwrToday = [], refetch: refetchAcwrToday } = useQuery<
    { athleteId: number; athleteName: string; ratio: number | null; level: AcwrRiskLevel }[]
  >({
    queryKey: ["/api/coach/roster-acwr"],
    refetchInterval: 60_000,
  });
  const acwrByAthlete = new Map(acwrToday.map((w) => [w.athleteId, w]));
  // Object keyed by athleteId (see the route's comment for why it's not a
  // Map over the wire) of each athlete's last-7-days daily training load --
  // an athlete with nothing logged this week just has no key, so the row
  // renders no sparkline rather than a fabricated flat line.
  const { data: loadTrendByAthlete = {} } = useQuery<Record<string, number[]>>({
    queryKey: ["/api/coach/roster-load-trend"],
    refetchInterval: 60_000,
  });

  // Pull-to-refresh re-fetches every query this page reads from, rather
  // than a single "the" query -- roster/teams/programs/wellness/ACWR all
  // feed the visible tabs.
  const { containerRef, pullDistance, isRefreshing } = usePullToRefresh(
    async () => {
      await Promise.all([
        refetchRoster(),
        refetchTeams(),
        refetchPrograms(),
        refetchWellnessToday(),
        refetchAcwrToday(),
      ]);
    },
    { threshold: PULL_REFRESH_THRESHOLD },
  );

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignAthleteIds, setAssignAthleteIds] = useState<number[]>([]);

  const [teamDialogOpen, setTeamDialogOpen] = useState(false);
  const [brandingTeamId, setBrandingTeamId] = useState<number | null>(null);
  const [newTeamName, setNewTeamName] = useState("");

  const [addFreeAgentOpen, setAddFreeAgentOpen] = useState(false);
  const [freeAgentEmail, setFreeAgentEmail] = useState("");

  // Which photo-import dialog is open, if any -- one launcher picker
  // instead of six separate toolbar buttons. See PHOTO_IMPORT_OPTIONS
  // below the component for the picker's own list.
  const [photoImportPickerOpen, setPhotoImportPickerOpen] = useState(false);
  const [activePhotoImport, setActivePhotoImport] = useState<PhotoImportKind | null>(null);
  // SAID BEFORE THE PHOTO IS TAKEN. The server refuses a reading without the program's plan, and
  // refuses the athletic trainer every sheet but the injury intake; both used to be learned only
  // after the sheet had been photographed and sent.
  const { data: coachEntitlements } = useQuery<{ planActive?: boolean }>({
    queryKey: ["/api/coach/entitlements"],
  });
  const photoImportBlockedReason = (kind: PhotoImportKind): string | null => {
    if (currentCoach?.isAthleticTrainer && kind !== "injury") {
      return t("Not open to the athletic trainer's account. Ask a coach on the staff.");
    }
    if (coachEntitlements?.planActive === false) {
      return t("Reading a photo needs the program's plan to be active.");
    }
    return null;
  };

  const [rosterSearch, setRosterSearch] = useState("");
  const [healthFilter, setHealthFilter] = useState<"all" | HealthStatus>("all");
  // Multi-select, same "none active means all" convention as
  // FilterChipGroup -- keyed by group id, or UNASSIGNED_GROUP_KEY for the
  // "no group" chip.
  const [groupFilter, setGroupFilter] = useState<Set<string>>(new Set());
  const [manageGroupsOpen, setManageGroupsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"roster" | "teams" | "compliance">("roster");

  // Bulk selection on the Roster grid -- Assign Program, Add to Team, and
  // CSV export all work off this set. Off by default so the grid stays a
  // plain click-to-open-profile list until a coach actually wants to act on
  // more than one athlete at once.
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkAddTeamId, setBulkAddTeamId] = useState("");

  // Roster table sort -- client-side over whatever's already in `roster`
  // (no separate API param; the whole roster is fetched up front already).
  // Defaults to Name ascending so the list has a stable, predictable order
  // before a coach ever taps a header.
  const [sortColumn, setSortColumn] = useState<RosterSortColumn>("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  function toggleSort(column: RosterSortColumn) {
    if (sortColumn === column) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDir("asc");
    }
  }

  function toggleSelected(athleteId: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(athleteId)) next.delete(athleteId);
      else next.add(athleteId);
      return next;
    });
  }

  function exitSelectMode() {
    setSelectMode(false);
    setSelectedIds(new Set());
    setBulkAddTeamId("");
  }

  const healthyCount = roster.filter((a) => (a.healthStatus ?? "healthy") === "healthy").length;
  const hurtCount = roster.filter((a) => a.healthStatus === "hurt").length;

  const filteredRoster = roster.filter((a) => {
    if (healthFilter !== "all" && (a.healthStatus ?? "healthy") !== healthFilter) return false;
    if (groupFilter.size > 0 && !groupFilter.has(athleteGroupKey(a, groups))) return false;
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      a.name.toLowerCase().includes(q) ||
      a.email.toLowerCase().includes(q) ||
      (a.sport ?? "").toLowerCase().includes(q) ||
      (a.position ?? "").toLowerCase().includes(q)
    );
  });

  const sortedRoster = [...filteredRoster].sort((a, b) => {
    const av = rosterSortValue(a, sortColumn);
    const bv = rosterSortValue(b, sortColumn);
    if (av === "" && bv !== "") return 1;
    if (bv === "" && av !== "") return -1;
    const cmp = av.localeCompare(bv, undefined, { sensitivity: "base" });
    return sortDir === "asc" ? cmp : -cmp;
  });

  const createTeamMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/coach/teams", { name: newTeamName });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/coach/teams"] });
      setTeamDialogOpen(false);
      setNewTeamName("");
      toast.success(t("Team created"));
    },
    onError: (err: ApiError) => toast.error(err.message || t("Could not create team")),
  });

  const addFreeAgentMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/coach/roster/add-free-agent", {
        email: freeAgentEmail,
      });
      return res.json();
    },
    onSuccess: (result: { athleteName: string }) => {
      setAddFreeAgentOpen(false);
      setFreeAgentEmail("");
      toast.success(t("Invite sent to {name}, they'll show up on your roster once they accept", { name: result.athleteName }));
    },
    onError: (err: ApiError) => toast.error(err.message || t("Could not send that invite")),
  });

  // One-click bulk nudge -- pings every roster athlete missing today's
  // wellness check-in (see missingWellnessCount above) via the server's own
  // roster/wellness join, so this always matches what the toolbar button's
  // count shows a coach right before they click it.
  const nudgeWellnessMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/coach/roster/nudge-wellness");
      return res.json() as Promise<{ nudged: number }>;
    },
    onSuccess: ({ nudged }) => {
      toast.success(
        nudged > 0
          ? t.plural(nudged, "Nudged {count} athlete to check in", "Nudged {count} athletes to check in")
          : t("Everyone's already checked in today"),
      );
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't send nudges")),
  });

  const addToTeamMutation = useMutation({
    mutationFn: async ({ teamId, athleteId }: { teamId: number; athleteId: number }) => {
      await apiRequest("POST", `/api/coach/teams/${teamId}/members`, { athleteId });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/coach/teams"] });
      toast.success(t("Added to team"));
    },
    // The one mutation here that had no onError, and the one whose failure a coach
    // most needs to read: a join refused at the plan ceiling answers with the
    // "move up a plan" message, which silently went nowhere -- the athlete simply
    // did not appear and nothing said why.
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't add that athlete to the team")),
  });

  const bulkAddToTeamMutation = useMutation({
    mutationFn: async ({ teamId, athleteIds }: { teamId: number; athleteIds: number[] }) => {
      await apiRequest("POST", `/api/coach/teams/${teamId}/members/bulk`, { athleteIds });
    },
    onSuccess: (_, { athleteIds }) => {
      qc.invalidateQueries({ queryKey: ["/api/coach/teams"] });
      toast.success(t.plural(athleteIds.length, "Added {count} athlete to team", "Added {count} athletes to team"));
      exitSelectMode();
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't add everyone to that team")),
  });

  /* PARK A COHORT, AND BRING ONE BACK. The roster screen already had multi-select and a bulk
   * add-to-team; this is the same selection with a different verb, which is how a season
   * actually ends.
   *
   * The route reports PER ATHLETE rather than failing the batch (a selection of sixty may hold
   * one athlete outside this coach's team scope), so the toast says what did not move instead of
   * refusing the lot. That is the opposite trade from assigning a program, which fails closed
   * because a half-assigned program is a training plan nobody has. */
  const bulkHoldMutation = useMutation({
    mutationFn: async ({ athleteIds, heldUntil }: { athleteIds: number[]; heldUntil: string | null }) => {
      const res = await apiRequest("POST", "/api/coach/roster/hold", { athleteIds, heldUntil });
      return (await res.json()) as { held: number; skipped: number };
    },
    onSuccess: ({ held, skipped }) => {
      qc.invalidateQueries({ queryKey: ["/api/coach/roster"] });
      qc.invalidateQueries({ queryKey: ["/api/coach/plan"] });
      toast.success(
        `${held} athlete${held === 1 ? "" : "s"} on hold` +
          (skipped > 0 ? `, ${skipped} couldn't be` : ""),
      );
      exitSelectMode();
      setHoldUntilInput("");
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't put those athletes on hold")),
  });

  const unholdMutation = useMutation({
    mutationFn: async (athleteIds: number[]) => {
      const res = await apiRequest("POST", "/api/coach/roster/unhold", { athleteIds });
      return (await res.json()) as { broughtBack: number; skipped: number };
    },
    onSuccess: ({ broughtBack, skipped }) => {
      qc.invalidateQueries({ queryKey: ["/api/coach/roster"] });
      qc.invalidateQueries({ queryKey: ["/api/coach/plan"] });
      toast.success(
        t.plural(broughtBack, "{count} athlete back on your roster", "{count} athletes back on your roster") +
          (skipped > 0 ? `, ${t("{count} couldn't be", { count: skipped })}` : ""),
      );
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't bring those athletes back")),
  });

  // Moves one athlete from their current team straight to another --
  // distinct from add/remove, which each only touch one side of the
  // membership. teamMembers has no exclusivity constraint (an athlete can
  // technically be on more than one team), but "move" is still the common
  // real request: swap a kid from JV to Varsity in one action instead of
  // two separate roster edits that could be left half-done.
  const moveToTeamMutation = useMutation({
    mutationFn: async ({
      fromTeamId,
      toTeamId,
      athleteId,
    }: {
      fromTeamId: number;
      toTeamId: number;
      athleteId: number;
    }) => {
      await apiRequest("POST", `/api/coach/teams/${toTeamId}/members`, { athleteId });
      await apiRequest("DELETE", `/api/coach/teams/${fromTeamId}/members/${athleteId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/coach/teams"] });
      toast.success(t("Moved to new team"));
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't move that athlete")),
  });

  // One mutation shared by every row's group <Select>, rather than one
  // useMutation per row -- same "define once in the parent, call from the
  // map" shape as moveToTeamMutation/addToTeamMutation above.
  const setGroupMutation = useMutation({
    mutationFn: async ({ athleteId, groupId }: { athleteId: number; groupId: string | null }) => {
      await apiRequest("PATCH", `/api/coach/roster/${athleteId}/group`, { groupId });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/coach/roster"] });
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't update group")),
  });

  function exportRosterCsv(rows: RosterEntry[]) {
    const csv = toCsv(
      ["Name", "Email", "Sport", "Position", "Health Status"],
      rows.map((a) => [a.name, a.email, a.sport ?? "", a.position ?? "", a.healthStatus ?? "healthy"]),
    );
    const blob = new Blob([csv], { type: "text/csv" });
    shareOrDownloadBlob(blob, "roster.csv", "Roster Export");
  }

  const removeFromTeamMutation = useMutation({
    mutationFn: async ({ teamId, athleteId }: { teamId: number; athleteId: number }) => {
      await apiRequest("DELETE", `/api/coach/teams/${teamId}/members/${athleteId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/coach/teams"] });
      setRemoveTarget(null);
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't remove that athlete")),
  });
  const [removeTarget, setRemoveTarget] = useState<{
    teamId: number;
    teamName: string;
    athleteId: number;
    athleteName: string;
  } | null>(null);

  const deleteTeamMutation = useMutation({
    mutationFn: async (teamId: number) => {
      await apiRequest("DELETE", `/api/coach/teams/${teamId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/coach/teams"] });
      // The roster rows carry each athlete's team label, so they go stale too.
      qc.invalidateQueries({ queryKey: ["/api/coach/roster"] });
      toast.success(t("Team deleted"));
      setDeleteTeamTarget(null);
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't delete that team")),
  });
  const [deleteTeamTarget, setDeleteTeamTarget] = useState<{
    id: number;
    name: string;
    memberCount: number;
  } | null>(null);

  function openAssignFor(athleteIds: number[]) {
    setAssignAthleteIds(athleteIds);
    setAssignOpen(true);
  }

  return (
    <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
      <AppShell
        title={t("Roster & Teams")}
        actions={
          <div className="flex flex-wrap gap-2">
            {activeTab === "roster" && roster.length > 0 && (
              <>
                <Button
                  size="sm"
                  variant={selectMode ? "default" : "outline"}
                  onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  {selectMode ? t("Cancel Select") : t("Select")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => exportRosterCsv(selectedIds.size > 0 ? sortedRoster.filter((a) => selectedIds.has(a.id)) : sortedRoster)}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t("Export CSV")}
                </Button>
                {missingWellnessCount > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={nudgeWellnessMutation.isPending}
                    onClick={() => nudgeWellnessMutation.mutate()}
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    {nudgeWellnessMutation.isPending
                      ? t("Nudging...")
                      : t.plural(missingWellnessCount, "Nudge {count} athlete", "Nudge {count} athletes")}
                  </Button>
                )}
              </>
            )}
            <Button size="sm" variant="outline" onClick={() => setAddFreeAgentOpen(true)}>
              <UserPlus className="h-3.5 w-3.5" />
              {t("Add Free Agent")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPhotoImportPickerOpen(true)}>
              <Camera className="h-3.5 w-3.5" />
              {t("Import Photo")}
            </Button>
            <Button size="sm" onClick={() => openAssignFor([])}>
              <Send className="h-3.5 w-3.5" />
              {t("Assign Program")}
            </Button>
          </div>
        }
        subheader={
          <div className="flex flex-wrap items-center gap-2">
            <TabsList>
              <TabsTrigger value="roster">{t("Roster ({count})", { count: roster.length })}</TabsTrigger>
              <TabsTrigger value="teams">{t("Teams ({count})", { count: teams.length })}</TabsTrigger>
              <TabsTrigger value="compliance">{t("Compliance")}</TabsTrigger>
            </TabsList>
            {activeTab === "roster" && roster.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setHealthFilter("all")}
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
                    healthFilter === "all"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("All ({count})", { count: roster.length })}
                </button>
                <button
                  type="button"
                  onClick={() => setHealthFilter("healthy")}
                  className={cn(
                    "flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
                    healthFilter === "healthy"
                      ? "border-success bg-success/10 text-success"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <HeartPulse className="h-3 w-3" />
                  {t("Healthy ({count})", { count: healthyCount })}
                </button>
                <button
                  type="button"
                  onClick={() => setHealthFilter("hurt")}
                  className={cn(
                    "flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
                    healthFilter === "hurt"
                      ? "border-destructive bg-destructive/10 text-destructive"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <HeartCrack className="h-3 w-3" />
                  {t("Hurt ({count})", { count: hurtCount })}
                </button>
              </div>
            )}
          </div>
        }
      >
        <div ref={containerRef} className="relative">
        {/* Grows from 0 as the user pulls down from the top of the list --
            purely visual, so it's hidden from screen readers; the refetch
            itself is announced however the query's own consumers already
            surface loading/error state. */}
        <div
          aria-hidden="true"
          className="flex items-center justify-center overflow-hidden transition-[height] duration-150 ease-out"
          style={{ height: pullDistance }}
        >
          {isRefreshing ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : (
            <ChevronDown
              className={cn(
                "h-5 w-5 transition-transform duration-150",
                pullDistance >= PULL_REFRESH_THRESHOLD ? "text-primary" : "text-muted-foreground",
              )}
              style={{
                transform: `rotate(${Math.min(1, pullDistance / PULL_REFRESH_THRESHOLD) * 180}deg)`,
              }}
            />
          )}
        </div>

        <TabsContent value="roster">
          <PainEscalations />
          <div className="mb-4">
            <ProvisionalRosterPanel />
          </div>
          {rosterLoading ? (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[760px] text-left text-sm">
                <tbody>
                  {Array.from({ length: 8 }).map((_, i) => (
                    <RosterRowSkeleton key={i} showCheckbox={selectMode} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : rosterFailed ? (
            <Card>
              <CardContent className="py-16">
                <ReadFailed what={t("your roster")} onRetry={() => void refetchRoster()} />
              </CardContent>
            </Card>
          ) : roster.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
                <Users className="h-10 w-10 text-muted-foreground" />
                <p className="text-muted-foreground">
                  {t("No athletes yet. Share your coach code from the dashboard so athletes can join.")}
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="relative mb-4 max-w-sm">
                <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder={t("Search athletes by name, sport, position...")}
                  className="pl-8"
                  aria-label={t("Search athletes")}
                />
              </div>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGroupFilter(new Set())}
                    aria-pressed={groupFilter.size === 0}
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
                      groupFilter.size === 0
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t("All groups")}
                  </button>
                  {groups.map((g) => {
                    const active = groupFilter.has(g.id);
                    const count = roster.filter((a) => athleteGroupKey(a, groups) === g.id).length;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => toggleInSet(setGroupFilter, g.id)}
                        aria-pressed={active}
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {g.label} ({count})
                      </button>
                    );
                  })}
                  {(() => {
                    const unassignedCount = roster.filter(
                      (a) => athleteGroupKey(a, groups) === UNASSIGNED_GROUP_KEY,
                    ).length;
                    if (unassignedCount === 0) return null;
                    const active = groupFilter.has(UNASSIGNED_GROUP_KEY);
                    return (
                      <button
                        type="button"
                        onClick={() => toggleInSet(setGroupFilter, UNASSIGNED_GROUP_KEY)}
                        aria-pressed={active}
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t("Unassigned ({count})", { count: unassignedCount })}
                      </button>
                    );
                  })()}
                </div>
                <Button size="sm" variant="ghost" onClick={() => setManageGroupsOpen(true)}>
                  <Tags className="h-3.5 w-3.5" />
                  {t("Manage groups")}
                </Button>
              </div>
              {selectMode && (
                <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 p-2.5">
                  <span className="text-xs font-semibold text-muted-foreground">
                    {t("{count} selected", { count: selectedIds.size })}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={selectedIds.size === 0}
                    onClick={() => openAssignFor(Array.from(selectedIds))}
                  >
                    <Send className="h-3.5 w-3.5" />
                    {t("Assign Program")}
                  </Button>
                  <div className="flex items-center gap-1.5">
                    <Select value={bulkAddTeamId} onValueChange={setBulkAddTeamId}>
                      <SelectTrigger className="h-8 w-40 text-xs">
                        <SelectValue placeholder={t("Add to team...")} />
                      </SelectTrigger>
                      <SelectContent>
                        {teams.map((t) => (
                          <SelectItem key={t.id} value={String(t.id)}>
                            {t.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={selectedIds.size === 0 || !bulkAddTeamId || bulkAddToTeamMutation.isPending}
                      onClick={() =>
                        bulkAddToTeamMutation.mutate({
                          teamId: Number(bulkAddTeamId),
                          athleteIds: Array.from(selectedIds),
                        })
                      }
                    >
                      {t("Add")}
                    </Button>
                  </div>
                  {/* PUT ON HOLD sits beside Add to team because it is the same selection with a
                      different verb -- see shared/roster-hold.ts. The date is the expected return
                      and is optional: it drives the due-back prompt below and never an action, so
                      a coach who does not know yet leaves it blank and brings them back by hand. */}
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="date"
                      value={holdUntilInput}
                      onChange={(e) => setHoldUntilInput(e.target.value)}
                      className="h-8 w-36 text-xs"
                      aria-label={t("Expected return date (optional)")}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={selectedIds.size === 0 || bulkHoldMutation.isPending}
                      onClick={() =>
                        bulkHoldMutation.mutate({
                          athleteIds: Array.from(selectedIds),
                          heldUntil: holdUntilInput || null,
                        })
                      }
                    >
                      <PauseCircle className="h-3.5 w-3.5" />
                      {bulkHoldMutation.isPending ? t("Holding...") : t("Put on hold")}
                    </Button>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedIds(new Set(sortedRoster.map((a) => a.id)))}
                  >
                    {t("Select all ({count})", { count: filteredRoster.length })}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={exitSelectMode}>
                    {t("Done")}
                  </Button>
                </div>
              )}
              {filteredRoster.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {rosterSearch
                    ? t("No athletes match \"{search}\".", { search: rosterSearch })
                    : healthFilter === "healthy"
                      ? t("No healthy athletes match your filters.")
                      : healthFilter === "hurt"
                        ? t("No hurt athletes match your filters.")
                      : t("No athletes match your filters.")}
                </p>
              ) : (
                // Wrapped in its own overflow-x-auto container (per AppShell's
                // "wide content scrolls inside itself" convention) rather than
                // ever growing the page past the viewport width on a narrow
                // phone -- the table itself has a min-width so columns don't
                // crush down to unreadable slivers.
                //
                // THE HEADER CELLS STICK TO THE TABLE'S OWN TOP, NOT THE APP BAR'S
                // (2026-11-14). overflow-x-auto on the wrapper makes it the sticky
                // container in BOTH axes (a box that clips one axis clips both), and
                // the wrapper never scrolls vertically, so a `top` of the app bar's
                // height (313px on a phone) was measured inside the table and drew
                // the header row 313px down, floating across the athlete rows. With
                // top 0 the header sits where it belongs; it does not follow the
                // page scroll, which no value of `top` could make it do from inside
                // a horizontally scrolling box.
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead>
                      <tr>
                        {selectMode && (
                          <th
                            scope="col"
                            className="sticky z-10 w-10 border-b border-white/10 bg-card/85 px-3 py-2 shadow-[0_1px_0_0_rgba(255,255,255,0.06),0_8px_20px_-16px_rgba(0,0,0,0.6)] backdrop-blur-xl backdrop-saturate-150"
                            style={{ top: 0 }}
                          />
                        )}
                        {ROSTER_SORT_COLUMNS.map(({ column, label }) => {
                          const active = sortColumn === column;
                          return (
                            <th
                              key={column}
                              scope="col"
                              className="sticky z-10 border-b border-white/10 bg-card/85 px-3 py-2 shadow-[0_1px_0_0_rgba(255,255,255,0.06),0_8px_20px_-16px_rgba(0,0,0,0.6)] backdrop-blur-xl backdrop-saturate-150"
                              style={{ top: 0 }}
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort(column)}
                                className={cn(
                                  "label-xs flex items-center gap-1 whitespace-nowrap transition-colors hover:text-foreground",
                                  active && "text-foreground",
                                )}
                                aria-label={
                                  active
                                    ? sortDir === "asc"
                                      ? t("Sort by {column}, currently ascending", { column: t(label) })
                                      : t("Sort by {column}, currently descending", { column: t(label) })
                                    : t("Sort by {column}", { column: t(label) })
                                }
                              >
                                {t(label)}
                                {active ? (
                                  sortDir === "asc" ? (
                                    <ChevronUp className="h-3 w-3" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3" />
                                  )
                                ) : (
                                  <ChevronsUpDown className="h-3 w-3 opacity-40" />
                                )}
                              </button>
                            </th>
                          );
                        })}
                        <th
                          scope="col"
                          className="sticky z-10 border-b border-white/10 bg-card/85 px-3 py-2 shadow-[0_1px_0_0_rgba(255,255,255,0.06),0_8px_20px_-16px_rgba(0,0,0,0.6)] backdrop-blur-xl backdrop-saturate-150"
                          style={{ top: 0 }}
                        >
                          <span className="label-xs">{t("Group")}</span>
                        </th>
                        <th
                          scope="col"
                          className="sticky z-10 border-b border-white/10 bg-card/85 px-3 py-2 shadow-[0_1px_0_0_rgba(255,255,255,0.06),0_8px_20px_-16px_rgba(0,0,0,0.6)] backdrop-blur-xl backdrop-saturate-150"
                          style={{ top: 0 }}
                        >
                          <span className="label-xs">{t("7-Day Load")}</span>
                        </th>
                        <th
                          scope="col"
                          className="sticky z-10 border-b border-white/10 bg-card/85 px-3 py-2 text-right shadow-[0_1px_0_0_rgba(255,255,255,0.06),0_8px_20px_-16px_rgba(0,0,0,0.6)] backdrop-blur-xl backdrop-saturate-150"
                          style={{ top: 0 }}
                        >
                          <span className="label-xs">{t("Actions")}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedRoster.map((a) => {
                        const isSelected = selectedIds.has(a.id);
                        return (
                          <tr
                            key={a.id}
                            onClick={() =>
                              selectMode ? toggleSelected(a.id) : navigate(`/coach/roster/${a.id}`)
                            }
                            className={cn(
                              "cursor-pointer border-b border-border/50 transition-colors",
                              isSelected ? "bg-primary/5" : "hover:bg-surface-elevated",
                            )}
                          >
                            {selectMode && (
                              <td className="px-3 py-2">
                                <Checkbox
                                  checked={isSelected}
                                  onCheckedChange={() => toggleSelected(a.id)}
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={t("Select {name}", { name: a.name })}
                                />
                              </td>
                            )}
                            <td className="max-w-[220px] truncate px-3 py-2 font-semibold">{a.name}</td>
                            <td className="px-3 py-2">
                              {a.sport ? (
                                <Badge variant="secondary" className="whitespace-nowrap text-[10px]">
                                  {t.term("sport", a.sport)}
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              {a.position ? (
                                <Badge variant="outline" className="whitespace-nowrap text-[10px]">
                                  {a.position}
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <HealthStatusToggle athleteId={a.id} status={a.healthStatus ?? "healthy"} />
                            </td>
                            <td className="max-w-[220px] truncate px-3 py-2 text-muted-foreground">
                              {a.email}
                            </td>
                            <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                              <Select
                                value={athleteGroupKey(a, groups)}
                                onValueChange={(next) =>
                                  setGroupMutation.mutate({
                                    athleteId: a.id,
                                    groupId: next === UNASSIGNED_GROUP_KEY ? null : next,
                                  })
                                }
                              >
                                <SelectTrigger
                                  className="h-7 w-32 text-xs"
                                  aria-label={t("Set {name}'s group", { name: a.name })}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={UNASSIGNED_GROUP_KEY}>{t("Unassigned")}</SelectItem>
                                  {groups.map((g) => (
                                    <SelectItem key={g.id} value={g.id}>
                                      {g.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </td>
                            <td className="px-3 py-2">
                              {loadTrendByAthlete[a.id] ? (
                                <Sparkline values={loadTrendByAthlete[a.id]} />
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {!selectMode && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openAssignFor([a.id]);
                                  }}
                                >
                                  <Send className="h-3.5 w-3.5" />
                                  {t("Assign")}
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {heldSeats.length > 0 && (
                <Card className="mt-6">
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <PauseCircle className="h-4 w-4 text-muted-foreground" />
                      {t("On hold ({count})", { count: heldSeats.length })}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {/* WHAT A HOLD IS, in the two sentences a coach needs: they are not billed,
                        their history is still here, and nothing new lands on their calendar. The
                        third sentence is the one that is easy to get wrong -- their own camera and
                        skills follow their own plan while they are parked (question 4). */}
                    <p className="text-sm text-muted-foreground">
                      {t("You aren't billed for these seats and nothing new can be assigned to them. Every number, video and session they've logged is still here, and bringing them back is one tap -- they don't have to re-enter your coach code. While they're on hold their own camera and skills follow whatever plan they have.")}
                    </p>
                    {dueBack.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 p-2.5">
                        <span className="text-sm font-medium">
                          {t.plural(dueBack.length, "{count} athlete is due back", "{count} athletes are due back")}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={unholdMutation.isPending}
                          onClick={() => unholdMutation.mutate(dueBack.map((a) => a.id))}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {dueBack.length === 1 ? t("Bring them back") : t("Bring all back")}
                        </Button>
                      </div>
                    )}
                    <div className="divide-y divide-border/50">
                      {heldSeats.map((a) => (
                        <div
                          key={a.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <div className="min-w-0">
                            <Link
                              href={`/coach/roster/${a.id}`}
                              className="text-sm font-medium hover:underline"
                            >
                              {a.name}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {a.heldUntil ? t("Back {date}", { date: a.heldUntil }) : t("No return date set")}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={unholdMutation.isPending}
                            onClick={() => unholdMutation.mutate([a.id])}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            {t("Bring back")}
                          </Button>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="teams">
          <div className="mb-4">
            <Button size="sm" variant="secondary" onClick={() => setTeamDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              {t("New Team")}
            </Button>
          </div>
          {teams.length === 0 && (
            // The Roster tab beside this one has a real empty state; this had none, so "Teams (0)"
            // opened onto a single button floating in whitespace.
            <Card className="mb-4">
              <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
                <p className="text-muted-foreground">{t("No teams yet.")}</p>
                <p className="max-w-sm text-sm text-muted-foreground">
                  {t("Teams group athletes for scheduling and the leaderboard, and each one gets its own join code. Athletes on your roster don't need one.")}
                </p>
              </CardContent>
            </Card>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {teams.map((team) => {
              const teamHurtCount = team.members.filter(
                (m) => m.athlete.healthStatus === "hurt",
              ).length;
              const teamHealthyCount = team.members.length - teamHurtCount;
              return (
              <Card key={team.id}>
                <CardHeader className="flex-row items-center justify-between space-y-0">
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      {team.brandLogoUrl && (
                        <img
                          src={resolveApiUrl(team.brandLogoUrl)}
                          alt=""
                          className="h-6 w-6 shrink-0 rounded object-contain"
                        />
                      )}
                      <CardTitle className="truncate">{team.name}</CardTitle>
                      {(team.brandPrimaryColor || team.brandSecondaryColor) && (
                        <span
                          title={t("This team has its own branding override")}
                          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-border"
                          style={{ backgroundColor: team.brandPrimaryColor || team.brandSecondaryColor! }}
                        />
                      )}
                    </div>
                    {team.members.length > 0 && (
                      <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1 text-success">
                          <HeartPulse className="h-3 w-3" />
                          {teamHealthyCount}
                        </span>
                        <span className="flex items-center gap-1 text-destructive">
                          <HeartCrack className="h-3 w-3" />
                          {teamHurtCount}
                        </span>
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={t("Edit {name}'s branding", { name: team.name })}
                      onClick={() => setBrandingTeamId(team.id)}
                    >
                      <Palette className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openAssignFor(team.members.map((m) => m.athlete.id))}
                      disabled={team.members.length === 0}
                    >
                      <Send className="h-3.5 w-3.5" />
                      {t("Assign to Team")}
                    </Button>
                    {/* DELETE /api/coach/teams/:id has always existed, ownership-checked,
                        with no caller -- so a coach who made a team to try the feature
                        out had no way to remove it, ever. Deleting a team takes its
                        membership rows, challenges and game days with it by cascade and
                        touches nothing about the athletes themselves, which is what the
                        confirmation says. */}
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={t("Delete {name}", { name: team.name })}
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        setDeleteTeamTarget({
                          id: team.id,
                          name: team.name,
                          memberCount: team.members.length,
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <TeamCoachAssignment
                    team={team}
                    staff={staffData}
                    isPrimaryCoach={isPrimaryCoach}
                  />
                  <div className="mb-3 space-y-1.5">
                    {team.members.length === 0 && (
                      <p className="text-sm text-muted-foreground">{t("No members yet.")}</p>
                    )}
                    {team.members.map((m) => (
                      <div
                        key={m.athlete.id}
                        className="flex items-center justify-between gap-2 rounded-md bg-surface-elevated px-3 py-1.5 text-sm"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => navigate(`/coach/roster/${m.athlete.id}`)}
                            className="truncate font-medium hover:underline"
                          >
                            {m.athlete.name}
                          </button>
                          <HealthStatusToggle
                            athleteId={m.athlete.id}
                            status={m.athlete.healthStatus ?? "healthy"}
                          />
                          <WellnessBadge
                            entry={wellnessByAthlete.get(m.athlete.id)}
                            onClick={() => navigate(`/coach/roster/${m.athlete.id}`)}
                          />
                          <AcwrBadge
                            entry={acwrByAthlete.get(m.athlete.id)}
                            onClick={() => navigate(`/coach/roster/${m.athlete.id}`)}
                          />
                          {m.athlete.sport && (
                            <Badge variant="secondary" className="text-[10px]">
                              {t.term("sport", m.athlete.sport)}
                            </Badge>
                          )}
                          {m.athlete.position && (
                            <Badge variant="outline" className="text-[10px]">
                              {m.athlete.position}
                            </Badge>
                          )}
                        </div>
                        {teams.length > 1 && (
                          <Select
                            value=""
                            onValueChange={(toTeamId) =>
                              moveToTeamMutation.mutate({
                                fromTeamId: team.id,
                                toTeamId: Number(toTeamId),
                                athleteId: m.athlete.id,
                              })
                            }
                          >
                            <SelectTrigger
                              className="h-7 w-28 shrink-0 gap-1 px-2 text-[11px]"
                              aria-label={t("Move {name} to another team", { name: m.athlete.name })}
                            >
                              <ArrowRightLeft className="h-3 w-3 shrink-0 text-muted-foreground" />
                              <SelectValue placeholder={t("Move to...")} />
                            </SelectTrigger>
                            <SelectContent>
                              {teams
                                .filter((t) => t.id !== team.id)
                                .map((t) => (
                                  <SelectItem key={t.id} value={String(t.id)}>
                                    {t.name}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        )}
                        <button
                          type="button"
                          aria-label={t("Remove {name} from {team}", { name: m.athlete.name, team: team.name })}
                          onClick={() =>
                            setRemoveTarget({
                              teamId: team.id,
                              teamName: team.name,
                              athleteId: m.athlete.id,
                              athleteName: m.athlete.name,
                            })
                          }
                          className="shrink-0 text-muted-foreground hover:text-destructive"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  {team.code && (
                    <div className="mb-3 flex items-center justify-between rounded-md bg-surface-elevated px-3 py-2">
                      <div>
                        <p className="label-xs">
                          {t("Team invite code")}
                        </p>
                        <p className="font-display text-lg font-bold tracking-widest text-primary">
                          {team.code}
                        </p>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("Copy {name} invite code", { name: team.name })}
                        onClick={() => {
                          navigator.clipboard.writeText(team.code!);
                          toast.success(t("Team code copied"));
                        }}
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                  <AddMemberSelect
                    roster={roster.filter(
                      (r) => !team.members.some((m) => m.athlete.id === r.id),
                    )}
                    onAdd={(athleteId) => addToTeamMutation.mutate({ teamId: team.id, athleteId })}
                  />
                  <TeamChallengesSection teamId={team.id} teamName={team.name} />
                  <GameDaysSection teamId={team.id} teamName={team.name} />
                </CardContent>
              </Card>
              );
            })}
          </div>
        </TabsContent>

        <TabsContent value="compliance">
          <CaraCompliancePanel roster={roster} />
        </TabsContent>
        </div>

      <Dialog open={teamDialogOpen} onOpenChange={setTeamDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("New Team")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createTeamMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>{t("Team name")}</Label>
              <Input
                required
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
                placeholder={t("e.g. Varsity Squad")}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTeamDialogOpen(false)}>
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={createTeamMutation.isPending}>
                {t("Create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={addFreeAgentOpen} onOpenChange={setAddFreeAgentOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Add Free Agent")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t("Send an existing athlete account an invite by email, they have to accept it before they show up on your roster, and it only works for athletes who aren't already coached by someone else.")}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addFreeAgentMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>{t("Athlete's email")}</Label>
              <Input
                required
                type="email"
                value={freeAgentEmail}
                onChange={(e) => setFreeAgentEmail(e.target.value)}
                placeholder={t("athlete@example.com")}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddFreeAgentOpen(false)}>
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={addFreeAgentMutation.isPending}>
                {addFreeAgentMutation.isPending ? t("Sending...") : t("Send Invite")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AssignProgramDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        roster={roster}
        programs={programs}
        initialAthleteIds={assignAthleteIds}
      />

      <ManageRosterGroupsDialog open={manageGroupsOpen} onOpenChange={setManageGroupsOpen} />

      {brandingTeamId !== null &&
        (() => {
          const liveTeam = teams.find((t) => t.id === brandingTeamId);
          if (!liveTeam) return null;
          return (
            <TeamBrandingDialog
              open
              onOpenChange={(open) => !open && setBrandingTeamId(null)}
              scope={{
                type: "team",
                teamId: liveTeam.id,
                teamName: liveTeam.name,
                initial: {
                  brandLogoUrl: liveTeam.brandLogoUrl,
                  brandPrimaryColor: liveTeam.brandPrimaryColor,
                  brandSecondaryColor: liveTeam.brandSecondaryColor,
                },
              }}
            />
          );
        })()}

      <Dialog open={photoImportPickerOpen} onOpenChange={setPhotoImportPickerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Import from Photo")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {PHOTO_IMPORT_OPTIONS.map(({ kind, label, description, icon: Icon }) => {
              const blocked = photoImportBlockedReason(kind);
              return (
              <button
                key={kind}
                type="button"
                disabled={blocked !== null}
                onClick={() => {
                  setPhotoImportPickerOpen(false);
                  setActivePhotoImport(kind);
                }}
                className="flex w-full items-center gap-3 rounded-md border border-border p-3 text-left hover:border-primary disabled:opacity-60 disabled:hover:border-border"
              >
                <Icon className="h-5 w-5 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-sm font-medium">{t(label)}</p>
                  <p className={blocked ? "text-xs text-amber-600" : "truncate text-xs text-muted-foreground"}>
                    {blocked ?? t(description)}
                  </p>
                </div>
              </button>
              );
            })}
            <Link
              href="/coach/history-uploads"
              className="block pt-1 text-sm font-semibold text-primary hover:underline"
              data-testid="link-history-uploads"
            >
              {t("See every history upload")}
            </Link>
          </div>
        </DialogContent>
      </Dialog>

      {/* allSeats, parked athletes included: a sheet typed up in the off season has their names on
          it, the server matches and accepts them, and the dropdown used to have no entry for them. */}
      <TestingDayImportDialog
        open={activePhotoImport === "testing-day"}
        onOpenChange={(o) => setActivePhotoImport(o ? "testing-day" : null)}
        roster={allSeats}
      />
      <WeighInImportDialog
        open={activePhotoImport === "weigh-in"}
        onOpenChange={(o) => setActivePhotoImport(o ? "weigh-in" : null)}
        roster={allSeats}
      />
      <NutritionSheetImportDialog
        open={activePhotoImport === "nutrition"}
        onOpenChange={(o) => setActivePhotoImport(o ? "nutrition" : null)}
        roster={allSeats}
      />
      <InjuryIntakeImportDialog
        open={activePhotoImport === "injury"}
        onOpenChange={(o) => setActivePhotoImport(o ? "injury" : null)}
        roster={allSeats}
      />
      <TestingDataImportDialog
        open={activePhotoImport === "testing-data"}
        onOpenChange={(o) => setActivePhotoImport(o ? "testing-data" : null)}
        roster={allSeats}
      />
      <PlayerIntakeImportDialog
        open={activePhotoImport === "player-intake"}
        onOpenChange={(o) => setActivePhotoImport(o ? "player-intake" : null)}
      />
      <CoachHistoryImportDialog
        open={activePhotoImport === "lift-history"}
        onOpenChange={(o) => setActivePhotoImport(o ? "lift-history" : null)}
      />

      <ConfirmDialog
        open={deleteTeamTarget !== null}
        onOpenChange={(o) => !o && setDeleteTeamTarget(null)}
        title={t("Delete this team?")}
        description={
          deleteTeamTarget
            ? t.plural(
                deleteTeamTarget.memberCount,
                "{name} will be deleted, along with its {count} membership, any team challenges and any game days. The athletes themselves stay on your roster with all of their training and history, only the grouping goes.",
                "{name} will be deleted, along with its {count} memberships, any team challenges and any game days. The athletes themselves stay on your roster with all of their training and history, only the grouping goes.",
                { name: deleteTeamTarget.name },
              )
            : ""
        }
        confirmLabel={t("Delete team")}
        isPending={deleteTeamMutation.isPending}
        onConfirm={() => deleteTeamTarget && deleteTeamMutation.mutate(deleteTeamTarget.id)}
      />

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(o) => !o && setRemoveTarget(null)}
        title={t("Remove from team?")}
        description={
          removeTarget
            ? t("{name} will be removed from {team}. They'll stay on your overall roster.", { name: removeTarget.athleteName, team: removeTarget.teamName })
            : ""
        }
        confirmLabel={t("Remove")}
        isPending={removeFromTeamMutation.isPending}
        onConfirm={() => removeTarget && removeFromTeamMutation.mutate(removeTarget)}
      />
      </AppShell>
    </Tabs>
  );
}

/** Per-team coach assignment on the team card (see teamCoaches in
 * shared/schema.ts for the rules). Everyone on the staff sees WHO is
 * assigned; only the primary coach gets the checkbox list that changes it.
 * No assignments at all is a real state and says so -- that is the default,
 * and it means every staff coach still sees this team. */
function TeamCoachAssignment({
  team,
  staff,
  isPrimaryCoach,
}: {
  team: TeamEntry;
  staff: StaffResponse | undefined;
  isPrimaryCoach: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<number[] | null>(null);
  const assigned = team.coaches.map((c) => c.id);
  const selected = draft ?? assigned;

  const saveMutation = useMutation({
    mutationFn: async (coachIds: number[]) => {
      await apiRequest("PUT", `/api/coach/teams/${team.id}/coaches`, { coachIds });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/coach/teams"] });
      setOpen(false);
      setDraft(null);
      toast.success(t("Coach assignments saved"));
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : t("Could not save assignments")),
  });

  // The primary coach plus every staff member -- the primary can be
  // assigned like anyone else, which is how a team gets a named owner on
  // the card without changing what they can see.
  const assignable = staff
    ? [
        { id: staff.primaryCoachId, name: t("Me (primary)"), staffTitle: null as string | null },
        ...staff.staff,
      ]
    : [];

  return (
    <div className="mb-3 rounded-md bg-surface-elevated px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="label-xs">{t("Coaches")}</p>
          <p className="truncate text-sm">
            {team.coaches.length === 0 ? (
              <span className="text-muted-foreground">{t("All staff")}</span>
            ) : (
              team.coaches
                .map((c) => (c.staffTitle ? `${c.name} (${c.staffTitle})` : c.name))
                .join(", ")
            )}
          </p>
        </div>
        {isPrimaryCoach && staff && (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? t("Cancel") : t("Assign")}
          </Button>
        )}
      </div>
      {open && isPrimaryCoach && (
        <div className="mt-2 space-y-1.5 border-t border-border/50 pt-2">
          {assignable.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={selected.includes(c.id)}
                onCheckedChange={() =>
                  setDraft(
                    selected.includes(c.id)
                      ? selected.filter((id) => id !== c.id)
                      : [...selected, c.id],
                  )
                }
              />
              <span className="truncate">
                {c.name}
                {c.staffTitle ? ` (${c.staffTitle})` : ""}
              </span>
            </label>
          ))}
          <p className="text-xs text-muted-foreground">
            {t("With nobody selected, every coach on the staff sees this team.")}
          </p>
          <Button
            size="sm"
            className="mt-1"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate(selected)}
          >
            {t("Save")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Placeholder for one roster table row while `/api/coach/roster` is still
 * in flight -- shaped to the real row's columns (name/sport/position/
 * health/email/group/load-trend/actions) so the table doesn't jump around
 * once real rows swap in. Takes showCheckbox rather than reading selectMode
 * itself so it matches whichever mode the page is already in the instant
 * data arrives. */
function RosterRowSkeleton({ showCheckbox }: { showCheckbox: boolean }) {
  return (
    <tr className="border-b border-border/50">
      {showCheckbox && (
        <td className="px-3 py-2">
          <Skeleton className="h-4 w-4 rounded" />
        </td>
      )}
      <td className="px-3 py-2">
        <Skeleton className="h-4 w-28" />
      </td>
      <td className="px-3 py-2">
        <Skeleton className="h-4 w-14 rounded-full" />
      </td>
      <td className="px-3 py-2">
        <Skeleton className="h-4 w-14 rounded-full" />
      </td>
      <td className="px-3 py-2">
        <Skeleton className="h-4 w-16 rounded-full" />
      </td>
      <td className="px-3 py-2">
        <Skeleton className="h-4 w-32" />
      </td>
      <td className="px-3 py-2">
        <Skeleton className="h-7 w-32 rounded-md" />
      </td>
      <td className="px-3 py-2">
        <Skeleton className="h-5 w-14" />
      </td>
      <td className="px-3 py-2 text-right">
        <Skeleton className="ml-auto h-7 w-16 rounded-md" />
      </td>
    </tr>
  );
}

function AddMemberSelect({
  roster,
  onAdd,
}: {
  roster: RosterEntry[];
  onAdd: (athleteId: number) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  if (roster.length === 0) return null;

  const matches = roster.filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="relative">
      <div className="relative">
        <UserPlus className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder={t("Search to add athlete...")}
          className="h-8 pl-8 text-xs"
        />
      </div>
      {open && (
        <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-md border border-border bg-surface shadow-md">
          {matches.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">{t("No matching athletes")}</p>
          ) : (
            matches.map((r) => (
              <button
                key={r.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onAdd(r.id);
                  setQuery("");
                  setOpen(false);
                }}
                className="block w-full px-3 py-1.5 text-left text-xs hover:bg-surface-elevated"
              >
                {r.name}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Athletes flagging the same body region often enough that somebody should
 * look.
 *
 * The failure this exists for is quiet: an athlete flags a sore shoulder,
 * the AI adjusts today's session around it, and that repeats for months with
 * nobody told. Software managing a shoulder problem indefinitely is worse
 * than software that never helped, because it removes the friction that
 * would have caused a conversation.
 *
 * At the top of the roster, not behind a tab. A warning somebody has to go
 * looking for is one nobody sees, and this one was shipped as a route with
 * no screen at all.
 *
 * Renders nothing when there is nothing to say -- an empty panel that is
 * always present trains people to ignore the space it occupies.
 */
function PainEscalations() {
  const t = useT();
  const { data: escalations = [] } = useQuery<
    { athleteId: number; athleteName: string; region: string; flags: number; isMinor: boolean }[]
  >({
    queryKey: ["/api/coach/pain-escalations"],
    queryFn: () => getJson("/api/coach/pain-escalations"),
  });

  if (escalations.length === 0) return null;

  return (
    <Card className="mb-4 border-amber-500/50">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base text-amber-500">
          <AlertTriangle className="h-4 w-4" />
          {t("Repeated soreness worth a conversation")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {escalations.map((e) => (
          <div
            key={`${e.athleteId}-${e.region}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
          >
            <span>
              {t("{name} flagged {region} on {count} of the last 14 check-ins", { name: e.athleteName, region: e.region, count: e.flags })}
              {e.isMinor && <span className="ml-1 text-amber-500">{t("(under 18)")}</span>}
            </span>
            <Button size="sm" variant="outline" asChild>
              <Link href={`/coach/roster/${e.athleteId}`}>{t("Open")}</Link>
            </Button>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          {t("Sessions are already being adjusted around these. That is not the same as anyone having looked at why.")}
        </p>
      </CardContent>
    </Card>
  );
}
