import { Link } from "wouter";
import { ArrowRight, Building2, Mail, ShieldCheck, UserRound } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { SignupCta } from "@/components/signup-cta";
import { usePageMeta } from "@/lib/page-meta";
import { useShowProofPlaceholders } from "@/lib/proof-placeholders";
import { ABOUT_PATH } from "@shared/public-library";
import { ABOUT_META } from "@shared/public-library-meta";
import { FORGE_LEGAL_ENTITY, FORGE_POSTAL_ADDRESS } from "@shared/contact";
import { FORGE_FOUNDER_NAME, FORGE_FOUNDER_TITLE, SITE_SUPPORT_EMAIL } from "@shared/site-facts";
import { PROOF_PLACEHOLDER, PROOF_SLOT_ASKS, SITE_PROOF } from "@shared/site-proof";
import { useT } from "@/i18n";

/** WHO BUILDS FORGE (2026-12-16, the SEO pass's trust step).
 *
 * Only facts the repo already states: the company and its address (shared/contact.ts), the founder
 * as the Service Agreement names him (shared/site-facts.ts), and two things about how Forge is
 * built that other pages already say in full (the guardian claim for minors, the camera's tested
 * movements). The founder's credentials and photo are Scott's to supply (shared/site-proof.ts);
 * until then they are not drawn, except as "[ADD PROOF]" boxes with ?proof in the address. */

function ProofBox({ what }: { what: string }) {
  return (
    <p className="mt-3 rounded-md border-2 border-dashed border-amber-500 bg-amber-500/10 p-3 text-sm font-semibold text-amber-600" data-testid="proof-placeholder">
      {PROOF_PLACEHOLDER} {what}
    </p>
  );
}

export default function AboutPage() {
  const t = useT();
  const showProof = useShowProofPlaceholders();
  usePageMeta({ ...ABOUT_META, path: ABOUT_PATH });
  return (
    <MarketingShell>
      <article className="px-4 pb-16 pt-14 md:px-8 md:pt-20">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-display text-4xl font-extrabold uppercase leading-tight tracking-wide md:text-5xl">
            {t("About Forge Performance Systems")}
          </h1>
          <p className="mt-6 text-lg text-muted-foreground">
            {t("Forge is strength and conditioning software for coaches and athletes: an AI program builder, training and nutrition logging on the phone, and roster tools built for teams with athletes under 18.")}
          </p>

          <section className="mt-10">
            <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide">
              <UserRound className="h-5 w-5 text-primary" />
              {t("The founder")}
            </h2>
            <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start">
              {SITE_PROOF.founderPhoto && (
                <img
                  src={SITE_PROOF.founderPhoto}
                  alt={SITE_PROOF.founderPhotoAlt ?? FORGE_FOUNDER_NAME}
                  width={160}
                  height={160}
                  className="h-40 w-40 rounded-xl object-cover"
                />
              )}
              <div>
                <p className="text-lg font-semibold text-foreground">{FORGE_FOUNDER_NAME}</p>
                <p className="text-muted-foreground">{t(FORGE_FOUNDER_TITLE)}</p>
                {SITE_PROOF.founderCredentials && <p className="mt-3 text-foreground">{SITE_PROOF.founderCredentials}</p>}
              </div>
            </div>
            {showProof && !SITE_PROOF.founderCredentials && <ProofBox what={PROOF_SLOT_ASKS.founderCredentials} />}
            {showProof && !SITE_PROOF.founderPhoto && <ProofBox what={PROOF_SLOT_ASKS.founderPhoto} />}
          </section>

          <section className="mt-10">
            <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide">
              <ShieldCheck className="h-5 w-5 text-primary" />
              {t("How Forge is built")}
            </h2>
            <ul className="mt-4 list-disc space-y-2 pl-6 text-muted-foreground">
              <li>
                {t("An athlete under 18 cannot train in Forge until a parent or guardian sets up their own linked account and agrees to the documents.")}{" "}
                <Link href="/for-high-schools" className="text-primary hover:underline">{t("For schools and clubs")}</Link>
              </li>
              <li>
                {t("Forge publishes which movements its camera has been checked on and which it has not.")}{" "}
                <Link href="/camera-validation" className="text-primary hover:underline">{t("What the camera has been tested on")}</Link>
              </li>
              <li>{t("The database and every uploaded video live on Render, in the United States. No data is sold or used for advertising.")}</li>
            </ul>
          </section>

          <section className="mt-10">
            <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide">
              <Building2 className="h-5 w-5 text-primary" />
              {t("The company")}
            </h2>
            <p className="mt-4 text-foreground">{FORGE_LEGAL_ENTITY}</p>
            <p className="text-muted-foreground">{FORGE_POSTAL_ADDRESS}</p>
            <p className="mt-3 flex items-center gap-2 text-foreground">
              <Mail className="h-4 w-4 text-primary" />
              <a href={`mailto:${SITE_SUPPORT_EMAIL}`} className="text-primary hover:underline">{SITE_SUPPORT_EMAIL}</a>
            </p>
          </section>

          <div className="mt-12">
            <SignupCta>
              {t("Get Started")}
              <ArrowRight className="h-4 w-4" />
            </SignupCta>
          </div>
        </div>
      </article>
    </MarketingShell>
  );
}
