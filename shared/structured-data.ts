/** JSON-LD for the public pages.
 *
 * Two things a search engine can use and nothing it cannot verify. The Organization is what puts
 * the name, logo and contact address in a knowledge panel; the SoftwareApplication is what lets a
 * result carry the platform and the price. Prices are READ from the tier constants -- a schema
 * that says $9.99 while the pricing page says $4.99 is a rich result that misleads, and it would
 * drift the first time somebody changed one and not the other.
 *
 * WHAT IS DELIBERATELY ABSENT. No aggregateRating or review: Forge has none, and an invented one
 * is a manual action from Google as well as a lie. sameAs names only profiles that exist
 * (shared/site-facts.ts: the App Store listing and Instagram, 2026-12-16). No claim about measurement
 * accuracy anywhere -- schema.org has no field for it and the honest statement lives in
 * shared/camera-accuracy-copy.ts, on the page, where a buyer reads it. The one FAQPage is on
 * /for-high-schools, emitted from the same list the page renders (shared/high-schools-faq.ts),
 * because a FAQPage without the visible questions is exactly the kind of markup Google
 * penalises. The home page and every sport page carry one the same way (2026-12-16): the sport
 * pages' questions are answered from the season programs (shared/sport-faq.ts).
 */
import { type PublicRoute } from "./public-routes";
import { ALL_SEO_ROUTES, PUBLIC_EXERCISES, PUBLIC_SPORT_FAQS, PUBLIC_SPORT_PAGES } from "./public-library-routes";
import { exercisePath, sportPath, type PublicFaqItem } from "./public-library";
import { FREE_AGENT_TIERS, FREE_AGENT_TIER_ORDER } from "./free-agent-tiers";
import { ORG_PER_ATHLETE_CENTS } from "./billing-tiers";
import { FORGE_LEGAL_ENTITY, FORGE_POSTAL_ADDRESS } from "./contact";
import { FORGE_APP_STORE_URL, FORGE_SAME_AS, SITE_SUPPORT_EMAIL } from "./site-facts";
import { MOVEMENTS } from "./movement-library";
import { highSchoolsFaqJsonLd } from "./high-schools-faq";
import { homeFaqJsonLd } from "./home-faq";

export const SITE_NAME = "Forge Performance Systems";
export const LOGO_PATH = "/icon-512.png";

function dollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function organizationJsonLd(origin: string) {
  const base = origin.replace(/\/$/, "");
  // "5145 North 7th Street, D-237, Phoenix, Arizona 85014" -- split on the commas rather than
  // restated, so the address here cannot disagree with the one on the legal documents.
  const [street, unit, locality, regionAndPostal] = FORGE_POSTAL_ADDRESS.split(",").map((s) => s.trim());
  const [region, postalCode] = regionAndPostal.split(/\s+(?=\d)/);
  return {
    "@type": "Organization",
    "@id": `${base}/#organization`,
    name: SITE_NAME,
    legalName: FORGE_LEGAL_ENTITY,
    url: `${base}/`,
    logo: `${base}${LOGO_PATH}`,
    // The site's address, not the one in the legal documents (shared/site-facts.ts says why).
    email: SITE_SUPPORT_EMAIL,
    contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: SITE_SUPPORT_EMAIL },
    sameAs: FORGE_SAME_AS,
    address: {
      "@type": "PostalAddress",
      streetAddress: `${street}, ${unit}`,
      addressLocality: locality,
      addressRegion: region,
      postalCode,
      addressCountry: "US",
    },
  };
}

/** The home page's screenshots (client/src/pages/landing.tsx). */
export const APP_SCREENSHOTS = [
  "/marketing/shot-dashboard.png",
  "/marketing/shot-program-builder.png",
  "/marketing/shot-analytics.png",
  "/marketing/shot-trophies.png",
  "/marketing/shot-nutrition.png",
];

/** What the app does, each line a feature the code has today. No measurement-accuracy claim. */
export const APP_FEATURES = [
  "AI program builder that drafts exercises, sets, reps, supersets and rest",
  "Roster, team and assistant-coach management",
  "Workout, nutrition and wellness check-in logging on the phone",
  "Acute:chronic workload ratio and risk flags from logged sets",
  "NCAA CARA countable-hours tracking with CSV and PDF reports",
  "Form-check video recorded with the phone camera",
  "Guardian consent for athletes under 18",
];

export function softwareApplicationJsonLd(origin: string) {
  const base = origin.replace(/\/$/, "");
  const offers = [
    ...FREE_AGENT_TIER_ORDER.map((id) => {
      const t = FREE_AGENT_TIERS[id];
      return {
        "@type": "Offer",
        name: `${t.label} (individual athlete)`,
        description: t.description,
        price: dollars(t.monthlyPriceCents),
        priceCurrency: "USD",
        // A monthly subscription, said as schema.org says it.
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: dollars(t.monthlyPriceCents),
          priceCurrency: "USD",
          billingDuration: 1,
          billingIncrement: 1,
          unitCode: "MON",
        },
      };
    }),
    {
      "@type": "Offer",
      name: "School or club program (per athlete)",
      description: `$${dollars(ORG_PER_ATHLETE_CENTS)} per athlete per month, for exactly the athletes on the roster.`,
      price: dollars(ORG_PER_ATHLETE_CENTS),
      priceCurrency: "USD",
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: dollars(ORG_PER_ATHLETE_CENTS),
        priceCurrency: "USD",
        referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitText: "athlete per month" },
      },
    },
  ];
  return {
    "@type": "SoftwareApplication",
    "@id": `${base}/#app`,
    name: SITE_NAME,
    url: `${base}/`,
    applicationCategory: "SportsApplication",
    applicationSubCategory: "Strength and conditioning coaching",
    operatingSystem: "iOS, Web",
    downloadUrl: FORGE_APP_STORE_URL,
    // The same five screenshots the home page shows, as the PNGs every reader can decode.
    screenshot: APP_SCREENSHOTS.map((s) => `${base}${s}`),
    featureList: APP_FEATURES,
    publisher: { "@id": `${base}/#organization` },
    offers,
  };
}

export function websiteJsonLd(origin: string) {
  const base = origin.replace(/\/$/, "");
  return {
    "@type": "WebSite",
    "@id": `${base}/#website`,
    name: SITE_NAME,
    url: `${base}/`,
    publisher: { "@id": `${base}/#organization` },
  };
}

function breadcrumbJsonLd(origin: string, route: PublicRoute) {
  const base = origin.replace(/\/$/, "");
  const segments = route.path.split("/").filter(Boolean);
  if (segments.length < 2) return null;
  const items = [{ name: "Home", path: "/" }];
  let acc = "";
  for (const seg of segments) {
    acc += `/${seg}`;
    const known = ALL_SEO_ROUTES.find((r) => r.path === acc);
    items.push({ name: known?.title ?? seg, path: acc });
  }
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: `${base}${it.path}`,
    })),
  };
}

export function faqPageJsonLd(items: PublicFaqItem[]) {
  return {
    "@type": "FAQPage",
    mainEntity: items.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}

/** The graph for one route. Organization, WebSite and the application on every page (they are
 * small, and Google reads the whole site for an entity, not one URL), a WebPage naming this
 * route, a breadcrumb for nested paths, and for a movement page an HowTo-free Article -- a
 * filming guide is not a recipe, and HowTo rich results were retired in 2023. */
export function jsonLdForRoute(origin: string, route: PublicRoute, imageAbsolute: string) {
  const base = origin.replace(/\/$/, "");
  const graph: Record<string, unknown>[] = [
    organizationJsonLd(origin),
    websiteJsonLd(origin),
    softwareApplicationJsonLd(origin),
    {
      "@type": "WebPage",
      "@id": `${base}${route.path}`,
      url: `${base}${route.path}`,
      name: route.title,
      description: route.description,
      isPartOf: { "@id": `${base}/#website` },
      // ImageObject, not a bare URL: schema.org ranges primaryImageOfPage on ImageObject ALONE,
      // and unlike image/logo/isPartOf the JSON-LD context does not declare it "@type": "@id", so a
      // string there expands to a literal and every validator reports a range violation on all 20
      // pages. Benign to Google (WebPage is not a rich-result type) and exactly the kind of
      // standing noise that hides a real error from the next person who pastes a URL in.
      primaryImageOfPage: { "@type": "ImageObject", url: imageAbsolute },
      inLanguage: "en",
    },
  ];
  const crumbs = breadcrumbJsonLd(origin, route);
  if (crumbs) graph.push(crumbs);
  const movement = MOVEMENTS.find((m) => `/movements/${m.slug}` === route.path);
  if (movement) {
    graph.push({
      "@type": "Article",
      headline: route.title,
      // Same range rule as primaryImageOfPage above: about ranges on Thing, and the context does
      // not coerce it, so a bare string is a Text literal where a node is required.
      about: { "@type": "Thing", name: movement.name },
      description: route.description,
      mainEntityOfPage: `${base}${route.path}`,
      publisher: { "@id": `${base}/#organization` },
      image: imageAbsolute,
      inLanguage: "en",
    });
  }
  // An exercise page is an article about one exercise, like a movement page (2026-12-16).
  const exercise = PUBLIC_EXERCISES.find((e) => exercisePath(e.slug) === route.path);
  if (exercise) {
    graph.push({
      "@type": "Article",
      headline: route.title,
      about: { "@type": "Thing", name: exercise.name },
      description: route.description,
      mainEntityOfPage: `${base}${route.path}`,
      publisher: { "@id": `${base}/#organization` },
      image: imageAbsolute,
      inLanguage: "en",
    });
  }
  // A sport page's questions, in the words the page shows (shared/sport-faq.ts).
  const sport = PUBLIC_SPORT_PAGES.find((s) => sportPath(s.slug) === route.path);
  const sportFaq = sport ? PUBLIC_SPORT_FAQS[sport.slug] : undefined;
  if (sportFaq && sportFaq.length > 0) graph.push(faqPageJsonLd(sportFaq));
  if (route.path === "/for-high-schools") graph.push(highSchoolsFaqJsonLd());
  if (route.path === "/") graph.push(homeFaqJsonLd());
  return { "@context": "https://schema.org", "@graph": graph };
}
