/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * "Kruti Dev" (and the closely related DevLys/Chanakya layouts) legacy Hindi encoding -> Unicode Devanagari.
 *
 * A large share of Bihar/Jharkhand official notices is typeset in a legacy 8-bit Hindi font. The PDF text
 * layer then reads like "fcgkj fo/kku lHkk" instead of "बिहार विधान सभा": the glyphs are ASCII byte codes,
 * not Devanagari code points. Every downstream step (field extraction, dates, gate evidence snippets) sees
 * garbage, so the document is rejected at the publishing stage even though it is perfectly readable.
 *
 * This module is the TEXT_EXTRACTION leg of the fix: page text that carries the legacy encoding is
 * transliterated to Unicode before search text, tables, evidence and field extraction see it.
 *
 * The pair table below is the standard Kruti Dev 010 keyboard layout (the mapping published by the
 * Government of India font-conversion tools and reproduced by open-source converters). The algorithm
 * reproduces the layout's structural rules:
 *   - "f"/"fa" (ि / िं) are prefix glyphs and must be moved AFTER the consonant they belong to,
 *   - "Z" (reph) is a trailing glyph and must be moved BEFORE the syllable it modifies,
 *   - the chhoti-ee matra is moved across a half consonant ("ि्" -> "्" + consonant + "ि").
 */

/** Ordered [legacy, unicode] pairs. Longest sequences come first; the order is load-bearing. */
export const KRUTI_DEV_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["ñ", "॰"],
  ["Q+Z", "QZ+"],
  ["sas", "sa"],
  ["aa", "a"],
  [")Z", "र्द्ध"],
  ["ZZ", "Z"],
  ["‘", "\\\""],
  ["’", "\\\""],
  ["“", "'"],
  ["”", "'"],
  ["å", "०"],
  ["ƒ", "१"],
  ["„", "२"],
  ["…", "३"],
  ["†", "४"],
  ["‡", "५"],
  ["ˆ", "६"],
  ["‰", "७"],
  ["Š", "८"],
  ["‹", "९"],
  ["¶+", "फ़्"],
  ["d+", "क़"],
  ["[+k", "ख़"],
  ["[+", "ख़्"],
  ["x+", "ग़"],
  ["T+", "ज़्"],
  ["t+", "ज़"],
  ["M+", "ड़"],
  ["<+", "ढ़"],
  ["Q+", "फ़"],
  [";+", "य़"],
  ["j+", "ऱ"],
  ["u+", "ऩ"],
  ["Ùk", "त्त"],
  ["Ù", "त्त्"],
  ["ä", "क्त"],
  ["–", "दृ"],
  ["—", "कृ"],
  ["é", "न्न"],
  ["™", "न्न्"],
  ["=kk", "=k"],
  ["f=k", "f="],
  ["à", "ह्न"],
  ["á", "ह्य"],
  ["â", "हृ"],
  ["ã", "ह्म"],
  ["ºz", "ह्र"],
  ["º", "ह्"],
  ["í", "द्द"],
  ["{k", "क्ष"],
  ["{", "क्ष्"],
  ["=", "त्र"],
  ["«", "त्र्"],
  ["Nî", "छ्य"],
  ["Vî", "ट्य"],
  ["Bî", "ठ्य"],
  ["Mî", "ड्य"],
  ["<î", "ढ्य"],
  ["|", "द्य"],
  ["K", "ज्ञ"],
  ["}", "द्व"],
  ["J", "श्र"],
  ["Vª", "ट्र"],
  ["Mª", "ड्र"],
  ["<ªª", "ढ्र"],
  ["Nª", "छ्र"],
  ["Ø", "क्र"],
  ["Ý", "फ्र"],
  ["nzZ", "र्द्र"],
  ["æ", "द्र"],
  ["ç", "प्र"],
  ["Á", "प्र"],
  ["xz", "ग्र"],
  ["#", "रु"],
  [":", "रू"],
  ["v‚", "ऑ"],
  ["vks", "ओ"],
  ["vkS", "औ"],
  ["vk", "आ"],
  ["v", "अ"],
  ["b±", "ईं"],
  ["Ã", "ई"],
  ["bZ", "ई"],
  ["b", "इ"],
  ["m", "उ"],
  ["Å", "ऊ"],
  [",s", "ऐ"],
  [",", "ए"],
  ["_", "ऋ"],
  ["ô", "क्क"],
  ["d", "क"],
  ["Dk", "क"],
  ["D", "क्"],
  ["[k", "ख"],
  ["[", "ख्"],
  ["x", "ग"],
  ["Xk", "ग"],
  ["X", "ग्"],
  ["Ä", "घ"],
  ["?k", "घ"],
  ["?", "घ्"],
  ["³", "ङ"],
  ["pkS", "चै"],
  ["p", "च"],
  ["Pk", "च"],
  ["P", "च्"],
  ["N", "छ"],
  ["t", "ज"],
  ["Tk", "ज"],
  ["T", "ज्"],
  [">", "झ"],
  ["÷", "झ्"],
  ["¥", "ञ"],
  ["ê", "ट्ट"],
  ["ë", "ट्ठ"],
  ["V", "ट"],
  ["B", "ठ"],
  ["ì", "ड्ड"],
  ["ï", "ड्ढ"],
  ["M+", "ड़"],
  ["<+", "ढ़"],
  ["M", "ड"],
  ["<", "ढ"],
  [".k", "ण"],
  [".", "ण्"],
  ["r", "त"],
  ["Rk", "त"],
  ["R", "त्"],
  ["Fk", "थ"],
  ["F", "थ्"],
  [")", "द्ध"],
  ["n", "द"],
  ["/k", "ध"],
  ["èk", "ध"],
  ["/", "ध्"],
  ["Ë", "ध्"],
  ["è", "ध्"],
  ["u", "न"],
  ["Uk", "न"],
  ["U", "न्"],
  ["i", "प"],
  ["Ik", "प"],
  ["I", "प्"],
  ["Q", "फ"],
  ["¶", "फ्"],
  ["c", "ब"],
  ["Ck", "ब"],
  ["C", "ब्"],
  ["Hk", "भ"],
  ["H", "भ्"],
  ["e", "म"],
  ["Ek", "म"],
  ["E", "म्"],
  [";", "य"],
  ["¸", "य्"],
  ["j", "र"],
  ["y", "ल"],
  ["Yk", "ल"],
  ["Y", "ल्"],
  ["G", "ळ"],
  ["o", "व"],
  ["Ok", "व"],
  ["O", "व्"],
  ["'k", "श"],
  ["'", "श्"],
  ["\\\"k", "ष"],
  ["\\\"", "ष्"],
  ["l", "स"],
  ["Lk", "स"],
  ["L", "स्"],
  ["g", "ह"],
  ["È", "ीं"],
  ["z", "्र"],
  ["Ì", "द्द"],
  ["Í", "ट्ट"],
  ["Î", "ट्ठ"],
  ["Ï", "ड्ड"],
  ["Ñ", "कृ"],
  ["Ò", "भ"],
  ["Ó", "्य"],
  ["Ô", "ड्ढ"],
  ["Ö", "झ्"],
  ["Ø", "क्र"],
  ["Ù", "त्त्"],
  ["Ük", "श"],
  ["Ü", "श्"],
  ["‚", "ॉ"],
  ["ks", "ो"],
  ["kS", "ौ"],
  ["k", "ा"],
  ["h", "ी"],
  ["q", "ु"],
  ["w", "ू"],
  ["`", "ृ"],
  ["s", "े"],
  ["S", "ै"],
  ["a", "ं"],
  ["¡", "ँ"],
  ["%", "ः"],
  ["W", "ॅ"],
  ["•", "ऽ"],
  ["·", "ऽ"],
  ["∙", "ऽ"],
  ["·", "ऽ"],
  ["~j", "्र"],
  ["~", "्"],
  ["\\\\", "?"],
  ["+", "़"],
  [" ः", ":"],
  ["^", "‘"],
  ["*", "’"],
  ["Þ", "“"],
  ["ß", "”"],
  ["(", ";"],
  ["¼", "("],
  ["½", ")"],
  ["¿", "{"],
  ["À", "}"],
  ["¾", "="],
  ["A", "।"],
  ["-", "."],
  ["&", "-"],
  ["&", "µ"],
  ["Œ", "॰"],
  ["]", ","],
  ["~ ", "् "],
  ["@", "/"],
];

/** Matras that a trailing reph ("Z") must be placed before. */
const REPH_MATRAS = 'अआइईउऊएऐओऔािीुूृेैोौंःँॅ';

/** Replace a literal string (not a regex) everywhere. */
function replaceAllLiteral(haystack: string, needle: string, replacement: string): string {
  if (!needle) return haystack;
  return haystack.split(needle).join(replacement);
}

/** True when the text carries Devanagari code points already (nothing to convert). */
export function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097f]/.test(text);
}

/**
 * Strong markers of the legacy encoding: common Hindi bigrams/trigrams whose ASCII form is vanishingly
 * rare in genuine English prose ("gS" = है, "esa" = में, "vf/kdkj" = अधिकार, ...).
 */
const STRONG_MARKERS = [
  'gS', 'gks', 'gksrk', 'dk', 'dh', 'ds', 'esa', 'ls', 'vkSj', 'vk', 'fo', 'la', 'jk', 'uk',
  'Hkh', 'ugha', 'fy,', 'rFkk', 'dsfy,', 'vkosnu', 'ijh{kk', 'ljdkj', 'foHkkx', 'vf/kdkj',
  'funsZ', 'mEehnokj', 'inksa', 'inks', 'dhfrZ', 'ikL',
];

/**
 * Scores how strongly a run of text looks like legacy Kruti Dev rather than English/Unicode.
 * Returns the score plus the matched Latin-form markers.
 */
export function scoreLegacyKrutiDev(text: string): { score: number; markers: string[] } {
  if (!text || hasDevanagari(text)) return { score: 0, markers: [] };
  const lower = text.toLowerCase();
  const markers: string[] = [];
  for (const marker of STRONG_MARKERS) {
    if (lower.includes(marker.toLowerCase())) markers.push(marker);
  }
  let score = markers.length;
  // Dense use of the layout's distinctive ASCII letters is a second, independent signal.
  const distinctive = (text.match(/[fkgjlHo/k\[\]{}|^~;]/g) || []).length;
  if (distinctive >= 20) score += 1;
  if (distinctive >= 60) score += 1;
  return { score, markers };
}

/** Conservative whole-document detection: at least three strong markers and no Devanagari at all. */
export function isLikelyLegacyKrutiDev(text: string): boolean {
  return scoreLegacyKrutiDev(text).score >= 3;
}

/** Tokens that are safe to transliterate: ASCII (plus the layout's punctuation), no Devanagari. */
const TOKEN_RE = /^[A-Za-z0-9\u00a1-\u00ff`^~*&()\[\]{};:'"|\\/<>,+=%$#@!?._\-]+$/;

/** Per-token gate so mixed Hindi+English pages keep their English words intact. */
function tokenLooksLegacy(token: string): boolean {
  if (!TOKEN_RE.test(token)) return false;
  if (/^[A-Za-z]+$/.test(token) && token.length <= 3 && !/[kgjlHf]/.test(token)) return false;
  if (STRONG_MARKERS.some((m) => token.includes(m))) return true;
  const distinctive = (token.match(/[fkgjlHo\[\]{}|^~;]/g) || []).length;
  if (distinctive >= 2 && distinctive * 2 >= token.length) return true;
  // A single distinctive consonant cluster such as "foHkkx"/"dk;Z" is enough for medium-length tokens.
  return distinctive >= 2 && /[kKgGhHlLjJ]/.test(token) && token.length >= 4;
}

/** Applies the layout's structural rules (pair table, prefix matra, trailing reph). */
function transliterateLogical(segment: string): string {
  let out = segment;

  // 1. Special composite glyphs seen in some Kruti Dev builds.
  out = replaceAllLiteral(out, '±', 'Zं');
  out = replaceAllLiteral(out, 'Æ', 'र्f');
  out = replaceAllLiteral(out, 'Ç', 'fa');
  out = replaceAllLiteral(out, 'É', 'र्fa');
  out = replaceAllLiteral(out, 'Ê', 'ीZ');

  // 2. Ordered literal pair substitution (mirrors the printed keyboard layout).
  for (const [from, to] of KRUTI_DEV_PAIRS) {
    if (out.includes(from)) out = replaceAllLiteral(out, from, to);
  }

  // 3. Prefix "f" (chhoti-ee) moves after the consonant it precedes.
  let i = out.indexOf('f');
  while (i !== -1 && i + 1 < out.length) {
    const next = out[i + 1];
    out = out.slice(0, i) + next + 'ि' + out.slice(i + 2);
    i = out.indexOf('f', i + 2);
  }
  // 4. Prefix "fa" (chhoti-ee + anusvara) moves after the consonant as well.
  i = out.indexOf('fa');
  while (i !== -1 && i + 2 < out.length) {
    const next = out[i + 2];
    out = out.slice(0, i) + next + 'िं' + out.slice(i + 3);
    i = out.indexOf('fa', i + 2);
  }

  // 5. A matra must not sit between a half consonant and its base: "ि्" -> "्" + consonant + "ि".
  i = out.indexOf('ि्');
  while (i !== -1 && i + 2 < out.length) {
    const next = out[i + 2];
    out = out.slice(0, i) + '्' + next + 'ि' + out.slice(i + 3);
    i = out.indexOf('ि्', i + 2);
  }

  // 6. Trailing reph "Z" moves before the syllable (including its matras) it modifies.
  let z = out.indexOf('Z');
  while (z > 0) {
    let start = z - 1;
    while (start > 0 && REPH_MATRAS.includes(out[start])) start--;
    if (start > 0 && REPH_MATRAS.includes(out[start])) break;
    const moved = out.slice(start, z);
    out = out.slice(0, start) + 'र्' + moved + out.slice(z + 1);
    z = out.indexOf('Z');
  }
  return out.replaceAll('Z', '');
}

/**
 * Converts legacy Kruti Dev text to Unicode Devanagari.
 * Text that is already Unicode (or has no legacy signal) is returned unchanged.
 */
export function krutiDevToUnicode(text: string): string {
  if (!text || hasDevanagari(text)) return text;
  return text
    .split(/(\s+)/)
    .map((chunk) => (chunk.trim() && tokenLooksLegacy(chunk) ? transliterateLogical(chunk) : chunk))
    .join('');
}

export interface LegacyFontConversionResult {
  text: string;
  /** True when at least one token was transliterated. */
  converted: boolean;
  /** Number of whitespace-separated tokens rewritten. */
  convertedTokens: number;
}

/**
 * TEXT_EXTRACTION entry point: transliterates legacy-font Hindi on a page, leaving English and already
 * Unicode Devanagari untouched. Returns the text plus what changed, for the quality metadata.
 */
export function convertLegacyHindiText(text: string): LegacyFontConversionResult {
  if (!text || hasDevanagari(text) || !isLikelyLegacyKrutiDev(text)) {
    return { text, converted: false, convertedTokens: 0 };
  }
  const chunks = text.split(/(\s+)/);
  let convertedTokens = 0;
  const out = chunks.map((chunk) => {
    if (!chunk.trim()) return chunk;
    // A token wrapped in punctuation (e.g. "(foHkkx)") keeps its punctuation.
    const m = chunk.match(/^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9]*)$/s);
    if (!m) return chunk;
    const lead = m[1];
    const core = m[2];
    const trail = m[3];
    if (!core || !tokenLooksLegacy(core)) return chunk;
    convertedTokens++;
    return lead + transliterateLogical(core) + trail;
  });
  return { text: out.join(''), converted: convertedTokens > 0, convertedTokens };
}
