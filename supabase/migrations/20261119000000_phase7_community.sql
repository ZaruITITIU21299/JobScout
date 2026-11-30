-- Phase 7: community flagging, Trust Score, anomaly review, blacklist management (modules 1 and 5).
-- Apply once in the Supabase SQL Editor, after the Phase 6 migration.
--
-- Write paths:
--   * flags, trust scores, anomaly events: server code with the secret key (users cannot insert flags directly,
--     so rate limiting and anomaly detection cannot be skipped);
--   * admin decisions and the blacklist: the admin's own session, checked by RLS (FR-6.4).

begin;

-- =========================================================
-- 1. Admin check used by policies and functions
-- =========================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles where user_id = (select auth.uid()) and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- =========================================================
-- 2. Schema additions
-- =========================================================

-- H1/H2 can fire on company flags too; H3 events have no target.
alter table public.anomaly_events
  add column company_id uuid references public.companies (id) on delete set null,
  add column resolution text check (resolution in ('confirmed', 'false_alarm')),
  add constraint anomaly_events_single_target check (job_posting_id is null or company_id is null),
  add constraint anomaly_events_resolution_state check ((resolved_at is null) = (resolution is null));

create index anomaly_events_open_idx on public.anomaly_events (heuristic, job_posting_id, company_id)
  where resolved_at is null;
create index trust_score_events_user_idx on public.trust_score_events (user_id, created_at desc);

-- at most one active blacklist entry per target
create unique index blacklist_entries_active_company_uidx on public.blacklist_entries (company_id)
  where removed_at is null and entry_type = 'company';
create unique index blacklist_entries_active_posting_uidx on public.blacklist_entries (job_posting_id)
  where removed_at is null and entry_type = 'job_posting';
create unique index blacklist_entries_active_domain_uidx on public.blacklist_entries (domain)
  where removed_at is null and entry_type = 'domain';

create trigger flags_set_updated_at before update on public.flags
  for each row execute function private.set_updated_at();

-- =========================================================
-- 3. Privileges
-- =========================================================

grant select on public.flags to authenticated;
grant update (status, low_quality, accuracy) on public.flags to authenticated;
grant select, insert on public.moderation_decisions to authenticated;
grant select on public.anomaly_events to authenticated;
grant update (resolved_at, resolved_by, resolution) on public.anomaly_events to authenticated;
grant select on public.anomaly_event_flags to authenticated;
grant select on public.anomaly_event_users to authenticated;
grant select on public.blacklist_entries to authenticated;
grant insert (entry_type, company_id, job_posting_id, domain, reason, added_by) on public.blacklist_entries to authenticated;
grant update (reason, removed_at, removed_by) on public.blacklist_entries to authenticated;
grant select on public.trust_scores to authenticated;
grant select on public.trust_score_events to authenticated;

-- =========================================================
-- 4. RLS policies
-- =========================================================

-- users see only their own flags; reporter identity is visible only to admins (FR-5.9)
create policy flags_select_own on public.flags
  for select to authenticated using ((select auth.uid()) = reporter_id);
create policy flags_select_admin on public.flags
  for select to authenticated using ((select public.is_admin()));
create policy flags_update_admin on public.flags
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy moderation_decisions_select_admin on public.moderation_decisions
  for select to authenticated using ((select public.is_admin()));
create policy moderation_decisions_insert_admin on public.moderation_decisions
  for insert to authenticated
  with check ((select public.is_admin()) and admin_id = (select auth.uid()));

create policy anomaly_events_select_admin on public.anomaly_events
  for select to authenticated using ((select public.is_admin()));
create policy anomaly_events_update_admin on public.anomaly_events
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy anomaly_event_flags_select_admin on public.anomaly_event_flags
  for select to authenticated using ((select public.is_admin()));
create policy anomaly_event_users_select_admin on public.anomaly_event_users
  for select to authenticated using ((select public.is_admin()));

create policy blacklist_entries_select_admin on public.blacklist_entries
  for select to authenticated using ((select public.is_admin()));
create policy blacklist_entries_insert_admin on public.blacklist_entries
  for insert to authenticated
  with check ((select public.is_admin()) and added_by = (select auth.uid()));
create policy blacklist_entries_update_admin on public.blacklist_entries
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy trust_scores_select_own on public.trust_scores
  for select to authenticated using ((select auth.uid()) = user_id);
create policy trust_scores_select_admin on public.trust_scores
  for select to authenticated using ((select public.is_admin()));
create policy trust_score_events_select_own on public.trust_score_events
  for select to authenticated using ((select auth.uid()) = user_id);
create policy trust_score_events_select_admin on public.trust_score_events
  for select to authenticated using ((select public.is_admin()));

create policy user_stats_select_admin on public.user_stats
  for select to authenticated using ((select public.is_admin()));

-- the review queue shows the flagged posting; admins still cannot read job cards or CVs
create policy job_postings_select_admin on public.job_postings
  for select to authenticated using ((select public.is_admin()));

-- =========================================================
-- 5. Functions
-- =========================================================

-- Counts a sign-in (Activity_Score). Server only: users must not be able to inflate their own counter.
create or replace function public.record_login(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.user_stats
  set login_count = login_count + 1, last_login_at = now()
  where user_id = p_user_id;
$$;

revoke all on function public.record_login(uuid) from public, anon, authenticated;
grant execute on function public.record_login(uuid) to service_role;

-- One admin decision on one flag: decision row and flag change in one transaction (FR-5.8, FR-1.8).
-- Security invoker: RLS and the grants above decide whether the caller may do this.
create or replace function public.moderate_flag(
  p_flag_id  uuid,
  p_action   text,
  p_accuracy text,
  p_reason   text
)
returns table (decision_id uuid, reporter_id uuid)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_reason   text := btrim(coalesce(p_reason, ''));
  v_flag     public.flags%rowtype;
  v_decision uuid;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_action not in ('release', 'reject', 'none') or p_accuracy not in ('correct', 'incorrect', 'unknown') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 1 and 500 then
    raise exception 'invalid reason' using errcode = '22023';
  end if;

  select * into v_flag from public.flags where id = p_flag_id for update;
  if not found then
    raise exception 'flag not found' using errcode = 'P0002';
  end if;
  if p_action = 'release' and v_flag.status <> 'frozen' and not v_flag.low_quality then
    raise exception 'flag is not held back' using errcode = '22023';
  end if;
  if p_action = 'reject' and v_flag.status = 'rejected' then
    raise exception 'flag is already rejected' using errcode = '22023';
  end if;

  -- the table constraint rejects action 'none' together with accuracy 'unknown'
  insert into public.moderation_decisions (admin_id, flag_id, action, accuracy_assessment, reason)
  values ((select auth.uid()), p_flag_id, p_action, p_accuracy, v_reason)
  returning id into v_decision;

  update public.flags
  set status = case p_action when 'release' then 'active' when 'reject' then 'rejected' else status end,
      low_quality = case when p_action = 'release' then false else low_quality end,
      accuracy = case when p_accuracy = 'unknown' then accuracy else p_accuracy end
  where id = p_flag_id;

  return query select v_decision, v_flag.reporter_id;
end;
$$;

revoke all on function public.moderate_flag(uuid, text, text, text) from public, anon;
grant execute on function public.moderate_flag(uuid, text, text, text) to authenticated;

-- Closes an anomaly event. A false alarm releases the flags it held back (unless another open event still
-- holds them) and lifts its penalties; a confirmed event rejects those flags as incorrect.
-- Returns the users whose Trust Score must be recomputed (reporters and watchlisted accounts).
create or replace function public.resolve_anomaly_event(
  p_event_id   uuid,
  p_resolution text,
  p_reason     text
)
returns setof uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_admin  uuid := (select auth.uid());
  v_event  public.anomaly_events%rowtype;
  v_flag   record;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_resolution not in ('confirmed', 'false_alarm') then
    raise exception 'invalid resolution' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 1 and 500 then
    raise exception 'invalid reason' using errcode = '22023';
  end if;

  select * into v_event from public.anomaly_events where id = p_event_id for update;
  if not found then
    raise exception 'event not found' using errcode = 'P0002';
  end if;
  if v_event.resolved_at is not null then
    raise exception 'event already resolved' using errcode = '22023';
  end if;

  update public.anomaly_events
  set resolved_at = now(), resolved_by = v_admin, resolution = p_resolution
  where id = p_event_id;

  for v_flag in
    select f.id, f.reporter_id
    from public.anomaly_event_flags ef
    join public.flags f on f.id = ef.flag_id
    where ef.anomaly_event_id = p_event_id
      and f.status <> 'rejected'
      and (f.status = 'frozen' or f.low_quality)
    for update of f
  loop
    if p_resolution = 'false_alarm' then
      continue when exists (
        select 1
        from public.anomaly_event_flags other
        join public.anomaly_events e on e.id = other.anomaly_event_id
        where other.flag_id = v_flag.id and e.id <> p_event_id and e.resolved_at is null
      );
      insert into public.moderation_decisions (admin_id, flag_id, action, accuracy_assessment, reason)
      values (v_admin, v_flag.id, 'release', 'unknown', v_reason);
      update public.flags set status = 'active', low_quality = false where id = v_flag.id;
    else
      insert into public.moderation_decisions (admin_id, flag_id, action, accuracy_assessment, reason)
      values (v_admin, v_flag.id, 'reject', 'incorrect', v_reason);
      update public.flags set status = 'rejected', accuracy = 'incorrect' where id = v_flag.id;
    end if;
    if v_flag.reporter_id is not null then
      return next v_flag.reporter_id;
    end if;
  end loop;

  return query select u.user_id from public.anomaly_event_users u where u.anomaly_event_id = p_event_id;
end;
$$;

revoke all on function public.resolve_anomaly_event(uuid, text, text) from public, anon;
grant execute on function public.resolve_anomaly_event(uuid, text, text) to authenticated;

commit;
