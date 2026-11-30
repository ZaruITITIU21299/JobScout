-- Phase 6: scam detection (module 4) — assessment progress and failure tracking.
-- Apply once in the Supabase SQL Editor (production project), after the Phase 5 migration.
--
-- Assessments are written only by server code with the secret key. Users keep read-only access through the
-- existing scam_assessments_select_tracked policy (postings on their own board).

begin;

alter table public.scam_assessments
  -- sum of severity points of the rule hits (the rule outcome is derived from it)
  add column rule_score     integer not null default 0 check (rule_score >= 0),
  -- why the LLM part failed, e.g. 'timeout', 'rate_limited', 'invalid_output' (shown in the UI)
  add column llm_error_code text check (char_length(llm_error_code) <= 50),
  -- null while the LLM part is still running; set when the verdict is final
  add column completed_at   timestamptz;

-- an invoked LLM either is still running (no status, not completed) or has a final status
alter table public.scam_assessments
  add constraint scam_assessments_llm_state
    check (llm_invoked or (llm_status is null and llm_result is null));

-- the view's column list was fixed when it was created, so recreate it to include the new columns
drop view public.latest_scam_assessments;
create view public.latest_scam_assessments
  with (security_invoker = true) as
select distinct on (job_posting_id) *
from public.scam_assessments
order by job_posting_id, created_at desc;

grant select on public.latest_scam_assessments to authenticated;

commit;
