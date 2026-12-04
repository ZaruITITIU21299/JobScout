import type { JobCard } from "@/lib/types";

/** Case-insensitive match on company name or job title; empty query returns every card. */
export function filterJobCards(cards: JobCard[], query: string): JobCard[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return cards;
  return cards.filter(
    (card) =>
      card.companyName.toLowerCase().includes(needle) || card.position.toLowerCase().includes(needle),
  );
}