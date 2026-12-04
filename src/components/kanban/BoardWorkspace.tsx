"use client";

import { useMemo, useState } from "react";
import { KanbanBoard } from "@/components/kanban/KanbanBoard";
import { controlClasses } from "@/components/ui/fieldStyles";
import { filterJobCards } from "@/lib/kanban/filter";
import type { JobCard } from "@/lib/types";

type BoardWorkspaceProps = { initialCards: JobCard[] };

export function BoardWorkspace({ initialCards }: BoardWorkspaceProps) {
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const matching = useMemo(() => filterJobCards(initialCards, query), [initialCards, query]);
  const visibleIds = useMemo(() => new Set(matching.map((card) => card.id)), [matching]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <label htmlFor="board-search" className="sr-only">
          Search by company or job title
        </label>
        <input
          id="board-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search company or position…"
          autoComplete="off"
          className={`${controlClasses} min-h-10 max-w-xl`}
        />
        {trimmed ? (
          <p className="mt-1.5 text-sm text-muted" role="status">
            {matching.length} of {initialCards.length} job{initialCards.length === 1 ? "" : "s"} shown
          </p>
        ) : null}
      </div>
      {trimmed && matching.length === 0 ? (
        <p className="text-sm text-muted">No jobs match &ldquo;{trimmed}&rdquo;.</p>
      ) : (
        <KanbanBoard initialCards={initialCards} visibleCardIds={trimmed ? visibleIds : null} filtering={trimmed.length > 0} />
      )}
    </div>
  );
}