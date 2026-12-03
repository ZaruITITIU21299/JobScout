import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AiCheckPanel } from "@/components/admin/AiCheckPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { canUseDevTools } from "@/lib/auth";
import { getSelectedLlmProvider } from "@/lib/llm/providerSettings";

export default function AiCheckPage() {
  return (
    <Suspense fallback={<Skeleton label="Loading" className="h-64" />}>
      <AiCheck />
    </Suspense>
  );
}

async function AiCheck() {
  if (!(await canUseDevTools())) notFound();
  const provider = await getSelectedLlmProvider();
  return (
    <>
      <PageHeader
        label="ADMIN.AI_CHECK"
        title="AI diagnostics"
        description="Switch among OpenRouter, Groq, and Gemini, then test the selected provider step by step."
      />
      <AiCheckPanel initialProvider={provider} />
    </>
  );
}
