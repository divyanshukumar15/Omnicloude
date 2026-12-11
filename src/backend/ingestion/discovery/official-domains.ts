/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { URL } from 'node:url';
import type { DomainTrustCategory } from '../adapters/source-adapter.interface.ts';
import { getBiharSources, splitAllowedHosts } from '../../sources/bihar-registry.ts';

/**
 * Strict Official Government Source Domain Registry.
 *
 * Ensures the GovJobs Automation system ONLY extracts and ingests notices/documents
 * from genuine verified government endpoints, rejecting aggregator sites and lookalikes.
 */

export interface SourceDomainConfig {
  sourceId: string;
  name: string;
  category: 'CENTRAL' | 'STATE_BIHAR' | 'STATE_UP';
  primaryDomains: string[];
  regionalOrSubdomains: string[];
  allowedCdnsOrStorage: string[];
  /**
   * Registry-driven sources match hosts EXACTLY (no implicit subdomains). Legacy hand-written
   * entries (central/UP) keep subdomain matching.
   */
  exactHostsOnly?: boolean;
  /** Optional per-host path prefixes: a URL on that host must start with one of them. */
  pathPrefixes?: Record<string, string[]>;
  /** Application portals (never accepted as listing/document hosts). */
  applicationHosts?: string[];
}

export const OFFICIAL_SOURCE_DOMAINS: Record<string, SourceDomainConfig> = {
  'IN-CENTRAL-SSC': {
    sourceId: 'IN-CENTRAL-SSC',
    name: 'Staff Selection Commission',
    category: 'CENTRAL',
    primaryDomains: ['ssc.gov.in', 'ssc.nic.in'],
    regionalOrSubdomains: [
      'ssc-cr.org',
      'sscsr.gov.in',
      'sscner.org.in',
      'sscnwr.org',
      'sscmpr.org',
      'ssckkr.kar.nic.in',
      'sscwr.net',
      'sscer.org',
    ],
    allowedCdnsOrStorage: ['ssc.gov.in', 'ssc.nic.in'],
  },
  'IN-CENTRAL-UPSC': {
    sourceId: 'IN-CENTRAL-UPSC',
    name: 'Union Public Service Commission',
    category: 'CENTRAL',
    primaryDomains: ['www.upsc.gov.in', 'upsc.gov.in', 'upsconline.nic.in', 'upsconline.gov.in'],
    regionalOrSubdomains: ['www.upsc.gov.in'],
    allowedCdnsOrStorage: ['www.upsc.gov.in', 'upsc.gov.in', 'upsconline.nic.in', 'upsconline.gov.in'],
  },
  'IN-CENTRAL-RRB': {
    sourceId: 'IN-CENTRAL-RRB',
    name: 'Railway Recruitment Boards',
    category: 'CENTRAL',
    primaryDomains: ['rrbcdg.gov.in', 'rrbapply.gov.in', 'www.rrbapply.gov.in', 'indianrailways.gov.in'],
    regionalOrSubdomains: [
      'rrbcdg.gov.in',
      'rrbmumbai.gov.in',
      'rrbkolkata.gov.in',
      'rrbsecunderabad.gov.in',
      'rrbchennai.gov.in',
      'rrbpatna.gov.in',
      'rrbahmedabad.gov.in',
      'rrbbhopal.gov.in',
      'rrbajmer.gov.in',
      'rrbbnc.gov.in',
      'rrbgkp.gov.in',
      'rrbguwahati.gov.in',
      'rrbjammu.nic.in',
      'rrbmalda.gov.in',
      'rrbmuzaffarpur.gov.in',
      'rrbranchi.gov.in',
      'rrbsiliguri.gov.in',
      'rrbthiruvananthapuram.gov.in',
      'rrbald.gov.in',
      'rrbpryj.gov.in',
      'rrbprayagraj.gov.in',
      'rrbgorakhpur.gov.in',
      'rrbpes.gov.in',
      'rrballahabad.gov.in',
      'rrbbbs.gov.in',
      'rrbbilaspur.gov.in',
      'rrb.indianrailways.gov.in',
    ],
    allowedCdnsOrStorage: [
      'rrbcdg.gov.in',
      'indianrailways.gov.in',
      'rrbapply.gov.in',
      'www.rrbapply.gov.in',
      'railnet.gov.in',
    ],
  },
  'IN-UP-UPPSC': {
    sourceId: 'IN-UP-UPPSC',
    name: 'Uttar Pradesh Public Service Commission',
    category: 'STATE_UP',
    primaryDomains: ['uppsc.up.nic.in'],
    regionalOrSubdomains: [],
    allowedCdnsOrStorage: ['uppsc.up.nic.in'],
  },
  'IN-UP-UPSSSC': {
    sourceId: 'IN-UP-UPSSSC',
    name: 'Uttar Pradesh Subordinate Services Selection Commission',
    category: 'STATE_UP',
    primaryDomains: ['upsssc.gov.in'],
    regionalOrSubdomains: [],
    allowedCdnsOrStorage: ['upsssc.gov.in'],
  },
};

// Bihar sources come from the data-driven registry (src/backend/sources/bihar-sources.json).
for (const src of getBiharSources()) {
  const { hosts, pathPrefixes } = splitAllowedHosts(src.allowedHosts);
  OFFICIAL_SOURCE_DOMAINS[src.id] = {
    sourceId: src.id,
    name: src.name,
    category: 'STATE_BIHAR',
    primaryDomains: hosts,
    regionalOrSubdomains: [],
    allowedCdnsOrStorage: [],
    exactHostsOnly: true,
    pathPrefixes,
    applicationHosts: src.applicationHosts ?? [],
  };
}

/**
 * Known third-party aggregator domains to unconditionally reject.
 */
const KNOWN_AGGREGATOR_PATTERNS = [
  'sarkariresult',
  'freejobalert',
  'jagranjosh',
  'testbook',
  'adda247',
  'careerpower',
  'shiksha',
  'collegedunia',
  'indgovtjobs',
  'fresherslive',
  'rojgarsamachar',
  'safalta',
  'wifistudy',
  'naukri',
  'shine',
  'monster',
  'indeed',
  'glassdoor',
  'apify',
];

/**
 * Registers an additional regional RRB domain dynamically.
 */
export function registerRrbRegionalDomain(domain: string): void {
  const cleanDomain = domain.toLowerCase().trim();
  const rrbConfig = OFFICIAL_SOURCE_DOMAINS['IN-CENTRAL-RRB'];
  if (rrbConfig && !rrbConfig.regionalOrSubdomains.includes(cleanDomain)) {
    rrbConfig.regionalOrSubdomains.push(cleanDomain);
  }
}

export function getAllowedDomainsForSource(sourceId: string): string[] {
  const config = OFFICIAL_SOURCE_DOMAINS[sourceId];
  if (!config) return [];
  return [
    ...config.primaryDomains,
    ...config.regionalOrSubdomains,
    ...config.allowedCdnsOrStorage,
  ];
}

export function getAllOfficialDomains(): string[] {
  const all = new Set<string>();
  for (const config of Object.values(OFFICIAL_SOURCE_DOMAINS)) {
    config.primaryDomains.forEach(d => all.add(d.toLowerCase()));
    config.regionalOrSubdomains.forEach(d => all.add(d.toLowerCase()));
    config.allowedCdnsOrStorage.forEach(d => all.add(d.toLowerCase()));
  }
  return Array.from(all);
}

function matchesSourceConfig(config: SourceDomainConfig, hostname: string, pathname: string): boolean {
  if (config.applicationHosts?.includes(hostname)) return false;
  const domains = [
    ...config.primaryDomains,
    ...config.regionalOrSubdomains,
    ...config.allowedCdnsOrStorage,
  ].map((d) => d.toLowerCase());
  const hostOk = config.exactHostsOnly
    ? domains.includes(hostname)
    : domains.some((d) => hostname === d || hostname.endsWith(`.${d}`));
  if (!hostOk) return false;
  const prefixes = config.pathPrefixes?.[hostname];
  if (prefixes && prefixes.length > 0) {
    let decoded = pathname;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return false;
    }
    if (decoded.includes('/../') || decoded.includes('/./')) return false;
    return prefixes.some((p) => pathname.startsWith(p));
  }
  return true;
}

/**
 * Returns the source's exact allowlist (hosts + path prefixes) for strict checks outside this module.
 */
export function isHostAllowedForSource(targetUrl: string, sourceId: string): boolean {
  const config = OFFICIAL_SOURCE_DOMAINS[sourceId];
  if (!config) return false;
  try {
    const u = new URL(targetUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return matchesSourceConfig(config, u.hostname.toLowerCase(), u.pathname);
  } catch {
    return false;
  }
}

/**
 * Classifies domain trust into OFFICIAL_DOMAIN, NON_OFFICIAL_DOMAIN, or UNKNOWN_DOMAIN.
 */
export function classifyDomainTrust(
  targetUrl: string,
  sourceId?: string
): {
  category: DomainTrustCategory;
  isOfficial: boolean;
  domain: string;
  reason?: string;
} {
  try {
    const parsed = new URL(targetUrl);
    const hostname = parsed.hostname.toLowerCase();

    // Check scheme
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        category: 'UNKNOWN_DOMAIN',
        isOfficial: false,
        domain: hostname,
        reason: `Disallowed protocol: ${parsed.protocol}`,
      };
    }

    // Check against known third-party job aggregators -> NON_OFFICIAL_DOMAIN
    for (const pattern of KNOWN_AGGREGATOR_PATTERNS) {
      if (hostname.includes(pattern)) {
        return {
          category: 'NON_OFFICIAL_DOMAIN',
          isOfficial: false,
          domain: hostname,
          reason: `Rejected third-party job aggregator domain pattern: ${pattern}`,
        };
      }
    }

    // IP addresses or localhost -> UNKNOWN_DOMAIN (SSRF hazard)
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname === 'localhost' || hostname.endsWith('.local')) {
      return {
        category: 'UNKNOWN_DOMAIN',
        isOfficial: false,
        domain: hostname,
        reason: 'IP addresses and local hostnames are not official domains',
      };
    }

    // STRICT per-source allowlist: when a sourceId is given, ONLY that source's hosts are official.
    // There is no fallback to other sources' domains or to any *.gov.in / *.nic.in host.
    if (sourceId) {
      const config = OFFICIAL_SOURCE_DOMAINS[sourceId];
      if (!config) {
        return {
          category: 'UNKNOWN_DOMAIN',
          isOfficial: false,
          domain: hostname,
          reason: `Source '${sourceId}' is not registered; no host is allowed for it`,
        };
      }
      if (matchesSourceConfig(config, hostname, parsed.pathname)) {
        return { category: 'OFFICIAL_DOMAIN', isOfficial: true, domain: hostname };
      }
      return {
        category: 'NON_OFFICIAL_DOMAIN',
        isOfficial: false,
        domain: hostname,
        reason: `Host ${hostname}${config.pathPrefixes?.[hostname] ? parsed.pathname : ''} is not on the allowlist of ${sourceId}`,
      };
    }

    // No source context: accept only hosts registered for SOME source (still no generic suffix trust).
    const matchesAnyOfficial = Object.values(OFFICIAL_SOURCE_DOMAINS).some((cfg) =>
      matchesSourceConfig(cfg, hostname, parsed.pathname)
    );
    if (matchesAnyOfficial) {
      return {
        category: 'OFFICIAL_DOMAIN',
        isOfficial: true,
        domain: hostname,
      };
    }

    // Commercial or untrusted non-government domain -> NON_OFFICIAL_DOMAIN
    if (hostname.endsWith('.com') || hostname.endsWith('.org') || hostname.endsWith('.net') || hostname.endsWith('.io')) {
      return {
        category: 'NON_OFFICIAL_DOMAIN',
        isOfficial: false,
        domain: hostname,
        reason: `Domain ${hostname} is a non-official commercial or untrusted domain`,
      };
    }

    return {
      category: 'UNKNOWN_DOMAIN',
      isOfficial: false,
      domain: hostname,
      reason: `Domain ${hostname} is not verified as an official government source`,
    };
  } catch (err) {
    return {
      category: 'UNKNOWN_DOMAIN',
      isOfficial: false,
      domain: '',
      reason: `Invalid URL: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Legacy compatibility wrapper around classifyDomainTrust.
 */
export function isOfficialDomain(
  targetUrl: string,
  sourceId?: string
): { allowed: boolean; reason?: string; domain?: string; category: DomainTrustCategory } {
  const result = classifyDomainTrust(targetUrl, sourceId);
  return {
    allowed: result.isOfficial,
    reason: result.reason,
    domain: result.domain,
    category: result.category,
  };
}
