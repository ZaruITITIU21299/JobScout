import { z } from "zod";

// LLM scam analysis contract (70-llm-integration.mdc). Used to validate the answer and to build the
// JSON Schema sent to the provider. The LLM sees only the JD, never the rule hits (independent signal).

export const scamAnalysisSchema = z.object({
  deceptive_probability: z.number().min(0).max(1),
  mlm_probability: z.number().min(0).max(1),
  reasons: z
    .array(
      z.object({
        summary: z.string().min(1).max(300),
        excerpt: z.string().max(400),
      }),
    )
    .max(5),
});

export type ScamAnalysis = z.infer<typeof scamAnalysisSchema>;
