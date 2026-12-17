/** THE FAQ ON THE HOME PAGE, and the FAQPage schema behind it (2026-12-16, the SEO pass).
 *
 * Same rule as shared/high-schools-faq.ts: the page renders this list and the JSON-LD is built
 * from the same list, so the markup can never claim a question the page does not show. Every
 * price is read from the constants that charge it. Every answer is something the code does today:
 *   - pricing: ORG_PER_ATHLETE_CENTS and FREE_AGENT_TIERS; "coaches start free" is the hero's own
 *     line (a coach account costs nothing; the roster is what is billed).
 *   - hardware: the app runs on the phone and in a browser; filming uses the phone's camera.
 *   - the AI builder: the coach describes the goal, it drafts from the coach's exercise library,
 *     and the coach keeps chatting in the builder (landing.tsx's own section). Coaches need a live
 *     plan for the AI tools (requireActiveCoachPlan), athletes on their own the AI Coach plan.
 *   - CARA: storage.ts's CARA block. Opt in with a weekly cap in minutes; the training timer
 *     starts with the day's check-in or first set, a set keeps it open, "still working out?" at 5
 *     idle minutes, closed at the last set after 20; meetings, film, travel logged by the coach;
 *     at risk from 80% of the cap; CSV and PDF report.
 *   - iPhone: on the App Store since 2026-11-13; Android is not released.
 * No answer says "accurate", "compliant" or "certified" (seo-head.test.ts refuses a measurement
 * claim in structured data, and compliance is a conclusion for the school, not for this page). */
import { ORG_PER_ATHLETE_CENTS, formatCents } from "./billing-tiers";
import { FREE_AGENT_TIERS } from "./free-agent-tiers";

export type FaqEntry = { question: string; answer: string };

const money = formatCents;

export const HOME_FAQ: FaqEntry[] = [
  {
    question: "How much does Forge cost?",
    answer: `A coach account is free. A school or club program pays ${money(ORG_PER_ATHLETE_CENTS)} per athlete per month for the athletes on its roster, with no account fee and no minimum. Athletes training on their own pick a plan: Basic at ${money(FREE_AGENT_TIERS.basic.monthlyPriceCents)}, AI Coach at ${money(FREE_AGENT_TIERS.ai_coach.monthlyPriceCents)} or AI Coach + Video at ${money(FREE_AGENT_TIERS.ai_coach_video.monthlyPriceCents)} a month.`,
  },
  {
    question: "Do I need any hardware?",
    answer: "No. Forge runs on the iPhone and in a web browser, and filming a set uses the phone's own camera. There is no sensor, wearable or tablet to buy.",
  },
  {
    question: "How does the AI program builder work?",
    answer: "A coach describes what the team is training for and Forge's AI drafts the program: exercises from the coach's own library, sets, reps, supersets and rest. The coach keeps chatting with it inside the builder to change anything, then saves and assigns the program. The AI tools come with a coach's plan; an athlete training on their own gets them on the AI Coach plans.",
  },
  {
    question: "Does Forge track NCAA CARA hours?",
    answer: "Yes, for a coach who turns it on by setting the program's weekly cap. An athlete's training timer starts with the day's check-in or first logged set, each set keeps it open, and it closes when the workout is marked complete or at the last set after 20 idle minutes. Coaches add meetings, film review and travel by hand. The coach sees each athlete's weekly total against the cap, with anyone past 80% marked at risk, and can download the log as a CSV or PDF.",
  },
  {
    question: "Is there an iPhone app?",
    answer: "Yes. Forge is on the App Store for iPhone, and the same account works in a web browser. There is no Android app yet.",
  },
];

/** schema.org FAQPage for the home page, from the same list the page renders. */
export function homeFaqJsonLd() {
  return {
    "@type": "FAQPage",
    mainEntity: HOME_FAQ.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}
