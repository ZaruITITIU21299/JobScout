import { z } from "zod";
import { LLM_REPAIR_ATTEMPTS, LLM_RETRY_DELAY_MS, LLM_TIMEOUT_MS, LLM_TRANSIENT_RETRIES } from "@/lib/config";
import { LlmError, type LlmClient, type LlmErrorKind } from "@/lib/llm/types";

export type StructuredFailure = LlmErrorKind | "invalid_output";

/** Usage metadata for llm_call_logs. One logical call may include retries and a repair attempt. */
export type StructuredMeta = {
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  retryCount: number;
  /** null when no answer was received at all. */
  schemaValid: boolean | null;
};

export type StructuredResult<T> =
  | { ok: true; value: T; meta: StructuredMeta }
  | { ok: false; errorType: StructuredFailure; meta: StructuredMeta };

type Options = {
  timeoutMs?: number;
  transientRetries?: number;
  repairAttempts?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

type GenerateInput<S extends z.ZodType> = {
  client: LlmClient;
  schema: S;
  system: string;
  user: string;
  options?: Options;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** JSON Schema sent to the provider, generated from the same zod schema used for validation. */
export function toProviderSchema(schema: z.ZodType): unknown {
  const jsonSchema: Record<string, unknown> = { ...z.toJSONSchema(schema) };
  delete jsonSchema.$schema;
  return jsonSchema;
}

type ParseOutcome<T> = { ok: true; value: T } | { ok: false; problem: string };

/** Never trusts the model: the text must be JSON and must match the schema (unknown keys are dropped). */
export function parseModelOutput<S extends z.ZodType>(text: string, schema: S): ParseOutcome<z.infer<S>> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problem: "The answer was not valid JSON." };
  }
  const result = schema.safeParse(json);
  if (!result.success) return { ok: false, problem: z.prettifyError(result.error) };
  return { ok: true, value: result.data };
}

function repairMessage(original: string, previousAnswer: string, problem: string) {
  return [
    original,
    "",
    "Your previous answer did not match the required JSON schema.",
    `Problem: ${problem}`,
    "Previous answer:",
    "<<<PREVIOUS_ANSWER",
    previousAnswer,
    "PREVIOUS_ANSWER>>>",
    "Return only the corrected JSON object.",
  ].join("\n");
}

function addTokens(total: number | null, more: number | null) {
  return more === null ? total : (total ?? 0) + more;
}

/**
 * Calls the LLM and returns schema-valid data or a failure kind (70-llm-integration.mdc):
 * per-call timeout, capped retries for rate-limit/server errors, one repair attempt for invalid output.
 */
export async function generateStructured<S extends z.ZodType>({
  client,
  schema,
  system,
  user,
  options = {},
}: GenerateInput<S>): Promise<StructuredResult<z.infer<S>>> {
  const {
    timeoutMs = LLM_TIMEOUT_MS,
    transientRetries = LLM_TRANSIENT_RETRIES,
    repairAttempts = LLM_REPAIR_ATTEMPTS,
    retryDelayMs = LLM_RETRY_DELAY_MS,
    sleep = defaultSleep,
    now = () => performance.now(),
  } = options;

  const jsonSchema = toProviderSchema(schema);
  const started = now();
  const meta: StructuredMeta = { latencyMs: 0, inputTokens: null, outputTokens: null, retryCount: 0, schemaValid: null };
  const finish = () => ({ ...meta, latencyMs: Math.max(0, Math.round(now() - started)) });

  let transientLeft = transientRetries;
  let repairsLeft = repairAttempts;
  let message = user;

  for (;;) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let text: string;
    try {
      const response = await client.complete({ system, user: message, jsonSchema, signal: controller.signal });
      text = response.text;
      meta.inputTokens = addTokens(meta.inputTokens, response.inputTokens);
      meta.outputTokens = addTokens(meta.outputTokens, response.outputTokens);
    } catch (error) {
      const llmError = controller.signal.aborted
        ? new LlmError("timeout", "The model did not answer in time.")
        : error instanceof LlmError
          ? error
          : new LlmError("upstream", "Unexpected provider error.");
      if (llmError.transient && transientLeft > 0) {
        transientLeft--;
        meta.retryCount++;
        await sleep(retryDelayMs);
        continue;
      }
      return { ok: false, errorType: llmError.kind, meta: finish() };
    } finally {
      clearTimeout(timer);
    }

    const parsed = parseModelOutput(text, schema);
    if (parsed.ok) {
      meta.schemaValid = true;
      return { ok: true, value: parsed.value, meta: finish() };
    }

    meta.schemaValid = false;
    if (repairsLeft === 0) return { ok: false, errorType: "invalid_output", meta: finish() };
    repairsLeft--;
    meta.retryCount++;
    message = repairMessage(user, text, parsed.problem);
  }
}
