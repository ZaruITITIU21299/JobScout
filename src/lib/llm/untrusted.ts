/**
 * Wraps untrusted text (JD or CV) in the markers the prompt files describe. Marker-like sequences
 * inside the text are removed first, so the text cannot close the block and pose as instructions.
 */
export function wrapUntrusted(label: "JOB_DESCRIPTION" | "CV_TEXT", text: string): string {
  const safe = text.replace(/<<<|>>>/g, "");
  return `<<<${label}\n${safe}\n${label}>>>`;
}
