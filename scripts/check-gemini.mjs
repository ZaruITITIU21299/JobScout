// Usage: node --env-file=.env.local scripts/check-gemini.mjs
// Sends one tiny request with the configured key/model and prints the provider's real answer or error.
import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL;
const thinkingLevel = process.env.GEMINI_THINKING_LEVEL;
if (!apiKey || !model) {
  console.error("GEMINI_API_KEY and GEMINI_MODEL must be set.");
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey });
console.log(`model=${model} thinkingLevel=${thinkingLevel || "(default)"}`);

async function attempt(label, config) {
  const started = Date.now();
  try {
    const response = await ai.models.generateContent({ model, contents: "Reply with the word OK.", config });
    console.log(`[${label}] OK in ${Date.now() - started} ms: ${JSON.stringify(response.text)}`);
  } catch (error) {
    console.log(`[${label}] FAILED in ${Date.now() - started} ms: status=${error.status ?? "?"} ${error.message}`);
  }
}

await attempt("plain", {});
if (thinkingLevel) await attempt(`thinkingLevel=${thinkingLevel}`, { thinkingConfig: { thinkingLevel: thinkingLevel.toUpperCase() } });

try {
  const pager = await ai.models.list();
  const names = [];
  for await (const m of pager) if (m.name?.includes("gemini")) names.push(m.name.replace("models/", ""));
  console.log(`Models this key can use: ${names.join(", ")}`);
} catch (error) {
  console.log(`Listing models failed: status=${error.status ?? "?"} ${error.message}`);
}
