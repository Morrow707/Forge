import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Redirect, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { SignupLink } from "@/components/signup-cta";
import { Capacitor } from "@capacitor/core";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandedMark } from "@/components/branded-mark";
import { useRememberedBrand } from "@/lib/remembered-brand";
import { computeBrandingStyle, ensureBrandFontLoaded } from "@/lib/branding-style";
import { MfaLoginStep } from "@/components/mfa-login-step";
import { DeviceApprovalStep } from "@/components/device-approval-step";
import { isNativeLoginAvailable, presentNativeLogin } from "@/lib/native-auth";
import { homeRouteForRole } from "@shared/home-route-by-role";
import { useT } from "@/i18n";
import { LanguageFlipButton } from "@/components/language-flip-button";

export default function LoginPage() {
  const { user, isLoading, loginMutation, deviceApprovalCompleteMutation } = useAuth();
  const t = useT();
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // On iOS the SAME login screen is drawn in native code and shown instead of the form below.
  // Not a second screen and not a sheet over this one -- it is this screen, from the same colour
  // tokens and the same mark, presented full screen, because native text fields are the only
  // thing on current iOS that Apple Passwords will fill from and offer to save to. See
  // native-auth.ts for why the webview form cannot, whatever it is marked up as.
  //
  // Everywhere else -- the browser, Android -- this state is false from the first render and the
  // form below is the login screen, exactly as it was.
  const [nativeShowing, setNativeShowing] = useState(isNativeLoginAvailable);
  // Read inside the presenter so a re-present after a wrong password can prefill the address
  // that was just typed, without making the callback depend on the state and re-fire.
  const emailRef = useRef("");
  emailRef.current = email;

  // ONE TAP, NOT TWO. See the button below for why the tap has to be taken on
  // pointerup. Both paths land here, and this ref is what stops a touch that
  // WAS followed by a synthesised click from logging in twice.
  const lastSubmitAt = useRef(0);

  const present = useCallback(() => {
    presentNativeLogin(emailRef.current || undefined).then((outcome) => {
      // null is web/unavailable/native failure; dismissed is the athlete swiping it away. Both
      // mean the same thing here: fall back to the form, which still logs in.
      if (!outcome || outcome.action === "dismissed") {
        setNativeShowing(false);
        return;
      }
      if (outcome.action === "navigate") {
        // The links on it -- forgot password, sign up, admin -- are web routes.
        setNativeShowing(false);
        setLocation(outcome.path);
        return;
      }
      setEmail(outcome.username);
      setPassword(outcome.password);
      // Straight into the mutation the form's own submit uses. The native screen collects
      // credentials; it does not authenticate.
      loginMutation.mutate({ email: outcome.username, password: outcome.password });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loginMutation is stable per mount
  }, [setLocation]);

  useEffect(() => {
    if (!nativeShowing) return;
    present();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  // A rejected sign-in has to put the screen back, or the athlete is left looking at a status
  // line with no way to retype anything. isError flips back to false the moment mutate() runs
  // again, so this cannot loop.
  useEffect(() => {
    if (nativeShowing && loginMutation.isError) present();
  }, [nativeShowing, loginMutation.isError, present]);

  const brand = useRememberedBrand();
  // A login screen wearing a program's look is that school's door, so Forge's own admin entrance
  // is not drawn on it (Scott, 2026-11-19). /admin/login still works when typed.
  const wearsAProgramsBrand = Boolean(brand?.brandTeamName || brand?.brandLogoUrl || brand?.brandPrimaryColor);
  useEffect(() => ensureBrandFontLoaded(brand?.brandHeadingFont), [brand?.brandHeadingFont]);

  if (!isLoading && user) {
    return (
      // The same four-way decision App.tsx makes, read off the one shared record rather than
      // transcribed a second time -- see shared/home-route-by-role.ts for why two copies of it
      // was the defect rather than the duplication being merely untidy.
      <Redirect to={homeRouteForRole(user.role)} />
    );
  }

  function submitLogin() {
    const now = Date.now();
    if (now - lastSubmitAt.current < 700) return;
    lastSubmitAt.current = now;
    loginMutation.mutate({ email, password });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submitLogin();
  }

  // Two ways to reach the authenticator step: straight from the password on a
  // trusted device, or after the email has approved a new one. Device first,
  // then code -- see server/trusted-devices.ts.
  const mfaPending =
    loginMutation.data && "mfaRequired" in loginMutation.data
      ? loginMutation.data
      : deviceApprovalCompleteMutation.data && "mfaRequired" in deviceApprovalCompleteMutation.data
        ? deviceApprovalCompleteMutation.data
        : null;
  const devicePending =
    !mfaPending && loginMutation.data && "deviceApprovalRequired" in loginMutation.data ? loginMutation.data : null;

  return (
    <div
      className="brand-photo flex min-h-screen items-center justify-center bg-background px-4"
      style={{
        ...computeBrandingStyle(brand),
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <div className="w-full max-w-md">
        {/* Before sign-in the browser's language picks the screen; the flip is here too. */}
        <div className="mb-2 flex justify-end">
          <LanguageFlipButton />
        </div>
        <BrandedMark brand={brand} className="mb-8" tagline={t("Coach. Program. Perform.")} />

        {nativeShowing && !mfaPending && !devicePending ? (
          // What sits behind the native screen. It is presented full screen and cannot be swiped
          // away, so this is only ever seen for the instant between a sign-in attempt and the
          // screen coming back or the redirect firing -- but a half-drawn form flashing there is
          // exactly the thing that made the last attempt look broken.
          <p className="text-center text-sm text-muted-foreground">
            {loginMutation.isPending ? t("Logging in…") : t("Opening sign in…")}
          </p>
        ) : devicePending ? (
          <DeviceApprovalStep
            email={email}
            password={password}
            pollToken={devicePending.pollToken}
            emailHint={devicePending.emailHint}
            emailSent={devicePending.emailSent !== false}
            authenticatorAvailable={devicePending.authenticatorAvailable === true}
            onBack={() => {
              loginMutation.reset();
              deviceApprovalCompleteMutation.reset();
              if (nativeShowing) present();
            }}
          />
        ) : mfaPending ? (
          <MfaLoginStep
            email={email}
            password={password}
            mfaToken={mfaPending.mfaToken}
            onBack={() => {
              loginMutation.reset();
              // BOTH, because there are two ways to reach this step and only one of them
              // puts the hand-off on loginMutation. Arriving here after the email approved
              // a new device puts it on deviceApprovalCompleteMutation.data, so resetting
              // the password step alone left mfaPending truthy and Back did nothing.
              deviceApprovalCompleteMutation.reset();
              // On iOS the screen behind this one is the status line, not the form -- backing
              // out of the code step has to bring the native screen back or there is nothing
              // to type into.
              if (nativeShowing) present();
            }}
          />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>{t("Welcome back")}</CardTitle>
            </CardHeader>
            <CardContent>
              {/* noValidate: WKWebView's native HTML5 constraint-validation UI
                  (e.g. a type="email" field it considers malformed) can block
                  the submit event before handleSubmit's preventDefault ever
                  runs and surface its own ugly WebKit error text inline
                  instead of a popover -- same risk on every auth form here,
                  so submission is always handled entirely by JS/React state. */}
              <form onSubmit={handleSubmit} noValidate className="space-y-4">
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
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">{t("Password")}</Label>
                    <Link
                      href="/forgot-password"
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      {t("Forgot password?")}
                    </Link>
                  </div>
                  <PasswordInput
                    id="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                </div>
                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={loginMutation.isPending}
                  // ONE TAP, NOT TWO.
                  //
                  // With the keyboard up, the first tap here only dismissed it and the second
                  // one logged in. The sequence is: touching outside the focused field blurs
                  // it, the keyboard animates away, the web view resizes, the layout reflows
                  // upward -- and by the time the tap resolves into a click, this button is no
                  // longer under the finger. The tap was never lost; it landed on whatever
                  // moved into that spot.
                  //
                  // Two earlier attempts tried to stop the reflow and both failed on device:
                  // onMouseDown (WebKit synthesises mouse events AFTER the touch sequence has
                  // already blurred the field, so it fired too late to prevent anything) and
                  // preventDefault on pointerdown (build 510 -- still two taps, so whatever
                  // moves the layout in this WKWebView is not something pointerdown can cancel).
                  //
                  // So stop trying to keep the click: TAKE THE TAP ON POINTERUP instead. The
                  // finger is still on the button at pointerup -- the reflow happens between
                  // there and the click -- so this fires on the tap the athlete actually made,
                  // whatever the layout does afterwards. preventDefault suppresses the
                  // synthesised click, and submitLogin's 700ms guard covers the case where a
                  // browser sends it anyway. Mouse and keyboard still go through onSubmit.
                  onPointerUp={(e) => {
                    if (e.pointerType === "mouse") return;
                    e.preventDefault();
                    if (!loginMutation.isPending) submitLogin();
                  }}
                >
                  {loginMutation.isPending ? t("Logging in…") : t("Log In")}
                </Button>
              </form>
              <p className="mt-5 text-center text-sm text-muted-foreground">
                {t("Don't have an account?")}{" "}
                <SignupLink className="font-semibold text-primary hover:underline">{t("Sign up")}</SignupLink>
              </p>
              {!wearsAProgramsBrand && (
                <p className="mt-2 text-center text-sm text-muted-foreground">
                  {t("Are you an admin?")}{" "}
                  <Link href="/admin/login" className="font-semibold text-primary hover:underline">
                    {t("Log in here")}
                  </Link>
                </p>
              )}
              {/* A rack tablet has nobody signed in: this opens the station's code screen. */}
              <p className="mt-2 text-center text-sm text-muted-foreground">
                <Link href="/weight-room" className="font-semibold text-primary hover:underline">
                  {t("Weight Room Entrance")}
                </Link>
              </p>
              {/* The pricing page lists the coach plan, which is sold on the web and never in
                  the app, so the native app does not link to it (App Store guideline 3.1.1). */}
              {!Capacitor.isNativePlatform() && (
                <p className="mt-2 text-center text-sm text-muted-foreground">
                  <Link href="/pricing" className="font-semibold text-primary hover:underline">
                    {t("View pricing")}
                  </Link>
                </p>
              )}
            </CardContent>
          </Card>
        )}

      </div>
    </div>
  );
}
