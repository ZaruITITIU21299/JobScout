import { describe, expect, it } from "vitest";
import { RECOMMEND_MIN_REQUIRED_COVERAGE } from "@/lib/config";
import { recommend, type RecommendationInput } from "@/lib/recommend/recommendation";

const clean: RecommendationInput = {
  scam: { status: "done", verdict: "genuine", blacklisted: false, labels: [] },
  communityWarning: false,
  jobType: "software_development",
  jdSkillsReady: true,
  bestCv: { label: "Frontend CV (v2)", requiredMatched: 6, requiredTotal: 8, coverage: 0.75 },
};

describe("recommend", () => {
  it("advises_applying_when_every_signal_is_fine", () => {
    const result = recommend(clean);
    expect(result.advice).toBe("apply");
    expect(result.reasons).toContain("Your best CV (Frontend CV (v2)) covers 6 of 8 required skills.");
  });

  it("does_not_recommend_a_scam_verdict_whatever_the_cv_fit", () => {
    const result = recommend({
      ...clean,
      scam: { status: "done", verdict: "scam", blacklisted: false, labels: ["Possible upfront fee"] },
    });
    expect(result.advice).toBe("not_recommended");
    expect(result.reasons).toContain("Possible upfront fee");
  });

  it("does_not_recommend_a_blacklisted_job", () => {
    const result = recommend({ ...clean, scam: { status: "done", verdict: "misleading", blacklisted: true, labels: [] } });
    expect(result.advice).toBe("not_recommended");
  });

  it("asks_to_think_twice_about_a_sales_job_behind_an_it_title", () => {
    const result = recommend({ ...clean, jobType: "sales_telesales" });
    expect(result.advice).toBe("think_twice");
    expect(result.reasons[0]).toMatch(/sales \/ telesales work, not an IT role/);
  });

  it("asks_to_think_twice_about_mixed_duties", () => {
    expect(recommend({ ...clean, jobType: "mixed" }).advice).toBe("think_twice");
  });

  it("asks_to_think_twice_about_a_misleading_jd_or_community_reports", () => {
    expect(
      recommend({ ...clean, scam: { status: "done", verdict: "misleading", blacklisted: false, labels: [] } }).advice,
    ).toBe("think_twice");
    expect(recommend({ ...clean, communityWarning: true }).advice).toBe("think_twice");
  });

  it("asks_to_think_twice_below_the_coverage_threshold_only", () => {
    const below = RECOMMEND_MIN_REQUIRED_COVERAGE - 0.01;
    const result = recommend({ ...clean, bestCv: { label: "CV (v1)", requiredMatched: 1, requiredTotal: 4, coverage: below } });
    expect(result.advice).toBe("think_twice");
    expect(
      recommend({
        ...clean,
        bestCv: { label: "CV (v1)", requiredMatched: 2, requiredTotal: 4, coverage: RECOMMEND_MIN_REQUIRED_COVERAGE },
      }).advice,
    ).toBe("apply");
  });

  it("lists_every_concern_together", () => {
    const result = recommend({ ...clean, jobType: "customer_service", communityWarning: true });
    expect(result.reasons).toHaveLength(2);
  });

  it("says_what_is_missing_instead_of_advising_to_apply", () => {
    const result = recommend({ ...clean, scam: { status: "pending" }, jobType: null, bestCv: null });
    expect(result.advice).toBe("not_enough_data");
    expect(result.missingData).toEqual([
      "The scam check is still running.",
      "The job type is unknown: update the JD analysis.",
      "No CV with extracted skills to compare.",
    ]);
  });

  it("treats_an_undecided_scam_check_as_missing_data", () => {
    const result = recommend({ ...clean, scam: { status: "done", verdict: "unknown", blacklisted: false, labels: [] } });
    expect(result.advice).toBe("not_enough_data");
  });

  it("still_raises_a_known_concern_while_other_data_is_missing", () => {
    const result = recommend({ ...clean, jobType: "sales_telesales", scam: { status: "none" } });
    expect(result.advice).toBe("think_twice");
    expect(result.missingData).toEqual(["The scam check has not run yet."]);
  });
});
