-- Phase 5: AI features (module 3) — CV extraction tracking, skill-gap read access, indexes.
-- Apply once in the Supabase SQL Editor (production project), after the Phase 4 migration.
--
-- AI results (jd_skill_extractions, resume_versions.skills, skill_gap_analyses, llm_call_logs) are written
-- only by server code with the secret key. Users get read access to their own rows and no write grants,
-- so they cannot submit fake skills or analyses.

begin;

-- ---------------------------------------------------------
-- 1. resume_versions: when extraction started (detects stuck "pending") and why it failed (shown in the UI)
-- ---------------------------------------------------------
alter table public.resume_versions
  add column extraction_started_at timestamptz,
  add column extraction_error      text check (char_length(extraction_error) <= 50);

-- users can read the new columns through the existing table-level select grant;
-- the insert grant is column-specific, so they cannot write them

-- ---------------------------------------------------------
-- 2. skill_gap_analyses: owners can read their own results
-- ---------------------------------------------------------
grant select on public.skill_gap_analyses to authenticated;

create policy skill_gap_analyses_select_own on public.skill_gap_analyses
  for select to authenticated using ((select auth.uid()) = user_id);

create index skill_gap_analyses_card_created_idx on public.skill_gap_analyses (job_card_id, created_at desc);
create index skill_gap_analyses_user_created_idx on public.skill_gap_analyses (user_id, created_at desc);
create index skill_gap_analyses_version_idx on public.skill_gap_analyses (resume_version_id);
create index skill_gap_analyses_extraction_idx on public.skill_gap_analyses (jd_skill_extraction_id);

-- ---------------------------------------------------------
-- 3. jd_skill_extractions: newest result per posting (job card page)
-- ---------------------------------------------------------
create index jd_skill_extractions_posting_created_idx
  on public.jd_skill_extractions (job_posting_id, created_at desc);

commit;
