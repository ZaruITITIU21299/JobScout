// Central configuration. Values marked PROPOSED are not yet approved by the student.

/** Kanban stages, in board order (approved: docs/REQUIREMENTS.md, Open Question 1). */
export const STAGES = ["saved", "applied", "interview", "offer", "rejected"] as const;

export const STAGE_LABELS: Record<(typeof STAGES)[number], string> = {
  saved: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
};

export const COMPANY_NAME_MAX_LENGTH = 200;
export const POSITION_MAX_LENGTH = 200;
// PROPOSED: needs approval. Mirrored in the create_job_card database function.
export const JD_TEXT_MAX_LENGTH = 20_000;

export const CV_TITLE_MAX_LENGTH = 100;
// PROPOSED: needs approval. Mirrored in the "resumes" storage bucket file_size_limit.
export const CV_MAX_BYTES = 5 * 1024 * 1024;
export const CV_BUCKET = "resumes";
export const CV_MIME_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;
export const CV_SIGNED_URL_SECONDS = 60;

// JD link fetching (FR-2.2, best-effort). PROPOSED: needs approval.
export const JD_FETCH_TIMEOUT_MS = 8_000;
export const JD_FETCH_MAX_BYTES = 2 * 1024 * 1024;
export const JD_FETCH_MAX_REDIRECTS = 3;

// Dashboard
export const DASHBOARD_WEEKS = 8;
// PROPOSED: needs approval.
export const DASHBOARD_TOP_MISSING_SKILLS = 5;

// LLM calls (module 3). Timeout approved 2026-10-13 (NFR-8a); the rest approved 2026-10-27.
export const LLM_TIMEOUT_MS = 10_000;
/** Extra attempts after a rate-limit or server error, and the wait before each. */
export const LLM_TRANSIENT_RETRIES = 1;
export const LLM_RETRY_DELAY_MS = 1_000;
/** Extra attempts asking the model to fix output that is not valid JSON for the schema. */
export const LLM_REPAIR_ATTEMPTS = 1;
/** LLM calls one user may trigger in a rolling 24 hours (counted from llm_call_logs). */
export const LLM_USER_DAILY_LIMIT = 30;
/** Total LLM calls in a rolling 24 hours that log a "near free-tier limit" warning (NFR-9a). */
export const LLM_DAILY_WARNING_THRESHOLD = 200;
/** A "pending" extraction older than this is treated as failed (e.g. the server stopped mid-call). */
export const EXTRACTION_STALE_MS = 2 * 60 * 1000;

// Skill extraction
export const SKILLS_MAX = 40;
// PROPOSED: needs approval.
export const SKILL_NAME_MAX_LENGTH = 80;
/** Characters of CV text sent to the LLM; longer CVs are truncated and the truncation is logged. */
export const CV_TEXT_MAX_CHARS = 20_000;
// JD summary (prompt jd-skills.v2). PROPOSED: needs approval.
export const JD_SUMMARY_MAX_POINTS = 4;
export const JD_SUMMARY_POINT_MAX_LENGTH = 200;

// Apply recommendation. PROPOSED (approved as a starting value 2026-12-01, to be checked in evaluation).
/** Below this share of required JD skills covered by the best CV, the advice is "Think twice". */
export const RECOMMEND_MIN_REQUIRED_COVERAGE = 0.5;

// Scam detection (module 4). Approved 2026-10-30. The rules themselves live in src/lib/scam/rules.v2.json.
/** Points a rule hit adds to the rule score, by severity. */
export const SCAM_SEVERITY_POINTS = { low: 1, medium: 2, high: 3 } as const;
/** Rule score at or above this is "suspicious"; 0 is "clear"; anything between is "inconclusive" (LLM is asked). */
export const SCAM_SUSPICIOUS_SCORE = 3;
/** LLM probability (max of deceptive and MLM) at or above which the verdict is "scam" / "misleading". */
export const SCAM_LLM_SCAM_PROBABILITY = 0.7;
export const SCAM_LLM_MISLEADING_PROBABILITY = 0.4;
// PROPOSED: needs approval. Characters of JD text shown on each side of a rule match as evidence.
export const SCAM_EXCERPT_CONTEXT_CHARS = 40;
/** Excerpts kept per rule hit. */
export const SCAM_EXCERPTS_PER_RULE = 2;

// Trust Score (FR-1.6). Draft formula and caps approved as written for v1 (docs/DECISIONS.md, Phase 2).
export const TRUST_FORMULA_VERSION = "trust.v2";

// PROPOSED: Trust v2 tuning values. Tune by simulations and record final approval in DECISIONS.md.
export const TRUST_FLAG_BAYESIAN_SUCCESS_ALPHA = 2;
export const TRUST_FLAG_BAYESIAN_FAILURE_BETA = 2;
export const TRUST_COMMENT_EVIDENCE_MIN_LENGTH = 40;
export const TRUST_COMMENT_EVIDENCE_WEIGHT = 0.1;
export const TRUST_CARD_AGE_EVIDENCE_DAYS = 7;
export const TRUST_CARD_AGE_EVIDENCE_WEIGHT = 0.1;
export const TRUST_TARGET_DIMINISHING_EXPONENT = 0.75;
export const TRUST_TARGET_WEIGHT_CAP = 3;
/** Days, logins and saved JDs at which the account age, activity and contribution components reach 1.0. */
export const TRUST_ACCOUNT_AGE_FULL_DAYS = 90;
export const TRUST_ACTIVITY_FULL_LOGINS = 50;
export const TRUST_CONTRIBUTION_FULL_JDS = 20;
/** Flag accuracy is this default until the user has at least this many reviewed flags. */
export const TRUST_ACCURACY_MIN_REVIEWED = 3;
export const TRUST_ACCURACY_DEFAULT = 0.5;
/** Hard caps: accounts younger than 7 days, and accounts on the anomaly watchlist (H2, for 30 days). */
export const TRUST_NEW_ACCOUNT_DAYS = 7;
export const TRUST_NEW_ACCOUNT_CAP = 0.15;
export const TRUST_ANOMALY_CAP = 0.05;
export const TRUST_WATCHLIST_DAYS = 30;

/** Trust v1 component weights, unchanged base of Trust v2. */
export const TRUST_WEIGHTS = {
  emailVerified: 0.25,
  profileCompletion: 0.2,
  accountAge: 0.15,
  flagAccuracy: 0.2,
  activity: 0.1,
  contribution: 0.1,
} as const;

// Community flagging (module 5). Trust v2 uses evidence-adjusted individual weight and diminishing target totals.
export const FLAG_RATE_PER_HOUR = 5;
export const FLAG_RATE_PER_DAY = 20;
/** Total active flag weight at which a target shows a community warning. */
export const COMMUNITY_WARNING_WEIGHT = 0.5;
export const FLAG_COMMENT_MAX_LENGTH = 500;
export const MODERATION_REASON_MAX_LENGTH = 500;
export const BLACKLIST_REASON_MAX_LENGTH = 500;

/** Anti-abuse heuristics (FR-5.5). Draft thresholds approved as written for v1. */
export const ANOMALY_H1 = { minFlags: 5, windowMinutes: 10 } as const;
export const ANOMALY_H2 = { minAccounts: 3, windowMinutes: 5, maxAccountAgeScore: 0.1 } as const;
/** H3 fires when total flags > minTotalFlags and logins < maxLoginCount, or the account has no activity. */
export const ANOMALY_H3 = { minTotalFlags: 10, maxLoginCount: 5 } as const;
