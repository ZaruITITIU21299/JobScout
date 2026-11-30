import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AiCheckPanel } from "@/components/admin/AiCheckPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { canUseDevTools } from "@/lib/auth";

export default function AiCheckPage() {
  return (
    <Suspense fallback={<Skeleton label="Loading" className="h-64" />}>
      <AiCheck />
    </Suspense>
  );
}

async function AiCheck() {
  if (!(await canUseDevTools())) notFound();
  return (
    <>
      <PageHeader
        label="ADMIN.AI_CHECK"
        title="AI diagnostics"
        description="Tests the Gemini API key, model and settings step by step and explains the first failure."
      />
      <AiCheckPanel />
    </>
  );
}
