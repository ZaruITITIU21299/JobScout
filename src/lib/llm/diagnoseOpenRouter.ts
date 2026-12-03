import "server-only";
import { LLM_TIMEOUT_MS } from "@/lib/config";
import type { CheckStatus, DiagnosticReport, DiagnosticStep } from "@/lib/llm/diagnose";

const DIAGNOSTIC_TIMEOUT_MS = 30_000;

async function timed(run: (signal: AbortSignal) => Promise<Response>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DIAGNOSTIC_TIMEOUT_MS);
  const started = Date.now();
  try {
    const response = await run(controller.signal);
    return { ok: true as const, response, ms: Date.now() - started };
  } catch (error) {
    return { ok: false as const, error, timedOut: controller.signal.aborted, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

function speedStep(ms: number, text: string): DiagnosticStep {
  if (ms > LLM_TIMEOUT_MS) {
    return {
      name: "Basic request",
      status: "warn",
      detail: `Answered "${text}" but took ${ms} ms.`,
      hint: `The app gives up after ${LLM_TIMEOUT_MS} ms, so real requests would time out. Try a faster model.`,
    };
  }
  return { name: "Basic request", status: "pass" as CheckStatus, detail: `Answered "${text}" in ${ms} ms.` };
}

export async function diagnoseOpenRouter(): Promise<DiagnosticReport> {
  const apiKey = process.env.OPENAI_API_KEY?.trim() || null;
  const baseUrl = process.env.OPENAI_BASE_URL?.trim() || null;
  const model = process.env.OPENAI_MODEL?.trim() || null;
  const report: DiagnosticReport = { model, thinkingLevel: null, keySuffix: apiKey ? apiKey.slice(-4) : null, steps: [] };

  const missing = [!apiKey && "OPENAI_API_KEY", !baseUrl && "OPENAI_BASE_URL", !model && "OPENAI_MODEL"].filter(Boolean);
  if (missing.length) {
    report.steps.push({
      name: "Configuration",
      status: "fail",
      detail: `Missing: ${missing.join(", ")}.`,
      hint: "Set the OpenRouter variables in .env.local, then restart the server.",
    });
    return report;
  }
  report.steps.push({ name: "Configuration", status: "pass", detail: "API key, base URL and model are set." });

  const result = await timed((signal) =>
    fetch(`${baseUrl!.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [{ role: "user", content: 'Reply with exactly: {"ok":true}' }],
        response_format: { type: "json_object" },
      }),
      signal,
    }),
  );

  if (!result.ok) {
    report.steps.push({
      name: "Basic request",
      status: "fail",
      detail: result.timedOut ? `No answer within ${DIAGNOSTIC_TIMEOUT_MS / 1000} s.` : result.error instanceof Error ? result.error.message : "Request failed.",
      hint: "Check the key, base URL, network connection and OpenRouter model availability.",
    });
    return report;
  }

  if (!result.response.ok) {
    report.steps.push({
      name: "API key",
      status: "fail",
      detail: `HTTP ${result.response.status} from OpenRouter.`,
      hint: result.response.status === 401 || result.response.status === 403
        ? "The OpenRouter key is missing, invalid or not allowed. Replace OPENAI_API_KEY."
        : result.response.status === 429
          ? "OpenRouter quota or rate limit reached. Wait or check usage and billing."
          : "Check OPENAI_BASE_URL and OPENAI_MODEL.",
    });
    return report;
  }

  const body: unknown = await result.response.json();
  const choices = typeof body === "object" && body !== null && "choices" in body
    ? (body as { choices?: unknown }).choices
    : null;
  const first = Array.isArray(choices) ? choices[0] : null;
  const message = typeof first === "object" && first !== null && "message" in first
    ? (first as { message?: unknown }).message
    : null;
  const content = typeof message === "object" && message !== null && "content" in message
    ? (message as { content?: unknown }).content
    : null;
  const text = typeof content === "string" ? content : JSON.stringify(content ?? "");
  report.steps.push(speedStep(result.ms, text));
  return report;
}
