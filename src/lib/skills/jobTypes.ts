import type { JobType } from "@/lib/skills/schemas";

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  software_development: "Software development",
  data_ai: "Data / AI",
  qa_testing: "QA / testing",
  it_support_infra: "IT support / infrastructure",
  design: "Design",
  product_project: "Product / project",
  sales_telesales: "Sales / telesales",
  customer_service: "Customer service",
  marketing: "Marketing",
  other_non_it: "Other (non-IT)",
  mixed: "Mixed IT and non-IT",
};

/** JobScout users are IT students (approved 2026-12-01): these types are outside what they look for. */
export const NON_IT_JOB_TYPES: ReadonlySet<JobType> = new Set([
  "sales_telesales",
  "customer_service",
  "marketing",
  "other_non_it",
]);
