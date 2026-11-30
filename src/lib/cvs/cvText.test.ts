import { describe, expect, it } from "vitest";
import { prepareCvText } from "@/lib/cvs/cvText";

describe("prepareCvText", () => {
  it("collapses_layout_whitespace", () => {
    const result = prepareCvText("Name\r\n\r\n\r\n\r\nSkills:\t React ,   SQL  \n\n");
    expect(result.text).toBe("Name\n\nSkills: React , SQL");
    expect(result.truncated).toBe(false);
  });

  it("truncates_long_text_and_reports_it", () => {
    const result = prepareCvText("a".repeat(50), 20);
    expect(result).toEqual({ text: "a".repeat(20), truncated: true, originalLength: 50 });
  });

  it("returns_empty_text_for_a_file_without_a_text_layer", () => {
    expect(prepareCvText(" \n \n ").text).toBe("");
  });
});
