import "server-only";

// Secret settings. Read on demand so pages that never call the LLM still build and run without them.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export function getGeminiSettings() {
  return {
    apiKey: required("GEMINI_API_KEY"),
    model: required("GEMINI_MODEL"),
    // Optional: "minimal" | "low" | "medium" | "high". Unset uses the model's default.
    thinkingLevel: process.env.GEMINI_THINKING_LEVEL || undefined,
  };
}

export function getOpenRouterSettings() {
  return {
    apiKey: required("OPENAI_API_KEY"),
    baseUrl: required("OPENAI_BASE_URL"),
    model: required("OPENAI_MODEL"),
  };
}

export function getGroqSettings() {
  return {
    apiKey: required("GROQ_API_KEY"),
    model: required("GROQ_MODEL"),
  };
}

export function getSupabaseSecretKey(): string {
  return required("SUPABASE_SECRET_KEY");
}
