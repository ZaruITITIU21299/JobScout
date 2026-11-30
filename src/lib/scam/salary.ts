// Finds monthly salary amounts in folded text (see fold.ts). Patterns are built with the RegExp constructor
// because they use lookbehind. Only amounts followed by a currency word are read, to skip phone numbers.

export type SalaryMention = { currency: "vnd" | "usd"; amount: number; start: number; end: number };

const NUMBER = String.raw`\d{1,3}(?:[.,]\d+)?`;
// "15 triệu", "15-25tr", "15 đến 25 triệu"
const MILLIONS = new RegExp(String.raw`(?<![\d.,])(${NUMBER})\s*(?:(?:-|–|~|den|toi)\s*(${NUMBER})\s*)?(?:trieu|tr)\b`, "gi");
// "20.000.000 VND", "20,000,000đ"
const FULL_VND = new RegExp(String.raw`(?<![\d.,])(\d{1,3}(?:[.,]\d{3}){2,})\s*(?:vnd|dong|d)\b`, "gi");
// "$1,200", "1200 USD", "1,200$"
const USD_PREFIX = new RegExp(String.raw`\$\s?(\d{1,3}(?:,\d{3})+|\d+)`, "g");
const USD_SUFFIX = new RegExp(String.raw`(?<![\d.,$])(\d{1,3}(?:,\d{3})+|\d+)\s*(?:usd\b|\$)`, "gi");

function decimal(value: string) {
  return Number.parseFloat(value.replace(",", "."));
}

function digitsOnly(value: string) {
  return Number.parseInt(value.replace(/[.,]/g, ""), 10);
}

export function findSalaryMentions(folded: string): SalaryMention[] {
  const mentions: SalaryMention[] = [];

  for (const m of folded.matchAll(MILLIONS)) {
    const high = Math.max(decimal(m[1]), m[2] ? decimal(m[2]) : 0);
    mentions.push({ currency: "vnd", amount: high * 1_000_000, start: m.index, end: m.index + m[0].length });
  }
  for (const m of folded.matchAll(FULL_VND)) {
    mentions.push({ currency: "vnd", amount: digitsOnly(m[1]), start: m.index, end: m.index + m[0].length });
  }
  for (const regex of [USD_PREFIX, USD_SUFFIX]) {
    for (const m of folded.matchAll(regex)) {
      mentions.push({ currency: "usd", amount: digitsOnly(m[1]), start: m.index, end: m.index + m[0].length });
    }
  }

  return mentions.sort((a, b) => a.start - b.start);
}
