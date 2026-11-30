"use client";

import { useActionState } from "react";
import { runAiCheck } from "@/app/(app)/admin/ai-check/actions";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import type { CheckStatus, DiagnosticReport } from "@/lib/llm/diagnose";

const STATUS_STYLE: Record<CheckStatus, string> = {
  pass: "text-success",
  warn: "text-caution",
  fail: "text-danger",
  skip: "text-muted",
};

export function AiCheckPanel() {
  const [report, run, pending] = useActionState<DiagnosticReport | null | undefined>(() => runAiCheck(), undefined);

  return (
    <Panel
      label="LLM.GEMINI"
      title="Gemini connection"
      actions={
        <form action={run}>
          <Button type="submit" disabled={pending}>
            {pending ? "Testing…" : "Run test"}
          </Button>
        </form>
      }
    >
      {report === undefined ? (
        <p className="text-sm text-muted">Sends up to two tiny requests to Gemini. Takes a few seconds.</p>
      ) : report === null ? (
        <Banner variant="danger">You are not allowed to run this test.</Banner>
      ) : (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-sm">
            <dt className="text-muted">Model</dt>
            <dd>{report.model ?? "(not set)"}</dd>
            <dt className="text-muted">Thinking level</dt>
            <dd>{report.thinkingLevel ?? "(model default)"}</dd>
            <dt className="text-muted">API key</dt>
            <dd>{report.keySuffix ? `…${report.keySuffix}` : "(not set)"}</dd>
          </dl>
          <ol className="flex flex-col gap-3">
            {report.steps.map((step) => (
              <li key={step.name} className="border border-border p-3">
                <p className="text-sm font-medium">
                  <span className={`font-mono uppercase ${STATUS_STYLE[step.status]}`}>[{step.status}]</span>{" "}
                  {step.name}
                </p>
                <p className="mt-1 break-words text-sm text-muted">{step.detail}</p>
                {step.hint ? <p className="mt-1 text-sm">→ {step.hint}</p> : null}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Panel>
  );
}
