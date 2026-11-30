// Provider-neutral LLM interface (NFR-9). Gemini is one implementation; tests use a fake one.

export type LlmRequest = {
  /** Trusted instructions (from a versioned prompt file). */
  system: string;
  /** Untrusted user content (JD or CV text), already wrapped in delimiters. */
  user: string;
  /** JSON Schema the provider should constrain its output to. */
  jsonSchema: unknown;
  signal: AbortSignal;
};

export type LlmResponse = {
  text: string;
  inputTokens: number | null;
  outputTokens: number | null;
};

export interface LlmClient {
  /** Model identifier, stored with every result. */
  readonly model: string;
  complete(request: LlmRequest): Promise<LlmResponse>;
}

export type LlmErrorKind = "timeout" | "rate_limited" | "upstream" | "bad_request";

/** Errors a provider throws, mapped to a small set of kinds the rest of the code understands. */
export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "LlmError";
  }

  /** Rate limits and server errors may succeed on a retry; timeouts and bad requests are not retried. */
  get transient() {
    return this.kind === "rate_limited" || this.kind === "upstream";
  }
}
