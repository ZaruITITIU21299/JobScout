import { Banner } from "@/components/ui/Banner";
import { getRecommendation } from "@/lib/recommend/queries";
import { RECOMMENDATION_VERSION, type Advice } from "@/lib/recommend/recommendation";

const ADVICE: Record<Advice, { variant: "info" | "success" | "caution" | "danger"; title: string }> = {
  apply: { variant: "success", title: "Worth applying" },
  think_twice: { variant: "caution", title: "Think twice before applying" },
  not_recommended: { variant: "danger", title: "Not recommended" },
  not_enough_data: { variant: "info", title: "Not enough data for a recommendation yet" },
};

type RecommendationBannerProps = { jobPostingId: string; companyId: string | null };

/** One piece of advice per job from the scam check, community reports, job type and best CV (FR-3.10). */
export async function RecommendationBanner({ jobPostingId, companyId }: RecommendationBannerProps) {
  const result = await getRecommendation(jobPostingId, companyId);
  const { variant, title } = ADVICE[result.advice];

  return (
    <Banner variant={variant} title={title}>
      {result.reasons.length > 0 ? (
        <ul className="flex list-disc flex-col gap-1 pl-5">
          {result.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
      {result.missingData.length > 0 ? (
        <p className="mt-1 text-muted">Still unknown: {result.missingData.join(" ")}</p>
      ) : null}
      <p className="mt-2 text-xs text-muted">
        Advice from JobScout rules ({RECOMMENDATION_VERSION}), based on the checks below. It is a hint, not a
        guarantee; read the JD yourself.
      </p>
    </Banner>
  );
}
