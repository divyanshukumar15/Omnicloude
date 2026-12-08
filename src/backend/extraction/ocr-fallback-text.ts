/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Separator between a page's original text layer and text appended by the OCR fallback. */
export const OCR_FALLBACK_PAGE_MARKER = '[OCR_FALLBACK_TEXT]';

/**
 * Returns only the original text layer of a stored page, dropping any appended OCR fallback block.
 * Use this anywhere page text feeds search, indexing or similarity, so OCR text never duplicates
 * or contradicts the original. Evidence verification keeps the full text.
 */
export function stripOcrFallbackText(text: string): string {
  const idx = text.indexOf(`\n\n${OCR_FALLBACK_PAGE_MARKER}\n`);
  return idx >= 0 ? text.slice(0, idx) : text;
}
