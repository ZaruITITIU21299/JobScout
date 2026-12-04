import { SKILLS_MAX } from "@/lib/config";
import type { CvSkill, JdSkill } from "@/lib/skills/schemas";

/**
 * Spellings that mean the same skill, mapped to one key. Normalization is done in code, not in the
 * prompt (70-llm-integration.mdc), so matching is deterministic and explainable. Extend as needed.
 */
const ALIASES: Record<string, string> = {
  js: "javascript",
  "java script": "javascript",
  ecmascript: "javascript",
  ts: "typescript",
  reactjs: "react",
  "react.js": "react",
  "react js": "react",
  vuejs: "vue",
  "vue.js": "vue",
  nextjs: "next.js",
  "next js": "next.js",
  node: "node.js",
  nodejs: "node.js",
  "node js": "node.js",
  expressjs: "express",
  "express.js": "express",
  postgres: "postgresql",
  psql: "postgresql",
  mongo: "mongodb",
  k8s: "kubernetes",
  golang: "go",
  py: "python",
  python3: "python",
  "c sharp": "c#",
  csharp: "c#",
  cpp: "c++",
  "ms excel": "excel",
  "microsoft excel": "excel",
  "ms office": "microsoft office",
  "amazon web services": "aws",
  "google cloud platform": "gcp",
  "google cloud": "gcp",
  cicd: "ci/cd",
  "ci cd": "ci/cd",
  ml: "machine learning",
  "tiếng anh": "english",
  "english communication": "english",
  "tiếng việt": "vietnamese",
  "giao tiếp": "communication",
  "communication skills": "communication",
  "teamwork skills": "teamwork",
  "team work": "teamwork",
  "làm việc nhóm": "teamwork",
  "kỹ năng làm việc nhóm": "teamwork",
  html5: "html",
  css3: "css",
  tailwind: "tailwind css",
  tailwindcss: "tailwind css",
  vitejs: "vite",
  rest: "restful api",
  restful: "restful api",
  "rest api": "restful api",
  "rest apis": "restful api",
  "restful apis": "restful api",
  "logic thinking": "logical thinking",
  "tư duy logic": "logical thinking",
  "problem-solving": "problem solving",
  "problem solving skills": "problem solving",
  "giải quyết vấn đề": "problem solving",
  "kỹ năng giải quyết vấn đề": "problem solving",
  "self learning": "self-learning",
  "self-study": "self-learning",
  "self study": "self-learning",
  "tự học": "self-learning",
  "khả năng tự học": "self-learning",
  "quản lý thời gian": "time management",
  "presentation skills": "presentation",
  "thuyết trình": "presentation",
  "tư duy phản biện": "critical thinking",
};

/** Comparison key for a skill name: Unicode-normalized, lowercase, single spaces, no edge punctuation, aliases resolved. */
export function skillKey(name: string): string {
  const cleaned = name
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s,.;:!?"'()[\]-]+|[\s,;:!?"'()[\]]+$/g, "")
    .replace(/\.$/, "");
  return ALIASES[cleaned] ?? cleaned;
}

const CANONICAL_NAMES: Record<string, string> = {
  react: "React",
  javascript: "JavaScript",
  typescript: "TypeScript",
  "next.js": "Next.js",
  vite: "Vite",
  "tailwind css": "Tailwind CSS",
  "node.js": "Node.js",
  "restful api": "RESTful API",
  supabase: "Supabase",
  sql: "SQL",
  jdbc: "JDBC",
  zustand: "Zustand",
  "gemini api": "Gemini API",
  jwt: "JWT",
  vercel: "Vercel",
  html: "HTML",
  css: "CSS",
  java: "Java",
  "c++": "C++",
  teamwork: "Teamwork",
  "logical thinking": "Logical thinking",
  "problem solving": "Problem solving",
  "self-learning": "Self-learning",
  communication: "Communication",
  "critical thinking": "Critical thinking",
  "time management": "Time management",
  presentation: "Presentation",
};

function tidyName(name: string) {
  const trimmed = name.replace(/\s+/g, " ").trim();
  return CANONICAL_NAMES[skillKey(trimmed)] ?? trimmed;
}

/** Dedupes JD skills by key (a skill marked required anywhere stays required) and caps the list. */
export function normalizeJdSkills(skills: JdSkill[]): JdSkill[] {
  const byKey = new Map<string, JdSkill>();
  for (const skill of skills) {
    const key = skillKey(skill.name);
    if (!key) continue;
    const existing = byKey.get(key);
    if (existing) existing.required ||= skill.required;
    else byKey.set(key, { ...skill, name: skill.name.replace(/\s+/g, " ").trim() });
  }
  return [...byKey.values()].slice(0, SKILLS_MAX);
}

/** Dedupes CV skills by key and caps the list. */
export function normalizeCvSkills(skills: CvSkill[]): CvSkill[] {
  const byKey = new Map<string, CvSkill>();
  for (const skill of skills) {
    const key = skillKey(skill.name);
    if (key && !byKey.has(key)) byKey.set(key, { ...skill, name: CANONICAL_NAMES[key] ?? tidyName(skill.name) });
  }
  return [...byKey.values()].slice(0, SKILLS_MAX);
}
