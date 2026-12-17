/** FACTS THE PUBLIC SITE AND ITS STRUCTURED DATA STATE ABOUT FORGE, SPELLED ONCE.
 *
 * Added 2026-12-16 with the SEO pass. Each value is something that exists today and can be
 * checked, never a placeholder: a schema.org `sameAs` or `downloadUrl` that points nowhere is a
 * wrong fact about Forge sitting in Google's index.
 *
 * SITE_SUPPORT_EMAIL IS NOT FORGE_CONTACT_EMAIL (shared/contact.ts). That one is written into the
 * reviewed legal documents and the consent records snapshot it, so it does not move. This one is
 * the address the marketing pages and the Organization schema show. Scott chose it on 2026-12-16;
 * the mailbox has to exist and be read before anyone is sent to it.
 */

/** The App Store id. The same number the Smart App Banner carries (VITE_APP_STORE_ID on Render),
 * read off the live page on 2026-10-08. */
export const FORGE_APP_STORE_ID = "6801950011";
export const FORGE_APP_STORE_URL = `https://apps.apple.com/app/id${FORGE_APP_STORE_ID}`;

/** Forge's Instagram account, the one social profile it runs. */
export const FORGE_INSTAGRAM_URL = "https://www.instagram.com/forge_performancesystems/";

/** The address the public site and the Organization schema show. */
export const SITE_SUPPORT_EMAIL = "support@forgeperformancesystems.com";

/** Every profile `sameAs` names. Add a G2 or other listing here only once it exists. */
export const FORGE_SAME_AS: string[] = [FORGE_APP_STORE_URL, FORGE_INSTAGRAM_URL];

/** The founder, as the Institutional Service Agreement already names him
 * (INSTITUTIONAL_AGREEMENT_SIGNER_NAME / _TITLE defaults in server/institutional-agreement-routes.ts). */
export const FORGE_FOUNDER_NAME = "Scott Morrow";
export const FORGE_FOUNDER_TITLE = "Founder and CEO";

/** The home page's one-paragraph summary (client/src/pages/landing.tsx, "hero-summary"), word for
 * word, so llms.txt says what the page says. shared/seo-files.test.ts holds the two equal. */
export const FORGE_SUMMARY =
  "Forge Performance Systems is strength and conditioning software for coaches and athletes. A coach describes the training goal and Forge's AI drafts the full program: exercises, sets, reps, supersets and rest. Athletes log sets, meals and wellness check-ins on their phone, and the coach sees workload, compliance and injury-risk flags for the whole roster.";
