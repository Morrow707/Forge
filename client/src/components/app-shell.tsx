import { HardyButton } from "@/components/hardy-button";
import { ATHLETIC_TRAINER_HIDDEN_NAV_HREFS } from "@shared/staff-kinds";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Capacitor } from "@capacitor/core";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useAnvilAccess } from "@/hooks/anvil-access";
import { ANVIL_ROUTES } from "@shared/anvil-routes";
import { getJson, resolveApiUrl } from "@/lib/queryClient";
import {
  Dumbbell,
  Users,
  CalendarDays,
  LogOut,
  Flame,
  ClipboardCheck,
  LineChart,
  Menu,
  X,
  UserCircle,
  Trophy,
  CalendarRange,
  Settings,
  MessagesSquare,
  Sparkles,
  UserPlus,
  Apple,
  BarChart3,
  ChevronDown,
  Palette,
  Cable,
  SlidersHorizontal,
  UserCog,
  Info,
  CreditCard,
  Aperture,
  GraduationCap,
  BookOpen,
  Library,
  DollarSign,
  Youtube,
  Target,
  TrendingUp,
  FileText,
  ShieldCheck,
  Trash2,
  Flag,
  Copy,
  MonitorSmartphone,
  ShieldAlert,
  KeyRound,
  Pin,
  FileSearch,
  Search,
  HeartPulse,
  Activity,
  Video,
  FileCheck2,
  FileWarning,
  Mail,
  Scale,
  MessageSquare,
  type LucideIcon,
  Megaphone,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { msg, useT } from "@/i18n";
import { LanguageFlipButton } from "@/components/language-flip-button";
import { ForgeMark } from "@/components/forge-mark";
import { AthleteAvatar } from "@/components/athlete-avatar";
import { EmailVerificationBanner } from "@/components/email-verification-banner";
import { DateOfBirthBanner } from "@/components/date-of-birth-banner";
import { InstitutionalAgreementBanner } from "@/components/institutional-agreement-banner";
import { NotificationBell } from "@/components/notification-bell";
import { NonIosTrackingNotice } from "@/components/non-ios-tracking-warning";
import { lazyDialog } from "@/components/lazy-dialog";
// THE SETTINGS DIALOGS LOAD WHEN THEY ARE OPENED, NOT WITH THE SHELL.
//
// Thirteen dialogs -- account settings, team branding, the MFA enrolment with its QR-code
// library, the coaching-staff editor -- were static imports here, so every signed-in page
// carried ~130 kB of them from the first paint, and most sessions open none. Each is fetched
// the first time it opens and stays mounted from then on, which is the same lifecycle the static
// import had once open. See lazyDialog for the contract.
const EditMyProfileDialog = lazyDialog(() => import("@/components/edit-my-profile-dialog").then((m) => ({ default: m.EditMyProfileDialog })));
const DeleteAccountDialog = lazyDialog(() => import("@/components/delete-account-dialog").then((m) => ({ default: m.DeleteAccountDialog })));
const GuardianAccessDialog = lazyDialog(() => import("@/components/guardian-access-dialog").then((m) => ({ default: m.GuardianAccessDialog })));
const ReportProblemDialog = lazyDialog(() => import("@/components/report-problem-dialog").then((m) => ({ default: m.ReportProblemDialog })));
const MfaSettingsDialog = lazyDialog(() => import("@/components/mfa-settings-dialog").then((m) => ({ default: m.MfaSettingsDialog })));
const ActiveSessionsDialog = lazyDialog(() => import("@/components/active-sessions-dialog").then((m) => ({ default: m.ActiveSessionsDialog })));
const ChangePasswordDialog = lazyDialog(() => import("@/components/change-password-dialog").then((m) => ({ default: m.ChangePasswordDialog })));
const NotificationSettingsDialog = lazyDialog(() => import("@/components/notification-settings-dialog").then((m) => ({ default: m.NotificationSettingsDialog })));
const CoachingStaffDialog = lazyDialog(() => import("@/components/coaching-staff-dialog").then((m) => ({ default: m.CoachingStaffDialog })));
const ExercisePageThemeDialog = lazyDialog(() => import("@/components/exercise-page-theme-dialog").then((m) => ({ default: m.ExercisePageThemeDialog })));
const NavCustomizeDialog = lazyDialog(() => import("@/components/nav-customize-dialog").then((m) => ({ default: m.NavCustomizeDialog })));
const AccountSettingsDialog = lazyDialog(() => import("@/components/account-settings-dialog").then((m) => ({ default: m.AccountSettingsDialog })));
import { CameraAccuracyNotice } from "@/components/camera-accuracy-notice";
import { PoweredByFooter } from "@/components/powered-by-footer";
import { POWERED_BY_FORGE_LABEL } from "@/lib/branding-copy";
import { applyBrandTerms } from "@shared/brand-extras";
import { applyTheme, hasStoredThemeChoice } from "@/lib/theme";
import { applyProgramAppIcon } from "@/lib/app-icon";

const ANNOUNCEMENT_DISMISSED_KEY = "forge:dismissed-announcement";
const SEASON_DISMISSED_KEY = "forge:dismissed-season";
import { computeBrandingStyle, ensureBrandFontLoaded, type EffectiveBranding } from "@/lib/branding-style";
import { ProgramWelcomeScreens } from "@/components/program-welcome-screens";
import { useBrandVarsOnRoot } from "@/hooks/use-brand-vars-on-root";
import { rememberBrand } from "@/lib/remembered-brand";
import { COACH_FEATURE_FIELDS, type CoachFeature } from "@shared/team-features";
import { COACH_SECTION_NAV_HREFS } from "@shared/coach-sections";

/** A role as a reader sees it. */
const ROLE_LABELS: Record<string, string> = {
  coach: msg("coach"),
  athlete: msg("athlete"),
  admin: msg("admin"),
  guardian: msg("guardian"),
};
const roleLabel = (role: string | undefined) => (role ? (ROLE_LABELS[role] ?? role) : "");

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  /** For a nav item that stands in for more than one route (e.g. Library
   * covers both /coach/programs and /coach/exercises) -- highlights the tab
   * whenever the current location starts with ANY of these, instead of just
   * `href`. */
  matchPrefixes?: string[];
  /** Tucked into the "More" dropdown instead of sitting inline in the top
   * bar -- for a role whose full nav is wide enough to force horizontal
   * scrolling (coach: 9 items plus Coaches Corner, the account button, and
   * the bell; admin: 14 items). Unused by roles with fewer items. */
  overflow?: boolean;
};

const coachNav: NavItem[] = [
  { href: "/coach", label: msg("Dashboard"), icon: Flame, exact: true },
  { href: "/coach/calendar", label: msg("Calendar"), icon: CalendarDays },
  {
    href: "/coach/programs",
    label: msg("Library"),
    icon: Dumbbell,
    matchPrefixes: [
      "/coach/programs",
      "/coach/exercises",
      "/coach/skill-programs",
      "/coach/skills",
      "/coach/classes",
    ],
  },
  { href: "/coach/roster", label: msg("Roster & Teams"), icon: Users },
  { href: "/coach/analytics", label: msg("Analytics"), icon: LineChart },
  { href: "/coach/movement-screens", label: msg("Movement Screens"), icon: ClipboardCheck, overflow: true },
  { href: "/coach/nutrition", label: msg("Nutrition"), icon: Apple, overflow: true },
  { href: "/coach/leaderboard", label: msg("Leaderboard"), icon: Trophy, overflow: true },
  // The shared-tablet station and the gym TV link (2026-11-21).
  { href: "/coach/weight-room", label: msg("Weight Room"), icon: Dumbbell, overflow: true },
  { href: "/coach/team-board", label: msg("Team Board"), icon: MessagesSquare, overflow: true },
  // Private coach <-> athlete messages, only with athletes this coach coaches (2026-11-21).
  { href: "/coach/messages", label: msg("Messages"), icon: Mail, overflow: true },
  { href: "/coach/my", label: msg("My Training"), icon: UserCircle, overflow: true },
  { href: "/coach/anvil", label: msg("The Anvil"), icon: Activity, overflow: true },
  // Film or import a clip, or open an athlete's, in the review tools (2026-12-22).
  { href: "/coach/video", label: msg("Video"), icon: Aperture, overflow: true },
  { href: "/coach/video-bank", label: msg("My Video Bank"), icon: Video, overflow: true },
  { href: "/coach/billing", label: msg("Billing"), icon: CreditCard, overflow: true },
  // The whole look of the app for this program, in the order an athlete meets it (2026-10-03).
  { href: "/coach/branding", label: msg("Branding"), icon: Palette, overflow: true },
  // Force plates and velocity devices, and a CSV upload for the rest (2026-11-21).
  { href: "/coach/devices", label: msg("Devices"), icon: Cable, overflow: true },
  // Same page for every role, different checklist -- see shared/required-documents.ts. A coach
  // is asked for credentials (background check, certification, CPR), not for a waiver.
  { href: "/documents", label: msg("Documents"), icon: FileCheck2, overflow: true },
  // Their ROSTER's documents, which is a different question from their own -- who is not
  // covered, and asking them for it.
  { href: "/coach/athlete-documents", label: msg("Athlete Documents"), icon: FileWarning, overflow: true },
  { href: "/coach/about", label: msg("About"), icon: Info, overflow: true },
  // A signed-in phone used as a rack screen for a while (schools with no tablets). Nobody is
  // signed out; Leave weight room puts this profile back.
  { href: "/weight-room?phone=1", label: msg("Weight Room Entrance"), icon: Dumbbell, overflow: true },
  { href: "/legal", label: msg("Terms & Privacy"), icon: Scale, overflow: true },
];

const athleteNav: NavItem[] = [
  { href: "/athlete", label: msg("Dashboard"), icon: Flame, exact: true },
  { href: "/athlete/calendar", label: msg("Calendar"), icon: CalendarDays },
  {
    href: "/athlete/programs",
    label: msg("Library"),
    icon: Dumbbell,
    // Strength and Skills are independently paywalled for a Free Agent (see
    // requirePaidAiAccess in routes.ts), but the nav tab itself covers both
    // -- same "browse freely, AI features paywalled inside" shape as the
    // rest of this page, and matches the coach's own Library tab exactly.
    matchPrefixes: [
      "/athlete/programs",
      "/athlete/exercises",
      "/athlete/skill-programs",
      "/athlete/skills",
    ],
  },
  // The self-guided, scheduled counterpart to the AI Chat's make-it-up-as-
  // you-go coaching -- its own nav entry rather than folded into Library,
  // since browsing/enrolling here is never AI-gated at all.
  { href: "/athlete/classes", label: msg("Classes"), icon: GraduationCap },
  { href: "/athlete/progress", label: msg("Progress"), icon: LineChart },
  { href: "/athlete/nutrition", label: msg("Nutrition"), icon: Apple },
  { href: "/athlete/team-board", label: msg("Team Board"), icon: MessagesSquare },
  // Private messages with their coaches only; a Free Agent has none, so it is filtered out below.
  { href: "/athlete/messages", label: msg("Messages"), icon: Mail },
  { href: "/athlete/chat", label: msg("AI Chat"), icon: Sparkles },
  // Golf Swing/Hitting/Pitching -- separate paid add-ons from the general AI
  // Chat above (see requireFreeAgentAddOn in routes.ts), so this is its own
  // tab rather than folded in. Overflow since most Free Agents won't own any
  // of these yet -- same "nicety, not daily-use" call as Leaderboard below.
  /* Sport Coaches is withheld from view, 2026-09-28 -- see WITHDRAWN_ADD_ONS. The page and its
   * route still exist so an admin can test the three coaches; they are simply not offered to
   * anybody, so there is nothing for an athlete to navigate to. */
  // Self-gates on both platform (isAppleIapSupported) and APPLE_IAP_LIVE --
  // safe to always show since a coached athlete never reaches this tab at
  // all (filtered out below, same as AI Chat/Sport Coaches), and a Free
  // Agent who taps it on web/Android or before billing is live just sees an
  // explanatory card instead of a purchase button.
  { href: "/athlete/upgrade", label: msg("Upgrade"), icon: CreditCard, overflow: true },
  // Overflow, not primary -- same "engagement nicety, not daily-use" call
  // as the coach nav's own Leaderboard entry, which already lives there.
  { href: "/athlete/leaderboard", label: msg("Leaderboard"), icon: Trophy, overflow: true },
  // Recovery & Vitals and the Video Bank both had a route and a finished page
  // and no door of their own. Recovery was linked only from a Progress card
  // that renders when Apple Health has already synced a vital, and from a
  // Nutrition card that renders when a body mass exists -- so the page you go
  // to in order to understand your recovery data was hidden until you had
  // some. The Video Bank was linked only from a banner that appears when a
  // capture is still queued OFFLINE, which is a different condition from the
  // one the page exists for: recovering a clip that uploaded and never
  // attached to a set.
  { href: "/athlete/recovery", label: msg("Recovery"), icon: HeartPulse, overflow: true },
  { href: "/athlete/anvil", label: msg("The Anvil"), icon: Activity, overflow: true },
  // The Video home, for an athlete with no coach (a coached athlete's clips go to their coach).
  { href: "/athlete/video", label: msg("Video"), icon: Aperture, overflow: true },
  { href: "/athlete/video-bank", label: msg("Video Bank"), icon: Video, overflow: true },
  { href: "/documents", label: msg("Documents"), icon: FileCheck2, overflow: true },
  { href: "/athlete/about", label: msg("About"), icon: Info },
  // The same door for an athlete's phone: a rack screen for a while, with the coach's code.
  { href: "/weight-room?phone=1", label: msg("Weight Room Entrance"), icon: Dumbbell, overflow: true },
  { href: "/legal", label: msg("Terms & Privacy"), icon: Scale, overflow: true },
];

const adminNav: NavItem[] = [
  { href: "/admin", label: msg("Dashboard"), icon: Flame, exact: true },
  { href: "/admin/my", label: msg("My Calendar"), icon: CalendarDays },
  { href: "/admin/anvil", label: msg("The Anvil"), icon: Activity, overflow: true },
  { href: "/admin/video", label: msg("Video"), icon: Aperture, overflow: true },
  { href: "/admin/video-bank", label: msg("My Video Bank"), icon: Video, overflow: true },
  { href: "/admin/reference-library", label: msg("Reference Library"), icon: Library, overflow: true },
  { href: "/admin/exercises", label: msg("Forge Library"), icon: Dumbbell },
  { href: "/admin/skills", label: msg("Forge Skill Bank"), icon: Target, overflow: true },
  { href: "/admin/skill-programs", label: msg("Forge Skill Programs"), icon: Target, overflow: true },
  { href: "/admin/programs", label: msg("Forge Programs"), icon: CalendarRange },
  { href: "/admin/classes", label: msg("Forge Classes"), icon: GraduationCap },
  // Same overflow treatment as coachNav above -- at 14+ items, admin's full
  // nav was the one role actually forced into horizontal scroll instead of
  // getting the "More" dropdown this exact problem already has a fix for.
  { href: "/admin/classes-analytics", label: msg("Class Analytics"), icon: TrendingUp, overflow: true },
  { href: "/admin/coaches-corner", label: msg("Coaches Corner"), icon: BookOpen, overflow: true },
  { href: "/admin/review", label: msg("Reports"), icon: Flag, overflow: true },
  { href: "/admin/coach-exercises", label: msg("Coach builds"), icon: Copy, overflow: true },
  { href: "/admin/teach-ai", label: msg("Teach AI"), icon: Sparkles, overflow: true },
  { href: "/admin/camera-ai", label: msg("Camera AI"), icon: Aperture, overflow: true },
  { href: "/admin/tracking-report", label: msg("AR Diagnosis"), icon: FileText, overflow: true },
  { href: "/admin/platform-trends", label: msg("Cohort Explorer"), icon: BarChart3, overflow: true },
  // No nav entry for /admin/knowledge-base: Teach the AI's "Books & Documents" tab renders the
  // very same KnowledgeBaseContent component, so this was a second door onto one room. The
  // route still resolves, so an existing link or bookmark keeps working.
  { href: "/admin/ai-spend", label: msg("AI Spend"), icon: DollarSign, overflow: true },
  { href: "/admin/exercise-videos", label: msg("Demo Videos"), icon: Youtube, overflow: true },
  // No Dataset Extracts entry: it is a section of Cohort Explorer now. The two answered the
  // same question -- who is on the platform and what do their numbers look like -- once for a
  // chart and once for a document, and having them as separate destinations made that look like
  // two different capabilities.
  { href: "/admin/billing", label: msg("Billing"), icon: CreditCard, overflow: true },
  { href: "/admin/users", label: msg("Users"), icon: Users, overflow: true },
  { href: "/admin/email-list", label: msg("Email List"), icon: Mail, overflow: true },
  { href: "/admin/hardy-usage", label: msg("What People Ask Hardy"), icon: MessageSquare, overflow: true },
  { href: "/admin/feature-usage", label: msg("What People Use"), icon: BarChart3, overflow: true },
  { href: "/admin/documents", label: msg("Legal & Compliance"), icon: ShieldCheck, overflow: true },
  { href: "/legal", label: msg("Terms & Privacy"), icon: Scale, overflow: true },
  // BOTH OF THESE EXISTED, WORKED, AND HAD NO WAY IN.
  //
  // Each had a route in App.tsx, a working server endpoint and a finished page, and no entry
  // here or a link from any other page -- reachable only by typing the URL. The removal queue is
  // the one that matters: a guardian raises a media removal request from their own dashboard
  // (see guardian-dashboard.tsx), it lands in a table nobody was ever shown, and the request sits
  // there. A compliance queue with no door is the same as no queue.
  // Four read-only server answers that no screen ever asked for: the record-access
  // log, nightly job run history, the system-event history behind the dashboard
  // badges, and the uploads-disk reconciliation. One page, because they are all the
  // same question -- what has this platform actually been doing.
  // The 60-field filter builder, CSV export, NLQ front end and saved views were all
  // built, redacted and access-logged, with no screen anywhere -- so its suppression
  // floor and per-admin query budget had never been exercised by a real user.
  { href: "/admin/query-engine", label: msg("Query Engine"), icon: Search, overflow: true },
  { href: "/admin/diagnostics", label: msg("Data & Diagnostics"), icon: FileSearch, overflow: true },
  { href: "/admin/removal-requests", label: msg("Removal Requests"), icon: Trash2, overflow: true },
  { href: "/admin/blocked-athletes", label: msg("Blocked Athletes"), icon: Flag, overflow: true },
  // The review queue. A compliance queue with no door is the same as no queue -- the comment
  // above this list already learned that once.
  { href: "/admin/waivers", label: msg("Uploaded Documents"), icon: FileCheck2, overflow: true },
];

export function AppShell({
  children,
  title,
  actions,
  subheader,
  fitScreen,
  showWatermark = true,
}: {
  children: ReactNode;
  title: ReactNode;
  actions?: ReactNode;
  /** Thin strip rendered between the title header and the page content --
   * used for a tab switcher (see LibraryTabs) that a page wants visible
   * without cramming it into the title `<h1>` itself. */
  subheader?: ReactNode;
  /** Constrains content to the viewport instead of letting the page scroll -- opt in per page. */
  fitScreen?: boolean;
  /** Small "Powered by Forge" mark under a page's own content -- on by
   * default, opt OUT per page (a still-rough page, a fitScreen page where it
   * would sit oddly against a pinned bottom bar, etc.) rather than opt in,
   * so new pages get it automatically. See PoweredByFooter's own comment. */
  showWatermark?: boolean;
}) {
  const { user, logoutMutation } = useAuth();
  const t = useT();
  const [location, navigate] = useLocation();
  // Measured height of the sticky brand/nav/title/subheader bar just below,
  // published as a CSS var on the root element -- lets a page nest its own
  // sticky element (e.g. a sticky table header) underneath this bar without
  // hardcoding a pixel offset that would drift out of sync the moment the
  // bar's real height changes (title/actions wrapping to two lines on a
  // narrow phone, the mobile nav panel opening, a coach's branding logo
  // loading in). ResizeObserver keeps it correct through all of that, not
  // just on mount.
  const stickyBarRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = stickyBarRef.current;
    if (!el) return;
    const publishHeight = () => {
      document.documentElement.style.setProperty("--app-shell-sticky-height", `${el.offsetHeight}px`);
    };
    publishHeight();
    const observer = new ResizeObserver(publishHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  // ONE CONDITION, BECAUSE THE SHELL HAS TWO ACCOUNT MENUS AND ONLY ONE GOT FIXED THE FIRST TIME.
  //
  // 2026-10-19: Scott could not set a height on his admin account. The server route was widened,
  // then the desktop dropdown's gate was widened -- and he was on a phone, where a SECOND menu
  // (setMobileNavOpen, further down this file) carried its own copy of role === "athlete" and
  // still drew nothing. Two menus, two gates, one fixed: the same shape as the route-and-menu
  // pair that caused the original report, one level down.
  //
  // So the condition is named once and read twice. Duplicating it is what made the first fix a
  // half fix, and a third menu added later inherits the answer instead of a fresh guess.
  //
  // athlete, admin and coach -- exactly the set cameraAccessFor lets film their own training. The
  // height is a scale ruler (calibrateFromFrames, body3DScaleFromFrames, repAmplitudeGateCm all
  // read it), so a role that can film and cannot state its height films worse, silently.
  // Guardians are out: they manage a minor's account rather than training on it.
  const canEditTrainingProfile =
    user?.role === "athlete" || user?.role === "admin" || user?.role === "coach";
  const [notifSettingsOpen, setNotifSettingsOpen] = useState(false);
  const [coachingStaffOpen, setCoachingStaffOpen] = useState(false);
  const [exerciseThemeOpen, setExerciseThemeOpen] = useState(false);
  const [navCustomizeOpen, setNavCustomizeOpen] = useState(false);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [guardianAccessOpen, setGuardianAccessOpen] = useState(false);
  const [reportProblemOpen, setReportProblemOpen] = useState(false);
  const [mfaSettingsOpen, setMfaSettingsOpen] = useState(false);
  const [activeSessionsOpen, setActiveSessionsOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [moreNavOpen, setMoreNavOpen] = useState(false);
  // Close either header menu on a click outside it. Both are plain divs rather than a
  // popover primitive, so this is the whole of their dismiss behaviour.
  const moreNavRef = useRef<HTMLDivElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!moreNavOpen && !accountMenuOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (moreNavOpen && moreNavRef.current && !moreNavRef.current.contains(t)) setMoreNavOpen(false);
      if (accountMenuOpen && accountMenuRef.current && !accountMenuRef.current.contains(t)) setAccountMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [moreNavOpen, accountMenuOpen]);

  // Resolved server-side: a coach's own team settings, or their athlete's
  // coach's -- see getEffectiveBrandingForUser in storage.ts. Drives the
  // header logo/name/colors below and which optional nav sections show.
  // Any authenticated role can be on the receiving end of someone else's
  // branding (an athlete wearing their coach's colors) even though only a
  // coach can edit it.
  const { data: branding } = useQuery<EffectiveBranding & { features: Record<CoachFeature, boolean> }>({
    queryKey: ["/api/branding/me"],
    queryFn: () => getJson("/api/branding/me"),
    enabled: !!user,
    staleTime: 5 * 60_000,
  });

  // hsl(var(--primary)) etc. (see tailwind.config.ts) read these as CSS
  // custom properties, so overriding them here on the shell's own root
  // recolors every bg-primary/text-primary/border-ring use inside it --
  // active nav tab, buttons, focus rings -- without touching each
  // component individually.
  const brandingStyle = computeBrandingStyle(
    branding,
    user?.role === "coach"
      ? {
          accentColor: user.personalAccentColor,
          secondaryColor: user.personalSecondaryColor,
          backgroundHue: user.personalBackgroundHue,
        }
      : null,
  );

  // THE SAME LOOK ON THE PAGE ROOT, so pop-ups wear it too (2026-11-19). Dialogs, sheets, menus,
  // popovers and toasts render in a portal on <body>, outside the shell's own root, so the inline
  // style below never reached them: a navy-and-gold program's "Got it" button, delete
  // confirmation and set editor stayed Forge orange. The variables are copied onto <html> while
  // the shell is mounted and taken off again when it leaves, so a public page drawn after it does
  // not inherit somebody's colors.
  const announcementRaw = branding?.brandExtras?.announcement ?? null;
  const announcement =
    announcementRaw && (!announcementRaw.until || announcementRaw.until >= new Date().toISOString().slice(0, 10))
      ? announcementRaw
      : null;
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  // The season or rivalry week running today (shared/brand-extras.ts withActiveSeason): its colors
  // are already on the branding; its banner shows until this person dismisses that season.
  const season = branding?.activeSeason?.banner ? branding.activeSeason : null;
  const seasonKey = season ? `${season.name}\n${season.banner}` : null;
  const [seasonDismissed, setSeasonDismissed] = useState(false);
  useEffect(() => {
    let seen: string | null = null;
    try {
      seen = localStorage.getItem(SEASON_DISMISSED_KEY);
    } catch {
      // Private browsing: shown every visit.
    }
    setSeasonDismissed(!!seasonKey && seen === seasonKey);
  }, [seasonKey]);
  useEffect(() => {
    let seen: string | null = null;
    try {
      seen = localStorage.getItem(ANNOUNCEMENT_DISMISSED_KEY);
    } catch {
      seen = null;
    }
    setAnnouncementDismissed(!!announcement && seen === announcement.text);
  }, [announcement?.text]);

  // The program's default light or dark, for somebody who has not chosen one (2026-11-19).
  const programTheme = branding?.brandExtras?.defaultTheme;
  useEffect(() => {
    if (programTheme && !hasStoredThemeChoice()) applyTheme(programTheme);
  }, [programTheme]);
  useEffect(() => ensureBrandFontLoaded(branding?.brandExtras?.bodyFont, "body"), [branding?.brandExtras?.bodyFont]);
  // The program's app icon color on iPhone, once the program's branding has actually arrived:
  // switching on an empty answer would put a branded athlete back on Forge's icon for a moment.
  const programAppIcon = branding ? (branding.brandExtras?.appIcon ?? null) : undefined;
  useEffect(() => {
    if (programAppIcon !== undefined) void applyProgramAppIcon(programAppIcon);
  }, [programAppIcon]);
  useBrandVarsOnRoot(brandingStyle);

  // Best-effort branded icon: swaps the browser tab favicon and (in
  // practice) iOS's "Add to Home Screen" icon, since Safari reads these
  // <link> tags from the live DOM at the moment someone saves the page --
  // not a snapshot taken at some earlier load. This does NOT reach
  // Android/Chrome's home-screen icon, which instead comes from the
  // build-time manifest.webmanifest (see vite.config.ts's VitePWA config)
  // and is fetched once per origin, not re-read per session -- a real
  // platform limitation, not a bug, and a deliberate scope decision (full
  // per-tenant manifest generation is its own, much larger project).
  // Reverts to the static Forge defaults the moment branding clears
  // (logo removed, or an unbranded user's session loads), rather than
  // leaving a previous session's icon stuck.
  // The device remembers this program's look for the screens before sign-in (see
  // remembered-brand.ts), and fetches the heading font if the brand chose one.
  useEffect(() => {
    if (branding === undefined) return;
    rememberBrand(branding);
    ensureBrandFontLoaded(branding?.brandHeadingFont);
  }, [branding]);
  useEffect(() => {
    const logoHref = branding?.brandLogoUrl ? resolveApiUrl(branding.brandLogoUrl) : null;
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const appleTouchIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (favicon) favicon.href = logoHref ?? "/favicon-32.png";
    if (appleTouchIcon) appleTouchIcon.href = logoHref ?? "/apple-touch-icon.png";
  }, [branding?.brandLogoUrl]);

  const { access: anvilAccess } = useAnvilAccess();
  const disabledNavHrefs = new Set<string>();
  if (branding?.features) {
    for (const field of COACH_FEATURE_FIELDS) {
      if (branding.features[field.key] === false) {
        for (const href of field.navHrefs) disabledNavHrefs.add(href);
      }
    }
  }
  // Per-staff-member restriction, set by the primary coach (see the Staff
  // dialog) -- distinct from the team-wide branding.features toggles above,
  // which hide a tab for the whole team, athletes included. This only ever
  // narrows what THIS ONE staff coach's own nav shows; empty for the
  // primary coach and anyone not on a staff at all.
  if (user?.role === "coach" && user.hiddenSections) {
    for (const section of user.hiddenSections) {
      for (const href of COACH_SECTION_NAV_HREFS[section] ?? []) disabledNavHrefs.add(href);
    }
  }
  // An athletic trainer's program, billing, branding and staff writes are refused on the server
  // (server/athletic-trainer-gate.ts); these are the tabs that lead only to those. Hiding a tab is
  // not the gate, the server is.
  if (user?.role === "coach" && user.isAthleticTrainer) {
    for (const href of ATHLETIC_TRAINER_HIDDEN_NAV_HREFS) disabledNavHrefs.add(href);
  }

  // THE ANVIL IS HIDDEN UNTIL THE SERVER SAYS IT IS OPEN, which includes while the answer is
  // still in flight. It is adults-only while four counsel questions are open, so for most
  // accounts the entry would lead to a page that explains a refusal -- and "drawing a tab that
  // always refuses is worse than no tab" is the rule the skills tabs already follow. Unknown is
  // not yes and not no: a tab that appears a beat after the page painted is the flicker the
  // coach-status branches below were rewritten to stop.
  if (anvilAccess?.allowed !== true) {
    for (const routes of Object.values(ANVIL_ROUTES)) {
      disabledNavHrefs.add(routes.check);
      if (routes.roster) disabledNavHrefs.add(routes.roster);
    }
  }

  const { data: navPrefs } = useQuery<{
    hiddenNavSections: string[];
    navLabelOverrides: Record<string, string>;
  }>({
    queryKey: ["/api/coach/nav-prefs"],
    queryFn: () => getJson("/api/coach/nav-prefs"),
    enabled: user?.role === "coach",
  });
  const hiddenNavSections = new Set(navPrefs?.hiddenNavSections ?? []);
  const navLabelOverrides = navPrefs?.navLabelOverrides ?? {};
  // AN ATHLETE SEES THEIR PROGRAM'S TAB NAMES TOO (2026-11-19). A coach renames a tab by its coach
  // address ("/coach/programs" -> "Blocks"); the athlete's tab of the same name is the same page
  // for them ("/athlete/programs"), so it takes the same word. Read off /api/branding/me, which
  // carries only what the program's plan allows (shared/branding-within-entitlements.ts).
  const programNavLabels = (branding?.navLabelOverrides ?? {}) as Record<string, string>;
  // THE PROGRAM'S OWN WORDS (2026-11-19): a program that calls a Program a "Block" and a Coach a
  // "Trainer" sees those words in every tab and every page title (shared/brand-extras.ts). A tab
  // the coach renamed by hand keeps the exact name they typed.
  const programWords = (text: string) => applyBrandTerms(text, branding?.brandExtras ?? null);
  // A tab name in the reader's language -- unless the program renamed it or its own words change
  // it, which are the program's wording and are shown exactly as the coach typed them.
  const translatedOrProgramWord = (label: string) => {
    const worded = programWords(label);
    return worded === label ? t(label) : worded;
  };
  function navLabel(item: NavItem) {
    if (user?.role === "coach") return navLabelOverrides[item.href] || translatedOrProgramWord(item.label);
    if (user?.role === "athlete" && item.href.startsWith("/athlete/")) {
      return programNavLabels[item.href.replace(/^\/athlete\//, "/coach/")] || translatedOrProgramWord(item.label);
    }
    return t(item.label);
  }

  // Same /api/coach/roster query (and cache) AthleteSwitcher and the roster
  // page already fetch from -- id+name is all a "Pinned" chip needs to
  // show or link to, so this reuses that cache instead of standing up a
  // dedicated endpoint just for names. The pin ids themselves ride along on
  // the logged-in coach's own /api/auth/me response (users.pinnedAthleteIds),
  // no separate fetch for those either.
  const pinnedAthleteIds = user?.role === "coach" ? (user.pinnedAthleteIds ?? []) : [];
  const { data: pinnableRoster } = useQuery<{ id: number; name: string }[]>({
    queryKey: ["/api/coach/roster"],
    queryFn: () => getJson("/api/coach/roster"),
    enabled: pinnedAthleteIds.length > 0,
  });
  // Preserves pin order (most-recently-pinned last) rather than roster
  // order -- a coach who pins their two most-visited athletes wants THOSE
  // two first, not wherever they happen to fall alphabetically.
  const pinnedAthletes = pinnedAthleteIds
    .map((id) => pinnableRoster?.find((a) => a.id === id))
    .filter((a): a is { id: number; name: string } => !!a);

  // Same query (and cache) the athlete dashboard's empty-state uses to
  // decide Free Agent status -- zero coaches linked. The "My Programs" and
  // "AI Chat" nav entries only make sense while that's true: once a coach is
  // on the account, both AI features are server-gated off too (see
  // requireFreeAgent in routes.ts) -- the coach is the athlete's guidance
  // now, not the AI -- so leaving either tab visible would just lead to a
  // 403 instead of actually going away like it's supposed to.
  const { data: coaches, isError: coachesFailed, refetch: refetchCoaches } = useQuery<
    { id: number }[]
  >({
    queryKey: ["/api/athlete/coaches"],
    enabled: user?.role === "athlete",
  });
  // While the coaches query is in flight `coaches` is undefined, which used to resolve this to
  // false and render the COACHED athlete's navigation -- so a free agent watched Library, AI Chat,
  // Sport Coaches and Upgrade pop into existence a beat after the page painted. Undefined means
  // "not known yet", not "has a coach", so the free-agent items are held back only once the answer
  // actually says they have one.
  const isFreeAgent = user?.role === "athlete" && coaches !== undefined && coaches.length === 0;
  const coachStatusKnown = user?.role !== "athlete" || coaches !== undefined;
  // A FAILED read is also "not known", and the conservative nav above is still the right
  // answer for it -- a nav entry must never point somewhere the athlete cannot go. What
  // was missing is that the holdback then lasts forever: five items are simply absent,
  // with nothing to say why or any way to get them back short of restarting the app.
  // This is the one place in this sweep where the existing behaviour was already right
  // and only its silence was wrong.
  const navHeldBackByFailure = user?.role === "athlete" && coachesFailed;

  const nav = (
    user?.role === "coach"
      ? coachNav.filter((item) => !hiddenNavSections.has(item.href))
      : user?.role === "admin"
        ? adminNav
        : !coachStatusKnown
          // Coach status not resolved yet. Both branches below are wrong at this moment, and the
          // old code silently took the coached one -- so a Free Agent watched Library, AI Chat,
          // Sport Coaches and Upgrade appear a beat after the page painted, while a coached
          // athlete could tap one of them in that window and land somewhere they have no access
          // to. Neither item set is shown until the answer is actually known: the four that
          // differ are held back, so a nav entry never points somewhere the athlete cannot go.
          ? athleteNav.filter(
              (item) =>
                item.href !== "/athlete/programs" &&
                item.href !== "/athlete/chat" &&
                item.href !== "/athlete/coaches" &&
                item.href !== "/athlete/upgrade" &&
                item.href !== "/athlete/video" &&
                item.href !== "/athlete/team-board" &&
                item.href !== "/athlete/messages",
            )
          : isFreeAgent
            // A Free Agent has no team, so Team Board (a coach's roster-wide
            // chat) has nobody on the other end -- same "would just 403/be
            // empty" reasoning as the coached-athlete filter below.
            //
            // LEADERBOARD GOES WITH IT, for the same reason and on Scott's call (2026-09-28):
            // "if the free agent can't use the leaderboard remove the tab, the strength tab has
            // the muscle map which shows them how they compare." Every leaderboard query starts
            // from a coach id (getLeaderboardForExercise(coachId, exerciseId)), so a Free Agent
            // has no board by construction -- the tab could only ever draw an empty state
            // telling them to join a team, which reads as broken rather than as not-for-you.
            // The comparison they DO have is the strength profile's percentile, which is a
            // better answer anyway: it names nobody.
            ? athleteNav.filter(
                (item) =>
                  item.href !== "/athlete/team-board" &&
                  item.href !== "/athlete/leaderboard" &&
                  item.href !== "/athlete/messages",
              )
            : athleteNav.filter(
                (item) =>
                  item.href !== "/athlete/programs" &&
                  item.href !== "/athlete/chat" &&
                  item.href !== "/athlete/coaches" &&
                  item.href !== "/athlete/upgrade" &&
                  item.href !== "/athlete/video",
              )
  ).filter((item) => !disabledNavHrefs.has(item.href));

  // The view switch. Anyone holding a guardian link gets an entry into their
  // child's guardian view, whatever their own role is -- a parent training
  // here as a Free Agent, a coach who is a parent of an athlete on another
  // roster. An account whose role IS guardian already lands there and needs
  // no switcher.
  const navWithGuardian =
    user?.hasGuardianLinks && user.role !== "guardian"
      ? [...nav, { href: "/guardian", label: msg("My Athlete"), icon: ShieldCheck, overflow: true }]
      : nav;

  // WHERE THE WORDMARK AND THE FLAME GO.
  //
  // Every role's dashboard, named explicitly rather than read off nav[0]: a coach can hide
  // their own Dashboard entry through nav-customize, and deriving home from a list somebody
  // can edit would leave the logo pointing at whatever happened to be first instead.
  // Reported on-device from inside a lesson -- tapping either did nothing at all, because the
  // brand block was a plain div and had never been a link on any profile.
  const homeHref =
    user?.role === "coach"
      ? "/coach"
      : user?.role === "admin"
        ? "/admin"
        : user?.role === "guardian"
          ? "/guardian"
          : "/athlete";

  const primaryNav = navWithGuardian.filter((item) => !item.overflow);
  const overflowNav = navWithGuardian.filter((item) => item.overflow);

  const teamBoardUnreadUrl =
    user?.role === "coach"
      ? "/api/coach/team-board/unread"
      : user?.role === "athlete"
        ? "/api/athlete/team-board/unread"
        : null;
  const { data: teamBoardUnread } = useQuery<{ hasUnread: boolean }>({
    queryKey: [teamBoardUnreadUrl],
    queryFn: () => getJson(teamBoardUnreadUrl!),
    enabled: !!teamBoardUnreadUrl,
    refetchInterval: 60_000,
  });

  function isActive(item: NavItem) {
    if (item.matchPrefixes) return item.matchPrefixes.some((p) => location.startsWith(p));
    return item.exact ? location === item.href : location.startsWith(item.href);
  }

  return (
    <div
      className={cn(
        // overflow-x-CLIP here is a page-wide safety net, not a fix for
        // one spot -- individual wide content (tables, long code blocks)
        // should scroll inside its own overflow-x-auto container instead of
        // ever growing the page itself past the viewport width.
        //
        // CLIP, NEVER HIDDEN (2026-11-17, on the phone: the program builder scrolled its nav bar
        // away, leaving no way to navigate and the page under the clock). overflow-x:hidden makes
        // this div a scroll container, so the sticky bar below sticks to a box that never
        // scrolls and leaves with the page. clip stops the same sideways spill without that.
        "app-shell-root min-h-screen overflow-x-clip bg-background",
        fitScreen && "flex flex-col md:h-screen md:overflow-hidden",
      )}
      style={brandingStyle}
    >
      {/* paddingTop here (not on the inner row) so the surface color itself
          extends up under the iPhone notch/Dynamic Island instead of leaving
          a gap -- only the content below needs pushing down, not the bar. */}
      <div
        ref={stickyBarRef}
        // will-change-transform forces this onto its own compositing layer --
        // without it, a sticky element carrying backdrop-blur can lose that
        // layer and flicker/disappear mid-scroll on Chromium once the page
        // below it gets long enough to scroll fast (Video Storage's 1,000+
        // row list is exactly that case; nowhere else on the platform has a
        // list anywhere near long enough to trigger it, which is why this
        // read as page-specific rather than an AppShell-wide bug).
        className="sticky top-0 z-30 shrink-0 border-b border-white/10 bg-surface/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)] backdrop-blur-xl backdrop-saturate-150 will-change-transform"
        style={{
          paddingTop: "env(safe-area-inset-top)",
          // A coach's second brand color gets exactly this one bounded,
          // cosmetic use -- nothing structural reads --secondary here, so
          // there's no risk of it fighting the dark-neutral --secondary
          // token the rest of the app's chrome assumes (see computeBrandingStyle's
          // own comment).
          ...(branding?.brandSecondaryColor
            ? { borderBottomColor: branding.brandSecondaryColor, borderBottomWidth: 3 }
            : {}),
        }}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 md:px-8">
          {/* The mark AND the wordmark are one link, because people tap both and expect the
              same thing. Closing the mobile panel here as well: navigating with it still open
              leaves the destination behind a sheet, which reads as the tap having failed. */}
          <Link
            href={homeHref}
            onClick={() => setMobileNavOpen(false)}
            aria-label={t("Go to your dashboard")}
            className="flex items-center gap-2 rounded-md transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {branding?.brandExtras?.wordmarkUrl ? (
              // The program's wide wordmark replaces the square logo and the name (2026-11-19).
              <img
                src={resolveApiUrl(branding.brandExtras.wordmarkUrl)}
                alt={branding.brandTeamName || t("Team")}
                className="h-8 max-w-[11rem] shrink-0 object-contain"
              />
            ) : branding?.brandLogoUrl ? (
              <img
                src={resolveApiUrl(branding.brandLogoUrl)}
                alt={branding.brandTeamName || t("Team logo")}
                className="h-8 w-8 shrink-0 rounded-md object-contain"
              />
            ) : (
              <ForgeMark className="h-8 w-8 shrink-0 rounded-md" />
            )}
            <div className="flex flex-col leading-none">
              {!branding?.brandExtras?.wordmarkUrl && (
                <span className="font-display text-xl font-extrabold uppercase tracking-wider">
                  {branding?.brandTeamName || "Forge"}
                </span>
              )}
              {(branding?.brandTeamName || branding?.brandLogoUrl) && (
                <span className="text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
                  {POWERED_BY_FORGE_LABEL}
                </span>
              )}
            </div>
          </Link>

          {/* justify-start, not center -- when every item fits this looks
              identical either way, but once the roster grows past what
              fits, centering an overflowing flex row clips it evenly from
              BOTH edges with no visible cue that there's more to scroll to.
              Left-aligned overflows the same way a normal scrollable list
              does: nothing missing on the left, a natural scroll to reveal
              the rest on the right. */}
          <nav className="hidden min-w-0 flex-1 items-center justify-start gap-0.5 overflow-x-auto md:flex">
            {primaryNav.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              const showUnreadDot = item.href.endsWith("/team-board") && teamBoardUnread?.hasUnread;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1.5 text-[13px] font-semibold transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-surface-elevated hover:text-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {navLabel(item)}
                  {showUnreadDot && (
                    <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none text-black">
                      {t("New")}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {/* Everything below the top ~5 items for a coach (Movement
                Screens, Nutrition, Leaderboard, Team Board) -- keeps this
                one from ever needing horizontal scroll the way the full,
                un-split coach nav did once Movement Screens shipped.
                Deliberately outside the scrollable <nav> above so it's
                always reachable regardless of window width, same reasoning
                as the account menu sitting out here. */}
            {/* Click to open, click anywhere else to close. It used to ALSO open on hover and
                close on leave while the button toggled the same state, so a click always closed
                what the hover had just opened -- and on a touch screen, where the synthesised
                mouseenter fires with the tap, the menu could never open at all (runtime audit
                2026-09-19). One input drives the state now; same for the account menu below. */}
            {overflowNav.length > 0 && (
              <div ref={moreNavRef} className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => setMoreNavOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={moreNavOpen}
                  className={cn(
                    "flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1.5 text-[13px] font-semibold transition-colors",
                    overflowNav.some((item) => isActive(item))
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-surface-elevated hover:text-foreground",
                  )}
                >
                  {t("More")}
                  {overflowNav.some(
                    (item) => item.href.endsWith("/team-board") && teamBoardUnread?.hasUnread,
                  ) && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 shrink-0 transition-transform",
                      moreNavOpen && "rotate-180",
                    )}
                  />
                </button>
                {moreNavOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-full z-40 mt-1 w-56 overflow-hidden rounded-xl border border-white/10 bg-surface/80 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_8px_30px_-10px_rgba(0,0,0,0.6)] backdrop-blur-xl backdrop-saturate-150"
                  >
                    {overflowNav.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item);
                      const showUnreadDot =
                        item.href.endsWith("/team-board") && teamBoardUnread?.hasUnread;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          role="menuitem"
                          onClick={() => setMoreNavOpen(false)}
                          className={cn(
                            "flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium hover:bg-surface-elevated",
                            active ? "text-primary" : "text-foreground",
                          )}
                        >
                          <Icon className="h-4 w-4" />
                          {t(item.label)}
                          {showUnreadDot && (
                            <span className="ml-auto rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none text-black">
                              {t("New")}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            {/* Deliberately NOT one of the main nav tabs above (which mixes
                it in visually with Team Board and the rest) -- this is a
                coach's own paid upgrade, not a team feature, so it sits
                here instead, right next to the account menu, to read as a
                distinct, personal area of the app. */}
            {user?.role === "coach" && (
              <Link
                href="/coach/coaches-corner"
                className={cn(
                  "hidden items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm font-semibold transition-colors md:flex",
                  location.startsWith("/coach/coaches-corner")
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-amber-500/40 text-amber-500 hover:bg-amber-500/10",
                )}
              >
                <BookOpen className="h-4 w-4" />
                {t("Coaches Corner")}
              </Link>
            )}
            {/* Hoverable on desktop (mouse enter/leave), click-toggleable for
                touch, since touch devices never fire hover -- the trigger's
                own onClick covers that case. Keeps Settings/Coaching
                Staff/Logout out of the top bar so they stop competing with
                the nav tabs for width; the notifications bell deliberately
                stays outside this menu; see NotificationBell below,
                unmoved. */}
            <div ref={accountMenuRef} className="relative hidden md:block">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 hover:bg-surface-elevated"
              >
                <span className="min-w-0 text-right">
                  <span className="block truncate text-sm font-semibold">{user?.name}</span>
                  <span className="block truncate text-xs capitalize text-muted-foreground">
                    {user?.staffTitle || (isFreeAgent ? t("Free Agent") : t(roleLabel(user?.role)))}
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    accountMenuOpen && "rotate-180",
                  )}
                />
              </button>
              {accountMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-40 mt-1 w-64 overflow-hidden rounded-xl border border-white/10 bg-surface/80 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_8px_30px_-10px_rgba(0,0,0,0.6)] backdrop-blur-xl backdrop-saturate-150"
                >
                  {user && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountSettingsOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <UserCog className="h-4 w-4" />
                      {t("Account settings")}
                    </button>
                  )}
                  {/* EVERY ROLE THAT CAN FILM ITS OWN TRAINING CAN EDIT THE PROFILE THE CAMERA
                      READS. Scott, 2026-10-19, on his admin account: "I don't have a profile
                      setting in the app, only account."

                      The dialog below is mounted for every role already, and PATCH
                      /api/athlete/profile accepts any signed-in caller for their own row -- this
                      menu item was the only thing in the way, and it is the half that is easy to
                      miss, because the server refusing a write and a menu never drawing the entry
                      look identical from the outside.

                      athlete, admin and coach, which is exactly the set cameraAccessFor lets film
                      their own training ("a coach or admin filming their own training always
                      may"). The athlete's height is a scale ruler -- calibrateFromFrames,
                      body3DScaleFromFrames and repAmplitudeGateCm all read it -- so a role that
                      can film and cannot state its height films worse, silently. Guardians are
                      left out: they manage a minor's account, they do not train on it. */}
                  {canEditTrainingProfile && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <UserCircle className="h-4 w-4" />
                      {t("Edit profile")}
                    </button>
                  )}
                  {(user?.role === "coach" || user?.role === "athlete") && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNotifSettingsOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <Settings className="h-4 w-4" />
                      {t("Notification settings")}
                    </button>
                  )}
                  {/* Tucked right under Notification settings rather than
                      given its own top-level spot -- reporting a bug isn't
                      something most people need often, so it doesn't need
                      to compete for attention the way Log out/Delete
                      account (both destructive, both need to stay visible)
                      do. */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setReportProblemOpen(true);
                      setAccountMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                  >
                    <Flag className="h-4 w-4" />
                    {t("Report a problem")}
                  </button>
                  {/* Athletes only: it is their own risk statement, and a coach or admin reading
                      it here would be reading somebody else's. Tucked down beside the other
                      rarely-needed items rather than given prominence -- the one-time dialog on
                      the dashboard is how it reaches people; this is so it can be found again,
                      which a document you were shown once and can never re-open is not. */}
                  {user?.role === "athlete" && (
                    /* Routed in-app rather than opened in a new window: WKWebView
                       has no second window to open one in, so this menu item did
                       nothing at all on iOS -- which is precisely the "can never
                       re-open it" failure the comment above says this exists to
                       prevent. */
                    <Link
                      href="/assumption-of-risk"
                      role="menuitem"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <ShieldAlert className="h-4 w-4" />
                      {t("Training risks")}
                    </Link>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActiveSessionsOpen(true);
                      setAccountMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                  >
                    <MonitorSmartphone className="h-4 w-4" />
                    {t("Where you're logged in")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setChangePasswordOpen(true);
                      setAccountMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                  >
                    <KeyRound className="h-4 w-4" />
                    {t("Change password")}
                  </button>
                  {(user?.role === "coach" || user?.role === "admin") && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMfaSettingsOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      {t("Two-factor authentication")}
                    </button>
                  )}
                  {user?.role === "coach" && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setCoachingStaffOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <UserPlus className="h-4 w-4" />
                      {t("Coaching staff")}
                    </button>
                  )}
                  {user?.role === "coach" && user.isPrimaryCoach && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        navigate("/coach/branding");
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <Palette className="h-4 w-4" />
                      {t("Branding")}
                    </button>
                  )}
                  {user?.role === "coach" && user.isPrimaryCoach && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExerciseThemeOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <Sparkles className="h-4 w-4" />
                      {t("Exercise screen colors")}
                    </button>
                  )}
                  {user?.role === "coach" && user.isPrimaryCoach && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNavCustomizeOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      {t("Customize navigation")}
                    </button>
                  )}
                  {Capacitor.getPlatform() === "ios" && user?.role === "admin" && (
                    <Link
                      href="/dev/av-preview-test"
                      role="menuitem"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-muted-foreground hover:bg-surface-elevated"
                    >
                      <Aperture className="h-4 w-4" />
                      {t("AV preview test (Phase 1)")}
                    </Link>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => logoutMutation.mutate()}
                    className="flex w-full items-center gap-2 border-t border-border px-4 py-2.5 text-left text-sm font-medium text-destructive hover:bg-surface-elevated"
                  >
                    <LogOut className="h-4 w-4" />
                    {t("Log out")}
                  </button>
                  {user?.role === "athlete" && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setGuardianAccessOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-surface-elevated"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      {t("Guardian access")}
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setDeleteAccountOpen(true);
                      setAccountMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-destructive/70 hover:bg-surface-elevated"
                  >
                    <Trash2 className="h-4 w-4" />
                    {t("Delete account")}
                  </button>
                </div>
              )}
            </div>
            {/* Admins get the bell too: reflection-job fans every safety finding and
                every info finding out to storage.getAdmins() as a notifications row
                (server/reflection-job.ts), and GET /api/notifications is plain
                requireAuth, so those rows were being written and then shown to
                nobody. */}
            {/* The one-tap language flip, for every role (client/src/i18n/README.md). */}
            <LanguageFlipButton />
            {(user?.role === "coach" || user?.role === "athlete" || user?.role === "admin") && (
              <NotificationBell />
            )}
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label={mobileNavOpen ? t("Close menu") : t("Open menu")}
              aria-expanded={mobileNavOpen}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-foreground md:hidden"
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Fast access to a coach's own most-visited athletes -- see
            athlete-detail.tsx's pin toggle. Its own thin row (not folded
            into the primaryNav row above) since avatar+name chips read very
            differently from the icon+label tab buttons, and only ever
            appears once there's at least one pin. */}
        {pinnedAthletes.length > 0 && (
          <div className="hidden items-center gap-1 border-t border-white/10 px-4 py-1.5 md:flex md:px-8">
            <span className="flex shrink-0 items-center gap-1 pr-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <Pin className="h-3 w-3" />
              {t("Pinned")}
            </span>
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
              {pinnedAthletes.map((athlete) => {
                const href = `/coach/roster/${athlete.id}`;
                const active = location === href;
                return (
                  <Link
                    key={athlete.id}
                    href={href}
                    className={cn(
                      "flex shrink-0 items-center gap-1.5 rounded-md py-1 pl-1 pr-2 text-xs font-semibold transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-surface-elevated hover:text-foreground",
                    )}
                  >
                    <AthleteAvatar name={athlete.name} size="sm" />
                    <span className="max-w-[8rem] truncate">{athlete.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {mobileNavOpen && (
          <div className="border-t border-border px-4 py-3 md:hidden">
            {/* Name/role gets its own row, above the tabs -- crammed into the
                same row as Notifications/Staff/Log out (below) it was
                truncating down to a few characters on a real phone width. */}
            <div className="mb-3 min-w-0">
              <p className="truncate text-sm font-semibold">{user?.name}</p>
              <p className="truncate text-xs capitalize text-muted-foreground">
                {user?.staffTitle || (isFreeAgent ? t("Free Agent") : t(roleLabel(user?.role)))}
              </p>
            </div>
            {pinnedAthletes.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2 border-b border-border pb-3">
                {pinnedAthletes.map((athlete) => {
                  const href = `/coach/roster/${athlete.id}`;
                  const active = location === href;
                  return (
                    <Link
                      key={athlete.id}
                      href={href}
                      onClick={() => setMobileNavOpen(false)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs font-semibold transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
                      )}
                    >
                      <AthleteAvatar name={athlete.name} size="sm" />
                      {athlete.name}
                    </Link>
                  );
                })}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {nav.map((item) => {
                const Icon = item.icon;
                const active = isActive(item);
                const showUnreadDot = item.href.endsWith("/team-board") && teamBoardUnread?.hasUnread;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileNavOpen(false)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {navLabel(item)}
                    {showUnreadDot && (
                      <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none text-black">
                        {t("New")}
                      </span>
                    )}
                  </Link>
                );
              })}
              {navHeldBackByFailure && (
                <button
                  type="button"
                  onClick={() => void refetchCoaches()}
                  className="flex items-center gap-1.5 rounded-full border border-dashed border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  {t("Some sections are hidden, tap to retry")}
                </button>
              )}
              {user?.role === "coach" && (
                <Link
                  href="/coach/coaches-corner"
                  onClick={() => setMobileNavOpen(false)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                    location.startsWith("/coach/coaches-corner")
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-amber-500/40 text-amber-500 hover:bg-amber-500/10",
                  )}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  {t("Coaches Corner")}
                </Link>
              )}
            </div>
            <div className="mt-3 border-t border-border pt-3">
              <div className="min-w-0 pb-2">
                <p className="truncate text-sm font-semibold">{user?.name}</p>
                <p className="truncate text-xs capitalize text-muted-foreground">
                  {user?.staffTitle || (isFreeAgent ? t("Free Agent") : t(roleLabel(user?.role)))}
                </p>
              </div>
              {/* One uniform full-width row per item (matching the desktop
                  dropdown just above) rather than a flex-wrap grid -- at
                  varying label lengths ("2FA" vs. "Report a problem") a
                  wrapping grid reads as an inconsistent jumble instead of a
                  single clean list. Log out and Delete account are pinned
                  last (in that order) and get the same destructive-color
                  treatment as the desktop dropdown; every other item shares
                  one identical row style regardless of role. */}
              <div className="flex flex-col">
                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountSettingsOpen(true);
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <UserCog className="h-4 w-4" />
                    {t("Account")}
                  </button>
                )}
                {canEditTrainingProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(true);
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <UserCircle className="h-4 w-4" />
                    {t("Profile")}
                  </button>
                )}
                {(user?.role === "coach" || user?.role === "athlete") && (
                  <button
                    type="button"
                    onClick={() => {
                      setNotifSettingsOpen(true);
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <Settings className="h-4 w-4" />
                    {t("Notifications")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setReportProblemOpen(true);
                    setMobileNavOpen(false);
                  }}
                  className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                >
                  <Flag className="h-4 w-4" />
                  {t("Report a problem")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSessionsOpen(true);
                    setMobileNavOpen(false);
                  }}
                  className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                >
                  <MonitorSmartphone className="h-4 w-4" />
                  {t("Devices")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChangePasswordOpen(true);
                    setMobileNavOpen(false);
                  }}
                  className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                >
                  <KeyRound className="h-4 w-4" />
                  {t("Password")}
                </button>
                {(user?.role === "coach" || user?.role === "admin") && (
                  <button
                    type="button"
                    onClick={() => {
                      setMfaSettingsOpen(true);
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {t("2FA")}
                  </button>
                )}
                {user?.role === "coach" && (
                  <button
                    type="button"
                    onClick={() => {
                      setCoachingStaffOpen(true);
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <UserPlus className="h-4 w-4" />
                    {t("Staff")}
                  </button>
                )}
                {user?.role === "coach" && user.isPrimaryCoach && (
                  <button
                    type="button"
                    onClick={() => {
                      navigate("/coach/branding");
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <Palette className="h-4 w-4" />
                    {t("Branding")}
                  </button>
                )}
                {user?.role === "coach" && user.isPrimaryCoach && (
                  <button
                    type="button"
                    onClick={() => {
                      setExerciseThemeOpen(true);
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <Sparkles className="h-4 w-4" />
                    {t("Exercise screen colors")}
                  </button>
                )}
                {user?.role === "coach" && user.isPrimaryCoach && (
                  <button
                    type="button"
                    onClick={() => {
                      setNavCustomizeOpen(true);
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                    {t("Customize navigation")}
                  </button>
                )}
                {user?.role === "athlete" && (
                  <button
                    type="button"
                    onClick={() => {
                      setGuardianAccessOpen(true);
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {t("Guardian access")}
                  </button>
                )}
                {Capacitor.getPlatform() === "ios" && user?.role === "admin" && (
                  <Link
                    href="/dev/av-preview-test"
                    onClick={() => setMobileNavOpen(false)}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-foreground"
                  >
                    <Aperture className="h-4 w-4" />
                    {t("AV preview test (Phase 1)")}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDeleteAccountOpen(true);
                    setMobileNavOpen(false);
                  }}
                  className="flex w-full items-center gap-2 border-t border-border py-2 pt-3 text-left text-sm font-semibold text-destructive/70"
                >
                  <Trash2 className="h-4 w-4" />
                  {t("Delete account")}
                </button>
                <button
                  type="button"
                  onClick={() => logoutMutation.mutate()}
                  className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-destructive"
                >
                  <LogOut className="h-4 w-4" />
                  {t("Log out")}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Title + subheader (e.g. the Library tab switcher) live inside the
            same sticky wrapper as the brand/nav bar above, not the scrolling
            content div below -- previously they scrolled away with the page
            on mobile (no persistent desktop nav row to keep them company
            there), which read as "the tabs disappear when I scroll." */}
        {/* flex-wrap (not the old strict one-line row) -- a title and wide
            actions (e.g. a full-text "New Program" button) used to fight
            over one line on a narrow phone, and the title always lost:
            `truncate` + actions' `shrink-0` squeezed titles like "My
            Progress" down to an unreadable "M...". Now actions wrap to
            their own line under the title instead of crushing it. */}
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-white/10 bg-background/60 px-4 py-3 backdrop-blur-xl backdrop-saturate-150 md:flex-nowrap md:px-8 md:py-4">
          <h1 className="min-w-0 font-display text-xl font-bold uppercase tracking-wide md:truncate md:text-3xl">
            {typeof title === "string" ? programWords(title) : title}
          </h1>
          <div className="flex min-w-0 items-center gap-2 overflow-x-auto">{actions}</div>
        </header>
        {/* THE PROGRAM'S ANNOUNCEMENT across the top of every screen for its athletes and staff
            (shared/brand-extras.ts, 2026-11-19), until the date it ends or until this person
            dismisses that exact message. A new message shows again. */}
        {announcement && !announcementDismissed && (
          <div
            className="flex items-start gap-3 border-t border-primary/30 bg-primary/15 px-4 py-2 text-sm md:px-8"
            data-testid="program-announcement"
            role="status"
          >
            <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p className="min-w-0 flex-1 whitespace-pre-line">{announcement.text}</p>
            <button
              type="button"
              className="text-xs font-semibold text-muted-foreground hover:text-foreground"
              onClick={() => {
                try {
                  localStorage.setItem(ANNOUNCEMENT_DISMISSED_KEY, announcement.text);
                } catch {
                  // Private browsing: it hides for this visit only.
                }
                setAnnouncementDismissed(true);
              }}
            >
              {t("Dismiss")}
            </button>
          </div>
        )}
        {season && seasonKey && !seasonDismissed && (
          <div
            className="flex items-start gap-3 border-t border-secondary/30 bg-secondary/15 px-4 py-2 text-sm md:px-8"
            data-testid="program-season-banner"
            role="status"
          >
            <p className="min-w-0 flex-1 whitespace-pre-line">
              <span className="font-semibold">{season.name}</span> {season.banner}
            </p>
            <button
              type="button"
              className="text-xs font-semibold text-muted-foreground hover:text-foreground"
              onClick={() => {
                try {
                  localStorage.setItem(SEASON_DISMISSED_KEY, seasonKey);
                } catch {
                  // Private browsing: it hides for this visit only.
                }
                setSeasonDismissed(true);
              }}
            >
              {t("Dismiss")}
            </button>
          </div>
        )}
        {user?.role === "athlete" && branding?.brandExtras?.welcomeScreens?.length && !user.programWelcomeSeenAt ? (
          <ProgramWelcomeScreens screens={branding.brandExtras.welcomeScreens} programName={branding.brandTeamName ?? null} />
        ) : null}
        {subheader && (
          <div className="border-t border-border bg-background px-4 py-2 md:px-8">{subheader}</div>
        )}
      </div>

      {user && !user.emailVerified && <EmailVerificationBanner />}
      {user && user.role === "athlete" && !user.dateOfBirth && <DateOfBirthBanner />}
      {user && user.role === "coach" && <InstitutionalAgreementBanner />}

      <div className={cn("flex w-full flex-col", fitScreen ? "flex-1 md:min-h-0" : "flex-1")}>
        <main
          className={cn(
            fitScreen
              ? "flex-1 px-4 py-4 md:min-h-0 md:overflow-hidden md:px-8"
              : "flex-1 px-4 py-6 md:px-8 md:py-8",
          )}
        >
          {children}
          {showWatermark && <PoweredByFooter />}
        </main>
      </div>

      {user && (
        <AccountSettingsDialog user={user} open={accountSettingsOpen} onOpenChange={setAccountSettingsOpen} />
      )}
      {/* THE MOUNT IS THE FOURTH GATE, AND THE ONLY ONE THAT FAILS IN COMPLETE SILENCE.
          Scott, 2026-10-19: "the other profiles work, why is this one different?" This was why.
          The route, the desktop menu and the mobile menu were all widened before anyone looked
          here, so the entry drew, the click fired, setProfileOpen(true) ran -- and no dialog was
          mounted to observe the state, so nothing rendered, nothing errored and nothing was
          fetched. A trigger whose consumer is gated more narrowly than the trigger is a button
          that cannot do anything, and it is invisible from the outside in a way the other three
          were not. Same condition as the menus that open it, by construction. */}
      {canEditTrainingProfile && (
        <EditMyProfileDialog user={user!} open={profileOpen} onOpenChange={setProfileOpen} />
      )}
      {(user?.role === "coach" || user?.role === "athlete") && (
        <NotificationSettingsDialog
          user={user}
          open={notifSettingsOpen}
          onOpenChange={setNotifSettingsOpen}
        />
      )}
      {user?.role === "coach" && (
        <CoachingStaffDialog open={coachingStaffOpen} onOpenChange={setCoachingStaffOpen} />
      )}
      {user?.role === "coach" && user.isPrimaryCoach && (
        <ExercisePageThemeDialog open={exerciseThemeOpen} onOpenChange={setExerciseThemeOpen} />
      )}
      {user?.role === "coach" && user.isPrimaryCoach && (
        <NavCustomizeDialog
          open={navCustomizeOpen}
          onOpenChange={setNavCustomizeOpen}
          items={coachNav.filter((item) => item.href !== "/coach")}
        />
      )}
      {user && <DeleteAccountDialog open={deleteAccountOpen} onOpenChange={setDeleteAccountOpen} />}
      {user?.role === "athlete" && (
        <GuardianAccessDialog open={guardianAccessOpen} onOpenChange={setGuardianAccessOpen} />
      )}
      {user && <ReportProblemDialog open={reportProblemOpen} onOpenChange={setReportProblemOpen} />}
      {(user?.role === "coach" || user?.role === "admin") && (
        <MfaSettingsDialog open={mfaSettingsOpen} onOpenChange={setMfaSettingsOpen} />
      )}
      {user && <ActiveSessionsDialog open={activeSessionsOpen} onOpenChange={setActiveSessionsOpen} />}
      {user && <ChangePasswordDialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />}
      <NonIosTrackingNotice />
      <CameraAccuracyNotice />
      {/* Hardy: search for everyone the shell serves; answers in a sentence where the plan allows. */}
      {(user?.role === "athlete" || user?.role === "coach" || user?.role === "admin") && <HardyButton />}
    </div>
  );
}
