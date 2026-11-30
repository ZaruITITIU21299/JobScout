import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { CV_TEXT_MAX_CHARS } from "@/lib/config";

export type PreparedCvText = { text: string; truncated: boolean; originalLength: number };

/** Collapses layout whitespace and caps the length sent to the LLM (truncation is reported, not hidden). */
export function prepareCvText(raw: string, maxChars = CV_TEXT_MAX_CHARS): PreparedCvText {
  const text = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: text.slice(0, maxChars), truncated: text.length > maxChars, originalLength: text.length };
}

/** Plain text of a CV file. Scanned PDFs without a text layer return an empty string. */
export async function extractCvText(bytes: ArrayBuffer, kind: "pdf" | "docx"): Promise<string> {
  if (kind === "pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return value;
}
