/** PROOF THAT ONLY SCOTT CAN SUPPLY: founder credentials and photo, coach testimonials, one real
 * result (2026-12-16, the SEO pass's trust step).
 *
 * Every slot starts empty and NOTHING HERE MAY BE INVENTED. A made-up testimonial or result is a
 * fabricated review on a public page (and a Google manual action); an empty slot is simply not
 * drawn. While a slot is empty the page draws a visible "[ADD PROOF]" box only in development
 * or with ?proof in the address (client/src/lib/proof-placeholders.ts), so Scott can see where
 * each item goes without the live site or a crawler ever showing an empty promise.
 *
 * To fill one: put the real words here (and the photo file in client/public/about/), push, done.
 */

export type Testimonial = {
  /** The coach's own words, exactly as they gave them, with their permission to publish. */
  quote: string;
  name: string;
  /** e.g. "Head strength coach" */
  role: string;
  /** e.g. "Lincoln High School, Phoenix" */
  organization: string;
};

export const SITE_PROOF: {
  founderCredentials: string | null;
  /** A path under client/public, e.g. "/about/scott-morrow.jpg". */
  founderPhoto: string | null;
  founderPhotoAlt: string | null;
  testimonials: Testimonial[];
  /** One real, checkable result, e.g. a team's numbers over a season, with permission. */
  result: string | null;
} = {
  founderCredentials: null,
  founderPhoto: null,
  founderPhotoAlt: null,
  testimonials: [],
  result: null,
};

export const PROOF_PLACEHOLDER = "[ADD PROOF]";

/** What each empty slot asks for, shown after PROOF_PLACEHOLDER. For Scott only, never translated. */
export const PROOF_SLOT_ASKS = {
  founderCredentials: "Founder's credentials (certifications, coaching background, years in the weight room).",
  founderPhoto: "Founder's photo (client/public/about/), with alt text.",
  testimonial: "Coach testimonial: their exact words, name, role and school, with permission.",
  result: "One real result a team got with Forge, with numbers and permission.",
} as const;
