import "server-only";
import { getCommunitySignals } from "@/lib/community/signals";
import { recommend, type Recommendation } from "@/lib/recommend/recommendation";
import { getScamState } from "@/lib/scam/queries";
import { rankCvVersions, requiredCoverage, type CvRank } from "@/lib/skills/cvRanking";
import { getJdSkillState, listCvCandidates } from "@/lib/skills/queries";

export type CvRankingView = { status: "jd_not_ready" } | { status: "ready"; ranks: CvRank[] };

/** The user's CV versions ranked for this posting, from stored skills only. */
export async function getCvRanking(jobPostingId: string): Promise<CvRankingView> {
  const [jd, candidates] = await Promise.all([getJdSkillState(jobPostingId), listCvCandidates()]);
  if (jd.status !== "succeeded") return { status: "jd_not_ready" };
  return { status: "ready", ranks: rankCvVersions(jd.skills, candidates) };
}

/** Advice for one of the user's job cards; ids must come from the user's own card. */
export async function getRecommendation(jobPostingId: string, companyId: string | null): Promise<Recommendation> {
  const [scam, community, jd, ranking] = await Promise.all([
    getScamState(jobPostingId),
    getCommunitySignals(jobPostingId, companyId),
    getJdSkillState(jobPostingId),
    getCvRanking(jobPostingId),
  ]);

  const best = ranking.status === "ready" ? (ranking.ranks[0] ?? null) : null;
  return recommend({
    scam:
      scam.status === "done"
        ? {
            status: "done",
            verdict: scam.verdict,
            blacklisted: scam.evidence.some((e) => e.source === "blacklist"),
            labels: scam.labels,
          }
        : { status: scam.status },
    communityWarning: community.posting.warning || (community.company?.warning ?? false),
    jobType: jd.status === "succeeded" ? jd.jobType : null,
    jdSkillsReady: jd.status === "succeeded",
    bestCv: best
      ? {
          label: best.label,
          requiredMatched: best.requiredMatched,
          requiredTotal: best.requiredTotal,
          coverage: requiredCoverage(best),
        }
      : null,
  });
}
