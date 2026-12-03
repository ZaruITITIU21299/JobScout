import "server-only";
import type { DiagnosticReport } from "@/lib/llm/diagnose";

const DIAGNOSTIC_TIMEOUT_MS = 30_000;

export async function diagnoseGroq(): Promise<DiagnosticReport> {
  const apiKey = process.env.GROQ_API_KEY?.trim() || null;
  const model = process.env.GROQ_MODEL?.trim() || null;
  const report: DiagnosticReport = { model, thinkingLevel: null, keySuffix: apiKey ? apiKey.slice(-4) : null, steps: [] };

  if (!apiKey || !model) {
    report.steps.push({
      name: "Configuration",
      status: "fail",
      detail: `Missing: ${[!apiKey && "GROQ_API_KEY", !model && "GROQ_MODEL"].filter(Boolean).join(", ")}.`,
      hint: "Set GROQ_API_KEY and GROQ_MODEL in .env.local, then restart the server.",
    });
    return report;
  }
  report.steps.push({ name: "Configuration", status: "pass", detail: "API key and model are set." });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DIAGNOSTIC_TIMEOUT_MS);
  const started = Date.now();
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [{ role: "user", content: 'Reply with valid JSON exactly: {"ok":true}' }],
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      report.steps.push({
        name: "API key",
        status: "fail",
        detail: `HTTP ${response.status} from Groq.`,
        hint: response.status === 401
          ? "GROQ_API_KEY is missing or invalid. Replace it with a valid Groq key."
          : response.status === 429
            ? "Groq quota or rate limit reached. Wait or check Groq usage."
            : "Check GROQ_MODEL and Groq API availability.",
      });
      return report;
    }

    const body: unknown = await response.json();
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
    const ms = Date.now() - started;
    report.steps.push({ name: "Basic request", status: ms > 10_000 ? "warn" : "pass", detail: `Answered "${text}" in ${ms} ms.` });
    return report;
  } catch (error) {
    report.steps.push({
      name: "Basic request",
      status: "fail",
      detail: controller.signal.aborted ? `No answer within ${DIAGNOSTIC_TIMEOUT_MS / 1000} s.` : error instanceof Error ? error.message : "Request failed.",
      hint: "Check the Groq key, network connection and model availability.",
    });
    return report;
  } finally {
    clearTimeout(timer);
  }
}
