/**
 * Accent- and case-insensitive copy of a text with exactly the same length, so a match index in the
 * folded text points at the same characters in the original (used to quote exact JD excerpts).
 * "Đóng phí" -> "dong phi". Characters that would change length are kept as they are.
 */
export function fold(text: string): string {
  let out = "";
  for (const char of text) {
    const folded = char
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");
    out += folded.length === char.length ? folded : char;
  }
  return out;
}

/**
 * Removes diacritics from a regex source (they only appear in its literal text). Case is left alone so
 * escapes like \D or \S keep their meaning; patterns are compiled with the "i" flag instead.
 */
export function foldPattern(source: string): string {
  return source.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d");
}
