import { MAX_EXPECTED_ATHLETES } from "@shared/schema-constants";
import { useT } from "@/i18n";
import { LanguageFlipButton } from "@/components/language-flip-button";
import { PASSWORD_MIN_LENGTH, passwordIsAcceptable } from "@shared/password-rules";
import { PasswordRequirements } from "@/components/password-requirements";
import { HeightInput } from "@/components/height-input";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Redirect } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useSignupAvailability } from "@/hooks/use-signup-availability";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ReadFailed } from "@/components/read-failed";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Dumbbell, ClipboardList, Sparkles, Check, Lock, Clock } from "lucide-react";
import { EmailListSignup } from "@/components/email-list-signup";
import { ForgeMark } from "@/components/forge-mark";
import { getJson, resolveApiUrl } from "@/lib/queryClient";
import { computeBrandingStyle, type EffectiveBranding } from "@/lib/branding-style";
import { POWERED_BY_FORGE_LABEL } from "@/lib/branding-copy";
import { derivePrivacyTier } from "@shared/privacy-tiers";
import { SPORTS } from "@shared/exercise-taxonomy";
import { todayIso } from "@/lib/local-date";
import { bandForAthleteCount, coachMonthlyCents, formatCents, ORG_PER_ATHLETE_CENTS } from "@shared/billing-tiers";
import { Capacitor } from "@capacitor/core";
import { forgeCodeEntryIsAllowed } from "@/lib/forge-code-entry";
import { InitialsField, ScrollToEndHint, initialsLookValid, useReadToEnd } from "@/components/read-and-initial";

/** The signup form only accepts a whole number of athletes in this range --
 * the upper bound is the server's own (MAX_EXPECTED_ATHLETES on signupSchema)
 * rather than a second copy, so a school gets a sentence instead of a 400
 * and the two can never disagree. */
export const MIN_EXPECTED_ATHLETES = 1;
export { MAX_EXPECTED_ATHLETES };

/** Debounces a fast-changing value (here, the invite-code input) so a
 * lookup only fires once someone pauses typing, not on every keystroke. */
function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export default function SignupPage() {
  const { user, isLoading, signupMutation } = useAuth();
  const t = useT();
  // The site is visible, sign-up is closed (server/signup-availability.ts). Closed and without
  // an accepted invite, the page is a "Coming soon" card with a place to type the code.
  const availability = useSignupAvailability();
  const [inviteDraft, setInviteDraft] = useState(availability.inviteCode);
  // A QR code or shared link can carry ?code=XXXX (see the coach dashboard's
  // invite QR) so scanning it lands here with the athlete role and invite
  // code already filled in -- just enter name/email/password and go.
  const prefilledCode = new URLSearchParams(window.location.search).get("code") ?? "";
  const [role, setRole] = useState<"coach" | "athlete">("athlete");
  // First and last name are asked for separately (Scott, 2026-11-13: two Taylors are told apart
  // by last name, two Wilsons by first) and stored as one "First Last" name, which is what every
  // roster, search and email already reads.
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const name = `${firstName.trim()} ${lastName.trim()}`.trim();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [coachCode, setCoachCode] = useState(prefilledCode.toUpperCase());
  // Required for athletes -- this is the pair that gates the Skill Bank
  // sport-paywall (see users.signupSport). Sport is a dropdown, not free
  // text, so it lands on the exact SPORTS taxonomy string the skill
  // library's `sports` tags use -- a typo'd sport would otherwise silently
  // lock someone out of their own free content.
  const [sport, setSport] = useState("");
  const [position, setPosition] = useState("");
  // Required for athletes -- camera calibration hard-requires a real height (see
  // pose-tracking.ts's calibrateFromFrames); an account with none on file silently produces no
  // tracked numbers from any camera mode. Same "raw inches, not a feet/inches picker" convention
  // profile-fields-form.tsx already uses for editing this later.
  const [heightIn, setHeightIn] = useState("");
  const [bodyWeightLbs, setBodyWeightLbs] = useState("");
  // Coach-only. A school tells us how many athletes it expects and that
  // picks the billing band right here, so nobody signs up without knowing
  // what the plan costs. Kept as a string like every other numeric field on
  // this page so a half-typed value doesn't get coerced to 0.
  const [expectedAthletes, setExpectedAthletes] = useState("");
  // Assistant coach joining a program that already has a plan: they type the head
  // coach's staff invite code instead of a headcount.
  const [joiningStaff, setJoiningStaff] = useState(false);
  const [staffInviteCode, setStaffInviteCode] = useState("");
  // An athletic trainer joins the same way, marked as a trainer (shared/staff-kinds.ts).
  const [joiningAsTrainer, setJoiningAsTrainer] = useState(false);
  // A launch or holiday code. Its free time counts from the signup date whether it is typed
  // here or later on the billing page (shared/promo-trial.ts), so the field is optional and
  // the server checks it before the account exists -- a typo is a message on this form, never
  // an account that quietly got no offer.
  // A link can carry the promo code (/signup?promo=CODE), so a campaign link -- the Instagram
  // one that gives 30 days -- fills the field for the visitor. It is still only SENT where a
  // Forge code may be typed at all (promoCodeApplies: never inside the native app).
  const [promoCode, setPromoCode] = useState(
    () => new URLSearchParams(window.location.search).get("promo")?.trim().toUpperCase() ?? "",
  );
  // Plain-English validation message, shown above the submit button. The
  // page had no error display of its own -- signup failures come back as a
  // toast from the mutation -- so this is only for the things we can catch
  // before sending anything.
  const [formError, setFormError] = useState("");

  // Looks up whichever coach/team invite code is currently typed in so
  // the page can re-skin itself before an account even exists -- the
  // first thing a new athlete sees should already look like the program
  // they're joining, not a detour through plain Forge. Debounced so it
  // doesn't fire on every keystroke; a short/empty code just skips the
  // lookup rather than round-tripping for something that can't resolve.
  // Seeded from prefilledCode (a QR/shared-link ?code=) via coachCode's own
  // initial state above, so a scanned invite re-skins the page immediately
  // without a separate, redundant lookup.
  const debouncedCode = useDebounced(coachCode.trim(), 400);
  const { data: inviteBranding } = useQuery<EffectiveBranding | null>({
    queryKey: ["/api/public/branding", debouncedCode],
    queryFn: () => getJson(`/api/public/branding?code=${encodeURIComponent(debouncedCode)}`),
    enabled: role === "athlete" && debouncedCode.length >= 4,
  });
  const brandingStyle = computeBrandingStyle(inviteBranding);
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [guardianEmail, setGuardianEmail] = useState("");
  // A signed-up-under-18 athlete needs a guardian's email collected right
  // here -- see storage.assertMinorHasActiveGuardian's own comment for why
  // an account with nobody linked can't have anything assigned to it later.
  const isMinorAthlete =
    role === "athlete" && !!dateOfBirth && derivePrivacyTier(dateOfBirth) !== "tier3_adult_18plus";
  // Whether the in-flight/just-submitted signup is a no-code athlete
  // signup -- set synchronously on submit (a ref, not state, so it's
  // already correct by the time the mutation's success re-render happens,
  // with no dependency on exactly when React Query's own onSuccess timing
  // lands relative to a state update from this component).
  const isFreeAgentAttemptRef = useRef(false);
  // Flips true once the welcome dialog below has been dismissed -- holds
  // the redirect for one extra beat after a genuine self-serve Free Agent
  // signup so they see what that status means before landing in the app,
  // instead of it only ever coming up later as a surprise 402 on some AI
  // feature.
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  // The terms are signed by typed initials, after the whole text has been on screen
  // (components/read-and-initial.tsx). A tick alone was the whole signature until 2026-12-15.
  const [termsInitials, setTermsInitials] = useState("");
  // Starts unticked and stays optional. Consent that is a condition of
  // signing up is not consent, and the text itself promises that declining
  // changes nothing about the app or what you pay -- pre-ticking it, or
  // gating the button on it, would make that promise untrue.
  const [researchConsent, setResearchConsent] = useState(false);

  // Public, unauthenticated -- has to be, since there's no account yet to
  // authenticate as. Shown inline (not behind a "view terms" link most
  // people would never click) so the checkbox below actually means someone
  // saw this, not just that they trust there's something reasonable behind
  // a link.
  // isError matters here more than on a read-only page: the box below is the clickwrap text.
  // Left unhandled it sits on "Loading…" forever while the mandatory checkbox stays tickable,
  // so somebody agrees to "the terms above" when the terms above are the word Loading.
  const {
    data: agreement,
    isError: agreementFailed,
    refetch: refetchAgreement,
  } = useQuery<{ content: string }>({
    queryKey: ["/api/legal-agreement"],
  });
  const termsReader = useReadToEnd(Boolean(agreement?.content));
  const termsSigned = agreedToTerms && termsReader.reachedEnd && initialsLookValid(termsInitials);

  if (!isLoading && user) {
    if (isFreeAgentAttemptRef.current && !welcomeDismissed) {
      return (
        <FreeAgentWelcomeDialog
          covered={user.planCoveredByForge === true}
          onContinue={() => setWelcomeDismissed(true)}
        />
      );
    }
    // A new Free Agent lands on the plans, not the dashboard: Scott's coworker signed up and
    // "forge never asked which plan he wanted". Any code typed above rides along.
    // An exempt account has no plan to pick, so it goes straight to its dashboard.
    if (isFreeAgentAttemptRef.current && user.role === "athlete" && user.planCoveredByForge !== true) {
      const carried = forgeCodeEntryIsAllowed() && promoCode.trim() ? `&code=${encodeURIComponent(promoCode.trim().toUpperCase())}` : "";
      return <Redirect to={`/athlete/upgrade?welcome=1${carried}`} />;
    }
    return (
      <Redirect
        to={
          user.role === "coach"
            ? "/coach"
            : user.role === "admin"
              ? "/admin"
              : user.role === "guardian"
                ? "/guardian"
                : "/athlete"
        }
      />
    );
  }

  // Live as they type. Never a hand-typed price: bandForAthleteCount is the
  // same function the pricing page and the coach billing page read, so the
  // number quoted at signup cannot disagree with the one billed later.
  const expectedAthletesNum = Number(expectedAthletes);
  const expectedAthletesValid =
    expectedAthletes.trim() !== "" &&
    Number.isInteger(expectedAthletesNum) &&
    expectedAthletesNum >= MIN_EXPECTED_ATHLETES &&
    expectedAthletesNum <= MAX_EXPECTED_ATHLETES;
  const expectedBand = expectedAthletesValid ? bandForAthleteCount(expectedAthletesNum) : null;
  // Only an account that will carry its own plan can take a code: a coach joining a program's
  // staff and an athlete joining under a coach's code are covered by that program. The field
  // is withheld for them rather than drawn and refused, same as the headcount above. And it is
  // withheld in the NATIVE app for everybody (lib/forge-code-entry.ts): App Review rejected 1.0
  // on 2026-11-06 for a code that unlocks the paid features outside In-App Purchase.
  const promoCodeApplies =
    forgeCodeEntryIsAllowed() &&
    ((role === "coach" && !joiningStaff) || (role === "athlete" && !coachCode.trim()));

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!termsSigned) return;
    if (role === "coach" && joiningStaff && !staffInviteCode.trim()) {
      setFormError(t("Enter the staff invite code your head coach gave you."));
      return;
    }
    if (role === "coach" && !joiningStaff && !expectedAthletesValid) {
      setFormError(
        t("Tell us roughly how many athletes you'll have: a whole number between {min} and {max}. You can change it any time.", {
          min: MIN_EXPECTED_ATHLETES,
          max: MAX_EXPECTED_ATHLETES,
        }),
      );
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      setFormError(t("Enter both your first name and your last name."));
      return;
    }
    setFormError("");
    isFreeAgentAttemptRef.current = role === "athlete" && !coachCode.trim();
    signupMutation.mutate({
      inviteCode: availability.inviteCode || undefined,
      name,
      email,
      password,
      role,
      coachCode: role === "athlete" ? coachCode || undefined : undefined,
      staffInviteCode:
        role === "coach" && joiningStaff ? staffInviteCode.trim().toUpperCase() : undefined,
      staffKind:
        role === "coach" && joiningStaff ? (joiningAsTrainer ? "athletic_trainer" : "coach") : undefined,
      dateOfBirth,
      guardianEmail: isMinorAthlete ? guardianEmail.trim() || undefined : undefined,
      sport: role === "athlete" ? sport : undefined,
      position: role === "athlete" ? position.trim() : undefined,
      heightIn: role === "athlete" && heightIn ? Number(heightIn) : undefined,
      bodyWeightLbs: role === "athlete" && bodyWeightLbs ? Number(bodyWeightLbs) : undefined,
      expectedAthletes: role === "coach" && !joiningStaff ? expectedAthletesNum : undefined,
      agreedToTerms: true,
      termsInitials: termsInitials.trim().toUpperCase(),
      researchDataConsent: researchConsent,
      // A COACH's code is redeemed with the signup, as before (it moves the program's trial).
      // A FREE AGENT's is NOT: Scott, 2026-11-13, "We need the credit card info still, but you
      // get 30 days free." So it is carried to the plans screen that follows signup, where the
      // receipt shows nothing due today and the card checkout applies it.
      promoCode:
        promoCodeApplies && role === "coach" && promoCode.trim() ? promoCode.trim().toUpperCase() : undefined,
    });
  }

  return (
    <div
      className="brand-photo flex min-h-screen items-center justify-center bg-background px-4 py-10"
      style={{
        paddingTop: "max(env(safe-area-inset-top), 2.5rem)",
        paddingBottom: "max(env(safe-area-inset-bottom), 2.5rem)",
        ...brandingStyle,
      }}
    >
      <div className="w-full max-w-md">
        <div className="mb-2 flex justify-end">
          <LanguageFlipButton />
        </div>
        <div className="mb-8 flex flex-col items-center gap-3">
          {/* A program's wide wordmark stands in for its logo and name, as on its login page. */}
          {inviteBranding?.brandExtras?.wordmarkUrl ? (
            <img
              src={resolveApiUrl(inviteBranding.brandExtras.wordmarkUrl)}
              alt={inviteBranding.brandTeamName || t("Team")}
              className="h-16 max-w-[18rem] object-contain"
            />
          ) : (
            <>
              {inviteBranding?.brandLogoUrl ? (
                <img
                  src={resolveApiUrl(inviteBranding.brandLogoUrl)}
                  alt={inviteBranding.brandTeamName || t("Team logo")}
                  className="h-14 w-14 rounded-xl object-contain"
                />
              ) : (
                <ForgeMark className="h-14 w-14 rounded-xl" />
              )}
              <h1 className="font-display text-4xl font-extrabold uppercase tracking-wider">
                {inviteBranding?.brandTeamName || "Forge"}
              </h1>
            </>
          )}
          {inviteBranding?.brandTeamName ? (
            <p className="text-sm text-muted-foreground">{t("You're joining {team}", { team: inviteBranding.brandTeamName })}</p>
          ) : inviteBranding?.brandLogoUrl ? (
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {POWERED_BY_FORGE_LABEL}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{t("Coach. Program. Perform.")}</p>
          )}
        </div>

        {availability.canSignUp === false ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-primary" /> {t("Coming soon")}
              </CardTitle>
              <CardDescription>
                {t("Forge isn't open for sign-ups yet. Have a look around; the whole site is here. If you were given an invite code, enter it to create your account.")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  availability.setInviteCode(inviteDraft);
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="invite-code">{t("Invite code")}</Label>
                  <Input
                    id="invite-code"
                    autoCapitalize="characters"
                    autoComplete="off"
                    value={inviteDraft}
                    onChange={(e) => setInviteDraft(e.target.value)}
                    placeholder={t("Enter your invite code")}
                  />
                </div>
                {availability.inviteRejected && (
                  <p className="text-sm text-destructive">{t("That code didn't open the door. Check it and try again.")}</p>
                )}
                <Button type="submit" className="w-full" disabled={!inviteDraft.trim()}>
                  {t("Continue")}
                </Button>
                <p className="text-center text-sm text-muted-foreground">
                  {t("Already have an account?")}{" "}
                  <Link href="/login" className="font-semibold text-primary hover:underline">
                    {t("Log in")}
                  </Link>
                </p>
              </form>
              <div className="mt-6 border-t pt-5">
                <EmailListSignup source="signup" />
              </div>
            </CardContent>
          </Card>
        ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("Create Account")}</CardTitle>
            <CardDescription>{t("Choose your role to get started.")}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="mb-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setRole("coach")}
                className={cn(
                  "flex flex-col items-center gap-2 rounded-md border p-4 text-sm font-semibold transition-colors",
                  role === "coach"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:bg-surface-elevated",
                )}
              >
                <ClipboardList className="h-6 w-6" />
                {t("Coach")}
              </button>
              <button
                type="button"
                onClick={() => setRole("athlete")}
                className={cn(
                  "flex flex-col items-center gap-2 rounded-md border p-4 text-sm font-semibold transition-colors",
                  role === "athlete"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:bg-surface-elevated",
                )}
              >
                <Dumbbell className="h-6 w-6" />
                {t("Athlete")}
              </button>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="firstName">{t("First name")}</Label>
                  <Input
                    id="firstName"
                    autoComplete="given-name"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder={t("Jordan")}
                    data-testid="input-first-name"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lastName">{t("Last name")}</Label>
                  <Input
                    id="lastName"
                    autoComplete="family-name"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder={t("Smith")}
                    data-testid="input-last-name"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">{t("Email")}</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("you@example.com")}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">{t("Password")}</Label>
                <PasswordInput
                  id="password"
                  autoComplete="new-password"
                  required
                  minLength={PASSWORD_MIN_LENGTH}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("Pick something only you would type")}
                />
                <PasswordRequirements value={password} className="pt-0.5" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dateOfBirth">{t("Date of birth")}</Label>
                <Input
                  id="dateOfBirth"
                  type="date"
                  autoComplete="bday"
                  required
                  max={todayIso()}
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                />
                {role === "athlete" && (
                  <p className="text-xs text-muted-foreground">
                    {t("Under 18? We'll ask for a parent or guardian's email next, and they set up their own linked account before you can start training.")}
                  </p>
                )}
              </div>
              {role === "coach" && (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={joiningStaff}
                    onChange={(e) => setJoiningStaff(e.target.checked)}
                  />
                  <span>
                    {t("I'm joining a program that's already on Forge")}
                    <span className="block text-xs text-muted-foreground">
                      {t("Assistant coaches use the head coach's staff invite code. The plan stays with the head coach.")}
                    </span>
                  </span>
                </label>
              )}
              {role === "coach" && joiningStaff && (
                <div className="space-y-1.5">
                  <Label htmlFor="staffInviteCode">{t("Staff invite code")}</Label>
                  <Input
                    id="staffInviteCode"
                    autoCapitalize="characters"
                    value={staffInviteCode}
                    onChange={(e) => setStaffInviteCode(e.target.value.toUpperCase())}
                    placeholder={t("From your head coach")}
                  />
                  <label className="flex items-center gap-2 pt-1 text-sm">
                    <input
                      type="checkbox"
                      checked={joiningAsTrainer}
                      onChange={(e) => setJoiningAsTrainer(e.target.checked)}
                    />
                    {t("I'm the program's athletic trainer")}
                  </label>
                </div>
              )}
              {role === "coach" && !joiningStaff && (
                <div className="space-y-1.5">
                  <Label htmlFor="expectedAthletes">{t("How many athletes will you have?")}</Label>
                  <Input
                    id="expectedAthletes"
                    type="number"
                    inputMode="numeric"
                    required
                    step={1}
                    min={MIN_EXPECTED_ATHLETES}
                    max={MAX_EXPECTED_ATHLETES}
                    value={expectedAthletes}
                    onChange={(e) => setExpectedAthletes(e.target.value)}
                    placeholder="e.g. 34"
                  />
                  {/* The price of the coach plan is a WEB sentence: the plan is sold to programs on
                      the web and never through the App Store, so the native app states the band
                      and not the money (guideline 3.1.1). The headcount still sets the band. */}
                  {expectedBand && (
                    <p className="rounded-md bg-surface-elevated p-3 text-sm font-semibold">
                      {Capacitor.isNativePlatform()
                        ? expectedBand.label
                        : t("{count} athletes · {monthly}/month · {perAthlete} per athlete", {
                            count: expectedAthletesNum,
                            monthly: formatCents(coachMonthlyCents(expectedAthletesNum)),
                            perAthlete: formatCents(ORG_PER_ATHLETE_CENTS),
                          })}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {t("Just a starting point. You can change it any time.")}
                  </p>
                </div>
              )}
              {isMinorAthlete && (
                <div className="space-y-1.5">
                  <Label htmlFor="guardianEmail">{t("Parent/guardian email")}</Label>
                  <Input
                    id="guardianEmail"
                    type="email"
                    autoComplete="email"
                    required
                    value={guardianEmail}
                    onChange={(e) => setGuardianEmail(e.target.value)}
                    placeholder={t("parent@example.com")}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("Required under 18, so we'll email them to set up a linked account before a coach can assign you anything.")}
                  </p>
                </div>
              )}
              {role === "athlete" && (
                <div className="space-y-1.5">
                  <Label htmlFor="sport">{t("Sport")}</Label>
                  <Select value={sport} onValueChange={setSport}>
                    <SelectTrigger id="sport">
                      <SelectValue placeholder={t("Select your sport")} />
                    </SelectTrigger>
                    <SelectContent>
                      {SPORTS.map((s) => (
                        <SelectItem key={s} value={s}>
                          {t.term("sport", s)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {role === "athlete" && (
                <div className="space-y-1.5">
                  <Label htmlFor="position">{t("Position")}</Label>
                  <Input
                    id="position"
                    required
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    placeholder={t("e.g. Linebacker")}
                  />
                </div>
              )}
              {role === "athlete" && (
                <div className="grid grid-cols-2 gap-3">
                  <HeightInput id="heightIn" value={heightIn} onChange={setHeightIn} required />
                  <div className="space-y-1.5">
                    <Label htmlFor="bodyWeightLbs">{t("Weight (lbs)")}</Label>
                    <Input
                      id="bodyWeightLbs"
                      type="number"
                      inputMode="decimal"
                      required
                      min={1}
                      max={1500}
                      value={bodyWeightLbs}
                      onChange={(e) => setBodyWeightLbs(e.target.value)}
                      placeholder="e.g. 165"
                    />
                  </div>
                  <p className="col-span-2 text-xs text-muted-foreground">
                    {t("Required for camera tracking. Your height is how the app converts what it sees into real distances and speeds.")}
                  </p>
                </div>
              )}
              {role === "athlete" && (
                <div className="space-y-1.5">
                  <Label htmlFor="coachCode">{t("Invite code (optional)")}</Label>
                  <Input
                    id="coachCode"
                    value={coachCode}
                    onChange={(e) => setCoachCode(e.target.value.toUpperCase())}
                    placeholder="e.g. F3G7K2"
                  />
                  <p className="text-xs text-muted-foreground">
                    {prefilledCode
                      ? t("Filled in from your invite link/QR code.")
                      : t("Ask your coach for their code (or a team code) to join now, or add it later.")}
                  </p>
                </div>
              )}
              {promoCodeApplies && (
                <div className="space-y-1.5">
                  <Label htmlFor="promoCode">{t("Promo code (optional)")}</Label>
                  <Input
                    id="promoCode"
                    autoCapitalize="characters"
                    autoComplete="off"
                    maxLength={30}
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder={t("Have a code?")}
                    className="font-mono uppercase"
                    data-testid="signup-promo-code"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("Free time on a code counts from the day you sign up. You can also enter it later from your billing page.")}
                  </p>
                </div>
              )}
              <div className="space-y-2">
                <Label>{t("Terms")}</Label>
                <div
                  ref={termsReader.ref}
                  onScroll={termsReader.onScroll}
                  className="max-h-64 overflow-y-auto whitespace-pre-line rounded-md border border-border bg-surface p-3 text-xs text-muted-foreground"
                  data-testid="signup-terms-text"
                >
                  {agreementFailed ? (
                    <ReadFailed
                      what={t("the terms")}
                      onRetry={() => void refetchAgreement()}
                      className="flex flex-col items-start gap-2"
                    />
                  ) : (
                    (agreement?.content ?? t("Loading…"))
                  )}
                </div>
                {!termsReader.reachedEnd && <ScrollToEndHint />}
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox
                    checked={agreedToTerms}
                    disabled={agreementFailed || !termsReader.reachedEnd}
                    onCheckedChange={(c) => setAgreedToTerms(c === true)}
                    className="mt-0.5"
                  />
                  {t("I've read and agree to the terms above.")}
                </label>
                <InitialsField
                  id="signup-terms-initials"
                  value={termsInitials}
                  onChange={setTermsInitials}
                  disabled={agreementFailed || !termsReader.reachedEnd}
                  label={t("Type your initials to sign the terms")}
                />
              </div>

              {/* Separate from the terms box above, deliberately. Bundling
                  the two would make research use a condition of having an
                  account, which is exactly what the consent text promises it
                  is not. A minor sees an explanation instead of a checkbox:
                  a sixteen-year-old ticking a box is not a guardian's
                  decision, and the server ignores it for a minor anyway. */}
              {/* Athletes only: storage.setResearchDataConsent updates only role="athlete" rows, so
                  a coach ticking this was silently dropped with a 201. A coach has no training data
                  of their own in the research store; the question is meaningless for them. */}
              {role === "athlete" && (
              <div className="space-y-2 rounded-md border border-border p-3">
                <Label className="text-sm">{t("Research (optional)")}</Label>
                {isMinorAthlete ? (
                  <p className="text-xs text-muted-foreground">
                    {t("Forge is sometimes asked to share group statistics with researchers studying training and injury. Because you're under 18, a parent or guardian decides this, not you. Nothing is shared unless they say yes, and your training works exactly the same either way.")}
                  </p>
                ) : (
                  <>
                    <label className="flex items-start gap-2 text-sm">
                      <Checkbox
                        checked={researchConsent}
                        onCheckedChange={(c) => setResearchConsent(c === true)}
                        className="mt-0.5"
                      />
                      {t("My training data may be used, in group form only, for research on training and injury.")}
                    </label>
                    <p className="text-xs text-muted-foreground">
                      {t("Group numbers only, and never any group smaller than ten people. Your name, email, birthday, team, coach, videos and anything you type are never shared, and nothing shared can be traced back to you. This is optional: saying no changes nothing about your training or what you pay, and you can change your mind at any time.")}
                    </p>
                  </>
                )}
              </div>
              )}
              {formError && (
                <p className="text-sm font-medium text-destructive">{formError}</p>
              )}
              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={
                  signupMutation.isPending ||
                  !termsSigned ||
                  !passwordIsAcceptable(password) ||
                  (isMinorAthlete && !guardianEmail.trim()) ||
                  (role === "athlete" && (!sport || !position.trim())) ||
                  (role === "athlete" && (!heightIn.trim() || !bodyWeightLbs.trim())) ||
                  (role === "coach" && !joiningStaff && !expectedAthletesValid)
                }
              >
                {signupMutation.isPending ? t("Creating account…") : t("Create Account")}
              </Button>
            </form>
            <p className="mt-5 text-center text-sm text-muted-foreground">
              {t("Already have an account?")}{" "}
              <Link href="/login" className="font-semibold text-primary hover:underline">
                {t("Log in")}
              </Link>
            </p>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              <Link href="/pricing" className="font-semibold text-primary hover:underline">
                {t("View pricing")}
              </Link>
            </p>
          </CardContent>
        </Card>
        )}
      </div>
    </div>
  );
}

/** Shown once, right after a self-serve athlete signup with no coach's
 * invite code -- explains Free Agent status before they ever hit a 402 on
 * an AI feature that assumes they already know why. Not dismissable except
 * via the button: there's nothing else on screen underneath it to interact
 * with, so an accidental outside-click closing it would just be confusing. */
function FreeAgentWelcomeDialog({ onContinue, covered = false }: { onContinue: () => void; covered?: boolean }) {
  const t = useT();
  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent hideClose onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Badge className="gap-1.5 bg-primary/15 text-primary hover:bg-primary/15">
              <Sparkles className="h-3.5 w-3.5" />
              {t("Free Agent")}
            </Badge>
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          {covered && (
            <p className="rounded-md border border-primary/40 p-3 font-semibold" data-testid="welcome-covered-by-forge">
              {t("Your account is covered by Forge. You do not need to pick a plan or pay.")}
            </p>
          )}
          <p className="text-muted-foreground">
            {t(
              "You signed up without a coach's invite code, so you're training as a Free Agent, which just means no coach is on your account yet. You can join one anytime from your dashboard and nothing you build here goes away when you do.",
            )}
          </p>
          <div className="space-y-2 rounded-md border border-border p-3">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <Check className="h-3.5 w-3.5 text-primary" />
              {t("On every plan")}
            </p>
            <p className="text-muted-foreground">
              {t("Build your own programs by hand, duplicate a Forge template, log workouts, track progress, and ask the exercise substitution agent to swap out anything that doesn't work for you.")}
            </p>
          </div>
          <div className="space-y-2 rounded-md border border-border p-3">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <Lock className="h-3.5 w-3.5" />
              {t("On the AI plans")}
            </p>
            <p className="text-muted-foreground">
              {t("Conversational AI program building, an AI form-check review of your lifts, and the AI chat coach.")}{covered ? "" : ` ${t("You choose your plan on the next screen.")}`}
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={onContinue} className="w-full">
            {t("Let's Go")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
