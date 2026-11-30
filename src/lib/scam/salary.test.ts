import { describe, expect, it } from "vitest";
import { fold } from "@/lib/scam/fold";
import { findSalaryMentions } from "@/lib/scam/salary";

const amounts = (text: string) => findSalaryMentions(fold(text)).map((m) => [m.currency, m.amount]);

describe("findSalaryMentions", () => {
  it("reads_millions_and_takes_the_top_of_a_range", () => {
    expect(amounts("Lương 15 - 25 triệu")).toEqual([["vnd", 25_000_000]]);
    expect(amounts("upto 50tr")).toEqual([["vnd", 50_000_000]]);
    expect(amounts("từ 12 đến 18 triệu")).toEqual([["vnd", 18_000_000]]);
  });

  it("reads_decimal_millions", () => {
    expect(amounts("1,5 triệu/tuần")).toEqual([["vnd", 1_500_000]]);
  });

  it("reads_full_vnd_amounts_with_a_currency_word", () => {
    expect(amounts("20.000.000 VNĐ")).toEqual([["vnd", 20_000_000]]);
    expect(amounts("15,000,000đ")).toEqual([["vnd", 15_000_000]]);
  });

  it("ignores_phone_numbers", () => {
    expect(amounts("Liên hệ 0901.234.567 để biết thêm")).toEqual([]);
  });

  it("reads_usd_amounts", () => {
    expect(amounts("Salary $1,200 - $2,000")).toEqual([
      ["usd", 1200],
      ["usd", 2000],
    ]);
    expect(amounts("1500 USD/month")).toEqual([["usd", 1500]]);
  });
});
