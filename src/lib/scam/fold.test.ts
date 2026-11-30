import { describe, expect, it } from "vitest";
import { fold, foldPattern } from "@/lib/scam/fold";

describe("fold", () => {
  it("removes_vietnamese_accents_and_lowercases", () => {
    expect(fold("Đóng PHÍ đào tạo")).toBe("dong phi dao tao");
  });

  it("keeps_the_same_length_so_match_positions_line_up", () => {
    const text = "Thu nhập khủng 🚀 cho ứng viên";
    expect(fold(text)).toHaveLength(text.length);
    expect(fold(text).indexOf("ung vien")).toBe(text.indexOf("ứng viên"));
  });

  it("handles_decomposed_input_after_nfc_normalization", () => {
    const decomposed = "phí".normalize("NFD");
    expect(fold(decomposed.normalize("NFC"))).toBe("phi");
  });
});

describe("foldPattern", () => {
  it("removes_accents_without_changing_regex_escapes", () => {
    expect(foldPattern("\\bđóng (phí|tiền)\\b\\D\\S")).toBe("\\bdong (phi|tien)\\b\\D\\S");
  });
});
