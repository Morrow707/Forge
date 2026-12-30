import "dotenv/config";
import * as Sentry from "@sentry/node";

const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.-]+/g;

// Defense-in-depth on top of the dataCollection lockdown below -- that option controls
// structured request/DB context the SDK attaches automatically, but not what ends up INSIDE a
// thrown error's own message or a breadcrumb (e.g. an Error whose message happens to echo an
// athlete's or guardian's email, which several routes in this app do interpolate into error
// text). Redacts anything email-shaped out of every string field an event actually carries,
// and strips request cookies/body/headers again here too in case a future SDK upgrade changes
// what dataCollection's defaults capture -- this function is the one place that gets audited
// when "does Forge send PII to Sentry" comes up, so it shouldn't rely on a setting living only
// in the init() call below.
function scrubPii(event: Sentry.ErrorEvent, _hint: Sentry.EventHint): Sentry.ErrorEvent {
  if (event.message) event.message = event.message.replace(EMAIL_PATTERN, "[redacted-email]");
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = ex.value.replace(EMAIL_PATTERN, "[redacted-email]");
  }
  for (const crumb of event.breadcrumbs ?? []) {
    if (crumb.message) crumb.message = crumb.message.replace(EMAIL_PATTERN, "[redacted-email]");
  }
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.headers;
  }
  return event;
}

// Error reporting -- same "silently no-op until configured" pattern every
// other optional integration in this file follows (AI, email, push). Has
// to run this early (before express-async-errors and every other import
// below) so Sentry's own auto-instrumentation can hook modules like http
// and pg before anything else touches them. Deliberately no
// tracesSampleRate/profiling here -- error monitoring only, matching what
// was actually asked for; performance tracing is a separate Sentry
// product this app isn't opting into.
//
// dataCollection is deliberately locked all the way down, not left on the SDK's own defaults:
// Forge handles video and performance data on minors, and on this SDK version several
// dataCollection categories (cookies, HTTP headers, request/response bodies, DB query data,
// stack-frame local variables) default to ON independent of the older sendDefaultPii flag --
// an unconfigured Sentry.init({ dsn }) would already be sending far more than "error monitoring
// only" implies (a session cookie via httpHeaders, an athlete's info via a request body or a
// captured local variable). scrubPii above is the second, independent layer on top of this.
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },
    beforeSend: scrubPii,
  });
}

// Express 4's router never awaits (or attaches a .catch to) an async route
// handler's returned promise -- a rejection inside one (a dropped DB
// connection, any unguarded throw) becomes an unhandled promise rejection
// instead of ever reaching the error-handling middleware below. The
// visible symptom is a connection that just resets with no response body
// at all, which the client can't parse as JSON and falls back to a generic
// "X failed" toast with no real error message -- indistinguishable from a
// wrong password or a genuine validation failure even though the real
// cause was a server-side crash. This patches Express's router so every
// async handler's rejection is automatically forwarded to next(err), the
// same fix applied by hand to the login handler after it hit exactly this
// failure mode -- importing it here (before any route is registered)
// covers every route in the app, not just the ones that have already
// broken this way once. Side-effect-only import: it patches Express's
// prototype and has to run before app.get/post/etc. are ever called.
import "express-async-errors";
import express, { type Request, Response, NextFunction } from "express";
import helmet from "helmet";
import compression from "compression";
import { THEME_SCRIPT_SHA256 } from "./csp-inline-scripts";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { registerRoutes } from "./routes";
import { warnIfUploadsAreEphemeral, reportUploadsStorageHealth } from "./uploaded-files";
import { resumeInterruptedIngests } from "./resume-ingest";
import { setupVite, serveStatic, log } from "./vite";
import { startReflectionJob } from "./reflection-job";
import { assertFieldEncryptionConfigured } from "./field-encryption";
import { startDataRetentionJob } from "./data-retention-job";
import { startVideoRetentionJob } from "./video-retention-job";
import { startDatabaseSizeJob } from "./database-size-job";
import { startDeviceSyncJob } from "./device-sync-job";
import { startCalendarImportJob } from "./calendar-import-job";
import { startTrialEndingJob } from "./trial-ending-job";
import { startWeeklyRecapJob } from "./weekly-recap-job";
import { startParentWeeklySummaryJob } from "./parent-weekly-summary-job";
import { startSetTraceOffloadJob } from "./set-trace-offload-job";
import { startSetEntriesVacuumFull } from "./set-entries-vacuum-full";
import { startExerciseVideoApplyOnce } from "./exercise-video-apply-once";
import { startSkillVideoDryRunOnce } from "./skill-video-dry-run-once";
import { startFkDriftJob } from "./fk-drift-job";
import { startOrphanSetRowsCleanup } from "./orphan-set-rows-cleanup";
import { startResearchMirrorJob } from "./research-mirror-job";
import { startCohortNormsJob } from "./cohort-norms-job";
import { startCoachBandDriftJob } from "./coach-band-drift-job";
import { verifyStripeWebhook, handleStripeWebhookEvent } from "./billing";
import { verifyAppleNotification } from "./apple-iap";
import { decodeRtdnPush, rtdnPushAuthorized, verifyGooglePlayPurchase } from "./google-play-billing";
import { storage } from "./storage";
import { signMediaUrlsDeep } from "./media-url-signing";
import { verifyRequestOrigin } from "./csrf-protection";
import { mountFeatureUsageCounter } from "./feature-usage";
import { registerYouTubeEmbedRoute } from "./youtube-embed";
import { NATIVE_APP_ORIGINS } from "./native-app-origins";
import { pool } from "./db";
import { requestMemoScope } from "./request-cache";
import { redactForLog } from "./log-redaction";
import { recordSystemFailure } from "./system-events";

// Opt-in, per process, for the response-body logging further down. See the
// comment at its call site for why NODE_ENV is not enough on its own.
const LOG_RESPONSE_BODIES = process.env.LOG_RESPONSE_BODIES === "1";

const app = express();
// contentSecurityPolicy is report-only, not enforcing -- see its own
// directives below for why. crossOriginEmbedderPolicy stays off -- this
// app already serves cross-origin video/image sources (uploaded clips,
// external lesson video links) and registers its own service worker
// (client/src/sw.ts) for push + offline; a default-on COEP would need to
// be hand-tuned against every one of those before it's safe to enforce,
// which isn't something to guess at blind the way CSP's report-only mode
// lets you. crossOriginResourcePolicy is also off -- helmet's "same-origin"
// default is a separate browser-level block from CORS above, and WebKit
// (the native app's WKWebView) is known to enforce it independently, which
// would silently defeat the CORS allowlist above for exactly the requests
// it exists to permit. Everything else here (nosniff, frameguard, HSTS,
// referrer policy, etc.) is a pure hardening default with no behavior
// change for a same-origin request.
app.use(
  helmet({
    // Helmet's default is no-referrer, and YouTube's player refuses to play with no referring
    // page (its error 153), so every YouTube frame on the website failed (2026-12-30). This is
    // the browsers' own default: another site is told which site the visitor came from and never
    // the page.
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    contentSecurityPolicy: {
      reportOnly: true,
      directives: {
        // upgrade-insecure-requests is an active behavior (upgrade the
        // connection), not a restriction that can be violated -- browsers
        // correctly no-op it under a report-only policy and log a console
        // warning every single time, which is pure noise (confirmed by
        // actually loading the app: ~15 of these per page). Helmet's own
        // default directives include it; explicitly unset it here rather
        // than let it ride along doing nothing but spamming the console.
        upgradeInsecureRequests: null,
        // No third-party script host anywhere in client/src or index.html,
        // and ONE inline script: the four-line theme snippet in index.html
        // that adds the `light` class before the first paint. It is allowed
        // by its hash (server/csp-inline-scripts.ts), which admits exactly
        // those bytes. Before the hash, every page load by every visitor
        // reported a violation here and POSTed it to /api/csp-report.
        scriptSrc: ["'self'", THEME_SCRIPT_SHA256],
        // React's style={{...}} prop renders as a literal inline
        // style="..." attribute (41 call sites across the client) -- CSP's
        // style-src governs that the same as a <style> tag, and a
        // nonce-based rewrite isn't realistic to retrofit right now.
        // Inline styles can't execute script, so this is a much narrower
        // relaxation than script-src 'unsafe-inline' would be.
        styleSrc: ["'self'", "'unsafe-inline'"],
        // 'self' for /uploads (signed-URL gated, see media-url-signing.ts)
        // and the app's own bundled images; img.youtube.com for exercise/
        // skill video thumbnails (exercise-video.tsx); blob: for local
        // file previews (report-problem-dialog.tsx's screenshot preview);
        // data: for canvas-generated frames (photo-capture.ts,
        // video-frames.ts, video-watermark.ts).
        imgSrc: ["'self'", "https://img.youtube.com", "blob:", "data:"],
        // Uploaded form-check/skill videos -- same-origin only, nothing
        // external is ever assigned to a <video> element.
        mediaSrc: ["'self'"],
        // The only external frame this app ever embeds -- YouTube exercise/
        // skill demo videos (exercise-video.tsx, exercise-detail.tsx,
        // skill-detail.tsx all build youtube.com/embed/... URLs directly).
        // youtube-nocookie is the DEFAULT for the exercise/skill demo player
        // (exercise-video-player.tsx): it sets no tracking cookies until the
        // athlete presses play, which matters on a platform with
        // thirteen-year-olds on it. www.youtube.com stays for the lesson
        // reader and for the "Open on YouTube" fallback under a video whose
        // owner disabled embedding.
        // 'self' is Forge's own player page (server/youtube-embed.ts), which is what a YouTube
        // video is framed through since 2026-12-30.
        frameSrc: ["'self'", "https://www.youtube.com", "https://www.youtube-nocookie.com"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        // Where violation reports land -- see the /api/csp-report route
        // in routes.ts. Nothing is blocked yet (reportOnly above), so this
        // is purely collecting real-traffic signal on what the directives
        // above still need before it's safe to flip to enforcing.
        reportUri: ["/api/csp-report"],
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: false,
  }),
);
// No compression anywhere on this server until a 500k-profile stress test
// found /api/coach/roster serializing a 12.6MB uncompressed JSON response
// for one large-roster coach -- every response on the platform, this one
// most of all, was going out uncompressed. Default threshold (1kb) and
// filter (skips already-compressed types like video/image) are fine as-is;
// gzip on repetitive structured JSON like a roster list routinely gets
// 80-90%+ smaller.
app.use(compression());
// The web deployment is same-origin with itself, so it's never subject to
// CORS at all -- this exists purely for the native iOS/Android app, whose
// WKWebView/WebView serves the bundled UI from capacitor://localhost or
// https://localhost (Capacitor's own fixed default origins, never
// user-controlled) rather than this server's own origin, making every one
// of its API calls cross-origin. `credentials: true` is required to accept
// the session cookie those requests carry (see cookie.sameSite below,
// which is the other half of making that same cookie flow work
// cross-origin in the first place).
app.use(
  cors({
    origin: NATIVE_APP_ORIGINS,
    credentials: true,
  }),
);
// See csrf-protection.ts -- blocks a cross-site form/fetch from riding a
// logged-in user's session cookie into a state-changing request. Reuses
// the same native-app allowlist CORS does above.
app.use(verifyRequestOrigin(NATIVE_APP_ORIGINS));
// The usage counter goes in front of every route, the webhooks below included -- a route
// registered before it is never counted. See server/feature-usage.ts.
mountFeatureUsageCounter(app);
// The page a YouTube demo plays in (server/youtube-embed.ts). Before the routes and the static
// files, so the app shell never answers for it.
registerYouTubeEmbedRoute(app);
// Registered before registerRoutes(app) runs, so it's outside the general
// /api limiter mounted in routes.ts -- needs its own. Keyed by IP only (no
// session exists for a server-to-server webhook call); generous relative
// to anything Stripe's own retry behavior would ever produce, just a
// backstop against someone hammering this with forged payloads, each of
// which is cheap to reject (verifyStripeWebhook below) but not free.
const webhookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests. Please try again shortly." },
});

// Registered BEFORE express.json() below -- Stripe's webhook signature
// check needs the exact raw request bytes, which a JSON-parsed body no
// longer is by the time a route handler sees it. Framework only (see
// billing.ts's own comment): verifyStripeWebhook returns null whenever
// STRIPE_SECRET_KEY/STRIPE_WEBHOOK_SECRET aren't set, which is every
// environment today, so this 400s harmlessly if anything ever hits it.
app.post(
  "/api/billing/webhook",
  webhookLimiter,
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const event = verifyStripeWebhook(req.body, req.headers["stripe-signature"] as string | undefined);
    if (!event) return res.status(400).send("Invalid signature");
    await handleStripeWebhookEvent(event);
    res.json({ received: true });
  },
);

// Apple Server Notifications V2 -- the App Store's own equivalent of the
// Stripe webhook above, same raw-body-before-express.json() requirement
// (verifyAppleNotification needs the exact signedPayload string, a JWS).
// Nothing is registered as this app's Server Notifications URL in App Store
// Connect yet, so nothing reaches this in practice. It is no longer inert,
// though: server/apple-root-certs/AppleRootCA-G3.cer IS in the repo now, so
// verifyAppleNotification builds a real verifier and a genuine signed
// payload would be accepted. An unsigned or forged one still fails closed
// (returns null -> 400).
app.post(
  "/api/webhooks/apple",
  webhookLimiter,
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const signedPayload = (req.body as Buffer).toString("utf8");
    let parsed: { signedPayload?: string };
    try {
      parsed = JSON.parse(signedPayload);
    } catch {
      return res.status(400).send("Invalid payload");
    }
    if (!parsed.signedPayload) return res.status(400).send("Invalid payload");
    const notification = await verifyAppleNotification(parsed.signedPayload);
    if (!notification) return res.status(400).send("Invalid signature");
    await storage.applyAppleServerNotification(notification);
    res.json({ received: true });
  },
);

// Google Play real-time developer notifications, delivered by a Pub/Sub push subscription.
// The push carries a purchase token and a type and nothing about the subscription's state, so
// the token is re-verified against Google's API before anything is written (the same
// fail-closed rule as the Apple route). The push is accepted only with GOOGLE_PLAY_RTDN_TOKEN
// in its query string, which is how a push subscription without OIDC proves it is Google's.
// Nothing is registered in the Play Console yet, so nothing reaches this in practice.
app.post(
  "/api/webhooks/google-play",
  webhookLimiter,
  express.json({ limit: "64kb" }),
  async (req, res) => {
    if (!rtdnPushAuthorized(req.query.token)) return res.status(401).send("Unauthorized");
    const notification = decodeRtdnPush(req.body);
    if (!notification) return res.status(400).send("Invalid payload");
    if (notification.kind === "ignored" || !notification.purchaseToken) return res.json({ received: true });
    const verified = await verifyGooglePlayPurchase(notification.purchaseToken);
    await storage.applyGooglePlayNotification(notification, verified);
    // 2xx always, once the message was understood: Pub/Sub redelivers anything else for days.
    res.json({ received: true });
  },
);

// Raised from Express's 100kb default -- the AI form-check and photo-analysis
// routes accept base64-encoded JPEGs, which clear 100kb easily even resized
// down, and the admin AI-teaching chats (coach AI, nutrition AI,
// camera/movement AI) accept a single large paste: a whole reference
// document, not just a chat message.
//
// It was 200mb, which is a ceiling nothing legitimate comes close to and a
// real hazard on a 1GB Postgres plan. The workout-log route writes eleven
// json columns straight out of its request body, and the capture arrays
// feeding them had no length bound of their own (see setLogInputSchema),
// so one authenticated request could push most of the database's capacity
// through in a single insert. That is now bounded from both directions:
// those arrays have caps, and this is the outer wall.
//
// 25mb is chosen to clear every real use with a wide margin rather than to
// sit near one. As plain text it is roughly twelve thousand pages, far past
// any paste. As base64 it is about 18mb of image bytes, several phone
// photos at full size. And it comfortably fits the largest plausible
// tracked set now that skeletonFrames is capped.
//
// File uploads do not come through here at all -- video and image uploads
// are multipart and carry their own per-route multer fileSize limits, which
// this does not touch.
app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: false }));

// A 413 FROM HERE USED TO DESTROY A FILMED SET, AND IT HAS TO SAY SO.
//
// This parser answers an oversized body BEFORE any route, any validator and any
// trackingDiagnostics blob, with a bare 413 and body-parser's own message. 413 is a 4xx, and
// both the live classifier in workout.tsx and the offline queue called a 4xx permanent -- so a
// workout day whose takes were too big was thrown away on the phone with no row, no number and
// nothing on the admin tracking report to say a capture had ever happened. That is what took
// the Medicine Ball Rotational Throw of 2026-10-04 (Scott: "nothing should reject ... the
// rejected med ball throw is unacceptable"). Both of those now hold a 413, and the client sheds
// its replay traces before sending so one should not arrive at all
// (shared/shed-traces-to-fit.ts).
//
// What this handler adds is the sentence. body-parser says "request entity too large", which
// reads on the debug console as a server problem rather than as "your replay data did not fit",
// and the whole diagnosis of that med ball throw turned on telling those apart.
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  const typed = err as { type?: string; status?: number; length?: number; limit?: number } | null;
  if (typed?.type !== "entity.too.large") return next(err);
  const mb = (n: number | undefined) => (n == null ? "?" : `${Math.round(n / (1024 * 1024) * 10) / 10}MB`);
  log(`413 body too large on ${req.method} ${req.path}: ${mb(typed.length)} against a ${mb(typed.limit)} limit`);
  return res.status(413).json({
    message:
      `That save is ${mb(typed.length)} and the limit is ${mb(typed.limit)}. `
      + "It is kept on this device and retried -- nothing logged is lost.",
    code: "body_too_large",
  });
});

// One memo per API request for the rows every layer re-reads (the signed-in user, a coach's
// staff). Mounted before the session middleware so the scope is open when passport loads the
// user -- see server/request-cache.ts for why it survives that callback and what clears it.
app.use(requestMemoScope);

app.use((req, res, next) => {
  const start = Date.now();
  const reqPath = req.path;
  let capturedJsonResponse: Record<string, any> | undefined;
// Response bodies are logged in full below, which is genuinely useful for debugging and was
// quietly writing credentials to disk. POST /api/auth/mfa/setup returns the raw TOTP seed and an
// otpauth URI containing it -- short enough to fit inside the 200-character truncation, so a
// coach's authenticator secret landed in the application log intact, enough for anyone with log
// access to enrol their own device. A pending MFA token and a 30-day native bearer token go the
// same way; the native one survives today only because it usually falls past the truncation,
// which is luck rather than protection.
//
// Redacts by key name at the top level, which is where all of these live. Deliberately not a
// deep walk: the log line is truncated to 200 characters anyway, and a recursive scan on every
// single API response is a cost paid forever to protect against a shape that does not exist.
// Lives in log-redaction.ts so it can be tested without importing this
// file, which boots the server on import.


  const originalResJson = res.json.bind(res);
  res.json = ((body: any) => {
    capturedJsonResponse = body;
    return originalResJson(body);
  }) as typeof res.json;

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (reqPath.startsWith("/api")) {
      let logLine = `${req.method} ${reqPath} ${res.statusCode} in ${duration}ms`;
      // The body goes to the log in development, and only when explicitly
      // asked for. Redaction covers keys that are secrets; it does not and
      // cannot cover the payload itself, which on this platform is athlete
      // names, health status, injury history and a minor's date of birth.
      // Truncating at 200 characters limits the volume, not the exposure --
      // the first 200 characters of a profile response are precisely the
      // identifying part. Sentry is configured to collect no response bodies
      // at all, and stdout was the one place that undercut it.
      //
      // NODE_ENV alone used to be the whole condition, which quietly made
      // "this is a development environment" mean "write athlete personal data
      // to stdout". Those are not the same decision: a shared or hosted dev
      // instance runs against real-shaped data with a log collector attached,
      // and nobody chose that when they set NODE_ENV. Opting in per-process
      // keeps the debugging affordance for whoever actually wants it and
      // makes the default quiet.
      //
      // The method, path, status and duration stay in every environment:
      // that is what a log line is actually read for, and none of it is
      // anyone's personal data.
      if (capturedJsonResponse && LOG_RESPONSE_BODIES && app.get("env") === "development") {
        logLine += ` :: ${JSON.stringify(redactForLog(capturedJsonResponse))}`;
      }
      if (logLine.length > 200) {
        logLine = logLine.slice(0, 199) + "…";
      }
      log(logLine);
    }
  });

  next();
});

// See media-url-signing.ts -- swept last (after the logging wrapper above)
// so whatever a route handler passes to res.json() gets its /uploads URLs
// re-signed with a fresh expiry right before it goes out, no matter which
// route or how deeply nested. res.locals.skipMediaSign is set by the
// handful of upload-confirmation routes that return a bare, freshly-created
// path meant to be echoed back into a later write (see routes.ts) -- those
// must stay unsigned so the database only ever stores plain paths.
app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = ((body: any) => {
    if (res.locals.skipMediaSign) return originalJson(body);
    return originalJson(signMediaUrlsDeep(body));
  }) as typeof res.json;
  next();
});

// Render's health check pointed at "/", which serves the built single-page
// app off local disk. That returns 200 with Postgres completely down, so the
// one signal the platform uses to decide whether this instance is alive
// could not observe the failure mode that actually takes the app down. This
// touches the database, so a wedged pool or a dead server fails the check
// and the instance gets restarted or pulled instead of quietly serving an
// app shell whose every request 500s.
//
// Deliberately unauthenticated and mounted before everything: a health check
// that needs a session cannot report on a server too broken to make one. It
// returns no detail beyond up/down for the same reason -- nothing here
// should tell an anonymous caller anything about the deployment.
app.get("/healthz", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ok" });
  } catch (err) {
    console.error("Health check failed:", err);
    // Best-effort: this writes to the database that just failed to answer,
    // so it will usually not land. Kept anyway for the case where the
    // failure was one bad connection rather than the database being gone.
    recordSystemFailure("database", "Health check could not reach the database", { detail: err });
    res.status(503).json({ status: "unavailable" });
  }
});

(async () => {
  // Fail the deploy, not the first two-factor setup: see assertFieldEncryptionConfigured.
  if (process.env.NODE_ENV === "production") assertFieldEncryptionConfigured();

  const server = await registerRoutes(app);

  // An unmatched /api path is a 404, not the app's HTML.
  //
  // Everything unmatched falls through to the SPA handler (see vite.ts),
  // which answers a client route with index.html and a 200. That is right
  // for /admin/exercises and wrong for /api/anything: a typo'd or removed
  // endpoint came back 200 with a document where JSON should be, so a
  // caller's own error handling never fired and the failure surfaced as a
  // JSON parse error somewhere else entirely. Registered here, after every
  // API route and before the SPA, so it needs no per-route upkeep.
  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "Not found" });
  });

  // Reports the error to Sentry, then calls next(err) itself -- doesn't
  // swallow anything, so the existing handler below still runs unchanged
  // and still sends the same response shape it always has. No-ops if
  // SENTRY_DSN was never set (Sentry's capture calls are safe to invoke
  // without an initialized client). This also doesn't touch
  // rest-timer-push.ts's deliberate choice not to install a global
  // unhandledRejection handler -- Sentry's SDK reports a fatal crash on
  // its way out; Node still crashes the process exactly as it does today.
  if (process.env.SENTRY_DSN) {
    Sentry.setupExpressErrorHandler(app);
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    // A 4xx message is written for the person reading it -- "Email already in use", "Invalid
    // invite code" -- and passing it through is the point. A 5xx message is not: it is whatever
    // the failing library said, and it went straight to the client. Losing a race on the signup
    // duplicate-email check handed the athlete `duplicate key value violates unique constraint
    // "users_email_idx"`, and any other database failure leaked schema detail the same way.
    // The real message still reaches the logs and Sentry below.
    const clientMessage =
      status >= 500 || status < 400
        ? "Something went wrong on our end. Please try again."
        : err.message || "Request failed";
    res.status(status).json({ message: clientMessage });
    console.error(err);
    // Only 5xx: a 4xx is the user being told "that email is already in
    // use", which is the system working, and recording those would bury
    // the real failures under ordinary validation noise.
    if (status >= 500) {
      recordSystemFailure("request", `${_req.method} ${_req.path} returned ${status}`, {
        detail: err,
      });
    }
  });

  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = parseInt(process.env.PORT || "5000", 10);
  // Render's proxy holds keep-alive connections to this process open for longer than Node's
  // five-second default. When Node closes an idle socket first, the proxy can already have a
  // request in flight on it, and that request fails with a 502 nobody can reproduce. The
  // timeout only has to outlast the proxy's own idle limit (60s on every load balancer that
  // documents one); headersTimeout has to be the larger of the two or Node logs a warning
  // and ignores it.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.listen(port, "0.0.0.0", () => {
    log(`serving on port ${port}`);
    // Says where uploads are actually going, every boot, and shouts if that is a path the
    // next deploy will replace -- see warnIfUploadsAreEphemeral for the production incident
    // that made a silent default unacceptable.
    warnIfUploadsAreEphemeral();
    // And again as something an admin will actually see, rather than a line in a log nobody
    // opens -- see reportUploadsStorageHealth.
    void reportUploadsStorageHealth();
    // A book left mid-ingest by the deploy that replaced the previous process gets finished
    // rather than left frozen at whatever percentage it reached -- see resumeInterruptedIngests.
    void resumeInterruptedIngests();
    startReflectionJob();
    startDataRetentionJob();
    startVideoRetentionJob();
    startResearchMirrorJob();
    // Reports which programs have outgrown the band they pay for. Moves no money until
    // COACH_BAND_DRIFT_REBILL is set -- see the job's own comment for why that switch exists.
    startCoachBandDriftJob();
    startCohortNormsJob();
    // One line a day (and now) saying how full the database is and which tables fill it --
    // see database-size-job.ts for the 61%-full disk that made it worth writing down.
    startDatabaseSizeJob();
    // Pulls every connected force plate / velocity device every ten minutes (device-sync-job.ts).
    startDeviceSyncJob();
    // Re-reads every calendar pasted into Forge every three hours (calendar-import-job.ts).
    startCalendarImportJob();
    // One email a few days before a trial ends, to the accounts the plan wall would then stop.
    startTrialEndingJob();
    startWeeklyRecapJob();
    // A minor's weekly training summary to their linked guardian (parent-weekly-summary.ts).
    startParentWeeklySummaryJob();
    // Which declared foreign keys the LIVE database is missing. BEFORE the cleanup below, so
    // the log reads in the order it happened: the drift that let the orphans accumulate, then
    // the orphans going. It repairs nothing -- see fk-drift-job.ts for why that restraint is
    // deliberate.
    startFkDriftJob();
    // Removes the workout_set_entries rows whose parent entry no longer exists -- the residue
    // of the accounts retired on 2026-10-11, which the cascade schema.ts declares would have
    // taken with them if production had ever had it -- and then adds that one foreign key so it
    // cannot recur. One-shot, behind an applied_backfills marker. Scott gave the word
    // 2026-10-22; see orphan-set-rows-cleanup.ts for what it counts before it acts.
    startOrphanSetRowsCleanup();
    // Moves the skeleton frames still inside workout_set_entries (450 MB of a 1 GB disk on
    // 2026-10-16) out to files, a few rows a minute, until none are left. AFTER the cleanup on
    // purpose: every row it could not move was an orphan, so on the first boot after this it
    // has nothing to do and goes quiet, which is itself the signal that the cleanup worked.
    startSetTraceOffloadJob();
    // Hands the 447 MB of dead space the offload left in workout_set_entries back to the disk
    // (Render's "nearing its storage limit" mail, 2026-10-23). VACUUM FULL, once, behind an
    // applied_backfills marker, and only when no row still holds frames inline and the live
    // rows are small enough to rewrite in seconds -- see set-entries-vacuum-full.ts.
    startSetEntriesVacuumFull();
    // Scott's 2026-11-19 call on the exercise-video dry run, once (exercise-video-apply-once.ts).
    startExerciseVideoApplyOnce();
    // The first skill-drill video dry run, once, saved for review (skill-video-dry-run-once.ts).
    startSkillVideoDryRunOnce();
    // TWO BOOT TASKS WERE REMOVED HERE 2026-11-13. A one-time video cleanup aimed at
    // athlete@forge.app with a cutoff of 2026-08-31 matched nothing on the day it was written,
    // and that address is now the reinstated demo athlete, created after the cutoff, so it could
    // never match again. And a read-only backlog count whose only job was to confirm the cleanup
    // below was keeping up; the cascade added 2026-10-22 is what keeps it up now. Both ran two
    // table scans on every boot to log a line nobody read.
    //
    // What follows stays: it also removes the files of orphaned skill and comment rows, which
    // no foreign key reaches.
    //
    // Confirmed by that diagnostic (production log, 2026-08-31 03:56
    // UTC): all 1078 stuck videos are workout_set_entries rows whose
    // parent chain is gone -- raw count 1078, athlete-joined count 0. See
    // cleanupOrphanedVideoRows' own comment for why that's safe to purge
    // unconditionally (unreachable through any real UI flow, for any
    // athlete) and why local dev's DB couldn't reproduce this to test it
    // against a real fixture beforehand.
    storage
      .cleanupOrphanedVideoRows()
      .then((result) => log(`Orphaned video cleanup: ${JSON.stringify(result)}`))
      .catch((err) => console.error("Orphaned video cleanup failed:", err));
  });
})();
