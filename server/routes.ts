import { canonicalSport } from "@shared/exercise-taxonomy";
import express, { type Express, type Request, type Response as ExpressResponse } from "express";
import { findSimilar } from "@shared/exercise-similarity";
import { summarizeCaptureRepeatability } from "@shared/capture-repeatability";
import witnessMemoryOnRecord from "@shared/witness-memory-on-record.json";
import { WITHDRAWN_ADD_ONS } from "@shared/free-agent-tiers";
import {
  applyExerciseVideoBackfill,
  decideProposal,
  DEFAULT_MAX_DURATION_SECONDS,
  DEMO_VIDEO_CHANNELS,
  latestDryRun,
  saveDryRun,
  dryRunStatus,
  targetsNeedingVideo,
} from "./exercise-video-backfill";
import { youTubeConfigured } from "./youtube-catalog";
import { createTestingDataPhoto, purgeUnreferencedTestingDataPhotos, saveTestingDataPhotoFiles } from "./testing-data-photos";
import { BIOMETRIC_DOCUMENT_NAME } from "@shared/contact";
import { needsCoppaAttestation } from "@shared/coach-attestation";
import { FILMING_ROLES_WITHOUT_A_PLAN_PANEL_SET } from "@shared/roles-that-film-their-own-training";
import {
  bandForAthleteCount,
  coachesCornerCompedForRoster,
  COACHES_CORNER_MONTHLY_PRICE_CENTS,
  BILLING_ADD_ONS,
  BILLING_TIERS,
  COACH_PURCHASABLE_ADD_ON_ORDER,
  ORG_PER_ATHLETE_CENTS,
  type AddOnId,
  ALL_ADD_ON_IDS,
  FULL_PERSONALIZATION_INCLUDED_AT_ATHLETES,
  coachMonthlyCents,
  MAX_BANDED_ATHLETES,
} from "@shared/billing-tiers";
import { createServer, type Server } from "http";
import path from "path";
import fs from "fs";
import fsPromises from "fs/promises";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { setupAuth, requireAuth, requireRole, toPublicUser, toPublicUserWithSections } from "./auth";
import { registerInstitutionalAgreementRoutes } from "./institutional-agreement-routes";
import { registerEmailListRoutes } from "./email-list";
import { registerVelocityZoneRoutes } from "./velocity-zones";
import { forgeEventsForFeed, registerCalendarEventRoutes } from "./calendar-events";
import { registerAttendanceRoutes } from "./attendance";
import { registerOwnCalendarRoutes } from "./own-calendar";
import { registerWeeklyGoalRoutes } from "./weekly-goal";
import { registerVideoHomeRoutes } from "./video-home";
import { registerProgramFavoriteRoutes } from "./program-favorites";
import { pickerChatReply, registerWorkoutPickerRoutes } from "./workout-picker";
import { coachActionReply, withProgramButtons } from "./coach-chat-actions";
import { registerForgeReferenceLibraryRoutes } from "./forge-reference-library";
import { refusedReturnToTrainingWithoutSetup, registerSeasonSetupRoutes } from "./season-setup";
import { mountAthleticTrainerGate } from "./athletic-trainer-gate";
import { STAFF_KINDS } from "@shared/staff-kinds";
import { registerAthleticTrainerRoutes } from "./athletic-trainer-routes";
import { registerThrowingWorkloadRoutes } from "./throwing-workload";
import { registerParentWeeklySummaryRoutes } from "./parent-weekly-summary";
import { registerEquipmentProfileRoutes } from "./equipment-profile-routes";
import { registerLiftHistoryImportRoutes } from "./lift-history-import";
import { registerCoachHistoryImportRoutes } from "./coach-history-import";
import { registerProgramImportRoutes } from "./program-import-routes";
import {
  registerDeviceIntegrationRoutes,
  deviceReadingDecisions,
  deviceReadingDecisionFor,
  athletesHiddenFromAdmins,
  guardianDeviceReadings,
} from "./device-integrations";
import { CONSENT_REFUSAL_SENTENCE } from "@shared/device-integrations";
import { registerCoachMessageRoutes } from "./coach-messages";
import { registerCoachNeedsTodayRoutes } from "./coach-needs-today";
import { registerLanguageRoutes } from "./language-routes";
import { registerWeightRoomRoutes } from "./weight-room";
import { attachStationClip, registerWeightRoomPracticeRoutes, stationAthleteOnTeam, stationDevice, type StationRequest } from "./weight-room-practice";
import { registerWeightRoomSheetRoutes } from "./weight-room-sheets";
import { registerHardyRoutes, isKnownAdult } from "./hardy";
import { mountFeatureUsageCounter, registerFeatureUsage } from "./feature-usage";
import { hashPassword, comparePasswords } from "./auth-utils";
import {
  getEntitlements,
  rebillCoachPlanAfterRosterChange,
  coachPlanIsPaidFor,
  getVideoRetentionLimits,
  type Entitlements,
  getFreeAgentEntitlements,
  syncCoachSubscriptionBand,
  createStripePromoForCode,
  endStripePromoForCode,
  cancelSubscriptionsForDeletedAccount,
  accountHasExtraVideoStorage,
  pauseCoachPlan,
  changeCoachPlanDuringFreeTime,
  resumeCoachPlan,
  setCoachPlanAutoRenew,
  coachPlanTermStatus,
} from "./billing";
import { MAX_TERM_MONTHS, MIN_TERM_MONTHS, PLAN_BUILDER_ADD_ON_IDS } from "@shared/plan-terms";
import { uploadsLimiter } from "./rate-limiters";
import { storage, CohortQueryBudgetExceeded, CohortQueryDifferencingRefused, leaderboardDisplayName } from "./storage";
import { redeemPromoCode, checkoutCodeFor, coachCheckoutCodeFor } from "./promo-codes";
import { checkoutReceipt } from "@shared/checkout-receipt";
import { promoDiscountMonths, promoPercentOff, promoTargetOf } from "@shared/promo-codes";
import { formatTrackingReport, buildTrackingReportEntries } from "./tracking-report";
import { PRICING_CATALOG_KEYS } from "./pricing-catalog";
import { buildIcsFeed } from "./ics";
import { getVapidPublicKey, pushEnabled, sendTestPushToSelf } from "./push";
import { registerNumericParamGuards } from "./numeric-route-params";
import { apnsEnabled } from "./apns";
import { scheduleRestOverPush, cancelRestOverPush } from "./rest-timer-push";
import { sendEmail, emailEnabled, isEmailConfigured } from "./email";
import { buildVerifyEmailEmail } from "./verify-email-email";
import { KNOWLEDGE_DOMAIN_KEYS } from "@shared/knowledge-domains";
import { CLASS_READING_LEVELS } from "@shared/class-reading-level";
import { classCategoryMatchesSport } from "@shared/class-sport-match";
import { getOrCreateNarration, readAloudProvider } from "./read-aloud";
import { athleteFacingPayload, type QuizQuestionType } from "@shared/class-quiz-grading";
import { buildWelcomeEmail } from "./welcome-email";
import { buildRosterDocumentEmail } from "./email-roster-documents";
import { aiEnabled } from "./ai";
import { usdaFoodLookupEnabled } from "./food-lookup";
import { buildProgressReportEmail } from "./progress-report";
import { buildRecruitingProfilePdf } from "./recruiting-profile";
import { pdfBrandForAthlete } from "./pdf-brand";
import { buildRecruitingFlyerPdf } from "./recruiting-flyer";
import {

  brandExtrasWithinEntitlements,
  publicBrandExtras,
  programAnswerFits,
  withoutProgramLook,
  MAX_CHECKIN_QUESTIONS,
  MAX_CHECKIN_TEXT_ANSWER,
} from "@shared/brand-extras";
import { brandExtrasSchema } from "@shared/brand-extras-schema";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
// A pasted demo link must be a web address: "https://youtu.be/abc" passes, "javascript:x" does not.
// https://regex101.com/?regex=%5Ehttps%3F%3A%5C%2F%5C%2F
const WEB_ADDRESS = /^https?:\/\//;
const MAX_DEMO_LINK = 500;
const programDemoLinkSchema = z.object({
  videoUrl: z.string().trim().max(MAX_DEMO_LINK).regex(WEB_ADDRESS, "Paste a full link starting with https://"),
});
/** How far back a coach sees a program check-in answer on an athlete's page. */
const PROGRAM_ANSWER_HISTORY_DAYS = 14;
// A calendar day, "2026-11-19"; anything else is not a date.
// https://regex101.com/?regex=%5E%5Cd%7B4%7D-%5Cd%7B2%7D-%5Cd%7B2%7D%24
const PROGRAM_CHECKIN_DATE = /^\d{4}-\d{2}-\d{2}$/;
const programCheckinSubmitSchema = z.object({
  date: z.string().regex(PROGRAM_CHECKIN_DATE).optional(),
  answers: z
    .array(z.object({ questionId: z.string().max(32), value: z.string().max(MAX_CHECKIN_TEXT_ANSWER) }))
    .max(MAX_CHECKIN_QUESTIONS),
});
import { buildTrainingHistoryCsv, buildTrainingHistoryPdf, csvField } from "./training-history-export";
import { summariseCalibrationEvidence } from "./calibration-evidence";
import { fitLoadVelocityProfile, compareTakeToProfile } from "@shared/load-velocity-profile";
import { CAMERA_CONSTANTS } from "@shared/camera-constants-registry";
import { buildCaraComplianceCsv, buildCaraCompliancePdf } from "./cara-export";
import { buildMovementScreenSheetPdf } from "./movement-screen-export";
import {
  readUploadedFile,
  getUploadsDiskFreeBytes,
  getUploadsDiskUsage,
  statUploadedFile,
  UPLOADS_ROOT,
  inspectUploadsStorage,
  deleteUploadedFile,
  uploadedFileDiskPath,
  copyUploadedFile,
} from "./uploaded-files";
import { buildComplianceReportPdf } from "./compliance-report";
import { buildLegalDocumentPdf } from "./legal-document-export";
import { notifyGuardiansOfTermsChange } from "./terms-change-notice";
import { coreAgreementText } from "./seed-data/signup-agreement";
import { addOnIsActive, withinRefundWindow, ADD_ON_CANCELLATION_POLICY } from "@shared/add-on-terms";
import { GUARDIAN_NOTICE_LIVE, derivePrivacyTier, ageFromDateOfBirth } from "@shared/privacy-tiers";
import { BILLING_LIVE, ENFORCEMENT_ENABLED, livePaidPlansFor, stopBillingForExemptAccount } from "./billing";
import { notifyAccountCoveredByForge, notifyAccountNoLongerCovered } from "./exempt-list-email";
import { activeAddOns, type AddOnTerms } from "@shared/add-on-terms";
import { VIDEO_RETENTION } from "@shared/video-retention";
import { freeAgentPlanRequired, planWallCovers, FREE_AGENT_PLAN_REQUIRED_MESSAGE } from "./free-agent-plan";
import {
  createBillingPortalSession,
  createCoachAddOnCheckout,
  createCoachSubscriptionCheckout,
  createFreeAgentAddOnCheckout,
  createFreeAgentTierCheckout,
  currentPlanDiscount,
  switchFreeAgentTierInPlace,
  createGuardianVerificationCheckout,
  GUARDIAN_VERIFICATION_CHARGE_CENTS,
  createLessonCheckout,
  cancelAddOnAtProvider,
  resumeAddOnAtProvider,
  cancelSupersededStripeSubscription,
} from "./billing";
import { missingPriceEnvVars } from "./stripe-prices";
import { getHealthSnapshot } from "./health-probes";
import { RESEARCH_CONSENT_TEXT, RESEARCH_CONSENT_VERSION } from "@shared/research-consent";
import {
  documentAudienceFor,
  missingRequiredDocuments,
  MISSING_DOCUMENTS_BLOCK_TRAINING,
  uploadableKindsFor,
  type DocumentStatus,
} from "@shared/required-documents";
import { requireGuardianAccess } from "./auth";
import { transcribeScannedPdf } from "./pdf-vision";
import { tagPassages } from "./passage-tagging";
import { renderPageForPreview } from "./pdf-page-images";
import { estimateUsd, getAiUsage } from "./ai-usage";
import { fastModel } from "./ai";
import { extractPdf, splitIntoPassages, hashBytes } from "./pdf-extract";
import { searchKnowledgePassages } from "./knowledge-retrieval";
import { recordSystemFailure } from "./system-events";
import {
  buildResearchExportPdf,
  RESEARCH_EXPORT_MIN_CELL,
  type ResearchMetricSummary,
} from "./research-export";
import {
  getFailingSources,
  getActiveSystemEvents,
  getRecentSystemEvents,
  clearSystemEvent,
} from "./system-events";
import {
  FREE_AGENT_TIERS,
  FREE_AGENT_TIER_ORDER,
  entitlementsForFreeAgentTier,
  type FreeAgentTierId,
} from "@shared/free-agent-tiers";
import { verifyAppleTransaction, appleVerifyRefusal, APPLE_IAP_LIVE } from "./apple-iap";
import { GOOGLE_PLAY_BILLING_LIVE, verifyGooglePlayPurchase } from "./google-play-billing";
import { publicSignupOpen, inviteCodeAccepted } from "./signup-availability";
import { publicOrigin as sharedPublicOrigin } from "./public-origin";
import { uploadsSignatureGate, svgUploadHeaders } from "./media-url-signing";
import { summarizeCspReport } from "./csp-report";
import { shouldTouchLastSeen } from "./session-tracking";
import { COACH_SECTIONS } from "@shared/coach-sections";
import { widgetLayoutSchema } from "@shared/dashboard-widgets";
import { resolveRosterGroups, updateRosterGroupsSchema, setAthleteGroupSchema } from "@shared/roster-groups";
import { notifyUser } from "./notify";
import { syncPersonalizationNotice } from "./personalization-included-notice";
import { findGoniometerMovement } from "@shared/goniometer";
import { NOTIFICATION_CATEGORIES } from "@shared/notification-categories";
import {
  FREE_AGENT_ADD_ONS,
  BUILT_FREE_AGENT_ADD_ONS,
  ALL_CLASSES_ADD_ON_ID,
  VIDEO_STORAGE_ADD_ON_ID,
  SPORT_COACH_ADD_ON_IDS,
  FREE_AGENT_ADD_ON_ORDER,
  type FreeAgentAddOnId,
  isSportCoachAddOn,
} from "@shared/free-agent-tiers";
import {
  OPEN_CLASS_ACCESS,
  type ClassAccessGate,
} from "@shared/class-pricing-rule";
import {
  insertExerciseSchema,
  insertSkillExerciseSchema,
  programStructureSchema,
  skillProgramStructureSchema,
  insertAssignmentSchema,
  insertSkillAssignmentSchema,
  createSkillSessionLogSchema,
  setSkillSessionAnnotationSchema,
  updateSkillFaultThresholdsSchema,
  updateAssignmentSchema,
  submitWorkoutLogSchema,
  createReferenceClipSchema,
  saveClipAsReferenceSchema,
  createVideoReviewSchema,
  createVideoReviewRequestSchema,
  createCoachCueSchema,
  updateCoachCueSchema,
  updateVideoReviewSchema,
  replaceVideoReviewEventsSchema,
  attachVideoToSetSchema,
  attachUnattachedVideoSchema,
  updateProgramDaySchema,
  updateCorrectivesSchema,
  applyCorrectivesToDaysSchema,
  updatePreferencesSchema,
  updateProfileSchema,
  createMediaRemovalRequestSchema,
  withdrawGuardianConsentSchema,
  resolveMediaRemovalRequestSchema,
  updateNotificationPrefsSchema,
  updatePushCategoryPrefsSchema,
  updateHealthStatusSchema,
  setTimeZoneSchema,
  setTrackingOptOutSchema,
  pushSubscribeSchema,
  apnsSubscribeSchema,
  createWorkoutCommentSchema,
  createSkillDayCommentSchema,
  setSkillDayCompleteSchema,
  upsertSkillSetEntrySchema,
  createExerciseReportSchema,
  resolveSubmissionSchema,
  coachAnalyticsQuerySchema,
  createTeamPostSchema,
  updateBrandingSchema,
  updateExercisePageThemeSchema,
  updateTeamBrandingSchema,
  updateNavPrefsSchema,
  MAX_PINNED_ATHLETES,
  updateAccountNameSchema,
  updateAccountEmailSchema,
  updateAccountPasswordSchema,
  updatePersonalThemeSchema,
  updateCoachingPhilosophySchema,
  updateCoachBillingSchema,
  createRedeemCodeSchema,
  setPricingOverrideSchema,
  redeemCodeInputSchema,
  updateFreeAgentBillingSchema,
  createBodyMetricSchema,
  updateBodyMetricSchema,
  recordAthleteHeightSchema,
  createAnnotationSchema,
  testingTrendsQuerySchema,
  insertGoniometerReadingSchema,
  createMovementScreenSchema,
  updateMovementScreenBatterySchema,
  createGoalSchema,
  suggestGoalTargetSchema,
  sendChatMessageSchema,
  generateProgramDraftSchema,
  submitWellnessCheckinSchema,
  sendProgramChatMessageSchema,
  sendSkillProgramChatMessageSchema,
  sendAiKnowledgeChatMessageSchema,
  applyKnowledgeProposalSchema,
  sendForgeAiChatMessageSchema,
  applyForgeAiEntryProposalSchema,
  deactivateForgeAiEntrySchema,
  updateLegalAgreementSchema,
  substituteExerciseSchema,
  formFaultSchema,
  updateNutritionTargetsSchema,
  setNutritionGoalSchema,
  submitInjurySchema,
  createFoodLogEntrySchema,
  createWaterLogEntrySchema,
  updateWaterLogEntrySchema,
  updateFoodLogEntrySchema,
  logCaraActivitySchema,
  setCaraCapSchema,
  createTeamChallengeSchema,
  createTeamGameDaySchema,
  sendMovementKnowledgeChatMessageSchema,
  applyMovementProfileProposalSchema,
  movementProfileTypeSchema,
  classStructureSchema,
  enrollInClassSchema,
  classCoachSettingsInputSchema,
  academyTrackStructureSchema,
  academyPathInputSchema,
  createProblemReportSchema,
  updateCoachFeaturesSchema,
  adminAthleteQueryFiltersSchema,
  createAdminSavedViewSchema,
  updateLegalDocumentSchema,
  emailLegalDocumentSchema,
  externalWaiverKindEnum,
  signupSchema,
  CAMERA_DERIVED_SET_COLUMNS,
  guardianDeleteAthleteSchema,
} from "@shared/schema";
import { nutritionTargetNumberShape } from "@shared/schema";
import { readUploadedWaiver } from "./waiver-reader";
import { promises as fsp } from "node:fs";
import { computeReadiness } from "@shared/wellness";
import { z } from "zod";
import { startOfWeek, addWeeks, formatISO } from "date-fns";
import { anvilEligibility, type AnvilRefusal } from "@shared/anvil-eligibility";
import { ANVIL_AGREEMENT, ANVIL_AGREEMENT_VERSION } from "@shared/anvil-agreement";
import {
  ANVIL_WINDOW_CLOSES_MINUTES,
  ANVIL_WINDOW_OPENS_MINUTES,
  checkThatCounts,
  windowLabelFor,
} from "@shared/anvil-window";
import { readCheck } from "@shared/anvil-reading";
import { searchProgramsFromQueryParam } from "@shared/program-search";
import { fetchAnvilContext } from "./anvil-state-source";
import { registerOwnClipReaderRoutes } from "./own-clip-reader";
import {
  anvilRange,
  anvilRawCheck,
  anvilRowForClient,
  attachDayContext,
  assembleAnvilWeek,
  buildAnvilWeekPdf,
  type AnvilRosterWeek,
} from "./anvil-report";

// Form-check clips are opt-in and athlete-initiated: recorded in the
// browser, previewed, then either saved here or discarded and never sent.
// There is no automatic/background upload of raw video anywhere in the app.
const UPLOADS_DIR = path.join(UPLOADS_ROOT, "form-videos");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Video retention (storage.sweepVideoRetentionCap) only actually trims anything once
// BILLING_ENFORCEMENT_ENABLED is set -- see getVideoRetentionLimits in billing.ts, which
// returns unlimited for every account otherwise (true in production today). Nothing else caps
// disk growth, so a fixed-size disk (render.yaml: 10GB) can genuinely fill up from ordinary
// video-tracked use alone. Below this floor, a write that's still accepted risks silently
// truncating -- multer's disk storage generally surfaces an ENOSPC as a real error, but this
// catches the disk approaching full well before that point instead of only failing at the
// literal last byte, and gives a clear, specific reason instead of a generic upload failure.
const MIN_FREE_DISK_BYTES = 500 * 1024 * 1024;

async function requireDiskSpace(_req: express.Request, res: express.Response, next: express.NextFunction) {
  const freeBytes = await getUploadsDiskFreeBytes();
  // null means the check itself failed (see getUploadsDiskFreeBytes) -- fail open, same as any
  // other best-effort safety net, rather than blocking every upload on a broken statfs call.
  if (freeBytes !== null && freeBytes < MIN_FREE_DISK_BYTES) {
    console.error(
      `Video upload rejected: only ${Math.round(freeBytes / (1024 * 1024))}MB free on the uploads disk ` +
        `(floor ${MIN_FREE_DISK_BYTES / (1024 * 1024)}MB) -- the disk needs attention (free up space or resize it).`,
    );
    return res.status(507).json({
      message:
        "Server storage is nearly full, so this video couldn't be saved. Please try again shortly -- an admin has been notified.",
    });
  }
  next();
}

// Coach-drawn markup on a paused video frame -- sent as a PNG data URL
// (small, canvas-generated) rather than multipart, decoded and written to
// disk here the same way an uploaded video is.
const ANNOTATIONS_DIR = path.join(UPLOADS_ROOT, "annotations");
fs.mkdirSync(ANNOTATIONS_DIR, { recursive: true });
const MAX_ANNOTATION_BYTES = 5 * 1024 * 1024;

const VIDEO_EXTENSION_BY_MIME: Record<string, string> = {
  "video/webm": ".webm",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
};

// Browsers sometimes append codec parameters to the multipart Content-Type
// (e.g. "video/mp4;codecs=avc1.4D401E") -- only the base type before the
// semicolon is meaningful for picking a container extension, so this is the
// single place both upload routes below look one up from.
function videoExtensionForMimetype(mimetype: string): string | undefined {
  return VIDEO_EXTENSION_BY_MIME[mimetype.split(";")[0].trim().toLowerCase()];
}

// Shared by every photo-import analyze-photo route below (testing day,
// weigh-in, nutrition sheet, injury intake, OVR/Perch printout, player
// intake, program transcription) -- same base64-JSON shape
// /api/athlete/food/analyze-photo already uses, capped at 4 (a few pages
// of a roster sheet) instead of food's 2 since a sheet-of-many-rows import
// is the whole point of these features.
const photoImagesSchema = z
  .array(z.object({ mediaType: z.enum(["image/jpeg", "image/png"]), data: z.string().min(1) }))
  .min(1)
  .max(4);

// What the photo reader returned for one printout row, before the coach changed it (2026-12-05).
const importedTestingPhotoReadSchema = z.object({
  date: z.string().max(20).nullable().optional(),
  exerciseName: z.string().max(120).nullable().optional(),
  setNumber: z.number().nullable().optional(),
  loadLbs: z.number().nullable().optional(),
  velocityMps: z.number().nullable().optional(),
  powerWatts: z.number().nullable().optional(),
});

// A tracked set has no fixed length -- a slow-tempo, high-rep set run
// through the native ARKit recorder (no explicit bitrate set on that
// encoder, see ArCameraPreviewPlugin.swift's appendVideoFrame) can
// legitimately produce a file well past what these limits used to allow.
// The real fix is encoding efficiently in the first place, not endlessly
// raising a cap as recordings get longer -- but this needs to be generous
// enough that a real, valid recording is never rejected for a reason that
// has nothing to do with whether it's a valid video.
const MAX_TRACKED_VIDEO_BYTES = 500 * 1024 * 1024;

const uploadFormVideo = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (_req, file, cb) => {
      cb(null, `${crypto.randomUUID()}${videoExtensionForMimetype(file.mimetype) ?? ""}`);
    },
  }),
  limits: { fileSize: MAX_TRACKED_VIDEO_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!videoExtensionForMimetype(file.mimetype)) {
      return cb(new Error("Unsupported video format"));
    }
    cb(null, true);
  },
});

// Skills' own opt-in clip storage -- deliberately a separate directory from
// form-videos even though the upload mechanics are identical, keeping the
// same "never share a query path or a bucket" isolation the rest of Skills
// follows. A clip only ever lands here if the athlete explicitly taps
// "save for coach" on the mechanics or sprint tracker's review screen (see
// MechanicsTrackerDialog/SprintTrackerDialog); a session the athlete never
// opts into never uploads video at all.
// Uploaded teaching material (a PDF of a book or handout). Its own directory
// for the same "never share a bucket" isolation the video paths follow.
const KNOWLEDGE_SOURCES_DIR = path.join(UPLOADS_ROOT, "knowledge-sources");

const SKILL_VIDEOS_DIR = path.join(UPLOADS_ROOT, "skill-videos");
fs.mkdirSync(SKILL_VIDEOS_DIR, { recursive: true });

// Voice-over audio for a saved review. Its own directory for the same "never share a bucket"
// isolation every other upload path here follows -- and because the retention rules differ: a
// review's audio lives and dies with the review, not with the athlete's clip cap.
//
// Whatever MediaRecorder produced is stored as-is. iOS yields audio/mp4 and the web yields
// audio/webm off the same code, and transcoding to a single format would mean a server-side
// encode for no benefit: <audio> plays both natively on the platform that produced them.
const REFERENCE_CLIPS_DIR = path.join(UPLOADS_ROOT, "reference-clips");
fs.mkdirSync(REFERENCE_CLIPS_DIR, { recursive: true });

// The coach's own library. Its own directory because its retention is the COACH's, not any
// athlete's -- see shared/schema.ts's referenceClips on why a reference is always a copy.
const uploadReferenceClip = multer({
  storage: multer.diskStorage({
    destination: REFERENCE_CLIPS_DIR,
    filename: (_req, file, cb) => {
      cb(null, `${crypto.randomUUID()}${videoExtensionForMimetype(file.mimetype) ?? ""}`);
    },
  }),
  limits: { fileSize: MAX_TRACKED_VIDEO_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!videoExtensionForMimetype(file.mimetype)) return cb(new Error("Unsupported video format"));
    cb(null, true);
  },
});

const REVIEW_AUDIO_DIR = path.join(UPLOADS_ROOT, "reviews");
fs.mkdirSync(REVIEW_AUDIO_DIR, { recursive: true });

const REVIEW_AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/mp4": ".m4a",
  "audio/mpeg": ".mp3",
  "audio/aac": ".aac",
  "audio/webm": ".webm",
  "audio/ogg": ".ogg",
};

function reviewAudioExtension(mimetype: string): string | null {
  // MediaRecorder reports "audio/webm;codecs=opus" -- the codec parameter is part of the header
  // and not part of the type, and matching on the whole string rejects every real recording.
  const base = mimetype.split(";")[0]!.trim().toLowerCase();
  return REVIEW_AUDIO_EXTENSIONS[base] ?? null;
}

/** A burned-in export lands beside the voice-overs; it is part of the review, not the
 * athlete's own footage, and it dies with the review rather than with their retention cap. */
const REVIEW_EXPORT_EXTENSIONS: Record<string, string> = {
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
};

function reviewExportExtension(mimetype: string): string | null {
  // Same codec-parameter problem as the audio above: MediaRecorder reports
  // "video/webm;codecs=vp9,opus".
  const base = mimetype.split(";")[0]!.trim().toLowerCase();
  return REVIEW_EXPORT_EXTENSIONS[base] ?? null;
}

const uploadReviewExport = multer({
  storage: multer.diskStorage({
    destination: REVIEW_AUDIO_DIR,
    filename: (_req, file, cb) => {
      cb(null, `${crypto.randomUUID()}${reviewExportExtension(file.mimetype) ?? ""}`);
    },
  }),
  // The render runs in real time and the plan caps review length, so this is a couple of
  // minutes of burned-in video at phone resolution. Same order as a form-check clip.
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!reviewExportExtension(file.mimetype)) {
      return cb(new Error("Unsupported video format"));
    }
    cb(null, true);
  },
});

const uploadReviewAudio = multer({
  storage: multer.diskStorage({
    destination: REVIEW_AUDIO_DIR,
    filename: (_req, file, cb) => {
      cb(null, `${crypto.randomUUID()}${reviewAudioExtension(file.mimetype) ?? ""}`);
    },
  }),
  // A voice-over is a coach talking over one lift. Generous enough for several minutes of
  // speech and far below the video cap, because audio at this length is small and a limit that
  // is never reached is not a limit.
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!reviewAudioExtension(file.mimetype)) {
      return cb(new Error("Unsupported audio format"));
    }
    cb(null, true);
  },
});

// Which gated /uploads directories the record-access audit log's streaming
// hook (below, near the /uploads mount) treats as "an athlete's video" --
// annotations included since those are coach-drawn overlays on frames of
// that same footage, problem-reports deliberately excluded since a report
// screenshot isn't training footage of anyone in particular.
const VIDEO_AUDIT_DIRS = new Set(["form-videos", "skill-videos", "annotations"]);

/**
 * How long one viewer's repeat requests for the same file collapse into a
 * single access-audit row.
 *
 * Replaces a test on the Range header. Only the request that started playback
 * used to be logged, identified as one with no Range or a Range beginning at
 * byte zero, so that a <video> element's own seeking did not turn one review
 * into dozens of near-duplicate rows. That is the right goal and the wrong
 * test: the header is chosen by the client, so a coach or admin who did not
 * want a row recording that they watched someone else's footage could ask for
 * "bytes=1-" and stream the whole file with nothing written down. The person
 * the row is about decided whether it existed, which is not a property an
 * accountability record can have.
 *
 * Deduplicating on viewer and path over a short window collapses the same
 * seek storm without consulting anything the client controls.
 */
const STREAM_AUDIT_DEDUPE_MS = 5 * 60 * 1000;
const recentStreamAudits = new Map<string, number>();

function shouldLogStreamAccess(key: string): boolean {
  const now = Date.now();
  const last = recentStreamAudits.get(key);
  if (last != null && now - last < STREAM_AUDIT_DEDUPE_MS) return false;
  recentStreamAudits.set(key, now);
  // Swept opportunistically rather than on a timer: this only grows on staff
  // viewing athlete footage, so it is small, and an unbounded Map that only
  // ever grows is a leak however slow.
  if (recentStreamAudits.size > 5000) {
    for (const [entry, at] of recentStreamAudits) {
      if (now - at > STREAM_AUDIT_DEDUPE_MS) recentStreamAudits.delete(entry);
    }
  }
  return true;
}

const uploadSkillVideo = multer({
  storage: multer.diskStorage({
    destination: SKILL_VIDEOS_DIR,
    filename: (_req, file, cb) => {
      cb(null, `${crypto.randomUUID()}${videoExtensionForMimetype(file.mimetype) ?? ""}`);
    },
  }),
  limits: { fileSize: MAX_TRACKED_VIDEO_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!videoExtensionForMimetype(file.mimetype)) {
      return cb(new Error("Unsupported video format"));
    }
    cb(null, true);
  },
});

// A coach/admin authoring a lesson's content page can either paste a link
// (the existing videoUrl convention) or upload a video file directly --
// same upload mechanics as the athlete/skill clip uploads above, just a
// separate directory since this is authored instructional content, not an
// athlete's own captured rep.
const LESSON_VIDEOS_DIR = path.join(UPLOADS_ROOT, "lesson-videos");
fs.mkdirSync(LESSON_VIDEOS_DIR, { recursive: true });

const uploadLessonVideo = multer({
  storage: multer.diskStorage({
    destination: LESSON_VIDEOS_DIR,
    filename: (_req, file, cb) => {
      cb(null, `${crypto.randomUUID()}${videoExtensionForMimetype(file.mimetype) ?? ""}`);
    },
  }),
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!videoExtensionForMimetype(file.mimetype)) {
      return cb(new Error("Unsupported video format"));
    }
    cb(null, true);
  },
});

// A program's own demonstration video on a Forge exercise (shared/schema.ts
// programExerciseVideos). Gated like every other video of a person: it may show an athlete.
const PROGRAM_DEMO_VIDEOS_DIR = path.join(UPLOADS_ROOT, "program-demo-videos");
fs.mkdirSync(PROGRAM_DEMO_VIDEOS_DIR, { recursive: true });
const uploadProgramDemoVideo = multer({
  storage: multer.diskStorage({
    destination: PROGRAM_DEMO_VIDEOS_DIR,
    filename: (_req, file, cb) => {
      cb(null, `${crypto.randomUUID()}${videoExtensionForMimetype(file.mimetype) ?? ""}`);
    },
  }),
  limits: { fileSize: MAX_TRACKED_VIDEO_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!videoExtensionForMimetype(file.mimetype)) {
      return cb(new Error("Unsupported video format"));
    }
    cb(null, true);
  },
});

// A downloadable worksheet/handout attached to a lesson's content page --
// PDF only, kept to a narrow allowlist (never an executable/script type)
// since this ends up served back as a direct download link to any athlete
// enrolled in the class.
const LESSON_ATTACHMENTS_DIR = path.join(UPLOADS_ROOT, "lesson-attachments");
fs.mkdirSync(LESSON_ATTACHMENTS_DIR, { recursive: true });

const uploadLessonAttachment = multer({
  storage: multer.diskStorage({
    destination: LESSON_ATTACHMENTS_DIR,
    filename: (_req, file, cb) => {
      cb(null, `${crypto.randomUUID()}.pdf`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== "application/pdf") {
      return cb(new Error("Only PDF attachments are supported"));
    }
    cb(null, true);
  },
});

// A diagram/photo for a lesson's content page -- same "paste a link or
// upload a file" choice as videoUrl, just appended to imageUrls instead of
// replacing a single field, since a page can carry more than one.
const IMAGE_EXTENSION_BY_MIME: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/svg+xml": ".svg",
};

const LESSON_IMAGES_DIR = path.join(UPLOADS_ROOT, "lesson-images");
fs.mkdirSync(LESSON_IMAGES_DIR, { recursive: true });

const uploadLessonImage = multer({
  storage: multer.diskStorage({
    destination: LESSON_IMAGES_DIR,
    filename: (_req, file, cb) => {
      const ext = IMAGE_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()];
      cb(null, `${crypto.randomUUID()}${ext ?? ""}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!IMAGE_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()]) {
      return cb(new Error("Unsupported image format"));
    }
    cb(null, true);
  },
});

// A coach/team's uploaded logo -- shown in the app header and, once
// branded, in place of the Forge mark throughout that coach's own and
// their athletes' views (see AppShell). SVG is excluded here (unlike lesson
// images) since it's rendered directly in a fixed-size header slot rather
// than a content page -- rasterized formats avoid an uploaded SVG carrying
// unexpected embedded content into that spot.
const TEAM_LOGO_EXTENSION_BY_MIME: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};

const TEAM_LOGOS_DIR = path.join(UPLOADS_ROOT, "team-logos");
fs.mkdirSync(TEAM_LOGOS_DIR, { recursive: true });

const uploadTeamLogo = multer({
  storage: multer.diskStorage({
    destination: TEAM_LOGOS_DIR,
    filename: (_req, file, cb) => {
      const ext = TEAM_LOGO_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()];
      cb(null, `${crypto.randomUUID()}${ext ?? ""}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!TEAM_LOGO_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()]) {
      return cb(new Error("Unsupported image format, use PNG, JPEG, or WebP"));
    }
    cb(null, true);
  },
});

// A single team's own logo override (teams.brandLogoUrl) -- its own
// subdirectory, not TEAM_LOGOS_DIR, so a team's file can be replaced/deleted
// independently of the org-wide logo without any risk of the two colliding
// on disk. Same rasterized-only policy/size limit as the org logo above.
const TEAM_BRANDING_DIR = path.join(UPLOADS_ROOT, "team-branding");
fs.mkdirSync(TEAM_BRANDING_DIR, { recursive: true });

const uploadTeamBrandingLogo = multer({
  storage: multer.diskStorage({
    destination: TEAM_BRANDING_DIR,
    filename: (_req, file, cb) => {
      const ext = TEAM_LOGO_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()];
      cb(null, `${crypto.randomUUID()}${ext ?? ""}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!TEAM_LOGO_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()]) {
      return cb(new Error("Unsupported image format, use PNG, JPEG, or WebP"));
    }
    cb(null, true);
  },
});

// "Report a problem" screenshot -- same rasterized-formats-only reasoning
// as team logos above, gated behind media-url-signing.ts's signed-URL
// scheme (see its GATED_UPLOAD_DIRS) rather than left public, since a
// screenshot of "here's the bug" can just as easily show an athlete's page.
const PROBLEM_REPORTS_DIR = path.join(UPLOADS_ROOT, "problem-reports");
fs.mkdirSync(PROBLEM_REPORTS_DIR, { recursive: true });

const uploadProblemReportPhoto = multer({
  storage: multer.diskStorage({
    destination: PROBLEM_REPORTS_DIR,
    filename: (_req, file, cb) => {
      const ext = TEAM_LOGO_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()];
      cb(null, `${crypto.randomUUID()}${ext ?? ""}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!TEAM_LOGO_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()]) {
      return cb(new Error("Unsupported image format, use PNG, JPEG, or WebP"));
    }
    cb(null, true);
  },
});

// ---------- External waivers: a school's own signed forms ----------
//
// PDF or a photograph of a paper form, because that is what a school actually hands back.
// Half of these arrive as a phone snap of a signed sheet rather than a scan.
const WAIVERS_DIR = path.join(UPLOADS_ROOT, "waivers");
fs.mkdirSync(WAIVERS_DIR, { recursive: true });

const WAIVER_EXTENSION_BY_MIME: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/heic": ".heic",
};

const uploadWaiverFile = multer({
  storage: multer.diskStorage({
    destination: WAIVERS_DIR,
    filename: (_req, file, cb) => {
      const ext = WAIVER_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()];
      cb(null, `${crypto.randomUUID()}${ext ?? ""}`);
    },
  }),
  // Generous next to the 8MB photo limit above: a multi-page participation packet scanned at
  // whatever the school office's copier defaults to is routinely bigger than a screenshot, and
  // bouncing a parent's upload for being a 12MB scan is how a form never arrives at all.
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!WAIVER_EXTENSION_BY_MIME[file.mimetype.split(";")[0].trim().toLowerCase()]) {
      return cb(new Error("Upload a PDF or a photo of the signed form (PNG, JPEG, WebP or HEIC)"));
    }
    cb(null, true);
  },
});

// Every submitter here is already authenticated (requireAuth on the route
// below), so this bounds a compromised/scripted account from flooding the
// admin inbox or filling disk with junk uploads -- same shape as auth.ts's
// login/signup limiters, just keyed by IP since there's no separate
// per-account concern the way credential-stuffing has.
const reportProblemLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many reports submitted. Please try again later." },
});

// A real notification to a real device on every call, so it is bounded --
// generously, since the whole point is retrying it after changing a setting.
const pushTestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many test notifications. Try again in a little while." },
});

// The review-export share link (Phase 5 of docs/video-review-plan.md). The ONLY
// unauthenticated route in the app that touches the filesystem, and the only one where a
// wrong guess is cheap to make and a right one hands over footage of a person -- so it is the
// one place where "the token is unguessable" is not the whole answer. 32 random bytes are not
// brute-forceable, but an unbounded endpoint that does file work per request is a DoS surface
// whether or not the guesses ever land, and the limit costs nothing to a parent opening a link
// their coach sent them.
//
// Generous on purpose: a <video> element range-requests the same URL several times while
// scrubbing, and a limit tight enough to feel like security would break ordinary playback.
const exportShareLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests. Please try again in a few minutes." },
});

function currentUser(req: any) {
  return req.user as {
    id: number;
    role: "coach" | "athlete" | "admin" | "guardian";
    name: string;
    email: string;
    sport?: string | null;
  };
}

// Fans a notification out to a list of recipients with each delivery
// isolated -- one recipient's failure (bad push token, a transient DB
// error) shouldn't reject the whole Promise.all and 500 the request after
// the thing being announced (a post, an assignment) has already been
// saved. Same per-recipient isolation the background job files use for
// their own notify loops.
async function notifyEach<T>(items: T[], deliver: (item: T) => Promise<unknown>): Promise<void> {
  await Promise.all(
    items.map(async (item) => {
      try {
        await deliver(item);
      } catch (err) {
        console.error("Notification fan-out failed for one recipient:", err);
      }
    }),
  );
}

// Org-wide identity (branding, nav customization) is a whole-program
// decision, not day-to-day operational data like the roster/programs/
// exercises the rest of getEffectiveCoachIds widens to every staff
// member -- gated to specifically the primary coach so an assistant
// can't repaint the whole program's colors or hide tabs for everyone.
// ONE RULE, TWO SENTENCES. The billing routes needed the same check and a different thing to
// say: "Only the primary coach can change this" reads wrong in front of a card, where what the
// assistant needs to know is who to ask. A second copy of the check is how the two stop
// agreeing, so the message is the parameter and the rule is not.
/** THE ONE COMPARISON. Every "is this the primary coach" question in the app resolves here, so
 *  the rule cannot drift between the middleware that guards a page and the middleware that
 *  guards a card. getEffectiveCoachIds puts the primary first; a solo coach is their own
 *  primary and passes. */
async function isPrimaryCoach(userId: number): Promise<boolean> {
  const coachIds = await storage.getEffectiveCoachIds(userId);
  return coachIds[0] === userId;
}

function primaryCoachOnly(message: string) {
  return async function (req: any, res: any, next: any) {
    const user = currentUser(req);
    if (!(await isPrimaryCoach(user.id))) {
      return res.status(403).json({ message });
    }
    next();
  };
}

/** What an assistant is told in front of anything that costs the program money. One sentence,
 *  one place: the checkout guard and the add-on lifecycle guard say the same thing because it is
 *  the same fact about who decides. */
const HEAD_COACH_OWNS_THE_MONEY = "Your head coach looks after the program's plan and add-ons.";

const requirePrimaryCoach = primaryCoachOnly("Only the primary coach can change this");

/** THE PROGRAM'S MONEY IS THE PRIMARY COACH'S, AND IT WAS NOT GATED AT ALL (found 2026-10-11).
 *
 * Both coach checkouts charged the SESSION user and wrote the purchase to the SESSION user's
 * row -- `createCoachSubscriptionCheckout(user.id, ...)`, `addCoachBillingAddOn(user.id, ...)`
 * -- while every read of either resolves off the PRIMARY's row: getEntitlementsForCoach takes
 * `coachIds[0]`, and ownsCoachesCorner looks the primary up explicitly. So an assistant coach
 * could pay the band price, or $19.99 for Coaches Corner, and the program would be granted
 * nothing: the band and the add-on landed somewhere no entitlement looks.
 *
 * Not a direct-POST hole either. /coach/billing draws the Subscribe button and the Coaches
 * Corner buy button for any staff coach, because that page never asked -- `user.isPrimaryCoach`
 * is on the session user and only coach/branding.tsx reads it. An assistant could do this by
 * tapping. */
const requirePrimaryCoachForBilling = primaryCoachOnly(HEAD_COACH_OWNS_THE_MONEY);

// Entitlements are always resolved from the org's primary coach (billing
// lives on that row, same as branding) -- see server/billing.ts. Safe to
// call from any staff member's request, not just the primary's.
async function getEntitlementsForCoach(coachId: number): Promise<Entitlements> {
  const coachIds = await storage.getEffectiveCoachIds(coachId);
  const [primary, activeSeats] = await Promise.all([
    storage.getUser(coachIds[0]),
    storage.getRosterSeatCountForCoach(coachIds[0]),
  ]);
  return getEntitlements(primary!, activeSeats);
}

/* IS ANYBODY PAYING FOR THIS PROGRAM. Added 2026-11-13 (Scott: "fix 1, 2 and 3").
 *
 * The camera, the skills side and the coach AI tools used to open on `role === "coach"` alone,
 * and for an athlete on "has a coach" alone -- so a coach account that never bought a plan was a
 * free AI Coach + Video, and (there being no roster cap) could hand the camera to any number of
 * athletes for nothing. Resolved off the PRIMARY coach like every other program entitlement, so
 * an assistant reads the program's answer. A new coach's 14-day sign-up trial counts, the same
 * way a Free Agent's does. An admin is never a customer. */
async function coachPlanIsActive(coachId: number): Promise<boolean> {
  if (testingUnlockAllPaywalls) return true;
  const coachIds = await storage.getEffectiveCoachIds(coachId);
  const primary = await storage.getUser(coachIds[0]);
  if (!primary) return false;
  if (primary.role === "admin") return true;
  if (coachPlanIsPaidFor(primary)) return true;
  const sub = await storage.getSubscriptionForUser(primary.id);
  return (
    sub?.accountType === "coach" &&
    sub.status === "trialing" &&
    sub.trialEndsAt != null &&
    sub.trialEndsAt.getTime() > Date.now()
  );
}

/** MAY THIS COACH USE THEIR OWN PAID TOOLS -- the camera, skill recording, the coach AI routes,
 * the digest. The program's live plan, OR this coach's own comp switch (isBetaAccount, which the
 * exempt list on More -> Billing sets). Added 2026-11-15: an assistant coach on the exempt list
 * was refused all four whenever the head coach had no plan, because coachPlanIsActive reads the
 * PRIMARY's row only. Deliberately NOT used by athleteHasPayingCoach: an athlete's camera follows
 * the PROGRAM's plan, so comping one assistant comps that assistant and nobody on the roster. */
async function coachMayUseOwnTools(coachId: number): Promise<boolean> {
  if (await coachPlanIsActive(coachId)) return true;
  const self = await storage.getUser(coachId);
  return self?.isBetaAccount === true;
}

/** True when at least one coach this athlete is ACTIVELY on the roster of has a live plan. */
async function athleteHasPayingCoach(athleteId: number): Promise<boolean> {
  const coaches = await storage.getCoachesForAthlete(athleteId);
  for (const coach of coaches) {
    if (await coachPlanIsActive(coach.id)) return true;
  }
  return false;
}

export const COACH_PLAN_INACTIVE_FOR_COACH =
  "Your program's Forge plan isn't active, so the camera, skill sessions and AI tools are paused. Everything you have saved is still here.";
export const COACH_PLAN_INACTIVE_FOR_ATHLETE =
  "Your coach's Forge plan isn't active, so the camera and skill sessions are paused. Everything you have recorded is still here, and they open again when your coach's plan does.";

function coachPlanInactiveRefusal(res: any, role: string) {
  // 403, never 402 with freeAgentPaywall: the client draws "See plans" off that, and neither of
  // these people can buy their way out on that screen -- the plan is the program's.
  return res.status(403).json({
    message: role === "athlete" ? COACH_PLAN_INACTIVE_FOR_ATHLETE : COACH_PLAN_INACTIVE_FOR_COACH,
    coachPlanInactive: true,
  });
}

/** On every coach route that spends on AI. An admin passes; a coach needs a live plan. */
async function requireActiveCoachPlan(req: any, res: any, next: any) {
  const user = currentUser(req);
  if (user.role !== "coach") return next();
  if (await coachMayUseOwnTools(user.id)) return next();
  return coachPlanInactiveRefusal(res, "coach");
}

// The single gate for every Free Agent AI route below (program building AND
// the general AI chat coach) -- true iff this athlete currently has zero
// coaches. Once they join a team, the coach is their guidance now, not the
// AI -- this rejects rather than just hiding a nav link client-side, so a
// stale bookmark/tab open from before they joined a coach can't keep using
// it. This is also exactly where a future paywall plugs in (isFreeAgent &&
// hasPaid) without touching any of the routes that call it.
/** True once this athlete is on anybody's roster. The read half of
 * requireFreeAgent below, for the two AI endpoints the client fires on its
 * own (readiness, weekly digest) where a 403 would be a rendered error
 * rather than an answer -- those return null instead, which both already
 * do when AI isn't configured, so the client needs no new branch. */
async function athleteHasCoach(athleteId: number): Promise<boolean> {
  const coaches = await storage.getCoachesForAthlete(athleteId);
  return coaches.length > 0;
}

// Note the wording. This guard sits on 46 routes and only some of them are AI
// -- the exercise library, the program library, self-assignment, the schedule
// preview and the nutrition-target editor are all plain CRUD, and the nutrition
// route's own comment says so in as many words ("manual data entry, not an AI
// capability"). Calling every one of them an AI feature told a coached athlete
// trying to edit their own macros that macros are AI, which is both wrong and
// confusing in a way that invites a support message. What is actually true of
// all 46 is that having a coach is what closes them, because the coach owns
// that decision now.
async function requireFreeAgent(req: any, res: any, next: any) {
  const user = currentUser(req);
  const coaches = await storage.getCoachesForAthlete(user.id);
  if (coaches.length > 0) {
    return res.status(403).json({
      message: "Your coach manages this for you now, it's only self-serve while you don't have one.",
    });
  }
  next();
}

// A set entry carries tracked (camera-derived) data the moment any one of
// these headline fields is set -- each is the one field every tracker's own
// summarize function always populates for a real capture (formCheckVideoUrl
// for a saved clip, peakVelocityMps for a lift, jumpHeightCm for a jump,
// swingSeparationDeg for a swing/rotation capture), so checking these four
// catches every tracking mode without needing to enumerate every optional
// metric field setLogInputSchema carries.
// Four headline fields was the first version, and it let a save carrying kettlebell, med-ball,
// horizontal-load or skeleton-frame data past the opt-out when those four were null -- so the
// test is EVERY camera-derived column (shared/schema.ts classifies them; a new capture mode
// cannot skip this) plus the clip itself (2026-10-24 audit).
/** A value that holds something. An empty list or an empty object is not camera data: the
 *  workout screen sends `medBallRepBreakdown: []` on EVERY set, and while this test read
 *  `!= null` that empty list made every typed set look like a camera set -- so an athlete with
 *  tracking off (every minor whose parent has not given the video consent) had EVERY save of
 *  their workout refused with 403, and nothing they typed was kept (Sophia, 2026-12-29). */
function holdsData(value: unknown): boolean {
  if (value == null) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value as object).length > 0;
  return true;
}

function setHasTrackedData(set: Record<string, unknown>): boolean {
  if (holdsData(set.formCheckVideoUrl)) return true;
  return CAMERA_DERIVED_SET_COLUMNS.some((column) => holdsData(set[column]));
}

/** Camera columns a save may leave out to mean "keep what is stored" (submitWorkoutLog carries
 *  the stored value forward for an absent key, and an explicit null clears it). */
const CAMERA_COLUMNS_KEPT_WHEN_ABSENT: ReadonlySet<string> = new Set([
  "skeletonFrames",
  "skeletonFramesPath",
  "barPathTrace",
  "armPathTrace",
  "trackingDiagnostics",
]);

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The set with its NEW camera data taken out and everything typed kept. For an athlete whose
 *  camera tracking is off, camera data that arrives now is not kept; the weight, reps, RPE and
 *  notes always are (Rule #1), and so is every camera number the set ALREADY holds: turning
 *  tracking off stops collection, it does not delete what was measured before, and opening an
 *  old day saves it (storage.ts says the same of the traces at captureField). `stored` is the
 *  set as the database holds it, or undefined for a set that is not stored yet. `dropped` says
 *  whether anything new was taken out. */
function withoutNewCameraData<T extends Record<string, unknown>>(
  set: T,
  stored: Record<string, unknown> | undefined,
): { set: T; dropped: boolean } {
  const columns = ["formCheckVideoUrl", ...CAMERA_DERIVED_SET_COLUMNS];
  const copy: Record<string, unknown> = { ...set };
  const dropped = columns
    .filter((column) => column in copy)
    .map((column) => {
      const isNew = holdsData(copy[column]) && !sameValue(copy[column], stored?.[column]);
      if (CAMERA_COLUMNS_KEPT_WHEN_ABSENT.has(column)) delete copy[column];
      else copy[column] = stored?.[column] ?? null;
      return isNew;
    })
    .some(Boolean);
  return { set: copy as T, dropped };
}

// Server-side backstop for a parent's request to stop future camera-tracking
// collection (see users.trackingOptOut's own comment) -- checked fresh
// against the DB, not the session's cached user object, so an admin/coach
// flipping this mid-session takes effect on the athlete's very next tracked
// save rather than only after their next login. Only blocks the tracked
// portion of a submission; a plain (non-tracked) set/log still goes through
// untouched, since the parent's concern is the camera data, not whether
// their kid can log a workout at all.
async function isTrackingOptedOut(athleteId: number): Promise<boolean> {
  const athlete = await storage.getUser(athleteId);
  return Boolean(athlete?.trackingOptOut);
}
const TRACKING_OFF_MESSAGE =
  "Camera-tracking collection is turned off for this athlete at a parent/guardian's request.";

// TestFlight-phase-only bypass -- flips every paywall below open for every
// account, not just the specific comped demo accounts below, so real
// testers get the full app instead of hitting an artificial paywall with no
// way to actually pay through it yet. Nothing else about the paywalls
// changes: every entitlement check, route, and UI locked-state stays
// exactly what it'll be once real billing exists -- this is the one flag to
// flip back (unset PAYWALLS_DISABLED, or set it to anything other than
// "true") when it's time to actually enforce paywalls again. Defaults to
// enforced (false) so forgetting to set the env var never accidentally
// unlocks a live paid product.
const testingUnlockAllPaywalls = process.env.PAYWALLS_DISABLED === "true";

// Strength and Skills are two totally separate paid upgrades for a Free
// Agent -- paying for one never unlocks the other. "video" is the third:
// camera-tracking video specifically (recording/saving a clip, and the AI
// form-check that reads it) -- the actual per-athlete cost driver of the
// three, which is exactly why it's its own entitlement instead of folding
// into strengthAi. Keep this a plain union (not a DB enum) since it's
// purely a route-gating concept, not stored data.
type AiEntitlement = "strengthAi" | "skillsAi" | "video";

// EMPTY since 2026-10-11: the seeded demo Free Agent that used to sit here is retired (Scott:
// "scrub every data point that has ever existed for the beta accounts"), and no real account is
// comped by address. The mechanism stays -- an entry is an address with every entitlement switched
// on regardless of what it holds, which is why the list is empty and adding to it is a decision.
const COMPED_FREE_AGENT_ENTITLEMENTS: Record<string, Set<AiEntitlement>> = {};

// The future paywall requireFreeAgent's own comment anticipates: nothing
// sets either entitlement true yet (no billing exists), so every route
// gated behind requirePaidAiAccess is a hard block for a Free Agent until
// that's built -- change only this function once real billing exists.
// Exercise substitution is deliberately never gated by this (see the
// swap-exercise routes below) so a Free Agent keeps that one AI feature
// even while everything requiring a paid entitlement is paywalled.
async function hasAthletePaidForAiAccess(
  athleteId: number,
  email: string,
  entitlement: AiEntitlement,
): Promise<boolean> {
  if (testingUnlockAllPaywalls) return true;
  // THE ADMIN'S OWN COMP TICK MEANS WHAT THE PANEL SAYS IT MEANS (2026-10-15).
  //
  // isBetaAccount is the one per-account switch an admin sets deliberately, and the billing
  // panel's own label reads "Exempt from every paywall, whatever the tier above says". The
  // ADD-ON gates have always honoured it (getFreeAgentEntitlements returns the unlimited set),
  // and this one -- the camera, the skills side and the AI chat -- never consulted it, so a
  // comped athlete got every add-on and none of the three things anybody comps an account FOR.
  // Found by the 2026-10-14 audit panel reading the two gates side by side.
  const comped = await storage.getFreeAgentBillingAccount(athleteId);
  if (comped?.isBetaAccount) return true;
  // A TRIAL IS FULL ACCESS, and it is the one thing the subscription ROW decides.
  //
  // storage.createTrialSubscription writes tier "base" with status "trialing", so a trial cannot
  // resolve through a SKU the athlete has not bought yet; it is answered here, first, and only
  // while the money switch is on (a trial is a sales device, and there is no sale with it off).
  if (BILLING_LIVE) {
    const sub = await storage.getSubscriptionForUser(athleteId);
    // AND IT HAS TO HAVE NOT RUN OUT, which this did not ask until 2026-10-11.
    //
    // createTrialSubscription stamps trialEndsAt fourteen days out and server/auth.ts creates
    // the row at EVERY self-serve signup, so "status is trialing" was true for every Free Agent
    // who ever signed themselves up -- and nothing in the repo ever moved a row off that status
    // except a Stripe or Apple webhook keyed on an external id a trial row does not have, and
    // there is no expiry job. trialEndsAt was written and read by nothing. So from the night
    // BILLING_LIVE was set, this branch handed the camera, the skills library and the AI coach
    // to every self-serve account, free and permanently, and no new Free Agent had any reason
    // to buy a tier. The branch had been inert since 2026-09-05 behind the switch, which is why
    // no test and no session ever met it.
    //
    // A NULL trialEndsAt IS EXPIRED, NOT OPEN. The column is nullable and the status column
    // DEFAULTS to "trialing" (shared/schema.ts), so any row written without an explicit end
    // date would otherwise be a permanent trial again by omission -- the same hole with a
    // different cause. Fail closed: a trial is live only while there is a date and it is in the
    // future.
    const trialing =
      sub?.accountType === "free_agent" &&
      sub.status === "trialing" &&
      sub.trialEndsAt != null &&
      sub.trialEndsAt.getTime() > Date.now();
    if (trialing) return true;
  }
  // EVERYTHING ELSE IS THE TIER ON FILE, WHATEVER THE SUBSCRIPTION ROW SAYS (2026-10-11).
  //
  // Until this night the live branch first demanded an ACTIVE subscription row and only then
  // read the tier -- so an admin assigning AI Coach + Video on More -> Users to an account with
  // no row, or with a cancelled one, assigned nothing: the camera and the skills side stayed
  // refused with "tier_excludes_camera" while the upgrade screen showed the tier as current.
  // Found on the App Review athlete the first time the launch audit assigned it a tier, after
  // Scott's live Stripe purchase and cancellation had left it a cancelled row; an account with
  // no row at all (every admin assignment ever made) was refused the same way. The row's
  // status is not a second opinion on the tier: the Stripe webhook and the Apple
  // expired/revoked/refund path CLEAR freeAgentTier when a purchase lapses (billing.ts,
  // applyAppleServerNotification), so a tier that is on file is either a live purchase or an
  // admin's deliberate grant, and both are honoured.
  // A TIER ON FILE IS HONOURED WHETHER OR NOT THE MONEY SWITCH IS ON.
  //
  // Until 2026-10-08 this line was the whole of the not-live branch, so with BILLING_LIVE off
  // every Free Agent was refused the camera, the skills side and the AI chat REGARDLESS of what
  // they held -- only the one hardcoded demo address got through. That is the right default for
  // an account with nothing on file (nobody should get a paid feature because billing is off),
  // and it was wrong for an account that HAS a tier, because of where freeAgentTier comes from:
  // nothing writes it but an admin assigning one on /admin/billing, or a verified purchase
  // (server/billing.ts' Stripe webhook and applyAppleIapVerification).
  //
  // So a TestFlight tester who bought AI Coach + Video in the StoreKit sandbox -- which is what
  // builds 612 to 614 were cut to prove -- had the purchase verified, the row written, and the
  // upgrade screen marking it as their current plan (build 613), and still saw no record button.
  // That is precisely the "numbers on screen, video gone ... a paywall that reads as a bug"
  // failure cameraAccessFor's own comment says it exists to prevent, arriving by a different
  // door. It also made the launch audit's "three Free Agents, one per tier, each seeing exactly
  // its tier" row unrunnable before launch day, since the only way to see a tier at all was to
  // turn the money on platform-wide.
  //
  // This GRANTS only what an admin or a verified purchase put on the account, and a tier is null
  // for every account that has neither, so nothing any real account sees today changes.
  const assigned = await storage.getFreeAgentBillingAccount(athleteId);
  if (assigned?.freeAgentTier) return tierGrants(assigned.freeAgentTier, entitlement);
  return COMPED_FREE_AGENT_ENTITLEMENTS[email]?.has(entitlement) ?? false;
}

/** The three Free Agent gates read off a resolved tier.
 *
 * ONE function, TWO callers -- the money-on branch above and the tier-on-file branch below it --
 * for the reason cameraAccessFor's own comment gives about itself: two copies of a mapping this
 * shape drift silently, and the drift is only ever visible to the athlete it strands mid-set.
 *
 * SKILLS HAS ITS OWN FLAG, AND IT USED TO RIDE ON hasAiChat. A skill session is largely a CAMERA
 * session -- sprint timing and mechanics scoring are the whole of what a skill drill measures --
 * so skills belong with video form-check, not with the chat coach. Riding on hasAiChat put the
 * camera-dependent half of the product inside the one tier explicitly sold without camera
 * access. See FreeAgentTierDef.hasSkills.
 */
function tierGrants(freeAgentTier: string | null, entitlement: AiEntitlement): boolean {
  const entitlements = entitlementsForFreeAgentTier(freeAgentTier);
  if (entitlement === "video") return entitlements.hasVideoFormCheck;
  if (entitlement === "skillsAi") return entitlements.hasSkills;
  return entitlements.hasAiChat;
}

// Gates the "full function" AI features -- program builder chat/draft, AI
// form-check, nutrition Q&A, and the general chat coach behind "strengthAi";
// the Skills side's equivalent features behind "skillsAi" -- for a Free
// Agent specifically. Only meaningful stacked after requireFreeAgent, which
// already guarantees the caller has zero coaches by the time this runs -- a
// coached athlete never reaches either paywall at all, they're already
// rejected upstream.
function requirePaidAiAccess(entitlement: AiEntitlement) {
  return async function (req: any, res: any, next: any) {
    const user = currentUser(req);
    const hasPaid = await hasAthletePaidForAiAccess(user.id, user.email, entitlement);
    if (!hasPaid) {
      const message =
        entitlement === "skillsAi"
          ? "The skills library is part of AI Coach + Video. Upgrade to unlock it."
          : entitlement === "video"
            ? "Camera-tracking video is part of AI Coach + Video. Upgrade to unlock it."
            : "The AI coach is a paid upgrade -- exercise substitution stays free on every plan.";
      return res.status(402).json({
        message,
        freeAgentPaywall: true,
        entitlement,
      });
    }
    next();
  };
}

/** MAY THIS ATHLETE LOG A MEAL BY PHOTO (2026-12-04). Scott: "So we should add the photo food
 * logging, that is just a quick thing". The one AI feature a COACHED athlete gets, as an exception
 * to the 2026-10-10 rule that a coached athlete gets no AI: reading a plate is a logging shortcut,
 * not coaching. A coached athlete is covered by their coach's live plan, as the camera is (a tier
 * they hold themselves still counts). A Free Agent needs a plan with the AI coach, as before. The
 * chat coach, the AI form check and the weekly summary stay Free Agent only. */
export type MealPhotoAccess = {
  allowed: boolean;
  reason: "coached_athlete" | "entitled" | "coach_plan_inactive" | "tier_excludes_ai";
};
async function mealPhotoAccessFor(user: { id: number; email: string }): Promise<MealPhotoAccess> {
  const coached = await athleteHasCoach(user.id);
  if (coached && (await athleteHasPayingCoach(user.id))) return { allowed: true, reason: "coached_athlete" };
  if (await hasAthletePaidForAiAccess(user.id, user.email, "strengthAi")) return { allowed: true, reason: "entitled" };
  return { allowed: false, reason: coached ? "coach_plan_inactive" : "tier_excludes_ai" };
}

export const MEAL_PHOTO_COACH_PLAN_INACTIVE =
  "Your coach's Forge plan isn't active, so logging a meal by photo is paused. Barcode, search and manual entry still work.";

const MEAL_PHOTO_FORBIDDEN = 403;
const MEAL_PHOTO_PAYMENT_REQUIRED = 402;

async function requireMealPhotoAccess(req: any, res: any, next: any) {
  const access = await mealPhotoAccessFor(currentUser(req));
  if (access.allowed) return next();
  if (access.reason === "coach_plan_inactive") {
    // 403, never 402 with freeAgentPaywall: the plan is the program's, not theirs to buy here.
    return res.status(MEAL_PHOTO_FORBIDDEN).json({ message: MEAL_PHOTO_COACH_PLAN_INACTIVE, coachPlanInactive: true });
  }
  return res.status(MEAL_PHOTO_PAYMENT_REQUIRED).json({
    message: "Logging a meal by photo is part of the AI Coach plans. Barcode, search and manual entry stay on every plan.",
    freeAgentPaywall: true,
    entitlement: "strengthAi",
  });
}

// Camera-tracking access -- recording/saving a clip and the AI form-check that reads it. Distinct
// from requireFreeAgent, which only asks "do you have a coach". See shared/video-retention.ts for
// the separate cap a coached athlete's video is already bounded by.
export type CameraAccess = {
  allowed: boolean;
  /** Why, in a form the client can branch on without re-deriving the rule. */
  reason: "coach_or_admin" | "coached_athlete" | "entitled" | "tier_excludes_camera" | "coach_plan_inactive";
};

/**
 * THE ONE ANSWER TO "MAY THIS PERSON USE THE CAMERA", asked by both the route gate below and
 * the client.
 *
 * It exists as a function rather than living inline in the middleware because the UI needs the
 * same answer and must not re-derive it. Before this, the client did not ask at all: the record
 * button was drawn whenever an exercise had a tracking level, so a Basic or AI Coach Free Agent
 * saw the button, filmed a set, watched it analyse, and only then hit a 402 when the clip tried
 * to upload. They got the numbers on screen and lost the video -- the worst possible order, and
 * a paywall that reads as a bug.
 *
 * Two copies of a rule this shape would drift silently, and the drift is only visible to the
 * person it strands mid-set. One function, two callers.
 */
async function cameraAccessFor(user: { id: number; email: string; role: string }): Promise<CameraAccess> {
  // A coach or admin filming their own training is not a Free Agent deciding
  // whether to pay for video: they already pay for (or are) the platform, and
  // /coach/my and /admin/my render the very same workout page with the very same
  // tracker dialogs. Without this they reached the tracker, recorded, analysed,
  // and then got "And the video didn't save either: Forbidden".
  if (user.role === "admin") return { allowed: true, reason: "coach_or_admin" };
  if (user.role === "coach") {
    return (await coachMayUseOwnTools(user.id))
      ? { allowed: true, reason: "coach_or_admin" }
      : { allowed: false, reason: "coach_plan_inactive" };
  }
  // A coached athlete's video is bounded by their team's retention cap rather than by a Free
  // Agent tier, so the tier question never arises for them.
  // A coached athlete films on the PROGRAM's plan, so the program has to have one. A tier the
  // athlete holds themselves (bought before they joined) is still honoured below.
  const coached = await athleteHasCoach(user.id);
  if (coached && (await athleteHasPayingCoach(user.id))) return { allowed: true, reason: "coached_athlete" };
  const hasPaid = await hasAthletePaidForAiAccess(user.id, user.email, "video");
  if (hasPaid) return { allowed: true, reason: "entitled" };
  return { allowed: false, reason: coached ? "coach_plan_inactive" : "tier_excludes_camera" };
}

export type SkillsAccess = {
  /** May they OPEN the skills side -- their programs, their history, the drill library. */
  allowed: boolean;
  /** May they START something new -- log a set, complete a drill day, record a session. */
  canRecord: boolean;
  reason:
    | "coach_or_admin"
    | "coached_athlete"
    | "entitled"
    | "held_seat_history_only"
    | "coach_plan_inactive"
    | "tier_excludes_skills";
};

/**
 * MAY THIS PERSON USE THE SKILLS SIDE -- skill programs, the Skill Bank, timed skill sessions.
 *
 * Deliberately the same three-branch shape as cameraAccessFor, and for the same reasons: a coach
 * or admin self-training reaches the same pages, a coached athlete's skills come from their coach
 * rather than from a tier, and only a Free Agent's access depends on what they bought. Written as
 * a sibling rather than folded into one function with a mode flag, because the two answer
 * different questions and a shared implementation would make "turn skills back on for AI Coach"
 * a change that silently also moved the camera.
 *
 * Skills sit with the camera tier because a skill drill IS a camera measurement. See
 * FreeAgentTierDef.hasSkills.
 */
async function skillsAccessFor(user: { id: number; email: string; role: string }): Promise<SkillsAccess> {
  if (user.role === "admin") return { allowed: true, canRecord: true, reason: "coach_or_admin" };
  if (user.role === "coach") {
    // The library and the history stay open (a coach builds skill programs for a roster with
    // them); what a plan buys is RECORDING, which is the camera.
    return (await coachMayUseOwnTools(user.id))
      ? { allowed: true, canRecord: true, reason: "coach_or_admin" }
      : { allowed: true, canRecord: false, reason: "coach_plan_inactive" };
  }
  // THE SEATS, NOT athleteHasCoach(), AND THAT IS THE WHOLE OF THE OFF-SEASON CARVE-OUT.
  // getCoachSeatsForAthlete is the raw relationship -- every seat, parked or not -- so it is the
  // one read that can tell a PARKED seat from no seat at all, which athleteHasCoach cannot
  // (it resolves through getCoachesForAthlete, where isNull(heldAt) has already dropped the
  // parked ones). Same read classGateFor uses, for the same reason.
  const seats = await storage.getCoachSeatsForAthlete(user.id);
  const activelyCoached = seats.some((seat) => seat.heldAt == null);
  if (activelyCoached && (await athleteHasPayingCoach(user.id))) {
    return { allowed: true, canRecord: true, reason: "coached_athlete" };
  }
  // PAID IS ASKED BEFORE PARKED, deliberately: a parked athlete who holds AI Coach + Video is
  // paying for the skills side themselves and gets all of it, recording included. Asking about
  // the hold first would take away what they bought -- the same ordering, and the same argument,
  // as the All Classes add-on being resolved ahead of the coach in classGateFor.
  const hasPaid = await hasAthletePaidForAiAccess(user.id, user.email, "skillsAi");
  if (hasPaid) return { allowed: true, canRecord: true, reason: "entitled" };
  // A PARKED SEAT KEEPS WHAT THE PROGRAM ALREADY GAVE THEM (shared/roster-hold.ts, question 4's
  // carve-out, one surface over from the class gate). Their coach paid for the sprints and
  // mechanics drills already on file, so the off season is not the moment those stop opening --
  // and unlike a Free Agent who never held a tier, this athlete HAS recorded sessions, which is
  // exactly the distinction. New recording is a capability and is bought; history is theirs.
  // Coached, and nobody is paying for the program: what they recorded stays readable, the
  // same shape as a parked seat, and for the same reason -- it is theirs.
  if (activelyCoached) return { allowed: true, canRecord: false, reason: "coach_plan_inactive" };
  if (seats.length > 0) {
    return { allowed: true, canRecord: false, reason: "held_seat_history_only" };
  }
  return { allowed: false, canRecord: false, reason: "tier_excludes_skills" };
}

// Gates the skills side for a Free Agent, passing a coached athlete and a self-training coach
// through untouched -- see skillsAccessFor. Stacked on routes that BOTH populations reach; the
// Free-Agent-only skill routes use requirePaidAiAccess("skillsAi") directly, since
// requireFreeAgent has already established there is no coach by the time they run.
async function requireSkillsAccess(req: any, res: any, next: any) {
  const user = currentUser(req);
  const access = await skillsAccessFor(user);
  if (!access.allowed) {
    return res.status(402).json({
      message: "Skills are part of the AI Coach + Video plan for Free Agents.",
      freeAgentPaywall: true,
      entitlement: "skillsAi",
    });
  }
  next();
}

/**
 * Gates STARTING something new on the skills side, where requireSkillsAccess gates OPENING it.
 *
 * Two gates rather than one because the off-season hold made the question two questions: a parked
 * athlete may read the sprint times and mechanics scores their coach's program already produced,
 * and may not record more until somebody is paying again. Everybody else answers both the same
 * way, which is why this is a second middleware on four routes rather than a parameter on the
 * first -- the four WRITES are a closed set a reader can see, and a flag would put the
 * read/write distinction inside a function call where a new route would inherit whichever
 * default it was given.
 *
 * The refusal says which of the two states the caller is in, because they want different things
 * done about them: a tier-excluded Free Agent buys the plan, and a parked athlete asks their coach
 * to bring them back -- a "See plans" button is the wrong answer for the second, and
 * `freeAgentPaywall` is what the client reads to draw one.
 */
async function requireSkillsRecording(req: any, res: any, next: any) {
  const user = currentUser(req);
  const access = await skillsAccessFor(user);
  if (!access.canRecord) {
    if (access.reason === "coach_plan_inactive") return coachPlanInactiveRefusal(res, user.role);
    if (access.reason === "held_seat_history_only") {
      return res.status(403).json({
        message:
          "Your coach has you on hold for the off season. Your past sessions stay here; ask them to bring you back to record a new one.",
        heldSeat: true,
      });
    }
    return res.status(402).json({
      message: "Skills are part of the AI Coach + Video plan for Free Agents.",
      freeAgentPaywall: true,
      entitlement: "skillsAi",
    });
  }
  next();
}

// Gates camera-tracking VIDEO specifically -- see cameraAccessFor above for the rule and why it
// is shared with the client. Unlike requirePaidAiAccess, this is meant to run WITHOUT
// requireFreeAgent stacked first, since it has to branch on coach status itself.
async function requireVideoTrackingAccess(req: any, res: any, next: any) {
  const user = currentUser(req);
  const access = await cameraAccessFor(user);
  if (!access.allowed) {
    if (access.reason === "coach_plan_inactive") return coachPlanInactiveRefusal(res, user.role);
    return res.status(402).json({
      message: "Camera-tracking video is part of AI Coach + Video. Upgrade to unlock it.",
      freeAgentPaywall: true,
      entitlement: "video",
    });
  }
  next();
}

// Gates one specific sport-specialist coach (Golf Swing/Hitting/Pitching)
// behind its own add-on purchase -- a wholly separate dimension from
// requirePaidAiAccess above (a Free Agent can own strengthAi/skillsAi and
// still have zero sport-specialist coaches, or vice versa). Only meaningful
// stacked after requireFreeAgent, same as requirePaidAiAccess. Reads
// :addOnId from the route param (rather than being called per-sport like
// requirePaidAiAccess's per-entitlement factory) since all three coaches
// share one route shape -- validates it against FREE_AGENT_ADD_ON_ORDER
// first so an unknown id 404s instead of silently falling through the
// ownership check as "not owned."
/**
 * WHICH SPORT COACHES MAY THIS ATHLETE OPEN -- the one place the question is answered, for the
 * route gate below AND for the UI, which asks it over HTTP rather than working it out again.
 *
 * It used to be answered twice and differently. This gate read isBetaAccount off the user row;
 * the Sport Coaches page read `user.isBetaAccount ? all : user.freeAgentAddOns` out of the
 * /api/auth/me payload. Both spellings of "beta" agreed, which is what hid the rest of the
 * disagreement: an active redeemed trial and BILLING_ENFORCEMENT_ENABLED being off BOTH unlock
 * everything server-side (see getFreeAgentEntitlements) and neither had any effect on the page.
 * A trialing athlete saw three "Not in your plan" cards for three coaches the server would have
 * let them chat to. Same rule CLAUDE.md states for the camera: the client never re-derives it.
 *
 * Resolution goes through getFreeAgentEntitlements so the beta flag, the trial and the
 * enforcement switch are applied in exactly one place, by the same short-circuit every other
 * Free Agent entitlement gets.
 */
export type SportCoachAccess = {
  /** Every add-on, always -- an absent key reads as undefined, and every gate here requires an
   * explicit true. */
  addOns: Record<FreeAgentAddOnId, boolean>;
  /** Why they are all on, when they are, so a surface can say "free while Forge is in beta"
   * instead of implying a purchase that never happened. */
  reason: "comped" | "entitlements";
};

async function sportCoachAccessFor(user: {
  id: number;
  email: string;
  role?: string | null;
}): Promise<SportCoachAccess> {
  const allOn = Object.fromEntries(FREE_AGENT_ADD_ON_ORDER.map((id) => [id, true])) as Record<
    FreeAgentAddOnId,
    boolean
  >;

  /* WITHDRAWN ADD-ONS ARE CLOSED HERE, at the one place the question is answered, so no surface
   * can be the one that forgot. An admin keeps them, because testing them is the thing standing
   * between withdrawn and offered -- see WITHDRAWN_ADD_ONS.
   *
   * Applied AFTER the comped and entitlement short-circuits rather than before, so it also
   * overrides beta and an active trial: those exist to unlock what Forge means to sell, and a
   * feature nobody has tested is not that. */
  const closeWithdrawn = (addOns: Record<FreeAgentAddOnId, boolean>) => {
    if (user.role === "admin") return addOns;
    const out = { ...addOns };
    for (const id of WITHDRAWN_ADD_ONS) out[id] = false;
    return out;
  };

  /* The demo accounts' All Classes answer is the purchase record alone -- see
   * DEMO_ACCOUNTS_ALWAYS_SOLD_TO. Applied last so neither comp branch can reopen it. */
  const lockDemo = async (result: SportCoachAccess): Promise<SportCoachAccess> => {
    if (!DEMO_ACCOUNTS_ALWAYS_SOLD_TO.has(user.email)) return result;
    const account = await storage.getFreeAgentBillingAccount(user.id);
    const owned = addOnIsActive(account?.freeAgentAddOns, account?.addOnTerms, ALL_CLASSES_ADD_ON_ID);
    return { addOns: { ...result.addOns, [ALL_CLASSES_ADD_ON_ID]: owned }, reason: owned ? "entitlements" : result.reason };
  };

  if (testingUnlockAllPaywalls) return lockDemo({ addOns: closeWithdrawn(allOn), reason: "comped" });
  if (COMPED_FREE_AGENT_ENTITLEMENTS[user.email]) {
    return lockDemo({ addOns: closeWithdrawn(allOn), reason: "comped" });
  }
  const account = await storage.getFreeAgentBillingAccount(user.id);
  const entitlements = getFreeAgentEntitlements(
    account ?? { freeAgentTier: null, freeAgentAddOns: null, isBetaAccount: false, trialExpiresAt: null },
  );
  return lockDemo({ addOns: closeWithdrawn(entitlements.addOns), reason: "entitlements" });
}

async function requireFreeAgentAddOn(req: any, res: any, next: any) {
  const addOnId = req.params.addOnId as string;
  if (!(SPORT_COACH_ADD_ON_IDS as string[]).includes(addOnId)) {
    return res.status(404).json({ message: "No such sport coach" });
  }
  const sessionUser = currentUser(req);
  const access = await sportCoachAccessFor(sessionUser);
  if (access.addOns[addOnId as FreeAgentAddOnId] !== true) {
    return res.status(402).json({
      message: `${FREE_AGENT_ADD_ONS[addOnId as FreeAgentAddOnId].label} is a paid upgrade for Free Agents.`,
      freeAgentPaywall: true,
      addOnId,
    });
  }
  next();
}

// Same demo/testing exception as the two stubs above -- a comped coach here
// is a way (besides being an admin, or running a roster big enough to be
// comped for real) to reach the unlocked Coaches Corner experience end to
// end on a small test account.
const COMPED_COACHES_CORNER_COACHES = new Set<string>([]);

/** THE TWO DEMO ACCOUNTS ARE ALWAYS SOLD TO, for All Classes and Coaches Corner. Scott,
 * 2026-10-05, mid sandbox run: "lock the classes and the coaches corner for both free agent and
 * the coach, i know you can do it, you unlocked them, now lock them." Beta and enforcement-off
 * comp every add-on for every account on the platform, which is right for the first schools and
 * wrong for the two accounts whose job is to show the purchase: on them the All Classes card read
 * Unlocked and the Coaches Corner upsell never appeared, so neither could be bought in sandbox.
 * These two meet the wall whatever the switches say and open it only by a RECORDED purchase
 * (users.freeAgentAddOns / users.billingAddOns, written by the Apple and Stripe paths). The
 * camera comp on the Free Agent (COMPED_FREE_AGENT_ENTITLEMENTS) is untouched: App Review needs
 * to reach the camera without buying. */
// EMPTY since 2026-10-11: both demo accounts are retired and deleted (see server/seed.ts,
// removeSeededDemoAccounts). The rule above is kept as written because it is the history of why
// the wall could not be reached in sandbox; the set it names holds nobody now.
const DEMO_ACCOUNTS_ALWAYS_SOLD_TO = new Set<string>([]);

// Coaches Corner (coach education) paywall. Every route below reads through
// this, never a role check of its own. Admins bypass since they're the ones
// curating the content.
//
// Three ways in, checked in this order.
//
// A big enough roster is comped, and that is checked BEFORE the billing
// branch rather than inside it, deliberately. The comp says this org never
// pays for the Corner; that is true whether or not billing is switched on,
// and putting it inside the BILLING_LIVE branch would mean the one rule
// that decides access for the largest customers has never executed even
// once before the day it starts deciding revenue. The threshold and the
// comparison live in shared/billing-tiers.ts
// (COACHES_CORNER_FREE_AT_ATHLETE_COUNT): at the flat per-athlete rate, an
// org that size is already paying around $360/mo, so another $19.99 is
// noise on their invoice and friction on the sale.
//
// Otherwise, the ENTITLEMENT -- getEntitlementsForCoach, which is where the
// beta flag, an active trial and BILLING_ENFORCEMENT_ENABLED are applied, and
// which resolves "coaches_corner" off the primary coach's users.billingAddOns.
//
// THIS IS THE FIX FOR A BETA COACH BEING LOCKED OUT. Until now this function
// read subscriptions.tier === "pro" under BILLING_LIVE and a two-email hardcoded
// allowlist otherwise, and asked isBetaAccount nowhere at all -- so every coach
// on Forge today (all of them beta) was locked out of a product that also had no
// checkout, with the copy pointing at a "Pro coaching plan" that does not exist
// in a pricing model made of roster bands. Routing it through the entitlements
// object means it gets the same "beta means unlocked" short-circuit as every
// other entitlement, and the same add-on lookup once enforcement is on.
//
// The roster comp is still checked FIRST and deliberately outside all of it: the
// comp says this org never pays for the Corner, which is true whether or not
// billing or enforcement is switched on.
//
// The small-account testing comp stays as the last word, for a coach account too
// small to be comped on an installation where enforcement has been turned on.
/** Whether the coach's program has a recorded Coaches Corner purchase (users.billingAddOns on
 * the primary coach), the one answer the demo coach is allowed. */
async function ownsCoachesCorner(user: { id: number; role: string }): Promise<boolean> {
  if (user.role !== "coach") return false;
  const primary = await storage.getUser((await storage.getEffectiveCoachIds(user.id))[0]);
  // ACTIVE rather than owned: a cancelled Corner runs to the end of its paid month and a
  // refunded one stops at once. shared/add-on-terms.ts is the one rule both sides read.
  return addOnIsActive(primary?.billingAddOns, primary?.addOnTerms, "coaches_corner");
}

async function hasCoachesCornerAccess(user: { id: number; role: string; email: string }): Promise<boolean> {
  if (DEMO_ACCOUNTS_ALWAYS_SOLD_TO.has(user.email)) return ownsCoachesCorner(user);
  if (testingUnlockAllPaywalls) return true;
  if (user.role === "admin") return true;
  if (user.role === "coach") {
    const rosterSize = await storage.getRosterSeatCountForCoach(user.id);
    if (coachesCornerCompedForRoster(rosterSize)) return true;
    if ((await getEntitlementsForCoach(user.id)).hasCoachesCorner) return true;
    // A coach on the exempt list (their OWN comp switch) reads Coaches Corner even when the
    // program's head coach holds no add-on; getEntitlementsForCoach reads the primary's row only.
    if ((await storage.getUser(user.id))?.isBetaAccount === true) return true;
  }
  return COMPED_COACHES_CORNER_COACHES.has(user.email);
}

/** The same answer the catalog routes use, plus WHY -- so the page can tell "you
 * own this", "it is free while Forge is in beta" and "this is buyable" apart
 * instead of rendering one locked state for all three. A convenience for the
 * interface; the routes keep their own gate. */
async function coachesCornerAccessFor(user: { id: number; role: string; email: string }) {
  const unlocked = await hasCoachesCornerAccess(user);
  const rosterSize = user.role === "coach" ? await storage.getRosterSeatCountForCoach(user.id) : 0;
  const owned = await ownsCoachesCorner(user);
  return {
    unlocked,
    owned,
    compedForRoster: user.role === "coach" && coachesCornerCompedForRoster(rosterSize),
    monthlyPriceCents: COACHES_CORNER_MONTHLY_PRICE_CENTS,
    billingOpen: BILLING_LIVE,
  };
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

// Allows any coach on the same staff (see coachStaff / getEffectiveCoachIds
// in storage.ts) to edit content created by a staff-mate, not just the
// exact account that created it. A no-op widening for admins/solo coaches,
// who have no staff.
async function assertOwnsExercise(userId: number, exerciseId: number) {
  const exercise = await storage.getExercise(exerciseId);
  if (!exercise) return null;
  const coachIds = await storage.getEffectiveCoachIds(userId);
  if (!coachIds.includes(exercise.coachId)) return null;
  return exercise;
}

async function assertOwnsSkillExercise(userId: number, skillExerciseId: number) {
  const skillExercise = await storage.getSkillExercise(skillExerciseId);
  if (!skillExercise) return null;
  const coachIds = await storage.getEffectiveCoachIds(userId);
  if (!coachIds.includes(skillExercise.coachId)) return null;
  return skillExercise;
}

async function assertCoachOwnsProgram(coachId: number, programId: number) {
  const program = await storage.getProgramFull(programId);
  if (!program) return null;
  const coachIds = await storage.getEffectiveCoachIds(coachId);
  if (!coachIds.includes(program.coachId)) return null;
  return program;
}

// The Forge library is platform content authored by admins collectively, so one
// admin has to be able to READ another's rows; editing stays with the author, which
// is what the PUT/DELETE routes' own assertCoachOwns* guards enforce. Without this,
// a second admin account saw an empty Forge Library, Forge Skill Bank and Forge
// Programs, and any direct URL to an existing Forge row 404'd.
async function adminReadableOwnerIds(adminId: number): Promise<number[]> {
  const { readableIds } = await storage.libraryOwnerIds(adminId, { includeAllAdmins: true });
  return readableIds;
}

async function assertCoachOwnsSkillProgram(coachId: number, skillProgramId: number) {
  const program = await storage.getSkillProgramFull(skillProgramId);
  if (!program) return null;
  const coachIds = await storage.getEffectiveCoachIds(coachId);
  if (!coachIds.includes(program.coachId)) return null;
  return program;
}

async function assertCoachOwnsClass(coachId: number, classId: number) {
  const cls = await storage.getClassFull(classId);
  if (!cls) return null;
  const coachIds = await storage.getEffectiveCoachIds(coachId);
  if (!coachIds.includes(cls.coachId)) return null;
  return cls;
}

// The admin-authoring counterpart to assertCoachOwnsClass above -- deliberately
// NOT scoped to "this specific admin's own effective coach ids" the way that
// one is, because "only the admin profiles are allowed to add/edit" means any
// admin account, not just whichever admin happened to create the row. A
// coach's own (non-Forge) class still can't be reached through the admin
// routes at all, since every admin route only ever creates/targets
// isForgeOfficial classes in the first place.
async function assertAdminOwnsForgeClass(classId: number) {
  const cls = await storage.getClassFull(classId);
  if (!cls || !cls.isForgeOfficial) return null;
  return cls;
}

// Shared gate for the athlete-facing lesson-reader routes -- only "ready"
// (reachable, paid for, quiz not yet passed/activated) or "active" (already
// on the calendar) lessons are actually readable; a "locked" or
// "locked_preview" lessonId 404s exactly like it doesn't exist, so a client
// can't jump ahead of the progression/payment gate by guessing a later
// lesson's id.
// The one pricing rule (shared/class-pricing-rule.ts): a Free Agent without the All Classes
// add-on reads chapter one of a Forge class and nothing after it, whatever their tier. A
// coach's own class is never gated this way. Beta, a trial and enforcement-off open it like every add-on
// (getFreeAgentEntitlements), so nobody meets this wall while nothing is charged.
//
// RETURNS WHO IS GATED, NOT A BOOLEAN, since 2026-10-15 -- see ClassAccessGate for the case a
// boolean could not express. The short version: this used to answer false for anybody with a
// coach, on the reasoning that a coached athlete only ever reads what their coach gave them, and
// the catalog being Free-Agent-only is what made that true. A Free Agent who self-enrols and
// THEN joins a coach is the exception, and they read every paid chapter of that class free.
//
// The add-on is checked BEFORE the coach, which is the other half: it was sold as "the whole
// catalog ... for any athlete on any plan or with any coach", so somebody who bought it and then
// joined a coach keeps every chapter. Closing a free-access hole by taking away chapters
// somebody paid for would be the worse bug.
async function classGateFor(user: { id: number; email: string; role: string }): Promise<ClassAccessGate> {
  if (user.role !== "athlete") return OPEN_CLASS_ACCESS;
  const access = await sportCoachAccessFor(user);
  if (access.addOns[ALL_CLASSES_ADD_ON_ID] === true) return OPEN_CLASS_ACCESS;
  // Scott: "they have access to the classes, but only the ones their coach gives to them." The
  // gate for a coached athlete is therefore per enrolment, and storage applies it from
  // classEnrollments.coachId; the add-on's buy card is withheld from them because
  // requireFreeAgent refuses that purchase on both rails.
  // READS THE SEATS RATHER THAN `athleteHasCoach`, BECAUSE A PARKED SEAT IS A THIRD ANSWER
  // (2026-10-29, shared/roster-hold.ts). `athleteHasCoach` resolves through
  // getCoachesForAthlete, which excludes held seats on purpose -- so it cannot tell an athlete
  // whose program parked them for the summer from one who never had a coach, and those two want
  // different answers here: both are gated on the catalog, and only the parked one keeps the
  // chapters their coach already gave them. One query either way.
  const seats = await storage.getCoachSeatsForAthlete(user.id);
  const activelyCoached = seats.some((seat) => seat.heldAt == null);
  if (activelyCoached) {
    return { tierGated: false, selfEnrolledGated: true, coachGivenStaysOpen: false };
  }
  return {
    tierGated: true,
    selfEnrolledGated: false,
    // Every seat they hold is parked -- so there IS a relationship, paused. An athlete with no
    // seat at all (never joined, or removed) gets false: see coachGivenStaysOpen's own comment.
    coachGivenStaysOpen: seats.length > 0,
  };
}

async function requireReadableClassLesson(user: { id: number; email: string; role: string }, classId: number, lessonId: number) {
  const userId = user.id;
  const enrollment = await storage.getClassEnrollmentForAthlete(userId, classId);
  if (!enrollment) return null;
  const progress = await storage.getClassProgressForAthlete(userId, classId, undefined, await classGateFor(user));
  const lesson = progress?.lessons.find((l) => l.id === lessonId);
  if (!lesson || (lesson.state !== "ready" && lesson.state !== "active")) return null;
  return enrollment;
}

// Fires exactly at the moment a lesson actually becomes available -- never
// on a schedule, since recomputeClassProgress only ever runs lazily off a
// real request. Covers every reason a lesson opens: enrollment landing on
// lesson 1, a coach's manual override, a paid unlock, or enough time/reps/
// sessions having quietly accumulated since anyone last checked.
async function notifyNewlyUnlockedLessons(
  newlyUnlocked: Array<{
    lessonId: number;
    lessonNumber: number;
    title: string;
    classId: number;
    className: string;
    athleteId: number;
  }>,
) {
  for (const lesson of newlyUnlocked) {
    await notifyUser(
      lesson.athleteId,
      "class_lesson_unlocked",
      "New Lesson Unlocked",
      `Lesson ${lesson.lessonNumber}: ${lesson.title} is now available in ${lesson.className}.`,
      `/athlete/classes/${lesson.classId}`,
    );
  }
}

// One cohort metric result rendered for the export. `suppressed` results
// carry no values at all, and the export's own threshold is higher than the
// in-app one, so n is passed through and the renderer decides.
function toMetricSummary(r: any): ResearchMetricSummary {
  return {
    metric: r.label ?? r.key,
    unit: r.unit || null,
    n: r.n ?? 0,
    mean: r.mean ?? null,
    p25: r.p25 ?? null,
    p75: r.p75 ?? null,
    min: r.min ?? null,
    max: r.max ?? null,
  };
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Absolute origin for links that leave the app in an email: server/public-origin.ts, the one
  // helper auth.ts also uses (PUBLIC_ORIGIN, then RENDER_EXTERNAL_URL, then the request).
  const publicOrigin = (req: Request): string => sharedPublicOrigin(req);

  // One guard for every id-shaped route param, before anything else is
  // registered -- see server/numeric-route-params.ts for why it lives in one
  // place rather than at ~250 call sites, and why it answers 404.
  registerNumericParamGuards(app);
  // What people use: counts per page and per action, nobody named. The counter goes in before
  // setupAuth so the sign-in routes are counted too; its own routes (the pings and the admin
  // report) go after, because they need the session. See server/feature-usage.ts.
  mountFeatureUsageCounter(app);
  setupAuth(app);
  // An athletic trainer is a coach on the staff whose writes are refused outside a short allowed
  // list (server/athletic-trainer-gate.ts). Mounted before every route below so no handler can be
  // reached around it; it needs the session, hence after setupAuth.
  mountAthleticTrainerGate(app);
  registerFeatureUsage(app);
  registerInstitutionalAgreementRoutes(app);
  registerEmailListRoutes(app);
  registerVelocityZoneRoutes(app);
  registerCalendarEventRoutes(app);
  registerProgramFavoriteRoutes(app);
  registerWorkoutPickerRoutes(app);
  registerAttendanceRoutes(app);
  registerOwnCalendarRoutes(app);
  registerWeeklyGoalRoutes(app);
  // The Video home: clips that hang off no set, and "send to athlete" (server/video-home.ts).
  registerVideoHomeRoutes(app, {
    cameraAllowed: async (user) => (await cameraAccessFor(user)).allowed,
    athleteHasCoach,
    requireDiskSpace,
    videoExtensionForMimetype,
    maxVideoBytes: MAX_TRACKED_VIDEO_BYTES,
  });
  // The Forge reference library: model clips an admin uploads for every coach and every user
  // of the compare tool (server/forge-reference-library.ts).
  registerForgeReferenceLibraryRoutes(app, {
    uploadReferenceClip: uploadReferenceClip.single("video"),
    requireDiskSpace,
  });
  registerSeasonSetupRoutes(app);
  registerAthleticTrainerRoutes(app);
  registerThrowingWorkloadRoutes(app);
  registerParentWeeklySummaryRoutes(app);
  registerEquipmentProfileRoutes(app);
  registerWeightRoomSheetRoutes(app, { requireActiveCoachPlan });
  registerProgramImportRoutes(app, { requireActiveCoachPlan, requireFreeAgent, requirePaidAiAccess });
  // An athlete's own lifts from another app, labelled wherever they show (server/lift-history-import.ts).
  registerLiftHistoryImportRoutes(app);
  registerCoachHistoryImportRoutes(app, { requireActiveCoachPlan });
  registerDeviceIntegrationRoutes(app);
  registerCoachMessageRoutes(app);
  registerCoachNeedsTodayRoutes(app);
  registerLanguageRoutes(app);
  registerWeightRoomRoutes(app);
  registerWeightRoomPracticeRoutes(app);
  // Hardy: search for everyone signed in; answers in a sentence only where Forge already allows AI
  // help (a coach or admin, or a Free Agent on an AI plan), and only for an adult. See server/hardy.ts.
  registerHardyRoutes(app, {
    aiAccessFor: async (user) => {
      const today = new Date().toISOString().slice(0, 10);
      if (user.role === "guardian") return { allowed: false, reason: "off" };
      if (user.role === "athlete") {
        if (await athleteHasCoach(user.id)) return { allowed: false, reason: "coached" };
        if (!(await hasAthletePaidForAiAccess(user.id, user.email, "strengthAi"))) return { allowed: false, reason: "plan" };
      }
      return (await isKnownAdult(user.id, user.role, today)) ? { allowed: true } : { allowed: false, reason: "minor" };
    },
    // WHAT THIS PERSON'S ACCOUNT OPENS, in plain sentences, from the same resolvers every gate
    // reads (2026-12-03). Hardy repeats these, so "can I film my lifts" or "how do I get the AI
    // coach" is answered from the rule that decides it, never from a guess.
    accessFactsFor: async (user) => {
      const facts: string[] = [];
      const camera = await cameraAccessFor(user);
      const skills = await skillsAccessFor(user);
      const row = await storage.getUser(user.id);
      if (user.role === "admin") facts.push("Admin account: every Forge screen in More, plus their own training under My Calendar.");
      if (user.role === "coach") {
        const primaryId = await storage.getPrimaryCoachId(user.id);
        const trainer = await storage.isAthleticTrainer(user.id);
        facts.push(primaryId === user.id ? "Head (primary) coach of their program: billing, branding and the coaching staff are theirs." : "Assistant coach on another coach's staff: billing, branding and staff changes belong to the head coach.");
        if (trainer) facts.push("Athletic trainer on the staff: can read the roster, mark hurt or healthy, set return-to-training clearance, file medical documents and message athletes; cannot build or assign programs, billing or branding.");
        facts.push((await coachPlanIsActive(user.id)) ? "The program's plan is active." : "The program has no active plan: the camera, skill recording and the coach AI tools need the head coach to choose one on Billing.");
        facts.push((await coachesCornerAccessFor(user)).unlocked ? "Coaches Corner is open to them." : "Coaches Corner is not on this account; the head coach can add it on Billing or the Coaches Corner page.");
      }
      if (user.role === "athlete") {
        const coached = await athleteHasCoach(user.id);
        if (coached) {
          facts.push("Coached athlete: their coach assigns their training. Forge gives a coached athlete no AI coaching and no program building of their own; changes to the program go through the coach.");
        } else {
          const tier = row?.freeAgentTier ? FREE_AGENT_TIERS[row.freeAgentTier as keyof typeof FREE_AGENT_TIERS]?.label : null;
          facts.push(`Free Agent (training without a coach). Plan: ${tier ?? "none chosen yet"}.`);
          facts.push(addOnIsActive(row?.freeAgentAddOns, row?.addOnTerms, ALL_CLASSES_ADD_ON_ID) ? "Has the All Classes add-on: every chapter of every Forge class." : "No All Classes add-on: the first chapter of each Forge class is free, the rest come with the All Classes add-on on the Upgrade page.");
        }
      }
      const freeAgent = user.role === "athlete" && !(await athleteHasCoach(user.id));
      const noCameraWhy = freeAgent ? "Cannot film yet: the camera comes with the AI Coach + Video plan on the Upgrade page." : "Cannot film yet: the camera follows the program's plan, which the head coach chooses.";
      facts.push(camera.allowed ? "Can film sets with the camera." : noCameraWhy);
      const skillsWhenNotRecording = skills.allowed ? "Can open skills and their history but not record new skill sessions." : "Skills are not on this account.";
      if (user.role !== "admin") facts.push(skills.canRecord ? "Can record skill drills." : skillsWhenNotRecording);
      return facts;
    },
  });
  // attachNativeTokenAuth is mounted inside setupAuth itself now (before the
  // auth routes it needs to cover) -- see its own comment there for why.
  // Keeps "see who's logged in"'s lastSeenAt reasonably fresh -- reads
  // whichever session id the request is actually using (native, set by
  // attachNativeTokenAuth inside setupAuth; web, set on req.session at
  // login -- see auth.ts's trackNewSession) and, throttled, fires an
  // un-awaited update. Never blocks the request on it: a session's "last
  // active" display lagging by up to shouldTouchLastSeen's own window is a
  // cosmetic gap, not a correctness one.
  app.use((req, res, next) => {
    const sessionRecordId = (req as any).nativeSessionRecordId ?? (req.session as any)?.sessionRecordId;
    if (typeof sessionRecordId === "number" && shouldTouchLastSeen(sessionRecordId)) {
      storage.touchSessionLastSeen(sessionRecordId).catch((err) => console.error("touchSessionLastSeen failed:", err));
    }
    next();
  });

  // ---------------- The minor gate ----------------
  // A minor athlete cannot use the app until a parent or guardian has
  // finished setting up their own linked account. Before this, the only
  // guardian enforcement anywhere fired at assignment creation -- it stopped
  // new work being pushed onto an unguarded minor and stopped nothing the
  // minor did. They could log in, log sets on anything already assigned, log
  // food, record camera video, submit wellness check-ins and appear on
  // leaderboards, indefinitely, with no parent ever opening the invite.
  //
  // Mounted here, once, ahead of every route below rather than added to each
  // one. A gate that has to be remembered on 300-odd routes is a gate that
  // will be missed on the next one, which is exactly how five athlete AI
  // routes ended up ungated.
  //
  // Fails CLOSED on an unknown date of birth. It used to pass, on the reasoning that an athlete
  // with no dateOfBirth is tier-unknown and guessing would lock out every account predating that
  // column. The rule now is that every minor has a guardian however they arrived -- free agent,
  // coach-provisioned, transferred between rosters -- and an athlete whose age nobody knows is
  // precisely the case that rule cannot afford to wave through. "Both signup paths require a
  // birthdate" was true of those two callers, not of the data: createUser itself does not ask for
  // the column, so any future path that forgets inherits a free pass through this gate.
  //
  // Nobody is stranded. The backfill route is allowed through below, so an athlete held for this
  // reason is one field away from clearing it, and an adult who supplies it is past the gate in
  // the same request.
  const GUARDIAN_GATE_ALLOWED_PREFIXES = [
    // Everything needed to sign in, see who you are, sign out, verify an
    // email, or supply a missing date of birth.
    "/api/auth/",
    // The one field that clears a needs_date_of_birth hold. Without this in the list, failing
    // closed on an unknown birthdate would be a trap rather than a gate.
    "/api/account/backfill-date-of-birth",
    // How the blocked athlete sees their own status, and nudges the parent.
    "/api/account/guardian-link",
    "/api/account/guardian-invite/resend",
    // Never trap someone in an account they cannot leave.
    "/api/account/delete",
  ];

  app.use(async (req, res, next) => {
    try {
      // API requests only. This is mounted with no path, so it used to answer the SPA document
      // request itself with the JSON refusal -- a held athlete who refreshed any URL saw a raw
      // JSON page instead of the app, and never reached the screen that tells them what to do.
      if (!req.path.startsWith("/api/")) return next();
      const user = req.isAuthenticated?.() ? (req.user as any) : null;
      if (!user || user.role !== "athlete") return next();
      if (GUARDIAN_GATE_ALLOWED_PREFIXES.some((p) => req.path.startsWith(p))) return next();
      const status = await storage.athleteGateStatus(user.id);
      if (status === "ok") return next();
      // Two holds, two answers. Telling an athlete whose birthdate is missing to go and ask their
      // parent is an instruction they cannot follow; the thing they need is one field.
      if (status === "needs_date_of_birth") {
        return res.status(403).json({
          message:
            "We need your date of birth before you can use Forge. Add it on your account page -- if you are under 18 we will also need a parent or guardian to set up their own linked account.",
          code: "date_of_birth_required",
        });
      }
      return res.status(403).json({
        message:
          "A parent or guardian has to finish setting up their linked account before you can use Forge. We emailed them when you signed up -- ask them to open that link, or send it again from your account page.",
        code: "guardian_link_required",
      });
    } catch (err) {
      // A failure to answer "is this athlete blocked" must not fail open --
      // that is the one direction this check is not allowed to be wrong in.
      console.error("guardian gate check failed:", err);
      return res.status(503).json({ message: "Couldn't verify your account right now. Try again." });
    }
  });

  // THE PLAN WALL (2026-11-13). A Free Agent whose trial has ended and who holds no plan cannot
  // write new training. See server/free-agent-plan.ts for who is asked and who never is. It sits
  // after the guardian gate on purpose: a held minor is told about their guardian first. 402
  // with freeAgentPaywall, because this is the one refusal the plans screen really does answer.
  app.use(async (req, res, next) => {
    if (!planWallCovers(req.method, req.path)) return next();
    const user = req.isAuthenticated?.() ? (req.user as any) : null;
    if (!user || user.role !== "athlete") return next();
    if (!(await freeAgentPlanRequired(user))) return next();
    return res.status(402).json({
      message: FREE_AGENT_PLAN_REQUIRED_MESSAGE,
      freeAgentPaywall: true,
      planRequired: true,
    });
  });

  // Apple's Shared Web Credentials verification -- fetched by iOS itself
  // (not the app) over HTTPS on install/first launch, cached on-device, and
  // never re-fetched from inside a request the app makes, so this has to be
  // a real unauthenticated GET at exactly this path with no redirect. Lists
  // the native app under "webcredentials" so PasswordAutofill.savePassword
  // (see client/src/lib/native-auth.ts) is allowed to write into this
  // domain's iCloud Keychain entry -- see ios/App/App/App.entitlements for
  // the matching Associated Domains capability. No file extension is
  // intentional; that's the filename Apple's fetcher looks for.
  app.get("/.well-known/apple-app-site-association", (_req, res) => {
    res.type("application/json").json({
      webcredentials: {
        apps: ["425KPX8WHN.com.foreperformancesystems.forge"],
      },
    });
  });

  // Where the report-only CSP in index.ts's helmet config sends violation
  // reports -- unauthenticated by necessity (a browser sends these on its
  // own, with no session context) and typed to accept whatever
  // content-type a browser actually uses for it (still
  // application/csp-report in most browsers despite the spec's own move
  // toward the newer Reporting API's application/reports+json). Already
  // covered by the general /api rate limiter mounted in setupAuth.
  // Logged, not stored -- there's no error-tracking service wired up yet,
  // so console output is genuinely the best visibility available right
  // now; this is meant to be read while deciding what the directives in
  // index.ts still need before it's safe to flip reportOnly off.
  app.post(
    "/api/csp-report",
    express.json({ type: ["application/json", "application/csp-report", "application/reports+json"] }),
    (req, res) => {
      console.warn("CSP violation report:", JSON.stringify(summarizeCspReport(req.body)));
      res.status(204).end();
    },
  );

  // Gates the three directories that hold actual filmed athlete footage
  // (form-check clips, skill-session clips, coach annotations drawn on
  // frames of those clips) behind the short-lived signed-URL scheme in
  // media-url-signing.ts -- every JSON response already re-signs these
  // paths fresh, so a request only gets through here if it's carrying a
  // signature minted within the last few hours by a route that already
  // passed its own ownership check. lesson-videos/attachments/images and
  // team-logos are coach/org content, not footage of a person, and stay
  // exactly as before: plain public files, no signature required.
  app.use("/uploads", uploadsLimiter);
  // The gate decodes the path first -- see uploadsSignatureGate for the encoded-directory bypass
  // it closes -- and an uploaded SVG is served under an enforcing CSP, see svgUploadHeaders.
  app.use("/uploads", uploadsSignatureGate());
  app.use("/uploads", svgUploadHeaders());
  // Extends recordAccessAuditLogs past the admin video-management page
  // (list/delete only, see the routes above) into the actual streaming
  // path -- the far more common and far more sensitive way a coach/admin
  // ever sees an athlete's footage, since it's how every <video src> in the
  // app (set review, skill session review, comment threads) actually loads
  // one. Fire-and-forget, athlete-self-views excluded (this table is
  // specifically "staff touching someone else's record"), and repeat
  // requests from one viewer for one file collapse into a single row for a
  // few minutes -- a <video> element's own range-request seeking would
  // otherwise turn one review into dozens of near-duplicate rows. That
  // window lives in this process, so a multi-instance deploy can write one
  // row per instance for the same review; over-logging is the right
  // direction for an accountability record to fail in. Best-effort, not
  // complete: signed media URLs exist
  // precisely because the session cookie doesn't reliably travel with a
  // bare <video src> fetch on iOS native (see media-url-signing.ts's own
  // comment), so a request with no deserializable session here logs
  // nothing -- there's no reliable "who" to attribute it to.
  app.use("/uploads", (req, res, next) => {
    const viewer = req.isAuthenticated() ? currentUser(req) : null;
    if (viewer && (viewer.role === "coach" || viewer.role === "admin")) {
      const pathname = `/uploads${req.path}`;
      const match = /^\/uploads\/([^/]+)\/[^/]+$/.exec(pathname);
      // Dedupe is checked last, and only for a request that would actually be
      // logged, so a request for a public directory never consumes a viewer's
      // window for a gated one. See STREAM_AUDIT_DEDUPE_MS for why this
      // replaced the Range-header test.
      if (match && VIDEO_AUDIT_DIRS.has(match[1]) && shouldLogStreamAccess(`${viewer.id}:${pathname}`)) {
        storage
          .getUploadedFileOwnerId(pathname)
          .then((ownerId) => {
            if (ownerId == null || ownerId === viewer.id) return;
            return storage.logRecordAccess({
              userId: viewer.id,
              targetAthleteId: ownerId,
              actionType: "streamed",
              resourceType: `uploads:${match[1]}`,
              resourceId: pathname,
              ipAddress: req.ip,
              userAgent: req.get("user-agent") ?? undefined,
            });
          })
          .catch(() => {});
      }
    }
    next();
  });
  app.use("/uploads", express.static(UPLOADS_ROOT));
  // express.static calls next() rather than responding when a file isn't
  // found, so a missing upload (a video whose row survived some past
  // ephemeral-disk wipe, or any other vanished file) would otherwise fall
  // all the way through to the SPA's catch-all in serveStatic() and come
  // back as 200 + index.html -- a real page, just not the video. A <video
  // src> pointed at that never fires its error event (there's no video
  // data, but there's no error either), so playback just silently hangs at
  // 0:00 forever with nothing anywhere to explain why. Answering with an
  // honest 404 here instead lets every consumer (an athlete opening the
  // link directly, a coach's <video onError>) react to a real, unambiguous
  // failure.
  app.use("/uploads", (_req, res) => {
    res.status(404).json({ message: "File not found" });
  });

  // Temporary live diagnostic (2026-09-02 video-persistence investigation) --
  // answers "does this exact file exist on the mounted disk right now"
  // without needing shell/SSH access, which turned out to be unusable in
  // the moment (Render's web Shell mangled a pasted command via
  // bracketed-paste escape sequences on a phone browser). Admin-only,
  // read-only, one file per request. Safe to remove once this investigation
  // is closed out -- it's diagnostic scaffolding, not a feature.
  // Where uploads actually go, and whether that place actually works right now. Answers the
  // "videos still aren't saving" question with facts instead of another round of guessing --
  // see inspectUploadsStorage.
  app.get("/api/admin/storage-status", requireRole("admin"), async (_req, res) => {
    // The disk's own health AND what it is actually still holding. A disk that reports healthy
    // while files uploaded yesterday are gone is the exact case that needs both halves in one
    // answer -- see storage.reconcileUploadedFiles.
    const [disk, ledger] = await Promise.all([
      inspectUploadsStorage(),
      storage.reconcileUploadedFiles(),
    ]);
    res.json({ ...disk, ledger });
  });

  /** The same reconciliation as a downloadable file, so a storage problem can be SENT rather
   *  than described from a phone screenshot -- the shape the camera capture export already
   *  takes, for the same reason. Reaches deeper than the card (the card samples the newest 100;
   *  this walks up to 2000) because the question a file answers is "when did the losses start",
   *  which needs history the card deliberately does not show.
   *
   *  Carries paths and timestamps and nothing else: no athlete id, no uploader, no name. A
   *  filename here is a uuid, which resolves to a person only through a join this response
   *  does not make -- the same boundary /api/admin/capture-export.json holds. */
  /** Clips to pull detector training frames from -- see getClipsForDetectorTraining.
   *
   *  The extraction itself happens in the browser (there is no ffmpeg on the server, and the
   *  frames are never stored anywhere regardless), so this hands back a signed video URL and
   *  nothing that resolves to a person. The athlete code is generated fresh per response and
   *  mapped nowhere, exactly as the tracking report and capture export do it. */
  /** WHAT THE FLEET SAYS ABOUT OUR OWN GUESSES -- see summariseCalibrationEvidence.
   *
   *  Every camera threshold is an admitted guess and the only way to revise one used to be
   *  filming beside a bar sensor, which does not scale: nobody sensors every lift. Two signals
   *  need no ground truth -- a take's arithmetic against itself, and whether independent scale
   *  rulers agree -- and both are already in every stored take, so this answers retroactively.
   *
   *  Group numbers only. No athlete, no set id, nothing that resolves to a person. */
  /** THE PROFILE FITTED AND A TAKE COMPARED TO IT -- the read path for the load-velocity work.
   *
   *  Points come only from takes whose scale had an independent ruler (see
   *  getLoadVelocityPointsForAthlete), which is what keeps this an instrument rather than a
   *  mirror. The comparison REPORTS a disagreement and never rewrites a measurement: the camera
   *  still says what it saw, with a caveat, which is what rule #1 asks of every check here. */
  app.get("/api/athlete/load-velocity/:exerciseId", requireAuth, async (req, res) => {
    // Number(), matching every other id param here -- registerNumericParamGuards has already
    // refused a non-integer before the handler runs, and server/numeric-route-params.test.ts
    // keeps the list and the readers agreeing.
    const exerciseId = Number(req.params.exerciseId);
    // The requester's own id into the query, so the scoping happens in SQL rather than in a
    // check somebody can forget to write -- the pattern server/cross-tenant-scoping.test.ts
    // enforces across every parameterised route. An exercise id is global; the SETS are not.
    const user = req.user!;
    const points = await storage.getLoadVelocityPointsForAthlete(user.id, exerciseId);
    const profile = fitLoadVelocityProfile(points);
    const loadKg = Number(req.query.loadKg);
    const measured = Number(req.query.meanVelocityMps);
    res.json({
      profile,
      points: points.length,
      // Named so a reader knows WHY there is no line rather than assuming there is no data: a
      // pile of sets at one load is the commonest case in a real program and fits nothing.
      reason: profile
        ? null
        : points.length < 4
          ? "Not enough sets with an independent ruler yet."
          : "Every set is at about the same load, so there is no line to fit -- a profile needs a spread of loads.",
      comparison:
        Number.isFinite(loadKg) && Number.isFinite(measured)
          ? compareTakeToProfile(profile, loadKg, measured)
          : null,
    });
  });

  app.get("/api/admin/calibration-evidence", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "500"), 10) || 500, 1), 2000);
    const rows = await storage.getRecentTrackedSetsForAdmin(limit);
    res.json({
      evidence: summariseCalibrationEvidence(rows as any),
      constants: CAMERA_CONSTANTS,
    });
  });

  // A take's sure frames, re-checked here: a diagnostics blob is client-written, so only frames with
  // a known class and a box inside the picture are handed to the training page.
  const teachingFrameSchema = z.object({
    clipT: z.number().min(0),
    label: z.string().max(40),
    classIndex: z.number().int().min(0),
    cx: z.number().min(0).max(1),
    cy: z.number().min(0).max(1),
    w: z.number().gt(0).max(1),
    h: z.number().gt(0).max(1),
    confidence: z.number().min(0).max(1),
  });
  const teachingFramesOf = (teaching: unknown) => {
    const frames = (teaching as { frames?: unknown } | null)?.frames;
    if (!Array.isArray(frames)) return [];
    return frames.flatMap((f) => {
      const parsed = teachingFrameSchema.safeParse(f);
      return parsed.success ? [parsed.data] : [];
    });
  };

  // The calibration account's own set videos, read by a key and nothing else: server/own-clip-reader.ts.
  registerOwnClipReaderRoutes(app);

  app.get("/api/admin/detector-training-clips", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "40"), 10) || 40, 1), 200);
    // Research-consenting adults who have not opted out, and nothing else -- the filter is in
    // the query. Logged like every other admin read of a person's footage; the row names the
    // clip ids and not the athletes, which the response does not carry either.
    const rows = await storage.getClipsForDetectorTraining(limit, currentUser(req).id);
    await storage.logRecordAccess({
      userId: currentUser(req).id,
      actionType: "viewed",
      resourceType: "detector_training_clips",
      detail: `${rows.length} clip(s): ${rows.map((r) => r.setId).join(",")}`.slice(0, 1000),
      ipAddress: req.ip,
    });
    const codes = new Map<number, string>();
    const codeFor = (athleteId: number) => {
      if (!codes.has(athleteId)) codes.set(athleteId, `Athlete ${codes.size + 1}`);
      return codes.get(athleteId)!;
    };
    res.json({
      clips: rows.map((r, index) => ({
        seq: index + 1,
        athlete: codeFor(r.athleteId),
        date: r.date,
        // A clip whose exercise no longer resolves is still a clip of a real lift -- see the
        // LEFT joins in the query. Dropping it here would repeat the bug those exist to avoid.
        exerciseName: r.exerciseName ?? "(exercise no longer resolves)",
        setNumber: r.setNumber,
        trackingLevel: r.trackingLevel,
        videoUrl: r.videoUrl,
        uploadedAt: r.uploadedAt,
        teachingFrames: teachingFramesOf(r.teaching),
        plateBoxToExpectedRatio:
          typeof r.plateBoxToExpectedRatio === "number" && Number.isFinite(r.plateBoxToExpectedRatio)
            ? r.plateBoxToExpectedRatio
            : null,
      })),
    });
  });

  app.get("/api/admin/storage-report.json", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "500"), 10) || 500, 1), 2000);
    const [disk, ledger] = await Promise.all([
      inspectUploadsStorage(),
      storage.reconcileUploadedFiles(limit),
    ]);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", 'attachment; filename="forge-storage-report.json"');
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          whatThisIs:
            "uploaded_files is an insert-only ledger of every gated upload. Each row's path was " +
            "stat-ed on the disk. removedByForge means Forge recorded removing the file itself " +
            "(retention purge, account deletion, a retake, an athlete's Remove button). " +
            "unexplained means the file is gone with no record of Forge removing it, and it was " +
            "uploaded after Forge started recording removals -- that bucket, and only that one, " +
            "is data loss. unexplainedBeforeStamping is removals from before the record existed.",
          disk,
          ledger,
        },
        null,
        1,
      ),
    );
  });

  app.get("/api/admin/storage-check", requireRole("admin"), async (req, res) => {
    const raw = typeof req.query.path === "string" ? req.query.path : null;
    if (!raw) {
      return res.status(400).json({ message: "Provide ?path=/uploads/form-videos/<filename>" });
    }
    const pathname = raw.split("?")[0]; // strip a signed URL's ?exp=&sig= if pasted in whole
    const sizeBytes = await statUploadedFile(pathname);
    res.json({ path: pathname, uploadsRoot: UPLOADS_ROOT, exists: sizeBytes !== null, sizeBytes });
  });

  // Deliberately unauthenticated -- the signup page has to show this before
  // an account exists to log in with. See storage.getLegalAgreement for the
  // fallback text on a fresh install that hasn't configured this yet.
  app.get("/api/legal-agreement", async (_req, res) => {
    const content = await storage.getLegalAgreement();
    res.json({ content });
  });

  // ---------------- Public calendar subscribe feed ----------------
  // Deliberately unauthenticated: calendar apps (Google/Apple/Outlook)
  // re-fetch a plain URL on their own schedule and can't carry a session
  // cookie, so access control here is "possession of the unguessable
  // token" rather than a login. Only ever resolves to someone's own
  // training days -- never rest days, to keep a subscribed calendar from
  // filling up with noise. Admins and coaches get this too since they can
  // self-assign programs to their own calendar (see /api/admin/my/*,
  // /api/coach/my/*).
  app.get("/api/calendar/:token.ics", async (req, res) => {
    const user = await storage.getUserByCalendarToken(req.params.token);
    if (!user || (user.role !== "athlete" && user.role !== "admin" && user.role !== "coach")) {
      return res.status(404).send("Calendar not found");
    }
    const start = new Date();
    start.setDate(start.getDate() - 30);
    const end = new Date();
    end.setDate(end.getDate() + 180);
    const toIso = (d: Date) => d.toISOString().slice(0, 10);
    const entries = await storage.getCalendarForAthlete(user.id, toIso(start), toIso(end));
    // The program's name on the calendar a phone subscribes to (2026-11-19): "Cal Strength
    // Training", not "Forge Training", for an athlete on a branded program. The team name is free
    // on every plan.
    const programName = (await storage.getEffectiveBrandingForUser(user.id))?.brandTeamName?.trim();
    // The person's own calendar events and their teams' ride along (2026-11-22). Imported
    // calendars never do: a calendar pasted in from elsewhere is not Forge's to send back out.
    const coachedAthlete = user.role === "athlete" && (await storage.getCoachSeatsForAthlete(user.id)).length > 0;
    const events = await forgeEventsForFeed(user, toIso(start), toIso(end), { includePersonal: !coachedAthlete });
    const feed = buildIcsFeed(
      `${programName || "Forge"} Training — ${user.name}`,
      [
        ...entries
        .filter((e) => !e.isRestDay)
        .map((e) => ({
          // e.kind in the uid: getCalendarForAthlete merges strength rows
          // (assignments/programDays) with skill rows (skillAssignments/
          // skillProgramDays), two independent id sequences, so a strength day
          // and a skill day can share an assignment id, a day id and a date.
          // Without the discriminator they produce the same UID and the
          // calendar client keeps one of the two events and silently drops the
          // other.
          uid: `forge-${e.kind}${e.assignmentId}-day${e.programDayId}-${e.date}`,
          date: e.date,
          summary: e.title,
          description: e.programName,
        })),
        ...events,
      ],
    );
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.send(feed);
  });

  // ---------------- Coach: Exercise Bank ----------------
  // A coach sees their own private exercises plus every Forge-official
  // (admin-created) exercise, but can only edit/delete the ones they
  // personally created -- Forge exercises are read-only to them.

  app.get("/api/coach/exercises", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getVisibleExercisesForCoach(user.id);
    res.json(list);
  });

  // Natural-language front door to the picker's accordion filters -- see
  // storage.interpretExerciseSearchQuery's own comment. Returns filter
  // criteria for the client to apply, never exercise rows directly, so a
  // failed/unconfigured AI call just means the button does nothing rather
  // than something the caller has to specially handle.
  app.post("/api/coach/exercises/ai-search", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const parsed = z.object({ query: z.string().trim().min(1).max(200) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.interpretExerciseSearchQuery(parsed.data.query);
    if (!result) return res.status(422).json({ message: "Couldn't interpret that search, try the filters below instead." });
    res.json(result);
  });

  // Registered before /:id, which would otherwise read "summary" as an id. See
  // storage.summarizeExercisesForOwners for why the dashboards ask for this, not the list.
  app.get("/api/coach/exercises/summary", requireRole("coach"), async (req, res) => {
    res.json(await storage.summarizeVisibleExercisesForCoach(currentUser(req).id));
  });

  app.get("/api/coach/exercises/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const exercise = await storage.getExerciseDetail(id, user.id);
    if (!exercise || (!exercise.isForgeOfficial && !exercise.editable)) {
      return res.status(404).json({ message: "Exercise not found" });
    }
    res.json(exercise);
  });

  // A PROGRAM'S OWN DEMO VIDEO ON A FORGE EXERCISE (Scott, 2026-11-19, item 10). Shown to the
  // program's athletes in place of Forge's video; the exercise is untouched, so lifts logged on it
  // still count toward the strength percentile. A pasted link or an upload; one per exercise.
  // The exercise is read as the caller sees it (storage.getExerciseDetail(id, user.id)) at each
  // route, so the id in the URL is always resolved against the requester.
  async function programDemoTarget(
    res: ExpressResponse,
    userId: number,
    exercise: Awaited<ReturnType<typeof storage.getExerciseDetail>>,
  ) {
    if (!exercise || !exercise.isForgeOfficial) {
      res.status(404).json({ message: "Only a Forge exercise takes a program video; edit your own exercise's video directly." });
      return null;
    }
    const [programId] = await storage.getEffectiveCoachIds(userId);
    return { programId, exerciseId: exercise.id };
  }
  const programDemoEntitled = async (req: Request, res: ExpressResponse) => {
    if ((await getEntitlementsForCoach(currentUser(req).id)).hasWorkflowCustomization) return true;
    res.status(402).json({
      message: `This comes with Full Personalization, or free on any plan of ${FULL_PERSONALIZATION_INCLUDED_AT_ATHLETES} athletes or more.`,
    });
    return false;
  };
  const replaceProgramDemo = async (target: { programId: number; exerciseId: number }, videoUrl: string) => {
    const previous = await storage.setProgramExerciseVideo(target.programId, target.exerciseId, videoUrl);
    if (previous && previous !== videoUrl) await deleteUploadedFile(previous);
  };

  app.get("/api/coach/exercises/:id/program-video", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const exerciseId = Number(req.params.id);
    const target = await programDemoTarget(res, user.id, await storage.getExerciseDetail(exerciseId, user.id));
    if (!target) return;
    const rows = await storage.getProgramExerciseVideos(target.programId);
    res.json({ videoUrl: rows.find((r) => r.exerciseId === target.exerciseId)?.videoUrl ?? null });
  });

  app.put("/api/coach/exercises/:id/program-video", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    const parsed = programDemoLinkSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    if (!(await programDemoEntitled(req, res))) return;
    const user = currentUser(req);
    const exerciseId = Number(req.params.id);
    const target = await programDemoTarget(res, user.id, await storage.getExerciseDetail(exerciseId, user.id));
    if (!target) return;
    await replaceProgramDemo(target, parsed.data.videoUrl);
    res.json({ videoUrl: parsed.data.videoUrl });
  });

  app.post("/api/coach/exercises/:id/program-video/upload", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    // The plan and the exercise are asked BEFORE the file is accepted, so a refusal leaves nothing on disk.
    if (!(await programDemoEntitled(req, res))) return;
    const user = currentUser(req);
    const exerciseId = Number(req.params.id);
    const target = await programDemoTarget(res, user.id, await storage.getExerciseDetail(exerciseId, user.id));
    if (!target) return;
    uploadProgramDemoVideo.single("video")(req, res, async (err: unknown) => {
      if (err) return res.status(400).json({ message: err instanceof Error ? err.message : "Upload failed" });
      if (!req.file) return res.status(400).json({ message: "No video file provided" });
      const url = `/uploads/program-demo-videos/${req.file.filename}`;
      await replaceProgramDemo(target, url);
      res.status(201).json({ videoUrl: url });
    });
  });

  app.delete("/api/coach/exercises/:id/program-video", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    const user = currentUser(req);
    const exerciseId = Number(req.params.id);
    const target = await programDemoTarget(res, user.id, await storage.getExerciseDetail(exerciseId, user.id));
    if (!target) return;
    await deleteUploadedFile(await storage.removeProgramExerciseVideo(target.programId, target.exerciseId));
    res.status(204).end();
  });

  // Per-coach, not shared with staff-mates -- see favoriteExercise's own
  // comment. No ownership/visibility check beyond requireRole: favoriting
  // an id that isn't actually visible to this coach is harmless (it just
  // never shows up anywhere), so there's nothing worth a 404 over.
  app.post("/api/coach/exercises/:id/favorite", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    await storage.favoriteExercise(user.id, Number(req.params.id));
    res.status(204).end();
  });
  app.delete("/api/coach/exercises/:id/favorite", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    await storage.unfavoriteExercise(user.id, Number(req.params.id));
    res.status(204).end();
  });

  // A coach's own exercises and skill drills can never be filmed.
  //
  // videoEligible is nullable and null reads as ELIGIBLE (see the column's own comment in
  // shared/schema.ts). That is the right posture for the seeded Forge library, where the seed
  // backfill switches off everything outside the canonical list and an admin flipping one back
  // on is never silently undone. It is the wrong posture for user-generated rows: coaches create
  // exercises freely, so left as null every one of them arrives filmable, and video storage cost
  // scales with how many DISTINCT exercises carry video rather than with library size. A few
  // thousand coach-authored rows would each open their own retention bucket.
  //
  // Forced to false rather than stripped -- stripping leaves null, which is the permissive value.
  // Applied on update as well as create so a coach cannot flip their own row back on through the
  // API; the edit form never renders the control for them, but the route accepted the field.
  // An admin can still enable a specific one from the Forge library side, which is the review
  // path /admin/coach-exercises exists to feed.
  function withVideoIneligible<T extends Record<string, unknown>>(data: T): T {
    return { ...data, videoEligible: false };
  }

  app.post("/api/coach/exercises", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = insertExerciseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const exercise = await storage.createExercise(user.id, withVideoIneligible(parsed.data));
    res.status(201).json(exercise);
  });

  app.put("/api/coach/exercises/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertOwnsExercise(user.id, id);
    if (!owned) return res.status(404).json({ message: "Exercise not found" });
    const parsed = insertExerciseSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateExercise(id, withVideoIneligible(parsed.data));
    res.json(updated);
  });

  app.delete("/api/coach/exercises/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertOwnsExercise(user.id, id);
    if (!owned) return res.status(404).json({ message: "Exercise not found" });
    await storage.deleteExercise(id);
    res.status(204).end();
  });

  app.post("/api/coach/exercises/:id/report", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const exercise = await storage.getExerciseDetail(id, user.id);
    if (!exercise || (!exercise.isForgeOfficial && !exercise.editable)) {
      return res.status(404).json({ message: "Exercise not found" });
    }
    const parsed = createExerciseReportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const report = await storage.createExerciseReport(id, user.id, parsed.data);
    res.status(201).json(report);
  });

  // ---------------- Coach: Skill Bank ----------------
  // A wholly separate bank from the exercise one above -- a skills coach
  // never sees a squat here, and a strength coach never sees a hitting
  // drill in their exercise bank. See shared/schema.ts's skillExercises
  // comment for why this is a parallel table, not a category.

  app.get("/api/coach/skill-exercises", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getVisibleSkillExercisesForCoach(user.id);
    res.json(list);
  });

  app.get("/api/coach/skill-exercises/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const skillExercise = await storage.getSkillExerciseDetail(id, user.id);
    if (!skillExercise || (!skillExercise.isForgeOfficial && !skillExercise.editable)) {
      return res.status(404).json({ message: "Skill exercise not found" });
    }
    res.json(skillExercise);
  });

  app.post("/api/coach/skill-exercises", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = insertSkillExerciseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const skillExercise = await storage.createSkillExercise(user.id, withVideoIneligible(parsed.data));
    res.status(201).json(skillExercise);
  });

  app.post("/api/coach/skill-exercises/:id/favorite", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    await storage.favoriteSkillExercise(user.id, Number(req.params.id));
    res.status(204).end();
  });
  app.delete("/api/coach/skill-exercises/:id/favorite", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    await storage.unfavoriteSkillExercise(user.id, Number(req.params.id));
    res.status(204).end();
  });

  app.put("/api/coach/skill-exercises/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertOwnsSkillExercise(user.id, id);
    if (!owned) return res.status(404).json({ message: "Skill exercise not found" });
    const parsed = insertSkillExerciseSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateSkillExercise(id, withVideoIneligible(parsed.data));
    res.json(updated);
  });

  app.delete("/api/coach/skill-exercises/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertOwnsSkillExercise(user.id, id);
    if (!owned) return res.status(404).json({ message: "Skill exercise not found" });
    await storage.deleteSkillExercise(id);
    res.status(204).end();
  });

  // ---------------- Coach: Skill Programs ----------------
  // Mirrors the Programs block below it -- see the comment on
  // skillPrograms in shared/schema.ts for why it's a separate table/API,
  // not a category on the existing programs endpoints.

  app.get("/api/coach/skill-programs", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getVisibleSkillProgramsForCoach(user.id);
    res.json(list);
  });

  app.get("/api/coach/skill-programs/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const program = await storage.getVisibleSkillProgramDetail(id, user.id);
    if (!program) return res.status(404).json({ message: "Skill program not found" });
    res.json(program);
  });

  app.post("/api/coach/skill-programs", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = skillProgramStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const program = await storage.createSkillProgramWithStructure(user.id, parsed.data);
    res.status(201).json(program);
  });

  app.put("/api/coach/skill-programs/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsSkillProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Skill program not found" });
    const parsed = skillProgramStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.updateSkillProgramStructure(id, parsed.data, user.id);
    const updated = await storage.getSkillProgramFull(id);
    res.json(updated);
  });

  app.delete("/api/coach/skill-programs/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsSkillProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Skill program not found" });
    await storage.deleteSkillProgram(id);
    res.status(204).end();
  });

  // ---------------- Admin: Skill Programs ----------------
  // Same shape as /api/admin/programs above -- an admin's own account is
  // the "coach" that owns Forge-official content, so this reuses the exact
  // storage functions the coach skill-program routes above call, just
  // gated on requireRole("admin") instead. getVisibleSkillProgramsForCoach/
  // getVisibleSkillProgramDetail already compute isForgeOfficial/ownerLabel
  // generically via withOwnership, so nothing here needs to hardcode them.
  app.get("/api/admin/skill-programs", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getVisibleSkillProgramsForCoach(user.id);
    res.json(list);
  });

  app.get("/api/admin/skill-programs/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const program = await storage.getVisibleSkillProgramDetail(id, user.id);
    if (!program) return res.status(404).json({ message: "Skill program not found" });
    res.json(program);
  });

  app.post("/api/admin/skill-programs", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = skillProgramStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const program = await storage.createSkillProgramWithStructure(user.id, parsed.data);
    res.status(201).json(program);
  });

  app.put("/api/admin/skill-programs/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsSkillProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Skill program not found" });
    const parsed = skillProgramStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.updateSkillProgramStructure(id, parsed.data, user.id);
    const updated = await storage.getSkillProgramFull(id);
    res.json(updated);
  });

  app.delete("/api/admin/skill-programs/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsSkillProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Skill program not found" });
    await storage.deleteSkillProgram(id);
    res.status(204).end();
  });

  app.get("/api/coach/skill-assignments", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getSkillAssignmentsForCoach(user.id);
    res.json(list);
  });

  app.post("/api/coach/skill-assignments", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = insertSkillAssignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const usable = await storage.getSkillProgramIfUsableByCoach(user.id, parsed.data.skillProgramId);
    if (!usable) return res.status(404).json({ message: "Skill program not found" });

    // INCLUDING HELD: a MEMBERSHIP check, not a current-squad view. Filtering here would
    // answer "Athlete not on your roster" about somebody sitting on the coach's own screen
    // under "On hold" -- a wrong explanation is worse than a missing one. The refusal a parked
    // seat earns comes from assertSeatIsNotHeld, which names the hold and the return date.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    const rosterIds = new Set(roster.map((a) => a.id));
    const invalidAthlete = parsed.data.athletes.find((a) => !rosterIds.has(a.athleteId));
    if (invalidAthlete) {
      return res.status(400).json({ message: "Athlete not on your roster" });
    }

    const result = await storage.createSkillAssignment(
      user.id,
      parsed.data.skillProgramId,
      parsed.data.athletes,
      parsed.data.startDate,
      parsed.data.dateOverrides,
      parsed.data.durationWeeks,
    );
    res.status(201).json(result);
  });

  // ---------------- Coach: Classes ----------------
  // A coach's own Class is private to their roster (never shown to a Free
  // Agent, who has no coach); an admin's Forge Class (see the /api/admin
  // block further down) shows up here too, read-only, exactly like a Forge
  // program or skill program. getVisibleClassesForCoach already merges
  // both -- called with either a coach's or an admin's own id, since an
  // admin's "coach id" for Classes purposes is just their own user id.

  app.get("/api/coach/classes", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getVisibleClassesForCoach(user.id);
    res.json(list);
  });

  // Registered before the /:id route below so this literal path wins --
  // Express matches routes in registration order, and :id would otherwise
  // swallow "analytics" as an (invalid, NaN) id. Same pattern as the
  // admin analytics route.
  app.get("/api/coach/classes/analytics", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const analytics = await storage.getCoachClassAnalytics(user.id);
    res.json(analytics);
  });

  app.get("/api/coach/classes/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const cls = await storage.getClassIfUsableByCoach(user.id, id);
    if (!cls) return res.status(404).json({ message: "Class not found" });
    const full = await storage.getClassFull(id);
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    res.json({
      ...full,
      ownerLabel: cls.isForgeOfficial ? "FORGE" : "YOU",
      editable: coachIds.includes(cls.coachId),
    });
  });

  app.post("/api/coach/classes", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = classStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const cls = await storage.createClassWithStructure(user.id, parsed.data, false);
    res.status(201).json(cls);
  });

  app.put("/api/coach/classes/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsClass(user.id, id);
    if (!owned) return res.status(404).json({ message: "Class not found" });
    const parsed = classStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.updateClassStructure(id, parsed.data);
    const updated = await storage.getClassFull(id);
    res.json(updated);
  });

  // Quick publish/unpublish from the class list card -- same effect as
  // flipping the toggle in the builder and saving, without needing the
  // full lesson structure payload.
  app.patch("/api/coach/classes/:id/publish", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsClass(user.id, id);
    if (!owned) return res.status(404).json({ message: "Class not found" });
    const schema = z.object({ isDraft: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.setClassDraftState(id, parsed.data.isDraft);
    if (!updated) return res.status(404).json({ message: "Class not found" });
    res.json(updated);
  });

  app.delete("/api/coach/classes/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsClass(user.id, id);
    if (!owned) return res.status(404).json({ message: "Class not found" });
    const result = await storage.deleteClass(id);
    if (!result.deleted) {
      return res.status(409).json({
        message: `Can't delete, ${result.enrolledCount} athlete${result.enrolledCount === 1 ? "" : "s"} enrolled. Unpublish it instead if you don't want new signups.`,
      });
    }
    res.status(204).end();
  });

  app.get("/api/coach/classes/:id/roster", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const usable = await storage.getClassIfUsableByCoach(user.id, id);
    if (!usable) return res.status(404).json({ message: "Class not found" });
    const roster = await storage.getClassRosterForCoach(user.id, id);
    res.json(roster);
  });

  // Quiz attempts per athlete and per question, and each athlete's notes, for this coach's
  // enrollments in the class (2026-10-04). Same scope as the roster.
  app.get("/api/coach/classes/:id/insights", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const usable = await storage.getClassIfUsableByCoach(user.id, id);
    if (!usable) return res.status(404).json({ message: "Class not found" });
    res.json(await storage.getClassInsightsForCoach(user.id, id));
  });

  // Reset an athlete's Classes-specific completion gating (per lesson, or
  // the whole class when lessonId is omitted) so they have to re-read/
  // re-pass to be marked done again. Never touches their calendar
  // assignments or logged training data -- see resetClassLessonProgress.
  app.post(
    "/api/coach/classes/:id/roster/:athleteId/reset",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const athleteId = Number(req.params.athleteId);
      const usable = await storage.getClassIfUsableByCoach(user.id, id);
      if (!usable) return res.status(404).json({ message: "Class not found" });
      const schema = z.object({ lessonId: z.number().optional() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const result = await storage.resetClassLessonProgress(
        user.id,
        id,
        athleteId,
        parsed.data.lessonId,
      );
      if (!result) return res.status(404).json({ message: "Enrollment or lesson not found" });
      if (result.notifyAthlete) {
        const n = result.notifyAthlete;
        await notifyUser(
          n.athleteId,
          "class_progress_reset",
          "Progress reset",
          n.lessonNumber != null
            ? `Your coach reset Lesson ${n.lessonNumber} (${n.lessonTitle}) in ${n.className} -- give it another read and pass the quiz again.`
            : `Your coach reset your progress in ${n.className} -- give it another read and pass through it again.`,
          `/athlete/classes/${id}`,
        );
      }
      const roster = await storage.getClassRosterForCoach(user.id, id);
      res.json(roster);
    },
  );

  app.post("/api/coach/classes/:id/enroll", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const usable = await storage.getClassIfUsableByCoach(user.id, id);
    if (!usable) return res.status(404).json({ message: "Class not found" });
    if (usable.isDraft) {
      return res.status(400).json({ message: "Publish this class before enrolling athletes." });
    }
    const schema = z.object({ athleteId: z.number(), startDate: z.string() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    // INCLUDING HELD: a MEMBERSHIP check, not a current-squad view. Filtering here would
    // answer "Athlete not on your roster" about somebody sitting on the coach's own screen
    // under "On hold" -- a wrong explanation is worse than a missing one. The refusal a parked
    // seat earns comes from assertSeatIsNotHeld, which names the hold and the return date.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    if (!roster.some((a) => a.id === parsed.data.athleteId)) {
      return res.status(400).json({ message: "Athlete not on your roster" });
    }
    const prereq = await storage.isClassPrerequisiteSatisfied(parsed.data.athleteId, id);
    if (!prereq.satisfied) {
      return res
        .status(400)
        .json({ message: `This athlete needs to complete "${prereq.prerequisiteName}" first.` });
    }
    const { enrollment, newlyUnlocked } = await storage.enrollAthleteInClass(
      user.id,
      id,
      parsed.data.athleteId,
      parsed.data.startDate,
    );
    await notifyNewlyUnlockedLessons(newlyUnlocked);
    res.status(201).json(enrollment);
  });

  app.post(
    "/api/coach/classes/:id/lessons/:lessonId/unlock",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const lessonId = Number(req.params.lessonId);
      const usable = await storage.getClassIfUsableByCoach(user.id, id);
      if (!usable) return res.status(404).json({ message: "Class not found" });
      const schema = z.object({ athleteId: z.number() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      // getClassEnrollmentForAthlete only checks (athleteId, classId) -- a
      // shared Forge-official class can have athletes enrolled by many
      // different coaches, so without this roster check any coach could
      // force-unlock a lesson for (and read the full class progress of) an
      // athlete who isn't theirs, same as /enroll above already guards for.
      // INCLUDING HELD: a MEMBERSHIP check, not a current-squad view. Filtering here would
      // answer "Athlete not on your roster" about somebody sitting on the coach's own screen
      // under "On hold" -- a wrong explanation is worse than a missing one. The refusal a parked
      // seat earns comes from assertSeatIsNotHeld, which names the hold and the return date.
      const roster = await storage.getRosterForCoachIncludingHeld(user.id);
      if (!roster.some((a) => a.id === parsed.data.athleteId)) {
        return res.status(400).json({ message: "Athlete not on your roster" });
      }
      const enrollment = await storage.getClassEnrollmentForAthlete(parsed.data.athleteId, id);
      if (!enrollment) return res.status(404).json({ message: "Athlete not enrolled" });
      const { newlyUnlocked, blockedByPurchase } = await storage.manuallyUnlockLesson(
        enrollment.id,
        lessonId,
      );
      // A priced lesson is an individual purchase -- the athlete buys it for
      // themselves and no coach-side unlock covers it. Say so, instead of
      // returning progress that still shows the lesson locked for no
      // visible reason.
      if (blockedByPurchase) {
        return res.status(400).json({
          message:
            "This lesson is an individual purchase. Unlocking clears the pacing rules, but the athlete still needs to buy it from their own account.",
        });
      }
      await notifyNewlyUnlockedLessons(newlyUnlocked);
      const progress = await storage.getClassProgressForAthlete(parsed.data.athleteId, id);
      res.json(progress);
    },
  );

  // A coach's own pacing override for a class they've assigned to their
  // roster -- "how many days between lessons" and "how many logged
  // sessions of the drill work" a coach requires before the next lesson
  // unlocks, layered on top of (and replacing) whatever default the class's
  // author picked. Uses getClassIfUsableByCoach (not assertCoachOwnsClass),
  // deliberately -- this must work on a Forge-official class a coach didn't
  // author, since it's pacing, not content, and content stays admin-only.
  app.get("/api/coach/classes/:id/coach-settings", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const usable = await storage.getClassIfUsableByCoach(user.id, id);
    if (!usable) return res.status(404).json({ message: "Class not found" });
    const settings = await storage.getClassCoachSettings(user.id, id);
    res.json({
      minSessionsRequired: settings?.minSessionsRequired ?? null,
      minDaysElapsed: settings?.minDaysElapsed ?? null,
    });
  });

  app.put("/api/coach/classes/:id/coach-settings", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const usable = await storage.getClassIfUsableByCoach(user.id, id);
    if (!usable) return res.status(404).json({ message: "Class not found" });
    const parsed = classCoachSettingsInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const settings = await storage.upsertClassCoachSettings(user.id, id, parsed.data);
    res.json({
      minSessionsRequired: settings.minSessionsRequired,
      minDaysElapsed: settings.minDaysElapsed,
    });
  });

  // Not scoped to a specific class -- authored in the class builder before
  // the page's own Save click, same "upload now, reference the returned
  // URL, persist on the next real save" pattern as /api/coach/annotations.
  // Shared by both a coach (their own class) and an admin (a Forge class);
  // ownership of the class itself is still enforced by the classes PUT
  // route that actually persists this URL onto a content page.
  app.post("/api/classes/lesson-quiz/draft", requireRole(["coach", "admin"]), requireActiveCoachPlan, async (req, res) => {
    const parsed = z
      .object({
        pages: z.array(z.object({ title: z.string().trim().max(200).optional(), body: z.string().trim().min(1).max(20000) })).min(1).max(30),
        count: z.number().int().min(2).max(12).optional(),
        readingLevel: z.enum(CLASS_READING_LEVELS).nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const questions = await storage.generateQuizFromLessonText(parsed.data.pages, parsed.data.count ?? 6, parsed.data.readingLevel);
    if (questions === null) return res.status(503).json({ message: "Couldn't draft a quiz right now. Try again, or write it." });
    res.json({ questions });
  });

  // Flashcards drafted from a lesson's pages, for the class builder (coach or admin). The
  // pages are sent as typed, saved or not, so an unsaved lesson can be drafted too.
  app.post("/api/classes/lesson-flashcards/draft", requireRole(["coach", "admin"]), requireActiveCoachPlan, async (req, res) => {
    const parsed = z
      .object({
        pages: z.array(z.object({ title: z.string().trim().max(200).optional(), body: z.string().trim().min(1).max(20000) })).min(1).max(30),
        count: z.number().int().min(3).max(25).optional(),
        readingLevel: z.enum(CLASS_READING_LEVELS).nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const cards = await storage.generateFlashcardsFromLessonText(parsed.data.pages, parsed.data.count ?? 10, parsed.data.readingLevel);
    if (cards === null) return res.status(503).json({ message: "Couldn't draft cards right now. Try again, or type them." });
    res.json({ cards });
  });

  app.post("/api/classes/lesson-media/video", requireRole(["coach", "admin"]), requireDiskSpace, (req, res) => {
    uploadLessonVideo.single("video")(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : "Upload failed";
        return res.status(400).json({ message });
      }
      if (!req.file) return res.status(400).json({ message: "No video file provided" });
      res.status(201).json({ url: `/uploads/lesson-videos/${req.file.filename}` });
    });
  });

  app.post("/api/classes/lesson-media/attachment", requireRole(["coach", "admin"]), requireDiskSpace, (req, res) => {
    uploadLessonAttachment.single("file")(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : "Upload failed";
        return res.status(400).json({ message });
      }
      if (!req.file) return res.status(400).json({ message: "No file provided" });
      res.status(201).json({
        url: `/uploads/lesson-attachments/${req.file.filename}`,
        name: req.file.originalname,
      });
    });
  });

  app.post("/api/classes/lesson-media/image", requireRole(["coach", "admin"]), requireDiskSpace, (req, res) => {
    uploadLessonImage.single("image")(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : "Upload failed";
        return res.status(400).json({ message });
      }
      if (!req.file) return res.status(400).json({ message: "No image file provided" });
      res.status(201).json({ url: `/uploads/lesson-images/${req.file.filename}` });
    });
  });

  // ---------------- Coach: Coaches Corner ----------------
  // Admin-authored coach education (program-design theory, Olympic lift
  // technique, youth development, arm care, reading Forge's own analytics,
  // season planning, coaching communication) -- a single paywalled bundle,
  // not priced per-track. The catalog itself is always visible (title,
  // description, lesson count) so the locked state still reads as a real
  // teaser rather than an empty page; lesson content is stripped out until
  // hasCoachesCornerAccess is true for this coach.
  // A coach's standing on every track, computed once for the catalog, the paths and the
  // certificates: "completed" is every lesson read and the quiz passed (or no quiz).
  async function academyProgressForCoach(coachId: number) {
    const [tracks, completionDates, bestAttempts] = await Promise.all([
      storage.getAllAcademyTracks(),
      storage.getAcademyCompletionDatesForCoach(coachId),
      storage.getBestAcademyQuizAttemptsForCoach(coachId),
    ]);
    const byTrack = new Map<
      number,
      { lessonsRead: number; lessonCount: number; quizQuestionCount: number; bestAttempt: any; completed: boolean; lastReadAt: Date | null; completedAt: Date | null }
    >();
    for (const t of tracks) {
      const readDates = t.lessons.map((l) => completionDates.get(l.id)).filter((d): d is Date => d instanceof Date);
      const read = readDates.length;
      const best = bestAttempts.get(t.id) ?? null;
      const quizPassed = t.quizQuestions.length === 0 ? true : Boolean(best?.passed);
      const completed = t.lessons.length > 0 && read === t.lessons.length && quizPassed;
      const lastReadAt = readDates.length > 0 ? new Date(Math.max(...readDates.map((d) => d.getTime()))) : null;
      // Done when the later of the last lesson read and the passing attempt happened.
      const completedAt = completed
        ? new Date(Math.max(lastReadAt?.getTime() ?? 0, best?.passed ? best.completedAt.getTime() : 0))
        : null;
      byTrack.set(t.id, {
        lessonsRead: read,
        lessonCount: t.lessons.length,
        quizQuestionCount: t.quizQuestions.length,
        bestAttempt: best,
        completed,
        lastReadAt,
        completedAt,
      });
    }
    return { tracks, byTrack };
  }

  app.get("/api/coach/academy/tracks", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const unlocked = await hasCoachesCornerAccess(user);
    const { tracks, byTrack } = unlocked
      ? await academyProgressForCoach(user.id)
      : { tracks: await storage.getAllAcademyTracks(), byTrack: new Map() };
    res.json(
      tracks.map((t) => {
        const p = byTrack.get(t.id);
        return {
          id: t.id,
          title: t.title,
          description: t.description,
          lessonCount: t.lessons.length,
          unlocked,
          lessonsRead: p?.lessonsRead ?? 0,
          quizQuestionCount: t.quizQuestions.length,
          bestAttempt: p?.bestAttempt ?? null,
          completed: unlocked && Boolean(p?.completed),
          // The date the track was released (2026-10-04): what tells a coach when new content
          // arrived. It is the only thing that does, since the monthly digest was deleted.
          releasedAt: t.createdAt,
          lastReadAt: p?.lastReadAt ?? null,
          completedAt: p?.completedAt ?? null,
        };
      }),
    );
  });

  // Learning paths with the coach's progress through each. Visible locked too, as a teaser.
  app.get("/api/coach/academy/paths", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const unlocked = await hasCoachesCornerAccess(user);
    const paths = await storage.listAcademyPaths();
    const { byTrack } = unlocked ? await academyProgressForCoach(user.id) : { byTrack: new Map() };
    res.json(
      paths.map((p) => {
        const tracks = p.tracks.map((t) => ({ ...t, completed: Boolean(byTrack.get(t.id)?.completed) }));
        const done = tracks.filter((t) => t.completed).length;
        return { ...p, unlocked, tracks, tracksCompleted: done, completed: unlocked && tracks.length > 0 && done === tracks.length };
      }),
    );
  });

  app.get("/api/coach/academy/paths/:id/certificate", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    if (!(await hasCoachesCornerAccess(user))) {
      return res.status(402).json({ message: "Coaches Corner isn't unlocked on this account." });
    }
    const path = await storage.getAcademyPath(Number(req.params.id));
    if (!path) return res.status(404).json({ message: "Path not found" });
    const { tracks, byTrack } = await academyProgressForCoach(user.id);
    const inPath = tracks.filter((t) => path.tracks.some((pt) => pt.id === t.id));
    if (inPath.length === 0 || !inPath.every((t) => byTrack.get(t.id)?.completed)) {
      return res.status(409).json({ message: "Finish every track in the path to earn its certificate." });
    }
    const latest = inPath
      .map((t) => byTrack.get(t.id)?.bestAttempt?.completedAt)
      .filter((d): d is Date => d instanceof Date)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    res.json({
      trackTitle: path.title,
      coachName: user.name,
      lessonCount: inPath.reduce((n, t) => n + t.lessons.length, 0),
      quiz: null,
      trackCount: inPath.length,
      completedAt: latest ?? new Date(),
      estimatedMinutes: inPath.reduce((n, t) => n + t.lessons.reduce((m, l) => m + (l.estMinutes ?? 0), 0), 0),
    });
  });

  app.get("/api/admin/academy/paths", requireRole("admin"), async (_req, res) => {
    res.json(await storage.listAcademyPaths());
  });
  app.post("/api/admin/academy/paths", requireRole("admin"), async (req, res) => {
    const parsed = academyPathInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const id = await storage.createAcademyPath(parsed.data);
    res.status(201).json(await storage.getAcademyPath(id));
  });
  app.put("/api/admin/academy/paths/:id", requireRole("admin"), async (req, res) => {
    const parsed = academyPathInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const ok = await storage.updateAcademyPath(Number(req.params.id), parsed.data);
    if (!ok) return res.status(404).json({ message: "Path not found" });
    res.json(await storage.getAcademyPath(Number(req.params.id)));
  });
  app.delete("/api/admin/academy/paths/:id", requireRole("admin"), async (req, res) => {
    const ok = await storage.deleteAcademyPath(Number(req.params.id));
    if (!ok) return res.status(404).json({ message: "Path not found" });
    res.status(204).end();
  });

  app.get("/api/coach/academy/tracks/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const track = await storage.getAcademyTrackFull(id);
    if (!track) return res.status(404).json({ message: "Track not found" });
    const unlocked = await hasCoachesCornerAccess(user);
    if (!unlocked) {
      return res.json({
        id: track.id,
        title: track.title,
        description: track.description,
        unlocked: false,
        lessons: track.lessons.map((l) => ({ id: l.id, lessonNumber: l.lessonNumber, title: l.title })),
      });
    }
    const [completions, bestAttempt, notes] = await Promise.all([
      storage.getAcademyCompletionsForCoach(user.id),
      storage.getBestAcademyQuizAttempt(user.id, id),
      storage.getAcademyLessonNotesForCoach(user.id),
    ]);
    res.json({
      id: track.id,
      title: track.title,
      description: track.description,
      unlocked: true,
      // `note` is this coach's own and nobody else's (academyLessonNotes).
      lessons: track.lessons.map((l) => ({ ...l, completed: completions.has(l.id), note: notes.get(l.id)?.body ?? "" })),
      // Never the key before grading: ordering and matching go out shuffled, fill-in-the-blank
      // bare (shared/class-quiz-grading.ts). Multiple choice keeps its answer rows, whose
      // isCorrect flag the quiz has always carried so a coach can expand any answer after.
      quizQuestions: track.quizQuestions.map((q) => ({
        ...q,
        questionType: q.questionType ?? "multiple_choice",
        payload: athleteFacingPayload((q.questionType ?? "multiple_choice") as QuizQuestionType, q.payload ?? null),
      })),
      bestAttempt,
    });
  });

  app.post(
    "/api/coach/academy/lessons/:id/complete",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      if (!(await hasCoachesCornerAccess(user))) {
        return res.status(402).json({ message: "Coaches Corner isn't open for purchase yet." });
      }
      const id = Number(req.params.id);
      const schema = z.object({ completed: z.boolean() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      await storage.setAcademyLessonComplete(user.id, id, parsed.data.completed);
      res.status(204).end();
    },
  );

  // "Flag this lesson", with a required reason (2026-10-04). Filed for the admin's analytics
  // page, where the open list is worked and each flag resolved.
  app.post("/api/coach/academy/lessons/:id/flag", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    if (!(await hasCoachesCornerAccess(user))) {
      return res.status(402).json({ message: "Coaches Corner isn't unlocked on this account." });
    }
    const parsed = z.object({ reason: z.string().trim().min(10, "Say what's wrong in at least a sentence.").max(2000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const row = await storage.flagAcademyLesson(user.id, Number(req.params.id), parsed.data.reason);
    if (!row) return res.status(404).json({ message: "Lesson not found" });
    res.status(201).json({ ok: true });
  });

  // A Coaches Corner lesson, narrated once and cached (server/read-aloud.ts). Same gate as
  // reading it. 204 when no provider is configured.
  app.post("/api/coach/academy/lessons/:id/narration", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    if (!(await hasCoachesCornerAccess(user))) {
      return res.status(402).json({ message: "Coaches Corner isn't unlocked on this account." });
    }
    const lesson = await storage.getAcademyLesson(Number(req.params.id));
    if (!lesson) return res.status(404).json({ message: "Lesson not found" });
    try {
      const url = await getOrCreateNarration(`${lesson.title}.\n\n${lesson.content}`);
      if (!url) return res.status(204).end();
      res.json({ url });
    } catch (err) {
      console.error("read-aloud failed", err);
      res.status(503).json({ message: "The narrator isn't available right now." });
    }
  });

  // A coach's private note on a lesson (2026-10-04). Read back on the track detail; written
  // here. Nobody else, admin included, has a route to it.
  app.put("/api/coach/academy/lessons/:id/note", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    if (!(await hasCoachesCornerAccess(user))) {
      return res.status(402).json({ message: "Coaches Corner isn't unlocked on this account." });
    }
    const parsed = z.object({ body: z.string().max(4000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    await storage.saveAcademyLessonNote(user.id, Number(req.params.id), parsed.data.body);
    res.json({ ok: true });
  });

  // A scored quiz attempt. The client sends picks; the server grades against the stored
  // answers and keeps every attempt. See academyQuizAttempts.
  app.post("/api/coach/academy/tracks/:id/quiz-attempt", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    if (!(await hasCoachesCornerAccess(user))) {
      return res.status(402).json({ message: "Coaches Corner isn't unlocked on this account." });
    }
    // One submission per question, of the question's own kind (shared/class-quiz-grading.ts).
    // `picks` is the shape the multiple-choice-only client sent before 2026-10-04; a build
    // still carrying it keeps working.
    const parsed = z
      .object({
        answers: z
          .array(
            z.object({
              questionId: z.number().int(),
              answerId: z.number().int().nullable().optional(),
              text: z.string().max(300).nullable().optional(),
              order: z.array(z.string().max(200)).max(10).nullable().optional(),
              matches: z.record(z.string().max(200), z.string().max(200)).nullable().optional(),
            }),
          )
          .max(50)
          .optional(),
        picks: z.array(z.object({ questionId: z.number().int(), answerId: z.number().int() })).max(50).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const submissions = parsed.data.answers ?? parsed.data.picks ?? [];
    const result = await storage.recordAcademyQuizAttempt(user.id, Number(req.params.id), submissions);
    if (!result) return res.status(404).json({ message: "No quiz on that track." });
    res.json(result);
  });

  // The certificate's facts, from the server: the track, the coach's name, every lesson read
  // and the best passing attempt. A track not completed gets a 409 and no certificate.
  app.get("/api/coach/academy/tracks/:id/certificate", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    if (!(await hasCoachesCornerAccess(user))) {
      return res.status(402).json({ message: "Coaches Corner isn't unlocked on this account." });
    }
    const id = Number(req.params.id);
    const track = await storage.getAcademyTrackFull(id);
    if (!track) return res.status(404).json({ message: "Track not found" });
    const [completions, best] = await Promise.all([
      storage.getAcademyCompletionsForCoach(user.id),
      storage.getBestAcademyQuizAttempt(user.id, id),
    ]);
    const allRead = track.lessons.length > 0 && track.lessons.every((l) => completions.has(l.id));
    const quizPassed = track.quizQuestions.length === 0 || Boolean(best?.passed);
    if (!allRead || !quizPassed) {
      return res.status(409).json({ message: "Finish every lesson and pass the quiz to earn the certificate." });
    }
    res.json({
      trackTitle: track.title,
      coachName: user.name,
      lessonCount: track.lessons.length,
      quiz: best ? { correct: best.correct, total: best.total } : null,
      completedAt: best?.completedAt ?? new Date(),
      // Minutes of reading, from the lessons' own estimates: what a director would ask.
      estimatedMinutes: track.lessons.reduce((sum, l) => sum + (l.estMinutes ?? 0), 0),
    });
  });

  // Ask Forge's coaching library: grounded in the Corner's own lessons, nothing outside Forge.
  // See askCoachesCornerLibrary. Same gate as the lessons themselves.
  app.post("/api/coach/academy/ask", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    if (!(await hasCoachesCornerAccess(user))) {
      return res.status(402).json({ message: "Coaches Corner isn't unlocked on this account." });
    }
    const parsed = z
      .object({
        question: z.string().trim().min(3).max(1000),
        history: z
          .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) }))
          .max(10)
          .optional(),
        // The coach opts in per question; aggregates only (getRosterContextForCoach).
        includeRoster: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const rosterContext = parsed.data.includeRoster ? await storage.getRosterContextForCoach(user.id) : null;
    const result = await storage.askCoachesCornerLibrary({ ...parsed.data, rosterContext });
    if (!result) return res.status(503).json({ message: "The library can't answer right now. Try again in a minute." });
    res.json(result);
  });

  // "This didn't answer my question": the coach files it, with the answer the library gave,
  // and the admin reads the list when deciding what to write next.
  app.post("/api/coach/academy/ask/flag", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    if (!(await hasCoachesCornerAccess(user))) {
      return res.status(402).json({ message: "Coaches Corner isn't unlocked on this account." });
    }
    const parsed = z
      .object({ question: z.string().trim().min(3).max(1000), answerGiven: z.string().trim().max(6000).nullable().optional() })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    await storage.fileCoachesCornerQuestion(user.id, parsed.data.question, parsed.data.answerGiven ?? null);
    res.status(201).json({ ok: true });
  });

  app.get("/api/admin/coaches-corner/questions", requireRole("admin"), async (_req, res) => {
    res.json(await storage.listOpenCoachesCornerQuestions());
  });
  app.post("/api/admin/coaches-corner/questions/:id/resolve", requireRole("admin"), async (req, res) => {
    const parsed = z.object({ adminNote: z.string().trim().max(500).nullable().optional() }).safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const ok = await storage.resolveCoachesCornerQuestion(Number(req.params.id), parsed.data.adminNote ?? null);
    if (!ok) return res.status(404).json({ message: "Question not found or already resolved" });
    res.json({ ok: true });
  });

  app.get("/api/admin/coaches-corner/lesson-flags", requireRole("admin"), async (_req, res) => {
    res.json(await storage.listOpenAcademyLessonFlags());
  });
  app.post("/api/admin/coaches-corner/lesson-flags/:id/resolve", requireRole("admin"), async (req, res) => {
    const parsed = z.object({ adminNote: z.string().trim().max(500).nullable().optional() }).safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const ok = await storage.resolveAcademyLessonFlag(Number(req.params.id), parsed.data.adminNote ?? null);
    if (!ok) return res.status(404).json({ message: "Flag not found or already resolved" });
    res.json({ ok: true });
  });

  // Completion analytics: counts per track, lesson and question. No coach is named.
  app.get("/api/admin/coaches-corner/analytics", requireRole("admin"), async (_req, res) => {
    res.json(await storage.getCoachesCornerAnalytics());
  });

  // The Corner is priced as a standalone monthly add-on, but nothing can
  // record the purchase yet -- see hasCoachesCornerAccess's own comment. A
  // coach who already has access never hits this route (the client only
  // shows the "Unlock" button when hasCoachesCornerAccess said no), so this
  // stays a dead end either way: pre-billing it's the same "not live yet"
  // stub every other paywall stub uses, post-billing it points the coach at
  // the real fix instead of a message claiming this can never be purchased
  // even once it actually can.
  /* A THIRD DOOR ONTO THE SAME PURCHASE, WITH NEITHER GUARD (fixed 2026-10-14).
   *
   * This calls createCoachAddOnCheckout for coaches_corner exactly as
   * /api/billing/checkout/coach-add-on does, and carried requireRole("coach") alone:
   *
   *   - No primary-coach guard, so an assistant could start a checkout that lands the add-on on
   *     their OWN row -- which ownsCoachesCorner does not read, since it resolves off the
   *     primary. The same bug fixed on the other two coach checkouts, through a third door.
   *   - No requireWebCheckout, so the route answered from INSIDE the native app with a Stripe
   *     checkout URL. Coaches Corner is sold through StoreKit on iOS; a web checkout reachable
   *     from the app is the 3.1.1 exposure requireWebCheckout exists to close, and
   *     stripe-checkout.test.ts names four routes by hand and never knew about this one.
   *
   * Found by the billing sweep. The scan that should have caught it discovers routes by the
   * "/api/billing/checkout/" path prefix, and this one is not under it -- so the scan now
   * discovers by what a handler CALLS instead. */
  app.post(
    "/api/coach/academy/unlock",
    requireRole("coach"),
    requirePrimaryCoachForBilling,
    requireWebCheckout,
    async (req, res) => {
    if (testingUnlockAllPaywalls) return res.status(204).end();
    const { successUrl, cancelUrl } = checkoutReturnUrls(req, "/coach/coaches-corner");
    const user = currentUser(req);
    const result = await createCoachAddOnCheckout(
      user.id,
      user.email,
      "coaches_corner",
      successUrl,
      cancelUrl,
    );
    // While billing is closed this is chargingClosed()'s own sentence, which is
    // the same answer /api/billing/checkout/coach-add-on gives -- one message for
    // "nothing is for sale yet", not a second one invented here.
    if ("error" in result) return res.status(402).json({ message: result.error });
      res.json(result);
    },
  );

  // WHAT THIS COACH MAY DO, resolved server-side. Same standing as
  // /api/athlete/camera-access: a convenience for the interface, never the
  // enforcement -- every academy route keeps its own gate.
  app.get("/api/coach/entitlements", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const entitlements = await getEntitlementsForCoach(user.id);
    const coachesCorner = await coachesCornerAccessFor(user);
    // An add-on is the PROGRAM's, so what is owned is read off the primary coach's row -- the
    // row a purchase lands on (see applyAppleIapVerification and the Stripe webhook).
    const primary = await storage.getUser((await storage.getEffectiveCoachIds(user.id))[0]);
    const ownedAddOns = new Set(activeAddOns(primary?.billingAddOns, primary?.addOnTerms as AddOnTerms | null));
    /* `unlocked` is "may this program use it today", `owned` is "did it buy it". They differ for a
     * comped program and for a band that includes the thing, and the page needs both: one "locked"
     * state for all three either offers to sell something already held or implies a purchase that
     * never happened. Decided here so the page never re-derives an entitlement. */
    const addOnStatus = (id: AddOnId): { unlocked: boolean; owned: boolean } => {
      if (id === "coaches_corner") return { unlocked: coachesCorner.unlocked, owned: coachesCorner.owned };
      if (id === "full_bundle") {
        return {
          unlocked:
            entitlements.hasCustomColors &&
            entitlements.hasTeamIdentity &&
            entitlements.hasWorkflowCustomization &&
            entitlements.hasPersonalPage,
          owned: ownedAddOns.has(id),
        };
      }
      if (id === "coach_video_storage") {
        const limits = primary
          ? getVideoRetentionLimits({
              hasVideoStorageAddOn: primary.hasVideoStorageAddOn,
              freeAgentAddOns: primary.freeAgentAddOns,
              billingAddOns: primary.billingAddOns,
              addOnTerms: primary.addOnTerms as AddOnTerms | null,
              isBetaAccount: primary.isBetaAccount,
              trialExpiresAt: primary.trialExpiresAt,
              dateOfBirth: primary.dateOfBirth,
            })
          : VIDEO_RETENTION;
        return { unlocked: limits.totalCap > VIDEO_RETENTION.totalCap, owned: ownedAddOns.has(id) };
      }
      return { unlocked: false, owned: ownedAddOns.has(id) };
    };
    res.json({
      ...entitlements,
      coachesCorner,
      purchasableAddOns: COACH_PURCHASABLE_ADD_ON_ORDER.map((id) => ({
        id,
        label: BILLING_ADD_ONS[id].label,
        description: BILLING_ADD_ONS[id].description,
        monthlyPriceCents: BILLING_ADD_ONS[id].monthlyPriceCents,
        ...addOnStatus(id),
      })),
      // Whether the program's plan is live: the camera, skill recording and the coach AI tools
      // follow it (coachPlanIsActive). The client says so instead of drawing dead buttons.
      planActive: await coachMayUseOwnTools(user.id),
      billingOpen: BILLING_LIVE,
    });
  });

  // ---------------- Admin: Forge Exercise Library ----------------
  // An admin's own exercise bank *is* the Forge library -- everything they
  // create here is automatically shared, read-only, with every coach (see
  // getVisibleExercisesForCoach). Admins have no calendar or roster access.

  app.get("/api/admin/exercises", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    // ?includeHidden=1 is the Forge Library page alone: its Hidden filter lists what the 2026-11-22
    // library review hid, so an admin can bring one back. The admin pickers (program and class
    // builders) call this route without it and never see a hidden row.
    const list = await storage.getExercisesByCoach(user.id, {
      includeAllAdmins: true,
      includeHidden: req.query.includeHidden === "1",
    });
    res.json(list);
  });

  // Bring back an exercise the library review hid. It never deletes or re-hides anything; the
  // seed will not hide a restored row again (restoredAt).
  app.post("/api/admin/exercises/:id/restore", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const exercise = await storage.getExercise(id);
    if (!exercise || !(await adminReadableOwnerIds(user.id)).includes(exercise.coachId)) {
      return res.status(404).json({ message: "Exercise not found" });
    }
    res.json(await storage.restoreExercise(id));
  });

  app.get("/api/admin/exercises/summary", requireRole("admin"), async (req, res) => {
    res.json(await storage.summarizeExercisesForAdmin(currentUser(req).id));
  });

  app.get("/api/admin/exercises/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const exercise = await storage.getExerciseDetail(id, user.id);
    if (!exercise || !(await adminReadableOwnerIds(user.id)).includes(exercise.coachId)) {
      return res.status(404).json({ message: "Exercise not found" });
    }
    res.json(exercise);
  });

  /** THE DEMO-VIDEO BACKFILL. Dry run and apply, deliberately two routes.
   *
   * Every seeded videoUrl is a youtube.com/results search link, so nothing embeds and the pill
   * leaves the app. `dry-run` reports what WOULD be written, including a per-channel median
   * duration so a talky channel is dropped on evidence; `apply` writes it. Both are admin-only
   * and both refuse when YOUTUBE_API_KEY is unset, with that said plainly rather than as a
   * generic 500 -- the key lives in Render's environment and a missing one is an operator fact,
   * not a bug.
   *
   * Placeholders only, re-checked per row at write time. See server/exercise-video-backfill.ts. */
  const videoBackfillBody = z.object({
    channels: z.array(z.string().trim().min(1).max(100)).min(1).max(30).optional(),
    maxDurationSeconds: z.number().int().min(10).max(3600).optional(),
    maxVideosPerChannel: z.number().int().min(50).max(5000).optional(),
    /* Searching YouTube for what the channels do not have. Off unless asked for: one search is
     * 100 quota units against 10,000 a day, where the whole channel pass costs under 1,000.
     * Capped so a run cannot silently spend the day's allowance -- the response says how many
     * exercises are still waiting so a pass can be continued tomorrow. */
    searchUnmatched: z.boolean().optional(),
    maxSearches: z.number().int().min(1).max(95).optional(),
    /** The skill drills instead of the lifts (2026-11-19). One library per run. */
    kind: z.enum(["exercise", "skill"]).optional(),
  });

  // The dry run is the only route that talks to YouTube. It is SAVED (exercise_video_runs) and
  // Apply writes that saved run -- exactly the list that was reviewed, with no quota spent.
  // planExerciseVideoBackfill is what saveDryRun runs.
  app.post("/api/admin/exercise-videos/dry-run", requireRole("admin"), async (req, res) => {
    const parsed = videoBackfillBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    if (!youTubeConfigured()) {
      return res.status(503).json({
        message: "YOUTUBE_API_KEY is not set on this server, so no catalogue can be read.",
      });
    }
    // Started, not awaited: a run takes minutes and the page reads its progress from /status.
    // A press while one is already running joins that run.
    void (async () => {
      try {
        await saveDryRun(parsed.data);
      } catch (err) {
        console.error("[exercise-videos] dry run failed:", err);
      }
    })();
    const ACCEPTED = 202;
    res.status(ACCEPTED).json(dryRunStatus());
  });

  /** Whether a dry run is going, how far it has got, and the last error. No YouTube call. */
  app.get("/api/admin/exercise-videos/status", requireRole("admin"), (_req, res) => {
    res.json(dryRunStatus());
  });

  /** The newest saved dry run with its decisions, or null. No YouTube call. */
  app.get("/api/admin/exercise-videos/latest", requireRole("admin"), async (_req, res) => {
    res.json(await latestDryRun());
  });

  /** Approve or reject one proposal of a saved run; a null decision clears it. */
  app.post("/api/admin/exercise-videos/decide", requireRole("admin"), async (req, res) => {
    const parsed = z
      .object({
        runId: z.number().int().positive(),
        key: z.string().regex(/^(exercise|skill):\d+$/),
        decision: z.enum(["approve", "reject"]).nullable(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const run = await decideProposal(parsed.data.runId, parsed.data.key, parsed.data.decision);
    if (!run) return res.status(404).json({ message: "That dry run no longer exists, run it again." });
    res.json(run);
  });

  /** Write a saved run: tier A not rejected, tier B approved, placeholders only. */
  app.post("/api/admin/exercise-videos/apply", requireRole("admin"), async (req, res) => {
    const parsed = z.object({ runId: z.number().int().positive() }).safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: "Run a dry run first; Apply writes a saved one." });
    }
    const run = await applyExerciseVideoBackfill(parsed.data.runId);
    if (!run) return res.status(404).json({ message: "That dry run no longer exists, run it again." });
    res.json(run);
  });

  /** What is still on a search link, with no API call and no quota spent. Answers "is the
   *  backfill worth running" and "did it work" without touching YouTube at all. */
  app.get("/api/admin/exercise-videos/pending", requireRole("admin"), async (_req, res) => {
    const targets = await targetsNeedingVideo();
    res.json({
      pending: targets.length,
      configured: youTubeConfigured(),
      channels: DEMO_VIDEO_CHANNELS,
      maxDurationSeconds: DEFAULT_MAX_DURATION_SECONDS,
      targets: targets.slice(0, 200),
    });
  });

  // Admin and athlete twins of the coach route above. ExercisePickerDialog
  // renders its Sparkles AI-search button unconditionally and posts to
  // `${apiBase}/exercises/ai-search`, and the program builder is mounted with
  // apiBase "/api/admin" and "/api/athlete" as well as "/api/coach" -- so the
  // button 404'd on two of the three surfaces that show it.
  app.post("/api/admin/exercises/ai-search", requireRole("admin"), async (req, res) => {
    const parsed = z.object({ query: z.string().trim().min(1).max(200) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.interpretExerciseSearchQuery(parsed.data.query);
    if (!result) {
      return res
        .status(422)
        .json({ message: "Couldn't interpret that search, try the filters below instead." });
    }
    res.json(result);
  });

  app.post("/api/admin/exercises", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = insertExerciseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const exercise = await storage.createExercise(user.id, parsed.data);
    res.status(201).json(exercise);
  });

  app.put("/api/admin/exercises/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertOwnsExercise(user.id, id);
    if (!owned) return res.status(404).json({ message: "Exercise not found" });
    const parsed = insertExerciseSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateExercise(id, parsed.data);
    res.json(updated);
  });

  app.delete("/api/admin/exercises/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertOwnsExercise(user.id, id);
    if (!owned) return res.status(404).json({ message: "Exercise not found" });
    await storage.deleteExercise(id);
    res.status(204).end();
  });

  // ---------------- Admin: Forge Skill Bank ----------------
  // Same model as the exercise library above, but against the wholly
  // separate skillExercises table -- an admin's own drills are the Forge
  // skill library, shared read-only with every coach. Backs the drill
  // picker in the admin Class builder (see ClassBuilderPage), which had no
  // way to reach any skill exercise at all before this existed.

  app.get("/api/admin/skill-exercises", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getSkillExercisesByCoach(user.id, {
      includeAllAdmins: true,
      includeHidden: req.query.includeHidden === "1",
    });
    res.json(list);
  });

  app.post("/api/admin/skill-exercises/:id/restore", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const drill = await storage.getSkillExercise(id);
    if (!drill || !(await adminReadableOwnerIds(user.id)).includes(drill.coachId)) {
      return res.status(404).json({ message: "Skill exercise not found" });
    }
    res.json(await storage.restoreSkillExercise(id));
  });

  app.get("/api/admin/skill-exercises/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const skillExercise = await storage.getSkillExerciseDetail(id, user.id);
    if (
      !skillExercise ||
      !(await adminReadableOwnerIds(user.id)).includes(skillExercise.coachId)
    ) {
      return res.status(404).json({ message: "Skill exercise not found" });
    }
    res.json(skillExercise);
  });

  app.post("/api/admin/skill-exercises", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = insertSkillExerciseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const skillExercise = await storage.createSkillExercise(user.id, parsed.data);
    res.status(201).json(skillExercise);
  });

  app.put("/api/admin/skill-exercises/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertOwnsSkillExercise(user.id, id);
    if (!owned) return res.status(404).json({ message: "Skill exercise not found" });
    const parsed = insertSkillExerciseSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateSkillExercise(id, parsed.data);
    res.json(updated);
  });

  app.delete("/api/admin/skill-exercises/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertOwnsSkillExercise(user.id, id);
    if (!owned) return res.status(404).json({ message: "Skill exercise not found" });
    await storage.deleteSkillExercise(id);
    res.status(204).end();
  });

  // ---------------- Admin: Forge Program Library ----------------
  // Same model as the exercise library -- an admin's own programs are
  // automatically shared, read-only, with every coach (see
  // getVisibleProgramsForCoach).

  app.get("/api/admin/programs", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getProgramsByCoach(user.id, { includeAllAdmins: true });
    res.json(searchProgramsFromQueryParam(list, req.query.q));
  });

  app.get("/api/admin/programs/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    // Readable across admins; editable only by the author, which the PUT/DELETE
    // routes below still enforce with assertCoachOwnsProgram.
    const program = await storage.getProgramFull(id);
    if (!program || !(await adminReadableOwnerIds(user.id)).includes(program.coachId)) {
      return res.status(404).json({ message: "Program not found" });
    }
    res.json({
      ...program,
      isForgeOfficial: true,
      ownerLabel: "FORGE",
      editable: program.coachId === user.id,
    });
  });

  app.post("/api/admin/programs", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = programStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const program = await storage.createProgramWithStructure(user.id, parsed.data);
    // An admin's new program starts UNPOSTED: it is theirs until they post it. Before this
    // switch every program an admin saved was shown to every coach and Free Agent at once.
    await storage.setProgramPublished(program.id, false);
    res.status(201).json({ ...program, isPublished: false });
  });

  // Post or unpost one of the admin's own programs. Posted, every coach and Free Agent sees it
  // as a Forge program; unposted, only the admin does.
  app.post("/api/admin/programs/:id/published", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const parsed = z.object({ published: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Say whether it is posted." });
    const row = await storage.setProgramPublished(id, parsed.data.published);
    if (!row) return res.status(404).json({ message: "Program not found" });
    res.json(row);
  });

  // Same one-shot draft-then-review flow as /api/coach/programs/ai-draft --
  // nothing is saved here, the client POSTs the draft to /api/admin/programs
  // itself to land in the full builder before it's ever assigned to anyone.
  app.post("/api/admin/programs/ai-draft", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = generateProgramDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    // Self-service: this account is both the "coach" building it and the
    // athlete it's for, so its own profile (sport/position/age/season) is
    // exactly what the AI should read -- always safe since it's their own id.
    const draft = await storage.generateProgramDraft(user.id, parsed.data.prompt, user.id);
    res.json(draft);
  });

  // Admin counterpart to /api/coach/programs/photo-draft -- the client's
  // ProgramPhotoImportDialog already renders on this side (admin/programs.tsx
  // passes showAiAssist), it just had nowhere to POST to.
  app.post("/api/admin/programs/photo-draft", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const draft = await storage.generateProgramDraftFromPhoto(user.id, parsed.data.images);
    if (!draft) return res.status(422).json({ message: "Couldn't read that photo, try a clearer shot." });
    res.json(draft);
  });

  app.put("/api/admin/programs/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const parsed = programStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.updateProgramStructure(id, parsed.data, user.id);
    const updated = await storage.getProgramFull(id);
    res.json(updated);
  });

  app.delete("/api/admin/programs/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    await storage.deleteProgram(id);
    res.status(204).end();
  });

  // ---------------- Admin: Forge Classes ----------------
  // Same CRUD shape as the coach block above, but always creates a
  // Forge-official Class (isForgeOfficial: true) -- available to every
  // coach to assign AND the only kind a Free Agent can ever see or enroll
  // in. getVisibleClassesForCoach, called with an admin's own id, already
  // merges every admin's Forge classes together (there's no per-admin
  // ownership split, same reasoning as the Forge exercise/program library).

  app.get("/api/admin/classes", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    // getVisibleClassesForCoach computes `editable` off this admin's own
    // effective coach ids, same as it does for a coach caller -- which
    // would wrongly hide the delete action for a Forge Class a *different*
    // admin authored. Every row it returns for an admin caller is Forge-
    // official already (see getVisibleClassesForCoach's ownerIds), so
    // override to true across the board, matching the single-class GET
    // below and assertAdminOwnsForgeClass's "any admin, any Forge class" rule.
    const list = await storage.getVisibleClassesForCoach(user.id, true);
    res.json(list.map((c) => ({ ...c, editable: true })));
  });

  // Registered before the /:id route below so this literal path wins --
  // Express matches routes in registration order, and :id would otherwise
  // swallow "analytics" as an (invalid, NaN) id.
  app.get("/api/admin/classes/analytics", requireRole("admin"), async (_req, res) => {
    const analytics = await storage.getAdminClassAnalytics();
    res.json(analytics);
  });

  app.get("/api/admin/classes/:id", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const cls = await assertAdminOwnsForgeClass(id);
    if (!cls) return res.status(404).json({ message: "Class not found" });
    res.json({ ...cls, isForgeOfficial: true, ownerLabel: "FORGE", editable: true });
  });

  // AI Class Builder -- admin only, and deliberately not exposed to coaches:
  // a coach's own Class is their own material, nothing to auto-organize.
  // Returns a draft structure; nothing is created here. The admin reviews it
  // in the normal builder (via the client's Create & Build flow) before it
  // ever becomes a real class row.
  app.post("/api/admin/classes/ai-draft", requireRole("admin"), async (req, res) => {
    const schema = z
      .object({
        documentText: z.string().trim().min(1).max(60000).optional(),
        // Ingested domains this course may also draw on. Omitted means the
        // pasted material is the only source, which is the default.
        retrievalDomains: z.array(z.string().trim().min(1)).max(10).optional(),
        readingLevel: z.enum(CLASS_READING_LEVELS).nullable().optional(),
        images: z
          .array(z.object({ mediaType: z.enum(["image/jpeg", "image/png"]), data: z.string().min(1) }))
          .max(6)
          .optional(),
      })
      .refine((v) => !!v.documentText?.trim() || (v.images && v.images.length > 0), {
        message: "Paste some text or attach at least one photo",
      });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const draft = await storage.generateClassDraftFromDocument(
      parsed.data.documentText,
      parsed.data.images,
      parsed.data.retrievalDomains,
      parsed.data.readingLevel,
    );
    if (!draft) {
      return res.status(422).json({
        message: "Couldn't organize that into a class, try pasting more text or a clearer photo.",
      });
    }
    res.json(draft);
  });

  // The same drafter for a coach, from their OWN notes (2026-10-04, Scott: "yes 15"). Same
  // reading levels and the same rules as the admin's: every fact and every answer comes from
  // the material pasted here, nothing from outside it. Deliberately NO retrievalDomains: the
  // knowledge library is not a source a coach's class may draw on (docs/legal-open-questions.md,
  // question 12). The result is a draft the coach reviews in their own builder; nothing is
  // created here.
  app.post("/api/coach/classes/ai-draft", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const schema = z
      .object({
        documentText: z.string().trim().min(1).max(60000).optional(),
        readingLevel: z.enum(CLASS_READING_LEVELS).nullable().optional(),
        images: z
          .array(z.object({ mediaType: z.enum(["image/jpeg", "image/png"]), data: z.string().min(1) }))
          .max(6)
          .optional(),
      })
      .refine((v) => !!v.documentText?.trim() || (v.images && v.images.length > 0), {
        message: "Paste some notes or attach at least one photo",
      });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const draft = await storage.generateClassDraftFromDocument(parsed.data.documentText, parsed.data.images, undefined, parsed.data.readingLevel);
    if (!draft) {
      return res.status(422).json({
        message: "Couldn't organize that into a class, try pasting more of your notes or a clearer photo.",
      });
    }
    res.json(draft);
  });

  app.post("/api/admin/classes", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = classStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const cls = await storage.createClassWithStructure(user.id, parsed.data, true);
    res.status(201).json(cls);
  });

  app.put("/api/admin/classes/:id", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const owned = await assertAdminOwnsForgeClass(id);
    if (!owned) return res.status(404).json({ message: "Class not found" });
    const parsed = classStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.updateClassStructure(id, parsed.data);
    const updated = await storage.getClassFull(id);
    res.json(updated);
  });

  app.patch("/api/admin/classes/:id/publish", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const owned = await assertAdminOwnsForgeClass(id);
    if (!owned) return res.status(404).json({ message: "Class not found" });
    const schema = z.object({ isDraft: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.setClassDraftState(id, parsed.data.isDraft);
    if (!updated) return res.status(404).json({ message: "Class not found" });
    res.json(updated);
  });

  app.delete("/api/admin/classes/:id", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const owned = await assertAdminOwnsForgeClass(id);
    if (!owned) return res.status(404).json({ message: "Class not found" });
    const result = await storage.deleteClass(id);
    if (!result.deleted) {
      return res.status(409).json({
        message: `Can't delete, ${result.enrolledCount} athlete${result.enrolledCount === 1 ? "" : "s"} enrolled. Unpublish it instead if you don't want new signups.`,
      });
    }
    res.status(204).end();
  });

  // ---------------- Admin: Coaches Corner ----------------
  // Authoring side of the coach-education bundle -- admins always see full
  // lesson content (no paywall check, they're the ones curating it). See
  // the coach-facing block above for the locked/unlocked catalog a regular
  // coach sees instead.
  app.get("/api/admin/academy/tracks", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const [tracks, completions] = await Promise.all([
      storage.getAllAcademyTracks(),
      storage.getAcademyCompletionsForCoach(user.id),
    ]);
    res.json(
      tracks.map((t) => ({
        ...t,
        lessons: t.lessons.map((l) => ({ ...l, completed: completions.has(l.id) })),
      })),
    );
  });

  app.get("/api/admin/academy/tracks/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const track = await storage.getAcademyTrackFull(id);
    if (!track) return res.status(404).json({ message: "Track not found" });
    const completions = await storage.getAcademyCompletionsForCoach(user.id);
    res.json({ ...track, lessons: track.lessons.map((l) => ({ ...l, completed: completions.has(l.id) })) });
  });

  app.post("/api/admin/academy/tracks", requireRole("admin"), async (req, res) => {
    const parsed = academyTrackStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const track = await storage.createAcademyTrackWithStructure(parsed.data);
    res.status(201).json(track);
  });

  // Photo/document counterpart to /api/admin/programs/photo-draft -- upload a
  // photographed or screenshotted coach-education document and get back a
  // draft track (title, description, lessons) to review before it's saved.
  app.post("/api/admin/academy/tracks/photo-draft", requireRole("admin"), async (req, res) => {
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const draft = await storage.generateAcademyTrackDraftFromPhoto(parsed.data.images);
    if (!draft) return res.status(422).json({ message: "Couldn't read that photo, try a clearer shot." });
    res.json(draft);
  });

  // A track drafted from the knowledge library, in Forge's own words with page citations.
  // Lands in the builder for review, same as the photo draft. See
  // generateAcademyTrackDraftFromLibrary for the rules it enforces.
  app.post("/api/admin/academy/tracks/library-draft", requireRole("admin"), async (req, res) => {
    const parsed = z
      .object({
        topic: z.string().trim().min(3).max(200),
        domains: z.array(z.enum(KNOWLEDGE_DOMAIN_KEYS as [string, ...string[]])).min(1).max(6).default(["strength"]),
        lessonCount: z.number().int().min(2).max(8).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const draft = await storage.generateAcademyTrackDraftFromLibrary(parsed.data);
    if ("refused" in draft) return res.status(422).json({ message: draft.refused });
    res.json(draft);
  });

  // Further reading for the lessons sent, from the library: retrieval only, no model call.
  // Takes the builder's current lessons rather than a track id so unsaved lessons get
  // citations too; returns one source list per lesson, in order.
  app.post("/api/admin/academy/suggest-sources", requireRole("admin"), async (req, res) => {
    const parsed = z
      .object({
        lessons: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(200),
              content: z.string().trim().min(1),
              sources: z.array(z.any()).optional().nullable(),
            }),
          )
          .min(1)
          .max(40),
        domains: z.array(z.enum(KNOWLEDGE_DOMAIN_KEYS as [string, ...string[]])).min(1).max(6).default(["strength"]),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const sources = await storage.suggestSourcesForLessons(parsed.data.lessons as any, parsed.data.domains);
    res.json({ sources });
  });

  app.put("/api/admin/academy/tracks/:id", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const existing = await storage.getAcademyTrackFull(id);
    if (!existing) return res.status(404).json({ message: "Track not found" });
    const parsed = academyTrackStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateAcademyTrackStructure(id, parsed.data);
    res.json(updated);
  });

  app.delete("/api/admin/academy/tracks/:id", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const existing = await storage.getAcademyTrackFull(id);
    if (!existing) return res.status(404).json({ message: "Track not found" });
    await storage.deleteAcademyTrack(id);
    res.status(204).end();
  });

  app.post(
    "/api/admin/academy/lessons/:id/complete",
    requireRole("admin"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const schema = z.object({ completed: z.boolean() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      await storage.setAcademyLessonComplete(user.id, id, parsed.data.completed);
      res.status(204).end();
    },
  );

  // ---------------- Admin: Review Queue ----------------
  // Two independent feeds land here: exercise names that have caught on
  // with multiple coaches with no one nominating anything (see
  // storage.detectTrendingExercises), and coaches flagging a problem with
  // an existing Forge exercise.

  // What coaches are building, and how much of it we already have.
  //
  // The existing /admin/review queue answers a narrower question: which NAME did two or more
  // coaches independently type identically. That is a good signal for promoting something into
  // the Forge library, and a poor one for seeing the shape of what coaches actually create --
  // it never shows a one-off, and it misses every re-wording, which is most of them. Coaches do
  // not retype "Bench Press", they type "Flat BB Bench Press".
  //
  // So this returns the whole coach-authored set with two similarity passes attached:
  // duplicatesOfLibrary is the important one (a coach re-created something Forge already has,
  // so the fix is to point them at it), and duplicatesOfEachOther is the promotion signal the
  // trending queue gives, widened to catch rewordings.
  app.get("/api/admin/coach-exercises", requireRole("admin"), async (_req, res) => {
    const [authored, library] = await Promise.all([
      storage.getCoachAuthoredExercises(),
      storage.getForgeLibraryExerciseNames(),
    ]);
    const enriched = authored.map((ex) => ({
      ...ex,
      matchesLibrary: findSimilar({ id: ex.id, name: ex.name }, library, 3).map((m) => ({
        id: m.item.id,
        name: m.item.name,
        score: Math.round(m.score * 100) / 100,
      })),
      matchesOtherCoaches: findSimilar(
        { id: ex.id, name: ex.name },
        authored.map((a) => ({ id: a.id, name: a.name, coachName: a.coachName })),
        3,
      ).map((m) => ({
        id: m.item.id,
        name: m.item.name,
        coachName: m.item.coachName,
        score: Math.round(m.score * 100) / 100,
      })),
    }));
    res.json({
      exercises: enriched,
      counts: {
        total: enriched.length,
        duplicatesOfLibrary: enriched.filter((e) => e.matchesLibrary.length > 0).length,
        duplicatesOfEachOther: enriched.filter((e) => e.matchesOtherCoaches.length > 0).length,
        // The genuinely new movements -- neither already in Forge nor built twice by
        // different coaches. This page's own description says it exists to show the
        // shape of what coaches actually create, and this is that set: the promotion
        // shortlist. The client had the filter implemented with nothing to switch it on
        // and no count to show beside it.
        originals: enriched.filter(
          (e) => e.matchesLibrary.length === 0 && e.matchesOtherCoaches.length === 0,
        ).length,
        filmable: enriched.filter((e) => e.videoEligible !== false).length,
      },
    });
  });

  app.get("/api/admin/submissions", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "100"), 10) || 100, 1), 500);
    const offset = Math.max(parseInt(String(req.query.offset ?? "0"), 10) || 0, 0);
    const list = await storage.getPendingSubmissionsForAdmin(limit, offset);
    res.json(list);
  });

  app.post("/api/admin/submissions/:id/resolve", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const parsed = resolveSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.resolveSubmission(id, parsed.data.approve, user.id, parsed.data.name);
    if (!updated) return res.status(404).json({ message: "Submission not found" });
    res.json(updated);
  });

  app.get("/api/admin/reports", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "100"), 10) || 100, 1), 500);
    const offset = Math.max(parseInt(String(req.query.offset ?? "0"), 10) || 0, 0);
    const list = await storage.getOpenReportsForAdmin(limit, offset);
    res.json(list);
  });

  // Plain-language "what did the camera actually record, and how" report -- see
  // tracking-report.ts's own comment. text/plain on purpose: this exists to be read directly
  // (by a person, or by an agent with its own admin login), not consumed by a UI.
  app.get("/api/admin/tracking-report", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "20"), 10) || 20, 1), 200);
    const rows = await storage.getRecentTrackedSetsForAdmin(limit);
    res.type("text/plain").send(formatTrackingReport(rows));
  });

  // JSON counterpart of the route above, for the Tracking Data admin page to render as real
  // cards instead of a single plain-text blob -- same underlying rows and formatting logic.
  // THE ONE INPUT THE REPLAY HARNESS NEVER HAD.
  //
  // capture-replay.ts re-runs segmentation, rep counting, velocity, range of motion and trust
  // over a set's stored bar-path trace, with no device and no camera -- see its own header. Every
  // threshold in that stage is a number somebody picked rather than measured, and measuring one
  // means replaying real captures. The traces have been sitting in the database the whole time
  // and nothing exposed them, so the harness had no real input and thresholds could only be
  // tuned against screenshots of the summary a set reports.
  //
  // That is not a small gap. A calibration run against a reference device produced three
  // consecutive reps matching to within 1% while the same set still miscounted at both ends: the
  // summary numbers say a rep boundary is wrong and cannot say where it is. This returns the
  // trace itself, so the boundary can be looked at.
  //
  // Downloadable as a file because the point is to get it off the device and into the harness.
  // Carries no name and no user id -- same stance as the tracking report, which this sits beside:
  // a capture-quality diagnostic needs to show that several sets belong to one athlete and never
  // needs to say which one.
  app.get("/api/admin/capture-export.json", requireRole("admin"), async (req, res) => {
    // Two shapes, because the two uses want different things. `traces=none` drops the per-point
    // paths and returns the metrics alone, which is what a survey of "what is the fleet actually
    // reporting" reads -- 200 sets of that is a file somebody can open, 200 sets WITH traces is
    // megabytes of numbers the survey never looks at. `skeleton=1` is the other direction: one
    // set's skeleton frames run to a couple of megabytes on their own, so it caps the row count
    // at five regardless of what was asked for, rather than letting a stray query build a
    // half-gigabyte response.
    const includeTraces = String(req.query.traces ?? "all") !== "none";
    const includeSkeleton = String(req.query.skeleton ?? "") === "1";
    const requested = Math.min(
      Math.max(parseInt(String(req.query.limit ?? "20"), 10) || 20, 1),
      200,
    );
    const limit = includeSkeleton ? Math.min(requested, 5) : requested;
    const rows = await storage.getStoredCapturesForReplay(limit, {
      includeTraces,
      includeSkeleton,
    });
    // A per-export pseudonym, generated fresh each time and mapped nowhere -- the same treatment
    // the tracking report gives athlete ids. Stable within one file so a reader can see which
    // sets came from the same athlete; different across two files so they cannot be joined.
    const codes = new Map<number, string>();
    const codeFor = (athleteId: number) => {
      if (!codes.has(athleteId)) codes.set(athleteId, `Athlete ${codes.size + 1}`);
      return codes.get(athleteId)!;
    };
    // WHY A ROW HAS NO TRACE, in words, beside the row. The capture gate (captureField in
    // submitWorkoutLog) withholds skeleton frames and path traces from an account with no
    // biometric release on file and stores everything else, so a capture can be here with full
    // numbers and an empty trace. The first time that happened (2026-10-19, the admin account
    // filming three lifts beside the OVR) the export was simply empty. One consent read per
    // athlete in the file, cached, and nothing that resolves to a person.
    const releaseByAthlete = new Map<number, boolean>();
    const hasRelease = async (athleteId: number) => {
      if (!releaseByAthlete.has(athleteId)) {
        releaseByAthlete.set(athleteId, await storage.hasBiometricConsent(athleteId));
      }
      return releaseByAthlete.get(athleteId)!;
    };
    const traceStoredFor = (r: { barPathTrace?: unknown }) =>
      Array.isArray(r.barPathTrace) && r.barPathTrace.length > 0;
    const traceAbsentBecause = new Map<number, string | null>();
    for (const r of rows) {
      if (includeTraces && !traceStoredFor(r)) {
        traceAbsentBecause.set(
          r.setId,
          (await hasRelease(r.athleteId))
            ? "no_trace_stored"
            : "no_biometric_release_on_file_for_this_account",
        );
      }
    }
    const captures = rows.map((r, index) => ({
      // setId deliberately absent. It is workoutSetEntries.id, stable
      // forever, and it was sitting next to a per-export athlete code whose
      // whole promise is that two exports cannot be joined. They joined on
      // this: same set id, therefore same person, therefore every other row
      // under that code in both files is the same person too. A per-export
      // sequence number keeps rows addressable within the file it came from
      // without carrying an identity between files.
      seq: index + 1,
      athlete: codeFor(r.athleteId),
      date: r.date,
      exerciseName: r.exerciseName,
      movementType: r.movementType,
      trackingLevel: r.trackingLevel,
      hasVideo: r.hasVideo,
      videoCheckEnabled: r.videoCheckEnabled,
      setNumber: r.setNumber,
      // Which arm a unilateral row filmed ("left" / "right"); null on a bilateral lift and on a
      // row saved before sides existed. The OVR reads a one-side-at-a-time set as one set of
      // twice the reps, so this is what pairs a capture with its half of the sensor screen.
      side: r.side ?? null,
      heightIn: r.heightIn,
      // The replay takes kilograms; sets are logged in whichever unit the athlete preferred at
      // the time. weightUnit is null on bodyweight and band sets and on anything logged before
      // the column existed, and this used to fall through to the pounds branch on all of them --
      // so a row whose unit was simply unknown came out multiplied by 0.4536 and presented as a
      // measured kilogram figure. Power is computed straight off this, so the guess propagated.
      //
      // Unknown unit now exports as null, and the raw pair travels alongside so the ambiguity is
      // visible rather than resolved by assumption. The divisor is bar-tracking.ts's LBS_PER_KG,
      // which is the same conversion the app itself applies when it computes power on device;
      // the server cannot import that module, so the value is repeated here and must not drift.
      loadKg:
        r.weight == null || !Number.isFinite(Number(r.weight)) || r.weightUnit == null
          ? null
          : r.weightUnit === "kg"
            ? Number(r.weight)
            : Number(r.weight) / 2.20462,
      loadRaw: r.weight == null ? null : Number(r.weight),
      loadUnit: r.weightUnit ?? null,
      // Reps are stored as free text, because a coach can prescribe "AMRAP" or "8-10" as readily
      // as "5". The replay compares against a count, so anything that isn't one exports as null
      // rather than a string the consumer has to guess at -- same coercion-at-the-boundary
      // treatment loadKg gets just above.
      loggedReps: Number.isFinite(Number(r.loggedReps)) && String(r.loggedReps ?? "").trim() !== ""
        ? Number(r.loggedReps)
        : null,
      // Same coercion, and the box height is a scale reference a jump replay can check itself
      // against: a box clearance that disagrees with the box the athlete stood on is a scale
      // error, not an athletic one.
      boxHeightIn:
        r.boxHeight == null || !Number.isFinite(Number(r.boxHeight))
          ? null
          : r.boxHeightUnit === "m"
            ? Number(r.boxHeight) * 39.3700787
            : Number(r.boxHeight),

      // What the app published for this set. The replay's own output is compared against this,
      // which is the only way to tell a threshold change that fixed something from one that moved
      // the error somewhere nobody was looking.
      reported: {
        peakVelocityMps: r.reportedPeakVelocityMps,
        meanVelocityMps: r.reportedMeanVelocityMps,
        eccentricMeanVelocityMps: r.reportedEccentricMeanVelocityMps,
        concentricSeconds: r.reportedConcentricSeconds,
        eccentricSeconds: r.reportedEccentricSeconds,
        barPathDeviationCm: r.reportedBarPathDeviationCm,
        romCm: r.reportedRomCm,
        meanEai: r.reportedMeanEai,
        velocityLossPercent: r.reportedVelocityLossPercent,
        peakPowerWatts: r.reportedPeakPowerWatts,
        meanPowerWatts: r.reportedMeanPowerWatts,
        jumpHeightCm: r.reportedJumpHeightCm,
        jumpDistanceCm: r.reportedJumpDistanceCm,
        groundContactSeconds: r.reportedGroundContactSeconds,
        reactiveStrengthIndex: r.reportedReactiveStrengthIndex,
        repBreakdown: r.reportedRepBreakdown,
        formFaults: r.reportedFormFaults,
        jumpBreakdown: r.reportedJumpBreakdown,
        medBallPeakSpeedMps: r.reportedMedBallPeakSpeedMps,
        medBallReleaseHeightCm: r.reportedMedBallReleaseHeightCm,
        medBallTrustScore: r.reportedMedBallTrustScore,
        medBallRepBreakdown: r.reportedMedBallRepBreakdown,
      },

      // The capture conditions. Without these a bad number cannot be told apart from a bad take.
      trustScores: r.trustScores,
      trackingDiagnostics: r.trackingDiagnostics,
      captureDeviceInfo: r.captureDeviceInfo,

      ...("barPathTrace" in r
        ? {
            barPathTrace: r.barPathTrace,
            armPathTrace: r.armPathTrace,
            // A row whose trace is null or [] is still a capture (its numbers and diagnostics are
            // above); this says so, and says why, so an empty-trace row is never read as a set
            // nobody filmed. Null when the trace is present.
            traceAbsentBecause: traceAbsentBecause.get(r.setId) ?? null,
            // The shoulders, hips, wrists and ankles on the bar trace's own clock, derived from
            // the stored skeleton frames (server/body-witness-trace.ts). Null when no frames
            // are stored for the row.
            bodyWitnessTrace: (r as { bodyWitnessTrace?: unknown }).bodyWitnessTrace ?? null,
          }
        : {}),
      ...("skeletonFrames" in r ? { skeletonFrames: r.skeletonFrames } : {}),
    }));
    res.setHeader("Content-Type", "application/json");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="forge-captures-${new Date().toISOString().slice(0, 10)}.json"`,
    );
    // THE SKILL CAPTURES RIDE ALONG IN THE SAME FILE, as their own list rather than merged into
    // `captures`. Until 2026-10-07 this export was workout sets only, so a sprint or a mechanics
    // drill could be filmed, analysed and saved and never appear in any diagnostic anybody read --
    // and skill_session_logs had no diagnostics column for it to appear WITH. Both halves are
    // fixed; see getRecentSkillCapturesForAdmin for why they stay two shapes rather than one with
    // a column of nulls down the skill side. An additive key: every existing reader of this file
    // keeps working.
    const skillCaptures = (await storage.getRecentSkillCapturesForAdmin(limit)).map((c) => ({
      ...c,
      // A url is a file path, not a diagnostic, and this export is pseudonymous. Whether the clip
      // exists is the part worth reporting.
      hasVideo: c.hasVideo != null,
    }));
    // HOW FAR APART THE SAME LIFT LANDED ON DIFFERENT TAKES, over the captures in this file.
    //
    // Scott, 2026-10-09, after three sessions of comparisons against the OVR: "I just feel like
    // we're starting over everytime." He was right and nothing wrote it down -- every session
    // measured the BIAS on one take and none measured the SCATTER across takes, which is the
    // same size. See shared/capture-repeatability.ts for the numbers and why a constant fitted
    // on one session cannot converge until this comes down.
    //
    // Computed over `captures`, which is already in hand: no new query, no new column, and it
    // cannot change what any capture reports. Additive key, like skillCaptures before it.
    const repeatability = summarizeCaptureRepeatability(
      captures.map((c) => ({
        athlete: c.athlete,
        exerciseName: c.exerciseName,
        loadRaw: c.loadRaw,
        loadUnit: c.loadUnit,
        romCm: c.reported.romCm,
        // The scale the blend settled on, so a spread in range of motion can be told apart from
        // a spread in what a pixel was worth.
        scaleFactor:
          (c.trackingDiagnostics as { calibration?: { scaleFactor?: number | null } } | null)
            ?.calibration?.scaleFactor ?? null,
        date: c.date,
      })),
    );
    res.send(
      JSON.stringify(
        // `witnessMemory` is the committed record of how far each scale ruler, each 3D bone and
        // the object detector sat from the SENSOR on every paired take, per lift
        // (shared/witness-memory.ts). It is the same for every download until a round re-records
        // it, names no athlete, and rides here so the file a session is handed after filming
        // carries what the camera already knew about each lift beside what it just saw.
        { exportedAt: new Date().toISOString(), captures, skillCaptures, repeatability, witnessMemory: witnessMemoryOnRecord },
        null,
        2,
      ),
    );
  });

  app.get("/api/admin/tracking-report/entries", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "20"), 10) || 20, 1), 200);
    const rows = await storage.getRecentTrackedSetsForAdmin(limit);
    res.json(buildTrackingReportEntries(rows));
  });

  app.post("/api/admin/reports/:id/resolve", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const updated = await storage.resolveReport(id);
    if (!updated) return res.status(404).json({ message: "Report not found" });
    res.json(updated);
  });

  // ---------------- Admin: My Training ----------------
  // The admin's own personal calendar, workout logging, and program
  // self-assignment -- this is the trusted admin account training itself,
  // reusing the exact same role-agnostic storage functions the athlete
  // routes use. Deliberately excludes coach-athlete-only concepts that
  // don't apply here: no comment thread, no wellness/readiness gate.

  app.get("/api/admin/my/calendar", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ start: z.string(), end: z.string() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "start and end query params required" });
    }
    const entries = await storage.getCalendarForAthlete(
      user.id,
      parsed.data.start,
      parsed.data.end,
    );
    res.json(entries);
  });

  app.get("/api/admin/my/calendar-link", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const token = await storage.getOrCreateCalendarToken(user.id);
    res.json({ token });
  });

  app.get("/api/admin/my/day", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      assignmentId: z.coerce.number(),
      programDayId: z.coerce.number(),
      date: z.string(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "Missing or invalid query params" });
    }
    const detail = await storage.getWorkoutDayDetail(
      user.id,
      parsed.data.assignmentId,
      parsed.data.programDayId,
      parsed.data.date,
    );
    if (!detail) return res.status(404).json({ message: "Workout not found" });
    res.json(detail);
  });

  app.post("/api/admin/my/log", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = submitWorkoutLogSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const log = await storage.submitWorkoutLog(user.id, parsed.data);
    if (!log) return res.status(404).json({ message: "Assignment not found" });
    res.status(200).json(log);
  });

  app.patch("/api/admin/my/preferences", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updatePreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateUserPreferences(user.id, parsed.data);
    res.json(await toPublicUserWithSections(updated));
  });

  // Platform-wide, anonymized -- see buildPlatformTrends in storage.ts for
  // the actual aggregation and its k-anonymity floor. Never returns a name,
  // email, or athlete id; every number here is a group average or count.
  app.get("/api/admin/platform-trends", requireRole("admin"), async (_req, res) => {
    const trends = await storage.getPlatformTrends();
    res.json(trends);
  });

  // The record of every data cut that has been run: what was asked, why, and for whom.
  app.get("/api/admin/cohort-query-history", requireRole("admin"), async (_req, res) => {
    res.json(await storage.listCohortQueryHistory());
  });

  // Natural-language cohort query -- "15-17 year old female track athletes,
  // bar velocity on back squats" in, an anonymized aggregate (or a clear
  // "AI isn't configured" / "couldn't parse that" response) out. Same
  // k-anonymity floor as platform-trends above; see
  // storage.runCohortQuery's own comment for how exercise-specific
  // filtering avoids pooling different lifts' bar-speed data together.
  app.post("/api/admin/cohort-query", requireRole("admin"), async (req, res) => {
    if (!aiEnabled) {
      return res.status(503).json({ message: "AI parsing isn't configured on this server." });
    }
    // Purpose is required, not optional. A data cut with no stated reason is the one this log
    // cannot account for later, and later is when the question gets asked.
    const parsed = z
      .object({
        text: z.string().trim().min(1).max(500),
        purpose: z.string().trim().min(3).max(500),
        requestedFor: z.string().trim().max(200).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message:
          parsed.error.issues[0]?.path[0] === "purpose"
            ? "Say why you're pulling this -- it goes in the record with the query."
            : "A non-empty search text is required.",
      });
    }
    let result;
    try {
      result = await storage.runCohortQuery(req.user!.id, parsed.data.text, {
        purpose: parsed.data.purpose,
        requestedFor: parsed.data.requestedFor ?? null,
      });
    } catch (err) {
      if (err instanceof CohortQueryBudgetExceeded) {
        return res.status(429).json({ message: err.message, budget: err.budget });
      }
      // 409, not 403: the admin is allowed this data, and would have been
      // given it had they asked first. What is refused is this query's
      // relationship to one they already ran -- a conflict with the earlier
      // answer, not a permission they lack. See QUERY_ENGINE_MIN_DIFFERENCE.
      if (err instanceof CohortQueryDifferencingRefused) {
        return res.status(409).json({ message: err.message, overlap: err.overlap });
      }
      throw err;
    }
    if (!result) {
      return res.status(422).json({ message: "Couldn't understand that as a data query, try naming an age range, sport, position, or metric directly." });
    }
    res.json(result);
  });

  // The dataset document Forge would hand to an outside party. Same cohort
  // engine as the query above, rendered through research-export.ts, which
  // applies a HIGHER suppression floor than the in-app one and prints the
  // anonymity guarantees, the suppression rule and the real limitations on
  // the page -- a recipient cannot see this code, so the document has to
  // explain itself.
  //
  // Deliberately a POST rather than a GET with query params: the request
  // body carries the cohort description the operator wrote, and a URL that
  // fully describes a dataset extract is a URL that ends up in a browser
  // history, a proxy log and a shared link.
  app.post("/api/admin/research-export.pdf", requireRole("admin"), async (req, res) => {
    if (!aiEnabled) {
      return res.status(503).json({ message: "AI parsing isn't configured on this server." });
    }
    const parsed = z
      .object({
        text: z.string().trim().min(1).max(500),
        notes: z.array(z.string().trim().min(1).max(300)).max(10).optional(),
        recipient: z.string().trim().min(1).max(200).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "A non-empty cohort description is required." });
    }

    // The research population, not the platform one: only athletes who
    // affirmatively agreed to research use are in an extract that leaves.
    let result;
    try {
      result = await storage.runResearchCohortQuery(req.user!.id, parsed.data.text);
    } catch (err) {
      if (err instanceof CohortQueryBudgetExceeded) {
        return res.status(429).json({ message: err.message, budget: err.budget });
      }
      // 409, not 403: the admin is allowed this data, and would have been
      // given it had they asked first. What is refused is this query's
      // relationship to one they already ran -- a conflict with the earlier
      // answer, not a permission they lack. See QUERY_ENGINE_MIN_DIFFERENCE.
      if (err instanceof CohortQueryDifferencingRefused) {
        return res.status(409).json({ message: err.message, overlap: err.overlap });
      }
      throw err;
    }
    if (!result) {
      return res.status(422).json({
        message: "Couldn't understand that as a data query, try naming an age range, sport, position, or metric directly.",
      });
    }

    // Refusing outright rather than rendering a document of suppressed
    // cells: an extract nobody consented to is not a thin result, it is the
    // wrong thing to have produced, and the operator needs to know which of
    // the two it is. matchedBeforeConsent tells them whether the cohort is
    // rare or merely unconsented.
    if (result.consentedCount < RESEARCH_EXPORT_MIN_CELL) {
      return res.status(409).json({
        message:
          `Only ${result.consentedCount} athlete(s) in this cohort have agreed to research use, ` +
          `below the ${RESEARCH_EXPORT_MIN_CELL} needed to report anything. ` +
          `${result.matchedBeforeConsent} matched the filters overall.`,
        consentedCount: result.consentedCount,
        matchedBeforeConsent: result.matchedBeforeConsent,
      });
    }

    // Written before the PDF is produced, so a generated document always has
    // a record behind it even if the response never reaches the browser.
    await storage.logResearchExport({
      adminId: req.user!.id,
      cohortDescription: parsed.data.text,
      filters: result.filters,
      cohortSize: result.matchedBeforeConsent,
      consentedCount: result.consentedCount,
      recipient: parsed.data.recipient ?? null,
    });

    const filterLines: { label: string; value: string }[] = [];
    const f = result.filters;
    if (f.ageMin != null || f.ageMax != null) {
      filterLines.push({
        label: "Age",
        value: f.ageMin != null && f.ageMax != null ? `${f.ageMin}-${f.ageMax}` : f.ageMin != null ? `${f.ageMin}+` : `up to ${f.ageMax}`,
      });
    }
    if (f.genders?.length) filterLines.push({ label: "Gender", value: f.genders.join(", ") });
    if (f.sports?.length) filterLines.push({ label: "Sport", value: f.sports.join(", ") });
    if (f.positions?.length) filterLines.push({ label: "Position", value: f.positions.join(", ") });
    if (f.exerciseNames?.length) filterLines.push({ label: "Exercise", value: f.exerciseNames.join(", ") });
    if (f.injuryRegions?.length) {
      filterLines.push({ label: "Injury region", value: f.injuryRegions.join(", ") });
    }
    if (filterLines.length === 0) filterLines.push({ label: "Filters", value: "none (whole platform)" });
    filterLines.push({ label: "Population", value: "athletes who consented to research use" });

    // queryResearchCohort's crosstab rows are { label, n, suppressed, mean, p25,
    // p75, min, max } -- one row per group, summarising the FIRST requested
    // metric only (storage.ts builds it from requestedMetrics[0]). This used to
    // read g.group/g.cohortSize/g.results, none of which exist, so every grouped
    // extract rendered with a blank group heading and no measures at all.
    const primaryMetric = result.results?.[0];
    const groups =
      result.crosstab && result.crosstab.length > 0
        ? result.crosstab.map((g: any) => ({
            groupLabel: g.label,
            n: g.n ?? 0,
            metrics: primaryMetric
              ? [toMetricSummary({ ...g, label: primaryMetric.label, unit: primaryMetric.unit })]
              : [],
          }))
        : [
            {
              groupLabel: "All athletes in cohort",
              n: result.cohortSize,
              metrics: result.results.map(toMetricSummary),
            },
          ];

    const pdf = await buildResearchExportPdf({
      generatedAt: new Date(),
      cohortDescription: parsed.data.text,
      filters: filterLines,
      // The extract describes whatever is on file; there is no per-event
      // date in the output, so the window is reported as the platform's
      // data span rather than implying a narrower observation period.
      windowStart: "all data on file",
      windowEnd: new Date().toISOString().slice(0, 10),
      totalAthletes: result.consentedCount,
      totalSuppressed: result.consentedCount < RESEARCH_EXPORT_MIN_CELL,
      groups,
      injuries: result.injuries
        ? result.injuries.map((i) => ({
            region: i.region,
            athletesAffected: i.athletesAffected,
            injuryCount: i.injuryCount,
          }))
        : null,
      notes: parsed.data.notes ?? [],
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="forge-dataset-extract.pdf"');
    res.send(pdf);
  });

  // Every extract ever generated. The answer to "what did we send them",
  // which a PDF sitting in someone's inbox cannot provide.
  app.get("/api/admin/research-exports", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    res.json(await storage.listResearchExports(limit));
  });

  // How much of the platform has agreed to research use -- the number that
  // decides whether any extract is possible at all.
  app.get("/api/admin/research-consent", requireRole("admin"), async (_req, res) => {
    res.json(await storage.getResearchConsentCounts());
  });

  // ---------------- Admin: billing/pricing assignment ----------------
  // An admin assigning a tier here is the only way a real coach account gets
  // billingTier/billingAddOns set -- self-serve checkout exists now but
  // enforcement is still off (see shared/billing-tiers.ts, server/billing.ts), so
  // this is the pilot-program/manual-sales path.
  //
  // Surfaced from the detail panel on More -> Users (AdminBillingAssignment). These
  // five routes spent a while with no client caller at all, which also meant nothing
  // could write users.billingTier -- and since getInstitutionalAgreementStatus
  // returns {required: false} for a coach without one, the Institutional Service
  // Agreement banner could never appear for anybody either.

  app.get("/api/admin/coaches/lookup", requireRole("admin"), async (req, res) => {
    const email = typeof req.query.email === "string" ? req.query.email.trim() : "";
    if (!email) {
      return res.status(400).json({ message: "email is required" });
    }
    const coach = await storage.getUserByEmail(email);
    if (!coach || coach.role !== "coach") {
      return res.status(404).json({ message: "No coach with that email" });
    }
    const coachIds = await storage.getEffectiveCoachIds(coach.id);
    const isPrimary = coachIds[0] === coach.id;
    // INCLUDING HELD: an admin reading one program wants the whole program's headcount, and
    // the number that decides MONEY is getBilledAthleteCountForCoach (the larger of billed
    // seats and the planned count), not this one.
    const roster = await storage.getRosterForCoachIncludingHeld(coach.id);
    const institutionalAgreement = await storage.getInstitutionalAgreementStatus(coach.id);
    res.json({
      id: coach.id,
      name: coach.name,
      email: coach.email,
      isPrimary,
      rosterCount: roster.length,
      billingTier: coach.billingTier,
      billingAddOns: coach.billingAddOns ?? [],
      isBetaAccount: coach.isBetaAccount,
      institutionalAgreement,
    });
  });

  app.patch("/api/admin/coaches/:id/billing", requireRole("admin"), async (req, res) => {
    const coachId = Number(req.params.id);
    const target = await storage.getUser(coachId);
    if (!target || target.role !== "coach") {
      return res.status(404).json({ message: "Coach not found" });
    }
    const coachIds = await storage.getEffectiveCoachIds(coachId);
    if (coachIds[0] !== coachId) {
      return res.status(400).json({ message: "Billing is assigned to the primary coach of an org, not a staff member" });
    }
    const parsed = updateCoachBillingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateCoachBilling(coachId, parsed.data);
    if (parsed.data.billingTier !== undefined) syncPersonalizationNotice(coachId);
    res.json(updated);
  });

  app.get("/api/admin/redeem-codes", requireRole("admin"), async (_req, res) => {
    const codes = await storage.listRedeemCodes();
    res.json(codes);
  });

  app.post("/api/admin/redeem-codes", requireRole("admin"), async (req, res) => {
    const parsed = createRedeemCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    // The Stripe coupon (what a redemption puts on a card subscription) and the promotion code
    // of the same name (what the web checkout accepts) are created WITH the code, best-effort:
    // shared/promo-codes.ts. A free-time code is a 100% coupon for its months.
    const stripe = await createStripePromoForCode({
      code: parsed.data.code.trim().toUpperCase(),
      percentOff: promoPercentOff({ ...parsed.data, trialDays: parsed.data.trialDays ?? 0, percentOff: parsed.data.percentOff ?? null, discountMonths: parsed.data.discountMonths ?? null }),
      months: promoDiscountMonths({ ...parsed.data, trialDays: parsed.data.trialDays ?? 0, percentOff: parsed.data.percentOff ?? null, discountMonths: parsed.data.discountMonths ?? null }),
      maxRedemptions: parsed.data.maxRedemptions ?? null,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
      appliesTo: promoTargetOf(parsed.data),
    });
    const code = await storage.createRedeemCode(parsed.data, stripe);
    res.status(201).json({ ...code, stripe: stripe.reason ?? null });
  });

  // End a code now: nobody new can use it, here or in Stripe's own code box. Anyone who already
  // used it keeps what it gave them.
  app.post("/api/admin/redeem-codes/:id/end", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: "Not a code" });
    const ended = await storage.endRedeemCode(id);
    if (!ended) return res.status(404).json({ message: "Code not found" });
    const stripe = await endStripePromoForCode(ended.stripePromotionCodeId);
    res.json({ ...ended, stripeEnded: stripe.ended, stripe: stripe.reason ?? null });
  });

  // THE EXEMPT LIST (2026-11-14): addresses whose accounts never pay. Scott: "Give them full
  // access to the app, no subscription necessary, never need to pay." An entry sets the account's
  // comp switch (isBetaAccount), which every paywall and the plan wall already read; an address
  // with no account yet is comped when it signs up.
  app.get("/api/admin/exempt-emails", requireRole("admin"), async (_req, res) => {
    const entries = await storage.listExemptEmails();
    // Whether each listed account still pays for something. An App Store plan is the one Forge
    // cannot stop, so it stays flagged on the row until the buyer cancels it with Apple.
    res.json(
      await Promise.all(
        entries.map(async ({ accountId, ...entry }) => ({
          ...entry,
          paying: accountId != null ? await livePaidPlansFor(accountId) : null,
        })),
      ),
    );
  });

  app.post("/api/admin/exempt-emails", requireRole("admin"), async (req, res) => {
    const parsed = z
      .object({ email: z.string().trim().toLowerCase().email({ message: "Enter an email address." }) })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const { accountId, ...added } = await storage.addExemptEmail(parsed.data.email, currentUser(req).id);
    // A plan the account already pays for by card is cancelled and its most recent payment
    // refunded (server/billing.ts, stopBillingForExemptAccount). It never throws.
    const billing = accountId != null ? await stopBillingForExemptAccount(accountId) : null;
    const emailed = accountId != null ? await notifyAccountCoveredByForge(accountId, billing) : false;
    res.status(201).json({ ...added, billing, emailed });
  });

  app.delete("/api/admin/exempt-emails/:id", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: "Not an entry" });
    const removed = await storage.removeExemptEmail(id, currentUser(req).id);
    if (!removed) return res.status(404).json({ message: "Entry not found" });
    const { accountId, ...gone } = removed;
    const emailed = accountId != null ? await notifyAccountNoLongerCovered(accountId) : false;
    res.json({ ...gone, emailed });
  });

  // Every priced thing on the platform, read-only -- see pricing-catalog.ts.
  app.get("/api/admin/pricing", requireRole("admin"), async (_req, res) => {
    const catalog = await storage.getPricingCatalog();
    res.json(catalog);
  });

  // No PATCH here. See storage.getPricingCatalog: the overrides table it used to
  // write was read by nothing, so editing a price changed a badge and not a price.
  // Per-lesson class prices below are editable because classLessons.priceCents is
  // what createLessonCheckoutSession actually charges.

  app.get("/api/admin/pricing/class-lessons", requireRole("admin"), async (_req, res) => {
    const lessons = await storage.getForgeClassLessonPrices();
    res.json(lessons);
  });

  app.patch("/api/admin/pricing/class-lessons/:id", requireRole("admin"), async (req, res) => {
    const lessonId = Number(req.params.id);
    const parsed = setPricingOverrideSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.setForgeClassLessonPrice(lessonId, parsed.data.priceCents);
    if (!updated) return res.status(404).json({ message: "Lesson not found (or not a Forge-official class)" });
    res.status(204).end();
  });

  // Coach-facing redemption -- primary only, same as the rest of billing
  // (an org's trial applies to the whole org, not one staff member).
  app.post("/api/coach/redeem-code", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    const user = currentUser(req);
    const parsed = redeemCodeInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const result = await redeemPromoCode(user.id, parsed.data.code);
    if (!result.ok) {
      return res.status(400).json({ message: result.message });
    }
    res.json({ trialExpiresAt: result.trialExpiresAt, applied: result.applied, message: result.message });
  });

  // A FREE AGENT REDEEMS THE SAME CODES (2026-10-15). Scott's launch offer is for every new
  // account, and a Free Agent's trial is the subscriptions row rather than users.trialExpiresAt
  // (storage.redeemCode says which row each role's trial lives on). requireFreeAgent is the
  // route-level half of the rule redeemCode repeats: a coached athlete's plan is their program's.
  app.post("/api/athlete/redeem-code", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const parsed = redeemCodeInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const result = await redeemPromoCode(user.id, parsed.data.code);
    if (!result.ok) {
      return res.status(400).json({ message: result.message });
    }
    res.json({ trialExpiresAt: result.trialExpiresAt, applied: result.applied, message: result.message });
  });

  // Free Agent (individual athlete) billing -- a separate track from the
  // coach/org billing above, see shared/free-agent-tiers.ts. Same
  // manual/pilot-program admin-assignment approach for now.

  app.get("/api/admin/athletes/lookup", requireRole("admin"), async (req, res) => {
    const email = typeof req.query.email === "string" ? req.query.email.trim() : "";
    if (!email) {
      return res.status(400).json({ message: "email is required" });
    }
    const athlete = await storage.getUserByEmail(email);
    if (!athlete || athlete.role !== "athlete") {
      return res.status(404).json({ message: "No athlete with that email" });
    }

    // The one identity-adjacent action left to an admin, so it is the one
    // that gets written down. It resolves an email an admin was GIVEN (a
    // support request, a parent asking for a deletion) into the account it
    // belongs to, which is a thing an operator genuinely has to be able to
    // do. What it must not be is a browsing tool, so: it takes a full email
    // and never a partial, it echoes back neither the name nor the address
    // it was handed, and every call leaves a row naming the admin who made
    // it. An admin guessing at addresses now leaves a trail of guesses.
    const admin = currentUser(req);
    await storage.logRecordAccess({
      userId: admin.id,
      targetAthleteId: athlete.id,
      actionType: "viewed",
      resourceType: "admin:athlete-lookup",
      detail: "resolved an email address to an athlete account",
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });

    res.json({
      id: athlete.id,
      freeAgentTier: athlete.freeAgentTier,
      freeAgentAddOns: athlete.freeAgentAddOns ?? [],
      isBetaAccount: athlete.isBetaAccount,
      hasVideoStorageAddOn: athlete.hasVideoStorageAddOn,
      unlockedSkillSports: athlete.unlockedSkillSports ?? [],
    });
  });

  // THE BILLING PANEL READS BY ID, BECAUSE AN ADMIN IS NEVER SHOWN AN ATHLETE'S EMAIL.
  // Found 2026-10-11, the first time an admin tried to assign a Free Agent tier after launch:
  // the panel on More -> Users looked the account up through the email route above, the
  // Users page withholds every athlete's email on purpose (admin-identity.ts), so the lookup
  // was sent an empty address, got a 400, and the panel rendered NOTHING -- no tier could be
  // assigned to any athlete, silently. The page already resolved the account by id to draw the
  // row, so the billing fields are read by that id here. No identity rides along: this returns
  // exactly what the email lookup returns and nothing a person could be recognised by, and it
  // resolves nothing an admin did not already have, so it leaves no access-log row. The email
  // route stays for the support case it was written for (an address somebody was GIVEN).
  app.get("/api/admin/athletes/:id/billing", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: "Invalid id" });
    const athlete = await storage.getUser(id);
    if (!athlete || athlete.role !== "athlete") {
      return res.status(404).json({ message: "No athlete with that id" });
    }
    res.json({
      id: athlete.id,
      freeAgentTier: athlete.freeAgentTier,
      freeAgentAddOns: athlete.freeAgentAddOns ?? [],
      isBetaAccount: athlete.isBetaAccount,
      hasVideoStorageAddOn: athlete.hasVideoStorageAddOn,
      unlockedSkillSports: athlete.unlockedSkillSports ?? [],
    });
  });

  // Which SPORTS taxonomy entries have any real Skill Bank drill content --
  // the admin billing tool uses this to keep from unlocking (and someday
  // selling) a sport with nothing behind it. See
  // storage.getSportsWithSkillContent's own comment.
  app.get("/api/admin/skill-sports-with-content", requireRole("admin"), async (_req, res) => {
    const sports = await storage.getSportsWithSkillContent();
    res.json({ sports: Array.from(sports) });
  });

  app.patch("/api/admin/athletes/:id/billing", requireRole("admin"), async (req, res) => {
    const athleteId = Number(req.params.id);
    const target = await storage.getUser(athleteId);
    if (!target || target.role !== "athlete") {
      return res.status(404).json({ message: "Athlete not found" });
    }
    const parsed = updateFreeAgentBillingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    if (parsed.data.unlockedSkillSports) {
      const sportsWithContent = await storage.getSportsWithSkillContent();
      const empty = parsed.data.unlockedSkillSports.filter((s) => !sportsWithContent.has(s));
      if (empty.length > 0) {
        return res.status(400).json({
          message: `${empty.join(", ")} ${empty.length === 1 ? "has" : "have"} no Skill Bank content yet, nothing to unlock.`,
        });
      }
    }
    if (parsed.data.freeAgentAddOns) {
      const unbuilt = parsed.data.freeAgentAddOns.filter((id) => !BUILT_FREE_AGENT_ADD_ONS.has(id));
      if (unbuilt.length > 0) {
        const labels = unbuilt.map((id) => FREE_AGENT_ADD_ONS[id].label).join(", ");
        return res.status(400).json({
          message: `${labels} ${unbuilt.length === 1 ? "isn't" : "aren't"} built yet, nothing to assign.`,
        });
      }
    }
    const updated = await storage.updateFreeAgentBilling(athleteId, parsed.data);
    res.json(updated);
  });

  // THE TWO ACCOUNT SWITCHES, FOR A ROLE THAT FILMS AND HAS NO PLAN PANEL.
  //
  // Found 2026-10-24. The 10-22 pass widened the four retention paths to
  // ROLES_THAT_FILM_THEIR_OWN_TRAINING, so the nightly sweep really does cap an ADMIN's own
  // training videos at ten unfavorited per exercise -- and the remedy CLAUDE.md names for it
  // ("tick Beta account or Extra video storage for that account") had nowhere to be ticked.
  // AdminBillingAssignment is the only writer of either column in the whole client and its call
  // site asks `role === "coach" || role === "athlete"`; the two routes above 404 any other role
  // outright. So a cap applied to an account that no screen and no endpoint could lift.
  //
  // A SEPARATE PAIR RATHER THAN WIDENING THOSE TWO, and that is a decision rather than the lazy
  // option: updateFreeAgentBillingSchema also carries freeAgentTier, freeAgentAddOns and
  // unlockedSkillSports, every one of them inert for an admin (cameraAccessFor and
  // skillsAccessFor return on the role branch before a tier is read) -- and "inert today" is
  // exactly how a write becomes meaningful later by accident. This pair accepts the two
  // account-level columns and nothing else.
  //
  // It still goes through storage.updateFreeAgentBilling, so isBetaAccount and
  // hasVideoStorageAddOn keep ONE writer. A fact with two writers is the billing sweep's whole
  // lesson, and sending no add-on array means this takes that method's unlocked path.
  const accountSwitchesSchema = z.object({
    isBetaAccount: z.boolean().optional(),
    hasVideoStorageAddOn: z.boolean().optional(),
  });

  /** The role set is derived (filming roles minus the two with a plan panel), so widening the
   *  sweep cannot leave this behind again. */
  async function filmingAccountWithoutAPlanPanel(id: number) {
    if (!Number.isInteger(id)) return null;
    const account = await storage.getUser(id);
    if (!account || !FILMING_ROLES_WITHOUT_A_PLAN_PANEL_SET.has(account.role)) return null;
    return account;
  }

  app.get("/api/admin/accounts/:id/own-training-billing", requireRole("admin"), async (req, res) => {
    const account = await filmingAccountWithoutAPlanPanel(Number(req.params.id));
    if (!account) {
      return res.status(404).json({ message: "No account of that kind with that id" });
    }
    res.json({
      id: account.id,
      role: account.role,
      isBetaAccount: account.isBetaAccount,
      hasVideoStorageAddOn: account.hasVideoStorageAddOn,
    });
  });

  app.patch("/api/admin/accounts/:id/own-training-billing", requireRole("admin"), async (req, res) => {
    const account = await filmingAccountWithoutAPlanPanel(Number(req.params.id));
    if (!account) {
      return res.status(404).json({ message: "No account of that kind with that id" });
    }
    const parsed = accountSwitchesSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateFreeAgentBilling(account.id, parsed.data);
    if (!updated) {
      // updateFreeAgentBilling returns null when the row is gone by the time it writes -- an
      // account deleted between the read above and this statement. Reported rather than cast
      // away: the compiler is the only thing that would ever have mentioned it, and the athlete
      // route beside this one sends the bare null because res.json takes anything.
      return res.status(404).json({ message: "That account no longer exists" });
    }
    res.json({
      id: updated.id,
      role: account.role,
      isBetaAccount: updated.isBetaAccount,
      hasVideoStorageAddOn: updated.hasVideoStorageAddOn,
    });
  });


  // Cheap headcount tiles for the admin dashboard -- see
  // storage.getAdminPlatformStats' own comment for why this is separate
  // from the (much heavier) platform-trends aggregation above.
  app.get("/api/admin/platform-stats", requireRole("admin"), async (_req, res) => {
    const stats = await storage.getAdminPlatformStats();
    res.json(stats);
  });

  // Whether each optional, key-gated integration is actually configured
  // right now -- every boolean here already exists as a module-level export
  // (each integration resolves its own env vars to a boolean on import), so
  // this route only ever exposes those booleans, never a secret value.
  // Every integration reported as one of three states rather than a bare
  // boolean, because "a key is configured" and "it is working" are
  // different questions and only the first one was ever being answered. A
  // configured key that the provider has since revoked, exhausted, or
  // started rejecting used to show green forever.
  //
  //   "off"     -- no key configured; the feature no-ops by design
  //   "ok"      -- configured, and nothing has failed inside the window
  //   "failing" -- configured, and something failed recently
  //
  // The `ai`/`email`/... booleans are still returned alongside so nothing
  // that reads the old shape breaks.
  app.get("/api/admin/system-status", requireRole("admin"), async (_req, res) => {
    const failing = await getFailingSources();

    const state = (key: string, configured: boolean) => {
      if (!configured) return { state: "off" as const };
      const event = failing.get(key);
      if (!event) return { state: "ok" as const };
      return {
        state: event.severity === "warning" ? ("warning" as const) : ("failing" as const),
        message: event.message,
        count: event.count,
        lastSeenAt: event.lastSeenAt,
      };
    };

    const health = await getHealthSnapshot();
    const disk = health.storage;
    const missingPrices = missingPriceEnvVars();
    const stripeConfigured =
      Boolean(process.env.STRIPE_SECRET_KEY) &&
      Boolean(process.env.STRIPE_WEBHOOK_SECRET) &&
      missingPrices.length === 0;

    res.json({
      // Original shape, unchanged.
      ai: aiEnabled,
      email: emailEnabled,
      webPush: pushEnabled,
      apns: apnsEnabled,
      usdaFoodLookup: usdaFoodLookupEnabled,

      // Live state from health-probes.ts -- a real probe where one is free
      // (database, disk), measured delivery rates for push and email, and
      // recorded failures for everything else. `state()` still covers
      // billing, which has no runtime signal of its own beyond its config.
      integrations: {
        ...health.integrations,
        billing: state("billing", stripeConfigured),
      },

      // Per-channel delivery over the last 24 hours, behind the push and
      // email badges.
      delivery: health.delivery,

      // Last run and outcome for each scheduled sweep, plus whether one is
      // overdue -- the case a run history alone cannot show, since a job
      // that never started leaves no row at all.
      jobs: health.jobs,

      // Monitoring reporting on itself. With no DSN set, every alert path
      // out of this app is dark and nothing else would say so.
      errorReporting: {
        serverDsnSet: Boolean(process.env.SENTRY_DSN),
        clientDsnSet: Boolean(process.env.VITE_SENTRY_DSN),
      },

      // What the operator still owes Stripe, same data as
      // /api/admin/billing/stripe-readiness, surfaced here so the dashboard
      // is one request rather than two.
      billing: {
        secretKeySet: Boolean(process.env.STRIPE_SECRET_KEY),
        webhookSecretSet: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
        missingPriceEnvVars: missingPrices,
        billingLive: BILLING_LIVE,
        enforcementEnabled: process.env.BILLING_ENFORCEMENT_ENABLED === "true",
      },

      // Null when statfs is unavailable (local dev with no mounted disk).
      storage: disk,

      activeEvents: await getActiveSystemEvents(20),
    });
  });

  // Full run history for one job, for when the dashboard's "last run" is
  // not enough -- e.g. establishing when a nightly purge last actually
  // deleted anything.
  app.get("/api/admin/job-runs", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const jobName = typeof req.query.job === "string" ? req.query.job : null;
    const { pool } = await import("./db");
    const { rows } = await pool.query(
      jobName
        ? `SELECT job_name, outcome, started_at, duration_ms, detail, error FROM job_runs
           WHERE job_name = $2 ORDER BY started_at DESC LIMIT $1`
        : `SELECT job_name, outcome, started_at, duration_ms, detail, error FROM job_runs
           ORDER BY started_at DESC LIMIT $1`,
      jobName ? [limit, jobName] : [limit],
    );
    res.json(rows);
  });

  // The failure history behind the badges, including already-cleared rows.
  app.get("/api/admin/system-events", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    res.json(await getRecentSystemEvents(limit));
  });

  // Dismiss one. Deliberately not a delete: a recurrence sets cleared_at
  // back to NULL (see recordSystemFailure), so waving something away does
  // not hide it if it happens again.
  app.post("/api/admin/system-events/:id/clear", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const cleared = await clearSystemEvent(id);
    if (!cleared) return res.status(404).json({ message: "Event not found or already cleared" });
    res.json({ ok: true });
  });

  // Read view for the audit log itself -- see getRecordAccessAuditLog's own
  // comment for the honest, still-partial scope of what's instrumented.
  app.get("/api/admin/audit-log", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    res.json(await storage.getRecordAccessAuditLog(limit));
  });

  app.get("/api/admin/audit-log.csv", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 1000, 5000);
    const rows = await storage.getRecordAccessAuditLog(limit);
    const header = ["Timestamp", "Staff", "Athlete (code)", "Action", "Resource", "Detail", "Justification", "IP"];
    const lines = [header.join(",")];
    for (const r of rows) {
      lines.push(
        [
          csvField(r.createdAt.toISOString()),
          csvField(r.userName ?? `user #${r.userId}`),
          csvField(r.targetAthleteCode ?? ""),
          csvField(r.actionType),
          csvField(r.resourceType),
          csvField(r.detail),
          csvField(r.justification),
          csvField(r.ipAddress),
        ].join(","),
      );
    }
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="forge-audit-log.csv"`);
    res.send(lines.join("\n"));
  });

  // Schedule preview for the admin's own self-assign dialog -- exact mirror
  // of /api/coach/programs/:id/schedule, just gated to admin. See that
  // route's own comment for the query shape.
  app.get("/api/admin/programs/:id/schedule", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const program = await storage.getProgramIfUsableByCoach(user.id, id);
    if (!program) return res.status(404).json({ message: "Program not found" });
    const schema = z.object({
      startDate: z.string(),
      trainingWeekdays: z
        .preprocess(
          (v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]),
          z.array(z.coerce.number().int().min(0).max(6)),
        )
        .optional(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "startDate query param required" });
    }
    const schedule = await storage.getProgramSchedule(id, parsed.data.startDate, parsed.data.trainingWeekdays);
    res.json(schedule);
  });

  // Self-assignment: coachId and athleteId are both the admin's own id.
  // Deliberately bypasses the coach roster-membership check that guards
  // /api/coach/assignments -- an admin is never on their own roster, so
  // that check would always fail here. getProgramIfUsableByCoach already
  // covers the real authorization question: their own program, or any
  // Forge-official one.
  app.post("/api/admin/my/assignments", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      programId: z.number(),
      startDate: z.string(),
      durationWeeks: z.number().int().min(1).max(12).default(1),
      dateOverrides: z.record(z.string(), z.string()).optional(),
      trainingWeekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
      correctivesEnabled: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const usable = await storage.getProgramIfUsableByCoach(user.id, parsed.data.programId);
    if (!usable) return res.status(404).json({ message: "Program not found" });
    // A return-to-training program needs the clinician clearance, ticked in the season setup step.
    if (await refusedReturnToTrainingWithoutSetup(user.id, parsed.data.programId, res)) return;

    let dateOverrides = parsed.data.dateOverrides;
    if (parsed.data.trainingWeekdays && parsed.data.trainingWeekdays.length > 0) {
      const schedule = await storage.getProgramSchedule(
        parsed.data.programId,
        parsed.data.startDate,
        parsed.data.trainingWeekdays,
      );
      dateOverrides = Object.fromEntries(schedule.map((d) => [String(d.programDayId), d.defaultDate]));
    }

    const result = await storage.createAssignment(
      user.id,
      parsed.data.programId,
      [{ athleteId: user.id, correctivesEnabled: parsed.data.correctivesEnabled }],
      parsed.data.startDate,
      dateOverrides,
      parsed.data.durationWeeks,
    );
    res.status(201).json(result);
  });

  // ---------------- Admin: Conversational AI program builder ----------------
  // Chat-driven program editing, scoped to the admin's own programs. Unlike
  // the coach-facing one-shot AI Assist (/api/coach/programs/ai-draft and
  // /api/admin/programs/ai-draft above, both draft-then-manual-review),
  // this auto-applies every turn -- see the storage.generateProgramFromChat
  // comment for why that's safe here.

  app.get("/api/admin/programs/:id/chat", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const messages = await storage.getProgramChatMessages(id);
    res.json(messages);
  });

  app.post("/api/admin/programs/:id/chat", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const parsed = sendProgramChatMessageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid message" });
    const result = await storage.generateProgramFromChat(id, user.id, parsed.data.content);
    res.status(201).json(result);
  });

  // Same dedicated substitution route as the athlete side below -- admin
  // has no paywall to route around, but the workout page's swap button is
  // one shared component across both roles, so it needs the same path
  // shape under both API bases.
  app.post("/api/admin/programs/:id/swap-exercise", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const parsed = substituteExerciseSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.substituteExercise(
      id,
      parsed.data.programExerciseId,
      user.id,
      parsed.data.reason,
      parsed.data.notes,
    );
    if ("error" in result) return res.status(422).json({ message: result.error });
    res.status(200).json(result);
  });

  // "Full function" AI form check -- see storage.submitFormCheck for why
  // this is the one place the AI critiques technique with no human review
  // step. Any program since 2026-11-17 (it was AI-built programs only, which
  // refused every Forge template and hand-built program).
  app.post("/api/admin/programs/:id/form-check", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const schema = z.object({
      exerciseName: z.string().trim().min(1).max(200),
      images: z
        .array(
          z.object({
            mediaType: z.enum(["image/jpeg", "image/png"]),
            data: z.string().min(1),
          }),
        )
        .min(1)
        .max(6),
      // The same set's on-device pose-tracking numbers, if it was also
      // tracked with the camera -- grounds the AI's critique in real
      // geometry instead of only guessing from the frames. Optional: a
      // form-check video with no camera tracking on record still works.
      trackedMetrics: z
        .object({
          peakVelocityMps: z.number().optional().nullable(),
          meanVelocityMps: z.number().optional().nullable(),
          concentricSeconds: z.number().optional().nullable(),
          eccentricSeconds: z.number().optional().nullable(),
          barPathDeviationCm: z.number().optional().nullable(),
          formFaults: formFaultSchema.array().optional().nullable(),
          peakPowerWatts: z.number().optional().nullable(),
          meanPowerWatts: z.number().optional().nullable(),
          eccentricMeanVelocityMps: z.number().optional().nullable(),
          romCm: z.number().optional().nullable(),
          meanEai: z.number().optional().nullable(),
          velocityLossPercent: z.number().optional().nullable(),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const result = await storage.submitFormCheck(
      id,
      user.id,
      parsed.data.exerciseName,
      parsed.data.images,
      parsed.data.trackedMetrics,
    );
    if (!result) return res.status(404).json({ message: "Program not found" });
    res.status(201).json(result);
  });

  // Admin teaches the AI program builder general programming knowledge
  // (exercise sequencing, fatigue management, etc.) through its own chat,
  // separate from editing any one program. Global and platform-wide -- see
  // storage.getAiKnowledgeGuidelines, which every program-generation prompt
  // reads and applies for every coach and athlete, not just the admin.
  app.get("/api/admin/ai-knowledge", requireRole("admin"), async (_req, res) => {
    const result = await storage.getAiKnowledgeChat();
    res.json(result);
  });

  app.post("/api/admin/ai-knowledge/chat", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = sendAiKnowledgeChatMessageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid message" });
    const result = await storage.updateAiKnowledgeFromChat(user.id, parsed.data.content);
    res.status(201).json(result);
  });

  // Commits a guidelines rewrite the chat above proposed -- the admin has
  // seen the diff client-side and is choosing to apply it. Nothing reaches
  // aiKnowledge (read platform-wide by every program-generation prompt)
  // without this explicit step.
  app.post("/api/admin/ai-knowledge/apply", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = applyKnowledgeProposalSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid guidelines" });
    const result = await storage.applyAiKnowledgeProposal(user.id, parsed.data.guidelines);
    res.status(201).json(result);
  });

  // Forge AI -- the central, per-entry knowledge base superseding the
  // single-document ai-knowledge/nutrition-knowledge chats above (kept
  // running until every AI feature is migrated to read from here instead).
  app.get("/api/admin/forge-ai", requireRole("admin"), async (_req, res) => {
    const result = await storage.getForgeAiChat();
    res.json(result);
  });

  app.post("/api/admin/forge-ai/chat", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = sendForgeAiChatMessageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid message" });
    const result = await storage.chatWithForgeAi(user.id, parsed.data.content, parsed.data.image);
    res.status(201).json(result);
  });

  // Commits an entry the chat above proposed -- the admin has seen it
  // client-side and is choosing to apply it. Nothing reaches
  // aiKnowledgeEntries (read platform-wide, once features are wired to it)
  // without this explicit step.
  app.post("/api/admin/forge-ai/apply", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = applyForgeAiEntryProposalSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid entry" });
    const result = await storage.applyForgeAiEntryProposal(user.id, parsed.data);
    res.status(201).json(result);
  });

  app.post("/api/admin/forge-ai/entries/:id/deactivate", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const parsed = deactivateForgeAiEntrySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "A reason is required" });
    const result = await storage.deactivateForgeAiEntry(user.id, id, parsed.data.reason);
    if (!result) return res.status(404).json({ message: "Entry not found" });
    res.json(result);
  });

  // Platform-wide aggregate athlete data -- every athlete across every
  // coach's roster, exact values, no names/teams/locations. Loaded on
  // demand from within the Forge AI page rather than eagerly, since it's
  // the first cross-coach data access in the app and each view is logged.
  app.get("/api/admin/compliance-report", requireRole("admin"), async (_req, res) => {
    res.json(await storage.getComplianceReportData());
  });

  app.get("/api/admin/compliance-report.pdf", requireRole("admin"), async (_req, res) => {
    const data = await storage.getComplianceReportData();
    const pdf = await buildComplianceReportPdf(data);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="forge-compliance-snapshot.pdf"`);
    res.send(pdf);
  });

  // Builds one athlete's anonymous archive record and, optionally, writes
  // it. Deliberately separate from account deletion, which this does not
  // touch: archiving is purely additive, so it can be run against a real
  // account and the rows read back and judged before anything destructive
  // is wired to it. See storage.archiveAthlete for the de-identification
  // rules, and shared/schema.ts's archive block for why they are what they
  // are.
  //
  // Dry by default. `commit: true` writes the rows; even then it deletes
  // nothing, so a committed archive of a still-live account is a duplicate
  // to clean up, never a loss.
  //
  // Responds with counts plus a small sample of each table rather than the
  // full payload -- a real athlete's tracked sets run to thousands of rows,
  // and the question this endpoint exists to answer ("does this read as
  // anonymous?") is answerable from a handful.
  app.post("/api/admin/athletes/:athleteId/archive", requireRole("admin"), async (req, res) => {
    const athleteId = Number(req.params.athleteId);
    const commit = req.body?.commit === true;
    const result = await storage.archiveAthlete(athleteId, { commit });
    if (!result) {
      return res.status(404).json({
        message:
          "No archive built. Either that account isn't an athlete, or the athlete is opted out -- an opted-out athlete is deliberately never archived.",
      });
    }
    const sample = <T,>(rows: T[]) => rows.slice(0, 5);
    res.json({
      subjectId: result.subjectId,
      committed: result.committed,
      counts: {
        testing: result.testing.length,
        wellness: result.wellness.length,
        trackedSets: result.trackedSets.length,
        skillSessions: result.skillSessions.length,
        healthFlags: result.healthFlags.length,
      },
      athlete: result.athlete,
      sample: {
        testing: sample(result.testing),
        wellness: sample(result.wellness),
        trackedSets: sample(result.trackedSets),
        skillSessions: sample(result.skillSessions),
        healthFlags: sample(result.healthFlags),
      },
    });
  });

  app.get("/api/admin/aggregate-athlete-data", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "200"), 10) || 200, 1), 500);
    const offset = Math.max(parseInt(String(req.query.offset ?? "0"), 10) || 0, 0);
    const result = await storage.getAggregateAthleteData(user.id, limit, offset);
    res.json(result);
  });

  // The Admin Query Engine -- multi-parametric filtering across the wider
  // set of redacted athlete data (see adminAthleteQueryFiltersSchema's own
  // comment). Same access-log audit trail as aggregate-athlete-data above.
  // ?format=csv streams the same rows as a download instead of JSON, for
  // dropping a filtered subset into Excel/R/Python.
  app.post("/api/admin/athletes/query", requireRole("admin"), async (req, res) => {
    const parsed = adminAthleteQueryFiltersSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid filters", issues: parsed.error.issues });
    const user = currentUser(req);
    let rows;
    try {
      rows = await storage.queryAthletesAdvanced(user.id, parsed.data);
    } catch (err) {
      if (err instanceof CohortQueryBudgetExceeded) {
        return res.status(429).json({ message: err.message, budget: err.budget });
      }
      // 409, not 403: the admin is allowed this data, and would have been
      // given it had they asked first. What is refused is this query's
      // relationship to one they already ran -- a conflict with the earlier
      // answer, not a permission they lack. See QUERY_ENGINE_MIN_DIFFERENCE.
      if (err instanceof CohortQueryDifferencingRefused) {
        return res.status(409).json({ message: err.message, overlap: err.overlap });
      }
      throw err;
    }
    if (req.query.format === "csv") {
      const header = Object.keys(rows[0] ?? { athleteId: 0 });
      const lines = [header.join(",")];
      for (const row of rows) {
        lines.push(header.map((k) => csvField((row as any)[k] ?? "")).join(","));
      }
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="athlete-query-results.csv"`);
      return res.send(lines.join("\n"));
    }
    res.json(rows);
  });

  // Free-text front end for the same query -- the model only ever produces
  // the same typed filter object above (see translateNlqToAthleteFilters'
  // own comment for why that's the actual safety boundary, not a prompt
  // instruction). Returns the parsed filters alongside the results so the
  // UI can show the admin what it understood before they trust the list.
  app.post("/api/admin/athletes/query/nlq", requireRole("admin"), async (req, res) => {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt) return res.status(400).json({ message: "prompt is required" });
    const filters = await storage.translateNlqToAthleteFilters(prompt);
    if (!filters) {
      return res.status(422).json({ message: "Couldn't understand that search, try the filter panel instead." });
    }
    const user = currentUser(req);
    let rows;
    try {
      rows = await storage.queryAthletesAdvanced(user.id, filters);
    } catch (err) {
      if (err instanceof CohortQueryBudgetExceeded) {
        return res.status(429).json({ message: err.message, budget: err.budget });
      }
      // 409, not 403: the admin is allowed this data, and would have been
      // given it had they asked first. What is refused is this query's
      // relationship to one they already ran -- a conflict with the earlier
      // answer, not a permission they lack. See QUERY_ENGINE_MIN_DIFFERENCE.
      if (err instanceof CohortQueryDifferencingRefused) {
        return res.status(409).json({ message: err.message, overlap: err.overlap });
      }
      throw err;
    }
    res.json({ filters, rows });
  });

  app.get("/api/admin/saved-views", requireRole("admin"), async (_req, res) => {
    res.json(await storage.listAdminSavedViews());
  });

  app.post("/api/admin/saved-views", requireRole("admin"), async (req, res) => {
    const parsed = createAdminSavedViewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid saved view", issues: parsed.error.issues });
    const user = currentUser(req);
    const view = await storage.createAdminSavedView(user.id, parsed.data);
    res.status(201).json(view);
  });

  app.delete("/api/admin/saved-views/:id", requireRole("admin"), async (req, res) => {
    await storage.deleteAdminSavedView(Number(req.params.id));
    res.json({ success: true });
  });

  // The clickwrap agreement every new coach/athlete accepts at signup (see
  // GET /api/legal-agreement above and signupSchema's agreedToTerms field).
  // A direct edit, not a propose-then-review chat flow like ai-knowledge
  // above -- this is a plain legal document an admin writes/pastes
  // themselves, not something an AI drafts. Never touches any existing
  // user's own agreedToTermsText snapshot, so nobody's record of what they
  // agreed to is rewritten; what a save DOES do is make every existing
  // account's snapshot stale, which is the re-acceptance gate's whole
  // mechanism (see storage.getTermsAcceptanceStatus).
  //
  // SO A SAVE HERE IS THE NOTICE, AND IT HAS TO SEND THE GUARDIAN HALF.
  // Counsel's rule is actual notice plus a chance to accept or reject.
  // An adult gets that by themselves: the text comparison on
  // /api/auth/me puts the new terms in front of them at their next
  // request, and nothing has to be sent. A MINOR CANNOT ANSWER, so the
  // person who must is a guardian who may not open the app for weeks, and
  // an email is the only channel that reaches them -- which is what
  // notifyGuardiansOfTermsChange does. It was wired to the seed alone, and
  // the seed only ever upgrades a document it still recognises as a
  // version Forge shipped (nextSignupAgreement returns null for an admin's
  // own wording), so an edit made HERE re-asked every adult on the
  // platform and emailed no guardian at all. Same class of gap as the
  // Coaches Corner lesson re-sync: a correction that only lands on a path
  // nobody takes.
  //
  // Awaited rather than fired off, so the admin is told how many guardians
  // were emailed instead of having to go and read a log. The notifier is
  // per-guardian best-effort internally (a failed send leaves that
  // athlete unmarked for the next attempt) and the outer catch is for the
  // notifier itself failing -- a mail problem must never lose a saved
  // document, which is the one thing this route exists to do.
  app.put("/api/admin/legal-agreement", requireRole("admin"), async (req, res) => {
    const parsed = updateLegalAgreementSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    // Reduced the same way the acceptance check reduces it, so appending or editing the
    // clinician notice -- which the seed maintains and which every reader of this document
    // already strips -- is not a change of terms and notifies nobody.
    const before = coreAgreementText(await storage.getLegalAgreement());
    const content = await storage.updateLegalAgreement(parsed.data.content);
    const termsChanged = coreAgreementText(content) !== before;
    let guardiansEmailed = 0;
    if (termsChanged) {
      try {
        ({ guardiansEmailed } = await notifyGuardiansOfTermsChange());
      } catch (err) {
        console.error("Terms saved, but the guardian notices could not be sent:", err);
      }
    }
    res.json({ content, termsChanged, guardiansEmailed });
  });

  // Printable/shareable copy of the signup clickwrap itself -- the other
  // five legal documents already had this (see buildLegalDocumentPdf below),
  // this one hadn't been given the same treatment yet.
  app.get("/api/admin/legal-agreement.pdf", requireRole("admin"), async (_req, res) => {
    const content = await storage.getLegalAgreement();
    const pdf = await buildLegalDocumentPdf("Forge -- Signup Agreement", content);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="forge-signup-agreement.pdf"`);
    res.send(pdf);
  });

  // Draft Terms of Service / Privacy Policy / Parental
  // Notice -- see legalDocuments' own schema comment: separate from
  // legalAgreement above, not wired into signup or any live consent-
  // collection/delivery flow, purely for admin editing/printing/emailing
  // pending real legal review. docType is validated against the enum's
  // literal values directly rather than a full zod schema, same weight as
  // validating any other route param.
  const LEGAL_DOC_TYPES = [
    // Kept, but it no longer names a document an admin edits. The two Terms were merged on
    // 2026-09-19 (Scott: "just one less document that gets in the way") and the signup clickwrap
    // won: everything below that RESOLVES a terms_of_service to text -- the public page, the PDF,
    // the email -- serves storage.getLegalAgreement() instead of the stored row, and the PUT
    // refuses it. The type stays because the enum keeps the value, /terms and
    // /api/legal-documents/terms_of_service are URLs people already hold, and consent records
    // name it too.
    "terms_of_service",
    "privacy_policy",
    "biometric_waiver",
    "parental_notice",
    // No "institutional_agreement". The seeded outline under that name is
    // deleted (see legal-documents-draft.ts); the institutional contract is a
    // signed PDF a coach uploads, not a document an admin edits here.
    "eula",
    "assumption_of_risk",
    // Missing here too, so the admin editor's GET/PUT for it 404'd along with the public page.
    "ai_terms_of_use",
  ] as const;
  type LegalDocType = (typeof LEGAL_DOC_TYPES)[number];
  const isLegalDocType = (v: string): v is LegalDocType => (LEGAL_DOC_TYPES as readonly string[]).includes(v);
  const LEGAL_DOC_TITLES: Record<LegalDocType, string> = {
    terms_of_service: "Terms of Use",
    privacy_policy: "Privacy Policy",
    biometric_waiver: BIOMETRIC_DOCUMENT_NAME,
    parental_notice: "Notice to Parent or Guardian",
    eula: "End User License Agreement",
    assumption_of_risk: "Assumption of Risk and Release",
    ai_terms_of_use: "Artificial Intelligence Terms of Use",
  };

  // Publicly browsable -- see the public route below. App Store Connect needs
  // working unauthenticated URLs for the privacy policy and, because Forge
  // supplies its own licence rather than Apple's standard one, the EULA; a link
  // that 404s there is a review finding.
  //
  // The biometric release is here for a different reason, and it used to be
  // deliberately excluded: "a signable release, not a general policy page, and
  // nothing collects a real signature against it yet". The second half stopped
  // being true. It is now snapshotted into a consent record every time an adult
  // agrees at the camera and every time a guardian claims a minor's account, and
  // a mandatory agreement to text the person cannot open is not an agreement.
  // The guardian claim in particular is reached from an emailed invite, before
  // there is any session to authenticate, so it has to be public rather than
  // merely logged-in. The
  // biometric waiver is deliberately NOT in this set: it's a signable
  // release, not a general policy page, and nothing collects a real
  // signature against it yet -- see BIOMETRIC_WAIVER_DRAFT's own comment.
  const PUBLIC_LEGAL_DOC_TYPES = [
    "terms_of_service",
    "privacy_policy",
    "eula",
    "biometric_waiver",
    "assumption_of_risk",
    // /ai-terms rendered "couldn't load" from the day the page shipped: the type was in the
    // enum, seeded, routed and admin-editable, but never made public here. The runtime audit
    // of 2026-09-19 caught it; nothing static could.
    "ai_terms_of_use",
    // THE NOTICE TO A PARENT, READABLE BY THAT PARENT. Added 2026-10-08 on Scott's instruction
    // after a fetch of the live host found it 404ing where the other seven served.
    //
    // It was excluded on the grounds that it is "delivered by email to a guardian", which is
    // true and is not a reason to withhold it: the guardian who deletes that email, or who
    // wants to read the notice BEFORE deciding whether to claim their child's account, had
    // nowhere to go. Every other attorney-reviewed document has a page and a PDF, and this is
    // the one addressed to somebody who does not have an account yet. The same argument the
    // comment above makes for the biometric waiver -- reached from an emailed invite before
    // there is any session, so it has to be public rather than merely logged-in -- applies to
    // this document more strongly, since a guardian may never create an account at all.
    //
    // Nothing about delivery changes: the notice is still emailed, and still snapshotted into
    // the guardian's consent record at claim time (storage.ts, logConsentRecord), which is what
    // makes it evidence. This only adds a way to read it.
    "parental_notice",
  ] as const;
  const isPublicLegalDocType = (v: string): v is (typeof PUBLIC_LEGAL_DOC_TYPES)[number] =>
    (PUBLIC_LEGAL_DOC_TYPES as readonly string[]).includes(v);

  /** The text and timestamp behind a legal document type -- the one place the merge is applied.
   *
   * "terms_of_service" resolves to the SIGNUP AGREEMENT, exactly as it is stored: the appended
   * healthcare-provider notice included, because /terms exists to show people what they agreed to
   * and the notice is part of what they agreed to. Everything else reads its own legalDocuments
   * row. Resolving in one place is deliberate -- the public page, the PDF and the email each used
   * to fetch the row themselves, and three copies of a rule like this disagree eventually. */
  const resolveLegalDocument = async (
    type: LegalDocType,
  ): Promise<{ content: string; updatedAt: Date | null } | null> => {
    if (type === "terms_of_service") {
      const content = await storage.getLegalAgreement();
      const updatedAt = await storage.getLegalAgreementUpdatedAt();
      return { content, updatedAt };
    }
    const doc = await storage.getLegalDocument(type);
    return doc ? { content: doc.content, updatedAt: doc.updatedAt ?? null } : null;
  };

  app.get("/api/admin/legal-documents", requireRole("admin"), async (_req, res) => {
    res.json(await storage.listLegalDocuments());
  });

  app.put("/api/admin/legal-documents/:type", requireRole("admin"), async (req, res) => {
    const type = String(req.params.type);
    if (!isLegalDocType(type)) return res.status(400).json({ message: "Invalid document type" });
    // The Terms are the signup agreement now, and they are edited in the signup agreement editor
    // (PUT /api/admin/legal-agreement) -- the one whose edit re-asks every account to accept. A
    // second editor writing a row nothing renders is how the two documents drifted apart in the
    // first place.
    if (type === "terms_of_service") {
      return res.status(400).json({
        message: "The Terms of Use are the signup agreement, edit them in the signup agreement editor.",
      });
    }
    const parsed = updateLegalDocumentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const doc = await storage.updateLegalDocument(type, parsed.data.content);
    res.json(doc);
  });

  app.get("/api/admin/legal-documents/:type.pdf", requireRole("admin"), async (req, res) => {
    const type = String(req.params.type).replace(/\.pdf$/, "");
    if (!isLegalDocType(type)) return res.status(400).json({ message: "Invalid document type" });
    const doc = await resolveLegalDocument(type);
    if (!doc) return res.status(404).json({ message: "Not found" });
    // No "(Draft)" in the title any more. The documents are reviewed (see CLAUDE.md, "Every legal
    // document ALREADY EXISTS") and documents-are-not-drafts.test.ts forbids the word inside every
    // text -- but the PDF and the email were still wrapping each one in it, so a downloaded copy
    // of the counsel-built biometric consent opened with "(Draft)" over it.
    const title = `Forge -- ${LEGAL_DOC_TITLES[type]}`;
    const pdf = await buildLegalDocumentPdf(title, doc.content);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="forge-${type}.pdf"`);
    res.send(pdf);
  });

  app.post("/api/admin/legal-documents/:type/email", requireRole("admin"), async (req, res) => {
    const type = String(req.params.type);
    if (!isLegalDocType(type)) return res.status(400).json({ message: "Invalid document type" });
    const parsed = emailLegalDocumentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const doc = await resolveLegalDocument(type);
    if (!doc) return res.status(404).json({ message: "Not found" });
    const title = `Forge ${LEGAL_DOC_TITLES[type]}`;
    const html = `<h2>${title}</h2><p style="white-space:pre-wrap;font-family:sans-serif;">${doc.content
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")}</p>`;
    const result = await sendEmail({ to: parsed.data.to, subject: title, html });
    if (!result.sent) return res.status(502).json({ message: "Email not sent, provider isn't configured." });
    res.json({ success: true });
  });

  // Public counterpart to the admin-only /api/admin/legal-documents above --
  // App Store Connect (and any visitor) needs a working, unauthenticated URL
  // for the real Terms of Service / Privacy Policy, not just the shorter
  // signup clickwrap GET /api/legal-agreement serves. Same "there" vs "not
  // there" distinction, 404s on an unknown type rather than silently
  // returning empty so a typo'd URL doesn't quietly render a blank page.
  // Scoped to PUBLIC_LEGAL_DOC_TYPES, not every isLegalDocType -- see that
  // set's own comment for why the biometric waiver isn't in it.
  //
  // The PDF first, because Express matches in registration order and "privacy_policy.pdf" is a
  // perfectly good :type to the route below. Same public set, same resolver, same builder the
  // admin route uses -- the only thing that was admin-only about downloading a public document
  // was the route, so an athlete or a coach reading /privacy had no way to keep a copy.
  //
  // The research consent is served from BOTH public routes by an explicit branch ahead of the
  // enum lookup, and is deliberately NOT in LEGAL_DOC_TYPES or PUBLIC_LEGAL_DOC_TYPES. It is a
  // code constant (shared/research-consent.ts), attorney-reviewed, hashed into every consent
  // record; putting it in the enum would hand it to the admin editor and the seed as a row
  // somebody can retype. It was the only accepted text with no public page and no PDF.
  const RESEARCH_CONSENT_DOC_TYPE = "research_consent";
  const RESEARCH_CONSENT_TITLE = "Forge -- Research Consent and Data Use Authorization";
  app.get("/api/legal-documents/:type.pdf", async (req, res) => {
    const type = String(req.params.type).replace(/\.pdf$/, "");
    if (type === RESEARCH_CONSENT_DOC_TYPE) {
      // The version goes in the footer so a printed copy says which text it is: a change to
      // the text changes the hash on every later signature, and the version is how a person
      // holding a PDF matches it to the record.
      const pdf = await buildLegalDocumentPdf(
        RESEARCH_CONSENT_TITLE,
        `${RESEARCH_CONSENT_TEXT}\n\n--\nVersion ${RESEARCH_CONSENT_VERSION}`,
      );
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="forge-research-consent.pdf"`);
      return res.send(pdf);
    }
    if (!isPublicLegalDocType(type)) return res.status(404).json({ message: "Unknown document type" });
    const doc = await resolveLegalDocument(type);
    if (!doc) return res.status(404).json({ message: "Not found" });
    const pdf = await buildLegalDocumentPdf(`Forge -- ${LEGAL_DOC_TITLES[type]}`, doc.content);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="forge-${type.replace(/_/g, "-")}.pdf"`);
    res.send(pdf);
  });

  app.get("/api/legal-documents/:type", async (req, res) => {
    const type = String(req.params.type);
    if (type === RESEARCH_CONSENT_DOC_TYPE) {
      // Same shape as every other public document so /research-consent renders through the
      // same page, plus the two facts the admin status card cites: the version, and the
      // export cell floor read from the constant that enforces it rather than retyped.
      return res.json({
        content: RESEARCH_CONSENT_TEXT,
        updatedAt: null,
        version: RESEARCH_CONSENT_VERSION,
        exportMinCell: RESEARCH_EXPORT_MIN_CELL,
      });
    }
    if (!isPublicLegalDocType(type)) return res.status(404).json({ message: "Unknown document type" });
    const doc = await resolveLegalDocument(type);
    res.json({ content: doc?.content ?? "", updatedAt: doc?.updatedAt ?? null });
  });

  // Same admin-teaching pattern, for the nutrition education AI
  // (answerNutritionQuestion) instead of the program builder -- see
  // storage.getNutritionKnowledgeGuidelines, read by every nutrition Q&A
  // answer platform-wide.
  app.get("/api/admin/nutrition-knowledge", requireRole("admin"), async (_req, res) => {
    const result = await storage.getNutritionKnowledgeChat();
    res.json(result);
  });

  app.post("/api/admin/nutrition-knowledge/chat", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = sendAiKnowledgeChatMessageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid message" });
    const result = await storage.updateNutritionKnowledgeFromChat(user.id, parsed.data.content);
    res.status(201).json(result);
  });

  // Commits a guidelines rewrite the chat above proposed -- see the ai-knowledge
  // apply route's comment; same pattern, for nutritionKnowledge instead.
  app.post("/api/admin/nutrition-knowledge/apply", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = applyKnowledgeProposalSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid guidelines" });
    const result = await storage.applyNutritionKnowledgeProposal(user.id, parsed.data.guidelines);
    res.status(201).json(result);
  });

  // Same admin-teaching pattern again, for the camera tracker's per-movement
  // kinematic thresholds (movementProfiles) instead of a freeform document --
  // see storage.updateMovementKnowledgeFromChat. One conversation/profile per
  // movementType, not a single global one, since a squat and a med ball throw
  // are unrelated knowledge domains. GET /api/movement-profiles/active/:type
  // (any authenticated role) is what the tracker itself reads.
  // Cast to string at each handler below, not a runtime coercion: a plain
  // :name path segment is always a single string at runtime (Express only
  // produces string[] for a `*` wildcard segment, unused here) -- the
  // wider inferred type is this repo's installed @types/express (^5.0.0)
  // not lining up with its express runtime (^4.21.2).
  app.get("/api/admin/movement-knowledge/:movementType", requireRole("admin"), async (req, res) => {
    const result = await storage.getMovementKnowledgeChat(req.params.movementType as string);
    res.json(result);
  });

  // Learn this movement from what has already been uploaded, rather than from an admin typing.
  // Lands in the same conversation as a reviewable proposal -- nothing reaches movementProfiles
  // without the explicit apply step below.
  app.post(
    "/api/admin/movement-knowledge/:movementType/learn-from-library",
    requireRole("admin"),
    async (req, res) => {
      const result = await storage.learnMovementFromLibrary(
        currentUser(req).id,
        req.params.movementType as string,
      );
      res.status(201).json(result);
    },
  );

  app.post("/api/admin/movement-knowledge/:movementType/chat", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = sendMovementKnowledgeChatMessageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message || "Invalid message" });
    const result = await storage.updateMovementKnowledgeFromChat(
      user.id,
      req.params.movementType as string,
      parsed.data,
    );
    res.status(201).json(result);
  });

  // Commits a proposal the chat above returned -- the admin has reviewed it
  // client-side. Nothing reaches movementProfiles (read by every tracked set
  // platform-wide) without this explicit step.
  app.post("/api/admin/movement-knowledge/:movementType/apply", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    // The path segment is validated, not cast. It used to go through as a bare string, so
    // /api/admin/movement-knowledge/banana/apply published an active profile for "banana" --
    // see PROFILED_MOVEMENT_TYPES. A typo'd movement type is the real cost: it answers 201
    // while the profile the admin meant to update is untouched.
    const movementType = movementProfileTypeSchema.safeParse(req.params.movementType);
    if (!movementType.success) {
      return res.status(400).json({ message: "Not a movement type that has camera thresholds" });
    }
    const parsed = applyMovementProfileProposalSchema.safeParse(req.body);
    // The schema's own refusal message explains the empty-proposal case, which is the one an
    // admin can trip without realising -- pass it through rather than flattening to "Invalid".
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid profile" });
    }
    const result = await storage.applyMovementProfileProposal(
      user.id,
      movementType.data,
      parsed.data,
    );
    res.status(201).json(result);
  });

  // ---------------- Coach: Programs ----------------

  app.get("/api/coach/programs", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getVisibleProgramsForCoach(user.id);
    res.json(searchProgramsFromQueryParam(list, req.query.q));
  });

  app.get("/api/coach/programs/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const program = await storage.getVisibleProgramDetail(id, user.id);
    if (!program) return res.status(404).json({ message: "Program not found" });
    res.json(program);
  });

  app.get("/api/coach/programs/:id/day-groups", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    // Read-only lookup used while assigning (own programs or Forge
    // templates) -- not an edit, so it uses the same "usable" check as
    // assignment creation rather than strict ownership.
    const program = await storage.getProgramIfUsableByCoach(user.id, id);
    if (!program) return res.status(404).json({ message: "Program not found" });
    const groups = await storage.getNonRestDayGroups(id);
    res.json(groups);
  });

  // trainingWeekdays (0=Sun..6=Sat, repeatable query param) recomputes
  // every non-rest day's defaultDate against that weekly pattern instead of
  // the plain "every 7 days from startDate" grid -- see
  // storage.getProgramSchedule's own comment. Omitted means the old grid,
  // unchanged. Same query shape at every apiBase's own schedule route
  // (this one, /api/admin/programs/:id/schedule, /api/athlete/programs/:id/schedule).
  app.get("/api/coach/programs/:id/schedule", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const program = await storage.getProgramIfUsableByCoach(user.id, id);
    if (!program) return res.status(404).json({ message: "Program not found" });
    const schema = z.object({
      startDate: z.string(),
      trainingWeekdays: z
        .preprocess(
          (v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]),
          z.array(z.coerce.number().int().min(0).max(6)),
        )
        .optional(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "startDate query param required" });
    }
    const schedule = await storage.getProgramSchedule(id, parsed.data.startDate, parsed.data.trainingWeekdays);
    res.json(schedule);
  });

  app.post("/api/coach/programs", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = programStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const program = await storage.createProgramWithStructure(user.id, parsed.data);
    res.status(201).json(program);
  });

  // Returns a draft only -- nothing is saved here. The client POSTs the
  // draft to /api/coach/programs itself (same as "Create & Build" or
  // "Duplicate"), landing the coach in the full builder to review and edit
  // before it's ever assigned to an athlete.
  app.post("/api/coach/programs/ai-draft", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const parsed = generateProgramDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    // athleteId is optional; generateProgramDraft (via getAuthorizedAthleteAiContext)
    // only reads that athlete's profile/analytics if it's the caller's own
    // id or a real roster relationship -- this now includes coach-only
    // health/ROM/asymmetry/ACWR data, so an unrelated id is a real
    // authorization boundary, not just best-effort personalization: it
    // resolves to no profile rather than an error, but never leaks another
    // coach's athlete data.
    const draft = await storage.generateProgramDraft(
      user.id,
      parsed.data.prompt,
      parsed.data.athleteId,
    );
    res.json(draft);
  });

  // Photo counterpart to ai-draft above -- same "draft + note" shape, same
  // client flow (create the real program from it, land in the builder to
  // review), just transcribed verbatim from a photo instead of generated
  // from a prompt. See generateProgramDraftFromPhoto's own comment for why
  // this doesn't share ai-draft's exercise-catalog-enum constraint.
  app.post("/api/coach/programs/photo-draft", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const draft = await storage.generateProgramDraftFromPhoto(user.id, parsed.data.images);
    if (!draft) return res.status(422).json({ message: "Couldn't read that photo, try a clearer shot." });
    res.json(draft);
  });

  app.put("/api/coach/programs/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const parsed = programStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.updateProgramStructure(id, parsed.data, user.id);
    const updated = await storage.getProgramFull(id);
    res.json(updated);
  });

  // Conversational AI program builder, coach-side -- same auto-applies-every-
  // turn behavior as the admin/Free-Agent chat above (see
  // storage.generateProgramFromChat), now available while actively editing
  // one of the coach's own programs, not just the one-shot draft-then-review
  // AI Assist on the programs list. A coach editing a program already
  // assigned to real athletes has this exact same blast radius with their
  // own manual edits + Save Program already, so the AI applying a turn
  // in-place isn't a new category of risk -- it's the same program, same
  // ownership check, just edited by chat instead of by hand.
  app.get("/api/coach/programs/:id/chat", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const messages = await storage.getProgramChatMessages(id);
    res.json(messages);
  });

  app.post("/api/coach/programs/:id/chat", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const parsed = sendProgramChatMessageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid message" });
    const result = await storage.generateProgramFromChat(id, user.id, parsed.data.content, false);
    res.status(201).json(result);
  });

  app.delete("/api/coach/programs/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    await storage.deleteProgram(id);
    res.status(204).end();
  });

  // ---------------- Coach: Coaching Staff ----------------
  // Lets a program run with more than one coach account sharing full
  // access to the same roster/teams/programs/exercises/analytics -- built
  // for a real coaching staff (assistant/position coaches), not just a
  // solo coach. See coachStaff in shared/schema.ts and getEffectiveCoachIds
  // in storage.ts for how membership propagates everywhere else.

  // Which Dashboard/Analytics cards this coach personally hid or reordered
  // via the Edit button on those pages -- see hiddenWidgets' own comment in
  // schema.ts. widgetLayoutEntrySchema/widgetLayoutSchema are shared with
  // the athlete-scoped pair of routes below so the two can't drift.
  app.get("/api/coach/widget-prefs", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    // A chosen dashboard layout is Full Personalization (2026-11-18): without it the default
    // layout applies, and the saved one comes back with it.
    if (!(await getEntitlementsForCoach(user.id)).hasWorkflowCustomization) return res.json({ layout: [] });
    const layout = await storage.getWidgetLayoutForUser(user.id);
    res.json({ layout });
  });
  app.patch("/api/coach/widget-prefs", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    if (!(await getEntitlementsForCoach(user.id)).hasWorkflowCustomization) {
      return res.status(402).json({ message: `Dashboard customization comes with Full Personalization, or free on any plan of ${FULL_PERSONALIZATION_INCLUDED_AT_ATHLETES} athletes or more.` });
    }
    const parsed = widgetLayoutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "layout must be a list of {id, hidden} entries" });
    }
    const layout = await storage.setWidgetLayoutForUser(user.id, parsed.data.layout);
    res.json({ layout });
  });

  // Same shape/mechanism as the coach pair above, just for the athlete
  // Dashboard's own Edit button (see athlete/dashboard.tsx).
  app.get("/api/athlete/widget-prefs", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const layout = await storage.getWidgetLayoutForUser(user.id);
    res.json({ layout });
  });
  app.patch("/api/athlete/widget-prefs", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = widgetLayoutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "layout must be a list of {id, hidden} entries" });
    }
    const layout = await storage.setWidgetLayoutForUser(user.id, parsed.data.layout);
    res.json({ layout });
  });

  app.get("/api/coach/staff", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const result = await storage.getStaffForCoach(user.id);
    res.json(result);
  });

  // Public-facing (within the coach's own org) roster info for the About
  // page -- name/title only, safe for the whole staff to read.
  app.get("/api/coach/team-roster", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    const roster = await storage.getTeamRosterInfo(coachIds[0]);
    res.json(roster);
  });

  app.post("/api/coach/staff/join", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    // staffKind is what the person joining says they are (shared/staff-kinds.ts); it is written on
    // the first join only, and the head coach can change it afterwards.
    const schema = z.object({ code: z.string().trim().min(1), staffKind: z.enum(STAFF_KINDS).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invite code required" });
    }
    const joined = await storage.joinCoachStaffByCode(user.id, parsed.data.code, parsed.data.staffKind ?? "coach");
    if (!joined) {
      return res.status(400).json({
        message:
          "Invalid code, that's your own code, or your account already has its own staff -- leave it first to join another.",
      });
    }
    res.status(201).json({ joined: true });
  });

  app.delete("/api/coach/staff/:staffCoachId", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    await storage.removeCoachStaff(user.id, Number(req.params.staffCoachId));
    res.status(204).end();
  });

  // Rotates the calling coach's own staff-invite code -- e.g. after
  // removing a staff member who shouldn't be able to rejoin with the old
  // one. Any coach can regenerate their own (not just a primary), since the
  // join flow resolves through to the true primary regardless of whose
  // code was used to join.
  app.post("/api/coach/staff/invite-code/regenerate", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const staffInviteCode = await storage.regenerateStaffInviteCode(user.id);
    res.json({ staffInviteCode });
  });

  // Primary coach only -- storage.setStaffHiddenSections already scopes its
  // WHERE to (primaryCoachId=this coach, staffCoachId=target), so a coach
  // who isn't actually this staff member's primary just silently updates
  // zero rows rather than needing a separate ownership check here.
  app.patch(
    "/api/coach/staff/:staffCoachId/permissions",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const schema = z.object({ hiddenSections: z.array(z.enum(COACH_SECTIONS)) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "hiddenSections must be a list of valid section keys" });
      }
      const row = await storage.setStaffHiddenSections(
        user.id,
        Number(req.params.staffCoachId),
        parsed.data.hiddenSections,
      );
      if (!row) return res.status(404).json({ message: "Not one of your staff members" });
      res.json({ hiddenSections: row.hiddenSections });
    },
  );

  // Same ownership-via-WHERE-clause reasoning as the permissions route
  // above -- a cosmetic label, not an access-control change, so it's its
  // own narrow route rather than folded into /permissions.
  app.patch(
    "/api/coach/staff/:staffCoachId/title",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const schema = z.object({ title: z.string().trim().max(40) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Title must be 40 characters or fewer" });
      }
      const row = await storage.setStaffTitle(
        user.id,
        Number(req.params.staffCoachId),
        parsed.data.title,
      );
      if (!row) return res.status(404).json({ message: "Not one of your staff members" });
      res.json({ staffTitle: row.staffTitle });
    },
  );

  app.post("/api/coach/staff/leave", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    await storage.leaveCoachStaff(user.id);
    res.status(204).end();
  });

  // ---------------- Coach: Roster & Teams ----------------

  // Coach-initiated counterpart to POST /api/auth/join-coach -- lets a coach
  // invite an existing Free Agent onto their roster by email instead of
  // asking that athlete to re-enter the coach's invite code. Sends a
  // pending request the athlete has to accept, rather than linking them
  // immediately -- see storage.sendFreeAgentRequest.
  app.post("/api/coach/roster/add-free-agent", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
    if (!email) return res.status(400).json({ message: "Enter an email address" });
    const result = await storage.sendFreeAgentRequest(user.id, email);
    if (!result.ok) {
      const messages = {
        not_found: "No athlete account found with that email.",
        not_athlete: "That account isn't an athlete.",
        already_coached: "That athlete already has a coach.",
        already_pending: "You've already sent that athlete an invite.",
      };
      return res.status(400).json({ message: messages[result.reason] });
    }
    res.json({ athleteName: result.athleteName });
  });

  app.get("/api/coach/roster", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    // INCLUDING HELD: this is the screen that SPLITS the list -- the roster table and the "On hold"
    // card below it are two renders of one payload, which is why every row carries heldAt/heldUntil
    // and the page needs no second query. See getHeldSeatsForCoach, which is billing-scoped and is
    // deliberately never served as rows.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    res.json(roster);
  });

  // Coach-named roster subdivisions (position groups, training pods, grade
  // levels...) -- see shared/roster-groups.ts for the full writeup,
  // including why this is neither users.position nor the teams table.
  // Returns the raw stored value (null for "never customized") rather than
  // the resolved default -- the client applies resolveRosterGroups itself,
  // same "server stores null, client fills in the default" split as
  // getNavPrefsForCoach below does NOT do (that one defaults server-side)
  // because unlike hiddenNavSections/navLabelOverrides, an unset
  // rosterGroups has a real, non-empty default to show a coach before
  // they've ever customized it. Not requirePrimaryCoach-gated -- any staff
  // member can rename/add/remove groups, same as the teams table below,
  // since this is a roster-organization tool, not org-wide branding
  // identity (storage.ts resolves both read and write through the primary
  // coach's row regardless of which staff member is asking, so the whole
  // staff always sees one consistent group list).
  app.get("/api/coach/roster-groups", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const rosterGroups = await storage.getRosterGroupsForCoach(user.id);
    res.json({ rosterGroups });
  });

  app.patch("/api/coach/roster-groups", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updateRosterGroupsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const rosterGroups = await storage.setRosterGroupsForCoach(user.id, parsed.data.rosterGroups);
    res.json({ rosterGroups });
  });

  // Today-only "goal vs hit" summary for every roster athlete at once --
  // powers the Nutrition tab's list view. Full history/editing per athlete
  // still goes through /api/coach/roster/:athleteId/nutrition + /food-log.
  app.get("/api/coach/nutrition-summary", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const summary = await storage.getNutritionSummaryForRoster(user.id);
    res.json(summary);
  });

  // Has to be registered BEFORE the /:athleteId wildcard below -- Express
  // matches routes in registration order, and :athleteId matches any
  // single path segment, including the literal string "provisional".
  // Found by actually running the app and hitting a real 500 (a raw
  // Postgres "invalid input syntax for type integer" error, since
  // Number("provisional") is NaN) instead of ever reaching this handler --
  // this route had never actually been reachable.
  app.get("/api/coach/roster/provisional", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const rows = await storage.getProvisionalAthletesForCoach(user.id);
    res.json(rows);
  });

  /* ---------------------------------------------------------------------------------------
   * THE OFF-SEASON HOLD. shared/roster-hold.ts carries the five questions a hold answers; these
   * routes only move the three columns.
   *
   * THESE LITERALS SIT ABOVE THE :athleteId WILDCARD DELIBERATELY -- see that route's own comment
   * and numeric-route-params.test.ts, which fails if a literal under /api/coach/roster/ is ever
   * declared after it.
   *
   * ANY STAFF COACH MAY PARK AND BRING BACK, not just the primary, and that is the same posture
   * DELETE /api/coach/roster/:athleteId already has. A hold is strictly less powerful than the
   * removal sitting beside it: it keeps the relationship, the coach can undo it alone, and
   * nothing about the athlete's account changes. Team narrowing is real either way --
   * storage.holdAthlete goes through athleteIsInCoachScope, so a narrowed coach cannot park an
   * athlete they cannot see.
   * ------------------------------------------------------------------------------------------ */

  /** Park a whole cohort at once, which is how a season actually ends. The roster screen already
   *  has multi-select and a bulk add-to-team; this is the same selection with a different verb.
   *
   *  REPORTS PER ATHLETE RATHER THAN FAILING THE BATCH. A coach selecting sixty athletes may well
   *  have one in the selection who is outside their team scope or already parked, and refusing
   *  the whole action for that is worse than telling them which ones did not move -- the opposite
   *  trade from createAssignment, which fails closed because a partially-assigned program is a
   *  training plan nobody has. */
  app.post("/api/coach/roster/hold", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = z
      .object({
        athleteIds: z.array(z.number().int().positive()).min(1).max(500),
        heldUntil: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
          .nullable()
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid request" });
    }
    const held: number[] = [];
    const skipped: number[] = [];
    for (const athleteId of parsed.data.athleteIds) {
      const ok = await storage.holdAthlete(user.id, athleteId, parsed.data.heldUntil ?? null);
      (ok ? held : skipped).push(athleteId);
    }
    // $4 an athlete exactly: a parked seat comes off the bill now, not at the next join.
    if (held.length) await rebillCoachPlanAfterRosterChange(user.id);
    res.json({ held: held.length, skipped: skipped.length, skippedAthleteIds: skipped });
  });

  /** Bring a cohort back. The counterpart of the above, and the one a coach runs in August. */
  app.post("/api/coach/roster/unhold", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = z
      .object({ athleteIds: z.array(z.number().int().positive()).min(1).max(500) })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid request" });
    }
    const broughtBack: number[] = [];
    const skipped: number[] = [];
    for (const athleteId of parsed.data.athleteIds) {
      const ok = await storage.unholdAthlete(user.id, athleteId);
      (ok ? broughtBack : skipped).push(athleteId);
    }
    if (broughtBack.length) await rebillCoachPlanAfterRosterChange(user.id);
    res.json({
      broughtBack: broughtBack.length,
      skipped: skipped.length,
      skippedAthleteIds: skipped,
    });
  });

  app.get("/api/coach/roster/:athleteId", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    // A literal route added under /api/coach/roster/ without noticing this
    // wildcard sits here is the hazard this route used to re-check its own id
    // for. That is now covered in two places that cannot be forgotten: the
    // app.param guard answers 404 for a non-numeric segment, and a test in
    // numeric-route-params.test.ts fails if such a literal is ever declared
    // after the wildcard rather than before it.
    const athleteId = Number(req.params.athleteId);
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(404).json({ message: "Athlete not found" });
    res.json(athlete);
  });

  // Clips this athlete uploaded that never reached a set (see unattachedVideoUploads). The
  // coach cannot link them -- only the athlete knows which set a clip was -- but a coach who
  // sees "3 sets, no video" on a day the athlete says they filmed needs to know the footage
  // exists. Scoped through getRosterAthleteForCoach like every other per-athlete coach route.
  app.get("/api/coach/roster/:athleteId/unattached-videos", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(404).json({ message: "Athlete not found" });
    res.json(await storage.listUnattachedVideoUploads(athleteId));
  });

  // ---------- The coach's reference library (Phase 4) ----------

  app.get("/api/coach/reference-clips", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    res.json(await storage.listReferenceClips(user.id));
  });

  app.post(
    "/api/coach/reference-clips",
    requireRole("coach"),
    uploadReferenceClip.single("video"),
    async (req, res) => {
      const user = currentUser(req);
      if (!req.file) return res.status(400).json({ message: "No video uploaded" });
      const url = `/uploads/reference-clips/${req.file.filename}`;
      const parsed = createReferenceClipSchema.safeParse(req.body);
      if (!parsed.success) {
        await deleteUploadedFile(url).catch(() => {});
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const row = await storage.createReferenceClip({
        coachId: user.id,
        ...parsed.data,
        videoUrl: url,
        source: "uploaded",
      });
      res.status(201).json(row);
    },
  );

  // "Save as reference" from a roster athlete's clip. THE FILE IS COPIED, and that is the whole
  // point of the route: a library entry pointing at the athlete's file would break when their
  // retention cap purged it, or would keep their footage alive after they asked for it to go.
  app.post("/api/coach/reference-clips/from-athlete", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = saveClipAsReferenceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    // The athlete has to be one this coach may actually see -- the same resolver the clip list
    // uses, so per-team narrowing applies here too.
    const athlete = await storage.getRosterAthleteForCoach(user.id, parsed.data.athleteId);
    if (!athlete) return res.status(404).json({ message: "Athlete not found" });
    // ...and the clip has to be THAT athlete's upload. The athlete was checked and the path was
    // not, so any /uploads path the coach knew -- another athlete's clip, a waiver PDF -- could be
    // copied into the reference library and handed back signed (2026-10-24 audit).
    const sourcePath = parsed.data.videoUrl.split("?")[0];
    if (!(await storage.clipBelongsToAthlete(sourcePath, parsed.data.athleteId))) {
      return res.status(403).json({ message: "That clip isn't this athlete's." });
    }

    const copied = await copyUploadedFile(sourcePath, "reference-clips");
    if (!copied) return res.status(404).json({ message: "Clip not found" });

    const row = await storage.createReferenceClip({
      coachId: user.id,
      title: parsed.data.title,
      movement: parsed.data.movement,
      notes: parsed.data.notes,
      videoUrl: copied,
      source: "from_athlete",
      sourceAthleteId: parsed.data.athleteId,
    });
    res.status(201).json(row);
  });

  app.delete("/api/coach/reference-clips/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const url = await storage.deleteReferenceClip(user.id, Number(req.params.id));
    if (!url) return res.status(404).json({ message: "Reference not found" });
    // Safe to delete outright: the copy is the coach's and nothing else points at it.
    await deleteUploadedFile(url).catch(() => {});
    res.json({ ok: true });
  });

  // ---------- Saved video reviews (Phase 2 of docs/video-review-plan.md) ----------
  //
  // A review is the clip reference(s) plus a timed event log; playback re-renders it. Nothing
  // here uploads or transcodes anything, which is why a review costs kilobytes.
  //
  // THREE READERS, THREE ROUTES, on purpose. The coach sees their own work including unshared
  // drafts; the athlete sees only what was shared with them; the guardian sees exactly what
  // their athlete sees. One route with a role branch is how a half-written review reaches the
  // person it is about.

  app.post("/api/coach/video-reviews", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = createVideoReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const review = await storage.createVideoReview(user.id, parsed.data);
    // Null means the named athlete is not one this coach may see -- 404 rather than 403, same
    // as every other per-athlete coach route, because confirming the id exists is a disclosure.
    if (!review) return res.status(404).json({ message: "Athlete not found" });
    res.status(201).json(review);
  });

  app.get("/api/coach/video-reviews", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const asked = req.query.athleteId ? Number(req.query.athleteId) : null;
    if (asked != null && !Number.isInteger(asked)) return res.status(400).json({ message: "That athlete id isn't a number." });
    res.json(await storage.listVideoReviewsForCoach(user.id, asked));
  });

  app.get("/api/coach/video-reviews/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const review = await storage.getVideoReviewForCoach(user.id, Number(req.params.id));
    if (!review) return res.status(404).json({ message: "Review not found" });
    res.json(review);
  });

  app.patch("/api/coach/video-reviews/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updateVideoReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const review = await storage.updateVideoReview(user.id, Number(req.params.id), parsed.data);
    if (!review) return res.status(404).json({ message: "Review not found" });
    res.json(review);
  });

  // The whole timeline, rewritten. The editor holds the log in memory and saves it whole, which
  // is what makes undo free on the client and keeps the server from having to reason about
  // event ordering at all.
  app.put("/api/coach/video-reviews/:id/events", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = replaceVideoReviewEventsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const events = await storage.replaceVideoReviewEvents(
      user.id,
      Number(req.params.id),
      parsed.data.events.map((e) => ({
        t: e.t,
        kind: e.payload.kind,
        payload: e.payload,
        side: e.side,
        holdSeconds: e.holdSeconds ?? null,
      })),
    );
    if (!events) return res.status(404).json({ message: "Review not found" });
    res.json(events);
  });

  // The voice-over. Owner-only, and the previous take is deleted rather than orphaned: a coach
  // unhappy with their first attempt re-records, and every discarded take would otherwise sit
  // on the persistent disk forever.
  app.post(
    "/api/coach/video-reviews/:id/audio",
    requireRole("coach"),
    uploadReviewAudio.single("audio"),
    async (req, res) => {
      const user = currentUser(req);
      if (!req.file) return res.status(400).json({ message: "No audio uploaded" });
      const url = `/uploads/reviews/${req.file.filename}`;
      const startAt = Number(req.body?.startAt ?? 0);
      const result = await storage.setVideoReviewVoiceOver(
        user.id,
        Number(req.params.id),
        url,
        Number.isFinite(startAt) ? startAt : 0,
      );
      if (!result) {
        // Not this coach's review. The file has already been written, so it is removed rather
        // than left as an unreferenced blob somebody uploaded against somebody else's id.
        await deleteUploadedFile(url).catch(() => {});
        return res.status(404).json({ message: "Review not found" });
      }
      if (result.previousUrl && result.previousUrl !== url) {
        await deleteUploadedFile(result.previousUrl).catch(() => {});
      }
      res.status(201).json({ voiceOverUrl: url });
    },
  );

  // From a saved review straight to the athlete's next session (Phase 4b). The drill is a
  // per-athlete corrective, never an edit to the shared program day -- see
  // addCorrectiveFromReview for why the plan's programExercises route would have prescribed one
  // athlete's drill to the whole squad.
  app.post("/api/coach/video-reviews/:id/corrective", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      exerciseId: z.number().int().positive(),
      sets: z.number().int().min(1).max(20).optional(),
      reps: z.string().trim().min(1).max(40).optional(),
      notes: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const result = await storage.addCorrectiveFromReview(user.id, Number(req.params.id), parsed.data);
    if (!result.ok) {
      if (result.reason === "no_upcoming_day") {
        return res
          .status(409)
          .json({ message: "This athlete has no upcoming training day to add it to." });
      }
      if (result.reason === "no_athlete") {
        return res.status(409).json({ message: "This review is not about an athlete." });
      }
      return res.status(404).json({ message: "Review not found" });
    }
    res.status(201).json(result);
  });

  // ---------- Burned-in export (Phase 5 of docs/video-review-plan.md) ----------
  //
  // The rest of a review is data on purpose. This is the exception, for the one thing data
  // cannot do: leave the platform. A file somebody can send to a parent, a recruiter or a
  // physio has to carry its own drawings -- and a copy of a named person's footage outlives
  // every permission Forge enforces, which is why the link expires, the row is an audit
  // record, and a minor's export needs the coach to confirm what covers it.

  app.post(
    "/api/coach/video-reviews/:id/export",
    requireRole("coach"),
    uploadReviewExport.single("video"),
    async (req, res) => {
      const user = currentUser(req);
      const url = req.file ? `/uploads/reviews/${req.file.filename}` : null;
      const cleanUp = async () => {
        if (url) await deleteUploadedFile(url).catch(() => {});
      };
      if (!url) return res.status(400).json({ message: "No video uploaded" });

      const review = await storage.getVideoReviewForCoach(user.id, Number(req.params.id));
      if (!review || review.authorId !== user.id) {
        // The file is already on disk, so it goes rather than sitting there as an
        // unreferenced blob uploaded against somebody else's id. Author-only: exporting is
        // publishing, and publishing somebody else's work is not a coach's to do.
        await cleanUp();
        return res.status(404).json({ message: "Review not found" });
      }

      // A MINOR'S EXPORT needs the coach to say, in this request, that guardian consent covers
      // it. Not a checkbox the client can forget: the server refuses without it, because the
      // confirmation is the record.
      let minorAtExport = false;
      if (review.athleteId != null) {
        const athlete = await storage.getUser(review.athleteId);
        const dob = athlete?.dateOfBirth ?? null;
        // Unknown date of birth is treated as a minor, the same way the rest of the guardian
        // gate does: the fail-open version of this question is the one that goes wrong.
        minorAtExport = dob ? ageFromDateOfBirth(dob) < 18 : true;
        if (minorAtExport && req.body?.guardianConsentConfirmed !== "true") {
          await cleanUp();
          return res.status(409).json({
            message:
              "This athlete is a minor. Confirm that the guardian consent on file covers " +
              "sharing this video before exporting.",
          });
        }
      }

      const { row, token } = await storage.recordVideoReviewExport({
        reviewId: review.id,
        exportedBy: user.id,
        athleteId: review.athleteId,
        videoUrl: url,
        minorAtExport,
      });
      res.status(201).json({
        id: row.id,
        expiresAt: row.expiresAt,
        minorAtExport,
        // Returned ONCE. Only the hash is stored, so this is the only moment the link exists.
        shareUrl: `/api/review-exports/${token}`,
      });
    },
  );

  app.get("/api/coach/video-reviews/:id/exports", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const review = await storage.getVideoReviewForCoach(user.id, Number(req.params.id));
    if (!review) return res.status(404).json({ message: "Review not found" });
    res.json(await storage.listVideoReviewExports(review.id));
  });

  app.post("/api/coach/review-exports/:id/revoke", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const ok = await storage.revokeVideoReviewExport(user.id, Number(req.params.id));
    if (!ok) return res.status(404).json({ message: "Export not found" });
    res.json({ ok: true });
  });

  // THE SHARE LINK. Deliberately unauthenticated -- the token is the credential, which is the
  // whole point of a link somebody can send to a parent who has no Forge account. It streams
  // the file rather than redirecting to the stored path, so the underlying file stays behind
  // the signed-URL gate and cannot be fetched directly once this token expires or is revoked.
  app.get("/api/review-exports/:token", exportShareLimiter, async (req, res) => {
    const row = await storage.resolveVideoReviewExport(String(req.params.token));
    // Wrong, expired and revoked all answer the same way. "This link has expired" tells a
    // stranger the review exists, which is the thing the expiry was protecting.
    if (!row) return res.status(404).json({ message: "This link is no longer available." });
    // The path is derived through uploadedFileDiskPath, which applies the same containment
    // check every other file helper does -- the url is ours (multer wrote the name) but the
    // guard is what makes that true rather than assumed.
    const filePath = uploadedFileDiskPath(row.videoUrl);
    if (!filePath) return res.status(404).json({ message: "This link is no longer available." });
    // sendFile's own callback rather than an existsSync first: the sync stat blocks the event
    // loop on every request, and it is a race anyway -- the retention sweep can take the file
    // between the check and the send.
    res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ message: "This link is no longer available." });
      }
    });
  });

  // ---------- Athlete self-review (Phase 4b of docs/video-review-plan.md) ----------
  //
  // The same editor, the other direction. Not gated by cameraAccessFor: that gate is about
  // RECORDING, and thinking about footage somebody already has is not something to withhold
  // (CLAUDE.md, "Watching a clip you already recorded is never gated").

  app.post("/api/athlete/self-reviews", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    // athleteId is not read from the body at all: a self-review is about its author, and a
    // field that could name somebody else is one a client could set.
    const parsed = createVideoReviewSchema.omit({ athleteId: true }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    res.status(201).json(await storage.createSelfReview(user.id, parsed.data));
  });

  app.get("/api/athlete/self-reviews", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    res.json(await storage.listSelfReviewsForAthlete(user.id));
  });

  app.get("/api/athlete/self-reviews/:id", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const review = await storage.getSelfReviewForAthlete(user.id, Number(req.params.id));
    if (!review) return res.status(404).json({ message: "Review not found" });
    res.json(review);
  });

  app.patch("/api/athlete/self-reviews/:id", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      title: z.string().min(1).max(200).optional(),
      syncL: z.number().optional(),
      syncR: z.number().optional(),
      mode: z.enum(["split", "overlay"]).optional(),
      /** true sends it to their coach, false takes it back. */
      sentToCoach: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const row = await storage.updateSelfReview(user.id, Number(req.params.id), parsed.data);
    if (!row) return res.status(404).json({ message: "Review not found" });
    if (row === "no_coach") {
      return res.status(409).json({ message: "You don't have a coach to send this to. It is saved as your own review." });
    }
    res.json(row);
  });

  app.put("/api/athlete/self-reviews/:id/events", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const parsed = replaceVideoReviewEventsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const events = await storage.replaceSelfReviewEvents(
      user.id,
      Number(req.params.id),
      parsed.data.events.map((e) => ({
        t: e.t,
        kind: e.payload.kind,
        payload: e.payload,
        side: e.side,
        holdSeconds: e.holdSeconds ?? null,
      })),
    );
    if (!events) return res.status(404).json({ message: "Review not found" });
    res.json(events);
  });

  // ---------- The strength profile (2026-09-21) ----------
  //
  // An athlete's own scores, and where they sit among peers their age. The percentile is the
  // only comparison offered: a RANK would identify, and this platform has already learned once
  // what a leaderboard can give away (see leaderboard-teammate-privacy.itest.ts).

  // The athlete narrows their own comparison: all athletes their age by default, then their
  // own gender, then their own sport. Every narrowed view still has to clear the same cohort
  // floor, so a filter can only ever make the number disappear -- never make it describe a
  // group too small to be a distribution.
  const cohortQuerySchema = z.object({
    gender: z.coerce.boolean().optional().default(false),
    sport: z.coerce.boolean().optional().default(false),
  });

  app.get("/api/athlete/strength-profile", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const parsed = cohortQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const profile = await storage.getStrengthPercentilesForAthlete(user.id, parsed.data);
    if (!profile) return res.status(404).json({ message: "No profile" });
    res.json(profile);
  });

  // One set just logged, against everybody the same age on the same lift. The small line on
  // the workout screen; open to every role that trains. See getSetComparisonForUser.
  const setComparisonQuerySchema = z.object({
    exerciseId: z.coerce.number().int().positive(),
    weight: z.coerce.number().positive().max(2500),
    unit: z.enum(["lbs", "kg"]).default("lbs"),
    reps: z.coerce.number().int().positive().max(100),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  });
  // The depth note: the last session's range of motion on this exercise, the caller's own sets.
  app.get("/api/athlete/previous-range-of-motion", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const exerciseId = Number(req.query.exerciseId);
    const date = String(req.query.date ?? "");
    if (!Number.isInteger(exerciseId) || exerciseId <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ message: "exerciseId and a YYYY-MM-DD date are required" });
    }
    res.json({ previous: await storage.getPreviousRangeOfMotion(user.id, exerciseId, date) });
  });

  app.get("/api/athlete/set-comparison", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const parsed = setComparisonQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const { exerciseId, weight, unit, reps, date } = parsed.data;
    res.json(
      await storage.getSetComparisonForUser(user.id, {
        exerciseId,
        weightLbs: unit === "kg" ? weight * 2.20462 : weight,
        reps,
        date,
      }),
    );
  });

  // The coach's read of one of their athletes, through the same resolver every other
  // per-athlete coach route uses, so per-team narrowing applies here too.
  app.get("/api/coach/roster/:athleteId/strength-profile", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(404).json({ message: "Athlete not found" });
    const parsed = cohortQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    res.json(await storage.getStrengthPercentilesForAthlete(athleteId, parsed.data));
  });

  // Tapping a muscle on the body map asks "what did I actually lift for this?". Same
  // Forge-official-only population as the score above it -- see
  // getMuscleGroupHistoryForAthlete for why the two cannot differ.
  const muscleHistoryQuerySchema = z.object({
    group: z.string().min(1),
    // An inclusive floor, not a rolling window count: "since 1 Sep" survives a page reload and
    // a timezone, where "last 90 days" quietly means something different tomorrow.
    since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  });

  app.get("/api/athlete/muscle-history", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const parsed = muscleHistoryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "group query param required" });
    }
    res.json(
      await storage.getMuscleGroupHistoryForAthlete(user.id, parsed.data.group, {
        sinceDate: parsed.data.since,
      }),
    );
  });

  app.get("/api/coach/roster/:athleteId/muscle-history", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(404).json({ message: "Athlete not found" });
    const parsed = muscleHistoryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "group query param required" });
    }
    res.json(
      await storage.getMuscleGroupHistoryForAthlete(athleteId, parsed.data.group, {
        sinceDate: parsed.data.since,
      }),
    );
  });

  // ---------- The cue library (Phase 4b of docs/video-review-plan.md) ----------
  //
  // A cue dropped onto a timeline becomes an ordinary `cue` event carrying a COPY of its text.
  // Nothing here rewrites an existing review, on purpose: the library is a source of new
  // events, never the storage for old ones.

  app.get("/api/coach/cues", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    res.json(await storage.listCoachCues(user.id));
  });

  app.post("/api/coach/cues", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = createCoachCueSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    res.status(201).json(await storage.createCoachCue({ coachId: user.id, ...parsed.data }));
  });

  app.patch("/api/coach/cues/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updateCoachCueSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const row = await storage.updateCoachCue(user.id, Number(req.params.id), parsed.data);
    if (!row) return res.status(404).json({ message: "Cue not found" });
    res.json(row);
  });

  app.delete("/api/coach/cues/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const result = await storage.deleteCoachCue(user.id, Number(req.params.id));
    if (!result) return res.status(404).json({ message: "Cue not found" });
    if (result.audioUrl) await deleteUploadedFile(result.audioUrl).catch(() => {});
    res.json({ ok: true });
  });

  // A short recorded cue. Same storage and the same re-record cleanup as a review's voice-over.
  app.post(
    "/api/coach/cues/:id/audio",
    requireRole("coach"),
    uploadReviewAudio.single("audio"),
    async (req, res) => {
      const user = currentUser(req);
      if (!req.file) return res.status(400).json({ message: "No audio uploaded" });
      const url = `/uploads/reviews/${req.file.filename}`;
      const result = await storage.setCoachCueAudio(user.id, Number(req.params.id), url);
      if (!result) {
        // Written before the owner check could run, so it is removed rather than left as an
        // unreferenced blob uploaded against somebody else's id.
        await deleteUploadedFile(url).catch(() => {});
        return res.status(404).json({ message: "Cue not found" });
      }
      if (result.previousUrl && result.previousUrl !== url) {
        await deleteUploadedFile(result.previousUrl).catch(() => {});
      }
      res.status(201).json({ audioUrl: url });
    },
  );

  // ---------- The review queue (Phase 4b of docs/video-review-plan.md) ----------

  // Open asks, oldest first, and a count for the nav badge. Both scope through the roster, so
  // the badge can never count something the coach cannot open.
  app.get("/api/coach/video-review-requests", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    res.json(await storage.listVideoReviewRequestsForCoach(user.id));
  });

  app.get("/api/coach/video-review-requests/count", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    res.json({ open: await storage.countOpenVideoReviewRequestsForCoach(user.id) });
  });

  // "Ask my coach to check this." The set has to be the caller's own and has to have a clip;
  // both refusals read the same, because a distinct answer for "not yours" would tell an
  // athlete whether a set id belongs to somebody else.
  app.post("/api/athlete/video-review-requests", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = createVideoReviewRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const result = await storage.requestVideoReview(user.id, parsed.data.setId, parsed.data.note);
    if (!result.ok) {
      if (result.reason === "no_coach") {
        return res.status(409).json({ message: "You do not have a coach to ask." });
      }
      return res.status(404).json({ message: "Clip not found" });
    }
    // 200 rather than 201 for a repeat ask: tapping again means "yes, please", and the athlete
    // should see the ask they already have rather than an error about having made it.
    res.status(result.alreadyOpen ? 200 : 201).json(result.request);
  });

  app.get("/api/athlete/video-review-requests", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    res.json(await storage.listVideoReviewRequestsForAthlete(user.id));
  });

  // Withdrawing an ask resolves it rather than deleting it: the coach may already have started
  // on it, and a row that vanishes from under them is confusing in a way a closed one is not.
  app.delete("/api/athlete/video-review-requests/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const ok = await storage.cancelVideoReviewRequest(user.id, Number(req.params.id));
    if (!ok) return res.status(404).json({ message: "Request not found" });
    res.json({ ok: true });
  });

  app.get("/api/athlete/video-reviews", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    res.json(await storage.listVideoReviewsForAthlete(user.id));
  });

  app.get("/api/athlete/video-reviews/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const review = await storage.getVideoReviewForAthlete(user.id, Number(req.params.id));
    // An unshared review is not "forbidden", it does not exist as far as the athlete is
    // concerned -- a 403 would tell them their coach is drafting something about them.
    if (!review) return res.status(404).json({ message: "Review not found" });
    res.json(review);
  });

  // requireGuardianAccess, not the guardian ROLE (2026-12-23): a parent who has their own coach or
  // Free Agent account holds the guardian link on that account, and the emailed "your child's
  // review" link was refused to exactly them. The link check below is what scopes the read.
  // getAthleteForGuardianScoped is called HERE rather than only inside the storage function,
  // even though the storage function checks it too. cross-tenant-scoping.test.ts reads this file
  // and requires the link check to be visible in the route -- which is right: a reader auditing
  // the guardian surface should see the scope without tracing into a 27,000-line module, and a
  // future refactor that swaps the storage call must not be able to drop the check silently.
  app.get(
    "/api/guardian/athletes/:athleteId/video-reviews",
    requireGuardianAccess,
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const athlete = await storage.getAthleteForGuardianScoped(user.id, athleteId);
      if (!athlete) return res.status(404).json({ message: "Athlete not found" });
      res.json(await storage.listVideoReviewsForAthlete(athleteId));
    },
  );

  app.get(
    "/api/guardian/athletes/:athleteId/video-reviews/:id",
    requireGuardianAccess,
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const athlete = await storage.getAthleteForGuardianScoped(user.id, athleteId);
      if (!athlete) return res.status(404).json({ message: "Athlete not found" });
      // The athlete's own read, reused whole: a guardian sees exactly what their athlete sees,
      // which means the sharedWithAthleteAt gate applies to them identically.
      const review = await storage.getVideoReviewForAthlete(athleteId, Number(req.params.id));
      if (!review) return res.status(404).json({ message: "Review not found" });
      res.json(review);
    },
  );

  // ---------- Clip lists for the compare tool (see shared/video-clips.ts) ----------
  //
  // A coach picks any roster athlete's clip for either side of a comparison. Scoped through
  // getRosterAthleteForCoach like every other per-athlete coach route, which is also what makes
  // it per-team narrowed. An admin has no route here at all: an admin never gets a clip URL
  // for somebody else's athlete, and the only clips an admin can list are their own
  // (/api/athlete/clips below, which scopes by the caller's id).
  app.get("/api/coach/roster/:athleteId/clips", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(404).json({ message: "Athlete not found" });
    const movement = typeof req.query.movement === "string" ? req.query.movement : null;
    res.json(await storage.getClipsForAthlete(athleteId, movement));
  });

  // "Compare to N weeks ago" -- the same athlete's last clip of the same movement.
  app.get("/api/coach/roster/:athleteId/clips/prior", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(404).json({ message: "Athlete not found" });
    const exercise = String(req.query.exercise ?? "").trim();
    const before = String(req.query.before ?? "").trim();
    if (!exercise || !before) {
      return res.status(400).json({ message: "exercise and before are required" });
    }
    const days = req.query.minDays ? Number(req.query.minDays) : undefined;
    const clip = await storage.getPriorClipForAthlete(athleteId, exercise, before, days);
    // 200 with null, not 404: "this athlete has no earlier clip of this lift" is an ordinary
    // answer the UI renders as a hidden button, not an error worth a retry.
    res.json(clip);
  });

  // The saved skeleton for one chosen set clip. Fetched per clip, never with the list.
  app.get("/api/coach/roster/:athleteId/clips/:setId/frames", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(404).json({ message: "Athlete not found" });
    const frames = await storage.getSetClipFramesForAthlete(athleteId, Number(req.params.setId));
    if (!frames) return res.status(404).json({ message: "Clip not found" });
    res.json(frames);
  });

  app.patch("/api/coach/roster/:athleteId/profile", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const existing = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!existing) return res.status(404).json({ message: "Athlete not found" });
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateUserProfile(athleteId, parsed.data);
    // toPublicUser, not a hand-rolled strip. This route used to destructure
    // passwordHash off and return everything else, which meant a coach editing
    // an athlete's position got back that athlete's mfaSecret and
    // mfaBackupCodeHashes -- the TOTP seed and the hashed recovery codes.
    // toPublicUser's own comment says those "never belong on the client past
    // the one-time setup/confirm response", and this was the one place in the
    // app not going through it.
    //
    // Latent rather than live today: MFA setup is coach/admin-only, so an
    // athlete's secret is always null. That is a fact about who can currently
    // enrol, not a property of this route -- open MFA to athletes and it
    // becomes a real credential leak with no code change here. A coach is not
    // entitled to an athlete's second factor under any configuration.
    // THE ONE ROUTE THAT MUST STAY FLAG-FREE, and the reason is not performance.
    //
    // `updated` here is the ATHLETE's row, not the caller's: this is a coach editing someone on
    // their roster. The flags toPublicUserWithSections attaches are all "what YOU must do next"
    // -- biometricReleaseRequired, assumptionOfRiskRequired, needsTermsAcceptance,
    // guardianLinkRequired -- so on a third party's row they are meaningless to the reader and a
    // leak of that athlete's consent state to their coach. The sibling six routes on this file
    // return the caller's own identity and carry the flags for exactly the inverse reason.
    //
    // The response body is also discarded: athlete-profile-dialog.tsx's onSuccess takes no
    // argument and only invalidates roster keys. Nothing seeds an auth cache from it.
    res.json(toPublicUser(updated));
  });

  app.delete("/api/coach/roster/:athleteId", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const removed = await storage.removeAthleteFromCoach(user.id, athleteId);
    if (!removed) return res.status(404).json({ message: "Athlete not found" });
    await rebillCoachPlanAfterRosterChange(user.id);
    res.status(204).end();
  });

  /** Park one seat. The single-athlete sibling of the bulk route above, and the one the athlete
   *  detail page uses -- beside the removal, which is the other thing a coach can do with an
   *  athlete who has stopped training and is the right one when they are not coming back. */
  app.post("/api/coach/roster/:athleteId/hold", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const parsed = z
      .object({
        heldUntil: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
          .nullable()
          .optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid request" });
    }
    const ok = await storage.holdAthlete(user.id, athleteId, parsed.data.heldUntil ?? null);
    if (!ok) return res.status(404).json({ message: "Athlete not found" });
    await rebillCoachPlanAfterRosterChange(user.id);
    res.status(204).end();
  });

  /** Bring one seat back. 404 when there was nothing parked to bring back, which keeps a stale
   *  tab from reporting a return that did not happen. */
  app.post("/api/coach/roster/:athleteId/unhold", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const ok = await storage.unholdAthlete(user.id, athleteId);
    if (!ok) return res.status(404).json({ message: "Athlete not on hold" });
    await rebillCoachPlanAfterRosterChange(user.id);
    res.status(204).end();
  });

  // Coach's own fast-access pin, toggled from the athlete-detail page --
  // flips on/off in one call rather than needing separate pin/unpin routes.
  // Pinned to THIS coach's own account (see storage.togglePinnedAthlete),
  // not the whole staff, so it rides along on their own /api/auth/me
  // response the same way hiddenSections/personalAccentColor already do.
  app.patch("/api/coach/roster/:athleteId/pin", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const result = await storage.togglePinnedAthlete(user.id, athleteId);
    if (!result.ok) {
      if (result.reason === "not_on_roster") {
        return res.status(404).json({ message: "Athlete not found" });
      }
      return res.status(400).json({
        message: `You can only pin up to ${MAX_PINNED_ATHLETES} athletes, unpin one first.`,
      });
    }
    res.json({ pinned: result.pinned, pinnedAthleteIds: result.pinnedAthleteIds });
  });

  // Files one roster athlete under (or back out of) one of the coach's own
  // roster groups above -- see setAthleteGroup's own comment in storage.ts.
  // Validated here (not just left to the soft reference) so a fresh
  // assignment can't silently point at a nonexistent group id; a group
  // that's since been deleted out from under an *existing* assignment is a
  // separate, deliberately-unenforced case -- see coachAthletes.groupId's
  // comment in shared/schema.ts.
  app.patch("/api/coach/roster/:athleteId/group", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const parsed = setAthleteGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    if (parsed.data.groupId !== null) {
      const groups = resolveRosterGroups(await storage.getRosterGroupsForCoach(user.id));
      if (!groups.some((g) => g.id === parsed.data.groupId)) {
        return res.status(400).json({ message: "That group no longer exists" });
      }
    }
    const updated = await storage.setAthleteGroup(user.id, athleteId, parsed.data.groupId);
    if (!updated) return res.status(404).json({ message: "Athlete not found" });
    res.json(updated);
  });

  app.patch(
    "/api/coach/roster/:athleteId/health-status",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const parsed = updateHealthStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const updated = await storage.updateAthleteHealthStatus(
        user.id,
        athleteId,
        parsed.data.healthStatus,
      );
      if (!updated) return res.status(404).json({ message: "Athlete not found" });
      res.json(updated);
    },
  );

  // Search the ingested passages. Domain-scoped, so the same store serves
  // every assistant without any of them seeing the others' material by
  // accident -- see knowledge-retrieval.ts for why this is full-text search
  // rather than embeddings.
  app.post("/api/admin/knowledge-search", requireRole("admin"), async (req, res) => {
    const parsed = z
      .object({
        query: z.string().trim().min(1).max(300),
        domains: z.array(z.string().trim().min(1)).min(1).max(10),
        limit: z.number().int().min(1).max(50).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    res.json(await searchKnowledgePassages(parsed.data));
  });

  // On demand rather than automatic on upload -- checking every passage in a
  // 400-page book against its neighbours is a couple of thousand model calls,
  // and that belongs behind a button with a known cost rather than hidden in
  // an upload.
  /**
   * Starts a contradiction sweep over a source.
   *
   * Returns immediately and runs in the background, for the same reason the
   * ingest does: this is one model call per passage that has a close
   * neighbour, so on a 2,900-passage textbook it is hundreds of calls and
   * several minutes. Held open as a single request it would time out at a
   * proxy and the admin would see a failure for work that was actually
   * running.
   */
  app.post("/api/admin/knowledge-sources/:id/detect-conflicts", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);

    const source = await storage.getKnowledgeSource(id);
    if (!source) {
      // A source that is genuinely gone -- almost always a row the screen
      // still shows after a replace or a delete. Says so, rather than the
      // bare "Source not found" that reads like a server fault.
      return res.status(404).json({
        message: "That source no longer exists. The list has been refreshed.",
        gone: true,
      });
    }

    res.status(202).json({ ok: true, started: true });

    void (async () => {
      try {
        await storage.setKnowledgeProgress(id, 0, null, "Checking for contradictions...");
        const result = await storage.detectKnowledgeConflicts(id);
        await storage.setKnowledgeProgress(
          id,
          null,
          null,
          result.skipped
            ? result.skipped
            : `Checked ${result.checked} passage(s); found ${result.found} contradiction(s).`,
        );
      } catch (err) {
        recordSystemFailure("ai", "Conflict detection failed", { detail: err });
        await storage.setKnowledgeProgress(id, null, null, "The contradiction check failed.");
      }
    })();
  });

  app.get("/api/admin/knowledge-conflicts", requireRole("admin"), async (req, res) => {
    const status = req.query.status === "all" ? "all" : "open";
    res.json(await storage.listKnowledgeConflicts(status));
  });

  // The admin's ruling. "scoped" is the one that matters: both passages stay
  // and the conditions say when the newer one wins.
  app.post("/api/admin/knowledge-conflicts/:id/resolve", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const parsed = z
      .object({
        status: z.enum(["prefer_new", "prefer_existing", "scoped", "dismissed"]),
        reason: z.string().trim().max(1000).optional(),
        scope: z.record(z.string(), z.array(z.string().trim().min(1)).max(20)).optional(),
      })
      .superRefine((v, ctx) => {
        // A scoped ruling with no conditions is just "prefer new" wearing a
        // different label, and would apply everywhere rather than where the
        // admin meant.
        if (v.status === "scoped" && (!v.scope || Object.keys(v.scope).length === 0)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "A scoped resolution needs at least one condition, e.g. sports: Baseball.",
          });
        }
        if (v.status === "scoped" && !v.reason?.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Say why, in your own words, it is recorded with the ruling.",
          });
        }
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });

    const row = await storage.resolveKnowledgeConflict({
      id,
      adminId: req.user!.id,
      status: parsed.data.status,
      reason: parsed.data.reason ?? null,
      scope: parsed.data.scope ?? null,
    });
    if (!row) return res.status(404).json({ message: "Conflict not found" });
    res.json(row);
  });

  // ---------------- Admin: knowledge source uploads ----------------
  // A PDF an admin uploads to teach the AI. Extraction is local: nothing
  // here reaches the network, which is what keeps an uploaded book in house.
  //
  // 60MB because a scanned textbook is genuinely that big, and this is the
  // one upload where the file is a book rather than a phone video. It is a
  // multipart upload, not JSON: base64 in a body would inflate the same file
  // by a third and push it past the 25mb express.json limit.
  const knowledgeUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 60 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype !== "application/pdf") {
        return cb(new Error("Upload a PDF."));
      }
      cb(null, true);
    },
  });

  // multer rejections carry no status, and the global error handler rewrites
  // anything that is not a 4xx into "Something went wrong on our end. Please try
  // again." -- so a 70MB book and a .docx both came back as a server error the
  // admin could do nothing about. This turns both into the 400 they are, with
  // the actual reason.
  const knowledgeUploadSingle: express.RequestHandler = (req, res, next) => {
    knowledgeUpload.single("file")(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        return res.status(400).json({
          message:
            err.code === "LIMIT_FILE_SIZE"
              ? "That PDF is over 60MB. Split it, or re-export it at a lower scan resolution."
              : `Could not read that upload (${err.code}).`,
        });
      }
      if (err instanceof Error && err.message === "Upload a PDF.") {
        return res.status(400).json({ message: "Upload a PDF." });
      }
      next(err);
    });
  };

  app.post(
    "/api/admin/knowledge-sources",
    requireRole("admin"),
    knowledgeUploadSingle,
    async (req, res) => {
      if (!req.file) return res.status(400).json({ message: "A PDF file is required." });
      const parsed = z
        .object({
          title: z.string().trim().min(1).max(200),
          citation: z.string().trim().max(300).optional(),
          licenceNote: z.string().trim().max(500).optional(),
          // Multipart sends everything as text, so "true" rather than a
          // boolean.
          replace: z.string().optional().transform((v) => v === "true"),
          domains: z.string().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const domains = (parsed.data.domains ?? "")
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean);
      if (domains.length === 0) {
        return res.status(400).json({ message: "Choose at least one area this source applies to." });
      }

      // Hashed and checked before extraction: re-uploading the same book
      // would double every passage AND manufacture a contradiction between
      // the document and itself.
      //
      // Refusing outright was the wrong end of that. The reason somebody
      // uploads the same book twice is almost always that the first ingest
      // produced something wrong -- a bad range, the wrong areas ticked, a
      // run that died partway -- and telling them "already ingested" leaves
      // them stuck with the bad copy and no obvious way out. `replace` is
      // the way out: the old source and every passage from it go, then this
      // one is ingested fresh.
      //
      // Still opt-in rather than the default. Replacing silently would make
      // a mistyped re-upload destroy a good ingest with no warning.
      const fileHash = hashBytes(req.file.buffer);
      const existing = await storage.getKnowledgeSourceByHash(fileHash);
      if (existing && !parsed.data.replace) {
        return res.status(409).json({
          message: `That exact file is already ingested as "${existing.title}".`,
          existingId: existing.id,
          existingTitle: existing.title,
          // The client turns this into a "Replace it" button, so the way out
          // is one tap from the refusal rather than something to go and find.
          canReplace: true,
        });
      }
      if (existing && parsed.data.replace) {
        await storage.deleteKnowledgeSource(existing.id);
      }

      // Written before anything is read out of it -- a rejected upload has
      // already been turned away above, so from here the bytes are worth
      // keeping whatever extraction makes of them.
      await fs.promises.mkdir(KNOWLEDGE_SOURCES_DIR, { recursive: true });
      const filename = `${crypto.randomUUID()}.pdf`;
      await fs.promises.writeFile(path.join(KNOWLEDGE_SOURCES_DIR, filename), req.file.buffer);
      const stored = `/uploads/knowledge-sources/${filename}`;

      // EXTRACTION IS NO LONGER INSIDE THIS REQUEST EITHER.
      //
      // Tagging was moved out already, and the upload still failed with
      // "Could not reach the server" on a real textbook, because reading a
      // 700-page PDF is itself a minute or more of work sitting between a
      // 50MB upload and the response. The phone had already spent that long
      // sending the file; anything in front of this process was free to give
      // up before a byte came back, and the client cannot tell a dropped
      // connection from a dead server.
      //
      // So the request now ends as soon as the file is on disk and the row
      // exists. Everything after that -- reading pages, splitting, tagging --
      // reports through the same progress columns the screen already polls.
      const source = await storage.createKnowledgeSource({
        uploadedByUserId: req.user!.id,
        title: parsed.data.title,
        citation: parsed.data.citation ?? null,
        licenceNote: parsed.data.licenceNote ?? null,
        filePath: stored,
        fileHash,
        // Unknown until extraction runs. Zero for a minute is honest; a
        // guess would be a number somebody might act on.
        pageCount: 0,
        domains,
        passages: [],
        initialStatus: "extracting",
      });
      await storage.setKnowledgeProgress(source.id, null, null, "Reading the file...");

      const fileBuffer = req.file.buffer;

      // Not awaited. Every exit writes a terminal status, because a source
      // left at "extracting" forever looks exactly like one still working.
      void (async () => {
        try {
          const extracted = await extractPdf(fileBuffer);
          await storage.setKnowledgeSourcePageCount(source.id, extracted.pageCount);

          // A scan is not a failure. The file is stored and the source
          // exists; the admin starts a transcription pass from the list.
          if (extracted.looksScanned) {
            await storage.setKnowledgeProgress(source.id, null, null);
            await storage.setKnowledgeSourceStatus(
              source.id,
              "needs_vision",
              "No readable text -- the pages are images. Start a transcription pass to have them read.",
            );
            return;
          }

          const split = splitIntoPassages(extracted.pages);
          if (split.length === 0) {
            await storage.setKnowledgeProgress(source.id, null, null);
            await storage.setKnowledgeSourceStatus(
              source.id,
              "failed",
              "Nothing could be ingested.",
            );
            return;
          }

          await storage.setKnowledgeProgress(source.id, 0, split.length, "Starting...");

          // Filed in chunks so a long run appends as it goes rather than
          // holding everything until the end -- the same reason the
          // transcription pass checkpoints. A crash partway leaves the
          // passages already filed, not nothing.
          const CHUNK = 120;
          let filed = 0;
          for (let i = 0; i < split.length; i += CHUNK) {
            const slice = split.slice(i, i + CHUNK);
            const tagged = await tagPassages(slice, domains, (done) => {
              void storage.setKnowledgeProgress(
                source.id,
                filed + done,
                split.length,
                `Filing passages by subject...`,
              );
            });
            filed += await storage.appendKnowledgePassages(source.id, tagged);
            await storage.setKnowledgeProgress(source.id, filed, split.length);
          }

          await storage.setKnowledgeProgress(source.id, null, null);
          await storage.setKnowledgeSourceStatus(
            source.id,
            filed > 0 ? "ready" : "failed",
            filed > 0 ? `${filed} passage(s) ingested.` : "Nothing could be ingested.",
          );

          if (filed > 0) {
            void storage
              .detectKnowledgeConflicts(source.id)
              .catch((err) =>
                recordSystemFailure("ai", "Conflict detection failed after an ingest", {
                  detail: err,
                }),
              );
          }
        } catch (err) {
          recordSystemFailure("storage", "Ingesting an uploaded PDF failed", { detail: err });
          await storage.setKnowledgeProgress(source.id, null, null);
          await storage.setKnowledgeSourceStatus(
            source.id,
            "failed",
            "That PDF could not be read. It may be corrupt or password-protected. " +
              "Delete this source and try again.",
          );
        }
      })();

      res.status(201).json({
        ...source,
        passageCount: 0,
        message:
          "Uploaded. Reading the file and filing it by subject now, progress shows on the " +
          "source below, and you can leave this screen.",
      });
    },
  );

  /**
   * One page of a stored source, as an image, for the page picker.
   *
   * Deliberately the SAME extraction the transcription pass uses. A preview
   * drawn another way could look perfectly readable while the real pass saw
   * nothing on that page, which would make the picker actively misleading --
   * somebody would select forty pages of plates and pay for forty empty
   * transcriptions. If it is blank here, it is blank there.
   */
  app.get(
    "/api/admin/knowledge-sources/:id/page-preview/:pageNumber",
    requireRole("admin"),
    async (req, res) => {
      const id = Number(req.params.id);
      const pageNumber = Number(req.params.pageNumber);
      const source = await storage.getKnowledgeSource(id);
      if (!source?.filePath) return res.status(404).json({ message: "Source not found" });

      const diskPath = path.join(UPLOADS_ROOT, source.filePath.replace(/^\/uploads\//, ""));
      try {
        const bytes = await fs.promises.readFile(diskPath);
        const image = await renderPageForPreview(bytes, pageNumber);
        if (!image) {
          // 204 rather than 404: the page exists, it simply has nothing the
          // transcription pass could read. The picker renders that as an
          // explicit "nothing to read here" tile, which is information.
          return res.status(204).end();
        }
        res.setHeader("Content-Type", image.mediaType);
        // Page images never change for a given source, and a picker scrolling
        // a 400-page book would otherwise re-extract the same pages
        // repeatedly. Private: this is an admin-only document.
        res.setHeader("Cache-Control", "private, max-age=3600");
        res.send(image.data);
      } catch {
        res.status(422).json({ message: "Could not read that page." });
      }
    },
  );

  /**
   * What a transcription pass would cost, before anyone starts one.
   *
   * A 400-page scan is 400 model calls and the first number an admin would
   * otherwise see is a bill. The published rate for the model actually used
   * is applied to a per-page token estimate, and the estimate is deliberately
   * described as an estimate: a page image's token cost depends on its
   * dimensions and the transcription's length on how dense the page is.
   */
  app.get("/api/admin/knowledge-sources/:id/transcribe-estimate", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const source = await storage.getKnowledgeSource(id);
    if (!source) return res.status(404).json({ message: "Source not found" });

    const fromPage = Math.max(1, Number(req.query.fromPage) || 1);
    const toPage = Math.min(source.pageCount ?? 1, Number(req.query.toPage) || source.pageCount || 1);
    const done = source.transcribedThroughPage ?? 0;
    const pages = Math.max(0, toPage - Math.max(fromPage - 1, done));

    // Per page: one downsampled page image plus a short instruction in, one
    // page of transcribed text out. Round numbers on purpose -- a false
    // precision here would be read as a quote.
    //
    // Output raised 1,000 -> 1,300 with the 2026-10-08 move to Haiku 5.5: its
    // tokenizer counts the same text about 30% heavier, and the output here is
    // transcribed text, so the old figure would under-quote the admin on every
    // page. Input is left alone -- it is dominated by the page IMAGE, which is
    // tokenised by pixel area rather than by the text tokenizer.
    const INPUT_TOKENS_PER_PAGE = 2_750;
    const OUTPUT_TOKENS_PER_PAGE = 1_300;
    const estimatedUsd = estimateUsd({
      model: fastModel,
      inputTokens: pages * INPUT_TOKENS_PER_PAGE,
      outputTokens: pages * OUTPUT_TOKENS_PER_PAGE,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });

    res.json({
      pages,
      alreadyDone: done,
      model: fastModel,
      estimatedUsd,
      estimatedInputTokens: pages * INPUT_TOKENS_PER_PAGE,
      estimatedOutputTokens: pages * OUTPUT_TOKENS_PER_PAGE,
    });
  });

  /**
   * Starts a vision transcription pass over a scanned source.
   *
   * Returns immediately and runs in the background. A 400-page book is 400
   * model calls; holding the request open for that would time out at every
   * proxy between the admin and this process, and the admin would be left
   * unable to tell a slow run from a dead one. Progress lands on the source
   * row instead, which the list already polls.
   *
   * Resumable. Pages are written and the checkpoint moved after every batch,
   * so a redeploy, a crash or a restart picks up where it stopped rather than
   * re-reading -- and re-paying for -- everything before it. The first build
   * held all 400 pages in memory and wrote them at the end, which meant a
   * failure at page 390 lost the entire run. On a host that redeploys on
   * every push, that is not a rare case.
   *
   * Guarded by the status: a source already transcribing does not get a
   * second pass started on top of the first, which would double every
   * passage it produces.
   */
  app.post("/api/admin/knowledge-sources/:id/transcribe", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);

    const parsedBody = z
      .object({
        fromPage: z.number().int().min(1).optional(),
        toPage: z.number().int().min(1).optional(),
        // A resume continues from the checkpoint; a restart clears it and
        // reads the range again. Restarting is the escape hatch for a run
        // that produced garbage, and it is opt-in because the default should
        // never be "pay for those pages twice".
        restart: z.boolean().optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsedBody.success) {
      return res.status(400).json({ message: parsedBody.error.issues[0]?.message });
    }

    const source = await storage.getKnowledgeSource(id);
    if (!source) return res.status(404).json({ message: "Source not found" });
    // A pass that is genuinely running is protected; one whose process died
    // is not. Without the staleness check a crashed run left the source at
    // "transcribing" forever and this guard blocked the resume it was built
    // to protect -- the source became permanently unfinishable, which is
    // worse than the double-run it was preventing.
    const STALE_AFTER_MS = 15 * 60 * 1000;
    const heartbeat = source.transcribeHeartbeatAt?.getTime() ?? 0;
    const looksAlive = Date.now() - heartbeat < STALE_AFTER_MS;
    if (source.status === "transcribing" && looksAlive) {
      return res.status(409).json({ message: "A transcription pass is already running on this source." });
    }
    if (!source.filePath) {
      return res.status(422).json({ message: "The original file for this source is no longer on disk." });
    }

    const diskPath = path.join(UPLOADS_ROOT, source.filePath.replace(/^\/uploads\//, ""));
    let bytes: Buffer;
    try {
      bytes = await fs.promises.readFile(diskPath);
    } catch {
      return res.status(422).json({ message: "The original file for this source could not be read." });
    }

    const requestedFrom = parsedBody.data.fromPage ?? source.transcribeFromPage ?? 1;
    const requestedTo = parsedBody.data.toPage ?? source.transcribeToPage ?? undefined;
    const checkpoint = parsedBody.data.restart ? 0 : source.transcribedThroughPage ?? 0;
    // Resume from just after the last page already written, never before the
    // range the admin asked for.
    const startPage = Math.max(requestedFrom, checkpoint + 1);

    await storage.setTranscriptionRange(id, requestedFrom, requestedTo ?? null);
    if (parsedBody.data.restart) await storage.setTranscriptionCheckpoint(id, 0);
    await storage.setKnowledgeSourceStatus(
      id,
      "transcribing",
      checkpoint > 0 && !parsedBody.data.restart
        ? `Resuming after page ${checkpoint}...`
        : "Starting...",
    );
    res.status(202).json({ ok: true, pageCount: source.pageCount, startPage });

    // Deliberately not awaited: the response has already gone. Every failure
    // path below ends by writing a terminal status, because a source left at
    // "transcribing" forever is indistinguishable to the admin from one still
    // working.
    void (async () => {
      let written = 0;
      try {
        const { attempted, failed } = await transcribeScannedPdf(bytes, {
          fromPage: startPage,
          toPage: requestedTo,
          onProgress: (p) => {
            // Doubles as the liveness signal between batches: a long run of
            // unreadable pages produces no checkpoint, and without this the
            // heartbeat would go stale while the pass was still working.
            void storage.setTranscriptionHeartbeat(id, "Reading pages...");
            void storage.setKnowledgeProgress(id, p.pagesDone, p.pageCount);
          },
          // Written batch by batch, which is what makes the run survivable.
          onBatch: async ({ pages, throughPage }) => {
            if (pages.length > 0) {
              const split = splitIntoPassages(pages);
              const tagged = await tagPassages(split, source.domains);
              written += await storage.appendKnowledgePassages(
                id,
                tagged.map((p) => ({ ...p, fromVision: true })),
              );
            }
            // Moved even for a batch that produced nothing, or a run of
            // unreadable pages would be retried on every resume forever.
            await storage.setTranscriptionCheckpoint(id, throughPage);
          },
        });

        // Same automatic check after a transcription pass, for the same
        // reason. Started only once the whole pass is done, so it is not
        // comparing against a half-ingested book.
        if (written > 0) {
          void storage
            .detectKnowledgeConflicts(id)
            .catch((err) =>
              recordSystemFailure("ai", "Conflict detection failed after a transcription", { detail: err }),
            );
        }

        await storage.setKnowledgeProgress(id, null, null);
        await storage.setKnowledgeSourceStatus(
          id,
          written > 0 ? "ready" : "needs_vision",
          written > 0
            ? `Transcribed ${attempted - failed} of ${attempted} page(s) into ${written} passage(s).` +
                (failed > 0 ? ` ${failed} page(s) could not be read.` : "")
            : "No text could be read from any page.",
        );
      } catch (err) {
        recordSystemFailure("ai", "A knowledge source transcription pass failed", { detail: err });
        await storage.setKnowledgeProgress(id, null, null);
        await storage.setKnowledgeSourceStatus(
          id,
          "needs_vision",
          written > 0
            ? `Stopped after ${written} passage(s). Start it again to carry on from where it left off.`
            : "The transcription pass failed. It can be started again.",
        );
      }
    })();
  });

  // What the AI has cost, by day, feature and model. There was no counter of
  // any kind before this, so every figure anyone quoted was reasoning from
  // the code rather than from a bill.
  // How the assistants should write to you. Any signed-in person, about
  // themselves only -- getting a plainer answer is not a decision that needs
  // somebody else's permission.
  // Corrective work drafted from the findings already on file. A DRAFT the
  // coach reviews and applies through the editor that already exists -- an
  // athlete's rehab work is not something software should change unattended.
  app.post(
    "/api/coach/roster/:athleteId/suggest-correctives",
    requireRole("coach"), requireActiveCoachPlan,
    async (req, res) => {
      // currentUser + user.id rather than req.user!.id, matching every other
      // coach roster route in this file. cross-tenant-scoping.test.ts reads
      // this source to prove each parameterised route resolves its id against
      // the caller, and it looks for exactly this shape -- suggestCorrectives
      // does check getRosterAthleteForCoach internally, but a scoping rule
      // that is only true inside a callee is one a future edit can break
      // without the route looking any different.
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const result = await storage.suggestCorrectives(user.id, athleteId);
      if (!result) {
        return res.status(200).json({
          correctives: [],
          // A real and common answer. Manufacturing corrective work for an
          // athlete with no findings is worse than saying there is nothing.
          summary: "Nothing on file suggests corrective work right now.",
        });
      }
      res.json(result);
    },
  );

  // Athletes who keep flagging the same body region. The failure this exists
  // for is software quietly managing a shoulder problem for months with
  // nobody told.
  app.get("/api/coach/pain-escalations", requireRole("coach"), async (req, res) => {
    res.json(await storage.getRecurringPainEscalations(req.user!.id));
  });

  // "This is too hard." A regression of the same movement, not a swap.
  //
  // FREE AGENTS ONLY (Scott, 2026-11-13: "restrict make this easier to free agents only"). It is
  // an AI call, and a coached athlete gets no AI: when the work is too hard, the person who
  // changes it is their coach. Regressions already recorded stay on the athlete's day and in the
  // coach's view; this only stops new ones being asked for.
  app.post("/api/athlete/regress-exercise", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const parsed = z
      .object({
        assignmentId: z.number().int(),
        programDayId: z.number().int(),
        programExerciseId: z.number().int(),
        // The day the athlete is actually looking at, which can be a backfilled
        // past date -- without it the regression files against today.
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        note: z.string().trim().max(300).optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });

    const result = await storage.regressExerciseForAthlete(req.user!.id, parsed.data);
    if (!result) {
      return res
        .status(422)
        .json({ message: "Couldn't work out an easier version just now, try again in a bit." });
    }
    res.json(result);
  });

  app.get("/api/answer-style", requireAuth, async (req, res) => {
    res.json((await storage.getAnswerStyle(req.user!.id)) ?? {});
  });

  app.put("/api/answer-style", requireAuth, async (req, res) => {
    const parsed = z
      .object({
        register: z.string().nullable().optional(),
        length: z.string().nullable().optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const row = await storage.setAnswerStyle(req.user!.id, parsed.data);
    if (!row) return res.status(404).json({ message: "Not found" });
    res.json(row);
  });

  app.get("/api/admin/ai-usage", requireRole("admin"), async (req, res) => {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 180);
    res.json(await getAiUsage(days));
  });

  app.get("/api/admin/knowledge-sources", requireRole("admin"), async (_req, res) => {
    res.json(await storage.listKnowledgeSources());
  });

  // Which shelves the library actually covers. An assistant with nothing
  // behind it answers exactly like one with a good library, so this is the
  // only place an admin can see the difference.
  app.get("/api/admin/knowledge-coverage", requireRole("admin"), async (_req, res) => {
    res.json(await storage.getKnowledgeCoverage());
  });

  // What each page of a source actually produced. The reading view: an admin
  // can see where the real content stops and the index begins, which is the
  // thing nobody can know at upload time.
  app.get("/api/admin/knowledge-sources/:id/page-map", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    res.json(await storage.getKnowledgePageMap(id));
  });

  // Drop a page range -- the foreword, the index, the bibliography. The undo
  // for what can only be judged after seeing what came out.
  app.delete("/api/admin/knowledge-sources/:id/pages", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const parsed = z
      .object({ fromPage: z.number().int().min(1), toPage: z.number().int().min(1) })
      .refine((v) => v.toPage >= v.fromPage, { message: "The last page must not be before the first." })
      .safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });

    // A SOURCE THAT IS GONE IS NOT A RANGE THAT MATCHED NOTHING.
    //
    // This answered 200 {"removed":0} for a source id that does not exist, while the transcribe,
    // estimate and detect-conflicts routes on the same resource all 404. Two admins is all it
    // takes: one deletes the source, the other is mid-review and deletes a page range, and is
    // told the range matched no pages -- which reads as "those pages were already clean" rather
    // than "the book you are reviewing is gone". Same answer as its neighbours now.
    const source = await storage.getKnowledgeSource(id);
    if (!source) {
      return res
        .status(404)
        .json({ message: "That source no longer exists. The list has been refreshed.", gone: true });
    }
    const removed = await storage.deleteKnowledgePassagesInRange(
      id,
      parsed.data.fromPage,
      parsed.data.toPage,
    );
    res.json({ removed });
  });

  // Correcting one passage, rather than deleting a whole book because a
  // transcription misread a number.
  app.patch("/api/admin/knowledge-passages/:passageId", requireRole("admin"), async (req, res) => {
    const passageId = Number(req.params.passageId);
    const parsed = z
      .object({
        text: z.string().trim().min(1).max(20000).optional(),
        topics: z.array(z.string()).max(6).optional(),
        fromVision: z.boolean().optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });

    const row = await storage.updateKnowledgePassage(passageId, parsed.data);
    if (!row) return res.status(404).json({ message: "Passage not found, or nothing to change" });
    res.json(row);
  });

  app.get("/api/admin/knowledge-sources/:id/passages", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    // One page at a time when asked for one -- see getKnowledgePassagesOnPage. The flat
    // limit/offset window stays for anything that wants to walk the whole book.
    const page = Number(req.query.page);
    if (Number.isInteger(page) && page > 0) {
      return res.json(await storage.getKnowledgePassagesOnPage(id, page));
    }
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    res.json(await storage.getKnowledgePassages(id, limit, offset));
  });

  // The one clean undo: a bad ingest, or a licence that lapsed, takes every
  // passage and the stored file with it.
  // Counsel 2026-10-03 (question 12): a source feeds Forge-written paid content only with a
  // licence in hand. The switch is the admin's statement that it is; the note says what it is.
  app.patch("/api/admin/knowledge-sources/:id/licence", requireRole("admin"), async (req, res) => {
    const parsed = z
      .object({
        derivedContentLicensed: z.boolean(),
        licenceNote: z.string().trim().max(500).nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    if (parsed.data.derivedContentLicensed && !(parsed.data.licenceNote ?? "").trim()) {
      return res.status(400).json({ message: "Say what the licence is before marking a source licensed." });
    }
    const ok = await storage.setKnowledgeSourceDerivedContentLicensed(
      Number(req.params.id),
      parsed.data.derivedContentLicensed,
      parsed.data.licenceNote,
    );
    if (!ok) return res.status(404).json({ message: "Source not found" });
    res.json({ ok: true });
  });

  app.delete("/api/admin/knowledge-sources/:id", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const removed = await storage.deleteKnowledgeSource(id);
    if (!removed) return res.status(404).json({ message: "Source not found" });
    res.json({ ok: true });
  });

  // Research-data consent. Three doors into one decision, because who may
  // answer depends on the athlete's age and there is no parent-facing login
  // in this app.
  //
  // The consent text itself is served rather than hardcoded in the client,
  // so the words a person reads and the words stored in their consent
  // record are the same string and cannot drift apart.
  app.get("/api/research-consent/text", async (_req, res) => {
    res.json({ text: RESEARCH_CONSENT_TEXT, version: RESEARCH_CONSENT_VERSION });
  });

  // The athlete's own view and, for an adult, their own decision.
  app.get("/api/athlete/research-consent", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const status = await storage.getResearchDataConsent(user.id);
    if (!status) return res.status(404).json({ message: "Not found" });
    res.json(status);
  });

  app.put("/api/athlete/research-consent", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = z.object({ granted: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "granted is required" });

    const status = await storage.getResearchDataConsent(user.id);
    if (!status) return res.status(404).json({ message: "Not found" });
    // A minor cannot consent for themselves, and cannot withdraw a
    // guardian's consent either -- the decision belongs to whoever made it.
    // A minor still cannot set this themselves -- but they are no longer stuck. The ask goes to
    // their guardian and the guardian's approval is what writes it (see
    // storage.decideResearchConsentRequest), so a 16-year-old who wants back in has a route that
    // does not depend on a coach happening to raise it.
    if (status.requiresGuardian) {
      return res.status(403).json({
        message: "A parent or guardian signs this off. Send them a request and they can approve it.",
        needsGuardianSignOff: true,
      });
    }
    const updated = await storage.setResearchDataConsent({
      athleteId: user.id,
      granted: parsed.data.granted,
      grantedByUserId: user.id,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });
    res.json(updated);
  });

  // A minor asking their guardian to change it. The ask only -- approving is the guardian's.
  // THE ADULT'S OWN SWITCH. biometric-release.ts section 7: "An adult athlete withdraws by
  // turning camera tracking off in their account." Until 2026-10-24 there was no such switch --
  // only a coach or a guardian could toggle trackingOptOut -- so the release text described a
  // control that did not exist. OFF writes the WITHDRAWN biometric_waiver row (hasBiometricConsent
  // reads it), sets trackingOptOut and takes the athlete out of the research mirror, exactly as
  // the guardian's switch does. Turning it back ON is giving the release again, which is
  // POST /api/account/biometric-release (it records the text and clears the opt-out); this route
  // refuses `false` so there is one way to give consent and it always records the document.
  app.post("/api/athlete/tracking-opt-out", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = setTrackingOptOutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    if (!parsed.data.trackingOptOut) {
      return res.status(400).json({
        message: "Turning camera tracking back on means agreeing to the Video and Biometric Consent again, from the workout screen.",
      });
    }
    const result = await storage.withdrawOwnTracking(user.id, {
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });
    if (!result.ok) return res.status(403).json({ message: result.error });
    res.json({ trackingOptOut: true });
  });

  app.post("/api/athlete/research-consent/request", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = z
      .object({ granted: z.boolean(), note: z.string().trim().max(500).optional() })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "granted is required" });
    const status = await storage.getResearchDataConsent(user.id);
    if (!status) return res.status(404).json({ message: "Not found" });
    if (!status.requiresGuardian) {
      return res.status(400).json({ message: "You can change this yourself in Account settings." });
    }
    const result = await storage.requestResearchConsentChange({
      athleteId: user.id,
      granted: parsed.data.granted,
      note: parsed.data.note ?? null,
    });
    if (!result.ok) return res.status(409).json({ message: result.message });
    res.status(201).json(result.request);
  });

  app.get("/api/athlete/research-consent/request", requireRole("athlete"), async (req, res) => {
    res.json(await storage.getPendingResearchConsentRequest(currentUser(req).id));
  });

  // RE-CONSENT, GUARDIAN SIDE. A minor cannot answer for themselves, so without
  // this a change to the consent wording would reach adults only -- which is
  // the same as not shipping it for everybody under 18.
  app.get("/api/guardian/research-re-consent", requireGuardianAccess, async (req, res) => {
    res.json(await storage.listResearchReConsentsForGuardian(currentUser(req).id));
  });

  app.post("/api/guardian/research-re-consent", requireGuardianAccess, async (req, res) => {
    const parsed = z
      .object({ athleteId: z.number().int().positive(), granted: z.boolean() })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "athleteId and granted are required" });
    const result = await storage.reConfirmResearchConsentAsGuardian(currentUser(req).id, {
      athleteId: parsed.data.athleteId,
      granted: parsed.data.granted,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });
    if (!result.ok) return res.status(404).json({ message: result.message });
    res.json({ ok: true });
  });

  // TERMS RE-ACCEPTANCE, GUARDIAN SIDE. Same reasoning as the research re-consent above: a minor
  // cannot accept the terms for themselves, so without this a change to the clickwrap would bind
  // adults only. The athlete keeps using Forge while this sits unanswered -- nothing here gates
  // anything, it only reports and records.
  app.get("/api/guardian/terms-reacceptance", requireGuardianAccess, async (req, res) => {
    res.json(await storage.listTermsReacceptanceForGuardian(currentUser(req).id));
  });

  app.post("/api/guardian/terms-reacceptance", requireGuardianAccess, async (req, res) => {
    const parsed = z
      .object({ athleteId: z.number().int().positive(), agreed: z.literal(true) })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "athleteId and agreed are required" });
    }
    const result = await storage.acceptTermsAsGuardian(currentUser(req).id, {
      athleteId: parsed.data.athleteId,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });
    if (!result.ok) return res.status(404).json({ message: result.message });
    res.json({ acceptedAt: result.acceptedAt });
  });

  // The guardian's side of the same request: see what has been asked, and sign it off or not.
  app.get("/api/guardian/research-consent-requests", requireGuardianAccess, async (req, res) => {
    res.json(await storage.listPendingResearchConsentRequestsForGuardian(currentUser(req).id));
  });

  app.post(
    "/api/guardian/research-consent-requests/:id",
    requireGuardianAccess,
    async (req, res) => {
      const requestId = Number(req.params.id);
      const parsed = z.object({ approve: z.boolean() }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "approve is required" });
      const user = currentUser(req);
      const result = await storage.decideResearchConsentRequest(user.id, {
        requestId,
        approve: parsed.data.approve,
        ipAddress: req.ip,
        userAgent: req.get("user-agent") ?? undefined,
      });
      if (!result.ok) return res.status(404).json({ message: result.message });
      res.json({ ok: true });
    },
  );

  // Coach relaying a guardian's answer, same pattern as the tracking opt-out
  // above. Roster-scoped, so a coach can only answer for their own athletes.
  app.get(
    "/api/coach/roster/:athleteId/research-consent",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      res.json(await storage.getResearchDataConsent(athleteId));
    },
  );

  app.put(
    "/api/coach/roster/:athleteId/research-consent",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const parsed = z
        .object({
          granted: z.boolean(),
          // The coach states whose answer they are relaying. Recorded in the
          // consent trail, because "a coach ticked a box" and "a named
          // guardian said yes and the coach recorded it" are different
          // things and only one of them is consent.
          relayedFrom: z.string().trim().min(1).max(200),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      // WHO MAY ANSWER (research-consent.ts, section 7: the guardian "retains the sole right").
      // An adult answers for themselves on their own research-consent route; a minor with a
      // linked guardian is answered for from the guardian dashboard. Until 2026-10-24 a coach
      // could grant for either by typing a name into relayedFrom. What is left for the relay is
      // the minor whose guardian has no Forge account, which is what it was written for. Turning
      // consent OFF is never refused: a withdrawal only ever withholds.
      if (parsed.data.granted) {
        const adult = onRoster.dateOfBirth && derivePrivacyTier(onRoster.dateOfBirth) === "tier3_adult_18plus";
        if (adult) {
          return res.status(403).json({ message: "An adult athlete decides this for themselves, from their own account." });
        }
        if (await storage.getGuardianLinkForAthlete(athleteId)) {
          return res.status(403).json({
            message: "This athlete's parent or guardian answers this from the guardian dashboard, not through a coach.",
          });
        }
      }

      const updated = await storage.setResearchDataConsent({
        athleteId,
        granted: parsed.data.granted,
        grantedByUserId: user.id,
        relayedFrom: parsed.data.relayedFrom,
        ipAddress: req.ip,
        userAgent: req.get("user-agent") ?? undefined,
      });
      if (!updated) return res.status(404).json({ message: "Athlete not found" });
      res.json(updated);
    },
  );

  // Guardian-notice flag + acknowledgment -- see GUARDIAN_NOTICE_LIVE's own
  // comment in shared/privacy-tiers.ts. Gated here too, not just at the
  // notification-send call site: "flagged" comes back false while the
  // feature is off regardless of the athlete's real requiresGuardianNotice
  // value, so the badge these feed has nothing to show yet either.
  app.get(
    "/api/coach/roster/:athleteId/guardian-notice",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      if (!GUARDIAN_NOTICE_LIVE) return res.json({ flagged: false, acknowledgedAt: null });
      res.json(await storage.getGuardianNoticeStatus(athleteId));
    },
  );

  // The coach's "waiver on file" acknowledgment route is gone (2026-12-16). It let a coach mark a
  // minor's guardian requirement done, which never cleared the real lock and read as though it
  // did. Only the parent finishing their linked account unlocks a minor (athleteGateStatus).

  // Institutional Service Agreement -- a paying org's primary coach account
  // accepting the liability-shifting agreement scoped to their org billing
  // plan. "required" comes back false for a staff coach or an account with no billing tier
  // assigned -- storage's own getInstitutionalAgreementStatus is what decides that, not this
  // route.
  //
  // NO ACCEPT ROUTE ANY MORE. There used to be one, and it wrote a consent record against a
  // document that opened by telling its reader not to treat it as a binding agreement. The real
  // agreement is signed per customer, outside Forge, and uploaded like a school's own paperwork
  // (externalWaivers, kind "institutional_agreement"). This route now reports whether that signed
  // document is on file; nothing here accepts anything.
  app.get("/api/coach/institutional-agreement", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    res.json(await storage.getInstitutionalAgreementStatus(user.id));
  });

  // Every time this athlete has said today's work was too hard, and what they
  // were given instead. The write side (storage.regressExerciseForAthlete) has
  // always promised the coach sees this; this is where they see it.
  app.get(
    "/api/coach/roster/:athleteId/regressions",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      res.json(await storage.getExerciseRegressionsForAthlete(athleteId));
    },
  );

  // A parent/guardian's request, relayed by the coach, to stop future
  // camera-tracking collection for this athlete -- see users.trackingOptOut's
  // own comment in shared/schema.ts. This only toggles the flag; the actual
  // enforcement lives server-side in isTrackingOptedOut, checked on every
  // route that accepts tracked video or tracking metrics.
  app.get(
    "/api/coach/roster/:athleteId/tracking-opt-out",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      res.json({ trackingOptOut: Boolean(onRoster.trackingOptOut) });
    },
  );

  app.post(
    "/api/coach/roster/:athleteId/tracking-opt-out",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const parsed = setTrackingOptOutSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const updated = await storage.setTrackingOptOut(user.id, athleteId, parsed.data.trackingOptOut);
      if (!updated) return res.status(404).json({ message: "Athlete not found" });
      if (updated === "guardian_only") {
        return res.status(403).json({
          message:
            "For an athlete under 13, camera tracking is turned on by their parent or guardian from the guardian dashboard.",
        });
      }
      res.json(updated);
    },
  );

  // Coach-set macro/micro targets -- deliberately unfettered (no AI, no
  // paywall) since a real college program has an actual RD backing these
  // numbers; the coach is just entering that plan, not the app generating
  // one. Same roster-membership gate as every other roster sub-resource.
  app.get(
    "/api/coach/roster/:athleteId/nutrition",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const targets = await storage.getNutritionTargetsForAthlete(athleteId);
      res.json(targets ?? null);
    },
  );

  app.patch(
    "/api/coach/roster/:athleteId/nutrition",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const parsed = updateNutritionTargetsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const targets = await storage.upsertNutritionTargets(athleteId, user.id, parsed.data);
      res.json(targets);
    },
  );

  // Read-only view of what the athlete has actually logged against the
  // targets above -- same roster-membership gate, no write access (a coach
  // never edits an athlete's food log, only the athlete does).
  app.get(
    "/api/coach/roster/:athleteId/food-log",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const date = typeof req.query.date === "string" ? req.query.date : todayIso();
      const result = await storage.getFoodLogForDate(athleteId, date);
      res.json(result);
    },
  );

  app.get(
    "/api/coach/roster/:athleteId/nutrition/trend",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const result = await storage.getNutritionTrendForAthlete(athleteId);
      res.json(result);
    },
  );

  app.get(
    "/api/coach/roster/:athleteId/calendar-link",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const token = await storage.getOrCreateCalendarToken(athleteId);
      res.json({ token });
    },
  );

  // Normally athlete-logged; a coach can also add an entry directly here
  // (e.g. a weigh-in during a testing day), same roster-membership gate as
  // everything else in this section.
  app.get(
    "/api/coach/roster/:athleteId/body-metrics",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const entries = await storage.getBodyMetricsForAthlete(athleteId);
      res.json(entries);
    },
  );

  app.post(
    "/api/coach/roster/:athleteId/body-metrics",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const parsed = createBodyMetricSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const entry = await storage.createBodyMetric(athleteId, parsed.data);
      res.status(201).json(entry);
    },
  );

  // A coach corrects a weigh-in on file for a roster athlete (a mistyped testing-day number).
  app.patch(
    "/api/coach/roster/:athleteId/body-metrics/:id",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const parsed = updateBodyMetricSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const entry = await storage.updateBodyMetric(athleteId, Number(req.params.id), parsed.data);
      if (!entry) return res.status(404).json({ message: "Entry not found" });
      res.json(entry);
    },
  );

  // The coach's half of the dated heights, same roster-membership gate as the weigh-in above --
  // a height is measured on a testing day with a coach holding the tape far more often than it is
  // typed at home, which is the whole reason this pair exists. No delete here on purpose: a
  // correction is an upsert on the same date, and removing a row the athlete recorded is the
  // athlete's own act, exactly as it is for a weigh-in.
  app.get(
    "/api/coach/roster/:athleteId/heights",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      res.json(await storage.getAthleteHeights(athleteId));
    },
  );

  app.post(
    "/api/coach/roster/:athleteId/heights",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const parsed = recordAthleteHeightSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const row = await storage.recordAthleteHeight(athleteId, parsed.data);
      res.status(201).json(row);
    },
  );

  // Snapshots are written automatically whenever a coach changes a testing
  // field via the profile-edit routes above -- this is read-only.
  app.get(
    "/api/coach/roster/:athleteId/testing-history",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const history = await storage.getTestingHistoryForAthlete(athleteId);
      res.json(history);
    },
  );

  // Goniometer (joint ROM) readings -- see shared/goniometer.ts for the
  // joint/movement taxonomy and normal-range reference these compare
  // against client-side.
  app.get(
    "/api/coach/roster/:athleteId/goniometer",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const history = await storage.getGoniometerHistoryForAthlete(athleteId);
      res.json(history);
    },
  );

  app.post(
    "/api/coach/roster/:athleteId/goniometer",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      // A goniometer reading is a camera capture (see av-goniometer-capture-dialog.tsx
      // -- the ARKit version was retired onto the AV/Vision pipeline alongside
      // the overhead squat), so a parent's tracking opt-out covers it. It was
      // missed originally because the opt-out was wired onto the three
      // ATHLETE-facing tracked-submission routes and this one is
      // coach-initiated -- which meant a parent could opt out and still have
      // camera-derived joint angles collected on their child by their coach.
      // Keyed on the athlete, not the requesting coach: the opt-out belongs
      // to the athlete whose body is being measured.
      if (await isTrackingOptedOut(athleteId)) {
        return res
          .status(403)
          .json({ message: "Camera-tracking collection is turned off for this athlete at a parent/guardian's request." });
      }
      const parsed = insertGoniometerReadingSchema.safeParse({ ...req.body, athleteId });
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const reading = await storage.createGoniometerReading(user.id, parsed.data);
      res.status(201).json(reading);
    },
  );

  app.delete(
    "/api/coach/roster/:athleteId/goniometer/:readingId",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      await storage.deleteGoniometerReading(athleteId, Number(req.params.readingId));
      res.status(204).end();
    },
  );

  // Per-athlete goniometer baseline overrides -- see the goniometerBaselines
  // schema comment and classifyGoniometerReading's normalDegreesOverride
  // parameter for why these exist.
  app.get(
    "/api/coach/roster/:athleteId/goniometer/baselines",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const map = await storage.getGoniometerBaselinesForAthlete(athleteId);
      res.json(Array.from(map.entries()).map(([key, normalDegrees]) => {
        const [joint, movement] = key.split(":");
        return { joint, movement, normalDegrees };
      }));
    },
  );

  app.put(
    "/api/coach/roster/:athleteId/goniometer/baseline/:joint/:movement",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const joint = String(req.params.joint);
      const movement = String(req.params.movement);
      if (!findGoniometerMovement(joint, movement)) {
        return res.status(400).json({ message: "Unknown joint/movement" });
      }
      const normalDegrees = Number(req.body?.normalDegrees);
      if (!Number.isFinite(normalDegrees) || normalDegrees <= 0) {
        return res.status(400).json({ message: "normalDegrees must be a positive number" });
      }
      const row = await storage.setGoniometerBaseline(athleteId, joint, movement, normalDegrees, user.id);
      res.status(200).json(row);
    },
  );

  app.delete(
    "/api/coach/roster/:athleteId/goniometer/baseline/:joint/:movement",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      await storage.clearGoniometerBaseline(
        athleteId,
        String(req.params.joint),
        String(req.params.movement),
      );
      res.status(204).end();
    },
  );

  // Movement Screen -- see shared/movement-screen.ts and storage.ts's own
  // comments for the data model and ownership/forking rules.
  app.get("/api/coach/movement-screens/batteries", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const batteries = await storage.getMovementScreenBatteries(user.id);
    res.json(batteries);
  });

  app.get("/api/coach/movement-screens/batteries/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const detail = await storage.getMovementScreenBatteryDetail(user.id, Number(req.params.id));
    if (!detail) return res.status(404).json({ message: "Battery not found" });
    res.json(detail);
  });

  app.post("/api/coach/movement-screens/batteries/:id/fork", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const name = typeof req.body?.name === "string" ? req.body.name : undefined;
    const battery = await storage.forkMovementScreenBattery(user.id, Number(req.params.id), name);
    if (!battery) return res.status(404).json({ message: "Battery not found" });
    res.status(201).json(battery);
  });

  app.put("/api/coach/movement-screens/batteries/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updateMovementScreenBatterySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const battery = await storage.updateMovementScreenBattery(user.id, Number(req.params.id), parsed.data);
    if (!battery) return res.status(404).json({ message: "Battery not found, or it's the Forge-official one, fork it first" });
    res.json(battery);
  });

  app.delete("/api/coach/movement-screens/batteries/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const ok = await storage.deleteMovementScreenBattery(user.id, Number(req.params.id));
    if (!ok) return res.status(404).json({ message: "Battery not found, or it's the Forge-official one" });
    res.status(204).end();
  });

  app.get("/api/coach/movement-screens/batteries/:id/print.pdf", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const detail = await storage.getMovementScreenBatteryDetail(user.id, Number(req.params.id));
    if (!detail) return res.status(404).json({ message: "Battery not found" });
    const branding = await storage.getCoachBranding(user.id);
    const logoBuffer = await readUploadedFile(branding?.brandLogoUrl);
    const pdf = await buildMovementScreenSheetPdf(detail.battery.name, detail.tests, {
      teamName: branding?.brandTeamName ?? null,
      primaryColor: branding?.brandPrimaryColor ?? null,
      logoBuffer,
    });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${detail.battery.name.replace(/[^a-z0-9]+/gi, "-")}.pdf"`);
    res.send(pdf);
  });

  app.post("/api/coach/movement-screens/batteries/:id/analyze-photo", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.analyzeMovementScreenPhoto(user.id, Number(req.params.id), parsed.data.images);
    if ("error" in result) return res.status(422).json({ message: result.error });
    res.json(result);
  });

  app.get("/api/coach/roster/:athleteId/movement-screens", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const screens = await storage.getMovementScreensForAthlete(user.id, Number(req.params.athleteId));
    if (screens === null) return res.status(404).json({ message: "Athlete not found" });
    res.json(screens);
  });

  app.post("/api/coach/roster/:athleteId/movement-screens", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    // Same reasoning as the goniometer route above: a movement screen is
    // scored from a camera capture (movement-screen-vision.ts,
    // av-overhead-squat-capture-dialog.tsx), it is coach-initiated, and it
    // was missed by the original opt-out wiring for exactly that reason.
    if (await isTrackingOptedOut(athleteId)) {
      return res
        .status(403)
        .json({ message: "Camera-tracking collection is turned off for this athlete at a parent/guardian's request." });
    }
    const parsed = createMovementScreenSchema.safeParse({ ...req.body, athleteId });
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const screen = await storage.createMovementScreen(user.id, parsed.data);
    if (!screen) return res.status(404).json({ message: "Athlete not found" });
    res.status(201).json(screen);
  });

  // Registered before /:id, which would otherwise take "flag-board" as an id.
  app.get("/api/coach/movement-screens/flag-board", requireRole("coach"), async (req, res) => {
    res.json(await storage.getMovementScreenFlagBoard(currentUser(req).id));
  });

  app.get("/api/coach/movement-screens/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const detail = await storage.getMovementScreenDetail(user.id, Number(req.params.id));
    if (!detail) return res.status(404).json({ message: "Screen not found" });
    res.json(detail);
  });

  // Admin-only, redacted (no name/team, exact score values) -- see
  // getAggregateMovementScreenData's own comment; same access-log audit
  // trail as /api/admin/aggregate-athlete-data.
  app.get("/api/admin/movement-screens/aggregate", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "200"), 10) || 200, 1), 500);
    const offset = Math.max(parseInt(String(req.query.offset ?? "0"), 10) || 0, 0);
    const result = await storage.getAggregateMovementScreenData(user.id, limit, offset);
    res.json(result);
  });

  // Injury history -- a coach can view and log entries for their own
  // roster athlete, same roster-scoped pattern as goniometer readings
  // above. The athlete's own /api/athlete/injury-history routes cover
  // self-logging.
  app.get(
    "/api/coach/roster/:athleteId/injury-history",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const history = await storage.getInjuryHistoryForAthlete(athleteId);
      res.json(history);
    },
  );

  app.post(
    "/api/coach/roster/:athleteId/injury-history",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const parsed = submitInjurySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const entry = await storage.addInjuryHistoryEntry(athleteId, parsed.data);
      res.status(201).json(entry);
    },
  );

  app.delete(
    "/api/coach/roster/:athleteId/injury-history/:id",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      await storage.deleteInjuryHistoryEntry(athleteId, Number(req.params.id));
      res.status(204).end();
    },
  );

  // ---------- Photo import (bulk roster intake from a photographed sheet) ----------
  // Every pair below follows the same shape: analyze-photo returns rows for
  // the coach to review and edit client-side (never writes anything by
  // itself), apply commits exactly what the coach confirmed. apply always
  // re-derives the caller's real roster server-side and drops any athleteId
  // that isn't actually on it -- the client's row data is never trusted for
  // authorization, only for content.

  app.post("/api/coach/roster/testing-day/analyze-photo", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.analyzeTestingDayPhoto(user.id, parsed.data.images);
    if ("error" in result) return res.status(422).json({ message: result.error });
    res.json(result);
  });

  app.post("/api/coach/roster/testing-day/apply", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      updates: z.array(
        z.object({
          athleteId: z.number(),
          fortyYardDash: z.number().min(0).max(20).optional().nullable(),
          verticalJumpIn: z.number().min(0).max(60).optional().nullable(),
          broadJumpIn: z.number().min(0).max(200).optional().nullable(),
          proAgilitySeconds: z.number().min(0).max(20).optional().nullable(),
          threeConeSeconds: z.number().min(0).max(20).optional().nullable(),
          benchMaxLbs: z.number().min(0).max(1500).optional().nullable(),
          squatMaxLbs: z.number().min(0).max(1500).optional().nullable(),
          deadliftMaxLbs: z.number().min(0).max(1500).optional().nullable(),
        }),
      ),
      // The day the sheet was tested. Left out, the numbers are today's (the old behaviour).
      testedOn: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
        .optional()
        .nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    // INCLUDING HELD: this set resolves the ids a photographed sheet was matched to, and an id
    // it does not contain is SILENTLY SKIPPED (`continue`), so filtering would drop a parked
    // athlete's transcribed row with the response still reporting success. Typing up a sheet is
    // historical data entry about an athlete, which question 2 keeps open to the coach.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    const validIds = new Set(roster.map((a) => a.id));
    let applied = 0;
    let blank = 0;
    for (const { athleteId, ...fields } of parsed.data.updates) {
      if (!validIds.has(athleteId)) continue;
      if (await storage.applyTestingDayRow(athleteId, fields, parsed.data.testedOn)) applied++;
      else blank++;
    }
    res.json({ applied, blank });
  });

  app.post("/api/coach/roster/weigh-in/analyze-photo", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.analyzeWeighInPhoto(user.id, parsed.data.images);
    if ("error" in result) return res.status(422).json({ message: result.error });
    res.json(result);
  });

  app.post("/api/coach/roster/weigh-in/apply", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      entries: z.array(
        z.object({
          athleteId: z.number(),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
          weight: z.number().positive().max(1500),
          weightUnit: z.enum(["lbs", "kg"]),
        }),
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    // INCLUDING HELD: this set resolves the ids a photographed sheet was matched to, and an id
    // it does not contain is SILENTLY SKIPPED (`continue`), so filtering would drop a parked
    // athlete's transcribed row with the response still reporting success. Typing up a sheet is
    // historical data entry about an athlete, which question 2 keeps open to the coach.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    const validIds = new Set(roster.map((a) => a.id));
    res.json(await storage.applyWeighIns(parsed.data.entries.filter((e) => validIds.has(e.athleteId))));
  });

  app.post("/api/coach/roster/nutrition/analyze-photo", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.analyzeNutritionSheetPhoto(user.id, parsed.data.images);
    if ("error" in result) return res.status(422).json({ message: result.error });
    res.json(result);
  });

  app.post("/api/coach/roster/nutrition/apply", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      updates: z.array(
        z.object({
          athleteId: z.number(),
          ...nutritionTargetNumberShape(),
          notes: z.string().trim().max(1000).optional().nullable(),
        }),
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    // INCLUDING HELD: this set resolves the ids a photographed sheet was matched to, and an id
    // it does not contain is SILENTLY SKIPPED (`continue`), so filtering would drop a parked
    // athlete's transcribed row with the response still reporting success. Typing up a sheet is
    // historical data entry about an athlete, which question 2 keeps open to the coach.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    const validIds = new Set(roster.map((a) => a.id));
    let applied = 0;
    for (const { athleteId, ...fields } of parsed.data.updates) {
      if (!validIds.has(athleteId)) continue;
      await storage.upsertNutritionTargets(athleteId, user.id, fields);
      applied++;
    }
    res.json({ applied });
  });

  app.post("/api/coach/roster/injury-intake/analyze-photo", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.analyzeInjuryIntakePhoto(user.id, parsed.data.images);
    if ("error" in result) return res.status(422).json({ message: result.error });
    res.json(result);
  });

  app.post("/api/coach/roster/injury-intake/apply", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      entries: z.array(
        z.object({
          athleteId: z.number(),
          bodyPart: z.string().trim().min(1).max(60),
          occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
          description: z.string().trim().max(500).optional().nullable(),
          // The review screen's "Already resolved" tick. It was drawn, read off the form by the
          // model, and dropped here, so every imported injury landed as still active.
          resolved: z.boolean().optional().nullable(),
        }),
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    // INCLUDING HELD: this set resolves the ids a photographed sheet was matched to. Typing up a
    // sheet is historical data entry about an athlete, which question 2 keeps open to the coach.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    const validIds = new Set(roster.map((a) => a.id));
    const mine = parsed.data.entries.filter((e) => validIds.has(e.athleteId));
    const result = await storage.applyInjuryIntake(mine);
    res.json({ ...result, notOnRoster: parsed.data.entries.length - mine.length });
  });

  // OVR/Perch (velocity-based training device) printout/screen import --
  // see importedTestingData's schema comment for why this lands as its own
  // reviewable log instead of being wired into a program's tracked sets.
  app.post("/api/coach/roster/testing-data-import/analyze-photo", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.analyzeImportedTestingDataPhoto(user.id, parsed.data.images);
    if ("error" in result) return res.status(422).json({ message: result.error });
    res.json(result);
  });

  app.post("/api/coach/roster/testing-data-import/apply", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      rows: z.array(
        z.object({
          athleteId: z.number(),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
          exerciseName: z.string().trim().min(1).max(120),
          setNumber: z.number().int().min(1).max(50).optional().nullable(),
          loadLbs: z.number().min(0).max(2000).optional().nullable(),
          velocityMps: z.number().min(0).max(10).optional().nullable(),
          powerWatts: z.number().min(0).max(20000).optional().nullable(),
          // What the photo reader returned for this row before the coach changed it; absent for
          // a row the coach added by hand (2026-12-05).
          photoRead: importedTestingPhotoReadSchema.optional().nullable(),
        }),
      ),
      // The pictures the rows were read from and the device they show, kept so the numbers can
      // be checked against them later (2026-12-05). Optional: rows typed with no photo still save.
      images: photoImagesSchema.optional(),
      deviceName: z.string().trim().max(80).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    // INCLUDING HELD: this set resolves the ids a photographed sheet was matched to, and an id
    // it does not contain is SILENTLY SKIPPED (`continue`), so filtering would drop a parked
    // athlete's transcribed row with the response still reporting success. Typing up a sheet is
    // historical data entry about an athlete, which question 2 keeps open to the coach.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    // COUNSEL'S RULE (2026-12-05), the same one a device sync and a CSV upload follow: an under-13
    // athlete without a linked guardian's verified, unwithdrawn consent (or an athlete with no
    // date of birth) gets nothing stored. Those rows are named back, never dropped silently.
    const rosterIds = new Set(roster.map((a) => a.id));
    const decisions = await deviceReadingDecisions(
      parsed.data.rows.map((r) => r.athleteId).filter((id) => rosterIds.has(id)),
    );
    const refusedIds = new Set(
      Array.from(decisions.entries()).filter(([, d]) => !d.store).map(([id]) => id),
    );
    const namesById = new Map(roster.map((a: { id: number; name: string }) => [a.id, a.name]));
    const notSaved = Array.from(refusedIds).map((athleteId) => {
      const refusal = decisions.get(athleteId)?.refusal;
      return {
        athleteId,
        athleteName: namesById.get(athleteId) ?? null,
        rows: parsed.data.rows.filter((r) => r.athleteId === athleteId).length,
        why: refusal ? CONSENT_REFUSAL_SENTENCE[refusal] : null,
      };
    });
    if (parsed.data.rows.length > 0 && parsed.data.rows.every((r) => refusedIds.has(r.athleteId))) {
      return res.status(201).json({ applied: 0, alreadyOnFile: 0, photoKept: false, notSaved });
    }
    const images = parsed.data.images ?? [];
    const photoId =
      images.length > 0
        ? await createTestingDataPhoto({
            uploadedByUserId: user.id,
            deviceName: parsed.data.deviceName?.trim() || null,
            photoPaths: await saveTestingDataPhotoFiles(images, user.id),
          })
        : null;
    const created = await storage.createImportedTestingDataRows(
      roster.map((a) => a.id).filter((id) => !refusedIds.has(id)),
      user.id,
      parsed.data.rows,
      photoId,
    );
    // Every row was already on file (the same printout photographed twice): the new copy of the
    // picture has nothing pointing at it, so it goes again at once.
    if (photoId != null && created.created.length === 0) await purgeUnreferencedTestingDataPhotos();
    res.status(201).json({
      applied: created.created.length,
      alreadyOnFile: created.alreadyOnFile,
      photoKept: photoId != null && created.created.length > 0,
      notSaved,
    });
  });

  // A coach corrects or fills in a saved printout row (2026-12-05). Scoped like the read: an
  // athlete this coach cannot see is a 404, and a row that is not this athlete's is a 404.
  app.patch("/api/coach/roster/:athleteId/testing-data-import/:rowId", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const rowId = Number(req.params.rowId);
    if (!Number.isInteger(athleteId) || !Number.isInteger(rowId)) return res.status(404).json({ message: "Row not found" });
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(404).json({ message: "Athlete not found" });
    // A correction is a new value stored, so counsel's under-13 rule refuses it the same way.
    const decision = await deviceReadingDecisionFor(athleteId);
    if (decision.refusal) return res.status(403).json({ message: CONSENT_REFUSAL_SENTENCE[decision.refusal] });
    const parsed = z
      .object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
        exerciseName: z.string().trim().min(1).max(120).optional(),
        setNumber: z.number().int().min(1).max(50).nullable().optional(),
        loadLbs: z.number().min(0).max(2000).nullable().optional(),
        velocityMps: z.number().min(0).max(10).nullable().optional(),
        powerWatts: z.number().min(0).max(20000).nullable().optional(),
      })
      .strict()
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const row = await storage.updateImportedTestingDataRow(athleteId, rowId, user.id, parsed.data);
    if (!row) return res.status(404).json({ message: "Row not found" });
    res.json(row);
  });

  app.get(
    "/api/coach/roster/:athleteId/testing-data-import",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const rows = await storage.getImportedTestingDataForAthlete(user.id, Number(req.params.athleteId));
      if (rows === null) return res.status(404).json({ message: "Athlete not found" });
      res.json(rows);
    },
  );

  // Player inflow sheet -- see provisionalAthletes' schema comment for why
  // this creates provisional slots instead of live accounts. No roster to
  // match against (these are new people), so analyze-photo just returns
  // raw candidates for the coach to review before any slot is created.
  app.post("/api/coach/roster/player-intake/analyze-photo", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const parsed = z.object({ images: photoImagesSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const result = await storage.analyzePlayerIntakePhoto(parsed.data.images);
    if ("error" in result) return res.status(422).json({ message: result.error });
    res.json(result);
  });

  app.post("/api/coach/roster/player-intake/apply", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      rows: z.array(
        z.object({
          name: z.string().trim().min(1).max(100),
          heightIn: z.number().min(0).max(120).optional().nullable(),
          bodyWeightLbs: z.number().min(0).max(1500).optional().nullable(),
          age: z.number().int().min(0).max(120).optional().nullable(),
          gender: z.enum(["male", "female", "non_binary", "prefer_not_to_say"]).optional().nullable(),
          sport: z.string().trim().max(60).transform((v) => canonicalSport(v) ?? v).optional().nullable(),
          position: z.string().trim().max(60).optional().nullable(),
        }),
      ),
      // The coach's under-13 attestation (shared/coach-attestation.ts). Only required when the
      // batch actually contains one, so the common case is unchanged.
      coppaAttested: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    // CHECKED SERVER-SIDE, because the tick is the whole consent.
    //
    // A Tier 1 account has no verified-parent step: the coach relaying a parent's permission is
    // the only thing behind it. A gate that lives only in the dialog is a gate a scripted POST
    // walks past, and what it would walk past here is the account's entire lawful basis.
    if (parsed.data.rows.some((r) => needsCoppaAttestation({ age: r.age })) && !parsed.data.coppaAttested) {
      return res.status(400).json({
        message:
          "One of these athletes is under 13. Confirm you have a parent or guardian's permission before adding them.",
      });
    }
    const created = await storage.createProvisionalAthletes(
      user.id,
      parsed.data.rows,
      parsed.data.coppaAttested === true,
    );
    res.status(201).json(created);
  });

  app.delete("/api/coach/roster/provisional/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    await storage.deleteProvisionalAthlete(user.id, Number(req.params.id));
    res.status(204).end();
  });

  // AI weakness-identification report -- analyzes whatever goniometer/
  // asymmetry/ACWR/wellness/testing data already exists for one roster
  // athlete. Coach-side generation is ungated (same as every other coach
  // AI feature -- see hasCoachesCornerAccess/requirePaidAiAccess's own
  // comment on why coach routes never hit the Free-Agent paywall), but the
  // read route below is shared with the athlete's own view of it.
  app.post(
    "/api/coach/roster/:athleteId/weakness-report",
    requireRole("coach"), requireActiveCoachPlan,
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const report = await storage.generateWeaknessReport(athleteId, user.id);
      if (!report) {
        return res
          .status(422)
          .json({ message: "Not enough PT/S&C data logged yet to generate a report." });
      }
      res.status(201).json(report);
    },
  );

  app.get(
    "/api/coach/roster/:athleteId/weakness-reports",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const reports = await storage.getWeaknessReportsForAthlete(athleteId);
      res.json(reports);
    },
  );

  // A coached athlete can read their own reports, whoever generated them --
  // this is the "provide detailed data to the patient" half of the feature.
  // A Free Agent gets nothing here: this is clinical-adjacent PT/S&C data
  // (goniometer, asymmetry, load flags), and unlike the rest of the
  // Free-Agent-only AI surface, Forge wants a coach reading and contextualizing
  // it with the athlete rather than the AI handing a deficit list straight to
  // someone training unsupervised. If this athlete had reports from a past
  // coach relationship, those rows are never deleted (see weaknessReports'
  // own comment -- keyed on athleteId, no coachId), so they resurface here
  // automatically the moment a new coach picks this athlete up.
  app.get("/api/athlete/weakness-reports", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const coaches = await storage.getCoachesForAthlete(user.id);
    if (coaches.length === 0) return res.json([]);
    const reports = await storage.getWeaknessReportsForAthlete(user.id);
    res.json(reports);
  });

  app.get("/api/coach/testing-trends", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = testingTrendsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "metric query param required" });
    }
    const points = await storage.getTeamTestingTrends(user.id, parsed.data.metric);
    res.json(points);
  });

  // Coach-initiated only -- there is no automatic/scheduled version of this,
  // by design. Silently no-ops server-side (via sendEmail) if RESEND_API_KEY
  // hasn't been set up yet, same graceful-degrade pattern as web push.
  app.post(
    "/api/coach/roster/:athleteId/progress-report",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!athlete) return res.status(404).json({ message: "Athlete not found" });

      const [summary, streak] = await Promise.all([
        storage.getAthleteProgressSummary(athleteId),
        storage.getStreakForAthlete(athleteId),
      ]);
      const html = buildProgressReportEmail(athlete, user.name, summary, streak);
      const result = await sendEmail({
        to: athlete.email,
        subject: "Your Progress Report from Forge",
        html,
        brandForUserId: user.id,
      });
      res.json(result);
    },
  );

  // No public hosting -- the PDF is generated on demand and streamed straight
  // to the requester, who downloads or shares it themselves.
  app.get(
    "/api/coach/roster/:athleteId/recruiting-profile.pdf",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!athlete) return res.status(404).json({ message: "Athlete not found" });

      const summary = await storage.getAthleteProgressSummary(athleteId);
      const pdf = await buildRecruitingProfilePdf(athlete, summary, await pdfBrandForAthlete(athleteId));
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${athlete.name.replace(/[^a-z0-9]+/gi, "-")}-recruiting-profile.pdf"`,
      );
      res.send(pdf);
    },
  );

  app.get(
    "/api/coach/roster/:athleteId/training-history.csv",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!athlete) return res.status(404).json({ message: "Athlete not found" });

      const rows = await storage.getFullTrainingHistoryForAthlete(athleteId);
      const csv = buildTrainingHistoryCsv(rows);
      res.setHeader("Content-Type", "text/csv");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${athlete.name.replace(/[^a-z0-9]+/gi, "-")}-training-history.csv"`,
      );
      res.send(csv);
    },
  );

  app.get(
    "/api/coach/roster/:athleteId/training-history.pdf",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!athlete) return res.status(404).json({ message: "Athlete not found" });

      const rows = await storage.getFullTrainingHistoryForAthlete(athleteId);
      const pdf = await buildTrainingHistoryPdf(athlete.name, rows, await pdfBrandForAthlete(athlete.id));
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${athlete.name.replace(/[^a-z0-9]+/gi, "-")}-training-history.pdf"`,
      );
      res.send(pdf);
    },
  );

  app.get("/api/coach/roster/:athleteId/goals", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
    const list = await storage.getGoalsForAthlete(athleteId, req.query.history === "true");
    res.json(list);
  });

  app.post("/api/coach/roster/:athleteId/goals", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
    const parsed = createGoalSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const goal = await storage.createGoal(athleteId, user.id, parsed.data);
    res.status(201).json(goal);
  });

  // AI-suggested target, grounded in the athlete's own historical trend --
  // returns null (not an error) if there's no history to extrapolate from
  // yet or AI isn't configured, so the form just shows no suggestion.
  app.post(
    "/api/coach/roster/:athleteId/goals/suggest",
    requireRole("coach"), requireActiveCoachPlan,
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const parsed = suggestGoalTargetSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const suggestion = await storage.suggestGoalTarget(
        athleteId,
        parsed.data.type === "exercise"
          ? { type: "exercise", exerciseId: parsed.data.exerciseId! }
          : { type: "testing", testingMetric: parsed.data.testingMetric! },
      );
      res.json(suggestion);
    },
  );

  app.delete(
    "/api/coach/roster/:athleteId/goals/:goalId",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      await storage.archiveGoal(athleteId, Number(req.params.goalId));
      res.status(204).end();
    },
  );

  // Skills-side clip review -- entirely separate from the strength-side
  // form-check video thread (see the comment on skillSessionLogs.videoUrl).
  // Only sessions where the athlete opted in to saving a clip show up here.
  app.get(
    "/api/coach/roster/:athleteId/skill-sessions",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const sessions = await storage.getSkillSessionsWithVideoForCoachAthlete(user.id, athleteId);
      res.json(sessions);
    },
  );

  // Numbers counterpart to skill-sessions above -- EVERY session (video or
  // not), with the actual sprint/mechanics metrics, for the analytics
  // page's Skills tab. Until this existed, a captured session's numbers
  // (splits/speed, hip-shoulder separation, weight transfer, rotation,
  // sequencing) were computed, saved, and then never read back anywhere --
  // only the raw clip (when one was opted into) was ever visible again.
  app.get(
    "/api/coach/roster/:athleteId/skill-session-history",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const sessions = await storage.getSkillSessionHistoryForCoachAthlete(user.id, athleteId);
      res.json(sessions);
    },
  );

  // Strength-side counterpart to skill-sessions above -- every per-set
  // form-check clip this athlete has recorded, across every exercise at
  // once. Feeds the analytics page's unified Videos tab; the two lists are
  // merged client-side rather than here since they're wholly separate
  // tables with no shared key to join on.
  app.get(
    "/api/coach/roster/:athleteId/form-check-videos",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const videos = await storage.getFormCheckVideosForCoachAthlete(user.id, athleteId);
      res.json(videos);
    },
  );

  // Persists the imageUrl VideoAnnotationDialog hands back after the coach
  // draws on a paused frame -- that dialog and its /api/coach/annotations
  // PNG-decode route are both reused as-is, this is the one Skills-specific
  // piece: where the resulting URL actually gets saved.
  app.patch(
    "/api/coach/skill-sessions/:id/annotation",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const parsed = setSkillSessionAnnotationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const updated = await storage.setSkillSessionAnnotation(
        user.id,
        Number(req.params.id),
        parsed.data.imageUrl,
      );
      if (!updated) return res.status(404).json({ message: "Skill session not found" });
      res.json(updated);
    },
  );

  // Today's readiness snapshot for the whole roster -- athletes with no
  // check-in yet for today are simply absent, not shown as "flagged".
  app.get("/api/coach/roster-wellness", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const rows = await storage.getRosterWellnessToday(user.id, todayIso());
    res.json(rows.map((r) => ({ ...r, ...computeReadiness(r) })));
  });

  // Last 7 days of the same "Flagged today" count above, one number per day
  // -- backs the dashboard stat tile's sparkline.
  app.get("/api/coach/roster-wellness-trend", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const trend = await storage.getRosterFlaggedTrend(user.id, 7);
    res.json(trend);
  });

  // Coach dashboard's "This Week" digest card -- roster-wide counts of new
  // PRs, missed workouts, and wellness flags. See getCoachWeeklyDigest's own
  // comment in storage.ts for what window each count uses and why.
  app.get("/api/coach/weekly-digest", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const digest = await storage.getCoachWeeklyDigest(user.id);
    res.json(digest);
  });

  // Coach dashboard's "Team PR Wall" card -- most recent isPr-flagged sets
  // across the whole roster. See getRecentPrsForCoach's own comment in
  // storage.ts for the join pattern and its windowDays/limit defaults.
  app.get("/api/coach/recent-prs", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const prs = await storage.getRecentPrsForCoach(user.id);
    res.json(prs);
  });

  // ---------- CARA (countable athletically-related activity) compliance ----------
  // Opt-in per coach (see caraWeeklyCapMinutes) -- most coaches never touch
  // any of this.

  app.get("/api/coach/cara/settings", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const capMinutes = await storage.getCaraCapMinutesForCoach(user.id);
    res.json({ capMinutes });
  });

  app.post("/api/coach/cara/settings", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = setCaraCapSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const row = await storage.setCaraCapMinutesForCoach(user.id, parsed.data.capMinutes);
    res.json({ capMinutes: row.caraWeeklyCapMinutes ?? null });
  });

  // Coach-adjustable sensitivity for the Skills camera tracker's fault
  // detection (sprint-tracking.ts, mechanics-tracking.ts) -- see
  // shared/skill-fault-thresholds.ts for the full field set and why these
  // exist. isCustomized tells the settings UI whether to show a "reset to
  // defaults" affordance.
  app.get("/api/coach/skill-fault-thresholds", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const result = await storage.getSkillFaultThresholdsForCoach(user.id);
    res.json(result);
  });

  app.put("/api/coach/skill-fault-thresholds", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updateSkillFaultThresholdsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const effective = await storage.updateSkillFaultThresholdsForCoach(user.id, parsed.data);
    res.json({ effective, isCustomized: true });
  });

  app.delete("/api/coach/skill-fault-thresholds", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const effective = await storage.resetSkillFaultThresholdsForCoach(user.id);
    res.json({ effective, isCustomized: false });
  });

  // ---------------- Team branding + feature toggles (white-label) ----------------

  // Any logged-in role -- a coach reads their own team's settings, an
  // athlete reads their coach's, an admin (or a Free Agent with no coach
  // yet) gets the unbranded default. See getEffectiveBrandingForUser's own
  // comment in storage.ts for the full resolution.
  // Unauthenticated on purpose -- backs the branded signup link/QR (see
  // TeamInviteCard in coach/dashboard.tsx and signup.tsx), which by
  // definition has to work before anyone's logged in. The invite code
  // itself is already exposed pre-auth the same way (it's typed into the
  // signup form), so this exposes nothing new -- only the cosmetic
  // branding fields, never anything else about the coach account.
  /**
   * The public face of a program, by coach code or team code. No account needed --
   * this is the page a parent, a recruit or a prospective athlete can open.
   *
   * Team Identity is sold as "motto, mission/About page, public contact email,
   * athlete welcome message", and until this had a page there was nothing a person
   * without an account could open at all, so a coach paid for a public contact
   * email that was not public anywhere. This is the surface that makes that true.
   *
   * Two things it does NOT do, both deliberate:
   *
   * - The motto, mission and contact email only appear when the program is actually
   *   entitled to Team Identity. The old version of this route returned every
   *   branding column for any code, paid or not, which both gave the add-on away and
   *   published fields a coach never agreed to publish.
   * - brandWelcomeMessage is never returned. It is addressed to an athlete who has
   *   joined ("welcome to the program"), not to the public, and the fact that it is
   *   in the same add-on does not make it the same audience.
   */
  app.get("/api/public/team/:code", async (req, res) => {
    const code = String(req.params.code).trim();
    // A coach code, or the program's own public address (brandSlug); see getPublicBrandingForCode.
    const coach = (await storage.getUserByCoachCode(code)) ?? (await storage.getCoachByBrandSlug(code));
    const team = coach ? null : await storage.getTeamByCode(code);
    const ownerId = coach?.role === "coach" ? coach.id : (team?.coachId ?? null);
    if (ownerId == null) return res.status(404).json({ message: "No program with that code." });

    // By the coach already resolved above, so a program reached by its slug (which the
    // code-based lookup does not know) gets its branding and not an empty page.
    const branding = coach ? await storage.getCoachBranding(ownerId) : await storage.getCoachBrandingByCode(code);
    const entitlements = await getEntitlementsForCoach(ownerId);
    res.json({
      teamName: branding?.brandTeamName ?? null,
      logoUrl: team?.brandLogoUrl ?? branding?.brandLogoUrl ?? null,
      primaryColor: team?.brandPrimaryColor ?? branding?.brandPrimaryColor ?? null,
      secondaryColor: team?.brandSecondaryColor ?? branding?.brandSecondaryColor ?? null,
      // The rest of the look rides with the colours (hasCustomColors): a visitor sees the
      // page the way an athlete on the program sees the app.
      backgroundHue: entitlements.hasCustomColors ? (branding?.brandBackgroundHue ?? null) : null,
      backgroundStrength: entitlements.hasCustomColors ? (branding?.brandBackgroundStrength ?? null) : null,
      headingFont: entitlements.hasCustomColors ? (branding?.brandHeadingFont ?? null) : null,
      motto: entitlements.hasTeamIdentity ? (branding?.brandMotto ?? null) : null,
      mission: entitlements.hasTeamIdentity ? (branding?.brandMission ?? null) : null,
      contactEmail: entitlements.hasTeamIdentity ? (branding?.brandContactEmail ?? null) : null,
      // The look options only (wordmark, background photo, corners, fonts), never the program's
      // notes, banner or athlete layout (shared/brand-extras.ts).
      brandExtras: publicBrandExtras(brandExtrasWithinEntitlements(branding?.brandExtras, entitlements)),
    });
  });

  // Effective branding for whoever's logged in -- any role, since an
  // athlete needs this to re-skin their own AppShell too, not just coaches
  // editing it. Includes .features (see getCoachFeatures) so AppShell can
  // hide nav sections a coach has turned off for their program.
  // The client reports its own IANA zone; the server does not infer one.
  // See users.timeZone's schema comment for why this exists and why IP
  // geolocation is the wrong source for it.
  //
  // Validated by asking Intl to build a formatter in the submitted zone
  // rather than checking against a list: an unknown or malformed zone
  // throws a RangeError, and a list would go stale as the tz database
  // gains zones. That also means whatever is stored is guaranteed usable by
  // the readers that format dates in it.
  app.post("/api/me/time-zone", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const parsed = setTimeZoneSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const { timeZone } = parsed.data;
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone });
    } catch {
      return res.status(400).json({ message: "Unrecognized time zone." });
    }
    // Written unconditionally. The client only calls this when its resolved
    // zone differs from the one /api/auth/me handed back, so the redundant
    // case is already filtered where the current value is actually known,
    // and re-reading the row here to filter it again would cost more than
    // the occasional no-op UPDATE it would save.
    await storage.setUserTimeZone(user.id, timeZone);
    res.json({ timeZone });
  });

  app.get("/api/branding/me", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const branding = await storage.getEffectiveBrandingForUser(user.id);
    // An athlete who chose Forge's standard look gets the program's words without its look. Only
    // this route: the emails and PDFs the server makes are the program's own documents and keep its look.
    const self = user.role === "athlete" ? await storage.getUser(user.id) : null;
    res.json(branding && self?.useStandardLook ? withoutProgramLook(branding) : branding);
  });

  /** An athlete's own choice: their program's look, or Forge's standard one (2026-11-20). */
  app.post("/api/athlete/standard-look", requireRole("athlete"), async (req, res) => {
    const parsed = z.object({ on: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "on must be true or false" });
    await storage.setUseStandardLook(currentUser(req).id, parsed.data.on);
    res.json({ useStandardLook: parsed.data.on });
  });

  // Org-wide white-label identity (name/logo/colors/motto/mission/contact/
  // welcome) -- resolved through getEffectiveCoachIds so a staff member
  // editing this always reads/writes the shared primary-coach row, never
  // their own.
  app.get("/api/coach/branding", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    const [branding, features] = await Promise.all([
      storage.getCoachBranding(coachIds[0]),
      storage.getCoachFeatures(coachIds[0]),
    ]);
    res.json({ ...branding, features });
  });

  app.patch("/api/coach/branding", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    const user = currentUser(req);
    const parsed = updateBrandingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    const entitlements = await getEntitlementsForCoach(user.id);
    // Logo and a primary color are free at every tier -- only secondaryColor
    // and the team-identity fields are gated, and silently dropped rather
    // than rejected so a Solo/Coach account editing what they're actually
    // allowed to still succeeds in one request.
    const values = { ...parsed.data };
    if (!entitlements.hasCustomColors) {
      delete values.secondaryColor;
      delete values.backgroundHue;
      delete values.backgroundStrength;
      delete values.headingFont;
    }
    if (!entitlements.hasTeamIdentity) {
      delete values.motto;
      delete values.mission;
      delete values.contactEmail;
      delete values.welcomeMessage;
      delete values.slug;
      delete values.senderName;
    }
    if (values.slug) {
      const owner = await storage.getCoachByBrandSlug(values.slug);
      if (owner && owner.id !== coachIds[0]) {
        return res.status(409).json({ message: "That team address is taken. Try another." });
      }
    }
    const updated = await storage.updateCoachBranding(coachIds[0], values);
    res.json(updated);
  });

  app.post("/api/coach/branding/logo", requireRole("coach"), requirePrimaryCoach, requireDiskSpace, (req, res) => {
    uploadTeamLogo.single("logo")(req, res, async (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : "Upload failed";
        return res.status(400).json({ message });
      }
      if (!req.file) return res.status(400).json({ message: "No image file provided" });
      const user = currentUser(req);
      const coachIds = await storage.getEffectiveCoachIds(user.id);
      const branding = await storage.updateCoachLogo(coachIds[0], `/uploads/team-logos/${req.file.filename}`);
      res.status(201).json(branding);
    });
  });

  // THE REST OF A PROGRAM'S PERSONALIZATION (shared/brand-extras.ts, 2026-11-19): terms,
  // wording, look options, the athletes' dashboard, the coach's note, the banner, the celebration
  // and the app icon. Primary coach only, like the rest of the branding. Options the program's
  // plan does not include are left out of the save rather than refused, so one request saving a
  // mix still saves what it may -- the same rule the branding PATCH follows.
  app.patch("/api/coach/branding/extras", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    const user = currentUser(req);
    const parsed = brandExtrasSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const entitlements = await getEntitlementsForCoach(user.id);
    const allowed = brandExtrasWithinEntitlements(parsed.data, entitlements);
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    const saved = await storage.updateCoachBrandExtras(coachIds[0], allowed);
    res.json({ brandExtras: saved, skipped: Object.keys(parsed.data).filter((k) => !(k in allowed)) });
  });

  // The wide wordmark and the login background photo (2026-11-19). Same public directory and
  // rules as the logo: both are drawn before sign-in, so they cannot sit behind a session.
  const brandImageUpload = (field: "wordmarkUrl" | "backgroundImageUrl") =>
    async (req: Request, res: ExpressResponse) => {
      // The plan is asked BEFORE the file is accepted, so a refused upload leaves nothing on disk.
      if (!(await getEntitlementsForCoach(currentUser(req).id)).hasCustomColors) {
        return res.status(402).json({
          message: `This comes with Full Personalization, or free on any plan of ${FULL_PERSONALIZATION_INCLUDED_AT_ATHLETES} athletes or more.`,
        });
      }
      uploadTeamLogo.single("image")(req, res, async (err: unknown) => {
        if (err) return res.status(400).json({ message: err instanceof Error ? err.message : "Upload failed" });
        if (!req.file) return res.status(400).json({ message: "No image file provided" });
        const user = currentUser(req);
        const coachIds = await storage.getEffectiveCoachIds(user.id);
        const saved = await storage.updateCoachBrandExtras(coachIds[0], { [field]: `/uploads/team-logos/${req.file.filename}` });
        res.status(201).json({ brandExtras: saved });
      });
    };
  app.post("/api/coach/branding/wordmark", requireRole("coach"), requirePrimaryCoach, requireDiskSpace, brandImageUpload("wordmarkUrl"));
  app.post("/api/coach/branding/background", requireRole("coach"), requirePrimaryCoach, requireDiskSpace, brandImageUpload("backgroundImageUrl"));

  // "Send me a test": the welcome email, dressed in the program's current brand, to the
  // coach's own inbox. The one way to see what an athlete's inbox will show without inviting
  // one. Reads the saved row, not the page's draft -- save first, then send.
  //
  // RENDERED AS THE ATHLETE, which is what the sentence above promises and what it did not do
  // (2026-10-24). It passed the signed-in coach straight through, and buildWelcomeEmail branches
  // on `user.role` FIRST -- so a coach checking what their athletes receive was shown the COACH
  // onboarding text ("start by building out your exercise bank"), correctly branded and about
  // the wrong person. The `coachName` argument was `user.name`, which that branch never reads,
  // so it looked deliberate. The greeting still uses the coach's own first name, which is right
  // for a test landing in their own inbox; the body is now the one a rostered athlete gets,
  // naming them as the coach. A Free Agent's copy is not previewable here on purpose: this
  // route exists to show a PROGRAM its own branded mail, and a Free Agent has no program.
  // A printable recruiting flyer in the program's look with a QR code to sign up under this
  // coach's join code (server/recruiting-flyer.ts). Any coach on the staff; their own code joins
  // the same program.
  app.get("/api/coach/flyer.pdf", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const coach = await storage.getUser(user.id);
    if (!coach?.coachCode) return res.status(404).json({ message: "No join code on this account yet." });
    const branding = await storage.getEffectiveBrandingForUser(user.id);
    const joinUrl = `${publicOrigin(req)}/signup?code=${encodeURIComponent(coach.coachCode)}`;
    const pdf = await buildRecruitingFlyerPdf({
      teamName: branding?.brandTeamName ?? null,
      motto: branding?.brandMotto ?? null,
      primaryColor: branding?.brandPrimaryColor ?? null,
      secondaryColor: branding?.brandSecondaryColor ?? null,
      logoBuffer: await readUploadedFile(branding?.brandLogoUrl),
      joinUrl,
      code: coach.coachCode,
    });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="recruiting-flyer.pdf"');
    res.send(pdf);
  });

  app.post("/api/coach/branding/test-email", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    const user = currentUser(req);
    if (!isEmailConfigured()) {
      return res.status(503).json({ message: "Email isn't configured on this server." });
    }
    const result = await sendEmail({
      to: user.email,
      subject: "Welcome to Forge",
      html: buildWelcomeEmail({ name: user.name, role: "athlete" }, user.name),
      brandForUserId: user.id,
    });
    if (!result.sent) return res.status(502).json({ message: "The email provider refused the send." });
    res.json({ ok: true });
  });

  app.delete("/api/coach/branding/logo", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    const user = currentUser(req);
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    const branding = await storage.updateCoachLogo(coachIds[0], null);
    res.json(branding);
  });

  // ---------------- Personal Page (exercise-page theme, paid add-on) ----------------
  // Distinct from the org branding block above: this is a coach's athletes'
  // real exercise-logging screen (client/src/pages/workout.tsx), entirely
  // gated behind hasPersonalPage -- see shared/billing-tiers.ts's
  // personal_page add-on. Unlike branding's PATCH (which silently drops
  // whichever fields aren't entitled and still saves the rest), this whole
  // feature is locked or unlocked, matching the "a normal coach can't edit
  // this at all" ask it was built for -- an underentitled PATCH is rejected
  // outright (402), not partially applied.

  app.get("/api/coach/exercise-page-theme", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    const [theme, entitlements] = await Promise.all([
      storage.getExercisePageTheme(coachIds[0]),
      getEntitlementsForCoach(user.id),
    ]);
    res.json({ theme: theme ?? {}, entitled: entitlements.hasPersonalPage });
  });

  app.patch(
    "/api/coach/exercise-page-theme",
    requireRole("coach"),
    requirePrimaryCoach,
    async (req, res) => {
      const user = currentUser(req);
      const parsed = updateExercisePageThemeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const entitlements = await getEntitlementsForCoach(user.id);
      if (!entitlements.hasPersonalPage) {
        return res.status(402).json({
          message: "Personal Page is a paid upgrade, upgrade to customize your athletes' exercise screen.",
          personalPagePaywall: true,
        });
      }
      const coachIds = await storage.getEffectiveCoachIds(user.id);
      const theme = await storage.updateExercisePageTheme(coachIds[0], parsed.data);
      res.json({ theme: theme ?? {}, entitled: true });
    },
  );

  // "Report a problem" -- available to every role from the account menu
  // (see ReportProblemDialog), not just coaches/athletes, so this is
  // requireAuth rather than requireRole. Single-step: the photo (if any)
  // and the message land together, no separate upload-then-attach dance
  // like the video routes need.
  // ---------- External waivers ----------
  //
  // Forge's own clickwrap documents are unchanged and remain what everyone accepts at signup.
  // These routes are for the school/club forms an athlete has ALREADY signed elsewhere -- see
  // shared/schema.ts's externalWaivers comment, including the part about what accepting one
  // does not do.

  const waiverKindSchema = z.enum(externalWaiverKindEnum.enumValues);

  /** Read: the athlete's own documents, or a coach's/guardian's view of theirs. */
  app.get("/api/waivers/:athleteId", requireAuth, async (req, res, next) => {
    try {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      if (!Number.isInteger(athleteId)) return res.status(400).json({ message: "Bad athlete id" });
      // An admin can read to review; everyone else needs a real relationship to the athlete.
      const allowed =
        user.role === "admin" || (await storage.canManageWaiversFor(user.id, athleteId));
      if (!allowed) return res.status(403).json({ message: "Not your athlete." });
      const waivers = await storage.listExternalWaiversForAthlete(athleteId);
      // AN ADMIN NEVER GETS A fileUrl FROM HERE, AND THAT IS THE WHOLE GATE.
      //
      // Taking the list out of the admin queue would have been cosmetic on its own: this route
      // hands back every waiver row for an athlete, res.json signs any /uploads path on the way
      // out, and an admin is allowed to call it. So an admin could read documents one athlete at
      // a time from a screen that was never meant to offer them -- the browse the queue change
      // just closed, through a different door.
      //
      // The uploader, their guardian and their coach still get the link. It is their document.
      const unrelatedAdmin = user.role === "admin" && !(await storage.canManageWaiversFor(user.id, athleteId));
      res.json({
        waivers: unrelatedAdmin ? waivers.map((w) => ({ ...w, fileUrl: "" })) : waivers,
        summary: await storage.externalWaiverSummary(athleteId),
        // Whose documents these are. A coach uploading on behalf of an athlete needs the page to
        // say the athlete's name, or the one screen in Forge where you can file somebody else's
        // medical form looks exactly like the one where you file your own.
        // An admin with no relationship gets no name, the same way they get no file: this route
        // took any user id and answered with the person's name, which turned every admin surface
        // that hands out ids into a name lookup, against admin-identity.ts (2026-10-24 audit).
        athleteName: unrelatedAdmin ? null : ((await storage.getUser(athleteId))?.name ?? null),
      });
    } catch (err) {
      next(err);
    }
  });

  /** Upload. The athlete themselves, their guardian, or their coach -- never an admin, who is
   * the one reviewing it (see canManageWaiversFor's own comment on that separation). */
  app.post(
    "/api/waivers/:athleteId",
    requireAuth,
    uploadWaiverFile.single("file"),
    async (req, res, next) => {
      try {
        const user = currentUser(req);
        const athleteId = Number(req.params.athleteId);
        if (!Number.isInteger(athleteId)) return res.status(400).json({ message: "Bad athlete id" });
        if (!(await storage.canManageWaiversFor(user.id, athleteId))) {
          return res.status(403).json({ message: "Not your athlete." });
        }
        if (!req.file) return res.status(400).json({ message: "No file received." });
        const parsed = waiverKindSchema.safeParse(req.body?.kind);
        if (!parsed.success) return res.status(400).json({ message: "Pick what kind of form this is." });
        // THE KIND HAS TO BELONG ON THIS PROFILE. The enum is every kind the table can hold;
        // the checklist is what this person is asked for, and the two were never compared here,
        // so an athlete could file an "Institutional Service Agreement (signed)" against
        // themselves and put a row in the admin queue that read as a school's signature. The
        // institutional agreement is the one kind on no checklist: it is allowed only for the
        // coach the server says owes one, filing it on their own record.
        const target = await storage.getUser(athleteId);
        if (!target) return res.status(404).json({ message: "Athlete not found." });
        const audience = documentAudienceFor({
          role: target.role,
          hasCoach: target.role === "athlete" ? await athleteHasCoach(athleteId) : false,
        });
        // "other" is the escape hatch for a form no list anticipated, on every profile.
        const allowedKinds: string[] = [...uploadableKindsFor(audience), "other"];
        if (
          parsed.data === "institutional_agreement" &&
          user.id === athleteId &&
          target.role === "coach" &&
          (await storage.getInstitutionalAgreementStatus(athleteId)).required
        ) {
          allowedKinds.push("institutional_agreement");
        }
        if (!allowedKinds.includes(parsed.data)) {
          return res.status(400).json({ message: "That kind of document does not belong on this profile." });
        }
        const waiver = await storage.createExternalWaiver({
          athleteId,
          uploadedByUserId: user.id,
          kind: parsed.data,
          fileUrl: `/uploads/waivers/${req.file.filename}`,
          issuingOrganization: typeof req.body?.issuingOrganization === "string"
            ? req.body.issuingOrganization.trim().slice(0, 200) || null
            : null,
          originalFilename: req.file.originalname?.slice(0, 200) ?? null,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          signedOn: typeof req.body?.signedOn === "string" ? req.body.signedOn || null : null,
          expiresOn: typeof req.body?.expiresOn === "string" ? req.body.expiresOn || null : null,
        });
        // READ IT NOW, DECIDE NOW. No queue.
        //
        // The model is asked three visual questions -- right kind, signed, legible -- and if all
        // three land confidently the document is accepted in this request. The parent sees a
        // green check, and no member of staff has opened their child's medical form. The file is
        // KEPT either way (see externalWaivers' schema comment: a release only covers anyone if
        // it can be produced). Anything the model cannot clear goes
        // to a person WITH the file still on disk, which is the only case where one exists.
        //
        // Awaited rather than backgrounded: the whole point is that the answer is in the reply.
        // A failure here must not lose the upload, so the row is already written above and the
        // worst case is the document sitting as pending_review, which is where it would have
        // been anyway.
        try {
          const read = await readUploadedWaiver({
            declaredKind: parsed.data,
            mimeType: req.file.mimetype,
            bytes: await fsp.readFile(req.file.path),
          });
          if (read.decision === "accepted") {
            await storage.acceptExternalWaiverFromAi({
              waiverId: waiver.id,
              verdict: read.verdict,
              issuingOrganization: read.verdict.issuingOrganization ?? null,
              signedOn: read.verdict.signedOn ?? null,
              expiresOn: read.verdict.expiresOn ?? null,
            });
            return res.status(201).json({ ...waiver, reviewStatus: "accepted", reviewSource: "ai" });
          }
          await storage.flagExternalWaiverForHuman(waiver.id, read.verdict, read.reason);
          return res.status(201).json({ ...waiver, reviewNote: read.reason });
        } catch (readErr) {
          // The upload survived; only the automatic read did not. Left pending for a person.
          console.error("waiver auto-read failed:", readErr);
          return res.status(201).json(waiver);
        }
      } catch (err) {
        next(err);
      }
    },
  );

  /** THE CHASE LIST. Who on this coach's roster is not covered. */
  app.get("/api/coach/documents-status", requireRole("coach"), async (req, res, next) => {
    try {
      res.json(await storage.documentStatusForRoster(currentUser(req).id));
    } catch (err) {
      next(err);
    }
  });

  /** Ask for what is outstanding -- one athlete, or everyone who needs something.
   *
   * ONE ASK PER ATHLETE PER DAY. The whole roster is one button, so without a floor the obvious
   * way to use this screen is to press it again whenever it still looks red -- and a parent who
   * gets the same request four times reads Forge as broken and stops reading any of them. An
   * athlete chased within the last 24 hours is skipped and counted, so the coach is told what
   * happened rather than being quietly given a smaller number.
   */
  app.post("/api/coach/documents-status/request", requireRole("coach"), async (req, res, next) => {
    try {
      const user = currentUser(req);
      const parsed = z
        .object({ athleteIds: z.array(z.number().int()).max(500).optional() })
        .safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ message: "Bad request" });

      const statuses = await storage.documentStatusForRoster(user.id);
      const wanted = parsed.data.athleteIds;
      // Omitted means "everyone outstanding" -- the mass send. An explicit list is still
      // filtered by the roster, so an id that is not this coach's simply is not there.
      const targets = statuses.filter(
        (s) => s.outstanding > 0 && (!wanted || wanted.includes(s.athleteId)),
      );

      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const alreadyChased = await storage.athletesChasedSince(
        targets.map((t) => t.athleteId),
        dayAgo,
      );

      // Per target, what actually left: an email to the athlete or their guardians, or the
      // in-app notice alone and why. The coach's toast reads these, because "asked 3 athletes"
      // when the mail provider is down and nobody opens the app is a request nobody received.
      const results: {
        athleteId: number;
        athleteName: string;
        delivery: "emailed" | "in_app_only";
        detail: "athlete" | "guardians" | "no_email" | "not_configured" | "send_failed";
      }[] = [];
      for (const target of targets) {
        if (alreadyChased.has(target.athleteId)) continue;
        const outcome = await storage.requestDocuments({
          coachId: user.id,
          athleteId: target.athleteId,
          athleteName: target.athleteName,
          missing: target.documents
            .filter((d) => d.required && d.status !== "accepted" && d.status !== "pending_review")
            .map((d) => d.label),
          origin: publicOrigin(req),
        });
        results.push({
          athleteId: target.athleteId,
          athleteName: target.athleteName,
          delivery: outcome.delivery,
          detail: outcome.detail,
        });
      }
      const sent = results.length;
      res.json({
        sent,
        skipped: targets.length - sent,
        outstanding: targets.length,
        emailed: results.filter((r) => r.delivery === "emailed").length,
        inAppOnly: results.filter((r) => r.delivery === "in_app_only").length,
        results,
      });
    } catch (err) {
      next(err);
    }
  });

  /** SEND A DOCUMENT TO YOUR ROSTER.
   *
   * A coach can put Forge's own paperwork in front of the families on their roster -- the
   * Privacy Policy before a season, the biometric consent when the camera comes out -- without
   * asking an admin to email each address. PUBLIC types only (PUBLIC_LEGAL_DOC_TYPES, the same
   * set /api/legal-documents/:type.pdf serves): a document a stranger can read on /privacy is
   * one a coach may forward; anything not public is not the coach's to distribute.
   *
   * ROSTER-SCOPED through getRosterForCoach, so per-team narrowing applies: a staff coach
   * assigned to JV emails JV. Who receives which follows getDocumentEmailRecipients -- adults
   * their own, minors' guardians about the child -- and addresses are de-duplicated, so a parent
   * with two athletes on the team gets one email. The document travels as a link to the live
   * page plus its PDF, never as an attachment (sendEmail has none) and never as pasted text (a
   * copy in an inbox is the one nobody can correct).
   *
   * Nothing is recorded against anybody. This is a copy for their records, not an acceptance.
   */
  // Keyed by the public set, so a type added there without a page is a type error here rather
  // than an email whose button lands on a 404.
  const CONSENT_PAGE_FOR_LEGAL_TYPE: Record<(typeof PUBLIC_LEGAL_DOC_TYPES)[number], string> = {
    terms_of_service: "/terms",
    privacy_policy: "/privacy",
    eula: "/eula",
    biometric_waiver: "/biometric-release",
    assumption_of_risk: "/assumption-of-risk",
    ai_terms_of_use: "/ai-terms",
    // Added with the public page, 2026-10-08. It also makes this document emailable to a
    // roster, which is the right outcome rather than a side effect: the Notice to Parent or
    // Guardian is the one document a coach has an obvious reason to send to every guardian at
    // once, and until now it was the one they could not.
    parental_notice: "/parent-notice",
  };

  /* A MINOR'S COPY GOES TO A PARENT, NEVER TO THE CHILD (2026-11-12). Until then a minor whose
   * guardian had not claimed their invite fell through to their OWN address, so "Notice to Parent
   * or Guardian" -- the one document addressed to the parent -- landed in a child's inbox, found by
   * the 500,000-account scale test. The order is: the linked guardians; else the address the minor
   * gave for a parent at signup (their unclaimed guardian invite); else nobody, counted separately
   * so the coach's toast says the parent has no address on file rather than "no email". */
  const rosterDocumentRecipients = async (roster: { id: number }[]) => {
    const recipients = await storage.getDocumentEmailRecipients(roster.map((a) => a.id));
    const byEmail = new Map<string, { name: string; athleteName: string | null }>();
    let athletesWithoutAddress = 0;
    let minorsWithoutGuardianAddress = 0;
    for (const athlete of roster) {
      const who = recipients.get(athlete.id);
      if (!who) continue;
      const guardiansWithEmail = who.guardians.filter((g) => g.email);
      const forGuardians = guardiansWithEmail.map((g) => ({ email: g.email!, name: g.name, athleteName: who.athleteName }));
      const forPending = who.pendingGuardianEmail
        ? [{ email: who.pendingGuardianEmail, name: "Parent or Guardian", athleteName: who.athleteName }]
        : [];
      const forMinor = forGuardians.length > 0 ? forGuardians : forPending;
      const forAdult = who.athleteEmail ? [{ email: who.athleteEmail, name: who.athleteName, athleteName: null }] : [];
      const targets = who.isMinor ? forMinor : forAdult;
      if (targets.length === 0 && who.isMinor) minorsWithoutGuardianAddress += 1;
      else if (targets.length === 0) athletesWithoutAddress += 1;
      for (const t of targets) {
        const key = t.email.trim().toLowerCase();
        if (!byEmail.has(key)) byEmail.set(key, { name: t.name, athleteName: t.athleteName });
      }
    }
    return { athletes: roster.length, byEmail, athletesWithoutAddress, minorsWithoutGuardianAddress };
  };

  /** Which documents a coach may send, derived from the public set rather than typed into the
   * client. Titles come from the same table the PDF and the public page use. */
  app.get("/api/coach/legal-documents/sendable", requireRole("coach"), async (_req, res, next) => {
    try {
      res.json(PUBLIC_LEGAL_DOC_TYPES.map((type) => ({ type, title: LEGAL_DOC_TITLES[type] })));
    } catch (err) {
      next(err);
    }
  });

  /** The count the confirm step shows, computed the same way the send will. */
  app.get(
    "/api/coach/legal-documents/email-roster/recipients",
    requireRole("coach"),
    async (req, res, next) => {
      try {
        const { athletes, byEmail, athletesWithoutAddress, minorsWithoutGuardianAddress } =
          await rosterDocumentRecipients(await storage.getRosterForCoach(currentUser(req).id));
        res.json({ athletes, recipients: byEmail.size, athletesWithoutAddress, minorsWithoutGuardianAddress });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    "/api/coach/legal-documents/:type/email-roster",
    requireRole("coach"),
    async (req, res, next) => {
      try {
        const user = currentUser(req);
        const type = String(req.params.type);
        if (!isPublicLegalDocType(type)) {
          return res.status(404).json({ message: "Unknown document type" });
        }
        const doc = await resolveLegalDocument(type);
        if (!doc) return res.status(404).json({ message: "Not found" });
        const title = LEGAL_DOC_TITLES[type];
        const origin = publicOrigin(req);
        const page = CONSENT_PAGE_FOR_LEGAL_TYPE[type];
        const pageLink = `${origin}${page}`;
        const pdfLink = `${origin}/api/legal-documents/${type}.pdf`;
        // The roster is the scope: getRosterForCoach applies per-team narrowing, so a staff
        // coach assigned to one team sends to that team.
        const roster = await storage.getRosterForCoach(user.id);
        const { athletes, byEmail, athletesWithoutAddress, minorsWithoutGuardianAddress } =
          await rosterDocumentRecipients(roster);

        let emailed = 0;
        let failed = 0;
        let notConfigured = false;
        for (const [email, who] of byEmail) {
          const result = await sendEmail({
            to: email,
            subject: `Forge ${title}${who.athleteName ? ` for ${who.athleteName}` : ""}`,
            brandForUserId: user.id,
            // Names a reviewed legal document by its own title.
            programWords: false,
            html: buildRosterDocumentEmail({
              recipientName: who.name,
              athleteName: who.athleteName,
              coachName: user.name ?? null,
              documentTitle: title,
              pageLink,
              pdfLink,
            }),
          });
          if (result.sent) emailed += 1;
          else {
            failed += 1;
            if (result.error === "not_configured") notConfigured = true;
          }
        }
        res.json({
          type,
          title,
          athletes,
          recipients: byEmail.size,
          emailed,
          failed,
          athletesWithoutAddress,
          minorsWithoutGuardianAddress,
          notConfigured,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /** WHAT YOU'VE AGREED TO -- the account holder's own copy of their consent ledger. See
   * storage.listConsentsForUser for the rules (latest row per type, withdrawn, stale, role words
   * for who answered). Three readers, one function: */
  /** WHAT IS STILL MISSING BEFORE THIS ACCOUNT MAY TRAIN.
   *
   * The client gates on this rather than deriving it: two copies of "may I train yet" disagree
   * silently, and the disagreement is only visible to the person it strands. Returns the
   * REQUIRED rows that still need something from them, in the order the checklist shows them,
   * so the dialog can name each one instead of saying "some documents".
   *
   * A coach is answered too -- their credentials gate supervising the same way an athlete's
   * clearance gates training -- but only an athlete is blocked today; see useDocumentGate.
   */
  app.get("/api/account/document-compliance", requireAuth, async (req, res, next) => {
    try {
      const user = req.user as any;
      const audience = documentAudienceFor({
        role: user.role,
        // An athlete with no coach is a Free Agent, which is what decides whether a
        // participation waiver is even on their checklist.
        hasCoach:
          user.role === "athlete" ? (await storage.getCoachesForAthlete(user.id)).length > 0 : false,
      });
      const summary = await storage.externalWaiverSummary(user.id);
      const statusByKind: Record<string, DocumentStatus> = {};
      for (const line of summary) statusByKind[line.kind] = line.status as DocumentStatus;
      // Beta is the same switch billing uses, so the two cannot drift apart.
      const missing = missingRequiredDocuments(audience, statusByKind, {
        beta: !ENFORCEMENT_ENABLED,
      });
      res.json({
        audience,
        complete: missing.length === 0,
        missing: missing.map((d) => ({ kind: d.kind, label: d.label, why: d.why })),
        // WHETHER A MISSING DOCUMENT ACTUALLY STOPS ANYTHING, AND IN BETA IT DOES NOT.
        //
        // The same switch billing uses, for the same reason: the checklist and the wall are two
        // different decisions. `missing` is a fact and the banner says it either way, so an
        // athlete still knows what is outstanding. Blocking them from training on it is
        // enforcement, and Forge does not enforce during beta -- "we are still in beta, build
        // the framework, but keep it free for now."
        //
        // This matters more here than it does for a price. Only medical_clearance is beta
        // deferred, so participation_waiver is outstanding for essentially every athlete on the
        // platform right now; a gate that read `complete` alone would have locked the whole
        // roster out of training the moment it shipped. The client requires this to be true
        // before it blocks anything.
        // And since 2026-12-29 never at all: MISSING_DOCUMENTS_BLOCK_TRAINING (shared/required-documents.ts).
        enforced: MISSING_DOCUMENTS_BLOCK_TRAINING,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/account/consents", requireAuth, async (req, res, next) => {
    try {
      res.json(await storage.listConsentsForUser(currentUser(req).id, { includeGivenBy: true }));
    } catch (err) {
      next(err);
    }
  });

  /** The coach's view of a rostered athlete's paperwork: type, date, current or stale. No
   * givenBy -- whether it was the parent or the child who ticked the box is the family's
   * business; "is it current" is the coach's. Scoped through getRosterAthleteForCoach like every
   * other per-athlete coach route, so per-team narrowing applies. */
  app.get("/api/coach/roster/:athleteId/consents", requireRole("coach"), async (req, res, next) => {
    try {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      if (!Number.isInteger(athleteId)) return res.status(400).json({ message: "Bad athlete id" });
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      res.json(await storage.listConsentsForUser(athleteId, { includeGivenBy: false }));
    } catch (err) {
      next(err);
    }
  });

  /** The admin review queue. Carries athlete names, deliberately -- accepting a legal document
   * about a named child without knowing which child is not review. See
   * listExternalWaiversForReview's own comment on why this is not an analytics surface. */
  app.get("/api/admin/waivers", requireRole("admin"), async (_req, res, next) => {
    try {
      // Pending only. There is no "show everything" any more -- see
      // listExternalWaiversForReview's comment on why a scrollable list of accepted documents
      // is the wrong shape for a real need.
      res.json(await storage.listExternalWaiversForReview());
    } catch (err) {
      next(err);
    }
  });

  /** What one named athlete has on file. Metadata only; opening any of it takes a grant. */
  app.get("/api/admin/waivers/athlete/:athleteId", requireRole("admin"), async (req, res, next) => {
    try {
      const athleteId = Number(req.params.athleteId);
      if (!Number.isInteger(athleteId)) return res.status(400).json({ message: "Bad athlete id" });
      res.json({
        documents: await storage.findDecidedWaiversForAthlete(athleteId),
        views: await storage.listExternalWaiverViewGrants(athleteId),
      });
    } catch (err) {
      next(err);
    }
  });

  /** Ask to open one document, once, with a reason. */
  app.post("/api/admin/waivers/:id/view-grant", requireRole("admin"), async (req, res, next) => {
    try {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const parsed = z.object({ reason: z.string().min(8).max(500) }).safeParse(req.body);
      if (!Number.isInteger(id) || !parsed.success) {
        return res.status(400).json({ message: "Say why you need to open this one." });
      }
      const grant = await storage.grantExternalWaiverView({
        waiverId: id,
        adminUserId: user.id,
        reason: parsed.data.reason,
        ipAddress: req.ip,
      });
      if (!grant) return res.status(404).json({ message: "No file to open for that document." });
      res.json(grant);
    } catch (err) {
      next(err);
    }
  });

  /** Serves the bytes exactly once and spends the grant.
   *
   * Streamed through here rather than handed out as a signed media URL: a signed URL is
   * shareable and reusable for its whole lifetime, which is right for a coach re-watching a form
   * check and wrong for a child's signed medical record. Content-Disposition inline with no
   * filename, and no-store, so it opens and is not quietly kept by a browser cache. */
  app.get("/api/admin/waivers/view/:token", requireRole("admin"), async (req, res, next) => {
    try {
      const user = currentUser(req);
      const spent = await storage.consumeExternalWaiverViewGrant(String(req.params.token), user.id);
      if (!spent) {
        return res.status(410).json({ message: "That link has already been used or has expired." });
      }
      const rel = spent.fileUrl.replace(/^\/uploads\//, "");
      if (rel.includes("..")) return res.status(400).json({ message: "Bad path." });
      res.setHeader("Cache-Control", "no-store, private");
      res.setHeader("Content-Disposition", "inline");
      res.sendFile(path.join(UPLOADS_ROOT, rel), (err) => {
        // The grant is already spent by design -- see consumeExternalWaiverViewGrant. Logged
        // rather than retried, so one missing file cannot become an unlimited re-read.
        if (err && !res.headersSent) res.status(404).json({ message: "File not found." });
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/admin/waivers/:id/review", requireRole("admin"), async (req, res, next) => {
    try {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const schema = z.object({
        decision: z.enum(["accepted", "rejected"]),
        note: z.string().max(1000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!Number.isInteger(id) || !parsed.success) {
        return res.status(400).json({ message: "Bad review request." });
      }
      const updated = await storage.reviewExternalWaiver({
        waiverId: id,
        reviewerId: user.id,
        decision: parsed.data.decision,
        note: parsed.data.note,
      });
      if (!updated) {
        // reviewExternalWaiver returns null for a rejection with no reason, which is the one
        // way this fails that is worth its own sentence: the same file comes straight back
        // otherwise.
        return res.status(400).json({ message: "Say why it was rejected, they will see it." });
      }
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/report-problem", requireAuth, reportProblemLimiter, (req, res) => {
    uploadProblemReportPhoto.single("photo")(req, res, async (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : "Upload failed";
        return res.status(400).json({ message });
      }
      const parsed = createProblemReportSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const user = currentUser(req);
      const imageUrl = req.file ? `/uploads/problem-reports/${req.file.filename}` : null;
      const report = await storage.createProblemReport(user.id, {
        message: parsed.data.message,
        imageUrl,
        path: parsed.data.path,
      });
      res.status(201).json(report);
    });
  });

  app.get("/api/admin/problem-reports", requireRole("admin"), async (req, res) => {
    const reports = await storage.listProblemReports(100, req.query.includeResolved === "1");
    res.json(reports);
  });

  // Clearing is deliberate and per-report -- nothing ages a report out of the inbox on its own.
  app.post("/api/admin/problem-reports/:id/resolve", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const ok = await storage.resolveProblemReport(id, currentUser(req).id);
    if (!ok) return res.status(404).json({ message: "Report not found, or already cleared" });
    res.json({ ok: true });
  });

  // Escape hatch for a coach/admin locked out by MFA (lost their
  // authenticator device and all their backup codes) -- see
  // storage.adminResetMfa's own comment. Surfaced as a button on the admin
  // user-management page below.
  app.post("/api/admin/users/:id/reset-mfa", requireRole("admin"), async (req, res) => {
    const userId = Number(req.params.id);
    const ok = await storage.adminResetMfa(userId);
    if (!ok) return res.status(404).json({ message: "User not found" });
    res.json({ ok: true });
  });

  // "Mark email confirmed": the support fix when a school's mail filter will not deliver Forge's
  // confirmation email, so somebody is stuck on the "Check your email" screen. It confirms the
  // account as it stands; it never reveals the address to the admin.
  app.post("/api/admin/users/:id/confirm-email", requireRole("admin"), async (req, res) => {
    const userId = Number(req.params.id);
    const ok = await storage.adminConfirmEmail(userId, currentUser(req).id);
    if (!ok) return res.status(404).json({ message: "User not found" });
    res.json({ ok: true });
  });

  // "Leave out of comparison numbers": keeps a test account's numbers out of the age-and-sport
  // averages and the strength percentile's peers. Any role; the account keeps its own numbers.
  app.post("/api/admin/users/:id/comparison-exclusion", requireRole("admin"), async (req, res) => {
    const parsed = z.object({ exclude: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Say whether to leave this account out." });
    const ok = await storage.adminSetComparisonExclusion(Number(req.params.id), parsed.data.exclude, currentUser(req).id);
    if (!ok) return res.status(404).json({ message: "User not found" });
    res.json({ ok: true, exclude: parsed.data.exclude });
  });

  // ---------- Admin user management ----------
  // A searchable/browsable directory of every account on the platform --
  // the coach/athlete "lookup" tools elsewhere in admin (billing.tsx) only
  // work if you already know the exact email, so this is the only place an
  // admin can find an account from a partial name/email, or just browse.
  app.get("/api/admin/users", requireRole("admin"), async (req, res) => {
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const roleParam = typeof req.query.role === "string" ? req.query.role : undefined;
    const role =
      roleParam && ["coach", "athlete", "admin", "guardian"].includes(roleParam)
        ? (roleParam as "coach" | "athlete" | "admin" | "guardian")
        : undefined;
    const rows = await storage.getUsersForAdmin({ search, role });
    res.json({ users: rows, limit: storage.USER_SEARCH_LIMIT });
  });

  app.get("/api/admin/users/:id", requireRole("admin"), async (req, res) => {
    const userId = Number(req.params.id);
    const detail = await storage.getUserDetailForAdmin(userId);
    if (!detail) return res.status(404).json({ message: "User not found" });
    res.json(detail);
  });

  // Corrects a mis-set role (e.g. someone who signed up as the wrong role,
  // or provisioning a new admin) -- excludes "guardian" on purpose, same as
  // storage.setUserRole's own type: a guardian account carries family-group
  // linkage that a bare role flip would leave dangling, so that conversion
  // (if it's ever needed) belongs in its own dedicated flow, not this
  // generic one. An admin can't demote their own account here -- that's a
  // lockout waiting to happen with no one else in the room to undo it.
  app.patch("/api/admin/users/:id/role", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const userId = Number(req.params.id);
    if (userId === user.id) {
      return res.status(400).json({ message: "You can't change your own role" });
    }
    const schema = z.object({ role: z.enum(["coach", "athlete", "admin"]) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "role must be coach, athlete, or admin" });
    }
    const target = await storage.getUser(userId);
    if (!target) return res.status(404).json({ message: "User not found" });
    if (target.role === "guardian") {
      return res.status(400).json({
        message: "Guardian accounts can't be converted here, their family-group linkage needs its own flow",
      });
    }
    const updated = await storage.setUserRole(userId, parsed.data.role);
    // What the new role can no longer read but the card is still paying for. Named on the
    // screen where the change was made, because nothing else in Forge would ever mention it
    // again -- see setUserRole on why this is reported rather than cancelled.
    res.json({ id: updated.id, role: updated.role, strandedBilling: updated.strandedBilling ?? [] });
  });

  app.put("/api/coach/features", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updateCoachFeaturesSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const effective = await storage.updateCoachFeatures(user.id, parsed.data);
    res.json(effective);
  });

  app.get("/api/coach/cara/compliance", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const weekStart = startOfWeek(new Date());
    const weekEnd = addWeeks(weekStart, 1);
    const report = await storage.getCaraComplianceForCoach(user.id, weekStart, weekEnd);
    res.json(report ?? { capMinutes: null, athletes: [] });
  });

  // Audit-ready export of the compliance dashboard's underlying data --
  // defaults to the last 12 weeks (a season-sized window) since an auditor
  // wants a real record to hand over, not just this week's live snapshot.
  // ?from=YYYY-MM-DD&to=YYYY-MM-DD overrides the range.
  function resolveCaraExportRange(req: any) {
    const to = req.query.to ? new Date(String(req.query.to)) : new Date();
    const from = req.query.from
      ? new Date(String(req.query.from))
      : addWeeks(startOfWeek(to), -12);
    return { from, to };
  }

  app.get("/api/coach/cara/compliance-report.csv", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const { from, to } = resolveCaraExportRange(req);
    const breakdown = await storage.getCaraWeeklyBreakdownForCoach(user.id, from, to);
    if (!breakdown) return res.status(404).json({ message: "CARA tracking is not turned on" });
    const csv = buildCaraComplianceCsv(breakdown.sessions);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="cara-compliance-${to.toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  });

  app.get("/api/coach/cara/compliance-report.pdf", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const { from, to } = resolveCaraExportRange(req);
    const breakdown = await storage.getCaraWeeklyBreakdownForCoach(user.id, from, to);
    if (!breakdown) return res.status(404).json({ message: "CARA tracking is not turned on" });
    const pdf = await buildCaraCompliancePdf({
      coachName: user.name,
      from,
      to,
      capMinutes: breakdown.capMinutes,
      weeks: breakdown.weeks,
      sessions: breakdown.sessions,
    });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="cara-compliance-${to.toISOString().slice(0, 10)}.pdf"`);
    res.send(pdf);
  });

  app.get(
    "/api/coach/cara/:athleteId/history",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const weekStart = startOfWeek(new Date());
      const weekEnd = addWeeks(weekStart, 1);
      const sessions = await storage.getCaraSessionsForAthlete(athleteId, weekStart, weekEnd);
      res.json(sessions);
    },
  );

  app.post("/api/coach/cara/manual-log", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = logCaraActivitySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const onRoster = await storage.getRosterAthleteForCoach(user.id, parsed.data.athleteId);
    if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
    const startedAt = new Date(parsed.data.startedAt);
    const endedAt = new Date(parsed.data.endedAt);
    if (Number.isNaN(startedAt.getTime()) || Number.isNaN(endedAt.getTime()) || endedAt <= startedAt) {
      return res.status(400).json({ message: "Invalid start/end time" });
    }
    const session = await storage.logManualCaraActivity(user.id, {
      athleteId: parsed.data.athleteId,
      activityType: parsed.data.activityType,
      startedAt,
      endedAt,
      note: parsed.data.note,
    });
    res.status(201).json(session);
  });

  app.get(
    "/api/coach/roster/:athleteId/wellness-history",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const history = await storage.getWellnessHistoryForAthlete(athleteId);
      res.json(history.map((h) => ({ ...h, ...computeReadiness(h) })));
    },
  );

  app.get(
    "/api/coach/roster/:athleteId/trophies",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const trophies = await storage.getTrophiesForAthlete(athleteId);
      res.json(trophies);
    },
  );

  // The athlete's answers to the program's own check-in questions, last two weeks.
  app.get(
    "/api/coach/roster/:athleteId/program-checkin-answers",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const to = todayIso();
      const from = new Date(Date.now() - PROGRAM_ANSWER_HISTORY_DAYS * MS_PER_DAY).toISOString().slice(0, 10);
      res.json(await storage.getProgramCheckinAnswers(athleteId, from, to));
    },
  );

  app.get(
    "/api/coach/roster/:athleteId/program-trophies",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      res.json(await storage.programTrophyDefinitionsForAthlete(athleteId));
    },
  );

  // Current acute:chronic workload ratio for every roster athlete with any
  // logged training in the last 28 days -- an athlete with nothing logged
  // is simply absent, same "absent means no data yet" convention as
  // roster-wellness above, not shown as flagged.
  app.get("/api/coach/roster-acwr", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const rows = await storage.getRosterAcwrSummary(user.id);
    res.json(rows);
  });

  // Last 7 days of daily training load per roster athlete -- backs the
  // roster table's per-row trend sparkline. One batched query for the
  // whole roster (see getRosterLoadTrend) rather than one request per row.
  // Serialized as an object keyed by athleteId since a Map isn't JSON-safe.
  app.get("/api/coach/roster-load-trend", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const trend = await storage.getRosterLoadTrend(user.id);
    res.json(Object.fromEntries(trend));
  });

  app.get(
    "/api/coach/roster/:athleteId/acwr-history",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const schema = z.object({ days: z.coerce.number().min(14).max(180).optional() });
      const parsed = schema.safeParse(req.query);
      const history = await storage.getAcwrHistoryForAthlete(
        athleteId,
        parsed.success ? parsed.data.days : undefined,
      );
      res.json(history);
    },
  );

  app.get(
    "/api/coach/roster/:athleteId/weekly-load",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const schema = z.object({ weeks: z.coerce.number().min(4).max(52).optional() });
      const parsed = schema.safeParse(req.query);
      const series = await storage.getWeeklyLoadForAthlete(
        user.id,
        athleteId,
        parsed.success ? parsed.data.weeks : undefined,
      );
      res.json(series);
    },
  );

  app.get(
    "/api/coach/roster/:athleteId/muscle-load",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const onRoster = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!onRoster) return res.status(404).json({ message: "Athlete not found" });
      const schema = z.object({ days: z.coerce.number().min(1).max(180).optional() });
      const parsed = schema.safeParse(req.query);
      const tally = await storage.getMuscleLoadForAthlete(
        user.id,
        athleteId,
        parsed.success ? parsed.data.days : undefined,
      );
      res.json(tally);
    },
  );

  // Read-only -- the AI chat coach is never a private, unsupervised channel:
  // a coach can always read the full transcript of any athlete on their
  // roster, the same way they can read workout comments.
  app.get("/api/coach/roster/:athleteId/chat", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const messages = await storage.getChatMessagesForCoachAthlete(user.id, athleteId);
    if (messages === null) return res.status(404).json({ message: "Athlete not found" });
    res.json(messages);
  });

  // Same isolation + weekly-cache pattern as /api/athlete/digest -- its own
  // lazily-fetched endpoint so a slow/unconfigured AI call never blocks the
  // coach dashboard, and only ever generates (and notifies) once per coach
  // per week.
  app.get("/api/coach/digest", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    // Fired by the dashboard on its own, so an unpaid program gets null (what it already gets
    // with no AI configured) and never a rendered error.
    if (!(await coachMayUseOwnTools(user.id))) return res.json(null);
    const { digest, isNew } = await storage.getOrCreateCoachDigest(user.id);
    if (isNew && digest) {
      await notifyUser(
        user.id,
        "digest",
        "Your Weekly Roster Summary",
        digest.digest,
        "/coach/roster",
      );
    }
    res.json(digest ? { digest: digest.digest } : null);
  });

  // Lazily computed on each request (no background job) -- see
  // getInactiveAthletesForCoach for how lastActivityAt + last workout log
  // date are combined into a single staleness signal per athlete.
  app.get("/api/coach/inactive-athletes", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const inactive = await storage.getInactiveAthletesForCoach(user.id);
    res.json(inactive);
  });

  app.post(
    "/api/coach/roster/:athleteId/nudge",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
      if (!athlete) return res.status(404).json({ message: "Athlete not found" });

      await notifyUser(
        athleteId,
        "reengagement",
        `${user.name} misses you at training`,
        `It's been a few days since your last session. Hop back in whenever you're ready -- your coach is cheering you on.`,
        "/athlete",
      );
      res.status(204).end();
    },
  );

  // Bulk version of the single-athlete /nudge route above, scoped to
  // whoever on the roster hasn't logged today's wellness check-in yet
  // (same "missing means absent, not a real zero" roster/wellness join as
  // getRosterWellnessToday, which is what the roster page's own coverage
  // count is built from -- so this always nudges exactly who the coach sees
  // as outstanding). One notifyUser per athlete via notifyEach, so one
  // athlete's bad push token/email can't stop the rest from being nudged.
  app.post("/api/coach/roster/nudge-wellness", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const today = todayIso();
    // FILTERED, and this is the site that decided the default had to move rather than the call
    // sites: `missing` is the roster minus whoever checked in today, and a PARKED athlete never
    // checks in, so every one of them was guaranteed a push AND an email every time a coach tapped
    // this -- the only surface here where the hazard is certain rather than likely.
    const [roster, checkedInToday] = await Promise.all([
      storage.getRosterForCoach(user.id),
      storage.getRosterWellnessToday(user.id, today),
    ]);
    const checkedInIds = new Set(checkedInToday.map((w) => w.athleteId));
    const missing = roster.filter((a) => !checkedInIds.has(a.id));

    await notifyEach(missing, (athlete) =>
      notifyUser(
        athlete.id,
        "wellness_nudge",
        "Log today's wellness check-in",
        `${user.name} noticed you haven't logged today's wellness check-in yet -- it only takes a minute.`,
        "/athlete",
      ),
    );

    res.json({ nudged: missing.length });
  });

  app.get("/api/coach/teams", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const teamList = await storage.getTeamsForCoach(user.id);
    res.json(teamList);
  });

  app.post("/api/coach/teams", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ name: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const team = await storage.createTeam(user.id, parsed.data.name);
    res.status(201).json(team);
  });

  // assertOwnsTeam guards all three routes below -- none of them previously
  // checked that :id was a team the calling coach (or their staff) actually
  // owns, so any authenticated coach could add/remove members on, or
  // delete, another coach's team just by guessing/incrementing the id.
  // getTeamsForCoach is already staff-widened, so this covers assistant
  // coaches for free.
  async function assertOwnsTeam(coachId: number, teamId: number) {
    const teams = await storage.getTeamsForCoach(coachId);
    return teams.some((t) => t.id === teamId);
  }

  // Per-team coach assignment (see teamCoaches in shared/schema.ts for the
  // rules). Primary coach only: they are the one who can see the whole
  // staff, and letting an assigned coach widen their own assignment would
  // make the scoping decorative. Every id must already be on this staff --
  // otherwise this route is a way to hand an outside coach a team.
  app.put("/api/coach/teams/:id/coaches", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const teamId = Number(req.params.id);
    if (!(await assertOwnsTeam(user.id, teamId))) {
      return res.status(404).json({ message: "Team not found" });
    }
    const schema = z.object({ coachIds: z.array(z.number().int().positive()).max(200) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const staff = await storage.getStaffForCoach(user.id);
    if (staff.primaryCoachId !== user.id) {
      return res.status(403).json({ message: "Only the primary coach can assign coaches to a team" });
    }
    const onStaff = new Set([staff.primaryCoachId, ...staff.staff.map((s) => s.id)]);
    const stranger = parsed.data.coachIds.find((id) => !onStaff.has(id));
    if (stranger !== undefined) {
      return res.status(400).json({ message: "That coach is not on your staff" });
    }
    const coachIds = await storage.setTeamCoaches(teamId, parsed.data.coachIds);
    res.json({ coachIds });
  });

  app.post("/api/coach/teams/:id/members", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const teamId = Number(req.params.id);
    if (!(await assertOwnsTeam(user.id, teamId))) {
      return res.status(404).json({ message: "Team not found" });
    }
    const schema = z.object({ athleteId: z.number() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    // addAthleteToTeam does no validation of its own -- without this, any
    // coach could add an arbitrary user id (another coach's athlete, a Free
    // Agent) to their team, and every team view from then on (roster list,
    // challenges progress, microcycle plan) leaks that athlete's real name
    // and training data to a coach who was never actually assigned to them.
    const onRoster = await storage.getRosterAthleteForCoach(user.id, parsed.data.athleteId);
    if (!onRoster) {
      return res.status(400).json({ message: "Athlete not on your roster" });
    }
    const member = await storage.addAthleteToTeam(teamId, parsed.data.athleteId);
    res.status(201).json(member);
  });

  // Bulk counterpart -- see storage.bulkAddAthletesToTeam's own comment for
  // why the roster page's "select all, add to team" needs this instead of
  // firing the single-athlete route above once per selection.
  app.post("/api/coach/teams/:id/members/bulk", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const teamId = Number(req.params.id);
    if (!(await assertOwnsTeam(user.id, teamId))) {
      return res.status(404).json({ message: "Team not found" });
    }
    const schema = z.object({ athleteIds: z.array(z.number()).min(1).max(5000) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const result = await storage.bulkAddAthletesToTeam(user.id, teamId, parsed.data.athleteIds);
    res.status(201).json(result);
  });

  app.delete(
    "/api/coach/teams/:id/members/:athleteId",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const teamId = Number(req.params.id);
      const athleteId = Number(req.params.athleteId);
      if (!(await assertOwnsTeam(user.id, teamId))) {
        return res.status(404).json({ message: "Team not found" });
      }
      await storage.removeAthleteFromTeam(teamId, athleteId);
      res.status(204).end();
    },
  );

  app.delete("/api/coach/teams/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const teamId = Number(req.params.id);
    if (!(await assertOwnsTeam(user.id, teamId))) {
      return res.status(404).json({ message: "Team not found" });
    }
    await storage.deleteTeam(teamId);
    res.status(204).end();
  });

  // A single team's own branding override -- see teams.brand* columns'
  // own comment for the field-by-field fallback to the org-wide branding.
  // Same assertOwnsTeam guard as every other team-scoped route above.
  // Gated behind hasMultiTeam: a single-team coach never needs a
  // per-team override since the org-wide branding already covers them.
  app.patch("/api/coach/teams/:id/branding", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const teamId = Number(req.params.id);
    if (!(await assertOwnsTeam(user.id, teamId))) {
      return res.status(404).json({ message: "Team not found" });
    }
    if (!(await getEntitlementsForCoach(user.id)).hasMultiTeam) {
      return res.status(402).json({ message: "Per-team branding comes with a plan above 20 athletes." });
    }
    const parsed = updateTeamBrandingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const team = await storage.updateTeamBranding(teamId, parsed.data);
    res.json(team);
  });

  app.post("/api/coach/teams/:id/branding/logo", requireRole("coach"), (req, res) => {
    uploadTeamBrandingLogo.single("logo")(req, res, async (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : "Upload failed";
        return res.status(400).json({ message });
      }
      const user = currentUser(req);
      const teamId = Number(req.params.id);
      if (!(await assertOwnsTeam(user.id, teamId))) {
        return res.status(404).json({ message: "Team not found" });
      }
      if (!(await getEntitlementsForCoach(user.id)).hasMultiTeam) {
        return res.status(402).json({ message: "Per-team branding comes with a plan above 20 athletes." });
      }
      if (!req.file) return res.status(400).json({ message: "No image file provided" });
      const team = await storage.updateTeamLogo(teamId, `/uploads/team-branding/${req.file.filename}`);
      res.status(201).json(team);
    });
  });

  app.delete("/api/coach/teams/:id/branding/logo", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const teamId = Number(req.params.id);
    if (!(await assertOwnsTeam(user.id, teamId))) {
      return res.status(404).json({ message: "Team not found" });
    }
    if (!(await getEntitlementsForCoach(user.id)).hasMultiTeam) {
      return res.status(402).json({ message: "Per-team branding comes with a plan above 20 athletes." });
    }
    const team = await storage.updateTeamLogo(teamId, null);
    res.json(team);
  });

  // ---------------- Coach & Athlete: Team challenges (squad quests) ----------------
  // Team-scoped, not individual -- the whole roster on a team pools its
  // effort toward one shared number, sitting alongside (not replacing) the
  // existing per-athlete leaderboard.

  app.get("/api/coach/team-challenges", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const challenges = await storage.getTeamChallengesForCoach(user.id);
    const withProgress = await Promise.all(
      challenges.map(async (c) => ({ ...c, progress: await storage.computeTeamChallengeProgress(c) })),
    );
    res.json(withProgress);
  });

  app.post("/api/coach/teams/:id/challenges", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const teamId = Number(req.params.id);
    if (!(await assertOwnsTeam(user.id, teamId))) {
      return res.status(404).json({ message: "Team not found" });
    }
    const parsed = createTeamChallengeSchema.safeParse({ ...req.body, teamId });
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const challenge = await storage.createTeamChallenge({
      teamId,
      title: parsed.data.title,
      metric: parsed.data.metric,
      targetValue: parsed.data.targetValue ?? null,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
    });
    res.status(201).json(challenge);
  });

  app.delete("/api/coach/team-challenges/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const challengeId = Number(req.params.id);
    const challenge = await storage.getTeamChallengeById(challengeId);
    if (!challenge || !(await assertOwnsTeam(user.id, challenge.teamId))) {
      return res.status(404).json({ message: "Challenge not found" });
    }
    await storage.deleteTeamChallenge(challengeId);
    res.status(204).end();
  });

  app.get("/api/athlete/team-challenges", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const challenges = await storage.getTeamChallengesForAthlete(user.id);
    // Coach's dashboard genuinely needs the full roster breakdown; this
    // athlete-facing "Squad Quests" card is a compact at-a-glance widget
    // (see squad-quests.tsx) that renders perAthlete unbounded with no
    // pagination -- top 10 (already sorted by contribution) instead of the
    // whole team, which on a real 10k-member team was a 2MB response and
    // 10,000+ rendered rows for every single athlete's dashboard load.
    // Teammates appear as the athlete leaderboard shows them -- first name and last initial,
    // no user id -- for the reason leaderboardDisplayName gives: a team code on a flyer is a
    // roster seat, and this card handed a stranger holding one every teammate's full name and
    // id (2026-10-24 audit). The viewer's own row keeps their name.
    const withProgress = await Promise.all(
      challenges.map(async (c) => {
        const progress = await storage.computeTeamChallengeProgress(c);
        const perAthlete = progress.perAthlete.slice(0, 10).map((a) => ({
          name: a.athleteId === user.id ? a.name : leaderboardDisplayName(a.name),
          contribution: a.contribution,
          isYou: a.athleteId === user.id,
        }));
        return { ...c, progress: { ...progress, perAthlete } };
      }),
    );
    res.json(withProgress);
  });

  // ---------------- Coach: Game days + microcycle planning ----------------
  // A team's competition schedule, and a planning grid that lays out every
  // athlete's training in the window around one game day, labeled by offset
  // (GD-3, GD-1, Game Day, GD+1) -- so a coach can see the whole squad's
  // taper-in/recover-out structure at a glance instead of scanning each
  // athlete's calendar separately.

  app.get("/api/coach/team-game-days", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const gameDays = await storage.getTeamGameDaysForCoach(user.id);
    res.json(gameDays);
  });

  app.post("/api/coach/teams/:id/game-days", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const teamId = Number(req.params.id);
    if (!(await assertOwnsTeam(user.id, teamId))) {
      return res.status(404).json({ message: "Team not found" });
    }
    const parsed = createTeamGameDaySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const gameDay = await storage.createTeamGameDay(
      teamId,
      parsed.data.date,
      parsed.data.opponent || null,
      parsed.data.notes || null,
    );
    res.status(201).json(gameDay);
  });

  app.delete("/api/coach/team-game-days/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const gameDayId = Number(req.params.id);
    const gameDay = await storage.getTeamGameDayById(gameDayId);
    if (!gameDay || !(await assertOwnsTeam(user.id, gameDay.teamId))) {
      return res.status(404).json({ message: "Game day not found" });
    }
    await storage.deleteTeamGameDay(gameDayId);
    res.status(204).end();
  });

  app.get(
    "/api/coach/teams/:id/game-days/:gameDayId/microcycle",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const teamId = Number(req.params.id);
      const gameDayId = Number(req.params.gameDayId);
      if (!(await assertOwnsTeam(user.id, teamId))) {
        return res.status(404).json({ message: "Team not found" });
      }
      const querySchema = z.object({
        daysBefore: z.coerce.number().int().min(0).max(13).optional(),
        daysAfter: z.coerce.number().int().min(0).max(6).optional(),
      });
      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const plan = await storage.getMicrocyclePlanForTeam(
        user.id,
        teamId,
        gameDayId,
        parsed.data.daysBefore,
        parsed.data.daysAfter,
      );
      if (!plan) {
        return res.status(404).json({ message: "Game day not found" });
      }
      res.json(plan);
    },
  );

  // ---------------- Coach & Athlete: Team board ----------------
  // A single shared board per coach, visible to the coach and every athlete
  // on their roster -- deliberately not private 1:1 messaging.

  app.get("/api/coach/team-board", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const posts = await storage.getTeamBoardPosts(user.id);
    res.json(posts);
  });

  app.post("/api/coach/team-board", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = createTeamPostSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const post = await storage.createTeamPost(
      user.id,
      user.id,
      parsed.data.body,
      parsed.data.isAnnouncement,
    );

    // Announcements deliberately ignore each athlete's notification prefs --
    // this is the one path meant for "practice moved" style emergencies, so
    // it only fires when the coach explicitly opts a post in (default off).
    if (parsed.data.isAnnouncement) {
      // FILTERED: an announcement fires with bypassEmailPref AND bypassPushCategoryPref, so a
      // parked athlete was getting every "practice moved" email all off season with their own
      // notification preferences deliberately overridden -- the one path in the app that cannot be
      // turned off from the receiving end.
      const roster = await storage.getRosterForCoach(user.id);
      await notifyEach(roster, (athlete) =>
        notifyUser(
          athlete.id,
          "announcement",
          `📢 Announcement from ${user.name}`,
          parsed.data.body,
          "/athlete/team-board",
          { bypassEmailPref: true, bypassPushCategoryPref: true },
        ),
      );
    } else {
      // Regular posts still surface in the bell/push inbox for everyone
      // else on the shared board -- just never by email, since a post here
      // is routine, not urgent, unlike an announcement.
      const roster = await storage.getRosterForCoach(user.id);
      await notifyEach(roster, (athlete) =>
        notifyUser(
          athlete.id,
          "team_board",
          `New Team Board post from ${user.name}`,
          parsed.data.body,
          "/athlete/team-board",
          { skipEmail: true },
        ),
      );
    }

    res.status(201).json(post);
  });

  app.get("/api/coach/team-board/unread", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const hasUnread = await storage.getTeamBoardHasUnread(user.id, user.id);
    res.json({ hasUnread });
  });

  app.post("/api/coach/team-board/read", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    await storage.markTeamBoardRead(user.id);
    res.status(204).end();
  });

  app.get("/api/athlete/team-board", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const coaches = await storage.getCoachesForAthlete(user.id);
    const coach = coaches[0];
    if (!coach) return res.status(404).json({ message: "You're not linked to a coach yet." });
    const posts = await storage.getTeamBoardPosts(coach.id);
    res.json(posts);
  });

  app.post("/api/athlete/team-board", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const coaches = await storage.getCoachesForAthlete(user.id);
    const coach = coaches[0];
    if (!coach) return res.status(404).json({ message: "You're not linked to a coach yet." });
    const parsed = createTeamPostSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    // Announcements are coach-only -- ignore the field entirely here rather
    // than trusting the client to not send it.
    const post = await storage.createTeamPost(coach.id, user.id, parsed.data.body, false);

    // Same shared-board broadcast as the coach-side route above: everyone
    // else watching this board gets a bell/push notification, never email.
    const roster = await storage.getRosterForCoach(coach.id);
    const otherRecipients = [
      { id: coach.id, link: "/coach/team-board" },
      ...roster.filter((a) => a.id !== user.id).map((a) => ({ id: a.id, link: "/athlete/team-board" })),
    ];
    await notifyEach(otherRecipients, (r) =>
      notifyUser(
        r.id,
        "team_board",
        `New Team Board post from ${user.name}`,
        parsed.data.body,
        r.link,
        { skipEmail: true },
      ),
    );

    res.status(201).json(post);
  });

  app.get("/api/athlete/team-board/unread", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const coaches = await storage.getCoachesForAthlete(user.id);
    const coach = coaches[0];
    if (!coach) return res.json({ hasUnread: false });
    const hasUnread = await storage.getTeamBoardHasUnread(user.id, coach.id);
    res.json({ hasUnread });
  });

  app.post("/api/athlete/team-board/read", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    await storage.markTeamBoardRead(user.id);
    res.status(204).end();
  });

  // ---------------- Coach: Assignments ----------------

  app.get("/api/coach/assignments", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getAssignmentsForCoach(user.id);
    res.json(list);
  });

  app.post("/api/coach/assignments", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = insertAssignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const usable = await storage.getProgramIfUsableByCoach(user.id, parsed.data.programId);
    if (!usable) return res.status(404).json({ message: "Program not found" });
    // A return-to-training program needs the clinician clearance, ticked in the season setup step.
    if (await refusedReturnToTrainingWithoutSetup(user.id, parsed.data.programId, res)) return;

    // INCLUDING HELD: a MEMBERSHIP check, not a current-squad view. Filtering here would
    // answer "Athlete not on your roster" about somebody sitting on the coach's own screen
    // under "On hold" -- a wrong explanation is worse than a missing one. The refusal a parked
    // seat earns comes from assertSeatIsNotHeld, which names the hold and the return date.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    const rosterIds = new Set(roster.map((a) => a.id));
    const invalidAthlete = parsed.data.athletes.find((a) => !rosterIds.has(a.athleteId));
    if (invalidAthlete) {
      return res.status(400).json({ message: "Athlete not on your roster" });
    }

    const result = await storage.createAssignment(
      user.id,
      parsed.data.programId,
      parsed.data.athletes,
      parsed.data.startDate,
      parsed.data.dateOverrides,
      parsed.data.durationWeeks,
    );
    res.status(201).json(result);
  });

  // ---------------- Coach: self-training ("My Training") ----------------
  // Mirrors /api/admin/my/* exactly -- a coach training under their own
  // program, on their own calendar, same as an admin. getCalendarForAthlete/
  // getWorkoutDayDetail/submitWorkoutLog/updateUserPreferences don't care
  // what role the id belongs to, so these are thin role-gated wrappers.

  app.get("/api/coach/my/calendar", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ start: z.string(), end: z.string() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "start and end query params required" });
    }
    const entries = await storage.getCalendarForAthlete(
      user.id,
      parsed.data.start,
      parsed.data.end,
    );
    res.json(entries);
  });

  app.get("/api/coach/my/calendar-link", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const token = await storage.getOrCreateCalendarToken(user.id);
    res.json({ token });
  });

  app.get("/api/coach/my/day", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      assignmentId: z.coerce.number(),
      programDayId: z.coerce.number(),
      date: z.string(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "Missing or invalid query params" });
    }
    const detail = await storage.getWorkoutDayDetail(
      user.id,
      parsed.data.assignmentId,
      parsed.data.programDayId,
      parsed.data.date,
    );
    if (!detail) return res.status(404).json({ message: "Workout not found" });
    res.json(detail);
  });

  app.post("/api/coach/my/log", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = submitWorkoutLogSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const log = await storage.submitWorkoutLog(user.id, parsed.data);
    if (!log) return res.status(404).json({ message: "Assignment not found" });
    res.status(200).json(log);
  });

  app.patch("/api/coach/my/preferences", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updatePreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateUserPreferences(user.id, parsed.data);
    res.json(await toPublicUserWithSections(updated));
  });

  // Self-assignment: coachId and athleteId are both the coach's own id.
  // Deliberately bypasses the roster-membership check that guards
  // /api/coach/assignments -- a coach is never on their own roster, so
  // that check would always fail here. getProgramIfUsableByCoach already
  // covers the real authorization question: their own program, or any
  // Forge-official one.
  app.post("/api/coach/my/assignments", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      programId: z.number(),
      startDate: z.string(),
      durationWeeks: z.number().int().min(1).max(12).default(1),
      dateOverrides: z.record(z.string(), z.string()).optional(),
      trainingWeekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
      correctivesEnabled: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const usable = await storage.getProgramIfUsableByCoach(user.id, parsed.data.programId);
    if (!usable) return res.status(404).json({ message: "Program not found" });
    // A return-to-training program needs the clinician clearance, ticked in the season setup step.
    if (await refusedReturnToTrainingWithoutSetup(user.id, parsed.data.programId, res)) return;

    let dateOverrides = parsed.data.dateOverrides;
    if (parsed.data.trainingWeekdays && parsed.data.trainingWeekdays.length > 0) {
      const schedule = await storage.getProgramSchedule(
        parsed.data.programId,
        parsed.data.startDate,
        parsed.data.trainingWeekdays,
      );
      dateOverrides = Object.fromEntries(schedule.map((d) => [String(d.programDayId), d.defaultDate]));
    }

    const result = await storage.createAssignment(
      user.id,
      parsed.data.programId,
      [{ athleteId: user.id, correctivesEnabled: parsed.data.correctivesEnabled }],
      parsed.data.startDate,
      dateOverrides,
      parsed.data.durationWeeks,
    );
    res.status(201).json(result);
  });

  app.get("/api/coach/assignments/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const assignment = await storage.getAssignmentForCoach(user.id, id);
    if (!assignment) return res.status(404).json({ message: "Assignment not found" });
    res.json(assignment);
  });

  app.patch("/api/coach/assignments/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await storage.getAssignmentForCoach(user.id, id);
    if (!owned) return res.status(404).json({ message: "Assignment not found" });
    const parsed = updateAssignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateAssignment(id, parsed.data);
    res.json(updated);
  });

  // ---------------- Coach: Calendar ----------------

  app.get("/api/coach/calendar", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      start: z.string(),
      end: z.string(),
      athleteId: z.coerce.number().optional(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "start and end query params required" });
    }
    const entries = await storage.getCalendarForCoach(
      user.id,
      parsed.data.start,
      parsed.data.end,
      parsed.data.athleteId,
    );
    res.json(entries);
  });

  app.get("/api/coach/day-briefing", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ date: z.string() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "date query param required" });
    }
    const briefing = await storage.getDayBriefingForCoach(user.id, parsed.data.date);
    res.json(briefing);
  });

  app.get("/api/coach/program-days/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const day = await storage.getProgramDayForCoachView(user.id, id);
    if (!day) return res.status(404).json({ message: "Day not found" });
    res.json(day);
  });

  app.put("/api/coach/program-days/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const existing = await storage.getProgramDayForCoach(user.id, id);
    if (!existing) return res.status(404).json({ message: "Day not found" });
    const parsed = updateProgramDaySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.updateProgramDay(id, parsed.data, user.id);
    const updated = await storage.getProgramDayForCoach(user.id, id);
    res.json(updated);
  });

  // The position and team layers on an athlete's assigned day (2026-11-22), for the coach's day
  // dialog: what the athlete sees swapped and added, labeled. Read-only.
  app.get("/api/coach/assignments/:assignmentId/days/:programDayId/layers", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const assignmentId = Number(req.params.assignmentId);
    const programDayId = Number(req.params.programDayId);
    if (!Number.isInteger(assignmentId) || !Number.isInteger(programDayId)) {
      return res.status(400).json({ message: "Bad assignment or day id" });
    }
    const layers = await storage.getAssignmentDayLayersForCoach(user.id, assignmentId, programDayId);
    if (!layers) return res.status(404).json({ message: "Assignment not found" });
    res.json(layers);
  });

  // ---------------- Coach: Correctives ----------------

  app.get(
    "/api/coach/assignments/:assignmentId/days/:programDayId/correctives",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const programDayId = Number(req.params.programDayId);
      const owned = await storage.getAssignmentForCoach(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Assignment not found" });
      const correctives = await storage.getCorrectivesForAssignmentDay(
        assignmentId,
        programDayId,
      );
      res.json({ correctivesEnabled: owned.correctivesEnabled, correctives });
    },
  );

  app.put(
    "/api/coach/assignments/:assignmentId/days/:programDayId/correctives",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const programDayId = Number(req.params.programDayId);
      const owned = await storage.getAssignmentForCoach(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Assignment not found" });
      const parsed = updateCorrectivesSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      await storage.updateCorrectivesForAssignmentDay(assignmentId, programDayId, parsed.data, user.id);
      const correctives = await storage.getCorrectivesForAssignmentDay(
        assignmentId,
        programDayId,
      );
      res.json({ correctives });
    },
  );

  app.post(
    "/api/coach/assignments/:assignmentId/days/:programDayId/correctives/copy",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const programDayId = Number(req.params.programDayId);
      const owned = await storage.getAssignmentForCoach(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Assignment not found" });
      const schema = z.object({ targetProgramDayIds: z.array(z.number()).min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      await storage.copyCorrectivesToDays(
        assignmentId,
        programDayId,
        parsed.data.targetProgramDayIds,
      );
      res.status(204).end();
    },
  );

  app.post(
    "/api/coach/assignments/:assignmentId/correctives/apply",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const owned = await storage.getAssignmentForCoach(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Assignment not found" });
      const parsed = applyCorrectivesToDaysSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      await storage.applyCorrectivesToDays(
        assignmentId,
        parsed.data.programDayIds,
        parsed.data.correctives,
        user.id,
      );
      res.status(204).end();
    },
  );

  app.get(
    "/api/coach/athletes/:athleteId/recent-correctives",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const recent = await storage.getRecentCorrectivesForAthlete(user.id, athleteId);
      res.json(recent);
    },
  );

  app.get(
    "/api/coach/assignments/:assignmentId/days/:programDayId/comments",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const programDayId = Number(req.params.programDayId);
      const owned = await storage.getAssignmentForCoach(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Assignment not found" });
      const comments = await storage.getWorkoutComments(assignmentId, programDayId);
      res.json(comments);
    },
  );

  app.post(
    "/api/coach/assignments/:assignmentId/days/:programDayId/comments",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const programDayId = Number(req.params.programDayId);
      const owned = await storage.getAssignmentForCoach(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Assignment not found" });
      const parsed = createWorkoutCommentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const comment = await storage.addWorkoutComment(
        assignmentId,
        programDayId,
        user.id,
        parsed.data,
      );

      // Symmetric with the athlete->coach direction below -- a coach's
      // reply (including a drawn video annotation, which arrives as a
      // comment with an imageUrl) should reach the athlete the same way.
      const hasVideo = !!parsed.data.videoUrl || !!parsed.data.imageUrl;
      const title = hasVideo ? "New video from your coach" : "New comment from your coach";
      const body = `${user.name}: ${parsed.data.body}`;
      await notifyUser(owned.athleteId, hasVideo ? "video" : "comment", title, body, "/athlete/calendar");

      res.status(201).json(comment);
    },
  );

  // Exact mirror of the two routes above, for a skill day instead of a
  // strength program day -- see the schema comment on skillDayComments.
  app.get(
    "/api/coach/skill-assignments/:assignmentId/days/:skillProgramDayId/comments",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const skillProgramDayId = Number(req.params.skillProgramDayId);
      const owned = await storage.getSkillAssignmentForCoach(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Skill assignment not found" });
      const comments = await storage.getSkillDayComments(assignmentId, skillProgramDayId);
      res.json(comments);
    },
  );

  app.post(
    "/api/coach/skill-assignments/:assignmentId/days/:skillProgramDayId/comments",
    requireRole("coach"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const skillProgramDayId = Number(req.params.skillProgramDayId);
      const owned = await storage.getSkillAssignmentForCoach(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Skill assignment not found" });
      const parsed = createSkillDayCommentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const comment = await storage.addSkillDayComment(assignmentId, skillProgramDayId, user.id, parsed.data);

      const hasVideo = !!parsed.data.videoUrl || !!parsed.data.imageUrl;
      const title = hasVideo ? "New video from your coach" : "New comment from your coach";
      const body = `${user.name}: ${parsed.data.body}`;
      await notifyUser(owned.athleteId, hasVideo ? "video" : "comment", title, body, "/athlete/calendar");

      res.status(201).json(comment);
    },
  );

  // Coach draws on a paused frame of an athlete's video, client-side canvas
  // produces a PNG data URL, decoded and written to disk here -- the
  // resulting /uploads/annotations/... URL is then posted as imageUrl on a
  // normal comment via the route above.
  app.post("/api/coach/annotations", requireRole("coach"), requireDiskSpace, async (req, res) => {
    const user = currentUser(req);
    const parsed = createAnnotationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const base64 = parsed.data.dataUrl.slice(parsed.data.dataUrl.indexOf(",") + 1);
    // Checked on the encoded string, before decoding it. The cap was
    // previously applied to the decoded buffer, so the route's real limit
    // was the 25MB JSON body parser in index.ts: a caller could have 25MB
    // of base64 read, parsed and decoded into memory before anything
    // rejected it. Base64 is 4 bytes per 3, so this is the same 5MB
    // ceiling, enforced before the allocation rather than after it.
    if (base64.length > Math.ceil((MAX_ANNOTATION_BYTES * 4) / 3)) {
      return res.status(400).json({ message: "Annotation image is too large" });
    }
    const buffer = Buffer.from(base64, "base64");
    if (buffer.length > MAX_ANNOTATION_BYTES) {
      return res.status(400).json({ message: "Annotation image is too large" });
    }
    const filename = `${crypto.randomUUID()}.png`;
    // Async, unlike the synchronous write this used to do -- up to 5MB
    // written on the event loop stalled every other request in flight,
    // including the video uploads this same disk is serving.
    await fsPromises.writeFile(path.join(ANNOTATIONS_DIR, filename), buffer);
    const url = `/uploads/annotations/${filename}`;
    await storage.recordUploadedFile(url, user.id);
    // Signed like any other JSON response now -- see the matching comment
    // on the form-video upload route above.
    res.status(201).json({ url });
  });

  // ---------------- Coach: Analytics ----------------
  // Coach-only performance history (weight, PRs, velocity, bar path,
  // whatever was recorded) derived from an athlete's logged sets. Athletes
  // never get an equivalent page -- they only see live numbers during
  // their own set.

  app.get("/api/coach/analytics/exercises", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ athleteId: z.coerce.number() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "athleteId query param required" });
    }
    const list = await storage.getExercisesWithHistoryForAthlete(user.id, parsed.data.athleteId);
    res.json(list);
  });

  app.get("/api/coach/analytics/skill-exercises", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ athleteId: z.coerce.number() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "athleteId query param required" });
    }
    const list = await storage.getSkillExercisesWithHistoryForCoachAthlete(user.id, parsed.data.athleteId);
    res.json(list);
  });

  app.get("/api/coach/analytics/overview", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      athleteId: z.coerce.number(),
      limit: z.coerce.number().min(1).max(200).optional(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "athleteId query param required" });
    }
    const sessions = await storage.getRecentSessionsForAthlete(
      user.id,
      parsed.data.athleteId,
      parsed.data.limit,
    );
    res.json(sessions);
  });

  app.get("/api/coach/analytics", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = coachAnalyticsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "athleteId and exerciseId query params required" });
    }
    const points = await storage.getExerciseAnalyticsForCoach(
      user.id,
      parsed.data.athleteId,
      parsed.data.exerciseId,
    );
    res.json(points);
  });

  app.get("/api/coach/force-velocity", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = coachAnalyticsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "athleteId and exerciseId query params required" });
    }
    const result = await storage.getForceVelocityProfileForAthlete(
      user.id,
      parsed.data.athleteId,
      parsed.data.exerciseId,
    );
    res.json(result);
  });

  // AI Overwatch (Section 5): on-demand, not fetched automatically on page
  // load -- same "coach clicks a button" cost-consciousness as
  // /api/coach/roster/:athleteId/weakness-report's own generate action,
  // since this calls Claude.
  app.get("/api/coach/roster/:athleteId/exercises/:exerciseId/form-overwatch", requireRole("coach"), requireActiveCoachPlan, async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const exerciseId = Number(req.params.exerciseId);
    const result = await storage.getFormOverwatchForExercise(user.id, athleteId, exerciseId);
    if (!result) {
      return res
        .status(422)
        .json({ message: "Not enough tracked sets of this exercise yet to look for a pattern." });
    }
    res.json(result);
  });

  // ---------------- Coach: Leaderboard ----------------
  // Coach-only, ranks every athlete on the roster (never other coaches'
  // athletes) by their best estimated 1RM for a chosen exercise.

  app.get("/api/coach/leaderboard/exercises", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getLeaderboardExercisesForCoach(user.id);
    res.json(list);
  });

  app.get("/api/coach/leaderboard", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ exerciseId: z.coerce.number() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "exerciseId query param required" });
    }
    const rows = await storage.getLeaderboardForExercise(user.id, parsed.data.exerciseId);
    res.json(rows);
  });

  // Speed & Agility leaderboard -- Skills-side, same shape and ownership
  // rules as the strength leaderboard above but entirely separate queries
  // (skillSessionLogs only), per the data-isolation requirement.
  app.get("/api/coach/leaderboard/skill-exercises", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getSpeedLeaderboardExercisesForCoach(user.id);
    res.json(list);
  });

  // Which distances this drill has times at. A 10, a 40 and a 60 are three
  // different events; the board is picked per distance rather than mixing
  // them into one ranking.
  app.get("/api/coach/leaderboard/speed-distances", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ skillExerciseId: z.coerce.number() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "skillExerciseId query param required" });
    }
    res.json(await storage.getSpeedLeaderboardDistancesForExercise(user.id, parsed.data.skillExerciseId));
  });

  app.get("/api/coach/leaderboard/speed", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      skillExerciseId: z.coerce.number(),
      distanceYards: z.coerce.number().optional(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "skillExerciseId query param required" });
    }
    const rows = await storage.getSpeedLeaderboardForExercise(
      user.id,
      parsed.data.skillExerciseId,
      parsed.data.distanceYards ?? null,
    );
    res.json(rows);
  });

  // ---------------- Athlete ----------------

  // Read-only counterpart to the coach leaderboard above -- see
  // storage.getLeaderboardForAthleteView's own comment. null (not an
  // empty array) means "no coach, nothing to rank against," which the
  // client renders differently from "coach roster exists but nobody's
  // logged this lift yet."
  app.get("/api/athlete/leaderboard/exercises", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getLeaderboardExercisesForAthlete(user.id);
    res.json(list);
  });

  app.get("/api/athlete/leaderboard", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ exerciseId: z.coerce.number() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "exerciseId query param required" });
    }
    const rows = await storage.getLeaderboardForAthleteView(user.id, parsed.data.exerciseId);
    res.json(rows);
  });

  app.get(
    "/api/athlete/leaderboard/skill-exercises",
    requireRole("athlete"),
    // Reached by coached athletes too, so the three-branch rule rather than the
    // Free-Agent-only one -- see skillsAccessFor.
    requireSkillsAccess,
    async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getSpeedLeaderboardExercisesForAthlete(user.id);
    res.json(list);
  });

  app.get("/api/athlete/leaderboard/speed-distances", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ skillExerciseId: z.coerce.number() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "skillExerciseId query param required" });
    }
    res.json(await storage.getSpeedLeaderboardDistancesForAthlete(user.id, parsed.data.skillExerciseId));
  });

  app.get("/api/athlete/leaderboard/speed", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      skillExerciseId: z.coerce.number(),
      distanceYards: z.coerce.number().optional(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "skillExerciseId query param required" });
    }
    const rows = await storage.getSpeedLeaderboardForAthleteView(
      user.id,
      parsed.data.skillExerciseId,
      parsed.data.distanceYards ?? null,
    );
    res.json(rows);
  });

  // The whole server-side job for a StoreKit 2 purchase, unlike Stripe
  // Checkout: there's no separate "start checkout" route to build here
  // (that happens entirely client-side via StoreKit itself) -- the app
  // just needs to verify the signed transaction the purchase produced and
  // record it. requireFreeAgent since IAP is a Free Agent's own
  // subscription, same restriction Stripe's paywalls already apply.
  // verifyAppleTransaction always returns null today (see its own
  // comment), so this route is fully wired but genuinely inert until
  // that's implemented against a real App Store Connect subscription
  // group -- exactly the same "ready, not live" posture BILLING_LIVE
  // gives the Stripe side.
  app.post(
    "/api/athlete/apple-iap/verify",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const schema = z.object({ signedTransactionInfo: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const verified = await verifyAppleTransaction(parsed.data.signedTransactionInfo);
      if (!verified.ok) {
        const refusal = appleVerifyRefusal(verified);
        return res.status(refusal.status).json(refusal.body);
      }
      const result = await storage.applyAppleIapVerification(user.id, verified.transaction);
      if (!result.ok) {
        // 409 IS FINISHABLE BY THE PHONE, like the retired product's 410: an Apple
        // subscription already bound to another Forge account will never be granted
        // here, so leaving the transaction open replays it at every launch forever
        // (build 611's bug). See storage.applyAppleIapVerification on the binding rule.
        return res
          .status(result.alreadyBoundElsewhere ? 409 : 422)
          .json({
            message: result.error,
            ...(result.alreadyBoundElsewhere ? { alreadyBoundElsewhere: true } : {}),
          });
      }
      // AN IN-APP PURCHASE TAKES THE ROW FROM THE WEB, so the web subscription it replaced is
      // cancelled -- the same best-effort call the Stripe -> Stripe swap makes, for the same
      // reason: one account, one tier, one bill. storage.ts cannot do it (it must not import
      // billing.ts), so it hands the id up. Nothing to cancel is the ordinary case.
      if (result.supersededStripeSubscriptionId) {
        await cancelSupersededStripeSubscription(user.id, result.supersededStripeSubscriptionId);
      }
      res.status(204).end();
    },
  );

  // ONE VERIFY ROUTE FOR WHOEVER IS SIGNED IN, scoped by role. The athlete route above stays for
  // the Upgrade screen; this one is what the background transaction watcher and the coach's
  // Coaches Corner purchase call, because a coach's StoreKit transaction has to be verified by a
  // coach-scoped apply (see applyAppleIapVerification's scope) and the watcher runs before
  // anybody has said which screen they are on. Added 2026-10-03 when Coaches Corner went on
  // sale in the app (Scott: "we need to add coaches corner to apple in store purchase").
  app.post("/api/account/apple-iap/verify", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ signedTransactionInfo: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    // A COACHED ATHLETE'S RECEIPT IS RECORDED, NOT REFUSED (fixed 2026-10-15).
    //
    // This answered 403 "A coached athlete's plan is their program's", which is a true sentence
    // and the wrong act. StoreKit takes the money BEFORE the server is ever asked, and
    // verifyAndFinishOnce finishes a transaction on exactly two statuses -- 410 (retired product)
    // and 409 (bound to another account), the two refusals that can NEVER become a grant. A 403
    // fell through to its bare `throw`, so the transaction was never finished and StoreKit
    // replayed it at every single app launch, forever, while Apple went on charging. Build 611's
    // bug, and the same shape CLAUDE.md already settled for an assistant coach's add-on receipt:
    // "the only honest thing left to do is grant what was paid for, to the row that can carry it."
    //
    // Reachable without anyone doing anything odd: buy a tier as a Free Agent, then join a
    // program (a coach adds you by code, or an intake import claims you). The next renewal or
    // cold-start replay meets this.
    //
    // FINISHING IT INSTEAD WOULD BE WRONG, which is why the grant is the fix rather than a third
    // finishable status: unlike 410 and 409, this refusal is temporary -- leave the program and
    // the subscription is grantable again -- so finishing it would throw away a subscription they
    // are still paying for.
    //
    // AND RECORDING IT GRANTS THEM NOTHING EXTRA, which is what makes this safe rather than a
    // free-access hole: cameraAccessFor, skillsAccessFor and hasAthletePaidForAiAccess all return
    // on the coached branch BEFORE the tier is read ("the tier question never arises for them"),
    // so users.freeAgentTier sits on the row inert. It stops being inert the day they leave the
    // program, which is the right outcome for money they paid.
    //
    // `programCoversThis` is how the app says so: they are paying Apple for something their
    // program already gives them, and that is worth one sentence pointing at iOS Settings. A
    // warning, never a refusal.
    const coachedAthlete =
      user.role === "athlete" && (await storage.getCoachesForAthlete(user.id)).length > 0;
    if (user.role !== "athlete" && user.role !== "coach") {
      // AN ADMIN OR GUARDIAN IS SOLD NOTHING, BUT THE PHONE'S APPLE ID MAY HAVE BOUGHT SOMETHING
      // ON ANOTHER FORGE ACCOUNT (2026-11-23). StoreKit replays every unfinished transaction of
      // the device's Apple ID to whoever is signed in, and the bare 403 here is not finishable, so
      // the admin account met ten sandbox purchases made on its Free Agent account at EVERY launch
      // (Render log, 20:11:57). When another account already holds the transaction it is the
      // same final answer as the 409 below -- bound to another account, finishable -- and the
      // phone stops re-sending it. A transaction nobody holds stays a 403: that one is unexplained
      // and is left open for the account it belongs to.
      const verifiedHere = await verifyAppleTransaction(parsed.data.signedTransactionInfo);
      if (verifiedHere.ok) {
        const holders = await storage.accountsHoldingAppleTransaction(verifiedHere.transaction.originalTransactionId, user.id);
        if (holders.length > 0) {
          return res.status(409).json({ message: "This purchase belongs to another Forge account.", alreadyBoundElsewhere: true });
        }
      }
      return res.status(403).json({ message: "Nothing is sold to this account in the app." });
    }
    const verified = await verifyAppleTransaction(parsed.data.signedTransactionInfo);
    if (!verified.ok) {
      const refusal = appleVerifyRefusal(verified);
      return res.status(refusal.status).json(refusal.body);
    }
    const result = await storage.applyAppleIapVerification(
      user.id,
      verified.transaction,
      user.role === "coach" ? "coach" : "free_agent",
    );
    if (!result.ok) {
      // 409 IS FINISHABLE BY THE PHONE, like the retired product's 410: an Apple
      // subscription already bound to another Forge account will never be granted
      // here, so leaving the transaction open replays it at every launch forever
      // (build 611's bug). See storage.applyAppleIapVerification on the binding rule.
      return res
        .status(result.alreadyBoundElsewhere ? 409 : 422)
        .json({
          message: result.error,
          ...(result.alreadyBoundElsewhere ? { alreadyBoundElsewhere: true } : {}),
        });
    }
    // As on the athlete route above, for EITHER scope: a Free Agent's tier or add-on takes the
    // row from the web subscription it replaced, and so does a coach's add-on bought on the
    // primary's own account. (This comment used to say only the Free Agent scope reached it;
    // addCoachBillingAddOn hands an id up too. What it never hands up any more is the PROGRAM's
    // subscription when an ASSISTANT's receipt is the one being verified -- see its
    // `boughtBy` rule, fixed 2026-10-15.)
    if (result.supersededStripeSubscriptionId) {
      await cancelSupersededStripeSubscription(user.id, result.supersededStripeSubscriptionId);
    }
    if (coachedAthlete) {
      // Recorded loudly: they are paying Apple for what their program already covers, and the
      // only person who can stop that is them, in iOS Settings.
      console.warn(
        `user ${user.id} is coached and bought ${verified.transaction.productId} in the app; ` +
          `recorded on their row (inert while they are coached) -- only they can cancel it in iOS Settings`,
      );
      await storage.logBillingEvent(user.id, "apple_iap.coached_athlete_purchase", {
        productId: verified.transaction.productId,
        originalTransactionId: verified.transaction.originalTransactionId,
        alsoCancelInAppStore: true,
      });
      // 200, not 204: the phone finishes the transaction either way, and the body is what lets it
      // say the program already covers this rather than "You're upgraded".
      return res.json({ ok: true, programCoversThis: true });
    }
    res.status(204).end();
  });

  // The Google Play twin of apple-iap/verify: the phone hands over the purchase token, the
  // server asks Google what it is worth (server/google-play-billing.ts), and only a confirmed
  // active subscription for a product this app sells is recorded. 502 when the service account
  // is not configured, the same "ready, not live" answer the Apple route gives.
  app.post(
    "/api/athlete/google-play/verify",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const schema = z.object({ purchaseToken: z.string().min(1), productId: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const verified = await verifyGooglePlayPurchase(parsed.data.purchaseToken);
      if (!verified) {
        return res.status(502).json({ message: "Google Play purchases aren't set up yet." });
      }
      if (verified.productId !== parsed.data.productId) {
        return res.status(422).json({ message: "That purchase is for a different product." });
      }
      const result = await storage.applyGooglePlayVerification(user.id, verified);
      if (!result.ok) return res.status(422).json({ message: result.error });
      res.status(204).end();
    },
  );

  // MAY I USE THE CAMERA -- the same question requireVideoTrackingAccess answers, asked by the UI
  // before it draws a record button instead of after the clip fails to upload.
  //
  // Open to coach and admin as well as athlete, because /coach/my and /admin/my mount the same
  // workout page and the same tracker dialogs, so the same button needs the same answer there.
  //
  // This is a CONVENIENCE for the interface, never the enforcement. The routes that actually
  // save a clip keep their own gate, because a client is a thing anybody can edit and hiding a
  // button is not a permission check.
  // MAY I USE THE SKILLS SIDE -- the UI's copy of the question requireSkillsAccess answers, so a
  // tab is never drawn for somebody the routes behind it will refuse. Same convenience-not-
  // enforcement standing as camera-access above: the routes keep their own gates.
  app.get(
    "/api/athlete/skills-access",
    requireRole(["athlete", "coach", "admin"]),
    async (req, res) => {
      res.json(await skillsAccessFor(currentUser(req)));
    },
  );

  app.get(
    "/api/athlete/camera-access",
    requireRole(["athlete", "coach", "admin"]),
    async (req, res) => {
      res.json(await cameraAccessFor(currentUser(req)));
    },
  );

  // WHAT THIS ATHLETE MAY DO, resolved server-side -- including which sport-coach
  // add-ons they may open. The Sport Coaches page reads this instead of deciding
  // from the /api/auth/me payload: see sportCoachAccessFor on what the second copy
  // of the rule got wrong. Same standing as camera-access above -- a convenience
  // for the interface, and the routes behind it keep their own gates.
  app.get("/api/athlete/entitlements", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const access = await sportCoachAccessFor(user);
    const account = await storage.getFreeAgentBillingAccount(user.id);
    const subscription = await storage.getSubscriptionForUser(user.id);
    const bought = new Set(account?.freeAgentAddOns ?? []);
    res.json({
      // The SKU on file (users.freeAgentTier), so the upgrade screen can mark the current plan.
      // Null for an athlete who has never bought one; beta and trials do not set it.
      freeAgentTier: account?.freeAgentTier ?? null,
      // WHICH RAIL IS BILLING THIS PLAN, so the web page can stop somebody paying twice. A
      // subscription handle on the row names the rail that owns it (shared/schema.ts on
      // subscriptions.stripeSubscriptionId), and since 2026-10-14 a purchase on either rail
      // clears the other's -- which is what makes this answerable at all. Buying on the web
      // does not cancel an App Store subscription and no server call can: only the person, in
      // iOS Settings. Saying so before the second charge beats recording it afterwards.
      appleSubscriptionOnFile: Boolean(subscription?.appleOriginalTransactionId),
      // WHEN A FREE TRIAL ENDS, if one is running -- the signup trial or a promo code's month
      // (storage.redeemCode). Null otherwise, so the page says "free through" only when true.
      trialEndsAt:
        subscription?.status === "trialing" &&
        subscription.trialEndsAt &&
        subscription.trialEndsAt.getTime() > Date.now()
          ? subscription.trialEndsAt
          : null,
      // MAY THIS ACCOUNT USE THE AI COACH'S FEATURES -- a Free Agent on a plan that has them
      // (or comped, or in a trial). The meal-photo button reads this so it is not drawn for
      // somebody the route will refuse. A convenience; the routes keep their own gates.
      aiCoach:
        !(await athleteHasCoach(user.id)) &&
        (await hasAthletePaidForAiAccess(user.id, user.email, "strengthAi")),
      // MAY THIS ACCOUNT LOG A MEAL BY PHOTO -- the same answer the route gives (mealPhotoAccessFor):
      // a coached athlete on a live coach plan, or a Free Agent on an AI plan. The button reads this.
      mealPhoto: (await mealPhotoAccessFor(user)).allowed,
      // Whether this account already keeps the larger video limits, from a purchase, an
      // admin's tick or a comp. The storage card reads it so it never offers to sell what the
      // account already has; getVideoRetentionLimits is the rule the nightly sweep enforces.
      extraVideoStorage: await (async () => {
        const row = await storage.getUser(user.id);
        if (!row) return false;
        const limits = getVideoRetentionLimits({
          hasVideoStorageAddOn: row.hasVideoStorageAddOn,
          freeAgentAddOns: row.freeAgentAddOns,
          billingAddOns: row.billingAddOns,
          addOnTerms: row.addOnTerms as AddOnTerms | null,
          isBetaAccount: row.isBetaAccount,
          trialExpiresAt: row.trialExpiresAt,
          dateOfBirth: row.dateOfBirth,
        });
        return limits.totalCap > VIDEO_RETENTION.totalCap;
      })(),
      addOns: access.addOns,
      // WHICH OF THOSE WERE PAID FOR. Beta, a live trial and enforcement being off
      // all turn an add-on on without anybody having bought it, and a surface that
      // cannot tell the two apart either implies a purchase that never happened or
      // offers to sell something already owned.
      ownedAddOns: Object.fromEntries(
        FREE_AGENT_ADD_ON_ORDER.map((id) => [id, bought.has(id)]),
      ) as Record<FreeAgentAddOnId, boolean>,
      addOnCatalog: FREE_AGENT_ADD_ON_ORDER.map((id) => ({
        id,
        label: FREE_AGENT_ADD_ONS[id].label,
        description: FREE_AGENT_ADD_ONS[id].description,
        monthlyPriceCents: FREE_AGENT_ADD_ONS[id].monthlyPriceCents,
      })),
      billingOpen: BILLING_LIVE,
    });
  });


  // =========================================================================
  // THE ANVIL. The daily check's own routes.
  //
  // Six for the person taking it, three for their coach, and not one of them stores a derived
  // number: every z-score, lapse count and verdict on these responses is computed on read from
  // `shared/anvil-*.ts` over the raw trials. See shared/schema.ts on anvilChecks for why.
  // =========================================================================

  /**
   * MAY THIS PERSON TAKE THE ANVIL -- asked by the gate below AND by the client, which never
   * re-derives it. The same rule, and the same reason, as camera-access above: two copies of a
   * three-branch gate drift silently, and the drift is only visible to the person it strands.
   *
   * The verdict comes from `anvilEligibility`, which is pure and knows nothing about Express.
   * This function's whole job is to fetch the four facts it needs.
   */
  async function anvilAccessFor(user: { id: number; role: string }): Promise<
    | { allowed: true; reason: "adult_with_consent"; agreementStale: boolean }
    | { allowed: false; reason: AnvilRefusal; says: string; agreementStale: boolean }
  > {
    const [row, agreement] = await Promise.all([
      storage.getUser(user.id),
      storage.getAnvilAgreementStatus(user.id),
    ]);
    const verdict = anvilEligibility(
      {
        role: row?.role ?? user.role,
        dateOfBirth: row?.dateOfBirth ?? null,
        hasAnvilConsent: agreement.accepted,
        trackingOptOut: row?.trackingOptOut === true,
      },
      todayIso(),
    );
    return { ...verdict, agreementStale: agreement.stale };
  }

  // Gates every route that reads or writes a check. 403 and never 402: this is a refusal about
  // WHO is asking, not about a plan, and the client draws "See plans" off freeAgentPaywall --
  // which would be the wrong thing to offer somebody who is seventeen or who opted out.
  async function requireAnvilAccess(req: any, res: any, next: any) {
    const access = await anvilAccessFor(currentUser(req));
    if (!access.allowed) {
      return res.status(403).json({ message: access.says, anvilRefusal: access.reason });
    }
    next();
  }


  /** `days` of one person's checks, scored and packaged. The whole history is read and only the
   * range is returned -- see `assembleAnvilWeek` on why trimming before scoring is wrong. */
  async function anvilWeekFor(athleteId: number, days: number, viewerRole?: string) {
    const rows = await storage.getAnvilChecksOldestFirst(athleteId);
    const range = anvilRange(todayIso(), days);
    const week = assembleAnvilWeek(athleteId, rows, range);
    // AND WHAT ELSE FORGE HAD ABOUT THOSE MORNINGS. `fetchAnvilContext` is the caller
    // `assembleAnvilState` did not have: fifty-three declared signals across thirteen tables,
    // mapped and tested and reaching no screen until this line. The agreement an adult ticks
    // promises exactly this in words, so the cost of the thirteen range queries is the cost of
    // the sentence being true.
    // An admin reading this week never sees the equipment readings of an athlete they are
    // hidden from (counsel's rule, 2026-12-05); the coach and the athlete do.
    const includeEquipmentReadings =
      viewerRole !== "admin" || !(await athletesHiddenFromAdmins([athleteId])).has(athleteId);
    const context = await fetchAnvilContext(athleteId, range.from, range.to, includeEquipmentReadings);
    return attachDayContext(
      week,
      new Map(Array.from(context.entries()).map(([date, { context: c }]) => [date, c])),
    );
  }

  /**
   * THE ROSTER'S WEEK. One query for the range, one per athlete for their history.
   *
   * The per-athlete read is a second pass on purpose: a week's rows are not enough to score
   * against, because the baseline is twenty mornings wide, and a roster-wide read of every
   * athlete's whole history would be the whole table. Bounded by the scope set, which is what
   * a coach's roster already is.
   */
  async function anvilRosterWeek(coachId: number, days: number, viewerRole?: string): Promise<AnvilRosterWeek> {
    const range = anvilRange(todayIso(), days);
    const inRange = await storage.getAnvilChecksForCoachRoster(coachId, range);
    const names = new Map<number, string>();
    for (const row of inRange) names.set(row.athleteId, row.athleteName);
    const athletes = await Promise.all(
      Array.from(names.entries()).map(async ([athleteId, athleteName]) => ({
        athleteId,
        athleteName,
        week: await anvilWeekFor(athleteId, days, viewerRole),
      })),
    );
    athletes.sort((a, b) => a.athleteName.localeCompare(b.athleteName));
    // EVERYBODY WHO TOOK NONE IS NAMED. A coach reading a short list cannot otherwise tell a
    // quiet week from a roster nobody has set up, and the second is the one they can act on.
    const roster = await storage.getRosterForCoach(coachId);
    const noChecks = roster
      .filter((a: any) => !names.has(a.id))
      .map((a: any) => ({ athleteId: a.id, athleteName: a.name as string }))
      .sort((a: { athleteName: string }, b: { athleteName: string }) =>
        a.athleteName.localeCompare(b.athleteName),
      );
    return { from: range.from, to: range.to, athletes, noChecks };
  }

  app.get(
    "/api/anvil/access",
    requireRole(["athlete", "coach", "admin"]),
    async (req, res) => {
      res.json(await anvilAccessFor(currentUser(req)));
    },
  );

  /** The agreement's text, so the card can show it without the string entering the eager bundle. */
  app.get("/api/anvil/agreement", requireAuth, async (_req, res) => {
    res.json({ version: ANVIL_AGREEMENT_VERSION, text: ANVIL_AGREEMENT });
  });

  app.post(
    "/api/anvil/agreement",
    requireRole(["athlete", "coach", "admin"]),
    async (req, res) => {
      const user = currentUser(req);
      const result = await storage.recordAnvilAgreement(user.id, {
        ipAddress: req.ip,
        userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
        todayIso: todayIso(),
      });
      if (!result.ok) return res.status(403).json({ message: result.error });
      res.json(await anvilAccessFor(user));
    },
  );

  app.post(
    "/api/anvil/agreement/withdraw",
    requireRole(["athlete", "coach", "admin"]),
    async (req, res) => {
      const user = currentUser(req);
      await storage.withdrawAnvilAgreement(user.id);
      res.json(await anvilAccessFor(user));
    },
  );

  /**
   * SUBMITTING A CHECK. **IT IS NEVER REFUSED FOR WHAT IT MEASURED.**
   *
   * The schema is strict about SHAPE and deliberately permissive about QUALITY. Three trials
   * instead of twenty-five, a 2,400 ms median, every trial missed: all written, all scored, all
   * shown. An athlete who backgrounded the app mid-task did something, and a refusal would
   * destroy the only record of it to protect a comparison that can simply be skipped -- Rule #1,
   * one surface over from the camera.
   *
   * What the client decides and the server cannot: the local calendar day and the local minute,
   * because only the phone knows what time it is where the athlete is standing. What the SERVER
   * decides and the client may not: the window label, from `windowLabelFor`. A client that sent
   * its own label could call four in the afternoon in-window and put it in somebody's normal.
   */
  const anvilCheckSubmission = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "A local calendar date is required."),
    localMinutes: z.number().int().min(0).max(24 * 60 - 1),
    practice: z.boolean().optional(),
    // Bounded only to stop an abusive payload. Every length under the bound is accepted.
    trialsMs: z.array(z.number().finite().min(0).max(60_000)).max(200),
    omissions: z.number().int().min(0).max(200).default(0),
    rulesMissed: z.number().int().min(0).max(200).nullable().optional(),
    goTrialsMs: z.array(z.number().finite().min(0).max(60_000)).max(200).nullable().optional(),
    sequenceBest: z.number().int().min(0).max(30).nullable().optional(),
    tapCounts: z.array(z.number().int().min(0).max(1_000)).max(10).nullable().optional(),
    partsRun: z.array(z.string().max(40)).max(10).default([]),
    timerResolutionMs: z.number().finite().min(0).max(1_000).nullable().optional(),
  });

  app.post(
    "/api/anvil/checks",
    requireRole(["athlete", "coach", "admin"]),
    requireAnvilAccess,
    async (req, res) => {
      const parsed = anvilCheckSubmission.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid check." });
      }
      const user = currentUser(req);
      const input = parsed.data;
      const row = await storage.insertAnvilCheck({
        athleteId: user.id,
        date: input.date,
        window: windowLabelFor(input.localMinutes, { practice: input.practice }),
        trialsMs: input.trialsMs,
        omissions: input.omissions,
        rulesMissed: input.rulesMissed ?? null,
        goTrialsMs: input.goTrialsMs ?? null,
        sequenceBest: input.sequenceBest ?? null,
        tapCounts: input.tapCounts ?? null,
        partsRun: input.partsRun,
        timerResolutionMs: input.timerResolutionMs ?? null,
      });
      // Scored against every check BEFORE this one, which is what the athlete is shown now and
      // what `readSeries` will report for this day forever after -- see its docblock on why a
      // reading never moves with hindsight.
      const history = (await storage.getAnvilChecksOldestFirst(user.id)).filter((c) => c.id !== row.id);
      res.status(201).json({
        check: anvilRowForClient(row),
        reading: readCheck(anvilRawCheck(row), history.map(anvilRawCheck)),
        countsToday: checkThatCounts(
          [...history.filter((c) => c.date === row.date), row].map((c) => ({
            id: c.id,
            takenAt: c.takenAt,
            window: c.window,
          })),
        )?.id === row.id,
      });
    },
  );

  /**
   * TODAY, for the person taking it: the check that counts, its reading, and the window.
   *
   * `date` is the client's own local day -- the same fact the submission carries, for the same
   * reason. Without it the server would answer about its own UTC day, which for an athlete in
   * California at 17:00 is tomorrow.
   */
  app.get(
    "/api/anvil/today",
    requireRole(["athlete", "coach", "admin"]),
    requireAnvilAccess,
    async (req, res) => {
      const user = currentUser(req);
      const date = typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : todayIso();
      const all = await storage.getAnvilChecksOldestFirst(user.id);
      const today = all.filter((c) => c.date === date);
      const counts = checkThatCounts(today);
      const shown = counts ?? today[today.length - 1] ?? null;
      const history = all.filter((c) => c.date < date);
      res.json({
        date,
        window: {
          opensMinutes: ANVIL_WINDOW_OPENS_MINUTES,
          closesMinutes: ANVIL_WINDOW_CLOSES_MINUTES,
        },
        attemptsToday: today.length,
        // A second attempt is KEPT and shown and does not count. Saying which one counts is what
        // makes "one attempt counts" on the pre-check screen true rather than a slogan.
        countsTodayId: counts?.id ?? null,
        check: shown ? anvilRowForClient(shown) : null,
        reading: shown ? readCheck(anvilRawCheck(shown), history.map(anvilRawCheck)) : null,
        // THE DAY'S OWN CONTEXT, fetched whether or not a check was taken. A morning with no
        // check still has a sleep number and a training load, and the card is where an athlete
        // reads "Health has never sent this account a value" -- a sentence that is most useful
        // on exactly the day they have not taken the check yet.
        context: (await fetchAnvilContext(user.id, date, date)).get(date)?.context ?? null,
      });
    },
  );

  /** The person's own last `days` days: every check, each scored as it stood, plus the week's
   * fast-channel witness and the weekly verdict that witness alone can never carry. */
  app.get(
    "/api/anvil/week",
    requireRole(["athlete", "coach", "admin"]),
    requireAnvilAccess,
    async (req, res) => {
      const user = currentUser(req);
      const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 90);
      res.json(await anvilWeekFor(user.id, days));
    },
  );

  /**
   * THE COACH'S PACKAGE: one call, every athlete, the daily view and the weekly one together.
   *
   * Scott asked for both, and the distinction between them is the whole point: the DAILY column
   * is a reading with no claim attached -- what the number was and where it sat against that
   * athlete's own normal -- and the WEEKLY line is the only place the Anvil asserts anything,
   * which it will not do on one witness. A daily FLAG at the corroboration threshold would fire
   * about 16.9 times per athlete per season on noise alone, measured; a daily VIEW costs nothing
   * and is what "daily will show good spikes" asks for.
   */
  app.get("/api/coach/anvil/week", requireRole(["coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 90);
    res.json(await anvilRosterWeek(user.id, days, user.role));
  });

  /** One athlete, for the coach's athlete page. Scoped exactly as every other per-athlete coach
   * route is, so an out-of-scope id is a 404 with no name in the body. */
  app.get(
    "/api/coach/roster/:athleteId/anvil",
    requireRole(["coach", "admin"]),
    async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      if (!Number.isFinite(athleteId) || !(await storage.athleteIsInCoachScope(user.id, athleteId))) {
        return res.status(404).json({ message: "Athlete not found." });
      }
      const days = Math.min(Math.max(Number(req.query.days) || 28, 1), 365);
      res.json(await anvilWeekFor(athleteId, days, user.role));
    },
  );

  /** The week as a PDF a coach can print or email. Same roster, same scope, same numbers -- it
   * renders `anvilRosterWeek`'s own output rather than re-querying, so the page and the paper
   * can never disagree. */
  app.get("/api/coach/anvil/week.pdf", requireRole(["coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 90);
    const week = await anvilRosterWeek(user.id, days, user.role);
    const coach = await storage.getUser(user.id);
    const pdf = await buildAnvilWeekPdf({ week, coachName: coach?.name ?? "Forge" });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="anvil-${week.from}-to-${week.to}.pdf"`,
    );
    res.end(pdf);
  });

  app.get("/api/athlete/coaches", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const coaches = await storage.getCoachesForAthlete(user.id);
    res.json(coaches);
  });

  app.get("/api/athlete/team-roster", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const coaches = await storage.getCoachesForAthlete(user.id);
    if (coaches.length === 0) {
      return res.json({ primaryCoachName: null, staff: [] });
    }
    const coachIds = await storage.getEffectiveCoachIds(coaches[0].id);
    const roster = await storage.getTeamRosterInfo(coachIds[0]);
    res.json(roster);
  });

  // Pending coach invites this athlete can accept or decline -- see
  // storage.sendFreeAgentRequest for why a coach can never link an athlete
  // without this consent step.
  app.get("/api/athlete/coach-requests", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const requests = await storage.getPendingCoachRequestsForAthlete(user.id);
    res.json(requests);
  });

  app.post(
    "/api/athlete/coach-requests/:requestId/respond",
    requireRole("athlete"),
    async (req, res) => {
      const user = currentUser(req);
      const requestId = Number(req.params.requestId);
      const accept = req.body?.accept === true;
      const result = await storage.respondToCoachAthleteRequest(user.id, requestId, accept);
      if (!result.ok) {
        const messages = {
          not_found: "That invite isn't available anymore.",
          already_coached: "You already have a coach, so this invite was declined.",
          coach_seat_limit: "That coach's roster is full -- ask them to upgrade or free up a seat first.",
        };
        return res.status(400).json({ message: messages[result.reason] });
      }
      res.status(204).end();
    },
  );

  app.patch("/api/athlete/preferences", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updatePreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateUserPreferences(user.id, parsed.data);
    res.json(await toPublicUserWithSections(updated));
  });

  // EVERY ROLE EDITS ITS OWN PROFILE, BECAUSE THE DIALOG WAS ALREADY DRAWN FOR EVERY ROLE.
  //
  // Scott, 2026-10-19, on his admin account the day he set out to film: "I can't upload a height
  // and weight to my admin profile, will the camera be accurate?" He could not, and it would not.
  // EditMyProfileDialog is mounted in app-shell.tsx, which every signed-in role renders, so the
  // height and weight fields were on screen for him -- and its save has always gone to this
  // route, which was requireRole("athlete"), so the server refused the write. A form that is
  // drawn and cannot save is worse than one that is absent: it reads as a broken app rather than
  // as a rule.
  //
  // It is also a CAMERA bug, which is why it was not left for the next tidy-up. The athlete's
  // height is a scale ruler -- calibrateFromFrames takes it, body3DScaleFromFrames takes it to
  // correct a Vision skeleton scaled to a reference stature, and repAmplitudeGateCm scales the
  // rep gate by it. An account with no height on file loses the single heaviest voter in
  // reconcileScaleEstimates (44.4% of the blend on the 2026-10-05 RDL, 66.7% on the 10-08 squat),
  // and its reps are gated against a default built for a reference-height athlete. So "the admin
  // cannot type a height" reads downstream as "the admin's numbers are worse", silently.
  //
  // requireAuth rather than a wider role list: the handler only ever writes currentUser(req).id,
  // so this can edit nobody else's row whatever the caller's role, and updateProfileSchema holds
  // nothing privileged -- no role, no billing, and dateOfBirth is excluded from it ON PURPOSE
  // (see its own comment), so widening this cannot be a way around the minor gates.
  //
  // This does NOT contradict "the camera measures the athlete, the athlete never types a body
  // measurement for it". That rule retired gripWidthIn and forbids NEW body dimensions added for
  // the camera's benefit; height and body weight predate the camera and are training facts, which
  // that same section says in as many words.
  app.patch("/api/athlete/profile", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateUserProfile(user.id, parsed.data);
    res.json(await toPublicUserWithSections(updated));
  });


  // Read-only for every athlete -- whoever set these (a coach, or the
  // athlete themselves while a Free Agent) is visible to the athlete either
  // way, they just can't edit unless the PATCH route below is open to them.
  app.get("/api/athlete/nutrition", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const targets = await storage.getNutritionTargetsForAthlete(user.id);
    res.json(targets ?? null);
  });

  // Free-Agent-only self-edit: manual data entry, not an AI capability, so
  // it isn't behind requireFreeAgentAiChat -- a Free Agent with their own real
  // nutritionist can just use the app the same way a coached athlete's
  // coach would. Once they join a coach, this stops being reachable
  // (requireFreeAgent) and the coach's roster route above becomes the only
  // way to change it, same "hasCoach gates it, not permanent" pattern as
  // the rest of the Free Agent feature set.
  app.patch(
    "/api/athlete/nutrition",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const parsed = updateNutritionTargetsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const targets = await storage.upsertNutritionTargets(user.id, user.id, parsed.data);
      res.json(targets);
    },
  );

  // Nutrition goal -- the nutrition AI's one-time (until reset) "what are
  // you trying to do" questionnaire. Free-Agent-only, same as the ask box
  // it personalizes (a coached athlete's nutrition plan is their coach's
  // call, not a self-serve AI goal). GET returns null goal to mean "hasn't
  // answered yet," which is exactly what the client uses to decide whether
  // to show the questionnaire instead of the normal ask UI.
  app.get(
    "/api/athlete/nutrition/goal",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const goal = await storage.getNutritionGoalForAthlete(user.id);
      res.json(goal ?? { nutritionGoal: null, nutritionGoalNote: null });
    },
  );

  app.post(
    "/api/athlete/nutrition/goal",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const parsed = setNutritionGoalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const goal = await storage.setNutritionGoalForAthlete(user.id, parsed.data);
      res.status(201).json(goal);
    },
  );

  // "Set new goal" -- wipes the stored answer so the questionnaire re-shows
  // next time the athlete opens Nutrition, without touching their numeric
  // targets or food log.
  app.delete(
    "/api/athlete/nutrition/goal",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const goal = await storage.resetNutritionGoalForAthlete(user.id);
      res.json(goal);
    },
  );

  // Food log -- every athlete, coached or Free Agent, can log what they ate
  // against the targets above. This is data entry (a barcode/name lookup is
  // just a convenience proxy to a public food database, never an AI call --
  // see server/food-lookup.ts), so unlike the nutrition Q&A below it's
  // never gated behind requireFreeAgent or requireFreeAgentAiChat.
  app.get("/api/athlete/food-log", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const date = typeof req.query.date === "string" ? req.query.date : todayIso();
    const result = await storage.getFoodLogForDate(user.id, date);
    res.json(result);
  });

  // Trailing 7-day rollup -- see getNutritionTrendForAthlete's own comment
  // for exactly what "daysHitTarget" does and doesn't mean.
  app.get("/api/athlete/nutrition/trend", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const result = await storage.getNutritionTrendForAthlete(user.id);
    res.json(result);
  });

  app.post("/api/athlete/food-log", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = createFoodLogEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const entry = await storage.addFoodLogEntry(user.id, parsed.data);
    // Logging a food entry is the one moment the nutrition_streak trophy
    // category's stat can newly cross a threshold, same reasoning as the
    // workout-log route's own newlyUnlockedTrophies -- see that route's
    // comment. A plain trophy-case refetch never re-announces something
    // already earned, so this is the one place worth surfacing it for a
    // celebratory toast.
    const { newlyUnlocked: newlyUnlockedTrophies } = await storage.checkAndAwardTrophies(user.id);
    res.status(201).json({ ...entry, newlyUnlockedTrophies });
  });

  app.patch("/api/athlete/food-log/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const parsed = updateFoodLogEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const entry = await storage.updateFoodLogEntry(user.id, id, parsed.data);
    if (!entry) return res.status(404).json({ message: "Entry not found" });
    res.json(entry);
  });

  // Water is its own log rather than a field on a food entry: an athlete drinks water at moments
  // that have nothing to do with eating, and the day's total has to be correctable one drink at
  // a time. It comes back alongside the food log's own day fetch so the panel makes one request.
  app.post("/api/athlete/water-log", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = createWaterLogEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const entry = await storage.addWaterLogEntry(user.id, parsed.data);
    res.status(201).json(entry);
  });

  app.patch("/api/athlete/water-log/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updateWaterLogEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const entry = await storage.updateWaterLogEntry(user.id, Number(req.params.id), parsed.data.amountOz);
    if (!entry) return res.status(404).json({ message: "Entry not found" });
    res.json(entry);
  });

  app.delete("/api/athlete/water-log/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const ok = await storage.deleteWaterLogEntry(user.id, Number(req.params.id));
    if (!ok) return res.status(404).json({ message: "Entry not found" });
    res.status(204).end();
  });

  app.delete("/api/athlete/food-log/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const ok = await storage.deleteFoodLogEntry(user.id, id);
    if (!ok) return res.status(404).json({ message: "Entry not found" });
    res.status(204).end();
  });

  // Barcode/name lookups -- proxy to Open Food Facts/USDA FoodData Central
  // (see server/food-lookup.ts), not tied to any one athlete's data, so no
  // ownership check beyond being logged in as an athlete.
  app.get("/api/athlete/food/lookup-barcode", requireRole("athlete"), async (req, res) => {
    const barcode = typeof req.query.barcode === "string" ? req.query.barcode.trim() : "";
    if (!barcode) return res.status(400).json({ message: "barcode query param required" });
    const result = await storage.lookupFoodBarcode(barcode);
    // 503, not 404, when the food databases did not answer. The two need
    // different words because they need different actions from the athlete:
    // a miss means retype the label, an outage means wait a minute. They were
    // the same response, so an Open Food Facts blip read as "this product does
    // not exist" and sent people off to enter a whole nutrition panel by hand.
    if (result.status === "unavailable") {
      return res.status(503).json({
        message: "Couldn't reach the food databases just now, try again in a moment, or enter it manually.",
      });
    }
    if (result.status === "not_found") {
      return res.status(404).json({ message: "Couldn't find that product, try search or enter it manually." });
    }
    res.json(result.food);
  });

  app.get("/api/athlete/food/search", requireRole("athlete"), async (req, res) => {
    const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (query.length < 2) return res.status(400).json({ message: "Enter at least 2 characters" });
    // USDA FoodData Central is the only backend for name search (Open Food Facts
    // is barcode-only), and searchFoodsByName returns [] when the key is unset.
    // Served as a plain 200 that looked exactly like "no food on earth matches
    // what you typed", for every search, forever.
    if (!usdaFoodLookupEnabled) {
      return res.status(503).json({
        message:
          "Search by name isn't set up on this server yet. Scan a barcode, or add the food manually.",
      });
    }
    const results = await storage.searchFoods(query);
    if (results.status === "unavailable") {
      return res.status(503).json({
        message: "Couldn't reach the food database just now, try again in a moment, or enter it manually.",
      });
    }
    res.json(results.foods);
  });

  // Photo-based meal logging -- the one AI-driven path in food logging (see
  // foodLogEntries' schema comment): no barcode/database entry exists for a
  // home-cooked or restaurant plate, so this is a real vision call rather
  // than a lookup.
  //
  // Free Agents only, like every other AI call an athlete can make. This
  // route used to argue its way out of that on the grounds that reading a
  // plate isn't coaching, which is true and turned out not to be the
  // deciding question: it is an uncapped vision call, two images at a time,
  // that any athlete on a paid roster could fire as often as they liked
  // against a flat per-athlete rate that never priced inference. The rest
  // of food logging -- barcode scan, database search, manual entry -- stays
  // open to every athlete, so a coached athlete can still log every meal
  // they eat. What they lose is having the AI read the plate for them.
  //
  // AND IT IS PART OF THE AI PLANS, NOT BASIC (2026-11-13). Basic is sold in its own words as
  // "No AI coach", and this is a main-model vision call on every plate. Logging a meal by
  // barcode, search or hand stays on every plan.
  //
  // AND A COACHED ATHLETE GETS IT AGAIN (2026-12-04, Scott: "So we should add the photo food
  // logging"), covered by their coach's live plan -- see mealPhotoAccessFor. The two objections
  // above are answered by the plan: the program's plan now prices the call, and a coach with no
  // live plan pauses it. It is the ONE AI feature a coached athlete has.
  app.post("/api/athlete/food/analyze-photo", requireRole("athlete"), requireMealPhotoAccess, async (req, res) => {
    const schema = z.object({
      images: z
        .array(z.object({ mediaType: z.enum(["image/jpeg", "image/png"]), data: z.string().min(1) }))
        .min(1)
        .max(2),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const result = await storage.analyzeMealPhoto(parsed.data.images);
    if ("error" in result) return res.status(422).json({ message: result.error });
    res.json(result);
  });

  app.get("/api/athlete/calendar", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ start: z.string(), end: z.string() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "start and end query params required" });
    }
    const entries = await storage.getCalendarForAthlete(
      user.id,
      parsed.data.start,
      parsed.data.end,
    );
    res.json(entries);
  });

  app.get("/api/athlete/calendar-link", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const token = await storage.getOrCreateCalendarToken(user.id);
    res.json({ token });
  });

  app.get("/api/athlete/progress", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const summary = await storage.getAthleteProgressSummary(user.id);
    const streak = await storage.getStreakForAthlete(user.id);
    res.json({ ...summary, ...streak });
  });

  // Persisted, stacking achievement case -- covers what used to be three
  // separate gamification ideas (workout-count milestones, streak badges,
  // PR milestones) in one system. Lazily re-checks thresholds on every read
  // so a workout logged directly via the offline queue, or any other path
  // that doesn't go through the completion branch of /api/athlete/log,
  // still self-heals the next time the trophy case is opened.
  app.get("/api/athlete/trophies", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const trophies = await storage.getTrophiesForAthlete(user.id);
    res.json(trophies);
  });

  // The program's own trophies, earned or not (shared/brand-extras.ts).
  app.get("/api/athlete/program-trophies", requireRole("athlete"), async (req, res) => {
    res.json(await storage.programTrophyDefinitionsForAthlete(currentUser(req).id));
  });

  // Backs the "see the trend" click on an exercise in the athlete's own
  // Recent PRs list -- scoped to their own id, no athleteId to validate.
  app.get("/api/athlete/exercise-history", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ exerciseId: z.coerce.number() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "exerciseId query param required" });
    }
    const history = await storage.getExerciseHistoryForAthlete(user.id, parsed.data.exerciseId);
    res.json(history);
  });

  // Uncapped version of the Progress page's Recent PRs card (which only
  // shows the top 5) -- backs the "View Full History" page.
  app.get("/api/athlete/pr-history", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const history = await storage.getFullPrHistoryForAthlete(user.id);
    res.json(history);
  });

  // The athlete's own muscle heat map. Same tally the coach sees on their
  // analytics page, scoped to this athlete's whole training rather than to
  // one coach's assignments -- see getMuscleLoadForOwnTraining. No
  // requireFreeAgent: a coached athlete has more logged work than anyone,
  // and none of this is programming, just a readback of what they trained.
  app.get("/api/athlete/muscle-load", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ days: z.coerce.number().min(1).max(180).optional() });
    const parsed = schema.safeParse(req.query);
    const tally = await storage.getMuscleLoadForOwnTraining(
      user.id,
      parsed.success ? parsed.data.days : undefined,
    );
    res.json(tally);
  });

  app.get("/api/athlete/recruiting-profile.pdf", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const [profile, summary] = await Promise.all([
      storage.getUser(user.id),
      storage.getAthleteProgressSummary(user.id),
    ]);
    const pdf = await buildRecruitingProfilePdf(profile!, summary, await pdfBrandForAthlete(user.id));
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${user.name.replace(/[^a-z0-9]+/gi, "-")}-recruiting-profile.pdf"`,
    );
    res.send(pdf);
  });

  app.get("/api/athlete/training-history.csv", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const rows = await storage.getFullTrainingHistoryForAthlete(user.id);
    const csv = buildTrainingHistoryCsv(rows);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${user.name.replace(/[^a-z0-9]+/gi, "-")}-training-history.csv"`,
    );
    res.send(csv);
  });

  app.get("/api/athlete/training-history.pdf", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const rows = await storage.getFullTrainingHistoryForAthlete(user.id);
    const pdf = await buildTrainingHistoryPdf(user.name, rows, await pdfBrandForAthlete(user.id));
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${user.name.replace(/[^a-z0-9]+/gi, "-")}-training-history.pdf"`,
    );
    res.send(pdf);
  });

  // A WEIGH-IN IS FOR EVERY ROLE THAT TRAINS (Scott, 2026-12-06: "coaches could log weights
  // that's fine"). These were athlete-only, so a coach or admin logging their own training had
  // nowhere to record a body weight. The account only ever reads and writes its OWN rows.
  app.get("/api/athlete/body-metrics", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const entries = await storage.getBodyMetricsForAthlete(user.id);
    res.json(entries);
  });

  app.post("/api/athlete/body-metrics", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const parsed = createBodyMetricSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const entry = await storage.createBodyMetric(user.id, parsed.data);
    res.status(201).json(entry);
  });

  app.patch("/api/athlete/body-metrics/:id", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const parsed = updateBodyMetricSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const entry = await storage.updateBodyMetric(user.id, Number(req.params.id), parsed.data);
    if (!entry) return res.status(404).json({ message: "Entry not found" });
    res.json(entry);
  });

  app.delete("/api/athlete/body-metrics/:id", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    await storage.deleteBodyMetric(user.id, Number(req.params.id));
    res.status(204).end();
  });

  // DATED STANDING HEIGHTS. The same trio as body-metrics above and the same gates, because it is
  // the same act -- a body measurement the athlete records about themselves -- and it is a separate
  // table for the reason stated on `athleteHeights` in shared/schema.ts.
  //
  // NONE OF THESE WRITES `users.heightIn`. That column has one writer (the profile edit, and
  // signup) and it is what the camera's height ruler divides by; a weigh-in-shaped surface moving
  // it would both give a fact a second writer and shift every subsequent capture's scale with
  // nothing on screen saying so. An athlete who has grown edits their profile.
  app.get("/api/athlete/heights", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    res.json(await storage.getAthleteHeights(user.id));
  });

  app.post("/api/athlete/heights", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = recordAthleteHeightSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const row = await storage.recordAthleteHeight(user.id, parsed.data);
    res.status(201).json(row);
  });

  app.delete("/api/athlete/heights/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    await storage.deleteAthleteHeight(user.id, Number(req.params.id));
    res.status(204).end();
  });

  // Exercises this athlete actually has logged history for -- the relevant
  // picker list for "which lift is this goal about", not the full bank.
  app.get("/api/athlete/exercises-with-history", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const coaches = await storage.getCoachesForAthlete(user.id);
    const coach = coaches[0];
    // A Free Agent has no coach: their lifts are on their own days (2026-11-17).
    if (!coach) return res.json(await storage.getOwnExercisesWithHistory(user.id));
    const list = await storage.getExercisesWithHistoryForAthlete(coach.id, user.id);
    res.json(list);
  });

  app.get(
    "/api/athlete/skill-exercises-with-history",
    requireRole("athlete"),
    // Reached by coached athletes too, so the three-branch rule rather than the
    // Free-Agent-only one -- see skillsAccessFor.
    requireSkillsAccess,
    async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getSkillExercisesWithHistoryForAthlete(user.id);
    res.json(list);
  });

  // Suggests an existing corrective for a fault flagged during a Skills
  // sprint/mechanics capture -- see getSuggestedCorrectivesForFault's
  // comment for why this is the one deliberate bridge back to the
  // strength-side exercises table.
  app.get("/api/athlete/suggested-correctives", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ faultCode: z.string().min(1) });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "faultCode query param required" });
    }
    const list = await storage.getSuggestedCorrectivesForFault(user.id, parsed.data.faultCode);
    res.json(list);
  });

  // Fetched by the sprint/mechanics tracker dialogs right before scoring a
  // capture -- resolves to whichever coach owns this skill assignment, so
  // an athlete always gets their own coach's sensitivity settings, never a
  // guessed one. Falls back to the built-in defaults transparently (see
  // resolveSkillFaultThresholds) when the coach never customized anything.
  app.get("/api/athlete/skill-fault-thresholds", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ skillAssignmentId: z.coerce.number() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "skillAssignmentId query param required" });
    }
    const thresholds = await storage.getSkillFaultThresholdsForAssignment(
      user.id,
      parsed.data.skillAssignmentId,
    );
    if (!thresholds) return res.status(404).json({ message: "Skill assignment not found" });
    res.json(thresholds);
  });

  app.get("/api/athlete/goals", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getGoalsForAthlete(user.id, req.query.history === "true");
    res.json(list);
  });

  // An AI target suggestion is coaching advice, so it belongs to the coach
  // when there is one -- see requireFreeAgent's own comment. The identical
  // panel on the coach's roster view (/api/coach/roster/:athleteId/goals)
  // is untouched: the coach asking the AI for a target for their athlete is
  // exactly who this is for.
  app.post("/api/athlete/goals/suggest", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const parsed = suggestGoalTargetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const suggestion = await storage.suggestGoalTarget(
      user.id,
      parsed.data.type === "exercise"
        ? { type: "exercise", exerciseId: parsed.data.exerciseId! }
        : { type: "testing", testingMetric: parsed.data.testingMetric! },
    );
    res.json(suggestion);
  });

  app.post("/api/athlete/goals", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = createGoalSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const goal = await storage.createGoal(user.id, user.id, parsed.data);
    res.status(201).json(goal);
  });

  app.delete("/api/athlete/goals/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    await storage.archiveGoal(user.id, Number(req.params.id));
    res.status(204).end();
  });

  // How far either side of the server's own date a submitted check-in date
  // may sit. One day, because that is exactly the spread real time zones
  // produce: an athlete in the Americas can still be on yesterday's local
  // calendar date when UTC has already rolled over, and one in Asia can
  // already be on tomorrow's. Anything outside that window is not somebody
  // checking in, it is a backfill of a day that has passed -- which would
  // quietly rewrite readiness history, the ACWR windows built on it, and
  // the coach's trend chart. Rejected rather than clamped, so a client bug
  // surfaces as an error instead of silently writing the wrong day.
  const WELLNESS_DATE_WINDOW_DAYS = 1;

  function wellnessDateWithinWindow(date: string): boolean {
    const submitted = Date.parse(`${date}T00:00:00Z`);
    if (Number.isNaN(submitted)) return false;
    const serverToday = Date.parse(`${todayIso()}T00:00:00Z`);
    return Math.abs(submitted - serverToday) <= WELLNESS_DATE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  }

  // The check-in for one training day. `date` is the day the reading is
  // FOR, defaulting to the server's today so an older client that sends
  // nothing behaves exactly as before. The athlete's day page passes its
  // own date, so opening Monday's workout on Tuesday to tick off the last
  // two exercises shows Monday's reading rather than an empty form for
  // Tuesday -- see WellnessGate, and submitWellnessCheckinSchema.date.
  // Kept at the /today path rather than renamed: an app already installed
  // on a phone keeps calling this exact URL.
  app.get("/api/athlete/wellness/today", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const requested = typeof req.query.date === "string" ? req.query.date : null;
    // A read of any date is harmless -- it is this athlete's own row either
    // way -- so a malformed one just falls back to today rather than 400ing
    // a page that is otherwise fine.
    const date = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : todayIso();
    const checkin = await storage.getWellnessCheckin(user.id, date);
    res.json(checkin ?? null);
  });

  app.post("/api/athlete/wellness", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = submitWellnessCheckinSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const { date: submittedDate, ...values } = parsed.data;
    if (submittedDate && !wellnessDateWithinWindow(submittedDate)) {
      return res.status(400).json({
        message: "That check-in is for a day that's already passed, it can't be filled in now.",
      });
    }
    const date = submittedDate ?? todayIso();
    // Only the very first submission for this day should start a CARA
    // session -- re-editing an already-submitted check-in later (an
    // athlete correcting their sleep number after the fact) must never
    // spin up a second training-time timer.
    const isFirstSubmissionForDate = !(await storage.getWellnessCheckin(user.id, date));
    const checkin = await storage.upsertWellnessCheckin(user.id, date, values);
    if (isFirstSubmissionForDate && (await storage.getCaraCapMinutesForAthlete(user.id)) != null) {
      await storage.startCaraTrainingSession(user.id);
    }
    res.status(201).json(checkin);
  });

  // The athlete has seen their program's welcome screens (brandExtras.welcomeScreens); shown once.
  app.post("/api/athlete/program-welcome-seen", requireRole("athlete"), async (req, res) => {
    await storage.markProgramWelcomeSeen(currentUser(req).id);
    res.status(204).end();
  });

  // The program's own check-in questions and today's answers (brandExtras.checkinQuestions).
  // Answers live in their own table and never change the readiness score.
  app.get("/api/athlete/program-checkin", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const requested = typeof req.query.date === "string" ? req.query.date : null;
    const date = requested && wellnessDateWithinWindow(requested) ? requested : todayIso();
    const branding = await storage.getEffectiveBrandingForUser(user.id);
    const questions = branding?.brandExtras?.checkinQuestions ?? [];
    const answers = questions.length ? await storage.getProgramCheckinAnswers(user.id, date, date) : [];
    res.json({ date, questions, answers: Object.fromEntries(answers.map((a) => [a.questionId, a.value])) });
  });

  app.post("/api/athlete/program-checkin", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = programCheckinSubmitSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const date = parsed.data.date ?? todayIso();
    if (!wellnessDateWithinWindow(date)) {
      return res.status(400).json({ message: "That check-in is for a day that's already passed, it can't be filled in now." });
    }
    const branding = await storage.getEffectiveBrandingForUser(user.id);
    const byId = new Map((branding?.brandExtras?.checkinQuestions ?? []).map((q) => [q.id, q]));
    // An answer to a question the coach has since removed is set aside, never refused.
    const answers = parsed.data.answers.flatMap((a) => {
      const q = byId.get(a.questionId);
      return q && programAnswerFits(q.kind, a.value) ? [{ questionId: q.id, questionText: q.text, value: a.value.trim() }] : [];
    });
    const saved = await storage.upsertProgramCheckinAnswers(user.id, date, answers);
    res.status(201).json({ saved: saved.length });
  });

  app.get("/api/athlete/wellness/history", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    // Default (14) matches every other caller of this table -- the
    // Recovery & Vitals trend page (recovery.tsx) asks for a season-length
    // window instead so slow-moving metrics like VO2 Max actually show a
    // trend, capped well short of "the athlete's entire history" to keep
    // the query cheap.
    const requested = Number(req.query.limit);
    const limit = Number.isFinite(requested) ? Math.min(Math.max(Math.round(requested), 1), 180) : 14;
    const history = await storage.getWellnessHistoryForAthlete(user.id, limit);
    res.json(history.map((h) => ({ ...h, ...computeReadiness(h) })));
  });

  // Injury history -- every athlete, coached or Free Agent, can log their
  // own (a coach can also log one for a roster athlete via the roster route
  // below). Feeds getAthleteAiContext so every AI bot -- program builder,
  // nutrition, readiness, form-check -- knows about it, not just whichever
  // one the athlete happens to mention it to.
  app.get("/api/athlete/injury-history", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const history = await storage.getInjuryHistoryForAthlete(user.id);
    res.json(history);
  });

  app.post("/api/athlete/injury-history", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = submitInjurySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const entry = await storage.addInjuryHistoryEntry(user.id, parsed.data);
    res.status(201).json(entry);
  });

  app.patch("/api/athlete/injury-history/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ resolved: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "resolved must be true or false" });
    }
    const entry = await storage.setInjuryResolved(user.id, Number(req.params.id), parsed.data.resolved);
    if (!entry) return res.status(404).json({ message: "Injury entry not found" });
    res.json(entry);
  });

  app.delete("/api/athlete/injury-history/:id", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    await storage.deleteInjuryHistoryEntry(user.id, Number(req.params.id));
    res.status(204).end();
  });

  // Deliberately its own endpoint, not folded into /api/athlete/day -- an AI
  // call (or a slow one) here should never add latency to loading the day's
  // actual workout. Returns null if there's no wellness check-in yet for the
  // date or AI isn't configured; the client just renders nothing either way.
  app.get("/api/athlete/readiness", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    // Free Agents only. This is the AI reading an athlete's wellness and
    // telling them how to train today, which is their coach's job when they
    // have one -- and unlike every other AI endpoint it fires on page load
    // with no action from the athlete, so on a coached roster it was the
    // largest unpriced inference cost on the platform: one generation per
    // athlete per day, roster-wide, forever. Returns null rather than 403
    // because the client already renders nothing for null.
    if (await athleteHasCoach(user.id)) return res.json(null);
    // AND ONLY ON A PLAN THAT HAS THE AI COACH (2026-11-13). This fired once a day for every
    // Free Agent whatever they held, Basic included, which is sold as "No AI coach": the one AI
    // cost on the cheapest plan that nobody had to press anything to incur. Null, not 402, for
    // the reason above -- the page asks on its own and draws nothing for null.
    if (!(await hasAthletePaidForAiAccess(user.id, user.email, "strengthAi"))) return res.json(null);
    const date = typeof req.query.date === "string" ? req.query.date : todayIso();
    const briefing = await storage.getOrCreateReadinessBriefing(user.id, date);
    res.json(briefing ? { briefing: briefing.briefing } : null);
  });

  // Same isolation principle as /api/athlete/readiness above -- its own
  // lazily-fetched endpoint so a slow/unconfigured AI call never blocks the
  // progress page. Cached per calendar week, so this only ever generates
  // (and notifies) once per athlete per week.
  app.get("/api/athlete/digest", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    // Free Agents only, same reasoning as /api/athlete/readiness above --
    // a coached athlete's weekly summary comes from their coach, who has
    // their own AI digest of the whole roster. Also fires unprompted, once
    // per athlete per week.
    if (await athleteHasCoach(user.id)) return res.json(null);
    // The AI plans only, as the readiness note above.
    if (!(await hasAthletePaidForAiAccess(user.id, user.email, "strengthAi"))) return res.json(null);
    const { digest, isNew } = await storage.getOrCreateAthleteDigest(user.id);
    if (isNew && digest) {
      await notifyUser(
        user.id,
        "digest",
        "Your Weekly Training Summary",
        digest.digest,
        "/athlete/progress",
      );
    }
    res.json(digest ? { digest: digest.digest } : null);
  });

  // Never a private channel -- every message either side sends is readable
  // by the athlete's coach too (see the matching /api/coach/roster/:id/chat
  // route below), which stays true for a Free-Agent-era history even after
  // they join a coach. Gated the same as the AI-programs routes above: a
  // Free Agent is the only one who ever reaches requirePaidAiAccess here --
  // requireFreeAgent already rejects a coached athlete before that, since
  // the coach is their guidance now, not the AI.
  app.get(
    "/api/athlete/chat",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("strengthAi"),
    async (req, res) => {
      const user = currentUser(req);
      const messages = await storage.getChatMessagesForAthlete(user.id);
      res.json(messages);
    },
  );

  app.post(
    "/api/athlete/chat",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("strengthAi"),
    async (req, res) => {
      const user = currentUser(req);
      const parsed = sendChatMessageSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid message" });
      // "Build me a 30 minute leg workout", or "make it shorter" after one was shown, is answered
      // with the Workout Picker's own rules and no model (server/workout-picker.ts). Everything
      // else is the chat as it always was.
      const today = parsed.data.today ?? formatISO(new Date(), { representation: "date" });
      // What is on today, moving today's workout, a percent or the plates for a weight, and how
      // to do a library exercise are answered from Forge's own data (server/coach-chat-actions.ts).
      const acted = await coachActionReply(user.id, parsed.data.content, today);
      if (acted) return res.status(201).json(acted);
      const picked = await pickerChatReply(user.id, parsed.data.content, today);
      if (picked) return res.status(201).json(picked);
      const result = await storage.sendAthleteChatMessage(user.id, parsed.data.content);
      // A posted Forge program the reply names gets a button that opens it.
      res.status(201).json({ ...result, assistantMessage: await withProgramButtons(result.assistantMessage) });
    },
  );

  // Golf Swing/Hitting/Pitching sport-specialist coaches -- one route shape
  // for all three (see requireFreeAgentAddOn's own comment), gated on top of
  // requireFreeAgent the same way requirePaidAiAccess is above, but keyed to
  // a specific $7.99 add-on purchase instead of the strengthAi/skillsAi
  // subscription tiers. Same "readable by nobody but the athlete" shape as
  // /api/athlete/chat, except there genuinely is no coach to loop in here --
  // see sendSportCoachChatMessage's system prompt for how that's handled.
  app.get(
    "/api/athlete/coach/:addOnId/chat",
    requireRole("athlete"),
    requireFreeAgent,
    requireFreeAgentAddOn,
    async (req, res) => {
      const user = currentUser(req);
      // Narrowed, not cast. These two routes are the SPORT COACH chat; an add-on that is not a
      // coach has no prompt, no topic and no principles behind it, and casting one through
      // would ask a putting coach a barbell question. The compiler caught exactly this when
      // video_analysis joined the add-on union.
      const addOnId = req.params.addOnId as FreeAgentAddOnId;
      if (!isSportCoachAddOn(addOnId)) return res.status(404).json({ message: "No such coach" });
      const messages = await storage.getSportCoachChatMessages(user.id, addOnId);
      res.json(messages);
    },
  );

  app.post(
    "/api/athlete/coach/:addOnId/chat",
    requireRole("athlete"),
    requireFreeAgent,
    requireFreeAgentAddOn,
    async (req, res) => {
      const user = currentUser(req);
      const addOnId = req.params.addOnId as FreeAgentAddOnId;
      if (!isSportCoachAddOn(addOnId)) return res.status(404).json({ message: "No such coach" });
      const parsed = sendChatMessageSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid message" });
      const result = await storage.sendSportCoachChatMessage(user.id, addOnId, parsed.data.content);
      res.status(201).json(result);
    },
  );

  app.get("/api/athlete/day", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      assignmentId: z.coerce.number(),
      programDayId: z.coerce.number(),
      date: z.string(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "Missing or invalid query params" });
    }
    const detail = await storage.getWorkoutDayDetail(
      user.id,
      parsed.data.assignmentId,
      parsed.data.programDayId,
      parsed.data.date,
    );
    if (!detail) return res.status(404).json({ message: "Workout not found" });
    res.json(detail);
  });

  // Lightweight version of the above -- just exercise names + sets/reps, no
  // logging state or history -- backs the Calendar Today view's inline
  // expand, so tapping to peek at a workout doesn't navigate away from the
  // calendar at all.
  app.get("/api/athlete/day-preview", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      assignmentId: z.coerce.number(),
      programDayId: z.coerce.number(),
      // Which programme the ids belong to. Absent means exercise, so every caller that predates
      // skill previews keeps working unchanged.
      kind: z.enum(["exercise", "skill"]).optional(),
    });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "Missing or invalid query params" });
    }
    const preview =
      parsed.data.kind === "skill"
        ? await storage.getSkillDayPreview(user.id, parsed.data.assignmentId, parsed.data.programDayId)
        : await storage.getWorkoutDayPreview(user.id, parsed.data.assignmentId, parsed.data.programDayId);
    if (!preview) return res.status(404).json({ message: "Workout not found" });
    res.json(preview);
  });

  // Skill-day view -- the day's plan, plus (when ?date= is given) that
  // occurrence's completion state. date is optional since the coach-preview
  // path through SkillDayViewDialog has none to give (it's previewing the
  // program's structure, not one athlete's specific occurrence of it).
  app.get(
    "/api/athlete/skill-day/:skillAssignmentId/:skillProgramDayId",
    requireRole("athlete"),
    // Reached by coached athletes too, so the three-branch rule rather than the
    // Free-Agent-only one -- see skillsAccessFor.
    requireSkillsAccess,
    async (req, res) => {
      const user = currentUser(req);
      const date = typeof req.query.date === "string" ? req.query.date : undefined;
      const detail = await storage.getSkillDayForAthlete(
        user.id,
        Number(req.params.skillAssignmentId),
        Number(req.params.skillProgramDayId),
        date,
      );
      if (!detail) return res.status(404).json({ message: "Skill session not found" });
      res.json(detail);
    },
  );

  app.post(
    "/api/athlete/skill-day/:skillAssignmentId/:skillProgramDayId/complete",
    requireRole("athlete"),
    // Reached by coached athletes too, so the three-branch rule rather than the
    // Free-Agent-only one -- see skillsAccessFor. RECORDING rather than reading, so this is the
    // one of the two gates a PARKED seat is refused by; the GETs beside it still open.
    requireSkillsRecording,
    async (req, res) => {
      const user = currentUser(req);
      const parsed = setSkillDayCompleteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const log = await storage.setSkillDayComplete(
        user.id,
        Number(req.params.skillAssignmentId),
        Number(req.params.skillProgramDayId),
        parsed.data.date,
        parsed.data.completed,
      );
      if (!log) return res.status(404).json({ message: "Skill assignment not found" });
      res.status(200).json(log);
    },
  );

  // Hand-typed value for one specific planned set of a drill -- the skill
  // sheet's equivalent of the strength side's per-set weight/reps save. See
  // upsertSkillSetEntrySchema's own comment for why exactly one of
  // elapsedSeconds/manualResult is the meaningful field depending on the
  // drill's trackingLevel.
  app.put(
    "/api/athlete/skill-day/:skillAssignmentId/:skillProgramDayId/:skillProgramExerciseId/sets/:setNumber",
    requireRole("athlete"),
    // Reached by coached athletes too, so the three-branch rule rather than the
    // Free-Agent-only one -- see skillsAccessFor. RECORDING rather than reading, so this is the
    // one of the two gates a PARKED seat is refused by; the GETs beside it still open.
    requireSkillsRecording,
    async (req, res) => {
      const user = currentUser(req);
      const parsed = upsertSkillSetEntrySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const { date, ...entry } = parsed.data;
      const row = await storage.upsertSkillSetEntry(
        user.id,
        Number(req.params.skillAssignmentId),
        Number(req.params.skillProgramDayId),
        date,
        Number(req.params.skillProgramExerciseId),
        Number(req.params.setNumber),
        entry,
      );
      if (!row) return res.status(404).json({ message: "Skill drill not found" });
      res.status(200).json(row);
    },
  );

  app.get(
    "/api/athlete/skill-assignments/:assignmentId/days/:skillProgramDayId/comments",
    requireRole("athlete"),
    // Reached by coached athletes too, so the three-branch rule rather than the
    // Free-Agent-only one -- see skillsAccessFor.
    requireSkillsAccess,
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const skillProgramDayId = Number(req.params.skillProgramDayId);
      const owned = await storage.getSkillAssignmentForAthlete(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Skill assignment not found" });
      const comments = await storage.getSkillDayComments(assignmentId, skillProgramDayId);
      res.json(comments);
    },
  );

  app.post(
    "/api/athlete/skill-assignments/:assignmentId/days/:skillProgramDayId/comments",
    requireRole("athlete"),
    // Reached by coached athletes too, so the three-branch rule rather than the
    // Free-Agent-only one -- see skillsAccessFor. RECORDING rather than reading, so this is the
    // one of the two gates a PARKED seat is refused by; the GETs beside it still open.
    requireSkillsRecording,
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const skillProgramDayId = Number(req.params.skillProgramDayId);
      const owned = await storage.getSkillAssignmentForAthlete(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Skill assignment not found" });
      const parsed = createSkillDayCommentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      // Same rule as the workout-day comment above.
      if (parsed.data.videoUrl && (await isTrackingOptedOut(user.id))) {
        return res.status(403).json({ message: TRACKING_OFF_MESSAGE });
      }
      const comment = await storage.addSkillDayComment(assignmentId, skillProgramDayId, user.id, parsed.data);

      // Same "self-assigned has nobody to notify" guard as the sprint/
      // mechanics fault notification below -- a Free Agent's own skill
      // program (or self-enrolled Class lesson) stores their own id as
      // coachId, so there's no real coach on the other end of this thread.
      if (owned.coachId !== user.id) {
        const hasVideo = !!parsed.data.videoUrl || !!parsed.data.imageUrl;
        const title = hasVideo ? "New video from an athlete" : "New comment from an athlete";
        const body = `${user.name}: ${parsed.data.body}`;
        await notifyUser(owned.coachId, hasVideo ? "video" : "comment", title, body, "/coach/roster");
      }

      res.status(201).json(comment);
    },
  );

  // ---------------- Athlete: skill camera sessions (sprint/agility) ----------------
  // Which SPRINT_PRESETS id (client/src/lib/sprint-tracking.ts) rolls up into
  // which combine-standard testing field -- only the three named presets
  // with a real combine equivalent. "10yd"/"20yd" splits and "custom" have
  // no standard column to land in, so they stay Skills-session-only.
  const SPRINT_PRESET_TESTING_FIELD: Record<
    string,
    "fortyYardDash" | "proAgilitySeconds" | "threeConeSeconds"
  > = {
    "40yd": "fortyYardDash",
    "5-10-5": "proAgilitySeconds",
    "3-cone": "threeConeSeconds",
  };

  app.post(
    "/api/athlete/skill-session-logs",
    requireRole("athlete"),
    // Reached by coached athletes too, so the three-branch rule rather than the
    // Free-Agent-only one -- see skillsAccessFor. RECORDING rather than reading, so this is the
    // one of the two gates a PARKED seat is refused by; the GETs beside it still open.
    requireSkillsRecording,
    async (req, res) => {
    const user = currentUser(req);
    const parsed = createSkillSessionLogSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    if (await isTrackingOptedOut(user.id)) {
      return res
        .status(403)
        .json({ message: "Camera-tracking collection is turned off for this athlete at a parent/guardian's request." });
    }
    // Confirms this assignment is actually the requesting athlete's own --
    // getSkillDayForAthlete already does this same check for reads, this is
    // the write-path equivalent so a session log can't be attributed to an
    // assignment/day/exercise that isn't really this athlete's.
    const detail = await storage.getSkillDayForAthlete(
      user.id,
      parsed.data.skillAssignmentId,
      parsed.data.skillProgramDayId,
    );
    if (!detail) return res.status(404).json({ message: "Skill session not found" });
    // ...and that the drill is actually one of that day's. The check above
    // only ever covered the assignment and the day, though the comment
    // claimed otherwise, so a capture could be filed against any
    // skillProgramExercises row in the table -- a drill from another day,
    // another program, or another coach entirely. That row is how every
    // read resolves which drill a session belongs to, so the capture then
    // surfaced in a stranger's drill history and on their leaderboard.
    if (!detail.exercises.some((ex) => ex.id === parsed.data.skillProgramExerciseId)) {
      return res.status(400).json({ message: "That drill isn't on this day." });
    }
    const log = await storage.createSkillSessionLog(user.id, parsed.data);

    // Push a recognized combine-drill sprint capture into the same testing-
    // history snapshot a coach's manual roster edit already drives (see
    // updateUserProfile's testingResults snapshot logic) -- so a video-timed
    // 40 or 5-10-5 shows up on the team leaderboard/trend chart without the
    // coach re-typing a number they just watched the app measure.
    //
    // recordCameraTimedCombineResult, not updateUserProfile: an automatic
    // capture only ever improves the athlete's number, never replaces a
    // faster one with a slower rep. See that function's own comment for why
    // a manual edit deliberately keeps the opposite (set-what-I-typed)
    // behavior.
    if (parsed.data.trackingLevel === "sprint" && parsed.data.presetId && parsed.data.elapsedSeconds != null) {
      const testingField = SPRINT_PRESET_TESTING_FIELD[parsed.data.presetId];
      if (testingField) {
        await storage.recordCameraTimedCombineResult(user.id, testingField, parsed.data.elapsedSeconds);
      }
    }

    // Same "flag it for the coach" treatment the strength side's leg-drive
    // asymmetry check gets (see evaluateLegDriveAsymmetryFlags below) -- a
    // captured session's faults are already a whole-capture aggregate read
    // (detectSprintFaults/detectMechanicsFaults run against the full
    // capture, not a single noisy frame), so each faulted session is its
    // own notification-worthy event, the same per-submission granularity
    // leg_asymmetry uses rather than needing its own multi-session
    // consistency check.
    if (parsed.data.faults && parsed.data.faults.length > 0) {
      const coachId = await storage.getSkillAssignmentCoachId(parsed.data.skillAssignmentId);
      // A Free Agent's self-assigned program (or a self-enrolled Class
      // lesson) stores the athlete's own id as coachId -- see the comment on
      // POST /api/athlete/my/skill-assignments. Nobody to notify in that
      // case: notifyUser(coachId) would tell the athlete about themselves in
      // the third person and link to /coach/analytics, a route their own
      // role can't open.
      if (coachId && coachId !== user.id) {
        const exerciseName =
          detail.exercises.find((e) => e.id === parsed.data.skillProgramExerciseId)?.name ?? "a drill";
        const body = parsed.data.faults.map((f) => f.label).join("; ");
        await notifyUser(
          coachId,
          "skill_fault",
          `${user.name} showed a mechanics flag on ${exerciseName}`,
          body,
          "/coach/analytics",
        );
      }
    }

    res.status(201).json(log);
  });

  // The athlete's own drill history: every sprint time and mechanics number they have recorded.
  // A READ, so the skills read gate (a parked athlete keeps it); the numbers are the athlete's own.
  app.get(
    "/api/athlete/skill-session-history",
    requireRole("athlete"),
    requireSkillsAccess,
    async (req, res) => {
      const user = currentUser(req);
      res.json(await storage.getOwnSkillSessionHistory(user.id));
    },
  );

  app.get(
    "/api/athlete/skill-session-logs",
    requireRole("athlete"),
    // Reached by coached athletes too, so the three-branch rule rather than the
    // Free-Agent-only one -- see skillsAccessFor.
    requireSkillsAccess,
    async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ skillProgramExerciseId: z.coerce.number() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "skillProgramExerciseId query param required" });
    }
    const logs = await storage.getSkillSessionLogsForExercise(user.id, parsed.data.skillProgramExerciseId);
    res.json(logs);
  });

  // Opt-in only -- the athlete explicitly taps "save clip for coach" on the
  // mechanics or sprint tracker's review screen (see
  // MechanicsTrackerDialog's privacy comment); a session that's never opted
  // into never reaches this route at all. Returns the URL to attach as
  // videoUrl on the skill-session-log POST above.
  // Same three roles as /api/athlete/form-video above, and for the same reason:
  // the mechanics and sprint trackers are reachable from coach and admin self
  // training too.
  app.post(
    "/api/athlete/skill-video",
    requireRole(["athlete", "coach", "admin"]),
    requireVideoTrackingAccess,
    requireDiskSpace,
    (req, res) => {
      const user = currentUser(req);
      uploadSkillVideo.single("video")(req, res, async (err: unknown) => {
        if (err) {
          const message = err instanceof Error ? err.message : "Upload failed";
          return res.status(400).json({ message });
        }
        if (!req.file) {
          return res.status(400).json({ message: "No video file provided" });
        }
        const url = `/uploads/skill-videos/${req.file.filename}`;
        await storage.recordUploadedFile(url, user.id);
        // Signed like any other JSON response now -- see the matching
        // comment on the form-video upload route above.
        res.status(201).json({ url });
      });
    },
  );

  // ---------------- Athlete: restricted/modified workout auto-generation ----------------
  // Swaps every exercise in one day that would aggravate today's flagged
  // pain into a safe alternative, in one AI-driven shot. Free Agents only,
  // same as swap-exercise -- this comment used to claim it was "free like
  // swap-exercise", which was wrong in both directions: swap-exercise has
  // always been behind requireFreeAgent, and this route had no gate at all.
  // A coached athlete's session is their coach's to change; an AI silently
  // rewriting the prescribed day is a worse outcome than an unpriced one.
  // The safety case is real and is served by the pain flags themselves,
  // which still surface to the athlete and to their coach.
  // Writes to assignment_exercise_overrides (this occurrence only),
  // never program_exercises, so no other athlete on a shared program is
  // affected.
  app.post(
    "/api/athlete/assignments/:assignmentId/days/:programDayId/modified-workout",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const programDayId = Number(req.params.programDayId);
      const schema = z.object({ date: z.string() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "date is required" });
      }
      const result = await storage.generateModifiedWorkout(
        user.id,
        assignmentId,
        programDayId,
        parsed.data.date,
      );
      if ("error" in result) return res.status(422).json({ message: result.error });
      res.json(result);
    },
  );

  app.delete(
    "/api/athlete/assignments/:assignmentId/days/:programDayId/modified-workout",
    requireRole("athlete"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const programDayId = Number(req.params.programDayId);
      const owned = await storage.getAssignmentForAthlete(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Assignment not found" });
      await storage.clearModifiedWorkout(assignmentId, programDayId);
      res.status(204).end();
    },
  );

  app.post("/api/athlete/log", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const parsed = submitWorkoutLogSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const hasTrackedSet = parsed.data.entries.some((entry) => entry.sets.some(setHasTrackedData));
    // TRACKING OFF KEEPS THE TYPED SETS. This used to answer 403 for the whole save, which threw
    // away every weight and rep in it along with the camera numbers it was meant to stop. The
    // camera part is dropped and the rest is saved; the answer says so.
    const trackingOff = hasTrackedSet && (await isTrackingOptedOut(user.id));
    const storedSets = trackingOff
      ? await storage.getStoredSetsForDay(user.id, parsed.data)
      : new Map<string, Record<string, unknown>>();
    const stripped = parsed.data.entries.map((entry) => {
      const key = entry.programExerciseId != null ? `pe:${entry.programExerciseId}` : `c:${entry.correctiveId}`;
      const sets = entry.sets.map((set) => withoutNewCameraData(set, storedSets.get(`${key}:${set.setNumber}`)));
      return { entry: { ...entry, sets: sets.map((s) => s.set) }, dropped: sets.some((s) => s.dropped) };
    });
    const cameraDataNotKept = trackingOff && stripped.some((s) => s.dropped);
    const input = trackingOff ? { ...parsed.data, entries: stripped.map((s) => s.entry) } : parsed.data;
    const log = await storage.submitWorkoutLog(user.id, input);
    if (!log) return res.status(404).json({ message: "Assignment not found" });
    const legDriveFlag = await storage.evaluateLegDriveAsymmetryFlags(
      parsed.data.assignmentId,
      input.entries,
    );
    if (legDriveFlag) {
      const body = legDriveFlag.flags
        .map((f) => `${f.exerciseName}: ${f.weakSide} leg driving ${f.avgAsymmetryPercent}% less than the other`)
        .join("; ");
      await notifyUser(
        legDriveFlag.coachId,
        "leg_asymmetry",
        `${user.name} showed a leg-drive imbalance today`,
        body,
        "/coach/analytics",
      );
    }
    // Same treatment as skill-session faults (see POST
    // /api/athlete/skill-session-logs) -- strength-side form faults
    // previously only ever surfaced if a coach happened to open the set
    // itself.
    const formFaultFlag = await storage.evaluateFormFaultFlags(parsed.data.assignmentId, input.entries);
    if (formFaultFlag) {
      const body = formFaultFlag.flags.map((f) => `${f.exerciseName}: ${f.faultLabels.join("; ")}`).join(" · ");
      await notifyUser(
        formFaultFlag.coachId,
        "form_fault",
        `${user.name} had a form flag today`,
        body,
        "/coach/analytics",
      );
    }
    // ACWR was previously purely pull-based -- a coach only ever saw a
    // red-zone ratio by opening the roster page or the per-athlete history
    // chart themselves. This is the proactive counterpart, same
    // dedup-via-unique-index reasoning as evaluateAcwrRiskFlag's own
    // comment: fires once per athlete on the day their ratio first lands
    // in the red zone, not on every set logged while it stays there.
    const acwrFlag = await storage.evaluateAcwrRiskFlag(parsed.data.assignmentId, user.id);
    if (acwrFlag) {
      await notifyUser(
        acwrFlag.coachId,
        "acwr_risk",
        `${user.name}'s training load is in the high-risk zone`,
        `Acute:chronic workload ratio is ${acwrFlag.ratio.toFixed(2)} today -- their recent training volume has spiked well above what they've been adapting to. Worth a look before their next session.`,
        "/coach/analytics",
      );
    }
    // Ensures a session exists before touching/closing it -- see
    // ensureCaraTrainingSessionOpen's own comment for why this can no
    // longer just rely on the wellness check-in route having already
    // started one. Every save while a CARA training session is open is
    // "still actively training" evidence -- completion closes it outright,
    // anything else just resets the idle clock. Both remain no-ops when
    // CARA isn't enabled for this athlete's coach (most days, for most
    // coaches, since this is opt-in).
    await storage.ensureCaraTrainingSessionOpen(user.id);
    let newlyUnlockedTrophies: Awaited<ReturnType<typeof storage.checkAndAwardTrophies>>["newlyUnlocked"] = [];
    if (parsed.data.completed) {
      await storage.closeCaraSessionOnCompletion(user.id);
      // Completing a workout is the only moment totalCompleted/streak/PR
      // count can newly cross a threshold, so this is the one place we
      // surface "newly unlocked" for a celebratory toast -- a plain refetch
      // of the trophy case (e.g. the athlete's own progress page) never
      // re-announces something already earned.
      ({ newlyUnlocked: newlyUnlockedTrophies } = await storage.checkAndAwardTrophies(user.id));
    } else {
      await storage.touchCaraSession(user.id);
    }
    res.status(200).json({ ...log, newlyUnlockedTrophies, ...(cameraDataNotKept ? { cameraDataNotKept: true } : {}) });
  });

  // Reattaches a deferred-upload video (recorded with no Wi-Fi, uploaded
  // later from the local queue -- see client/src/lib/video-offline-store.ts)
  // to the exact set it came from. { attached: false } is the expected
  // outcome whenever the day/exercise/set has since changed underneath it
  // (edited, deleted, or already carrying a different video) -- the client
  // falls back to keeping the clip as a standalone entry in the Video Bank
  // rather than treating that as an error.
  //
  // Open to coach and admin for the same reason /api/athlete/form-video is: a coach
  // filming their own training uploads through the same queue, and until 2026-09-20 the
  // upload succeeded and the reattach 403'd, so the clip landed in the unattached list
  // with no page a coach could reach to link it. Every storage call below scopes by the
  // caller's own id, so a coach can only ever touch their own logs and their own clips.
  app.post("/api/athlete/log/attach-video", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const parsed = attachVideoToSetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    if (await isTrackingOptedOut(user.id)) {
      return res
        .status(403)
        .json({ message: "Camera-tracking collection is turned off for this athlete at a parent/guardian's request." });
    }
    const result = await storage.attachVideoToLoggedSet(user.id, parsed.data);
    if (!result.attached && result.cause === "not_your_upload") {
      // Never recorded: the unattached list is read back signed, so recording somebody else's
      // path here would mint a playable link to their footage (2026-10-24 audit).
      return res.status(403).json({ message: "That file isn't yours to attach." });
    }
    if (!result.attached) {
      // The clip is on disk and in uploaded_files; the only thing that failed is the link. The
      // row is what lets the Video Bank offer to link it by hand and the coach's page say a
      // clip is waiting -- before it, a failed attach was a localStorage entry on one phone.
      const { assignmentId, programDayId, date, programExerciseId, setNumber } = parsed.data;
      await storage.recordUnattachedVideoUpload({
        athleteId: user.id,
        videoUrl: parsed.data.videoUrl.split("?")[0],
        label: parsed.data.label ?? null,
        cause: result.cause,
        attachReason: parsed.data.reason ?? null,
        target: { assignmentId, programDayId, date, programExerciseId, setNumber },
      });
      return res.json({ attached: false, cause: result.cause });
    }
    res.json({ attached: true, via: result.via });
  });

  // ---------- The caller's own clips, for the compare tool ----------
  // Same three roles as /api/athlete/unattached-videos below, for the same reason: a coach or
  // admin filming their own training compares their own sets. Always the caller's own id --
  // somebody else's clips are the coach roster route above or the guardian route, each with its
  // own scope check. Watching a clip already recorded is never behind the camera entitlement
  // (CLAUDE.md, "Who may use the camera").
  app.get("/api/athlete/clips", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const movement = typeof req.query.movement === "string" ? req.query.movement : null;
    res.json(await storage.getClipsForAthlete(user.id, movement));
  });

  app.get("/api/athlete/clips/prior", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const exercise = String(req.query.exercise ?? "").trim();
    const before = String(req.query.before ?? "").trim();
    if (!exercise || !before) {
      return res.status(400).json({ message: "exercise and before are required" });
    }
    const days = req.query.minDays ? Number(req.query.minDays) : undefined;
    res.json(await storage.getPriorClipForAthlete(user.id, exercise, before, days));
  });

  app.get("/api/athlete/clips/:setId/frames", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const frames = await storage.getSetClipFramesForAthlete(user.id, Number(req.params.setId));
    if (!frames) return res.status(404).json({ message: "Clip not found" });
    res.json(frames);
  });

  // ---------- Unattached video uploads (see unattachedVideoUploads' schema comment) ----------

  app.get("/api/athlete/unattached-videos", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    res.json(await storage.listUnattachedVideoUploads(user.id));
  });

  // The sets an orphaned clip could be linked to: that clip's own day when the target date is
  // known, otherwise the last 30 days. Only sets with no video yet -- attaching never replaces.
  app.get("/api/athlete/unattached-videos/:id/candidate-sets", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const orphan = await storage.getUnattachedVideoUpload(user.id, Number(req.params.id));
    if (!orphan) return res.status(404).json({ message: "Clip not found" });
    res.json(await storage.listSetsAvailableForVideo(user.id, orphan.date));
  });

  app.post("/api/athlete/unattached-videos/:id/attach", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const parsed = attachUnattachedVideoSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    if (await isTrackingOptedOut(user.id)) {
      return res
        .status(403)
        .json({ message: "Camera-tracking collection is turned off for this athlete at a parent/guardian's request." });
    }
    const result = await storage.attachUnattachedVideoUpload(user.id, Number(req.params.id), parsed.data.workoutSetEntryId);
    if (!result) return res.status(404).json({ message: "Clip not found" });
    if (!result.attached) {
      return res.status(409).json({
        message:
          result.cause === "set_already_has_video"
            ? "That set already has a video. Pick a set without one."
            : "That set could not be found any more.",
        cause: result.cause,
      });
    }
    res.json(result);
  });

  app.post("/api/athlete/unattached-videos/:id/dismiss", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const ok = await storage.dismissUnattachedVideoUpload(user.id, Number(req.params.id));
    if (!ok) return res.status(404).json({ message: "Clip not found" });
    res.json({ ok: true });
  });

  // ---------- CARA (countable athletically-related activity) tracking ----------
  // All athlete-facing -- silently inert (open: null) for any athlete whose
  // coach hasn't opted into CARA compliance tracking.

  app.get("/api/athlete/cara/status", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const capMinutes = await storage.getCaraCapMinutesForAthlete(user.id);
    if (capMinutes == null) return res.json({ tracking: false, open: null });
    await storage.sweepStaleCaraSession(user.id);
    const open = await storage.getOpenCaraSession(user.id);
    const weekStart = startOfWeek(new Date());
    const weekEnd = addWeeks(weekStart, 1);
    const weeklyMinutes = await storage.getCaraWeeklyMinutesForAthlete(user.id, weekStart, weekEnd);
    // The idle prompt is a client-side decision (it just compares "now" to
    // lastActivityAt against IDLE_PROMPT_MINUTES), so the open session's
    // own timestamp is all the client needs -- no separate flag to keep in
    // sync.
    res.json({
      tracking: true,
      open: open ?? null,
      idlePromptMinutes: storage.IDLE_PROMPT_MINUTES,
      weeklyMinutes,
      capMinutes,
    });
  });

  app.post("/api/athlete/cara/confirm-active", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const session = await storage.confirmCaraSessionActive(user.id);
    res.json(session ?? null);
  });

  app.post("/api/athlete/cara/stop", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const session = await storage.stopCaraSessionManually(user.id);
    res.json(session ?? null);
  });

  // Athlete-initiated only: recorded and previewed client-side, uploaded
  // here solely when the athlete taps Save. A discarded clip never reaches
  // this route at all. requireVideoTrackingAccess is the real cost gate --
  // a coached athlete's video is already bounded by their team's retention
  // cap, but an unpaywalled Free Agent could otherwise save and upload
  // unlimited clips regardless of tier.
  // Open to coach and admin as well as athlete, because /coach/my and /admin/my
  // mount the same WorkoutPage and the same tracker dialogs, and every tracker
  // uploads through this one path (uploadOrQueueVideo hardcodes it). A coach
  // self-training got as far as the analysed capture and then lost the clip to a
  // 403. The clip is recorded against the uploader's own id either way, so the
  // retention sweep treats a coach's own lift exactly like an athlete's -- which
  // is the point: it is the same kind of data, and a second policy for it would be
  // the complicated answer, not the safe one.
  app.post(
    "/api/athlete/form-video",
    requireRole(["athlete", "coach", "admin"]),
    requireVideoTrackingAccess,
    requireDiskSpace,
    (req, res) => {
      const user = currentUser(req);
      uploadFormVideo.single("video")(req, res, async (err: unknown) => {
        if (err) {
          const message = err instanceof Error ? err.message : "Upload failed";
          return res.status(400).json({ message });
        }
        if (!req.file) {
          return res.status(400).json({ message: "No video file provided" });
        }
        const url = `/uploads/form-videos/${req.file.filename}`;
        await storage.recordUploadedFile(url, user.id);
        // Signed like any other JSON response now (no skipMediaSign) -- the
        // athlete's own in-session review dialog (SetVideoPreviewDialog)
        // opens immediately off this exact response's url, using this same
        // client session's local state, with no intervening fetch to pick
        // up a signature the way every other viewer (coach, admin) gets one
        // for free. An unsigned bare path here 403'd that dialog's <video>
        // load outright -- a real bug, not a coincidence of three unrelated
        // components all failing the same way. The client still saves this
        // verbatim as formCheckVideoUrl on the later workout-log write;
        // assertUploadedFileOwnedBy strips the query string back off before
        // that write ever reaches the database (see its own comment).
        res.status(201).json({ url });
      });
    },
  );

  // FILM THIS SET, AT THE RACK (2026-12-11). A rack tablet has nobody signed in: the practice
  // token is the credential (stationDevice), and the clip is filed as the ATHLETE's own footage,
  // attached to the set that was just saved, exactly where a clip from their own phone goes. Two
  // refusals come before anything is kept: an athlete who is not on the practice's team, and an
  // athlete whose camera collection is turned off. A refused clip's file is deleted.
  app.post("/api/public/weight-room/film", stationDevice, requireDiskSpace, (req, res) => {
    uploadFormVideo.single("video")(req, res, async (err: unknown) => {
      const discard = async () => {
        if (req.file) await fsPromises.unlink(req.file.path).catch(() => undefined);
      };
      try {
        if (err) return res.status(400).json({ message: err instanceof Error ? err.message : "Upload failed" });
        if (!req.file) return res.status(400).json({ message: "No video file provided" });
        const station = (req as StationRequest).station;
        const athleteId = Number(req.body?.athleteId);
        const exerciseId = Number(req.body?.exerciseId);
        const setNumber = Number(req.body?.setNumber);
        const idsAreWhole = [athleteId, exerciseId, setNumber].every((n) => Number.isInteger(n) && n > 0);
        if (!station || !idsAreWhole || !(await stationAthleteOnTeam(station.practice, athleteId))) {
          await discard();
          return res.status(404).json({ message: "That athlete is not on this team." });
        }
        if (await isTrackingOptedOut(athleteId)) {
          await discard();
          return res.status(403).json({ message: TRACKING_OFF_MESSAGE });
        }
        const url = `/uploads/form-videos/${req.file.filename}`;
        const result = await attachStationClip(station.practice, athleteId, exerciseId, setNumber, url);
        // Not attached (the set is not saved yet, or already has a clip): the file is kept under
        // the athlete, where their Video Bank offers to link it, the same as a phone clip.
        res.status(201).json({ attached: result.attached, cause: result.attached ? null : result.cause });
      } catch (caught) {
        await discard();
        const status = (caught as { status?: number }).status;
        if (typeof status === "number") return res.status(status).json({ message: (caught as Error).message });
        console.error("[weight-room] film upload failed", caught);
        res.status(500).json({ message: "The clip could not be saved." });
      }
    });
  });

  app.get(
    "/api/athlete/assignments/:assignmentId/days/:programDayId/comments",
    requireRole("athlete"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const programDayId = Number(req.params.programDayId);
      const owned = await storage.getAssignmentForAthlete(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Assignment not found" });
      const comments = await storage.getWorkoutComments(assignmentId, programDayId);
      res.json(comments);
    },
  );

  app.post(
    "/api/athlete/assignments/:assignmentId/days/:programDayId/comments",
    requireRole("athlete"),
    async (req, res) => {
      const user = currentUser(req);
      const assignmentId = Number(req.params.assignmentId);
      const programDayId = Number(req.params.programDayId);
      const owned = await storage.getAssignmentForAthlete(user.id, assignmentId);
      if (!owned) return res.status(404).json({ message: "Assignment not found" });
      const parsed = createWorkoutCommentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      // A clip on a comment is footage of the athlete like any set clip, and this route had no
      // opt-out check -- the one way video reached the server after a guardian turned it off.
      if (parsed.data.videoUrl && (await isTrackingOptedOut(user.id))) {
        return res.status(403).json({ message: TRACKING_OFF_MESSAGE });
      }
      const comment = await storage.addWorkoutComment(
        assignmentId,
        programDayId,
        user.id,
        parsed.data,
      );

      // Only the two events the coach actually asked to hear about --
      // never for program completions or team-wide activity.
      const hasVideo = !!parsed.data.videoUrl;
      const title = hasVideo ? "New video from an athlete" : "New comment from an athlete";
      const body = `${user.name}: ${parsed.data.body}`;
      // A bare "/coach/calendar" link landed the coach on whatever day the
      // calendar happened to default to (today), not the day this comment
      // is actually about -- easy to read as "broken" when the athlete
      // backfilled a past date, since nothing relevant shows up. Carrying
      // the day's identity lets the calendar page open straight to it (see
      // the query-param handling in coach/calendar.tsx).
      const link =
        `/coach/calendar?assignmentId=${assignmentId}&programDayId=${programDayId}` +
        `&athleteId=${user.id}&athleteName=${encodeURIComponent(user.name)}`;
      await notifyUser(owned.coachId, hasVideo ? "video" : "comment", title, body, link);

      res.status(201).json(comment);
    },
  );

  // ---------------- Athlete: Conversational AI program builder (Free Agent) ----------------
  // Same self-service pattern as the admin's own AI program builder above,
  // but only for a Free Agent (requireFreeAgent: zero coaches right now) --
  // once an athlete joins a team they're meant to rely on that coach, not
  // keep a parallel self-serve programs feature running. The AI-specific
  // routes below (ai-draft, chat, form-check) are further gated behind
  // requireFreeAgentAiChat/requireFreeAgentVideoAccess, real tiered paywalls
  // now (see shared/free-agent-tiers.ts); the plain CRUD routes (list/get/create/update/
  // delete) and the dedicated swap-exercise route stay free for every Free
  // Agent, so manual program building and exercise substitution always
  // work. No human reviews an AI edit before it applies (see
  // storage.generateProgramFromChat for why that's safe: it's the
  // athlete's own account, own data, same as admin's). The per-program
  // aiAuthored flag -- not the athlete's current coach status -- is what
  // gates the "full function" AI form-check, so an athlete who later joins
  // a team keeps these programs untouched alongside whatever their new
  // coach assigns.

  // Backs the manual program builder's exercise picker -- same catalog
  // (own exercises + every Forge-official one) the AI paths already see
  // via getVisibleExercisesForCoach, just exposed for a human to browse
  // instead of an AI to reference by id. Free for every Free Agent, same
  // as the plain CRUD program routes below.
  app.post(
    "/api/athlete/exercises/ai-search",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const parsed = z.object({ query: z.string().trim().min(1).max(200) }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
      const result = await storage.interpretExerciseSearchQuery(parsed.data.query);
      if (!result) {
        return res
          .status(422)
          .json({ message: "Couldn't interpret that search, try the filters below instead." });
      }
      res.json(result);
    },
  );

  app.get("/api/athlete/exercises", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getVisibleExercisesForCoach(user.id);
    res.json(list);
  });

  app.get("/api/athlete/exercises/:id", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const exercise = await storage.getExerciseDetail(id, user.id);
    if (!exercise || (!exercise.isForgeOfficial && !exercise.editable)) {
      return res.status(404).json({ message: "Exercise not found" });
    }
    res.json(exercise);
  });

  app.get("/api/athlete/programs", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    // getVisibleProgramsForCoach, not getProgramsByCoach, and it fixes two things at once.
    //
    // The signup welcome dialog and the dashboard card both promise a free agent can "start from
    // a Forge template". getProgramsByCoach returns only programs the athlete owns, so that
    // promise had no surface at all -- a brand-new athlete followed it to a Library that was
    // empty by construction. This is the same union the coach side has always used: your own
    // programs plus every Forge-official one.
    //
    // It also returns the shape the shared list component actually renders. ProgramListPage reads
    // weekCount, dayCount and assignedAthleteCount; getProgramsByCoach returns none of them, so
    // an athlete's own program card read "undefined wk - undefined days".
    const list = await storage.getVisibleProgramsForCoach(user.id);
    res.json(searchProgramsFromQueryParam(list, req.query.q));
  });

  app.get("/api/athlete/programs/:id", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    // Readable set, not owned set: a Forge-official program has to be fetchable for the athlete
    // to duplicate it, since duplication reads the detail and re-posts it as a new program of
    // their own. Ownership is reported honestly rather than hardcoded -- a Forge template is not
    // theirs and is not editable in place, which is exactly what makes "duplicate" the right
    // action on it.
    const program = await storage.getProgramFull(id);
    if (!program) return res.status(404).json({ message: "Program not found" });
    const { ownerIds } = await storage.getCoachAndAdminOwnerIds(user.id);
    // A Free Agent's readable owners are themselves and the admins, so anything not their own
    // here is an admin's program, and an admin's program is theirs to read only while posted.
    if (!ownerIds.includes(program.coachId) || (program.coachId !== user.id && !program.isPublished)) {
      return res.status(404).json({ message: "Program not found" });
    }
    const isOwn = program.coachId === user.id;
    res.json({
      ...program,
      isForgeOfficial: !isOwn,
      ownerLabel: isOwn ? "YOU" : "FORGE",
      editable: isOwn,
    });
  });

  app.post("/api/athlete/programs", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const parsed = programStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const program = await storage.createProgramWithStructure(user.id, parsed.data);
    res.status(201).json(program);
  });

  app.post(
    "/api/athlete/programs/ai-draft",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("strengthAi"),
    async (req, res) => {
      const user = currentUser(req);
      const parsed = generateProgramDraftSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const draft = await storage.generateProgramDraft(user.id, parsed.data.prompt, user.id);
      res.json(draft);
    },
  );

  app.put("/api/athlete/programs/:id", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    const parsed = programStructureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.updateProgramStructure(id, parsed.data, user.id);
    const updated = await storage.getProgramFull(id);
    res.json(updated);
  });

  app.delete("/api/athlete/programs/:id", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const owned = await assertCoachOwnsProgram(user.id, id);
    if (!owned) return res.status(404).json({ message: "Program not found" });
    await storage.deleteProgram(id);
    res.status(204).end();
  });

  app.get(
    "/api/athlete/programs/:id/chat",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("strengthAi"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const owned = await assertCoachOwnsProgram(user.id, id);
      if (!owned) return res.status(404).json({ message: "Program not found" });
      const messages = await storage.getProgramChatMessages(id);
      res.json(messages);
    },
  );

  app.post(
    "/api/athlete/programs/:id/chat",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("strengthAi"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const owned = await assertCoachOwnsProgram(user.id, id);
      if (!owned) return res.status(404).json({ message: "Program not found" });
      const parsed = sendProgramChatMessageSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid message" });
      const result = await storage.generateProgramFromChat(id, user.id, parsed.data.content);
      res.status(201).json(result);
    },
  );

  // The exercise-substitution agent -- deliberately its own narrow route,
  // never behind requirePaidAiAccess, so a Free Agent keeps this one AI
  // feature even with the general program builder/chat paywalled above.
  app.post(
    "/api/athlete/programs/:id/swap-exercise",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const owned = await assertCoachOwnsProgram(user.id, id);
      if (!owned) return res.status(404).json({ message: "Program not found" });
      const parsed = substituteExerciseSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
      const result = await storage.substituteExercise(
        id,
        parsed.data.programExerciseId,
        user.id,
        parsed.data.reason,
        parsed.data.notes,
      );
      if ("error" in result) return res.status(422).json({ message: result.error });
      res.status(200).json(result);
    },
  );

  // Nutrition education Q&A -- a "full function" AI feature like the
  // general chat/ai-draft/form-check, so it's paywalled the same way
  // (unlike swap-exercise, which stays free). Free Agent only: a coached
  // athlete's actual plan is their coach's call, not the AI's, and the
  // coach never reaches this route at all (requireFreeAgent already
  // guarantees that upstream).
  app.post(
    "/api/athlete/nutrition/ask",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("strengthAi"),
    async (req, res) => {
      const user = currentUser(req);
      const schema = z.object({ question: z.string().trim().min(3).max(500) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Ask a real question (3-500 characters)" });
      }
      const result = await storage.answerNutritionQuestion(user.id, parsed.data.question);
      if ("error" in result) return res.status(422).json({ message: result.error });
      res.status(200).json(result);
    },
  );

  // "Full function" AI form check -- see storage.submitFormCheck for why
  // this is the one place the AI critiques technique with no human review
  // step. Any program since 2026-11-17 (it was AI-built programs only, which
  // refused every Forge template and hand-built program).
  app.post(
    "/api/athlete/programs/:id/form-check",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("video"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      // Any program the athlete trains from: their own (the answer is kept in its chat) or one
      // on their calendar, such as a Forge program (the answer is returned to them alone).
      const owned = await assertCoachOwnsProgram(user.id, id);
      if (!owned && !(await storage.athleteHasProgramAssigned(user.id, id))) {
        return res.status(404).json({ message: "Program not found" });
      }
      const schema = z.object({
        exerciseName: z.string().trim().min(1).max(200),
        images: z
          .array(
            z.object({
              mediaType: z.enum(["image/jpeg", "image/png"]),
              data: z.string().min(1),
            }),
          )
          .min(1)
          .max(6),
        trackedMetrics: z
          .object({
            peakVelocityMps: z.number().optional().nullable(),
            meanVelocityMps: z.number().optional().nullable(),
            concentricSeconds: z.number().optional().nullable(),
            eccentricSeconds: z.number().optional().nullable(),
            barPathDeviationCm: z.number().optional().nullable(),
            formFaults: formFaultSchema.array().optional().nullable(),
            peakPowerWatts: z.number().optional().nullable(),
            meanPowerWatts: z.number().optional().nullable(),
            eccentricMeanVelocityMps: z.number().optional().nullable(),
            romCm: z.number().optional().nullable(),
            meanEai: z.number().optional().nullable(),
            velocityLossPercent: z.number().optional().nullable(),
            trustScores: z
              .object({
                repNumber: z.number(),
                score: z.number(),
                label: z.enum(["high", "medium", "low"]),
                notes: z.array(z.string()),
              })
              .array()
              .optional()
              .nullable(),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const result = await storage.submitFormCheck(
        id,
        user.id,
        parsed.data.exerciseName,
        parsed.data.images,
        parsed.data.trackedMetrics,
        !!owned,
      );
      if (!result) return res.status(404).json({ message: "Program not found" });
      res.status(201).json(result);
    },
  );

  // Schedule preview for a Free Agent's own self-assign dialog -- exact
  // mirror of /api/coach/programs/:id/schedule, gated to a Free Agent
  // athlete instead. See that route's own comment for the query shape.
  app.get(
    "/api/athlete/programs/:id/schedule",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const program = await storage.getProgramIfUsableByCoach(user.id, id);
      if (!program) return res.status(404).json({ message: "Program not found" });
      const schema = z.object({
        startDate: z.string(),
        trainingWeekdays: z
          .preprocess(
            (v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]),
            z.array(z.coerce.number().int().min(0).max(6)),
          )
          .optional(),
      });
      const parsed = schema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: "startDate query param required" });
      }
      const schedule = await storage.getProgramSchedule(id, parsed.data.startDate, parsed.data.trainingWeekdays);
      res.json(schedule);
    },
  );

  // Self-assignment: coachId and athleteId are both this athlete's own id.
  // Same bypass reasoning as /api/admin/my/assignments -- an athlete is
  // never on their own roster, so the coach-roster-membership check that
  // guards /api/coach/assignments would always (incorrectly) fail here.
  app.post("/api/athlete/my/assignments", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      programId: z.number(),
      startDate: z.string(),
      durationWeeks: z.number().int().min(1).max(12).default(1),
      dateOverrides: z.record(z.string(), z.string()).optional(),
      // 0=Sun..6=Sat -- "I train Mon/Wed/Fri," not three days in a row. See
      // storage.getProgramSchedule's own comment for the walk this drives
      // and why it only holds for a single pass through the program.
      trainingWeekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
      correctivesEnabled: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const usable = await storage.getProgramIfUsableByCoach(user.id, parsed.data.programId);
    if (!usable) return res.status(404).json({ message: "Program not found" });
    // A return-to-training program needs the clinician clearance, ticked in the season setup step.
    if (await refusedReturnToTrainingWithoutSetup(user.id, parsed.data.programId, res)) return;

    let dateOverrides = parsed.data.dateOverrides;
    if (parsed.data.trainingWeekdays && parsed.data.trainingWeekdays.length > 0) {
      const schedule = await storage.getProgramSchedule(
        parsed.data.programId,
        parsed.data.startDate,
        parsed.data.trainingWeekdays,
      );
      dateOverrides = Object.fromEntries(schedule.map((d) => [String(d.programDayId), d.defaultDate]));
    }

    const result = await storage.createAssignment(
      user.id,
      parsed.data.programId,
      [{ athleteId: user.id, correctivesEnabled: parsed.data.correctivesEnabled }],
      parsed.data.startDate,
      dateOverrides,
      parsed.data.durationWeeks,
    );
    res.status(201).json(result);
  });

  // ---------------- Movement profiles (camera-tracker knowledge) ----------------
  // Read by the camera tracker before a set starts (see bar-tracker-dialog.tsx)
  // -- any authenticated role, not just admin, since athletes and coaches are
  // the ones actually running tracked sets. See the admin movement-knowledge
  // routes for how a profile gets taught and applied in the first place.

  app.get("/api/movement-profiles/active/:movementType", requireAuth, async (req, res) => {
    // Cast, not a runtime coercion: a plain :name path segment is always a
    // single string at runtime (Express only produces string[] for a `*`
    // wildcard segment, which this route doesn't use) -- the wider type
    // here is this repo's installed @types/express (^5.0.0) not lining up
    // with its express runtime (^4.21.2), not anything this route does.
    const movementType = (req.params.movementType as string).trim();
    if (!movementType) {
      return res.status(400).json({ message: "movementType is required" });
    }
    const profile = await storage.getActiveMovementProfile(movementType);
    res.json(profile);
  });

  // ---------------- Athlete: Conversational AI skills program builder (Free Agent) ----------------
  // Exact mirror of the strength self-service block above -- same
  // requireFreeAgent gate, same plain-CRUD-free/AI-paywalled split -- but
  // against skillPrograms/skillExercises and gated behind "skillsAi"
  // instead of "strengthAi", since paying for one never unlocks the other.
  app.get(
    "/api/athlete/skill-exercises",
    requireRole("athlete"),
    requireFreeAgent,
    // The Skill BANK itself. Browsing was never gated -- only the AI features inside were -- so a
    // Basic Free Agent could read the whole skills library on a tier sold without skills.
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getVisibleSkillExercisesForFreeAgent(user.id);
    res.json(list);
  });

  app.get(
    "/api/athlete/skill-exercises/:id",
    requireRole("athlete"),
    requireFreeAgent,
    // THE DETAIL ROUTE NEEDS THE SAME GATE AS THE LIST (2026-10-15). The list above was gated
    // when "browsing was never gated" was found; this one was missed, and it is the route that
    // serves the drill itself -- its cues, its video, its whole payload -- by id. So a Basic or
    // AI Coach Free Agent, on a tier sold WITHOUT skills, could read every drill in the Skill
    // Bank one id at a time while the list that advertises them refused. Hiding a list is not a
    // permission check, which is this file's standing rule about buttons and applies exactly as
    // well to the route behind one.
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const skillExercise = await storage.getSkillExerciseDetail(id, user.id);
      if (!skillExercise || (!skillExercise.isForgeOfficial && !skillExercise.editable)) {
        return res.status(404).json({ message: "Skill exercise not found" });
      }
      res.json(skillExercise);
    },
  );

  app.get(
    "/api/athlete/skill-programs",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const list = await storage.getVisibleSkillProgramsForCoach(user.id);
      res.json(list);
    },
  );

  app.get(
    "/api/athlete/skill-programs/:id",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      // Readable set, not owned set -- same reasoning as GET /api/athlete/programs/:id
      // above. The list this page is reached from (getVisibleSkillProgramsForCoach)
      // already includes every admin-authored Forge skill program, and the card's
      // Duplicate button reads the detail before re-posting it, so an owned-only
      // fetch 404'd every Forge skill program the list had just offered. Ownership
      // is reported honestly instead of hardcoded to YOU/editable.
      const program = await storage.getSkillProgramFull(id);
      if (!program) return res.status(404).json({ message: "Skill program not found" });
      const { ownerIds } = await storage.getCoachAndAdminOwnerIds(user.id);
      if (!ownerIds.includes(program.coachId)) {
        return res.status(404).json({ message: "Skill program not found" });
      }
      const isOwn = program.coachId === user.id;
      res.json({
        ...program,
        isForgeOfficial: !isOwn,
        ownerLabel: isOwn ? "YOU" : "FORGE",
        editable: isOwn,
      });
    },
  );

  // Gated like the reads beside it. The reads carried requirePaidAiAccess("skillsAi") and the
  // three writes did not, which is the wrong way round: a Free Agent on a tier without skills
  // could not LIST their skill programs but could still create, edit and delete them.
  app.post(
    "/api/athlete/skill-programs",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const parsed = skillProgramStructureSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const skillExerciseIds = parsed.data.weeks.flatMap((w) =>
        w.days.flatMap((d) => d.exercises.map((ex) => ex.skillExerciseId)),
      );
      const locked = await storage.assertSkillExercisesUnlockedForFreeAgent(user.id, skillExerciseIds);
      if (locked.length > 0) {
        return res.status(403).json({
          message: `Unlock these drills' sport to use them: ${locked.join(", ")}`,
        });
      }
      const program = await storage.createSkillProgramWithStructure(user.id, parsed.data);
      res.status(201).json(program);
    },
  );

  app.post(
    "/api/athlete/skill-programs/ai-draft",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const parsed = generateProgramDraftSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const draft = await storage.generateSkillProgramDraft(user.id, parsed.data.prompt, user.id);
      res.json(draft);
    },
  );

  app.put(
    "/api/athlete/skill-programs/:id",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const owned = await assertCoachOwnsSkillProgram(user.id, id);
      if (!owned) return res.status(404).json({ message: "Skill program not found" });
      const parsed = skillProgramStructureSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const skillExerciseIds = parsed.data.weeks.flatMap((w) =>
        w.days.flatMap((d) => d.exercises.map((ex) => ex.skillExerciseId)),
      );
      const locked = await storage.assertSkillExercisesUnlockedForFreeAgent(user.id, skillExerciseIds);
      if (locked.length > 0) {
        return res.status(403).json({
          message: `Unlock these drills' sport to use them: ${locked.join(", ")}`,
        });
      }
      await storage.updateSkillProgramStructure(id, parsed.data, user.id);
      const updated = await storage.getSkillProgramFull(id);
      res.json(updated);
    },
  );

  app.delete(
    "/api/athlete/skill-programs/:id",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const owned = await assertCoachOwnsSkillProgram(user.id, id);
      if (!owned) return res.status(404).json({ message: "Skill program not found" });
      await storage.deleteSkillProgram(id);
      res.status(204).end();
    },
  );

  app.get(
    "/api/athlete/skill-programs/:id/chat",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const owned = await assertCoachOwnsSkillProgram(user.id, id);
      if (!owned) return res.status(404).json({ message: "Skill program not found" });
      const messages = await storage.getSkillProgramChatMessages(id);
      res.json(messages);
    },
  );

  app.post(
    "/api/athlete/skill-programs/:id/chat",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const owned = await assertCoachOwnsSkillProgram(user.id, id);
      if (!owned) return res.status(404).json({ message: "Skill program not found" });
      const parsed = sendSkillProgramChatMessageSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid message" });
      const result = await storage.generateSkillProgramFromChat(id, user.id, parsed.data.content);
      res.status(201).json(result);
    },
  );

  // "Full function" AI skill form check -- exact mirror of the strength
  // side's /api/athlete/programs/:id/form-check above (see
  // storage.submitSkillFormCheck for why this is the one place the AI
  // critiques technique with no human review step).
  app.post(
    "/api/athlete/skill-programs/:id/form-check",
    requireRole("athlete"),
    requireFreeAgent,
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const owned = await assertCoachOwnsSkillProgram(user.id, id);
      if (!owned) return res.status(404).json({ message: "Skill program not found" });
      const schema = z.object({
        exerciseName: z.string().trim().min(1).max(200),
        images: z
          .array(
            z.object({
              mediaType: z.enum(["image/jpeg", "image/png"]),
              data: z.string().min(1),
            }),
          )
          .min(1)
          .max(6),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const result = await storage.submitSkillFormCheck(id, user.id, parsed.data.exerciseName, parsed.data.images);
      if (!result) return res.status(400).json({ message: "This skill program isn't AI-authored yet" });
      res.status(201).json(result);
    },
  );

  // Self-assignment: coachId and athleteId are both this athlete's own id.
  // Same bypass reasoning as /api/athlete/my/assignments above.
  app.post(
    "/api/athlete/my/skill-assignments",
    requireRole("athlete"),
    requireFreeAgent,
    // THE SAME GATE THE SKILL BANK HAS (2026-10-15). A Free Agent on Basic or AI Coach -- tiers
    // sold without skills -- could not LIST the Skill Bank and could still assign themselves a
    // drill out of it, which then ran the camera-timed session the tier does not include. The
    // skill-PROGRAM writes were gated when that was found and this one was missed; it is the
    // same rule for the same reason.
    requirePaidAiAccess("skillsAi"),
    async (req, res) => {
      const user = currentUser(req);
      const schema = z.object({
        skillProgramId: z.number(),
        startDate: z.string(),
        durationWeeks: z.number().int().min(1).max(12).default(1),
        dateOverrides: z.record(z.string(), z.string()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const usable = await storage.getSkillProgramIfUsableByCoach(user.id, parsed.data.skillProgramId);
      if (!usable) return res.status(404).json({ message: "Skill program not found" });

      const result = await storage.createSkillAssignment(
        user.id,
        parsed.data.skillProgramId,
        [{ athleteId: user.id }],
        parsed.data.startDate,
        parsed.data.dateOverrides,
        parsed.data.durationWeeks,
      );
      res.status(201).json(result);
    },
  );

  // ---------------- Athlete: Classes ----------------
  // Unlike the AI Coach, a Class is NOT Free-Agent-exclusive -- a coach can
  // enroll their own roster into their own (or a Forge) Class, and that
  // athlete needs to see their progress regardless of having a coach. Only
  // browsing the Forge catalog to self-enroll, and paying for a lesson, are
  // Free-Agent-only (a coach's own athlete never sees a price, and never
  // self-enrolls in something their coach didn't put them in). Never gated
  // behind requirePaidAiAccess -- Classes are a wholly separate product from
  // the AI Coach ("a scheduled thing" vs. "a self guided thing").

  app.get("/api/athlete/my-classes", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getEnrolledClassesForAthlete(user.id, await classGateFor(user));
    res.json(list);
  });

  // Free Agent only -- the Forge catalog to browse and self-enroll into. `forYourSport` is
  // the athlete's sport held against the class's category (shared/class-sport-match.ts), so
  // the catalog can put their sport first; decided here, once, not in the page.
  app.get("/api/athlete/classes", requireRole("athlete"), requireFreeAgent, async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getVisibleClassesForFreeAgent(user.id);
    // `fullAccess`: this athlete's plan opens every chapter (shared/class-pricing-rule.ts).
    // This route is requireFreeAgent, so selfEnrolledGated is never the live half here -- a
    // coached athlete does not see the catalog at all -- but it is read rather than ignored, so
    // the card cannot claim full access on the strength of only half the gate being open.
    //
    // `coachGivenStaysOpen` is deliberately NOT read here, and this is the one place somebody
    // would be tempted to add it: an athlete whose seat is parked reaches this route (they are a
    // Free Agent by question 4), and their plan still does not open every chapter of the CATALOG
    // -- only the classes their coach already gave them, which are not what this card is about.
    // Reading it here would promise full access to somebody who would then meet a locked chapter.
    const gate = await classGateFor(user);
    const fullAccess = !gate.tierGated && !gate.selfEnrolledGated;
    res.json(list.map((c) => ({ ...c, forYourSport: classCategoryMatchesSport(c.category, user.sport), fullAccess })));
  });

  // ---------- Read-aloud (2026-10-04, server/read-aloud.ts) ----------
  // Whether a real voice is configured. Any signed-in reader may ask; without one the client
  // reads with the device's own voice and says so.
  app.get("/api/read-aloud/status", requireAuth, (_req, res) => {
    res.json({ available: readAloudProvider() != null });
  });

  // One page of a class lesson, narrated once and cached. The same gate as reading the page:
  // an athlete who may not open the lesson gets nothing. 204 when no provider is configured.
  app.post("/api/athlete/classes/:id/lessons/:lessonId/narration", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const lessonId = Number(req.params.lessonId);
    const enrollment = await requireReadableClassLesson(user, Number(req.params.id), lessonId);
    if (!enrollment) return res.status(404).json({ message: "Lesson not found" });
    const parsed = z.object({ pageIndex: z.number().int().min(0).max(200) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const content = await storage.getClassLessonContent(lessonId);
    const page = content?.content?.[parsed.data.pageIndex];
    if (!page) return res.status(404).json({ message: "Page not found" });
    try {
      const url = await getOrCreateNarration([page.title, page.body].filter(Boolean).join(".\n\n"));
      if (!url) return res.status(204).end();
      res.json({ url });
    } catch (err) {
      console.error("read-aloud failed", err);
      res.status(503).json({ message: "The narrator isn't available right now." });
    }
  });

  // The bottom of the Classes page (2026-10-04): the streak, every finished class, and
  // whether there are cards to review across classes.
  app.get("/api/athlete/learning-summary", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const [streak, enrolled, deck] = await Promise.all([
      storage.getLearningStreakForAthlete(user.id),
      storage.getEnrolledClassesForAthlete(user.id, await classGateFor(user)),
      storage.getFlashcardDeckForAthlete(user.id),
    ]);
    res.json({
      streak,
      certificates: enrolled
        .filter((c) => c.completedAt)
        .map((c) => ({ classId: c.classId, name: c.name, completedAt: c.completedAt }))
        .sort((a, b) => new Date(b.completedAt!).getTime() - new Date(a.completedAt!).getTime()),
      reviewCardCount: deck.length,
    });
  });

  // Every flashcard from every lesson this athlete has read, across their classes, shuffled
  // on the server so a reload deals a new order. The review deck (2026-10-04).
  app.get("/api/athlete/flashcards", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    res.json({ cards: await storage.getFlashcardDeckForAthlete(user.id) });
  });

  app.get("/api/athlete/classes/:id/progress", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    const enrollment = await storage.getClassEnrollmentForAthlete(user.id, id);
    if (!enrollment) {
      // Not enrolled -- only a Free Agent browsing the Forge catalog gets a
      // preview of a class they haven't joined yet.
      const coaches = await storage.getCoachesForAthlete(user.id);
      if (coaches.length > 0) return res.status(404).json({ message: "Class not found" });
    } else {
      // This is the one place an automatic (time/reps/sessions) unlock
      // actually gets detected, since nothing runs on a schedule -- the
      // athlete opening their own progress page IS the trigger.
      const newlyUnlocked = await storage.recomputeClassProgress(enrollment.id, undefined, await classGateFor(user));
      await notifyNewlyUnlockedLessons(newlyUnlocked);
    }
    const progress = await storage.getClassProgressForAthlete(user.id, id, undefined, await classGateFor(user));
    if (!progress || (!enrollment && !progress.class.isForgeOfficial)) {
      return res.status(404).json({ message: "Class not found" });
    }
    const streak = enrollment ? await storage.getLearningStreakForAthlete(user.id) : null;
    res.json({ ...progress, streak });
  });

  // The class certificate's facts, from the server; 409 until the class is finished.
  app.get("/api/athlete/classes/:id/certificate", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const cert = await storage.getClassCertificateForAthlete(user.id, Number(req.params.id));
    if (!cert) return res.status(404).json({ message: "Class not found" });
    if (!cert.completedAt) return res.status(409).json({ message: "Finish every lesson to earn the certificate." });
    res.json(cert);
  });

  // An athlete's own notes on a lesson, one per page. The coach who enrolled them reads them
  // on the class roster; nobody else does.
  app.get("/api/athlete/classes/:id/lessons/:lessonId/notes", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const enrollment = await requireReadableClassLesson(user, Number(req.params.id), Number(req.params.lessonId));
    if (!enrollment) return res.status(404).json({ message: "Lesson not found" });
    res.json({ notes: await storage.getClassLessonNotes(enrollment.id, Number(req.params.lessonId)) });
  });
  app.put("/api/athlete/classes/:id/lessons/:lessonId/notes", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const enrollment = await requireReadableClassLesson(user, Number(req.params.id), Number(req.params.lessonId));
    if (!enrollment) return res.status(404).json({ message: "Lesson not found" });
    const parsed = z.object({ pageIndex: z.number().int().min(0).max(200), body: z.string().max(4000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    await storage.saveClassLessonNote(enrollment.id, Number(req.params.lessonId), parsed.data.pageIndex, parsed.data.body);
    res.json({ ok: true });
  });

  app.post(
    "/api/athlete/classes/:id/enroll",
    requireRole("athlete"),
    requireFreeAgent,
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const parsed = enrollInClassSchema.safeParse({ ...req.body, classId: id });
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const cls = await storage.getClassById(id);
      if (!cls || !cls.isForgeOfficial) {
        return res.status(404).json({ message: "Class not found" });
      }
      if (cls.isDraft) {
        return res.status(404).json({ message: "Class not found" });
      }
      const prereq = await storage.isClassPrerequisiteSatisfied(user.id, id);
      if (!prereq.satisfied) {
        return res
          .status(400)
          .json({ message: `Complete "${prereq.prerequisiteName}" before enrolling in this class.` });
      }
      const { enrollment, newlyUnlocked } = await storage.enrollSelfInClass(
        user.id,
        id,
        parsed.data.startDate,
        await classGateFor(user),
      );
      await notifyNewlyUnlockedLessons(newlyUnlocked);
      res.status(201).json(enrollment);
    },
  );

  // Deliberately NOT requireFreeAgent. A priced lesson is an individual
  // purchase: every athlete buys it for themselves, and a coach buying it
  // grants nothing to their roster. Gating the buy on having no coach meant
  // a coached athlete was charged for the lesson by the unlock rules and
  // then had no way to pay -- 403 here, and no coach-side unlock covers a
  // price -- so they stopped at that chapter permanently. That guard belongs
  // on the AI features it was written for, not on a purchase.
  app.post(
    "/api/athlete/classes/:id/lessons/:lessonId/purchase",
    requireRole("athlete"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const lessonId = Number(req.params.lessonId);
      // The comped demo buyer that used to pass here is retired (2026-10-11); nothing is sold
      // per lesson while payments are closed, for anybody.
      if (!testingUnlockAllPaywalls) {
        return res.status(402).json({
          message: "This chapter isn't sold on its own. All Classes unlocks every chapter of every class.",
          freeAgentPaywall: true,
        });
      }
      const enrollment = await storage.getClassEnrollmentForAthlete(user.id, id);
      if (!enrollment) return res.status(404).json({ message: "Not enrolled in this class" });
      const newlyUnlocked = await storage.markLessonPurchased(enrollment.id, lessonId);
      await notifyNewlyUnlockedLessons(newlyUnlocked);
      const progress = await storage.getClassProgressForAthlete(user.id, id, undefined, await classGateFor(user));
      res.json(progress);
    },
  );

  app.get(
    "/api/athlete/classes/:id/lessons/:lessonId/content",
    requireRole("athlete"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const lessonId = Number(req.params.lessonId);
      const enrollment = await requireReadableClassLesson(user, id, lessonId);
      if (!enrollment) return res.status(404).json({ message: "Lesson not found" });
      const content = await storage.getClassLessonContent(lessonId);
      if (!content) return res.status(404).json({ message: "Lesson not found" });
      res.json(content);
    },
  );

  app.post(
    "/api/athlete/classes/:id/lessons/:lessonId/content/complete",
    requireRole("athlete"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const lessonId = Number(req.params.lessonId);
      const enrollment = await requireReadableClassLesson(user, id, lessonId);
      if (!enrollment) return res.status(404).json({ message: "Lesson not found" });
      const { notifyCoach } = await storage.markClassLessonContentCompleted(enrollment.id, lessonId);
      if (notifyCoach) {
        await notifyUser(
          notifyCoach.coachId,
          "class_completed",
          "Class completed!",
          `${notifyCoach.athleteName} just finished every lesson in ${notifyCoach.className}.`,
          `/coach/classes/${notifyCoach.classId}`,
        );
      }
      const progress = await storage.getClassProgressForAthlete(user.id, id, undefined, await classGateFor(user));
      res.json(progress);
    },
  );

  app.post(
    "/api/athlete/classes/:id/lessons/:lessonId/quiz/submit",
    requireRole("athlete"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const lessonId = Number(req.params.lessonId);
      const enrollment = await requireReadableClassLesson(user, id, lessonId);
      if (!enrollment) return res.status(404).json({ message: "Lesson not found" });
      // One submission per question, of the question's own kind (shared/class-quiz-grading.ts).
      const schema = z.object({
        answers: z.array(
          z.object({
            questionId: z.number(),
            answerId: z.number().nullable().optional(),
            text: z.string().max(300).nullable().optional(),
            order: z.array(z.string().max(200)).max(10).nullable().optional(),
            matches: z.record(z.string().max(200), z.string().max(200)).nullable().optional(),
          }),
        ),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      try {
        const result = await storage.submitClassLessonQuiz(enrollment.id, lessonId, parsed.data.answers);
        if (result.completedNotify) {
          const n = result.completedNotify;
          await notifyUser(
            n.coachId,
            "class_completed",
            "Class completed!",
            `${n.athleteName} just finished every lesson in ${n.className}.`,
            `/coach/classes/${n.classId}`,
          );
        } else if (result.stuckNotify) {
          const n = result.stuckNotify;
          await notifyUser(
            n.coachId,
            "class_quiz_stuck",
            "Athlete could use a hand",
            `${n.athleteName} hasn't passed the Lesson ${n.lessonNumber} (${n.lessonTitle}) quiz in ${n.className} after several tries.`,
            `/coach/classes/${n.classId}`,
          );
        }
        res.json(result);
      } catch (err) {
        res.status(400).json({ message: err instanceof Error ? err.message : "Could not submit quiz" });
      }
    },
  );

  // "Add to Calendar" -- only ever clickable client-side once content and
  // the quiz are both done, but re-verified fully server-side regardless
  // (see activateClassLesson).
  app.post(
    "/api/athlete/classes/:id/lessons/:lessonId/activate",
    requireRole("athlete"),
    async (req, res) => {
      const user = currentUser(req);
      const id = Number(req.params.id);
      const lessonId = Number(req.params.lessonId);
      const enrollment = await storage.getClassEnrollmentForAthlete(user.id, id);
      if (!enrollment) return res.status(404).json({ message: "Not enrolled in this class" });
      try {
        const newlyUnlocked = await storage.activateClassLesson(enrollment.id, lessonId);
        await notifyNewlyUnlockedLessons(newlyUnlocked);
        const progress = await storage.getClassProgressForAthlete(user.id, id, undefined, await classGateFor(user));
        res.json(progress);
      } catch (err) {
        res.status(400).json({ message: err instanceof Error ? err.message : "Could not add this lesson to your calendar" });
      }
    },
  );

  // ---------------- Notifications ----------------
  // In-app inbox, available to any authenticated user. Coaches get entries
  // from athlete comments/videos; athletes get entries from a coach's reply
  // or a team announcement.

  app.get("/api/notifications", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const list = await storage.getNotificationsForUser(user.id);
    res.json(list);
  });

  app.get("/api/notifications/unread-count", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const count = await storage.getUnreadNotificationCount(user.id);
    res.json({ count });
  });

  app.post("/api/notifications/read", requireAuth, async (req, res) => {
    const user = currentUser(req);
    await storage.markAllNotificationsRead(user.id);
    res.status(204).end();
  });

  app.patch("/api/notification-prefs", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const parsed = updateNotificationPrefsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateNotificationPrefs(user.id, parsed.data);
    res.json(await toPublicUserWithSections(updated));
  });

  // Push-channel-only category opt-out -- see shared/notification-
  // categories.ts. Validated here (not in the zod schema) against
  // NOTIFICATION_CATEGORIES since z.record can't express a closed key set.
  app.patch("/api/notification-prefs/push-categories", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const parsed = updatePushCategoryPrefsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const validKeys = new Set(NOTIFICATION_CATEGORIES.map((c) => c.key));
    const unknown = Object.keys(parsed.data.categories).filter((k) => !validKeys.has(k as any));
    if (unknown.length > 0) {
      return res.status(400).json({ message: `Unknown notification categories: ${unknown.join(", ")}` });
    }
    const updated = await storage.updateNotificationPushCategoryPrefs(user.id, parsed.data.categories);
    res.json(await toPublicUserWithSections(updated));
  });

  // ---------------- Account self-service ----------------
  // Name/email/password, available to every role -- a coach previously
  // had no way to edit their own account at all short of the logged-out
  // forgot-password flow.

  app.patch("/api/account/profile", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const parsed = updateAccountNameSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateUserName(user.id, parsed.data.name);
    res.json(updated);
  });

  app.patch("/api/account/email", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const parsed = updateAccountEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const fullUser = await storage.getUser(user.id);
    if (!fullUser || !(await comparePasswords(parsed.data.password, fullUser.passwordHash))) {
      return res.status(401).json({ message: "Current password is incorrect" });
    }
    const existing = await storage.getUserByEmail(parsed.data.newEmail);
    if (existing && existing.id !== user.id) {
      return res.status(409).json({ message: "That email is already in use" });
    }
    const updated = await storage.updateUserEmail(user.id, parsed.data.newEmail);
    // A NEW ADDRESS GETS ITS CONFIRMATION LINK RIGHT AWAY (2026-11-25). updateUserEmail clears
    // emailVerified and deletes the old link, and nothing sent a new one: the person had to find
    // the banner's Resend button, and an athlete who corrected a typo at signup read the silence
    // as "the email never came". Awaited so the response can say whether it went; a mail problem
    // never undoes the change of address.
    let confirmationSent = false;
    try {
      const { token, code } = await storage.createEmailVerificationToken(user.id);
      const result = await sendEmail({
        to: updated.email,
        subject: "Confirm your Forge email",
        html: buildVerifyEmailEmail(`${sharedPublicOrigin(req)}/verify-email?token=${token}`, code),
        brandForUserId: user.id,
      });
      confirmationSent = result.sent;
    } catch (err) {
      console.error("email change: confirmation link failed to send:", (err as Error)?.message);
    }
    res.json({ ...updated, confirmationSent });
  });

  // Removed: a second, weaker way to change a password.
  //
  // This route verified the current password and wrote the new hash, and did nothing else. No
  // rate limiter, no session revocation, and no "your password was changed" email -- so an
  // attacker holding a stolen session who had also learned the password could change it with the
  // victim's other devices left logged in and no notification sent, and the attacker's own
  // session surviving too. Used honestly by the real owner it was just as bad: changing your
  // password to evict a device did not evict it.
  //
  // POST /api/account/change-password in server/auth.ts does all of that correctly and is what
  // the app has always called (see change-password-dialog.tsx), so this was unreachable from the
  // product and reachable by anyone with a session and a HTTP client. Deleted rather than
  // hardened: two routes doing the same job is how they drift apart in the first place.

  // Any staff member's own personal touch, not gated to the primary the
  // way org branding is -- see personalAccentColor's comment on the users
  // table in shared/schema.ts for what each of the three fields drives.
  app.patch("/api/coach/personal-theme", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updatePersonalThemeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updatePersonalTheme(user.id, parsed.data);
    res.json(updated);
  });

  // Any coach's own short line (coaching philosophy / personal quote),
  // not gated to the primary the way brandMotto/brandMission are -- see
  // users.coachingPhilosophy's own comment in shared/schema.ts. Shown
  // under this coach's own name on the team's public About page.
  app.patch("/api/coach/philosophy", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const parsed = updateCoachingPhilosophySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const updated = await storage.updateCoachingPhilosophy(
      user.id,
      parsed.data.coachingPhilosophy ?? null,
    );
    res.json(updated);
  });

  // ---------------- Branding & personalization ----------------
  // Org-wide white-label identity, a per-team override of the color/logo
  // fields, primary-coach-only nav trimming, and per-coach dashboard box
  // show/hide -- see storage.ts's getEffectiveBrandingForUser for how a
  // coach's own branding resolves vs. an athlete's (their coach's org
  // branding, with any team override layered on top field-by-field). The
  // GET/PATCH/logo routes themselves live earlier, alongside GET
  // /api/branding/me and GET /api/public/branding/:code.

  // Deliberately unauthenticated -- lets the signup page re-skin itself
  // for whichever coach/team invite code someone just typed in, before
  // they have an account to log into at all. Doesn't reveal anything a
  // failed/successful signup attempt with the same code wouldn't already:
  // whether it resolves to a real program.
  // What the marketing pages and /signup draw: "Get started" or "Coming soon". With ?invite=
  // the page can learn whether a typed code opens the door before the form is shown. The
  // answer is presentation; POST /api/auth/signup is the gate. See server/signup-availability.ts.
  app.get("/api/public/signup-availability", async (req, res) => {
    const open = publicSignupOpen();
    const invite = typeof req.query.invite === "string" ? req.query.invite : undefined;
    res.json({ open, inviteAccepted: !open && inviteCodeAccepted(invite) });
  });

  app.get("/api/public/branding", async (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code.trim() : "";
    if (!code) {
      return res.json(null);
    }
    const branding = await storage.getPublicBrandingForCode(code);
    res.json(branding);
  });

  app.get("/api/coach/nav-prefs", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    const prefs = await storage.getNavPrefsForCoach(coachIds[0]);
    // What applies NOW (2026-11-18): hidden and renamed tabs are Full Personalization, so a
    // program without it sees Forge's own nav. The saved choices are kept and come back with it.
    if (!(await getEntitlementsForCoach(user.id)).hasWorkflowCustomization) {
      return res.json({ hiddenNavSections: [], navLabelOverrides: {} });
    }
    res.json(prefs);
  });

  app.patch("/api/coach/nav-prefs", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    const user = currentUser(req);
    if (!(await getEntitlementsForCoach(user.id)).hasWorkflowCustomization) {
      return res.status(402).json({ message: `Nav customization comes with Full Personalization, or free on any plan of ${FULL_PERSONALIZATION_INCLUDED_AT_ATHLETES} athletes or more.` });
    }
    const parsed = updateNavPrefsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    const prefs = await storage.setNavPrefsForCoach(coachIds[0], parsed.data);
    res.json(prefs);
  });

  app.get("/api/push/vapid-public-key", requireAuth, async (req, res) => {
    res.json({ publicKey: getVapidPublicKey() });
  });

  app.post("/api/push/subscribe", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const parsed = pushSubscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.savePushSubscription(user.id, parsed.data.endpoint, parsed.data.keys);
    res.status(204).end();
  });

  app.post("/api/push/unsubscribe", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ endpoint: z.string().url() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.removePushSubscription(user.id, parsed.data.endpoint);
    res.status(204).end();
  });

  // Native (APNs) twin of the two routes above -- same shape, a device
  // token instead of a Web Push subscription. apnsEnabled mirrors
  // getVapidPublicKey()'s already-established "tell the client up front so
  // it doesn't bother registering" pattern.
  // Deliberately "to me", not "to anyone": this is a configuration check, and
  // a route that could push arbitrary text to another account would be a
  // different and much worse thing. Any signed-in role can run it -- a coach
  // setting up notifications has the same question an admin does.
  app.post("/api/push/test", requireAuth, pushTestLimiter, async (req, res) => {
    const user = currentUser(req);
    res.json(await sendTestPushToSelf(user.id));
  });

  app.get("/api/push/apns-enabled", requireAuth, async (req, res) => {
    res.json({ enabled: apnsEnabled });
  });

  // Same "tell the client up front" shape as apns-enabled above -- the
  // athlete-facing purchase UI checks this before rendering any Subscribe
  // button at all, not just before letting a tap through. APPLE_IAP_LIVE
  // off (the default -- see server/apple-iap.ts) means nobody, anywhere,
  // ever sees a purchase entry point, regardless of PAYWALLS_DISABLED.
  // ---------------- Stripe checkout (web only) ----------------
  //
  // Apple requires a digital purchase made inside the app to go through
  // StoreKit, so every route below refuses a request from the native app.
  // The client hides these entry points on native too (see the Upgrade
  // page); this is the half that holds even if a screen is linked by
  // mistake, which is what would put a submission at risk.
  function requireWebCheckout(req: any, res: any, next: any) {
    if (req.headers["x-forge-platform"]) {
      return res.status(403).json({
        message: "Purchases in the app go through the App Store.",
      });
    }
    next();
  }

  // AN EXEMPT ACCOUNT BUYS NOTHING (2026-11-21). An account on the admin's exempt list already
  // has everything open, so a card checkout from it is a mistake that would have to be refunded.
  // On the five sale checkouts and the plan switch only: the guardian's card check and the
  // billing portal are not purchases and stay open. An App Store purchase cannot be refused here
  // (Apple has taken the money before the server is asked); the app hides its buy buttons instead.
  async function refuseExemptBuyer(req: any, res: any, next: any) {
    const buyer = await storage.getUser(currentUser(req).id);
    if (buyer?.isBetaAccount === true) {
      return res.status(409).json({
        message: "This account is covered by Forge. There is nothing to buy.",
        coveredByForge: true,
      });
    }
    next();
  }

  // Where Stripe sends the customer back to. Derived from the request rather
  // than a hardcoded host so it works in local dev, on Render, and behind a
  // custom domain without a fourth environment variable to keep in sync.
  function checkoutReturnUrls(req: any, path: string) {
    const origin = `${req.protocol}://${req.get("host")}`;
    return {
      successUrl: `${origin}${path}?checkout=success`,
      cancelUrl: `${origin}${path}?checkout=cancelled`,
    };
  }

  // What the operator still has to create in Stripe. Admin-only because it
  // names environment variables; the point is that "billing isn't working"
  // has an answer that doesn't require reading the code.
  app.get("/api/admin/billing/stripe-readiness", requireRole("admin"), async (_req, res) => {
    const missingPrices = missingPriceEnvVars();
    res.json({
      secretKeySet: Boolean(process.env.STRIPE_SECRET_KEY),
      webhookSecretSet: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
      missingPriceEnvVars: missingPrices,
      // Deliberately reported, not inferred: enforcement staying off is the
      // whole reason nothing is being charged yet during the beta.
      billingLive: BILLING_LIVE,
      enforcementEnabled: process.env.BILLING_ENFORCEMENT_ENABLED === "true",
      // "Would a purchase actually go through right now", which is what an
      // operator reads this for -- so BILLING_LIVE counts. It did not, and
      // that made the answer wrong in both directions: ready could say true
      // while chargingClosed() was refusing every checkout, and it says
      // nothing at all about the class-lesson path, which needs no Price id
      // (createLessonCheckout builds price_data from the lesson's own cents)
      // and so is unaffected by missingPriceEnvVars being empty or not.
      ready:
        BILLING_LIVE &&
        Boolean(process.env.STRIPE_SECRET_KEY) &&
        Boolean(process.env.STRIPE_WEBHOOK_SECRET) &&
        missingPrices.length === 0,
      // Split out because it is the one thing missingPriceEnvVars cannot
      // tell you: a bare secret key is all a paid class lesson ever needed.
      lessonChargingPossible: BILLING_LIVE && Boolean(process.env.STRIPE_SECRET_KEY),
    });
  });

  app.post(
    "/api/billing/checkout/free-agent-tier",
    requireRole("athlete"),
    // A COACHED ATHLETE IS NOT SOLD A FREE AGENT TIER. The add-on route immediately below has
    // carried this guard since it was written and the tier route never did, so the one that
    // takes the larger sum was the open one: $19.99 a month for AI Coach + Video, from an
    // athlete whose camera, skills and AI already come from their coach and whose gates resolve
    // through the coached branch, never through users.freeAgentTier. Money for nothing they did
    // not already have.
    //
    // The client could not reach it -- athlete/upgrade.tsx sits behind FreeAgentGate -- which
    // is exactly why it needed closing here: "hiding a button is not a permission check" is the
    // standing rule in this repo, and a checkout route is the last place to rely on one.
    requireFreeAgent,
    requireWebCheckout,
    refuseExemptBuyer,
    async (req, res) => {
      const user = currentUser(req);
      // THE ENUM IS DERIVED, NOT TYPED OUT, AND THAT IS THE POINT.
      //
      // It used to list the three tier ids as literals, which meant withdrawing a tier from sale
      // everywhere else in the app left this one route still happily creating checkouts for it.
      // A hand-typed copy of a list is a copy that stops agreeing with the list.
      //
      // FREE_AGENT_TIER_ORDER is the for-sale list specifically -- a withdrawn tier is refused
      // here even though it remains a perfectly valid thing for an account to already BE. See
      // shared/free-agent-tiers.ts on why those are two different questions.
      const schema = z.object({
        tier: z.enum(FREE_AGENT_TIER_ORDER as [FreeAgentTierId, ...FreeAgentTierId[]]),
        promoCode: z.string().trim().max(40).optional(),
        months: z.coerce.number().int().min(MIN_TERM_MONTHS).max(MAX_TERM_MONTHS).default(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Pick a plan first." });
      }
      // A code typed on the receipt is checked AGAIN here, never trusted from the preview: the
      // preview is a picture, this is the charge.
      let discount: { couponId: string; codeId: number } | null = null;
      // A FORGE CODE IS FOR A MONTHLY PLAN (2026-12-11). Its Stripe coupon covers every bill
      // inside its months, so on a 7-month plan a 30-day code would take the whole 7-month bill
      // to $0. Refused rather than silently giving away months.
      if (parsed.data.promoCode && parsed.data.months > 1) {
        return res.status(400).json({ message: "Codes work on monthly plans. Pick 1 month to use a code." });
      }
      if (parsed.data.promoCode) {
        const verdict = await checkoutCodeFor(user.id, parsed.data.promoCode, parsed.data.tier as FreeAgentTierId);
        if (!verdict.ok) return res.status(400).json({ message: verdict.message });
        discount = { couponId: verdict.couponId, codeId: verdict.codeId };
      }
      const { successUrl, cancelUrl } = checkoutReturnUrls(req, "/athlete/upgrade");
      const result = await createFreeAgentTierCheckout(
        user.id,
        user.email,
        parsed.data.tier as FreeAgentTierId,
        successUrl,
        cancelUrl,
        discount,
        parsed.data.months,
      );
      if ("error" in result) return res.status(503).json({ message: result.error });
      res.json(result);
    },
  );

  // THE RECEIPT BEFORE THE CHECKOUT (shared/checkout-receipt.ts): the plan's price, and what a
  // code does to it. It charges nothing and spends nothing; the checkout route above checks the
  // code again. Web only, like the checkout it previews.
  app.post(
    "/api/billing/checkout/free-agent-tier/preview",
    requireRole("athlete"),
    requireFreeAgent,
    requireWebCheckout,
    refuseExemptBuyer,
    async (req, res) => {
      const user = currentUser(req);
      const parsed = z
        .object({
          tier: z.enum(FREE_AGENT_TIER_ORDER as [FreeAgentTierId, ...FreeAgentTierId[]]),
          promoCode: z.string().trim().max(40).optional(),
          months: z.coerce.number().int().min(MIN_TERM_MONTHS).max(MAX_TERM_MONTHS).default(1),
        })
        .safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Pick a plan first." });
      const tier = FREE_AGENT_TIERS[parsed.data.tier as FreeAgentTierId];
      let codeMessage: string | null = null;
      let discount: { code: string; percentOff: number; months: number } | null = null;
      if (parsed.data.promoCode && parsed.data.months > 1) {
        codeMessage = "Codes work on monthly plans. Pick 1 month to use a code.";
      } else if (parsed.data.promoCode) {
        const verdict = await checkoutCodeFor(user.id, parsed.data.promoCode, parsed.data.tier as FreeAgentTierId);
        if (verdict.ok) discount = { code: verdict.code, percentOff: verdict.percentOff, months: verdict.months };
        else codeMessage = verdict.message;
      }
      // An account that already pays by card changes plan on that card (no second checkout),
      // and whatever code is on the plan stays on it. The receipt says so, with the end date.
      const subscription = await storage.getSubscriptionForUser(user.id);
      const switchesInPlace =
        Boolean(subscription?.stripeSubscriptionId) &&
        subscription?.accountType === "free_agent" &&
        (subscription.status === "active" || subscription.status === "trialing") &&
        Boolean((await storage.getUser(user.id))?.freeAgentTier);
      const carried = switchesInPlace ? await currentPlanDiscount(user.id) : null;
      res.json({
        tier: parsed.data.tier,
        label: tier.label,
        codeAccepted: discount != null,
        codeMessage,
        // One bill covers `months` months at the monthly price times the months (2026-12-11).
        receipt: checkoutReceipt(tier.monthlyPriceCents * parsed.data.months, discount, parsed.data.months),
        months: parsed.data.months,
        switchesInPlace,
        carriedDiscount: carried
          ? { code: carried.code, percentOff: carried.percentOff, endsAt: carried.endsAt?.toISOString() ?? null }
          : null,
      });
    },
  );

  // Change plan on the card already on file. Falls back to telling the client to use the
  // ordinary checkout when there is no live card subscription to change.
  app.post(
    "/api/billing/switch/free-agent-tier",
    requireRole("athlete"),
    requireFreeAgent,
    requireWebCheckout,
    refuseExemptBuyer,
    async (req, res) => {
      const user = currentUser(req);
      const parsed = z
        .object({
          tier: z.enum(FREE_AGENT_TIER_ORDER as [FreeAgentTierId, ...FreeAgentTierId[]]),
          months: z.coerce.number().int().min(MIN_TERM_MONTHS).max(MAX_TERM_MONTHS).default(1),
        })
        .safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Pick a plan first." });
      const result = await switchFreeAgentTierInPlace(user.id, parsed.data.tier as FreeAgentTierId, parsed.data.months);
      if ("error" in result) return res.status(503).json({ message: result.error });
      if (!result.switched) return res.status(409).json({ message: "Use checkout for this plan.", useCheckout: true });
      res.json({ switched: true, tier: parsed.data.tier });
    },
  );

  app.post(
    "/api/billing/checkout/free-agent-add-on",
    requireRole("athlete"),
    requireFreeAgent,
    requireWebCheckout,
    refuseExemptBuyer,
    async (req, res) => {
      const user = currentUser(req);
      // DERIVED FROM THE SHARED LIST, never typed out -- same reason the tier
      // route's enum is. A hand-typed copy of a list is a copy that stops
      // agreeing with the list, and this one would go on selling an add-on
      // after it was pulled everywhere else.
      const schema = z.object({
        addOnId: z.enum(FREE_AGENT_ADD_ON_ORDER as [FreeAgentAddOnId, ...FreeAgentAddOnId[]]),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Pick an add-on first." });
      }
      // Storage for video only sells to somebody who can film (2026-11-17).
      if (parsed.data.addOnId === VIDEO_STORAGE_ADD_ON_ID && !(await cameraAccessFor(user)).allowed) {
        return res.status(403).json({ message: "Extra Video Storage goes with the AI Coach + Video plan, which is the one that films." });
      }
      // Extra Video Storage comes back to the plans screen it was bought from. It used to come
      // back to /athlete/sport-coaches, a page that has never existed (the sport coaches live at
      // /athlete/coaches), so a successful purchase landed on "not found" (2026-11-17).
      const { successUrl, cancelUrl } = checkoutReturnUrls(
        req,
        parsed.data.addOnId === ALL_CLASSES_ADD_ON_ID ? "/athlete/classes" : "/athlete/upgrade",
      );
      const result = await createFreeAgentAddOnCheckout(
        user.id,
        user.email,
        parsed.data.addOnId,
        successUrl,
        cancelUrl,
      );
      if ("error" in result) return res.status(503).json({ message: result.error });
      res.json(result);
    },
  );

  /**
   * TURN AN ADD-ON OFF, OR BACK ON. The half that did not exist until 2026-10-11.
   *
   * Until this, users.freeAgentAddOns and users.billingAddOns had exactly two writers between
   * them, both append-only, and no removal function anywhere in the repo -- so an add-on bought
   * once was owned for good, whatever happened at Stripe or Apple afterwards.
   *
   * Scott's rules are in shared/add-on-terms.ts and this route is their front door:
   *   DELETE  -- stop renewing at the provider, and keep access to the end of the month already
   *              paid for. No refund, because no money comes back for a month that was used.
   *   POST    -- inside that window, turn it back on at no further cost: the month is paid, so
   *              this just drops the end date. Past the window there is nothing to restore and
   *              the buyer goes through checkout again.
   *
   * One route pair for both sides. Which column an id belongs to is decided by the id itself
   * (the coach and Free Agent sets are disjoint and a test holds them that way), so a coach
   * cannot cancel an athlete's add-on by naming it: the ids are checked against the set that
   * matches the caller's own role before anything is written.
   */
  const addOnIdForRole = (role: string, addOnId: string): boolean =>
    role === "coach"
      ? (ALL_ADD_ON_IDS as readonly string[]).includes(addOnId)
      : (FREE_AGENT_ADD_ON_ORDER as readonly string[]).includes(addOnId);

  /** TURNING THE PROGRAM'S ADD-ON OFF IS THE PRIMARY COACH'S CALL TOO (fixed 2026-10-14).
   *
   * These two routes carried `requireAuth` and nothing else. `addOnIdForRole` above guards WHICH
   * id a role may name -- a coach cannot cancel an athlete's All Classes -- and nothing guarded
   * WHICH COACH. `owner` below resolves to `getEffectiveCoachIds(user.id)[0]`, the PRIMARY's row,
   * because that is the row the entitlement reads; so an assistant coach could cancel the whole
   * program's Coaches Corner, or restore one the primary had deliberately ended, writing to a row
   * that is not theirs.
   *
   * Found by the billing sweep, and it is the same omission as the checkout routes three days
   * earlier: those got `requirePrimaryCoachForBilling` and these, written in the same session,
   * did not. A guard added to one path and not its siblings is the defect this repo keeps
   * recording.
   *
   * An ATHLETE passes untouched: a Free Agent cancelling their own All Classes is their own
   * business, `owner` is their own id, and no primary coach is involved. So the rule is
   * conditional on the role rather than a blanket middleware -- a blanket one would lock a Free
   * Agent out of their own add-on. */
  async function requirePrimaryCoachForAddOnChange(req: any, res: any, next: any) {
    const user = currentUser(req);
    if (user.role !== "coach") return next();
    if (!(await isPrimaryCoach(user.id))) {
      return res.status(403).json({ message: HEAD_COACH_OWNS_THE_MONEY });
    }
    next();
  }

  app.delete("/api/billing/add-on/:addOnId", requireAuth, requirePrimaryCoachForAddOnChange, async (req, res) => {
    const user = currentUser(req);
    const addOnId = String(req.params.addOnId);
    if (!addOnIdForRole(user.role, addOnId)) {
      return res.status(400).json({ message: "That isn't an add-on on this account." });
    }
    const owner = user.role === "coach" ? (await storage.getEffectiveCoachIds(user.id))[0] : user.id;
    const account = await storage.getUser(owner);
    const owned = [...(account?.freeAgentAddOns ?? []), ...(account?.billingAddOns ?? [])];
    if (!owned.includes(addOnId)) {
      return res.status(404).json({ message: "You don't have that add-on." });
    }
    const term = account?.addOnTerms?.[addOnId];
    const { periodEnd, error } = await cancelAddOnAtProvider(term?.stripeSubscriptionId);
    // NO SUBSCRIPTION TO CALL IS NOT A FAILURE. An Apple purchase is cancelled by the person in
    // iOS Settings and an admin grant has no provider at all, so in both cases Forge records the
    // end of the month it knows about rather than refusing to let go of the add-on.
    const accessUntil = periodEnd ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    // THE TERM READ ABOVE IS THE TERM THE END DATE IS WRITTEN TO, or nothing is written (fixed
    // 2026-10-15). The read, the provider call and this write are three steps, and a purchase
    // landing between them (a re-buy through checkout, an in-app purchase verifying) replaces
    // the term with a NEW subscription: the end date would then close a month that was just
    // paid for, on a subscription this route never cancelled. The lock inside
    // scheduleAddOnRemoval cannot see a read made outside it, so the handles are passed in and
    // compared under it. A stale answer is a 409, and the subscription cancelled above was the
    // superseded one, which the purchase that replaced it cancels anyway.
    const scheduled = await storage.scheduleAddOnRemoval(owner, addOnId, accessUntil, {
      stripeSubscriptionId: term?.stripeSubscriptionId ?? null,
      appleOriginalTransactionId: term?.appleOriginalTransactionId ?? null,
    });
    if (scheduled?.stale) {
      await storage.logBillingEvent(owner, "add_on.cancel_raced_a_purchase", { addOnId });
      return res.status(409).json({
        message: "That add-on was just changed on this account. Refresh and try again.",
      });
    }
    await storage.logBillingEvent(owner, "add_on.cancelled", {
      addOnId,
      accessUntil: accessUntil.toISOString(),
      provider: term?.stripeSubscriptionId ? "stripe" : term?.appleOriginalTransactionId ? "apple" : "none",
      providerError: error ?? null,
    });
    res.json({
      addOnId,
      accessUntil: accessUntil.toISOString(),
      refundable: withinRefundWindow(term),
      policy: ADD_ON_CANCELLATION_POLICY,
      // Said plainly, because an Apple subscription this server cannot touch keeps billing
      // until the person stops it in Settings, and a silent "cancelled" here would be a lie.
      alsoCancelInAppStore: Boolean(term?.appleOriginalTransactionId),
    });
  });

  app.post("/api/billing/add-on/:addOnId/restore", requireAuth, requirePrimaryCoachForAddOnChange, async (req, res) => {
    const user = currentUser(req);
    const addOnId = String(req.params.addOnId);
    if (!addOnIdForRole(user.role, addOnId)) {
      return res.status(400).json({ message: "That isn't an add-on on this account." });
    }
    const owner = user.role === "coach" ? (await storage.getEffectiveCoachIds(user.id))[0] : user.id;
    const account = await storage.getUser(owner);
    const term = account?.addOnTerms?.[addOnId];
    const owned = [...(account?.freeAgentAddOns ?? []), ...(account?.billingAddOns ?? [])];
    // A REFUNDED ADD-ON IS NOT RESTORABLE. The money went back, so turning it on again is a
    // purchase, not a restore -- otherwise this route would hand back a product that was paid
    // for and then un-paid for.
    if (!owned.includes(addOnId) || term?.refundedAt != null) {
      return res.status(404).json({ message: "Buy it again to turn it back on." });
    }
    if (term?.accessUntil == null) {
      return res.json({ addOnId, alreadyActive: true });
    }
    if (Date.parse(term.accessUntil) <= Date.now()) {
      return res.status(409).json({ message: "That month has ended. Buy it again to turn it back on." });
    }
    // AND IT HAS TO REACH STRIPE. Cancelling set `cancel_at_period_end: true` there, so a
    // restore that only cleared Forge's own accessUntil left the add-on working and the billing
    // still winding down -- access nobody would ever pay for, for good, on the one route whose
    // whole purpose is "I changed my mind inside the month I paid for".
    //
    // The local restore happens EITHER WAY: the month is paid for, so withholding it because a
    // provider call failed is the wrong error. What a failure changes is what the buyer is told.
    const resumed = await resumeAddOnAtProvider(term?.stripeSubscriptionId);
    await storage.restoreAddOn(owner, addOnId);
    await storage.logBillingEvent(owner, "add_on.restored", {
      addOnId,
      provider: term?.stripeSubscriptionId ? "stripe" : term?.appleOriginalTransactionId ? "apple" : "none",
      resumedAtProvider: resumed.resumed,
      providerError: resumed.error ?? null,
    });
    res.json({
      addOnId,
      alreadyActive: false,
      // Said plainly rather than implied: an Apple subscription is resumed by the person in iOS
      // Settings and nothing here can do it, and a Stripe call that failed leaves a
      // cancel-at-period-end somebody has to undo.
      stillCancellingAtProvider: Boolean(term?.stripeSubscriptionId) && !resumed.resumed,
      alsoResumeInAppStore: Boolean(term?.appleOriginalTransactionId),
    });
  });

  app.post(
    "/api/billing/checkout/coach-add-on",
    requireRole("coach"),
    requirePrimaryCoachForBilling,
    requireWebCheckout,
    refuseExemptBuyer,
    async (req, res) => {
      const user = currentUser(req);
      const schema = z.object({
        addOnId: z.enum(COACH_PURCHASABLE_ADD_ON_ORDER as [AddOnId, ...AddOnId[]]),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Pick an add-on first." });
      }
      const { successUrl, cancelUrl } = checkoutReturnUrls(req, "/coach/billing");
      const result = await createCoachAddOnCheckout(
        user.id,
        user.email,
        parsed.data.addOnId,
        successUrl,
        cancelUrl,
      );
      if ("error" in result) return res.status(503).json({ message: result.error });
      res.json(result);
    },
  );

  app.post(
    "/api/billing/checkout/coach",
    requireRole("coach"),
    requirePrimaryCoachForBilling,
    requireWebCheckout,
    refuseExemptBuyer,
    async (req, res) => {
      const user = currentUser(req);
      // THE PLAN THE COACH BUILT (2026-12-11): how many athletes, how many months (1 to 12), the
      // add-ons, and a tick that they read "Removing athletes or pausing gives a credit toward
      // your next bill. No refunds." Refused without the tick: it is the condition of the sale.
      const parsed = z
        .object({
          athletes: z.coerce.number().int().min(1).max(MAX_BANDED_ATHLETES),
          months: z.coerce.number().int().min(MIN_TERM_MONTHS).max(MAX_TERM_MONTHS),
          addOns: z.array(z.enum(PLAN_BUILDER_ADD_ON_IDS as [AddOnId, ...AddOnId[]])).max(PLAN_BUILDER_ADD_ON_IDS.length).default([]),
          agreedToCreditTerms: z.literal(true),
          // A Forge code (COACH90): checked again here, never trusted from the screen.
          code: z.string().trim().max(64).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        const agreed = (req.body as { agreedToCreditTerms?: unknown } | undefined)?.agreedToCreditTerms === true;
        return res.status(400).json({
          message: agreed
            ? "Pick how many athletes and how many months."
            : "Tick the box to agree that removing athletes or pausing gives a credit, not a refund.",
        });
      }
      // The typed number becomes the plan's stated size, so the plan screen and every re-bill read
      // it; then the plan is sized by the BILLED count, the larger of that number and the roster
      // (storage.getBilledAthleteCountForCoach), the same rule the plan page and every re-bill use.
      // A plan that undercounted the roster would be corrected upward the moment the next athlete
      // joined, so it is never sold below it.
      await storage.setPlannedAthleteCount(user.id, parsed.data.athletes);
      const billed = await storage.getBilledAthleteCountForCoach(user.id);
      const athletes = Math.max(parsed.data.athletes, billed);
      // An add-on the program already has (bought, comped or included) is not sold twice.
      const entitlements = await getEntitlementsForCoach(user.id);
      const alreadyHas: Record<string, boolean> = {
        full_bundle: entitlements.hasCustomColors && entitlements.hasTeamIdentity,
        coaches_corner: await hasCoachesCornerAccess(user),
        coach_video_storage: await (async () => {
          const row = await storage.getUser(user.id);
          return row ? accountHasExtraVideoStorage(row) : false;
        })(),
      };
      const addOns = parsed.data.addOns.filter((a) => !alreadyHas[a]);
      let code: { codeId: number; freeDays: number } | { codeId: number; couponId: string } | undefined;
      if (parsed.data.code) {
        const verdict = await coachCheckoutCodeFor(user.id, parsed.data.code, parsed.data.months);
        if (!verdict.ok) return res.status(400).json({ message: verdict.message });
        code =
          verdict.kind === "free_time"
            ? { codeId: verdict.codeId, freeDays: verdict.freeDays }
            : { codeId: verdict.codeId, couponId: verdict.couponId };
      }
      const { successUrl, cancelUrl } = checkoutReturnUrls(req, "/coach/billing");
      const result = await createCoachSubscriptionCheckout(
        user.id,
        user.email,
        { athletes, months: parsed.data.months, addOns },
        successUrl,
        cancelUrl,
        code,
      );
      if ("error" in result) return res.status(503).json({ message: result.error });
      res.json(result);
    },
  );

  // A CODE TYPED IN THE PLAN BUILDER (2026-12-11, COACH90). Checks it and says what it gives,
  // spending nothing; the checkout checks it again. A free-time code works at every plan length.
  app.post(
    "/api/billing/checkout/coach/code",
    requireRole("coach"),
    requirePrimaryCoachForBilling,
    requireWebCheckout,
    async (req, res) => {
      const parsed = z
        .object({
          code: z.string().trim().min(1).max(64),
          months: z.coerce.number().int().min(MIN_TERM_MONTHS).max(MAX_TERM_MONTHS),
        })
        .safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Type a code." });
      const verdict = await coachCheckoutCodeFor(currentUser(req).id, parsed.data.code, parsed.data.months);
      if (!verdict.ok) return res.status(400).json({ message: verdict.message });
      res.json(
        verdict.kind === "free_time"
          ? { code: verdict.code, kind: "free_time", freeDays: verdict.freeDays }
          : { code: verdict.code, kind: "percent_off", percentOff: verdict.percentOff, months: verdict.months },
      );
    },
  );

  // CHANGE THE PLAN WHILE IT IS STILL FREE: athletes and length, in place, free days kept.
  app.post(
    "/api/coach/plan/change-during-free-time",
    requireRole("coach"),
    requirePrimaryCoachForBilling,
    requireWebCheckout,
    async (req, res) => {
      const user = currentUser(req);
      const parsed = z
        .object({
          athletes: z.coerce.number().int().min(1).max(MAX_BANDED_ATHLETES),
          months: z.coerce.number().int().min(MIN_TERM_MONTHS).max(MAX_TERM_MONTHS),
        })
        .safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Pick how many athletes and how many months." });
      // Never below the athletes already on the roster, as at checkout.
      const roster = await storage.getRosterSeatCountForCoach(user.id);
      const result = await changeCoachPlanDuringFreeTime(user.id, {
        athletes: Math.max(parsed.data.athletes, roster),
        months: parsed.data.months,
      });
      if ("error" in result) return res.status(409).json({ message: result.error });
      res.json(await coachPlanPayload(user.id));
    },
  );

  // PAUSE, RESUME AND AUTO-RENEW (2026-12-11). Primary coach only, web only: each one moves money
  // at Stripe (a credit, a fresh term, a renewal that will or will not happen).
  app.post(
    "/api/coach/plan/pause",
    requireRole("coach"),
    requirePrimaryCoachForBilling,
    requireWebCheckout,
    async (req, res) => {
      const result = await pauseCoachPlan(currentUser(req).id);
      if ("error" in result) return res.status(409).json({ message: result.error });
      res.json({ ...(await coachPlanPayload(currentUser(req).id)), creditCents: result.creditCents });
    },
  );

  app.post(
    "/api/coach/plan/resume",
    requireRole("coach"),
    requirePrimaryCoachForBilling,
    requireWebCheckout,
    async (req, res) => {
      const result = await resumeCoachPlan(currentUser(req).id);
      if ("error" in result) return res.status(409).json({ message: result.error });
      res.json(await coachPlanPayload(currentUser(req).id));
    },
  );

  app.post(
    "/api/coach/plan/auto-renew",
    requireRole("coach"),
    requirePrimaryCoachForBilling,
    requireWebCheckout,
    async (req, res) => {
      const parsed = z.object({ on: z.boolean() }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Say whether the plan renews." });
      const result = await setCoachPlanAutoRenew(currentUser(req).id, parsed.data.on);
      if ("error" in result) return res.status(409).json({ message: result.error });
      res.json(await coachPlanPayload(currentUser(req).id));
    },
  );

  /** The org's plan as every plan surface reads it: what they said, what they have, what they
   * are billed for, and which band that lands in. One builder for the GET and the PUT so the
   * two can never answer the same question differently.
   *
   * THERE IS NO `atCap`, because there is no cap (2026-10-11). It was reported here off
   * entitlements.athleteCap and rendered on the coach billing page as "No one else can join
   * until you move the plan up" -- a wall that, once the cap was removed, would have been a
   * sentence about nothing. The band is a PRICE and only a price: growing past its ceiling
   * moves the program to the next band and the next bill, and never stops anyone joining. */
  async function coachPlanPayload(coachId: number) {
    const primaryId = await storage.getPrimaryCoachId(coachId);
    const primary = await storage.getUser(primaryId);
    const rosterCount = await storage.getRosterSeatCountForCoach(coachId);
    const billedCount = await storage.getBilledAthleteCountForCoach(coachId);
    // PARKED SEATS, SHOWN BESIDE THE QUOTE, because a hold does not always lower the bill and the
    // plan screen is the only place that can explain why. `rosterCount` already excludes them
    // (shared/roster-hold.ts, question 1), and `billedCount` is the larger of that and the
    // headcount the school typed -- so a program that said "about 180" and parks 120 for the
    // summer sees its roster fall and its band stay, which is correct and reads as a bug without
    // this number next to it. A school that wants the quote to fall lowers its own stated number,
    // which is the field right above this one.
    const heldCount = (await storage.getHeldSeatsForCoach(coachId)).length;
    // THE QUOTE IS DERIVED; THE BAND ON FILE IS WHAT WAS PAID FOR. These were one field until
    // 2026-10-11, read off users.billingTier -- which signup wrote from the typed headcount, so
    // the quote was free to show AND free to grant personalization from. Now the screen quotes
    // what the program would be billed for the athletes it has or expects, and `paidBand` is the
    // separate fact of what their subscription actually covers (null until the Stripe webhook
    // writes it, or an admin does).
    const band = BILLING_TIERS[bandForAthleteCount(billedCount).id] ?? null;
    const paidBand = primary?.billingTier ? BILLING_TIERS[primary.billingTier] ?? null : null;
    const entitlements = await getEntitlementsForCoach(coachId);
    return {
      plannedAthleteCount: primary?.plannedAthleteCount ?? null,
      rosterCount,
      heldCount,
      billedCount,
      band: band
        ? {
            id: band.id,
            label: band.label,
            // $4 for each billed athlete, exactly (2026-11-18); the band is only a label now.
            monthlyPriceCents: coachMonthlyCents(billedCount),
            athleteCapIncluded: band.athleteCapIncluded,
            athleteFloor: band.athleteFloor,
          }
        : null,
      // What the subscription actually covers, as opposed to the quote above. Null means nothing
      // has been paid for yet, which is every coach who only typed a number.
      paidBand: paidBand ? { id: paidBand.id, label: paidBand.label } : null,
      perAthleteCents: ORG_PER_ATHLETE_CENTS,
      // The plan's length, renewal, auto-renew switch and pause, read off the primary's row.
      term: await coachPlanTermStatus(primaryId),
    };
  }

  // THE PLAN A SCHOOL PICKED FOR ITSELF.
  //
  // Reads the org's own answer to "how many athletes do you expect?" back, next to what the
  // roster actually holds and what the two of them add up to for billing. This is the read
  // side of the self-serve plan: the band was chosen by the number the school typed at signup
  // (see the signup handler in server/auth.ts), not by an admin, and this is where they see
  // and change it.
  //
  // Any staff coach may READ it -- the plan is org-wide information, the same way branding is
  // -- but it always resolves off the primary coach's row, which is where billing lives.
  app.get("/api/coach/plan", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    res.json(await coachPlanPayload(user.id));
  });

  // Restating the expected number, which re-derives the band. Primary coach only: an assistant
  // changing what the org pays is the same class of thing as an assistant repainting the
  // program's colors, and requirePrimaryCoach is what already says no to that.
  app.put("/api/coach/plan", requireRole("coach"), requirePrimaryCoach, async (req, res) => {
    // Same bounds as signup, from the same schema field, so the two answers to one question
    // cannot start disagreeing about what a valid answer is.
    const schema = z.object({ expectedAthletes: signupSchema.shape.expectedAthletes.unwrap() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Tell us roughly how many athletes you'll have" });
    }
    const user = currentUser(req);
    await storage.setPlannedAthleteCount(user.id, parsed.data.expectedAthletes);
    // The band follows the plan onto the Stripe subscription (syncCoachSubscriptionBand): a
    // bigger band is prorated now, a smaller one bills from the next invoice. A failure at
    // Stripe does not undo the recorded number; it is logged and the coach's screen says so.
    //
    // THE LARGER OF THE TWO, NEVER THE TYPED NUMBER (fixed 2026-10-14). This passed
    // `parsed.data.expectedAthletes` straight through, so a coach could type 1 and drop the
    // Stripe quantity to the cheapest band while keeping a roster of two hundred -- the program
    // then pays the 0-5 price for 0-5 athletes it does not have and 195 it does.
    // getBilledAthleteCountForCoach is max(planned, roster) and is what the CHECKOUT route has
    // always used (`const seats = await storage.getBilledAthleteCountForCoach(user.id)`), so the
    // two halves of one question were answering it differently and the difference favoured
    // whoever typed the smaller number. setPlannedAthleteCount above has already run, so this
    // reads the new typed number against the real roster. Found by the billing sweep.
    const billedAfterChange = await storage.getBilledAthleteCountForCoach(user.id);
    let stripeSync: Awaited<ReturnType<typeof syncCoachSubscriptionBand>>;
    try {
      stripeSync = await syncCoachSubscriptionBand(user.id, billedAfterChange);
    } catch (err) {
      console.error("coach plan: Stripe band sync failed", err);
      stripeSync = { synced: false, reason: "stripe_error" };
    }
    // Answers with the same shape the GET does, so a client never has to refetch to redraw.
    res.json({ ...(await coachPlanPayload(user.id)), stripeSync });
  });

  app.post(
    "/api/billing/checkout/class-lesson",
    requireRole("athlete"),
    requireWebCheckout,
    refuseExemptBuyer,
    async (req, res) => {
      const user = currentUser(req);
      const schema = z.object({ classId: z.coerce.number(), lessonId: z.coerce.number() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Which lesson?" });

      // The price comes from the lesson row, never the request -- and the
      // enrolment is what scopes the purchase to this athlete alone.
      const enrollment = await storage.getClassEnrollmentForAthlete(user.id, parsed.data.classId);
      if (!enrollment) return res.status(404).json({ message: "Not enrolled in this class" });
      const lesson = await storage.getClassLessonForPurchase(parsed.data.classId, parsed.data.lessonId);
      if (!lesson) return res.status(404).json({ message: "Lesson not found" });
      if (!lesson.priceCents || lesson.priceCents <= 0) {
        return res.status(400).json({ message: "That lesson is included, nothing to buy." });
      }

      const { successUrl, cancelUrl } = checkoutReturnUrls(req, `/athlete/classes/${parsed.data.classId}`);
      const result = await createLessonCheckout(
        user.id,
        user.email,
        {
          enrollmentId: enrollment.id,
          lessonId: parsed.data.lessonId,
          lessonTitle: lesson.title,
          priceCents: lesson.priceCents,
        },
        successUrl,
        cancelUrl,
      );
      if ("error" in result) return res.status(503).json({ message: result.error });
      res.json(result);
    },
  );

  // Stripe's hosted page for changing a card, reading invoices and
  // cancelling. Any signed-in account that has actually bought something.
  app.post("/api/billing/portal", requireAuth, requireWebCheckout, async (req, res) => {
    const user = currentUser(req);
    const origin = `${req.protocol}://${req.get("host")}`;
    const result = await createBillingPortalSession(user.id, origin);
    if ("error" in result) return res.status(503).json({ message: result.error });
    res.json(result);
  });

  app.get("/api/billing/apple-iap-enabled", requireAuth, async (req, res) => {
    res.json({ enabled: APPLE_IAP_LIVE });
  });

  // The Android twin: GOOGLE_PLAY_BILLING_LIVE gates whether the Android app draws a purchase
  // button at all. Off, the Upgrade screen says plans are not sold in the Android app yet.
  app.get("/api/billing/google-play-enabled", requireAuth, async (_req, res) => {
    res.json({ enabled: GOOGLE_PLAY_BILLING_LIVE });
  });

  // The web twin of apple-iap-enabled: is anything actually for sale by card
  // right now. The Upgrade page reads it so it can say "free while we're in
  // beta" instead of rendering a Subscribe button that answers 503.
  app.get("/api/billing/status", requireAuth, async (_req, res) => {
    res.json({ open: BILLING_LIVE });
  });

  app.post("/api/push/subscribe-apns", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const parsed = apnsSubscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.saveApnsToken(user.id, parsed.data.deviceToken);
    res.status(204).end();
  });

  app.post("/api/push/unsubscribe-apns", requireAuth, async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({ deviceToken: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    await storage.removeApnsToken(user.id, parsed.data.deviceToken);
    res.status(204).end();
  });

  // Backs the rest timer's lock-screen notification (see rest-timer.tsx and
  // rest-timer-push.ts) -- a client-side countdown can't fire anything once
  // the phone locks and the tab's JS gets suspended, so this schedules a
  // real push, delivered by the OS, as the one channel that still reaches
  // the athlete. No-ops server-side (via sendPushToUser) if the athlete
  // never enabled push at all, so the client doesn't need to check first.
  // EVERY ROLE THAT TRAINS (2026-11-30). This was athlete-only, so a coach or an admin logging
  // their own training (the same workout screen, the same timer) was refused 403 by a call the
  // client never reads the answer of: no notification, ever, and nothing said so.
  app.post("/api/athlete/rest-timer/schedule-push", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const schema = z.object({
      seconds: z.number().int().min(1).max(600),
      url: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    scheduleRestOverPush(user.id, parsed.data.seconds, parsed.data.url);
    res.status(204).end();
  });

  app.post("/api/athlete/rest-timer/cancel-push", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    cancelRestOverPush(user.id);
    res.status(204).end();
  });

  // ---------- Guardian dashboard ----------
  // Read-mostly by design -- a guardian can view a linked athlete's
  // profile/activity and edit their own profile info (see updateProfileSchema,
  // the same whitelist a coach edits with), but has no route anywhere that
  // logs a workout, uploads a video, or posts a comment. That's enforced by
  // omission: these are the only routes role "guardian" can reach at all.
  //
  // A guardian account can be linked to more than one athlete (siblings), so
  // every per-athlete route below is scoped by :athleteId and authorization-
  // checked against this guardian's own links via getAthleteForGuardianScoped
  // -- a mismatch reads as 404, same as a coach hitting a roster athlete that
  // isn't theirs.

  app.get("/api/guardian/athletes", requireGuardianAccess, async (req, res) => {
    const user = currentUser(req);
    const athletes = await storage.getAthletesForGuardian(user.id);
    res.json(athletes);
  });

  // Same calendar an athlete/coach sees -- workouts, completion status,
  // whatever videos/exercises are attached -- just scoped to one of this
  // guardian's linked athletes instead of "self."
  app.get("/api/guardian/athletes/:athleteId/calendar", requireGuardianAccess, async (req, res) => {
    const user = currentUser(req);
    const athlete = await storage.getAthleteForGuardianScoped(user.id, Number(req.params.athleteId));
    if (!athlete) return res.status(404).json({ message: "No athlete linked to this account." });
    const schema = z.object({ start: z.string(), end: z.string() });
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "start and end query params required" });
    }
    const entries = await storage.getCalendarForAthlete(athlete.id, parsed.data.start, parsed.data.end);
    res.json(entries);
  });

  // A MINOR'S COACH THREADS ARE NEVER ONE-TO-ONE (Scott, 2026-11-12: "noone should be able to
  // contact anyone unless they belong to a team, and it should always be done publicly"). The
  // Team Board is the public channel; the per-day comment threads between a coach and one athlete
  // are the only private ones, and for an athlete under 18 their linked guardian reads every one.
  // Read-only: the parent sees, and the coach knows the parent sees. An adult athlete's threads
  // are their own, so a guardian link that outlived an 18th birthday reads nothing here.
  app.get("/api/guardian/athletes/:athleteId/coach-comments", requireGuardianAccess, async (req, res) => {
    const user = currentUser(req);
    const athlete = await storage.getAthleteForGuardianScoped(user.id, Number(req.params.athleteId));
    if (!athlete) return res.status(404).json({ message: "No athlete linked to this account." });
    const adult = !!athlete.dateOfBirth && derivePrivacyTier(athlete.dateOfBirth) === "tier3_adult_18plus";
    if (adult) {
      return res.status(403).json({ message: `${athlete.name} is 18 or over, so their coach conversations are their own.` });
    }
    res.json(await storage.getCoachCommentsForAthlete(athlete.id));
  });

  // A MINOR'S TRAINING-EQUIPMENT READINGS, for their guardian (counsel's rule, 2026-12-05: shown
  // to the coach and, for a minor, their guardian). Read-only. An adult's are their own.
  app.get("/api/guardian/athletes/:athleteId/device-readings", requireGuardianAccess, async (req, res) => {
    const user = currentUser(req);
    const athlete = await storage.getAthleteForGuardianScoped(user.id, Number(req.params.athleteId));
    if (!athlete) return res.status(404).json({ message: "No athlete linked to this account." });
    const adult = !!athlete.dateOfBirth && derivePrivacyTier(athlete.dateOfBirth) === "tier3_adult_18plus";
    if (adult) {
      return res.status(403).json({ message: `${athlete.name} is 18 or over, so their training data is their own.` });
    }
    res.json(await guardianDeviceReadings(athlete.id));
  });

  // There used to be a PATCH .../profile here, letting a guardian edit their
  // linked athlete's whole profile through the same schema the athlete uses
  // -- name, age, height, weight, sport, position, and every testing and max
  // number including bench, squat and deadlift. A parent could silently
  // rewrite their child's maxes, which is the number the coach programs
  // from. A guardian account reads; it does not edit the athlete's record.
  // The two writes a guardian still has are deliberate and are not edits to
  // that record: turning camera tracking off (below), which is prospective
  // and is the parental control the whole feature exists for, and asking for
  // a video to be taken down, which is a request somebody else answers.

  // The one write a "read-mostly" guardian account makes beyond their own
  // profile edits above -- stopping future camera-tracking collection for
  // one of their own linked athletes (see users.trackingOptOut's own comment
  // in shared/schema.ts). A real authenticated guardian account acting on
  // their own linked athlete, so no separate confirmation step the way the
  // coach-relayed version needs -- this *is* the parent's own action.
  app.patch(
    "/api/guardian/athletes/:athleteId/tracking-opt-out",
    requireGuardianAccess,
    async (req, res) => {
      const user = currentUser(req);
      const parsed = setTrackingOptOutSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      const updated = await storage.setTrackingOptOutForGuardian(
        user.id,
        Number(req.params.athleteId),
        parsed.data.trackingOptOut,
      );
      if (!updated) return res.status(404).json({ message: "No athlete linked to this account." });
      res.json(updated);
    },
  );

  // ---------------- Guardian: reading the athlete's record ----------------
  // A parent is entitled to see what is happening to their child, which in
  // practice means nearly everything the athlete sees. Before this, a
  // guardian could see a list of their athletes and a workout calendar and
  // nothing else -- not a lift, not a personal record, not a video, not a
  // meal, not an injury. The thing a parent opens the app to check was the
  // thing they could not reach.
  //
  // Every route below is authorization-checked the same way: resolve the
  // athlete through getAthleteForGuardianScoped first, and a link that isn't
  // theirs reads as 404, exactly as a coach hitting somebody else's roster
  // athlete does. They are all GETs. There is no guardian write here on
  // purpose.
  function guardianRead(
    path: string,
    handler: (athleteId: number, req: any, res: any) => Promise<void>,
  ) {
    app.get(`/api/guardian/athletes/:athleteId${path}`, requireGuardianAccess, async (req, res) => {
      const user = currentUser(req);
      const athleteId = Number(req.params.athleteId);
      const athlete = await storage.getAthleteForGuardianScoped(user.id, athleteId);
      if (!athlete) return res.status(404).json({ message: "No athlete linked to this account." });
      await handler(athlete.id, req, res);
    });
  }

  /** The child's "What you've agreed to", with givenBy so a parent can see which rows they
   * answered themselves and which the athlete did. The words are role words -- "your guardian"
   * here means the guardian reading it, or a co-guardian. */
  guardianRead("/consents", async (athleteId, _req, res) => {
    res.json(await storage.listConsentsForUser(athleteId, { includeGivenBy: true }));
  });

  /** Where the child's Video and Biometric Consent stands: given or not, by whom, on what date,
   * and whether the text has changed since. The dashboard card asks this before it offers the
   * accept button, and "What you've agreed to" reads staleness from the same function. */
  guardianRead("/biometric-consent", async (athleteId, _req, res) => {
    res.json(await storage.getBiometricConsentStatus(athleteId));
  });

  /** Whether this athlete needs the card verification (under 13) and whether a linked guardian
   * has done it. The dashboard card and the athlete's holding screen both read the same gate. */
  guardianRead("/parental-verification", async (athleteId, _req, res) => {
    const athlete = await storage.getUser(athleteId);
    const required =
      athlete?.dateOfBirth != null && derivePrivacyTier(athlete.dateOfBirth) === "tier1_under13";
    const record = required ? await storage.getGuardianPaymentVerification(athleteId) : null;
    res.json({
      required,
      verified: record !== null,
      verifiedAt: record?.verifiedAt ?? null,
      chargeCents: GUARDIAN_VERIFICATION_CHARGE_CENTS,
    });
  });

  // THE EIGHTH GUARDIAN WRITE (see guardian-rules.test.ts): starting the card check that makes an
  // under-13 consent verifiable. Not information about the child (rule 3): it is the permission
  // the account stands on, counsel's answer of 2026-10-03 to open question 5, and only a linked
  // guardian can give it. The write itself lands from Stripe's webhook, not from here -- this
  // route only opens the session. Refused for an athlete who is not under 13, so there is nothing
  // here a guardian could originate for a child the law does not ask it of.
  app.post(
    "/api/guardian/athletes/:athleteId/parental-verification",
    requireGuardianAccess,
    async (req, res) => {
      const user = currentUser(req);
      const athlete = await storage.getAthleteForGuardianScoped(user.id, Number(req.params.athleteId));
      if (!athlete) return res.status(404).json({ message: "No athlete linked to this account." });
      if (!athlete.dateOfBirth || derivePrivacyTier(athlete.dateOfBirth) !== "tier1_under13") {
        return res.status(400).json({ message: "Card verification is only asked for an athlete under 13." });
      }
      if (await storage.hasGuardianPaymentVerification(athlete.id)) {
        return res.status(400).json({ message: "Already verified." });
      }
      const { successUrl, cancelUrl } = checkoutReturnUrls(req, "/guardian");
      const result = await createGuardianVerificationCheckout(
        user.id,
        user.email,
        athlete.id,
        (athlete.name ?? "your athlete").split(" ")[0],
        successUrl,
        cancelUrl,
      );
      if ("error" in result) return res.status(503).json({ message: result.error });
      res.json({ url: result.url });
    },
  );

  // THE GUARDIAN GIVES THE VIDEO AND BIOMETRIC CONSENT AFTER THE CLAIM. The seventh guardian
  // write (see guardian-rules.test.ts). It is the consent logGuardianConsents writes at claim
  // time, given again -- for a claim that predates it, a guardian who declined then, or a text
  // that has changed since -- and it is the guardian's to give exactly as the withdraw-consent
  // route above is theirs to take back. Not information about the child (rule 3): the permission
  // the camera stands on. An `agreed` literal, so a request that says nothing records nothing.
  app.post(
    "/api/guardian/athletes/:athleteId/biometric-consent",
    requireGuardianAccess,
    async (req, res) => {
      const user = currentUser(req);
      // Scoped here like every other per-athlete guardian route, and again inside the storage
      // method, for the same reason every other consent check is done in both places.
      const athlete = await storage.getAthleteForGuardianScoped(user.id, Number(req.params.athleteId));
      if (!athlete) return res.status(404).json({ message: "No athlete linked to this account." });
      const parsed = z.object({ agreed: z.literal(true) }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "agreed is required" });
      const result = await storage.recordBiometricReleaseAsGuardian({
        guardianId: user.id,
        athleteId: athlete.id,
        ipAddress: req.ip,
        userAgent: req.get("user-agent") ?? undefined,
      });
      if (!result.ok) {
        const status = result.code === "not_found" ? 404 : result.code === "no_document" ? 503 : 400;
        return res.status(status).json({ message: result.error });
      }
      res.json({ givenAt: result.givenAt });
    },
  );

  guardianRead("/progress", async (athleteId, _req, res) => {
    const summary = await storage.getAthleteProgressSummary(athleteId);
    const streak = await storage.getStreakForAthlete(athleteId);
    res.json({ ...summary, ...streak });
  });

  guardianRead("/goals", async (athleteId, req, res) => {
    res.json(await storage.getGoalsForAthlete(athleteId, req.query.history === "true"));
  });

  guardianRead("/wellness/history", async (athleteId, _req, res) => {
    res.json(await storage.getWellnessHistoryForAthlete(athleteId));
  });

  guardianRead("/injury-history", async (athleteId, _req, res) => {
    res.json(await storage.getInjuryHistoryForAthlete(athleteId));
  });

  guardianRead("/nutrition", async (athleteId, _req, res) => {
    res.json((await storage.getNutritionTargetsForAthlete(athleteId)) ?? null);
  });

  guardianRead("/food-log", async (athleteId, req, res) => {
    const date = typeof req.query.date === "string" ? req.query.date : todayIso();
    res.json(await storage.getFoodLogForDate(athleteId, date));
  });

  // The list a removal request is made against, so the parent picks a real
  // video rather than describing one.
  guardianRead("/videos", async (athleteId, _req, res) => {
    res.json(await storage.getVideosForAthlete(athleteId));
  });

  // The compare tool's clip list for a parent looking at their child's clips, and the frames
  // for one of them. Read-only like everything else in guardianRead.
  guardianRead("/clips", async (athleteId, req, res) => {
    const movement = typeof req.query.movement === "string" ? req.query.movement : null;
    res.json(await storage.getClipsForAthlete(athleteId, movement));
  });

  guardianRead("/clips/:setId/frames", async (athleteId, req, res) => {
    const frames = await storage.getSetClipFramesForAthlete(athleteId, Number(req.params.setId));
    if (!frames) return res.status(404).json({ message: "Clip not found" });
    res.json(frames);
  });

  // ---------------- Guardian: asking for a video to come down ----------------
  // The one thing a guardian can start that changes the athlete's record,
  // and they cannot finish it. See mediaRemovalRequests' schema comment.
  guardianRead("/removal-requests", async (athleteId, _req, res) => {
    res.json(await storage.getMediaRemovalRequestsForAthlete(athleteId));
  });

  // Withdrawing the consent the child's account stands on. Deliberately a different thing from
  // the removal-request route below it, which asks a person to take one video down: this is the
  // parent taking back the permission itself, and a permission somebody else can refuse to
  // release was never really theirs. See storage.withdrawGuardianConsent for what it does and the
  // order it does it in.
  //
  // Requires the athlete's name typed back. Not theatre -- this purges every video on the account
  // and locks the child out of Forge until a guardian claims again, and it is reachable from a
  // dashboard a parent opens to look at a calendar.
  app.post(
    "/api/guardian/athletes/:athleteId/withdraw-consent",
    requireGuardianAccess,
    async (req, res) => {
      const user = currentUser(req);
      const athlete = await storage.getAthleteForGuardianScoped(user.id, Number(req.params.athleteId));
      if (!athlete) return res.status(404).json({ message: "No athlete linked to this account." });
      const parsed = withdrawGuardianConsentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      if (parsed.data.confirmAthleteName.trim().toLowerCase() !== athlete.name.trim().toLowerCase()) {
        return res.status(400).json({
          message: `Type ${athlete.name}'s name exactly to confirm.`,
        });
      }
      const result = await storage.withdrawGuardianConsent({
        guardianId: user.id,
        athleteId: athlete.id,
        ipAddress: req.ip,
        userAgent: req.get("user-agent") ?? undefined,
      });
      if (!result.ok) return res.status(400).json({ message: result.error });
      res.json({
        withdrawn: true,
        videosPurged: result.videosPurged,
        consentRecordsWritten: result.recordsWritten,
      });
    },
  );

  // THE NOTICE SAYS A GUARDIAN CAN DELETE THE ACCOUNT (section 7), AND THE PRIVACY POLICY SAYS IT
  // TOO (section 9). Until 2026-10-24 the only "Delete account" on the guardian dashboard deleted
  // the GUARDIAN's own account and left the child's data in place. Same two confirmations as the
  // athlete's own deletion plus the withdrawal: the guardian's password and the child's name typed
  // back. Everything the account holds goes the way deleteUserRecord takes it for the holder.
  app.post(
    "/api/guardian/athletes/:athleteId/delete-account",
    requireGuardianAccess,
    async (req, res, next) => {
      try {
        const user = currentUser(req);
        const athlete = await storage.getAthleteForGuardianScoped(user.id, Number(req.params.athleteId));
        if (!athlete) return res.status(404).json({ message: "No athlete linked to this account." });
        const parsed = guardianDeleteAthleteSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({ message: parsed.error.issues[0]?.message });
        }
        if (parsed.data.confirmAthleteName.trim().toLowerCase() !== athlete.name.trim().toLowerCase()) {
          return res.status(400).json({ message: `Type ${athlete.name}'s name exactly to confirm.` });
        }
        const result = await storage.deleteLinkedAthleteAccount(user.id, athlete.id, parsed.data.password, (handles) =>
          cancelSubscriptionsForDeletedAccount(handles),
        );
        if ("error" in result) return res.status(400).json({ message: result.error });
        res.json({ deleted: true, ...("billing" in result ? { billing: result.billing } : {}) });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    "/api/guardian/athletes/:athleteId/removal-requests",
    requireGuardianAccess,
    async (req, res) => {
      const user = currentUser(req);
      const athlete = await storage.getAthleteForGuardianScoped(user.id, Number(req.params.athleteId));
      if (!athlete) return res.status(404).json({ message: "No athlete linked to this account." });
      const parsed = createMediaRemovalRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message });
      }
      // Resolve the target against this athlete's own videos rather than
      // trusting the (source, id) pair off the wire -- otherwise a guardian
      // could file a request against any video on the platform, and an
      // admin working the queue would approve a deletion of somebody else's
      // child's footage.
      const videos = await storage.getVideosForAthlete(athlete.id);
      const target = videos.find(
        (v) => v.source === parsed.data.source && v.id === parsed.data.sourceId,
      );
      if (!target) return res.status(404).json({ message: "That video isn't on this athlete's record." });
      const result = await storage.createMediaRemovalRequest({
        athleteId: athlete.id,
        guardianId: user.id,
        source: parsed.data.source,
        sourceId: parsed.data.sourceId,
        label: `${target.label} (${target.date})`,
        reason: parsed.data.reason,
      });
      if (!result.ok) return res.status(409).json({ message: result.error });
      res.status(201).json(result.request);
    },
  );

  // ---------------- Admin: working the removal queue ----------------
  // Who the minor gate is currently locking out. Worth a page rather than a
  // query somebody has to remember to run: this is the one enforcement in
  // the app that can leave a real athlete unable to do anything, through no
  // fault of their own, waiting on a third party who may never have seen the
  // email.
  // Paged, and clamped. This used to return every blocked athlete in one array -- 299,108 rows
  // and 80 MB against a 500k-user load seed, each row carrying a minor's name, email and date of
  // birth. See getAthletesBlockedPendingGuardian's own comment for why a bounded page matters
  // here beyond speed.
  app.get("/api/admin/blocked-athletes", requireRole("admin"), async (req, res) => {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "100"), 10) || 100, 1), 500);
    const offset = Math.max(parseInt(String(req.query.offset ?? "0"), 10) || 0, 0);
    res.json(await storage.getAthletesBlockedPendingGuardian(limit, offset));
  });

  app.get("/api/admin/removal-requests", requireRole("admin"), async (_req, res) => {
    res.json(await storage.getOpenMediaRemovalRequests());
  });

  app.patch("/api/admin/removal-requests/:id", requireRole("admin"), async (req, res) => {
    const user = currentUser(req);
    const parsed = resolveMediaRemovalRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message });
    }
    const result = await storage.resolveMediaRemovalRequest(
      Number(req.params.id),
      user.id,
      parsed.data.status,
      parsed.data.resolutionNote,
    );
    if (!result.ok) return res.status(400).json({ message: result.error });
    res.json({ ok: true, deleted: result.deleted });
  });

  // Shared by both sides of the link -- a guardian can always give up their
  // own access; an athlete can only remove it once storage.removeGuardianLink
  // says they're allowed to (18+, or DOB unknown fails closed). See that
  // function's own comment for the full rule.
  app.delete("/api/guardian-links/:id", requireRole(["athlete", "guardian"]), async (req, res) => {
    const user = currentUser(req);
    const linkId = Number(req.params.id);
    const result = await storage.removeGuardianLink(user.id, user.role as "athlete" | "guardian", linkId);
    if (!result.ok) return res.status(400).json({ message: result.error });
    res.status(204).end();
  });

  app.get("/api/account/guardian-link", requireRole("athlete"), async (req, res) => {
    const user = currentUser(req);
    const link = await storage.getGuardianLinkForAthlete(user.id);
    if (!link) return res.json(null);
    const fullUser = await storage.getUser(user.id);
    const tier = fullUser?.dateOfBirth ? derivePrivacyTier(fullUser.dateOfBirth) : null;
    res.json({ id: link.id, removable: tier === "tier3_adult_18plus" });
  });

  const httpServer = createServer(app);
  return httpServer;
}
