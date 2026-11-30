"use server";

import { canUseDevTools } from "@/lib/auth";
import { diagnoseGemini, type DiagnosticReport } from "@/lib/llm/diagnose";

export async function runAiCheck(): Promise<DiagnosticReport | null> {
  if (!(await canUseDevTools())) return null;
  return diagnoseGemini();
}
