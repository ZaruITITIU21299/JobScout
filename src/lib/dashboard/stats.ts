import { STAGES } from "@/lib/config";
import { skillKey } from "@/lib/skills/normalize";
import type { Stage } from "@/lib/types";

// Pure dashboard calculations, computed from real data only.

export type StageCount = { stage: Stage; count: number };
export type WeekCount = { weekStart: string; count: number };

export function countByStage(cards: { stage: Stage }[]): StageCount[] {
  return STAGES.map((stage) => ({ stage, count: cards.filter((c) => c.stage === stage).length }));
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Monday (UTC) of the week containing `date`. */
function weekStartOf(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const offset = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - offset);
  return d;
}

/** Applications per week for the last `weeks` weeks (oldest first), by application date. `today` is injected for testability. */
export function countByWeek(appliedDates: string[], weeks: number, today: Date): WeekCount[] {
  const currentWeek = weekStartOf(today);
  const buckets: WeekCount[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = new Date(currentWeek);
    start.setUTCDate(start.getUTCDate() - i * 7);
    buckets.push({ weekStart: toIsoDate(start), count: 0 });
  }

  for (const applied of appliedDates) {
    const date = new Date(`${applied}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) continue;
    const key = toIsoDate(weekStartOf(date));
    const bucket = buckets.find((b) => b.weekStart === key);
    if (bucket) bucket.count += 1;
  }
  return buckets;
}

export type GapAnalysisSummary = { jobCardId: string; createdAt: string; missing: { name: string }[] };
export type MissingSkillCount = { name: string; count: number };

/**
 * Skills missing most often across the user's jobs. Only the newest analysis per job counts, and a skill
 * counts once per job, so re-running an analysis does not inflate the numbers. Ties sort by name.
 */
export function topMissingSkills(analyses: GapAnalysisSummary[], limit: number): MissingSkillCount[] {
  const newestPerCard = new Map<string, GapAnalysisSummary>();
  for (const analysis of analyses) {
    const current = newestPerCard.get(analysis.jobCardId);
    if (!current || analysis.createdAt > current.createdAt) newestPerCard.set(analysis.jobCardId, analysis);
  }

  const counts = new Map<string, MissingSkillCount>();
  for (const analysis of newestPerCard.values()) {
    const seen = new Set<string>();
    for (const skill of analysis.missing) {
      const key = skillKey(skill.name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const entry = counts.get(key);
      if (entry) entry.count += 1;
      else counts.set(key, { name: skill.name, count: 1 });
    }
  }

  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}
