import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { SignupCta, SignupLink } from "@/components/signup-cta";
import { EmailListSignup } from "@/components/email-list-signup";
import { ForgeMark } from "@/components/forge-mark";
import { Smartphone } from "lucide-react";
import { useT } from "@/i18n";
import { ABOUT_PATH, CARA_PATH, EXERCISE_INDEX_PATH, SPORT_INDEX_PATH } from "@shared/public-library";
import { SITE_SUPPORT_EMAIL } from "@shared/site-facts";

/** The nav and footer every public marketing page shares.
 *
 * Pulled out of landing.tsx when the audience and validation pages were added, rather than
 * copied into each: three hand-maintained copies of a nav is three places a new link gets added
 * to two of.
 *
 * THE FOOTER IS ALSO THE INTERNAL LINK GRAPH. A page nothing links to is a page a crawler
 * reaches only through the sitemap, and one that a visitor never discovers at all. The audience
 * and validation pages are listed here for that reason as much as for navigation -- they were
 * otherwise orphans the moment they shipped.
 */
// The same id the Smart App Banner is built from (vite.config.ts). Absent, no link is drawn:
// a link to a store page that does not exist is worse than none.
const APP_STORE_ID = String(import.meta.env.VITE_APP_STORE_ID ?? "").trim();
const APP_STORE_URL = /^\d{6,}$/.test(APP_STORE_ID) ? `https://apps.apple.com/app/id${APP_STORE_ID}` : null;

/** THE APP STORE BUTTON, DRAWN WHERE A VISITOR SEES IT FIRST (2026-11-21). The only link to the
 *  app used to sit in the footer, which most phone visitors never reach. Nothing is drawn when
 *  no App Store id is configured: a link to a store page that does not exist is worse than none.
 *  It is a plain button, not Apple's badge artwork, which has to come from Apple's own files. */
export function AppStoreButton({ className }: { className?: string }) {
  const t = useT();
  if (!APP_STORE_URL) return null;
  return (
    <a
      href={APP_STORE_URL}
      className={`inline-flex items-center justify-center gap-2 rounded-md border border-border bg-black px-5 py-2.5 text-sm font-semibold text-white hover:border-primary ${className ?? ""}`}
      data-testid="link-app-store-top"
    >
      <Smartphone className="h-4 w-4" />
      {t("Download on the App Store")}
    </a>
  );
}

export function MarketingNav() {
  const t = useT();
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 md:px-8">
        <Link href="/" className="flex items-center gap-2">
          <ForgeMark className="h-8 w-8 rounded-md" />
          <span className="font-display text-xl font-extrabold uppercase tracking-wider">Forge</span>
        </Link>
        <div className="flex items-center gap-1 md:gap-2">
          <Link href="/for-high-schools" className="hidden md:block">
            <Button variant="ghost" size="sm">{t("For Schools")}</Button>
          </Link>
          <Link href="/for-athletes" className="hidden md:block">
            <Button variant="ghost" size="sm">{t("For Athletes")}</Button>
          </Link>
          <Link href="/pricing" className="hidden sm:block">
            <Button variant="ghost" size="sm">{t("Pricing")}</Button>
          </Link>
          <Link href="/login">
            <Button variant="ghost">{t("Log In")}</Button>
          </Link>
          <SignupCta>{t("Get Started")}</SignupCta>
        </div>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  const t = useT();
  return (
    <footer className="border-t border-border px-4 py-10 md:px-8 print:hidden">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 text-sm text-muted-foreground">
        <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="flex items-center gap-2">
            <ForgeMark className="h-6 w-6 rounded" />
            <span className="font-display font-bold uppercase tracking-wide text-foreground">
              Forge
            </span>
            {/* A middot, not "--": this footer renders on nine public routes and two hyphens
                beside the wordmark read as a typo. The codebase already uses this separator in
                159 places. */}
            <span>{t("· Coach. Program. Perform.")}</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/for-high-schools" className="hover:text-foreground">{t("For Schools")}</Link>
            <Link href="/for-athletes" className="hover:text-foreground">{t("For Athletes")}</Link>
            <Link href="/pricing" className="hover:text-foreground">{t("Pricing")}</Link>
            <Link href="/camera-validation" className="hover:text-foreground">{t("Camera accuracy")}</Link>
            <Link href="/movements" className="hover:text-foreground">{t("Movements")}</Link>
            <Link href={EXERCISE_INDEX_PATH} className="hover:text-foreground">{t("Exercises")}</Link>
            <Link href={SPORT_INDEX_PATH} className="hover:text-foreground">{t("Programs by sport")}</Link>
            <Link href={CARA_PATH} className="hover:text-foreground">{t("CARA tracking")}</Link>
            <Link href="/in-season-template" className="hover:text-foreground">{t("Free template")}</Link>
            <Link href={ABOUT_PATH} className="hover:text-foreground">{t("About")}</Link>
          </div>
        </div>
        <div className="flex flex-col items-center gap-2 border-t border-border pt-6 sm:flex-row sm:justify-between">
          {/* Forge is live (App Store, 2026-11-13), so this is news, not a launch list. */}
          <span className="text-foreground">{t("Get Forge news and offers")}</span>
          <EmailListSignup source="footer" compact className="w-full max-w-sm" />
        </div>
        {APP_STORE_URL && (
          <div className="flex flex-col items-center gap-2 border-t border-border pt-6 sm:flex-row sm:justify-between">
            <span className="text-foreground">{t("Forge is on the App Store")}</span>
            <a
              href={APP_STORE_URL}
              className="rounded-md border border-border px-4 py-2 font-semibold text-foreground hover:border-primary"
              data-testid="link-app-store"
            >
              {t("Get the iPhone app")}
            </a>
          </div>
        )}
        <div className="flex flex-col items-center justify-between gap-4 border-t border-border pt-6 sm:flex-row">
          <span>
            &copy; {new Date().getFullYear()} Forge Performance Systems LLC ·{" "}
            <a href={`mailto:${SITE_SUPPORT_EMAIL}`} className="hover:text-foreground">{SITE_SUPPORT_EMAIL}</a>
          </span>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/login" className="hover:text-foreground">{t("Log In")}</Link>
            <SignupLink className="hover:text-foreground">{t("Sign Up")}</SignupLink>
            <Link href="/admin/login" className="hover:text-foreground">{t("Admin")}</Link>
            <Link href="/terms" className="hover:text-foreground">{t("Terms")}</Link>
            <Link href="/privacy" className="hover:text-foreground">{t("Privacy")}</Link>
            <Link href="/legal" className="hover:text-foreground">{t("Legal")}</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

/** Wraps a marketing page in the shared chrome. */
export function MarketingShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen overflow-x-clip bg-background text-foreground">
      <MarketingNav />
      {children}
      <MarketingFooter />
    </div>
  );
}
