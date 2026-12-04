import { describe, expect, it } from "vitest";
import { filterJobCards } from "@/lib/kanban/filter";
import type { JobCard } from "@/lib/types";

const card = (companyName: string, position: string): JobCard => ({
  id: companyName,
  companyName,
  position,
  appliedAt: "2026-01-01",
  stage: "saved",
  sortOrder: 0,
});

describe("filterJobCards", () => {
  const cards = [card("FPT", "Backend intern"), card("VNG", "React developer")];

  it("returns_every_card_for_an_empty_query", () => {
    expect(filterJobCards(cards, "")).toEqual(cards);
    expect(filterJobCards(cards, "   ")).toEqual(cards);
  });

  it("matches_company_name_or_position", () => {
    expect(filterJobCards(cards, "fpt")).toHaveLength(1);
    expect(filterJobCards(cards, "react")).toHaveLength(1);
    expect(filterJobCards(cards, "intern")).toHaveLength(1);
  });
});