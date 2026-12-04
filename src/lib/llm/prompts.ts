import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

/** Prompt files in /prompts. The file name is the version stored with every result; edit = new file. */
export const PROMPTS = {
  jdSkills: "jd-skills.v2",
  cvSkills: "cv-skills.v2",
  cvSkillsV1: "cv-skills.v1",
  scamAnalysis: "scam-analysis.v1",
} as const;

export type PromptVersion = (typeof PROMPTS)[keyof typeof PROMPTS];

const cache = new Map<PromptVersion, Promise<string>>();

export function loadPrompt(version: PromptVersion): Promise<string> {
  let prompt = cache.get(version);
  if (!prompt) {
    prompt = readFile(path.join(process.cwd(), "prompts", `${version}.md`), "utf8");
    cache.set(version, prompt);
  }
  return prompt;
}
