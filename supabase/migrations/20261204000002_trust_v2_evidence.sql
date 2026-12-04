-- Trust v2: append evidence metadata to community flags.
-- Existing rows default to 0 evidence and no reasons.

begin;

alter table public.flags
  add column evidence_strength numeric(4,3) not null default 0
    check (evidence_strength between 0 and 1),
  add column evidence_reasons jsonb not null default '[]'::jsonb;

create index flags_evidence_strength_idx on public.flags (evidence_strength desc);

commit;
