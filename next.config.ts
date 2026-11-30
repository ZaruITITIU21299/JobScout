import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
    agentUpgrade: "security",
    // CV uploads go through a Server Action; the file limit itself is CV_MAX_BYTES (5 MB).
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  // Prompt files are read at runtime (src/lib/llm/prompts.ts), so they must ship with the server bundle.
  outputFileTracingIncludes: {
    "/**": ["./prompts/**/*"],
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
