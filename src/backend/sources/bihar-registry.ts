/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Bihar official-source registry: the single data-driven definition of every Bihar recruitment
 * source (commissions, boards, courts, districts). Everything else derives from it:
 *   - adapters/registry.ts        -> one adapter per source (custom BPSC/BSSC classes or the config-driven adapter)
 *   - discovery/endpoint-registry -> listing endpoints
 *   - discovery/official-domains  -> STRICT per-source host allowlist (exact hosts, optional path prefix)
 *   - database/source-bootstrap   -> `sources` rows (poll interval, active flag)
 *   - sources/tls-trust           -> per-host bundled intermediate CA (never a global TLS relaxation)
 *
 * Data lives in bihar-sources.json and is validated with zod at load time; an invalid registry fails
 * fast at boot instead of silently widening the allowlist.
 */

import { z } from 'zod';
import registryJson from './bihar-sources.json' with { type: 'json' };

/** Exact hostname, optionally followed by a path prefix ("cdn.s3waas.gov.in/s3abc/"). No wildcards. */
const HOST_ENTRY_RE = /^(?!\.)(?!.*\*)[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[A-Za-z0-9._~\-/]*)?$/;
const IP_RE = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/|$)/;

export const ListingParserSchema = z.enum(['static', 's3waas', 'wp_ajax', 'json', 'postback', 'js']);
export type ListingParser = z.infer<typeof ListingParserSchema>;

export const RegistryListingSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  url: z.string().url().refine((u) => u.startsWith('https://'), 'listing URLs must be HTTPS'),
  method: z.enum(['GET', 'POST']).default('GET'),
  parser: ListingParserSchema,
  /** Row splitting for static parser: tr | li | link (one notice per document link) | auto */
  row: z.enum(['tr', 'li', 'link', 'auto', 'table', 'split']).optional(),
  /** row = "split": literal marker that starts every row block (e.g. 'class="tender-panel"'). */
  rowSplit: z.string().optional(),
  /**
   * row = "table": header-mapped table (outer rows of the table whose <th> cells match these header
   * prefixes, case-insensitive). lastDate must be an explicit APPLICATION last-date column.
   */
  columns: z
    .object({
      title: z.array(z.string()).min(1),
      advt: z.string().optional(),
      start: z.string().optional(),
      lastDate: z.string().optional(),
    })
    .optional(),
  /** Extra href pattern (beyond .pdf) that identifies a document link, e.g. "getfile/". */
  linkPattern: z.string().optional(),
  /** POST body (JSON sources) – form listings carry their body in the URL query string. */
  body: z.string().optional(),
  contentType: z.string().optional(),
  jsonProfile: z.enum(['bau', 'nitp']).optional(),
  maxPages: z.number().int().min(1).max(10).optional(),
  priority: z.number().int().min(1).optional(),
});
export type RegistryListing = z.infer<typeof RegistryListingSchema>;

export const RegistrySourceSchema = z
  .object({
    id: z.string().regex(/^IN-BIHAR-[A-Z0-9-]+$/),
    name: z.string().min(3),
    authority: z.string().min(3),
    category: z.string().min(2),
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    active: z.boolean(),
    status: z.enum(['verified', 'unverified', 'needs_browser']),
    statusNote: z.string().optional(),
    pollMinutes: z.number().int(),
    adapter: z.string().regex(/^(generic|custom:[A-Za-z]+)$/),
    allowedHosts: z
      .array(
        z
          .string()
          .regex(HOST_ENTRY_RE, 'allowedHosts entries must be exact hosts (no wildcard / leading dot)')
          .refine((h) => !IP_RE.test(h), 'raw IP hosts are not allowed')
          .refine((h) => !['gov.in', 'nic.in', 'bihar.gov.in', 'bih.nic.in'].includes(h), 'bare public suffixes are not allowed')
      )
      .min(1),
    /** Online application portals. Never accepted as a document/listing host. */
    applicationHosts: z.array(z.string().regex(HOST_ENTRY_RE)).optional(),
    tlsExtraCa: z.enum(['sectigo-dv-r36']).optional(),
    listings: z.array(RegistryListingSchema).min(1),
    categoryFilter: z.object({
      scope: z.enum(['recruitment_page', 'mixed']),
      include: z.array(z.string()).optional(),
      exclude: z.array(z.string()).optional(),
    }),
  })
  .superRefine((s, ctx) => {
    const [min, max] = s.tier === 1 ? [15, 30] : s.tier === 2 ? [180, 360] : [180, 1440];
    if (s.pollMinutes < min || s.pollMinutes > max) {
      ctx.addIssue({ code: 'custom', message: `tier ${s.tier} pollMinutes must be ${min}-${max} (got ${s.pollMinutes})` });
    }
    const needsBrowser = s.listings.some((l) => l.parser === 'postback' || l.parser === 'js');
    if (needsBrowser && s.active) {
      ctx.addIssue({ code: 'custom', message: `${s.id}: postback/js sources must be inactive until a browser runner exists` });
    }
    if (s.status !== 'verified' && s.status !== 'unverified' && s.active) {
      ctx.addIssue({ code: 'custom', message: `${s.id}: needs_browser sources must be inactive` });
    }
    const hosts = s.allowedHosts.map((h) => h.split('/')[0]);
    for (const l of s.listings) {
      const host = new URL(l.url).hostname;
      if (!hosts.includes(host)) {
        ctx.addIssue({ code: 'custom', message: `${s.id}: listing host ${host} is not in allowedHosts` });
      }
    }
    for (const app of s.applicationHosts ?? []) {
      if (hosts.includes(app)) {
        ctx.addIssue({ code: 'custom', message: `${s.id}: application host ${app} must not be a document host` });
      }
    }
  });
export type RegistrySource = z.infer<typeof RegistrySourceSchema>;

export const RegistryFileSchema = z
  .object({
    version: z.number().int(),
    generatedAt: z.string(),
    state: z.literal('Bihar'),
    sources: z.array(RegistrySourceSchema).min(1),
  })
  .superRefine((r, ctx) => {
    const ids = new Set<string>();
    const listingIds = new Set<string>();
    for (const s of r.sources) {
      if (ids.has(s.id)) ctx.addIssue({ code: 'custom', message: `duplicate source id ${s.id}` });
      ids.add(s.id);
      for (const l of s.listings) {
        if (listingIds.has(l.id)) ctx.addIssue({ code: 'custom', message: `duplicate listing id ${l.id}` });
        listingIds.add(l.id);
      }
    }
  });
export type RegistryFile = z.infer<typeof RegistryFileSchema>;

let cached: RegistryFile | null = null;

/** Parses and validates a registry document (throws a descriptive error on any violation). */
export function parseBiharRegistry(raw: unknown): RegistryFile {
  const res = RegistryFileSchema.safeParse(raw);
  if (!res.success) {
    const msg = res.error.issues.slice(0, 10).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid Bihar source registry: ${msg}`);
  }
  return res.data;
}

/** Loads (once) and returns the validated Bihar registry. */
export function loadBiharRegistry(): RegistryFile {
  if (!cached) cached = parseBiharRegistry(registryJson);
  return cached;
}

export function getBiharSources(): RegistrySource[] {
  return loadBiharRegistry().sources;
}

export function getBiharSource(sourceId: string): RegistrySource | undefined {
  return getBiharSources().find((s) => s.id === sourceId);
}

/** Splits allowedHosts into hosts and per-host path prefixes. */
export function splitAllowedHosts(entries: string[]): { hosts: string[]; pathPrefixes: Record<string, string[]> } {
  const hosts: string[] = [];
  const pathPrefixes: Record<string, string[]> = {};
  for (const e of entries) {
    const slash = e.indexOf('/');
    const host = (slash === -1 ? e : e.slice(0, slash)).toLowerCase();
    if (!hosts.includes(host)) hosts.push(host);
    if (slash !== -1) {
      (pathPrefixes[host] ??= []).push(e.slice(slash));
    }
  }
  return { hosts, pathPrefixes };
}

/** Expected listing-endpoint priority (1 = primary). */
export function listingPriority(listing: RegistryListing, index: number): number {
  return listing.priority ?? index + 1;
}

/** Reset the cache (tests only). */
export function __resetBiharRegistryCacheForTests(): void {
  cached = null;
}
