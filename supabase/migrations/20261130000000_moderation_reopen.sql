-- Admin report history: reopen a reviewed flag (fix a wrong review, or reset a test).
-- Apply once in the Supabase SQL Editor, after the Phase 7 migration.

begin;

-- 'reopen' = the flag goes back to the review queue; logged like every other decision (NFR-6)
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.moderation_decisions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%action%release%'
  loop
    execute format('alter table public.moderation_decisions drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.moderation_decisions
  add constraint moderation_decisions_action_check check (action in ('release', 'reject', 'reopen', 'none'));

create index moderation_decisions_created_idx on public.moderation_decisions (created_at desc);

-- Sends a reviewed flag back to the queue: frozen (does not count) and not assessed, until an admin decides again.
-- Security invoker: RLS and the Phase 7 grants decide whether the caller may do this.
create or replace function public.reopen_flag(p_flag_id uuid, p_reason text)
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
  if char_length(v_reason) not between 1 and 500 then
    raise exception 'invalid reason' using errcode = '22023';
  end if;

  select * into v_flag from public.flags where id = p_flag_id for update;
  if not found then
    raise exception 'flag not found' using errcode = 'P0002';
  end if;
  if v_flag.status = 'frozen' and v_flag.accuracy is null then
    raise exception 'flag is already waiting for review' using errcode = '22023';
  end if;

  insert into public.moderation_decisions (admin_id, flag_id, action, accuracy_assessment, reason)
  values ((select auth.uid()), p_flag_id, 'reopen', 'unknown', v_reason)
  returning id into v_decision;

  update public.flags
  set status = 'frozen', low_quality = false, accuracy = null
  where id = p_flag_id;

  return query select v_decision, v_flag.reporter_id;
end;
$$;

revoke all on function public.reopen_flag(uuid, text) from public, anon;
grant execute on function public.reopen_flag(uuid, text) to authenticated;

commit;
