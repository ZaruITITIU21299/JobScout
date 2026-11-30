import "server-only";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { LLM_TIMEOUT_MS } from "@/lib/config";

export type CheckStatus = "pass" | "warn" | "fail" | "skip";

export type DiagnosticStep = {
  name: string;
  status: CheckStatus;
  detail: string;
  /** What to do about it, when the step did not pass. */
  hint?: string;
};

export type DiagnosticReport = {
  model: string | null;
  thinkingLevel: string | null;
  /** Last 4 characters only, so the admin can tell which key is loaded without exposing it. */
  keySuffix: string | null;
  steps: DiagnosticStep[];
};

const THINKING_LEVELS: Record<string, ThinkingLevel> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

/** Diagnostic calls get more time than the app so slow answers show up as "slow", not as a failure. */
const DIAGNOSTIC_TIMEOUT_MS = 30_000;

type Explained = { detail: string; hint: string };

/** Turns a provider error into a plain cause and a fix. Never includes the API key. */
function explain(error: unknown, timedOut: boolean): Explained {
  if (timedOut) {
    return {
      detail: `No answer within ${DIAGNOSTIC_TIMEOUT_MS / 1000} s.`,
      hint: "The model is overloaded or the network is slow. Try again later or switch GEMINI_MODEL.",
    };
  }
  const status = typeof error === "object" && error && "status" in error ? Number(error.status) : undefined;
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  const detail = status ? `HTTP ${status}: ${message}` : message;

  if (lower.includes("expired")) {
    return { detail, hint: "The API key has expired. Create a new key in Google AI Studio and update GEMINI_API_KEY." };
  }
  if (lower.includes("api_key_invalid") || lower.includes("api key not valid")) {
    return { detail, hint: "GEMINI_API_KEY is wrong. Copy it again from Google AI Studio (no quotes or spaces)." };
  }
  if (lower.includes("thinking")) {
    return {
      detail,
      hint: "This model does not accept the configured GEMINI_THINKING_LEVEL. Try another level or leave it empty.",
    };
  }
  switch (status) {
    case 400:
      return { detail, hint: "Google rejected the request. Check the model name and GEMINI_THINKING_LEVEL." };
    case 401:
    case 403:
      return {
        detail,
        hint: "The key is not allowed to use the Gemini API (disabled key, API not enabled, or unsupported region).",
      };
    case 404:
      return { detail, hint: "GEMINI_MODEL does not exist or is not available to this key. Pick one from the list." };
    case 429:
      return {
        detail,
        hint: "Quota or rate limit reached. Wait, or check usage and billing in Google AI Studio.",
      };
    case 500:
    case 502:
    case 503:
    case 504:
      return { detail, hint: "Google's side is failing or overloaded. Usually temporary; try later or another model." };
  }
  return { detail, hint: "Could not reach Google. Check the internet connection, proxy, or firewall." };
}

async function timed<T>(run: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DIAGNOSTIC_TIMEOUT_MS);
  const started = Date.now();
  try {
    const value = await run(controller.signal);
    return { ok: true as const, value, ms: Date.now() - started };
  } catch (error) {
    return { ok: false as const, error, timedOut: controller.signal.aborted, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

function speedStep(name: string, ms: number, text: string): DiagnosticStep {
  if (ms > LLM_TIMEOUT_MS) {
    return {
      name,
      status: "warn",
      detail: `Answered "${text}" but took ${ms} ms.`,
      hint: `The app gives up after ${LLM_TIMEOUT_MS} ms, so real requests would time out. Lower the thinking level or use a faster model.`,
    };
  }
  return { name, status: "pass", detail: `Answered "${text}" in ${ms} ms.` };
}

/** Runs the Gemini setup through each stage the app depends on and reports the first thing that breaks. */
export async function diagnoseGemini(): Promise<DiagnosticReport> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || null;
  const model = process.env.GEMINI_MODEL?.trim() || null;
  const thinkingLevel = process.env.GEMINI_THINKING_LEVEL?.trim() || null;
  const report: DiagnosticReport = { model, thinkingLevel, keySuffix: apiKey ? apiKey.slice(-4) : null, steps: [] };
  const steps = report.steps;

  const missing = [!apiKey && "GEMINI_API_KEY", !model && "GEMINI_MODEL"].filter(Boolean);
  const badLevel = thinkingLevel && !THINKING_LEVELS[thinkingLevel.toLowerCase()];
  if (missing.length || badLevel) {
    steps.push({
      name: "Configuration",
      status: "fail",
      detail: missing.length ? `Missing: ${missing.join(", ")}.` : `Unknown GEMINI_THINKING_LEVEL "${thinkingLevel}".`,
      hint: "Fix .env.local (allowed thinking levels: minimal, low, medium, high, or empty), then restart the server.",
    });
    return report;
  }
  steps.push({ name: "Configuration", status: "pass", detail: "API key and model are set." });

  const ai = new GoogleGenAI({ apiKey: apiKey! });

  const listed = await timed(async () => {
    const names: string[] = [];
    for await (const m of await ai.models.list()) {
      if (m.name && (m.supportedActions ?? ["generateContent"]).includes("generateContent")) {
        names.push(m.name.replace(/^models\//, ""));
      }
    }
    return names;
  });
  if (!listed.ok) {
    steps.push({ name: "API key", status: "fail", ...explain(listed.error, listed.timedOut) });
    return report;
  }
  steps.push({ name: "API key", status: "pass", detail: `Key accepted; ${listed.value.length} text models available.` });

  const geminiModels = listed.value.filter((name) => name.startsWith("gemini"));
  if (!listed.value.includes(model!)) {
    steps.push({
      name: "Model",
      status: "fail",
      detail: `"${model}" is not available to this key.`,
      hint: `Set GEMINI_MODEL to one of: ${geminiModels.join(", ")}`,
    });
    return report;
  }
  steps.push({ name: "Model", status: "pass", detail: `"${model}" is available.` });

  const plain = await timed((signal) =>
    ai.models.generateContent({ model: model!, contents: "Reply with the word OK.", config: { abortSignal: signal } }),
  );
  if (!plain.ok) {
    steps.push({ name: "Basic request", status: "fail", ...explain(plain.error, plain.timedOut) });
    return report;
  }
  steps.push(speedStep("Basic request", plain.ms, plain.value.text?.trim() ?? ""));

  const level = thinkingLevel ? THINKING_LEVELS[thinkingLevel.toLowerCase()] : undefined;
  const appConfig = {
    temperature: 0,
    responseMimeType: "application/json",
    responseJsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
    ...(level ? { thinkingConfig: { thinkingLevel: level } } : {}),
  };
  const asApp = await timed((signal) =>
    ai.models.generateContent({
      model: model!,
      contents: 'Return {"ok": true}.',
      config: { ...appConfig, abortSignal: signal },
    }),
  );
  const name = `App-style request (JSON${level ? `, thinking ${thinkingLevel}` : ""})`;
  if (!asApp.ok) {
    steps.push({ name, status: "fail", ...explain(asApp.error, asApp.timedOut) });
    return report;
  }
  steps.push(speedStep(name, asApp.ms, asApp.value.text?.trim() ?? ""));
  return report;
}
