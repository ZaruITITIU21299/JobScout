import { describe, expect, it } from "vitest";
import { createFakeLlmClient } from "@/lib/llm/fakeClient";
import { generateStructured, toProviderSchema } from "@/lib/llm/structured";
import { jdSkillExtractionSchema } from "@/lib/skills/schemas";

const VALID = JSON.stringify({ skills: [{ name: "React", category: "technical", required: true }], language: "en" });
const INVALID = JSON.stringify({ skills: [{ name: "React" }], language: "en" });

const noSleep = async () => {};
let clock = 0;
const now = () => (clock += 5);

function run(steps: Parameters<typeof createFakeLlmClient>[0], timeoutMs = 50) {
  const fake = createFakeLlmClient(steps);
  const result = generateStructured({
    client: fake.client,
    schema: jdSkillExtractionSchema,
    system: "system prompt",
    user: "<<<JOB_DESCRIPTION\nJD\nJOB_DESCRIPTION>>>",
    options: { timeoutMs, sleep: noSleep, now },
  });
  return { fake, result };
}

describe("generateStructured", () => {
  it("returns_validated_data_when_the_first_answer_is_valid", async () => {
    const { fake, result } = run([{ text: VALID }]);
    const outcome = await result;

    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.value.skills[0].name).toBe("React");
    expect(outcome.meta).toMatchObject({ retryCount: 0, schemaValid: true, inputTokens: 10, outputTokens: 5 });
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0].system).toBe("system prompt");
  });

  it("sends_the_json_schema_generated_from_the_zod_schema", async () => {
    const { fake, result } = run([{ text: VALID }]);
    await result;
    expect(fake.requests[0].jsonSchema).toEqual(toProviderSchema(jdSkillExtractionSchema));
    expect(fake.requests[0].jsonSchema).not.toHaveProperty("$schema");
  });

  it("repairs_once_when_the_answer_does_not_match_the_schema", async () => {
    const { fake, result } = run([{ text: INVALID }, { text: VALID }]);
    const outcome = await result;

    expect(outcome.ok).toBe(true);
    expect(outcome.meta.retryCount).toBe(1);
    expect(fake.requests[1].user).toContain("did not match the required JSON schema");
    expect(fake.requests[1].user).toContain(INVALID);
    expect(outcome.meta.inputTokens).toBe(20);
  });

  it("repairs_once_when_the_answer_is_not_json", async () => {
    const { result } = run([{ text: "Sure! Here are the skills: React" }, { text: VALID }]);
    expect((await result).ok).toBe(true);
  });

  it("fails_with_invalid_output_after_the_repair_attempt_also_fails", async () => {
    const { fake, result } = run([{ text: "not json" }, { text: INVALID }]);
    const outcome = await result;

    expect(outcome).toMatchObject({ ok: false, errorType: "invalid_output" });
    expect(outcome.meta.schemaValid).toBe(false);
    expect(fake.requests).toHaveLength(2);
  });

  it("retries_once_after_a_rate_limit_then_succeeds", async () => {
    const { result } = run([{ error: "rate_limited" }, { text: VALID }]);
    const outcome = await result;
    expect(outcome.ok).toBe(true);
    expect(outcome.meta.retryCount).toBe(1);
  });

  it("gives_up_after_one_retry_on_repeated_server_errors", async () => {
    const { fake, result } = run([{ error: "upstream" }, { error: "upstream" }]);
    const outcome = await result;
    expect(outcome).toMatchObject({ ok: false, errorType: "upstream" });
    expect(fake.requests).toHaveLength(2);
    expect(outcome.meta.schemaValid).toBeNull();
  });

  it("does_not_retry_a_rejected_request", async () => {
    const { fake, result } = run([{ error: "bad_request" }]);
    expect(await result).toMatchObject({ ok: false, errorType: "bad_request" });
    expect(fake.requests).toHaveLength(1);
  });

  it("marks_a_call_that_never_answers_as_timeout_without_retrying", async () => {
    const { fake, result } = run([{ hang: true }], 10);
    expect(await result).toMatchObject({ ok: false, errorType: "timeout" });
    expect(fake.requests).toHaveLength(1);
  });

  it("drops_unknown_fields_instead_of_storing_them", async () => {
    const withExtra = JSON.stringify({
      skills: [{ name: "SQL", category: "technical", required: false, confidence: 0.9 }],
      language: "vi",
      note: "extra",
    });
    const outcome = await run([{ text: withExtra }]).result;
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.value).toEqual({ skills: [{ name: "SQL", category: "technical", required: false }], language: "vi" });
    }
  });
});
