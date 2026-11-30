"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { EXTRACTION_STALE_MS } from "@/lib/config";

const INTERVAL_MS = 3_000;

/** Re-renders the page's server data while an analysis is pending; stops once it is considered stuck. */
export function AutoRefresh() {
  const router = useRouter();

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > EXTRACTION_STALE_MS) clearInterval(timer);
      else router.refresh();
    }, INTERVAL_MS);
    return () => clearInterval(timer);
  }, [router]);

  return null;
}
