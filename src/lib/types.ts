import type { STAGES } from "@/lib/config";

export type Stage = (typeof STAGES)[number];

/** A warning verdict plus the specific risks behind it, strongest first (e.g. "Possible upfront fee"). */
export type ScamWarning = { verdict: "misleading" | "scam"; labels: string[] };

export type JobCard = {
  id: string;
  companyName: string;
  position: string;
  appliedAt: string;
  stage: Stage;
  sortOrder: number;
  /** Set when the newest scam verdict for this job is a warning. Not set on the detail page. */
  warning?: ScamWarning | null;
  /** Set when community flags on the job or its company reach the warning weight (FR-2.9, FR-5.3). */
  communityWarning?: boolean;
};

export type JobCardDetail = JobCard & {
  jobPostingId: string;
  companyId: string | null;
  sourceUrl: string | null;
  jdText: string;
  createdAt: string;
};

export type ResumeVersion = {
  id: string;
  versionNo: number;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  llmConsent: boolean;
  extraction: CvExtractionState;
  createdAt: string;
};

export type ExtractionStatus = "not_requested" | "pending" | "succeeded" | "failed";

export type CvExtractionState = {
  status: ExtractionStatus;
  /** Why the last attempt failed, e.g. "timeout", "rate_limited", "no_text". */
  errorCode: string | null;
  skills: { name: string; category: string }[];
  truncated: boolean;
  model: string | null;
  promptVersion: string | null;
  outdated: boolean;
};

export type Resume = {
  id: string;
  title: string;
  createdAt: string;
  versions: ResumeVersion[];
};

/** Prefilled job data from a pasted link. Always reviewed by the user before saving (FR-2.4). */
export type JobPrefill = {
  companyName: string;
  position: string;
  jdText: string;
  sourceUrl: string;
};

/** Standard result of a server action (same shape as the API rule in 20-api-data.mdc). */
export type ActionResult<T = null> =
  | { data: T; error?: undefined }
  | { data?: undefined; error: ActionError };

export type ActionError = {
  code: ActionErrorCode;
  message: string;
  fieldErrors?: Record<string, string>;
};

export type ActionErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UPSTREAM_ERROR"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";
