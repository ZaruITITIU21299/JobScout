"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import type { ActionResult } from "@/lib/types";

type ServerActionButtonProps = {
  label: string;
  pendingLabel: string;
  /** A server action already bound to its arguments. */
  action: () => Promise<ActionResult<string>>;
};

/** Runs one server action and reports its result in a live region. */
export function ServerActionButton({ label, pendingLabel, action }: ServerActionButtonProps) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult<string> | null>(null);

  return (
    <div className="flex flex-col items-start gap-2">
      <Button size="sm" disabled={pending} onClick={() => startTransition(async () => setResult(await action()))}>
        {pending ? pendingLabel : label}
      </Button>
      <p aria-live="polite" className={`text-sm ${result?.error ? "text-danger" : "text-muted"}`}>
        {result?.error?.message ?? result?.data ?? ""}
      </p>
    </div>
  );
}
