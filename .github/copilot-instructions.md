# JobScout repository instructions

Follow `AGENTS.md` as the entry point and read the relevant `.cursor/rules/*.mdc` files before making changes. These repository instructions summarize non-negotiable behavior; the detailed rule files are authoritative.

## Source of truth

- `AGENTS.md` defines scope, modules, stack, language, and collaboration behavior.
- `.cursor/rules/05-project-context.mdc`: JobScout domain context.
- `.cursor/rules/00-workflow.mdc`: clarification, planning, safe editing, and completion summaries.
- `.cursor/rules/10-react-typescript.mdc` and `12-ui-theme.mdc`: React/TypeScript and UI conventions.
- `.cursor/rules/15-nextjs-supabase.mdc`: Next.js, Supabase, auth, RLS, and Vercel conventions.
- `.cursor/rules/20-api-data.mdc`: API, validation, error, and database rules.
- `.cursor/rules/30-testing.mdc`: unit, integration, RLS, and frontend test requirements.
- `.cursor/rules/40-thesis-quality.mdc`: explainability, audit logs, evaluation, and hybrid AI quality.
- `.cursor/rules/50-security-privacy.mdc`: auth, secrets, PII, and CV privacy.
- `.cursor/rules/60-trust-flagging.mdc`: trust, weighted flags, anti-gaming, and moderation.
- `.cursor/rules/70-llm-integration.mdc`: Gemini provider abstraction, prompts, schemas, and fallback behavior.
- `.cursor/rules/80-kanban-pipeline.mdc`: jobs, Kanban, CV versions, and dashboard behavior.
- `.cursor/rules/90-docs-and-git.mdc`: documentation and Git conventions.
- `.cursor/rules/pi-mode.mdc` applies only to a task that explicitly says `pi mode` or mentions it with `@`.

## Workflow

- Restate a request briefly and identify the JobScout module it belongs to.
- For a small fix of 1–3 files, state the planned change in one sentence and proceed.
- Ask for approval before a new feature, architecture change, dependency, schema change, file deletion, migration edit, or change across more than three files.
- Do not invent unspecified requirements, formulas, thresholds, stage names, or scope. Ask one focused question when ambiguity is relevant.
- Read relevant files before editing. Keep diffs minimal. Never weaken tests or security controls.
- Never edit applied migrations, `.env*` files with real values, lockfiles, or generated files by hand.
- Do not commit, push, deploy, reset databases, or run destructive commands unless explicitly asked.

## Engineering rules

- All repo code, comments, tests, UI strings, logs, and docs are in English.
- Use strict TypeScript and no `any`, `@ts-ignore`, or unchecked `as` casts.
- Server Components are preferred; keep client components at the browser state leaves.
- Supabase calls use the correct browser, request-scoped server, or privileged server-only client. RLS is required on exposed user-data tables.
- Validate boundaries and external/LLM output. Never expose secrets or raw provider errors.
- Do not call Gemini in automated tests. Use fake providers and deterministic fixtures.
- Rule, LLM, community, and blacklist signals remain separate; final warning evidence must be explainable and provenance-aware.
- Preserve Kanban persistence, keyboard alternatives, loading/empty/error/success states, and accessible warning evidence.
- Never claim unmeasured metrics or fabricate evaluation data.

## Definition of done

- Finish by stating: what changed, why, how to test it, and assumptions or uncertainty.
- Map the work to JobScout module #1–#6, or say it is supporting infrastructure and ask whether to retain it.
- Run relevant type checks, lint, and tests. Report actual failures honestly.
- Conventional English commit conventions apply, but do not commit unless requested.
