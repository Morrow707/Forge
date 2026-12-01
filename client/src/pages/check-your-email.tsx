import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BrandedMark } from "@/components/branded-mark";
import { useRememberedBrand } from "@/lib/remembered-brand";
import { computeBrandingStyle } from "@/lib/branding-style";
import { MailCheck, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { useT } from "@/i18n";

/** How long the Resend button waits after a send, so a second tap is not a second email in the
 *  same minute (the server also limits resends to five an hour). */
export const RESEND_COOLDOWN_SECONDS = 60;
/** How often the screen asks whether the link was tapped somewhere else. One row, no joins. */
export const CONFIRMATION_RECHECK_MS = 5_000;
/** Digits in the confirmation code the email carries (storage.createEmailVerificationToken). */
export const CONFIRMATION_CODE_LENGTH = 6;
const ONE_SECOND_MS = 1_000;
/** Strips everything but digits: "12 34-56" becomes "123456", "abc" becomes "". */
const NOT_A_DIGIT = /\D/g;

/** THE "CHECK YOUR EMAIL" STEP (2026-12-01). A new account sees this and nothing else until the
 * address it typed is proven, because an athlete who mistyped his address at signup was let
 * straight into a dashboard under the wrong address and nobody found out until he asked why no
 * email came.
 *
 * IT LEAVES ON ITS OWN. The link is usually tapped in a mail app, often on another device, with
 * nothing to tell this screen. So it re-reads the account every few seconds and whenever the app
 * comes back to the front, and the moment emailVerified is true the route renders the page that
 * was asked for (the plans screen, for a new Free Agent).
 *
 * THE ADDRESS IS ON SCREEN, so a typo is visible, and it can be corrected here: the change sends a
 * new email to the corrected address on its own (PATCH /api/account/email). The 6-digit code in
 * the same email is the way in when a school's filter breaks the link. If the email never arrives
 * at all, an admin can mark the address confirmed on More -> Users. */
export default function CheckYourEmailPage() {
  const t = useT();
  const { user, logoutMutation } = useAuth();
  const qc = useQueryClient();
  const brand = useRememberedBrand();
  const [cooldown, setCooldown] = useState(0);
  const [code, setCode] = useState("");
  const [changing, setChanging] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    const recheck = () => qc.invalidateQueries({ queryKey: ["/api/auth/me"] });
    const timer = setInterval(recheck, CONFIRMATION_RECHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") recheck();
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", onVisible);
    const resume = Capacitor.isNativePlatform() ? CapacitorApp.addListener("resume", recheck) : null;
    const removeResume = async () => {
      try {
        await (await resume)?.remove();
      } catch {
        // The listener never attached; nothing to remove.
      }
    };
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", onVisible);
      void removeResume();
    };
  }, [qc]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), ONE_SECOND_MS);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const resend = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/auth/resend-verification");
    },
    onSuccess: () => {
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success(t("Sent. Check your inbox, and your junk or spam folder."));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't send that email")),
  });

  const confirmCode = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/auth/verify-email-code", { code });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/auth/me"] }),
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("That code didn't work")),
  });

  const changeEmail = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", "/api/account/email", { password, newEmail });
      return (await res.json()) as { email: string; confirmationSent?: boolean };
    },
    onSuccess: (data) => {
      setChanging(false);
      setNewEmail("");
      setPassword("");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      qc.invalidateQueries({ queryKey: ["/api/auth/me"] });
      toast.success(
        data.confirmationSent
          ? t("We sent a new link to {email}.", { email: data.email })
          : t("Address updated. Tap Resend email to get your link."),
      );
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't update email")),
  });

  let resendLabel = t("Resend email");
  if (cooldown > 0) resendLabel = t("Resend email ({seconds}s)", { seconds: cooldown });
  if (resend.isPending) resendLabel = t("Sending…");

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12" style={computeBrandingStyle(brand)}>
      <div className="w-full max-w-md space-y-6 text-center">
        <BrandedMark brand={brand} size="md" />
        <div className="space-y-3">
          <MailCheck className="mx-auto h-8 w-8 text-primary" />
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide">{t("Check your email")}</h1>
          <p className="text-sm text-muted-foreground">{t("We sent a link to")}</p>
          <p className="break-all text-base font-semibold" data-testid="check-email-address">
            {user?.email}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("Tap it to finish setting up Forge. It can take a minute, so check your junk or spam folder too. This screen moves on by itself once you've tapped the link.")}
          </p>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-surface p-5 text-left">
          <Label htmlFor="confirm-code">{t("Or type the 6-digit code from the email")}</Label>
          <div className="flex gap-2">
            <Input
              id="confirm-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={CONFIRMATION_CODE_LENGTH}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(NOT_A_DIGIT, "").slice(0, CONFIRMATION_CODE_LENGTH))}
              placeholder="123456"
              data-testid="check-email-code"
            />
            <Button
              type="button"
              disabled={code.length !== CONFIRMATION_CODE_LENGTH || confirmCode.isPending}
              onClick={() => confirmCode.mutate()}
              data-testid="check-email-confirm-code"
            >
              {confirmCode.isPending ? t("Checking…") : t("Confirm")}
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={resend.isPending || cooldown > 0}
            onClick={() => resend.mutate()}
            data-testid="check-email-resend"
          >
            {resendLabel}
          </Button>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-surface p-5 text-left">
          {!changing ? (
            <button
              type="button"
              className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
              onClick={() => setChanging(true)}
              data-testid="check-email-wrong-address"
            >
              {t("Wrong address? Change it")}
            </button>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                changeEmail.mutate();
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="check-email-new">{t("The right email address")}</Label>
                <Input
                  id="check-email-new"
                  type="email"
                  autoComplete="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  data-testid="check-email-new-address"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="check-email-password">{t("Your Forge password")}</Label>
                <Input
                  id="check-email-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  data-testid="check-email-password"
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1" disabled={!newEmail.trim() || !password || changeEmail.isPending}>
                  {changeEmail.isPending ? t("Sending…") : t("Send to this address")}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setChanging(false)}>
                  {t("Cancel")}
                </Button>
              </div>
            </form>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          {t("Still nothing after a few tries? Some school email systems hold mail from new senders. Ask your IT office to release it, or contact Forge support and we can confirm your address for you.")}
        </p>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => logoutMutation.mutate()}
          className="text-muted-foreground"
        >
          <LogOut className="h-3.5 w-3.5" />
          {t("Sign out")}
        </Button>
      </div>
    </div>
  );
}
