/** User-facing text for stored extraction error codes. Unknown codes fall back to a generic message. */
const EXTRACTION_ERRORS: Record<string, string> = {
  timeout: "The AI took too long to answer.",
  rate_limited: "The daily AI analysis limit was reached.",
  invalid_output: "The AI returned an answer JobScout could not use.",
  upstream: "The AI service had a problem.",
  bad_request: "The AI service rejected the request.",
  no_text: "No text could be read from this file. Scanned PDFs (images only) are not supported.",
  stale: "The analysis stopped before it finished.",
  not_configured: "AI analysis is not set up on the server.",
  deferred: "The check was refreshed after an admin update, without the AI part. Press Try again to run it.",
  internal: "Something went wrong during the analysis.",
};

export function extractionErrorMessage(code: string | null): string {
  return (code && EXTRACTION_ERRORS[code]) || EXTRACTION_ERRORS.internal;
}
