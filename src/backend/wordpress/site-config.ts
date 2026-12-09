/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Public-site (omnihubdaily.com) settings rendered into generated posts: publisher Organization
 * JSON-LD and the corrections link. Read from the environment with safe defaults so content
 * generation never depends on full app-config validation.
 */
export interface PublicSiteConfig {
  siteName: string;
  siteUrl: string;
  /** Publisher logo for Organization JSON-LD; null = omit logo. */
  logoUrl: string | null;
  correctionsUrl: string;
}

export const DEFAULT_SITE_NAME = 'OmniHub Daily';
export const DEFAULT_SITE_URL = 'https://omnihubdaily.com';
export const DEFAULT_CORRECTIONS_URL = 'https://omnihubdaily.com/corrections';

function httpUrlOr(value: unknown, fallback: string | null): string | null {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) return fallback;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? v : fallback;
  } catch {
    return fallback;
  }
}

export function getPublicSiteConfig(env: Record<string, string | undefined> = process.env): PublicSiteConfig {
  return {
    siteName: (env.OMNIHUB_SITE_NAME || '').trim() || DEFAULT_SITE_NAME,
    siteUrl: httpUrlOr(env.OMNIHUB_SITE_URL, DEFAULT_SITE_URL)!,
    logoUrl: httpUrlOr(env.OMNIHUB_SITE_LOGO_URL, null),
    correctionsUrl: httpUrlOr(env.CORRECTIONS_URL, DEFAULT_CORRECTIONS_URL)!,
  };
}
