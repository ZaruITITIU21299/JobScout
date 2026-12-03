-- Add Groq to the admin-controlled LLM provider setting.

begin;

alter table public.app_settings
  drop constraint app_settings_llm_provider_check;

alter table public.app_settings
  add constraint app_settings_llm_provider_check
  check (llm_provider in ('openrouter', 'groq', 'gemini'));

commit;
