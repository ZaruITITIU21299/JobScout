-- Admin-controlled LLM provider selection.
-- OpenRouter is the default; Gemini remains available as an existing provider.

begin;

create table public.app_settings (
  id integer primary key default 1 check (id = 1),
  llm_provider text not null default 'openrouter'
    check (llm_provider in ('openrouter', 'gemini')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.app_settings enable row level security;

insert into public.app_settings (id, llm_provider)
values (1, 'openrouter')
on conflict (id) do nothing;

create trigger app_settings_set_updated_at
before update on public.app_settings
for each row execute function private.set_updated_at();

create policy app_settings_select_admin
on public.app_settings for select to authenticated
using ((select public.is_admin()));

create policy app_settings_update_admin
on public.app_settings for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

revoke all on public.app_settings from anon, authenticated;
grant select, update (llm_provider, updated_by) on public.app_settings to authenticated;

commit;
