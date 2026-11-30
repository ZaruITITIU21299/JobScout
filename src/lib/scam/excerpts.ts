import { fold } from "@/lib/scam/fold";

function comparable(text: string) {
  return fold(text.normalize("NFC")).replace(/\s+/g, " ").trim();
}

/**
 * True if an LLM-quoted excerpt really appears in the JD (ignoring case, accents and spacing).
 * Unverified quotes are never shown as evidence (40-thesis-quality.mdc, section 2).
 */
export function excerptAppearsIn(jdText: string, excerpt: string): boolean {
  const needle = comparable(excerpt.replace(/^["'“”…. ]+|["'“”…. ]+$/g, ""));
  return needle.length > 0 && comparable(jdText).includes(needle);
}
