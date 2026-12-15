import { createContext, useContext, useEffect, type ReactNode } from "react";
import { App } from "@capacitor/app";
import { readLastSignedInUser, rememberSignedInUser } from "@/lib/last-signed-in-user";
import { useMutation, useQuery, useQueryClient, useIsRestoring } from "@tanstack/react-query";
import { hasSessionHint, rememberSessionState } from "@/lib/session-hint";
import { apiRequest, ApiError, getQueryFn, setNativeToken } from "@/lib/queryClient";
import { flushPendingLogs } from "@/lib/offline-queue";
import { toast } from "sonner";
import type { PublicUser } from "@shared/schema";
import { setQueueOwner } from "@/lib/queue-owner";

type SignupPayload = {
  email: string;
  password: string;
  name: string;
  role: "coach" | "athlete";
  coachCode?: string;
  /** The pilot invite code while public sign-up is closed; see use-signup-availability.ts. */
  inviteCode?: string;
  phone?: string;
  dateOfBirth: string;
  guardianEmail?: string;
  sport?: string;
  position?: string;
  heightIn?: number;
  bodyWeightLbs?: number;
  // Coach-only, required for a coach: how many athletes the school expects.
  // It picks the billing band at signup (see the signup page); athletes
  // never send it.
  expectedAthletes?: number;
  staffInviteCode?: string;
  /** With staffInviteCode: "coach" or "athletic_trainer" (shared/staff-kinds.ts). */
  staffKind?: "coach" | "athletic_trainer";
  agreedToTerms: true;
  // Typed to sign the terms (shared termsInitialsField).
  termsInitials: string;
  // Optional and unticked by default -- see the signup page's own comment
  // for why this is a separate box from the terms, and why the server
  // ignores it for a minor.
  researchDataConsent?: boolean;
  /** A launch or holiday code typed on the signup form; its free time counts from this signup
   *  (shared/promo-trial.ts). Checked server-side before the account exists. */
  promoCode?: string;
};

type LoginPayload = { email: string; password: string };
export type MfaPending = { mfaRequired: true; mfaToken: string };
export type DeviceApprovalPending = {
  deviceApprovalRequired: true;
  pollToken: string;
  emailHint: string;
  /** False when the approval email could not be sent; only an account with an authenticator
   *  app ever gets this far without it. Absent from an older server, which means sent. */
  emailSent?: boolean;
  /** This account has an authenticator app, so the step offers it beside the email. */
  authenticatorAvailable?: boolean;
};
type LoginResult = MfaPending | DeviceApprovalPending | (PublicUser & { nativeToken?: string });

type AuthContextValue = {
  user: PublicUser | null | undefined;
  isLoading: boolean;
  // True once the auth check has failed and exhausted its retries without
  // ever getting a real answer (network error, server unreachable) --
  // distinct from user === null, which means the server actively said "no
  // one is logged in." See AuthProvider's own comment on the query above.
  isError: boolean;
  /** True while the first auth check of a visit is in flight with nothing restored from the
   * persisted cache and no session hint in this browser -- see lib/session-hint.ts. The home
   * route reads it to draw the landing page instead of a spinner for that one round trip. */
  checkingFirstVisit: boolean;
  /** The error that failed check produced, so a caller can tell a rate limit (ApiError 429)
   * apart from an unreachable server. Undefined whenever isError is false. */
  error: unknown;
  loginMutation: ReturnType<typeof useLoginMutation>;
  mfaVerifyMutation: ReturnType<typeof useMfaVerifyMutation>;
  deviceApprovalCompleteMutation: ReturnType<typeof useDeviceApprovalCompleteMutation>;
  deviceAuthenticatorMutation: ReturnType<typeof useDeviceAuthenticatorMutation>;
  signupMutation: ReturnType<typeof useSignupMutation>;
  logoutMutation: ReturnType<typeof useLogoutMutation>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

// Shared by both a plain password-only login and the second step of an
// MFA login (useMfaVerifyMutation below) -- same session-established side
// effects either way, just reached via a different request.
function applyLoginSuccess(
  qc: ReturnType<typeof useQueryClient>,
  nativeToken: string | undefined,
  user: PublicUser,
  credentials: { email: string; password: string },
) {
  setNativeToken(nativeToken);
  qc.setQueryData(["/api/auth/me"], user);
  // A stalled session earlier in this browser/app may have left a workout
  // log queued locally instead of lost -- replay it now that there's a
  // fresh, confirmed-valid session to save it against, rather than waiting
  // on a full app reload or a network 'online' event that might never fire
  // again.
  flushPendingLogs();
}

function useLoginMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: LoginPayload) => {
      const res = await apiRequest("POST", "/api/auth/login", payload);
      return (await res.json()) as LoginResult;
    },
    onSuccess: (result, variables) => {
      // Password was right, but this account needs a second factor too --
      // the login page reads this off loginMutation.data to switch to the
      // code-entry step. Nothing about a session gets established yet.
      if ("mfaRequired" in result) {
        return;
      }
      // Password was right, but this device has never signed in to this
      // account -- the login page switches to the "check your email" step
      // and waits. Nothing about a session exists yet. See
      // server/trusted-devices.ts.
      if ("deviceApprovalRequired" in result) {
        return;
      }
      const { nativeToken, ...user } = result;
      applyLoginSuccess(qc, nativeToken, user, variables);
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Login failed");
    },
  });
}

// Claims the session once the email has approved this device. The answer
// is either a logged-in user or, for an account with an authenticator, the
// same mfaRequired hand-off the password step gives -- device first, then
// code, in that order on purpose.
function useDeviceApprovalCompleteMutation(clearSpentLoginAttempt: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { pollToken: string; email: string; password: string }) => {
      const res = await apiRequest("POST", "/api/auth/device-approval/complete", { pollToken: payload.pollToken });
      return (await res.json()) as MfaPending | (PublicUser & { nativeToken?: string });
    },
    onSuccess: (result, variables) => {
      // The authenticator still owes a code, and BOTH login pages read that
      // hand-off off this mutation's own data -- so the password step's answer
      // has to stay put, or the code step loses the state its Back button
      // resets. Cleared on the branch below, which is the one that ends the
      // attempt.
      if ("mfaRequired" in result) return;
      const { nativeToken, ...user } = result;
      applyLoginSuccess(qc, nativeToken, user, variables);
      // THE ATTEMPT IS SPENT, SO THE SCREEN THAT WAITS ON IT MUST STOP BEING
      // DRAWABLE. `devicePending` on both login pages is read off
      // loginMutation.data, which nothing used to clear -- so after a
      // successful claim that data still said deviceApprovalRequired for the
      // life of the page, and any later remount of the login page re-mounted
      // DeviceApprovalStep on an approval that had already been consumed. That
      // is half of the fifty-claim burst of 2026-10-29; the other half is the
      // per-mount guard, now keyed on the token in lib/device-approval-claim.ts.
      clearSpentLoginAttempt();
    },
    onError: (err: ApiError) => toast.error(err.message || "Couldn't finish signing in"),
  });
}

// The other way to approve a new device: a code from the account's authenticator app, typed
// on the waiting device itself, in place of the email (server/auth.ts,
// /api/auth/device-approval/authenticator). It ends the attempt exactly as a successful claim
// does -- a session, then the spent attempt cleared so the step stops being drawable -- and it
// never hands off to a further code step, because the code was just given.
function useDeviceAuthenticatorMutation(clearSpentLoginAttempt: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { pollToken: string; code: string; email: string; password: string }) => {
      const res = await apiRequest("POST", "/api/auth/device-approval/authenticator", {
        pollToken: payload.pollToken,
        code: payload.code,
      });
      return (await res.json()) as PublicUser & { nativeToken?: string };
    },
    onSuccess: ({ nativeToken, ...user }, variables) => {
      applyLoginSuccess(qc, nativeToken, user, variables);
      clearSpentLoginAttempt();
    },
    onError: (err: ApiError) => toast.error(err.message || "Invalid code"),
  });
}

function useMfaVerifyMutation() {
  const qc = useQueryClient();
  return useMutation({
    // email/password ride along purely for applyLoginSuccess's keychain
    // save below -- never sent to the server, which already knows who
    // this is from mfaToken.
    mutationFn: async (payload: { mfaToken: string; code: string; email: string; password: string }) => {
      const res = await apiRequest("POST", "/api/auth/mfa/verify-login", {
        mfaToken: payload.mfaToken,
        code: payload.code,
      });
      return (await res.json()) as PublicUser & { nativeToken?: string };
    },
    onSuccess: ({ nativeToken, ...user }, variables) => {
      applyLoginSuccess(qc, nativeToken, user, variables);
    },
    onError: (err: ApiError) => toast.error(err.message || "Invalid code"),
  });
}

function useSignupMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: SignupPayload) => {
      const res = await apiRequest("POST", "/api/auth/signup", payload);
      return (await res.json()) as PublicUser & {
        nativeToken?: string;
        promoTrialEndsAt?: string | null;
        promoCodeMessage?: string | null;
      };
    },
    onSuccess: ({ nativeToken, promoTrialEndsAt, promoCodeMessage, ...user }, variables) => {
      applyLoginSuccess(qc, nativeToken, user, variables);
      // The account was created either way; whether the code landed is said here, once,
      // rather than left for the billing page to imply.
      if (promoTrialEndsAt) {
        toast.success(promoCodeMessage ?? `Code applied: full access is free through ${new Date(promoTrialEndsAt).toLocaleDateString()}`);
      } else if (promoCodeMessage) {
        // A percent-off code on a brand-new account has nothing to discount yet; the sentence
        // says to type it at checkout, which is information rather than an error.
        toast.info(promoCodeMessage, { duration: 10000 });
      }
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Signup failed");
    },
  });
}

function useLogoutMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/auth/logout");
    },
    onSuccess: () => {
      setNativeToken(null);
      // Offline queues live in localStorage and outlive this logout. They
      // are deliberately NOT cleared -- that is somebody's unsynced workout
      // -- but nothing queued by this account may flush under the next one.
      // See queue-owner.ts.
      setQueueOwner(null);
      qc.setQueryData(["/api/auth/me"], null);
      qc.clear();
    },
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  // The one query in the app that wants a 401 treated as valid data --
  // "no one is logged in" -- rather than an error (see queryClient.ts).
  // Retries against the global default (retry: false) specifically because
  // this query runs right on app resume from background, exactly the
  // moment a mobile OS's network interface is most likely to still be
  // re-establishing itself -- a transient failure here used to look
  // identical to "not logged in" to every caller (both collapsed to a
  // falsy `user`), bouncing someone with a completely valid session back
  // to the login form over a one-off network blip. isError is exposed
  // below specifically so ProtectedRoute/HomeRedirect can tell "confirmed
  // logged out" (user === null) apart from "couldn't check" (isError, user
  // stays undefined) and stop short of a wrong redirect in the second case.
  const {
    data: user,
    isLoading: isFetching,
    isError,
    error,
    isPlaceholderData,
  } = useQuery<PublicUser | null>({
    queryKey: ["/api/auth/me"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    // The phone draws at once from who was signed in last time, while this check runs
    // (lib/last-signed-in-user.ts). Undefined on the web and whenever the token names nobody.
    placeholderData: () => readLastSignedInUser<PublicUser>(),
    retry: 3,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
  });
  // PersistQueryClientProvider (App.tsx) restores this query's last-known
  // value from localStorage asynchronously on every fresh page load --
  // useQuery's own isLoading only reflects whether ITS fetch has resolved,
  // not whether that restore has finished, so a hard reload/deep link
  // straight into a protected route had a real window where isLoading was
  // already false with user still undefined. ProtectedRoute saw that as
  // "confirmed logged out," redirected to /login, and login.tsx's own
  // already-logged-in redirect then bounced to the role's default home the
  // instant the real session data arrived a moment later -- losing
  // whatever nested route was actually being loaded. useIsRestoring folded
  // into isLoading closes that window.
  const isRestoring = useIsRestoring();
  const isLoading = isFetching || isRestoring;
  // The restore is done, it held nothing, and the network check is still out: the state a
  // first-time visitor is in for one round trip. HomeRedirect paints the landing page through
  // it instead of a spinner, unless the session hint says this browser has signed in before.
  const checkingFirstVisit = !isRestoring && isFetching && user === undefined && !hasSessionHint();

  const loginMutation = useLoginMutation();
  const mfaVerifyMutation = useMfaVerifyMutation();
  // reset is stable for the life of the mutation, so this is not a new callback per render.
  const deviceApprovalCompleteMutation = useDeviceApprovalCompleteMutation(loginMutation.reset);
  const deviceAuthenticatorMutation = useDeviceAuthenticatorMutation(loginMutation.reset);
  const signupMutation = useSignupMutation();
  const logoutMutation = useLogoutMutation();

  // Remember, for the next page load, whether this browser had a session: the home route
  // reads it to decide whether to paint the landing page while the next check is in flight
  // (see lib/session-hint.ts). Only a real answer moves it -- a failed check (isError) says
  // nothing about who is signed in and leaves the hint as it was.
  useEffect(() => {
    if (isLoading || isError || user === undefined) return;
    rememberSessionState(user !== null);
  }, [isLoading, isError, user]);

  // Only a real answer from the server is remembered, never the placeholder echoing itself.
  useEffect(() => {
    if (isPlaceholderData || isLoading || isError || user === undefined) return;
    rememberSignedInUser(user);
  }, [isPlaceholderData, isLoading, isError, user]);

  // Who the offline queues may flush for right now. Set from the resolved
  // session rather than at login, so it is also correct on a cold start with
  // an existing session -- which is exactly when the startup flush runs.
  // isError is left alone deliberately: a failed check is not a logout, and
  // clearing the owner there would strand a queue over one network blip.
  useEffect(() => {
    if (isLoading || isError) return;
    setQueueOwner(user?.id ?? null);
    // The startup flush runs before anybody is known to be signed in, so a take queued for this
    // account is sent here, the moment the account is known.
    if (user) void import("@/lib/skill-session-sync").then((m) => m.flushSkillSessions());
  }, [isLoading, isError, user]);

  // Report this device's own time zone, read straight off the OS via Intl.
  // The athlete does nothing and sees nothing: no prompt, no setting, no
  // permission. In the native app this runs inside the web view, so it is
  // the phone's zone with no plugin involved.
  //
  // The server has no other way to know it -- it runs in UTC, and inferring
  // a zone from the request IP would let a VPN or a road trip silently move
  // an athlete's training day. See users.timeZone's own comment in
  // shared/schema.ts for what depends on getting this right (streaks, most
  // visibly: without a zone, a US athlete's streak reads zero every evening
  // between UTC midnight and their own, then repairs itself overnight).
  //
  // Posts only when the device disagrees with what the server already has,
  // so this is one request per device per actual change and silent
  // thereafter.
  //
  // Fire-and-forget: a background correction should never keep an athlete
  // off their workout page. A failure retries by itself, because the next
  // check still finds the same mismatch.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const report = () => {
      const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
      // Read through the cache rather than closing over `user`, so the
      // resume listener below compares against the freshest known value
      // instead of whatever was current when this effect was created.
      const current = qc.getQueryData<PublicUser | null>(["/api/auth/me"])?.timeZone;
      if (!resolved || resolved === current) return;
      apiRequest("POST", "/api/me/time-zone", { timeZone: resolved })
        .then(() => {
          if (cancelled) return;
          // Patch the one field rather than refetching. Leaving the cache
          // stale would have every later mount re-post the same zone for
          // the rest of the session.
          qc.setQueryData(["/api/auth/me"], (prev: PublicUser | null | undefined) =>
            prev ? { ...prev, timeZone: resolved } : prev,
          );
        })
        .catch(() => {});
    };

    report();
    // Again whenever the app comes back to the foreground. An athlete who
    // flies somewhere gets their new zone the moment they next open the
    // app, rather than keeping the old one until something happens to force
    // a full reload -- which on a phone that never gets closed could be
    // weeks. Same resume-listener pattern the wellness card already uses.
    const resumeListener = App.addListener("resume", report);
    return () => {
      cancelled = true;
      resumeListener.then((l) => l.remove()).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isError,
        checkingFirstVisit,
        error,
        loginMutation,
        mfaVerifyMutation,
        deviceApprovalCompleteMutation,
        deviceAuthenticatorMutation,
        signupMutation,
        logoutMutation,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
