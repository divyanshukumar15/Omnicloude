/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Config-driven adapter for registry sources without a hand-written adapter class.
 *
 * Parsers:
 *   static  - generic HTML listing (innermost <tr>/<li> rows or one notice per document link)
 *   s3waas  - NIC S3WaaS "notice_category" tables (district *.nic.in, *.dcourts.gov.in): Title /
 *             Description / Start Date / End Date / File columns, /page/N/ pagination
 *   json    - small JSON listings (BAU ASMX web service, NIT Patna notice API)
 *   postback / js - not fetchable without a browser: always reported as structure missing
 *             (these sources are registered inactive with status needs_browser)
 *
 * Every document link passes through BaseSourceAdapter.extractDocumentLinks, i.e. the source's
 * STRICT host allowlist (exact hosts + path prefixes) from the registry.
 */

import crypto from 'node:crypto';
import { BaseSourceAdapter } from '../base-adapter.ts';
import type { RegistryListing, RegistrySource } from '../../../sources/bihar-registry.ts';
import type { DiscoveredDocumentLink, NormalizedNotice } from '../../discovery/types.ts';
import { classifyDocumentLink, classifyNoticeExplainable, extractDateFromText } from '../../discovery/classifier.ts';
import { isOfficialDomain } from '../../discovery/official-domains.ts';
import { resolveRunnerMode } from '../../discovery/acquisition-runner.ts';
import { computeStructureHash } from '../../../sources/source-health.ts';
import type { SourceHealthCheckOptions, SourceHealthResult } from '../source-adapter.interface.ts';

type ParseResult = {
  notices: NormalizedNotice[];
  structureIntact: boolean;
  detailRequired?: boolean;
  documentFlow?: 'LISTING_TO_DOCUMENT' | 'LISTING_TO_DETAIL_TO_DOCUMENT';
};

/** Listing date semantics: only an explicit application last date may be compared with the PDF. */
export type ListingDateKind = 'APPLICATION_LAST_DATE' | 'DISPLAY_END' | 'NOTICE_CLOSE' | null;

const EMPTY_LISTING_MARKERS = [
  'no notice matched this category',
  'no notice found',
  'no record found',
  'no records found',
  'no data found',
  'archive careers',
];

const ADVT_PATTERNS: RegExp[] = [
  /(?:Advt\.?|Adv\.?|Advertisement|Employment\s+Notice|Notification)\s*(?:No\.?|Number|सं\.?)?\s*[:.\-–]*\s*([0-9]{1,4}\s*\/\s*[0-9]{2,4}(?:\s*\/\s*[0-9]{2,4})?)/i,
  /(?:विज्ञापन|विज्ञप्ति)\s*(?:संख्या|सं\.?|संख्‍या)?\s*[:.\-–]*\s*([0-9]{1,4}\s*\/\s*[0-9]{2,4})/,
];

const LAST_DATE_RE =
  /(?:last\s*date(?:\s*(?:of|for)\s*(?:submission|receipt|application|applying|online\s*application)[^0-9]{0,30})?|closing\s*date|अंतिम\s*तिथि)[^0-9]{0,25}([0-3]?\d[./-][01]?\d[./-](?:20)?\d{2})/i;

export function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)));
}

export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<(script|style|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extracts an advertisement number like "27/2026" or "03/25" (normalised spacing). */
export function extractListingAdvtNo(text: string): string | null {
  for (const re of ADVT_PATTERNS) {
    const m = text.match(re);
    if (m) return m[1].replace(/\s+/g, '');
  }
  return null;
}

/** DD/MM/YYYY | DD-MM-YYYY | DD.MM.YYYY (2-digit years -> 20YY) to ISO date, validated. */
export function parseDmy(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = raw.trim().match(/^([0-3]?\d)[./-]([01]?\d)[./-]((?:20)?\d{2})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function extractApplicationLastDate(text: string): string | null {
  const m = text.match(LAST_DATE_RE);
  if (m) return parseDmy(m[1]);
  const iso = text.match(/(?:last\s*date|closing\s*date|अंतिम\s*तिथि)[^0-9]{0,10}(20\d{2})-(\d{2})-(\d{2})\b/i);
  return iso ? parseDmy(`${iso[3]}/${iso[2]}/${iso[1]}`) : null;
}

/** Innermost elements of `tag` (an element that contains no nested element of the same tag). */
function innermost(html: string, tag: string): string[] {
  const re = new RegExp(`<${tag}\\b[^>]*>((?:(?!<${tag}\\b)[\\s\\S])*?)<\\/${tag}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push(m[1]);
  return out;
}

/** Balanced scan: the <tr> elements directly belonging to the table that starts at `tableStart`. */
export function topLevelRows(html: string, tableStart: number): string[] {
  const tokenRe = /<(\/?)(table|tr)\b[^>]*>/gi;
  tokenRe.lastIndex = tableStart;
  let tableDepth = 0;
  let rowStart = -1;
  let rowDepth = 0;
  const rows: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) !== null) {
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (tag === 'table') {
      tableDepth += closing ? -1 : 1;
      if (tableDepth === 0) break;
    } else if (tableDepth === 1) {
      if (!closing && rowStart === -1) {
        rowStart = m.index;
        rowDepth = 1;
      } else if (closing && rowStart !== -1) {
        rows.push(html.slice(rowStart, m.index + m[0].length));
        rowStart = -1;
      }
    }
  }
  void rowDepth;
  return rows;
}

/** Top-level <td>/<th> cells of a row (nested tables stay inside their cell). */
export function topLevelCells(rowHtml: string): string[] {
  const inner = rowHtml.replace(/^<tr\b[^>]*>/i, '').replace(/<\/tr>$/i, '');
  const tokenRe = /<(\/?)(td|th|table)\b[^>]*>/gi;
  const cells: string[] = [];
  let depth = 0;
  let cellStart = -1;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(inner)) !== null) {
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (tag === 'table') {
      depth += closing ? -1 : 1;
      continue;
    }
    if (depth !== 0) continue;
    if (!closing) cellStart = m.index + m[0].length;
    else if (cellStart !== -1) {
      cells.push(inner.slice(cellStart, m.index));
      cellStart = -1;
    }
  }
  return cells;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/^in-bihar-/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export class ConfigDrivenSourceAdapter extends BaseSourceAdapter {
  readonly sourceId: string;
  readonly name: string;
  readonly jurisdiction = 'BIHAR' as const;
  readonly baseUrl: string;
  override readonly adapterVersion = '1.0.0-registry';
  readonly registryEntry: RegistrySource;
  /** Structural signature of the last parsed listing page (persisted to source_health). */
  lastStructureHash: string | null = null;
  lastStructureIntact: boolean | null = null;

  constructor(entry: RegistrySource) {
    super();
    this.registryEntry = entry;
    this.sourceId = entry.id;
    this.name = entry.name;
    const primaryGet = entry.listings.find((l) => l.method === 'GET') ?? entry.listings[0];
    this.baseUrl = primaryGet.url;
  }

  override get authorityName(): string {
    return this.registryEntry.authority;
  }

  override getFallbackEndpoints(): string[] {
    return this.registryEntry.listings.map((l) => l.url);
  }

  /** Finds the registry listing a (possibly paginated) URL belongs to. */
  listingFor(url: string): RegistryListing {
    const listings = this.registryEntry.listings;
    const exact = listings.find((l) => l.url === url);
    if (exact) return exact;
    try {
      const u = new URL(url);
      const base = `${u.origin}${u.pathname.replace(/page\/\d+\/?$/, '')}`;
      const hit = listings.find((l) => {
        const lu = new URL(l.url);
        return `${lu.origin}${lu.pathname}` === base || base.startsWith(`${lu.origin}${lu.pathname}`);
      });
      if (hit) return hit;
    } catch {
      // fall through
    }
    return listings[0];
  }

  override async fetchWithRetry(
    targetUrl: string,
    options: Parameters<BaseSourceAdapter['fetchWithRetry']>[1] = {}
  ): ReturnType<BaseSourceAdapter['fetchWithRetry']> {
    const listing = this.registryEntry.listings.find((l) => l.url === targetUrl);
    if (!listing || listing.method !== 'POST') {
      return super.fetchWithRetry(targetUrl, options);
    }
    const mode = resolveRunnerMode(options?.runnerMode);
    if (mode === 'REMOTE' || options?.preferRemote || (options?.acquisitionRunner && mode !== 'AUTO')) {
      return super.fetchWithRetry(targetUrl, options);
    }
    const { acquisitionRunner: _a, remoteRunner: _r, preferRemote: _p, ...local } = options ?? {};
    if (listing.body !== undefined) {
      return super.fetchWithRetry(targetUrl, {
        ...local,
        httpMethod: 'POST',
        formBody: listing.body,
        extraHeaders: {
          'Content-Type': listing.contentType ?? 'application/json; charset=utf-8',
          Accept: 'application/json, text/plain, */*',
        },
      });
    }
    // Form POST: the listing URL's query string is the form body.
    const u = new URL(targetUrl);
    const endpoint = `${u.origin}${u.pathname}`;
    const res = await super.fetchWithRetry(endpoint, {
      ...local,
      httpMethod: 'POST',
      formBody: u.searchParams.toString(),
      extraHeaders: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/html, */*' },
    });
    return { ...res, finalUrl: res.finalUrl === endpoint ? targetUrl : res.finalUrl };
  }

  /** Health = fetch + parse of the primary listing (POST/JSON aware, bundled-CA aware). */
  override async healthCheck(timeoutMs = 10000, options: SourceHealthCheckOptions = {}): Promise<SourceHealthResult> {
    const checkedAt = new Date().toISOString();
    const started = Date.now();
    const listing = this.registryEntry.listings[0];
    const base = {
      sourceId: this.sourceId,
      authorityName: this.name,
      jurisdiction: this.jurisdiction,
      baseUrl: this.baseUrl,
      officialDomains: this.officialDomains,
      checkedAt,
      adapterVersion: this.adapterVersion,
      lastAttemptedDiscovery: this.lastAttemptedDiscovery,
      lastSuccessfulDiscovery: this.lastSuccessfulDiscovery,
      executionTimestamp: checkedAt,
    };
    if (listing.parser === 'postback' || listing.parser === 'js') {
      return {
        ...base,
        status: 'UNHEALTHY',
        healthState: 'UNAVAILABLE',
        verifiedLive: false,
        testOutcome: 'INCONCLUSIVE',
        message: `needs_browser: ${listing.parser} listing cannot be fetched without a browser runner`,
        finalUrl: null,
        contentType: null,
        contentLength: null,
      };
    }
    try {
      const res = await this.fetchWithRetry(listing.url, {
        timeoutMs: Math.max(timeoutMs ?? 0, 10000),
        maxRetries: 0,
        methodType: 'PROBE',
        runnerMode: options.runnerMode,
        acquisitionRunner: options.acquisitionRunner,
        remoteRunner: options.remoteRunner,
        preferRemote: options.preferRemote,
      });
      const parsed = this.parseNotices(res.text, listing.url);
      const ms = Date.now() - started;
      return {
        ...base,
        status: parsed.structureIntact ? 'HEALTHY' : 'UNHEALTHY',
        healthState: parsed.structureIntact ? 'UP' : 'STRUCTURE_CHANGED',
        verifiedLive: true,
        statusCode: res.status,
        httpStatus: res.status,
        latencyMs: ms,
        durationMs: ms,
        testOutcome: parsed.structureIntact ? 'INCONCLUSIVE' : 'FAIL',
        message: parsed.structureIntact
          ? `Listing reachable (HTTP ${res.status}); ${parsed.notices.length} notices parsed`
          : `HTTP ${res.status} but expected listing structure missing`,
        discoveredCount: parsed.notices.length,
        runnerUsed: res.runnerUsed ?? 'LOCAL',
        executionOrigin: res.executionOrigin ?? 'REAL_LIVE_LOCAL',
        workerId: res.workerId ?? null,
        finalUrl: res.finalUrl,
        contentType: res.contentType ?? null,
        contentLength: res.responseBytes ?? null,
      };
    } catch (err) {
      const ms = Date.now() - started;
      const msg = (err as Error).message || String(err);
      return {
        ...base,
        status: 'UNVERIFIED',
        healthState: 'UNAVAILABLE',
        verifiedLive: false,
        testOutcome: 'INCONCLUSIVE',
        latencyMs: ms,
        durationMs: ms,
        message: `Live access unverified: ${msg}`,
        lastError: msg,
        runnerUsed: 'LOCAL',
        executionOrigin: 'REAL_LIVE_LOCAL',
        workerId: null,
        finalUrl: null,
        contentType: null,
        contentLength: null,
      };
    }
  }

  override getPageUrl(pageNumber: number, baseUrl: string): string | null {
    const listing = this.listingFor(baseUrl);
    if (listing.parser !== 's3waas') return pageNumber <= 1 ? baseUrl : null;
    if (pageNumber <= 1) return listing.url;
    return `${listing.url.replace(/\/?$/, '/')}page/${pageNumber}/`;
  }

  override extractPaginationNextUrl(htmlContent: string, currentUrl: string): string | null {
    const listing = this.listingFor(currentUrl);
    if (listing.parser !== 's3waas') return null;
    const cur = Number(currentUrl.match(/\/page\/(\d+)\/?$/)?.[1] ?? '1');
    const re = new RegExp(`href=["']([^"']*/page/${cur + 1}/?)["']`, 'i');
    const m = htmlContent.match(re);
    if (!m) return null;
    try {
      const next = new URL(m[1], currentUrl).toString();
      return isOfficialDomain(next, this.sourceId).allowed ? next : null;
    } catch {
      return null;
    }
  }

  parseNotices(content: string, currentUrl: string): ParseResult {
    const result = this.parseNoticesInner(content, currentUrl);
    this.lastStructureHash = typeof content === 'string' ? computeStructureHash(content) : null;
    this.lastStructureIntact = result.structureIntact;
    return result;
  }

  private parseNoticesInner(content: string, currentUrl: string): ParseResult {
    const listing = this.listingFor(currentUrl);
    if (!content || typeof content !== 'string') return { notices: [], structureIntact: false };
    switch (listing.parser) {
      case 's3waas':
        return this.finish(this.parseS3waas(content, currentUrl, listing));
      case 'json':
        return this.finish(this.parseJson(content, currentUrl, listing));
      case 'static':
      case 'wp_ajax':
        return this.finish(this.parseStatic(content, currentUrl, listing));
      default:
        // postback / js: a static fetch can never prove the listing; report structure missing.
        return { notices: [], structureIntact: false };
    }
  }

  private finish(r: ParseResult): ParseResult {
    const detailRequired = r.notices.length > 0 && r.notices.every((n) => n.detailRequired === true);
    return {
      ...r,
      detailRequired,
      documentFlow: detailRequired ? 'LISTING_TO_DETAIL_TO_DOCUMENT' : 'LISTING_TO_DOCUMENT',
    };
  }

  /** Whether an absolute document URL looks like a document for this listing. */
  private isDocumentUrl(url: string, listing: RegistryListing): boolean {
    const lower = url.toLowerCase();
    if (/\.pdf(?:$|[?#])/.test(lower)) return true;
    if (listing.linkPattern && lower.includes(listing.linkPattern.toLowerCase())) return true;
    return false;
  }

  private documentLinks(html: string, pageUrl: string, listing: RegistryListing): DiscoveredDocumentLink[] {
    return this.extractDocumentLinks(html, pageUrl)
      .filter((d) => this.isDocumentUrl(d.url, listing))
      .map((d) => ({ ...d, documentType: 'PDF' as const, documentDiscoveryMethod: 'DIRECT_PDF' as const }));
  }

  /** Category filter from the registry; returns false to drop a row. */
  passesFilter(text: string): boolean {
    const f = this.registryEntry.categoryFilter;
    const lower = text.toLowerCase();
    if (f.exclude?.some((k) => lower.includes(k.toLowerCase()))) return false;
    if (f.scope === 'mixed') {
      return (f.include ?? []).some((k) => lower.includes(k.toLowerCase()));
    }
    return true;
  }

  private buildNotice(params: {
    title: string;
    rowText: string;
    docs: DiscoveredDocumentLink[];
    listing: RegistryListing;
    publishedDate?: string | null;
    closingDate?: string | null;
    closingDateKind?: ListingDateKind;
    pageUrl: string;
    /** Text the registry category filter is applied to (defaults to title + row text). */
    filterText?: string;
    advertisementNumber?: string | null;
  }): NormalizedNotice | null {
    const { rowText, listing } = params;
    const title = params.title.replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!title || params.docs.length === 0) return null;
    if (!this.passesFilter(params.filterText ?? `${title} ${rowText}`)) return null;

    const cls = classifyNoticeExplainable(title, rowText);
    if (cls.category === 'IRRELEVANT_NOTICE' || cls.category === 'TENDER') return null;
    const scope = this.registryEntry.categoryFilter.scope;
    const category = cls.category === 'UNKNOWN' ? 'NOTIFICATION' : cls.category;
    const recruitmentType = cls.category === 'UNKNOWN' ? 'NEW_RECRUITMENT' : cls.recruitmentType;

    const docs = params.docs.map((d) => {
      const reclass = classifyDocumentLink(d.url, `${d.title} ${title}`, category);
      return {
        ...d,
        documentCategory: category === 'CORRIGENDUM' || category === 'ADDENDUM' ? ('CORRIGENDUM' as const) : reclass.documentCategory,
        isPrimaryNotification: false,
        classificationReason: cls.reason,
        classificationConfidence: cls.confidence,
        sourceSpecificRule: `REGISTRY_${listing.parser.toUpperCase()}`,
        pageContextText: title.slice(0, 300),
      };
    });
    // Primary document: prefer the advertisement/notification PDF over ancillary notices in the same row.
    const advtRe = /advt|advertisement|notification|विज्ञापन|विज्ञप्ति/i;
    const primaryIdx = Math.max(
      0,
      docs.findIndex((d) => advtRe.test(d.title) && !/corrigendum|शुद्धि|form|proforma|annexure|tor\b/i.test(d.title))
    );
    if (primaryIdx > 0) docs.unshift(...docs.splice(primaryIdx, 1));
    docs[0].isPrimaryNotification = true;

    const advtNo = params.advertisementNumber ?? extractListingAdvtNo(`${title} ${rowText}`);
    const appLastDate = params.closingDateKind === 'APPLICATION_LAST_DATE' ? params.closingDate ?? null : extractApplicationLastDate(rowText);
    const closingDate = appLastDate ?? params.closingDate ?? null;
    const closingDateKind: ListingDateKind = appLastDate ? 'APPLICATION_LAST_DATE' : params.closingDate ? params.closingDateKind ?? null : null;
    const publishedDate = params.publishedDate ?? extractDateFromText(rowText);
    const detail = this.deriveNoticeDetailRequirement(docs, docs[0].url);
    const hash = crypto.createHash('sha1').update(docs[0].canonicalUrl || docs[0].url).digest('hex').slice(0, 12);

    return {
      sourceId: this.sourceId,
      externalId: `${slug(this.sourceId)}-${hash}`,
      title,
      advertisementNumber: advtNo,
      category,
      isRecruitmentRelated: true,
      recruitmentType,
      publishedDate,
      closingDate,
      rawNoticeUrl: docs[0].url,
      detailUrl: detail.detailUrl,
      detailRequired: detail.detailRequired,
      detailResolved: detail.detailResolved,
      documentFlow: detail.documentFlow,
      documents: docs,
      classificationReason: cls.reason,
      confidence: cls.confidence,
      classificationConfidence: cls.confidence,
      sourceSpecificRule: `REGISTRY_${listing.parser.toUpperCase()}`,
      metadata: {
        advtNo,
        listingAdvtNo: advtNo,
        listingClosingDate: closingDate,
        listingClosingDateKind: closingDateKind,
        listingStartDate: publishedDate,
        listingId: listing.id,
        listingUrl: params.pageUrl,
        listingScope: scope === 'recruitment_page' ? 'RECRUITMENT_ONLY' : 'MIXED',
        rawRowText: rowText.slice(0, 1500),
        registryTier: this.registryEntry.tier,
      },
    };
  }

  private parseStatic(html: string, pageUrl: string, listing: RegistryListing): ParseResult {
    const lower = html.toLowerCase();
    if (!lower.includes('<a') || (!lower.includes('<html') && !lower.includes('<table') && !lower.includes('<div'))) {
      return { notices: [], structureIntact: false };
    }
    const clean = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
    const notices: NormalizedNotice[] = [];
    const seen = new Set<string>();
    const push = (n: NormalizedNotice | null) => {
      if (!n || seen.has(n.rawNoticeUrl)) return;
      seen.add(n.rawNoticeUrl);
      notices.push(n);
    };

    const mode = listing.row ?? 'auto';
    if (mode === 'table') return this.parseColumnTable(clean, pageUrl, listing);
    let rows: string[] = [];
    if (mode === 'split' && listing.rowSplit) {
      rows = clean
        .split(listing.rowSplit)
        .slice(1)
        .map((b) => b.replace(/^[^<]*?>/, ''));
    }
    if (mode === 'tr' || mode === 'auto') rows = innermost(clean, 'tr').filter((r) => !/<th\b/i.test(r));
    if ((mode === 'li' || mode === 'auto') && !rows.some((r) => this.documentLinks(r, pageUrl, listing).length > 0)) {
      rows = innermost(clean, 'li');
    }
    if (mode === 'auto' && !rows.some((r) => this.documentLinks(r, pageUrl, listing).length > 0)) {
      rows = innermost(clean, 'p').concat(innermost(clean, 'div'));
    }

    if (mode === 'link') {
      const re = /<a\b[^>]*href\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(clean)) !== null) {
        const docs = this.documentLinks(m[0], pageUrl, listing);
        if (docs.length === 0) continue;
        const text = htmlToText(m[2]);
        const tail = htmlToText(clean.slice(m.index + m[0].length, m.index + m[0].length + 200)).slice(0, 120);
        push(
          this.buildNotice({
            title: text || docs[0].title,
            rowText: `${text} ${tail}`.trim(),
            filterText: `${text} ${docs[0].url}`,
            docs,
            listing,
            pageUrl,
          })
        );
      }
    } else {
      for (const row of rows) {
        const docs = this.documentLinks(row, pageUrl, listing);
        if (docs.length === 0) continue;
        const rowText = htmlToText(row);
        const heading = mode === 'split' ? row.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i) : null;
        const title = (heading ? htmlToText(heading[1]) : rowText)
          .replace(/\b(?:Download|View|Click\s*Here|Details?)\b(?:\s*\(\s*[\d.]+\s*[KM]B\s*\))?(?:\.\.\.)?/gi, ' ')
          .replace(/^\s*\d{1,3}\s+/, '')
          .replace(/\s+/g, ' ')
          .trim();
        push(this.buildNotice({ title: title.length > 5 ? title : docs[0].title, rowText, docs, listing, pageUrl }));
      }
    }

    // A page with no document links at all is only "intact" when it clearly is a listing page.
    const intact = notices.length > 0 || EMPTY_LISTING_MARKERS.some((k) => lower.includes(k)) || this.documentLinks(clean, pageUrl, listing).length > 0;
    return { notices, structureIntact: intact };
  }

  /** Header-mapped table: one notice per OUTER row of the table whose headers match `columns`. */
  private parseColumnTable(html: string, pageUrl: string, listing: RegistryListing): ParseResult {
    const cols = listing.columns;
    if (!cols) return { notices: [], structureIntact: false };
    const thRe = /<th\b[^>]*>([\s\S]*?)<\/th>/gi;
    let tableStart = -1;
    let headers: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = thRe.exec(html)) !== null) {
      const text = htmlToText(m[1]).toLowerCase();
      if (cols.title.some((t) => text.startsWith(t.toLowerCase()))) {
        tableStart = html.lastIndexOf('<table', m.index);
        break;
      }
    }
    if (tableStart === -1) return { notices: [], structureIntact: false };
    const rows = topLevelRows(html, tableStart);
    const headerRow = rows.find((r) => /<th\b/i.test(r));
    if (!headerRow) return { notices: [], structureIntact: false };
    headers = [...headerRow.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((x) => htmlToText(x[1]).toLowerCase());
    const idx = (name?: string) => (name ? headers.findIndex((h) => h.startsWith(name.toLowerCase())) : -1);
    const iTitle = cols.title.map((t) => idx(t)).filter((i) => i >= 0);
    const iAdvt = idx(cols.advt);
    const iStart = idx(cols.start);
    const iLast = idx(cols.lastDate);
    if (iTitle.length === 0) return { notices: [], structureIntact: false };

    const notices: NormalizedNotice[] = [];
    for (const row of rows) {
      if (/<th\b/i.test(row)) continue;
      const cells = topLevelCells(row);
      const docs = this.documentLinks(row, pageUrl, listing);
      if (docs.length === 0) continue;
      const cellText = (i: number) => (i >= 0 && i < cells.length ? htmlToText(cells[i]) : '');
      const advtCell = cellText(iAdvt);
      const title = iTitle.map(cellText).filter(Boolean).join(' – ');
      const lastDate = parseDmy(cellText(iLast));
      const n = this.buildNotice({
        title: advtCell && !title.includes(advtCell) ? `${title} (Advt. No. ${advtCell})` : title,
        rowText: cells.map((_, i) => cellText(i)).join(' | '),
        docs,
        listing,
        publishedDate: parseDmy(cellText(iStart)),
        closingDate: lastDate,
        closingDateKind: lastDate ? 'APPLICATION_LAST_DATE' : null,
        advertisementNumber: /^\d{1,4}\s*\/\s*\d{2,4}$/.test(advtCell) ? advtCell.replace(/\s+/g, '') : null,
        pageUrl,
      });
      if (n) notices.push(n);
    }
    return { notices, structureIntact: true };
  }

  private parseS3waas(html: string, pageUrl: string, listing: RegistryListing): ParseResult {
    const lower = html.toLowerCase();
    if (EMPTY_LISTING_MARKERS.some((k) => lower.includes(k)) && !/<tbody[\s\S]*?<td/i.test(html)) {
      return { notices: [], structureIntact: true };
    }
    const tableMatch = html.match(/<table\b[^>]*>([\s\S]*?)<\/table>/i);
    if (!tableMatch) return { notices: [], structureIntact: false };
    const table = tableMatch[1];
    const headers = [...table.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => htmlToText(m[1]).toLowerCase());
    const col = (name: string) => headers.findIndex((h) => h.startsWith(name));
    const iTitle = col('title');
    const iDesc = col('description');
    const iStart = col('start');
    const iEnd = col('end');
    if (iTitle === -1 || iStart === -1 || iEnd === -1) return { notices: [], structureIntact: false };

    const notices: NormalizedNotice[] = [];
    const body = table.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] ?? table;
    for (const row of innermost(body, 'tr')) {
      const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
      if (cells.length < Math.max(iTitle, iStart, iEnd) + 1) continue;
      const docs = this.documentLinks(row, pageUrl, listing);
      if (docs.length === 0) continue;
      const title = htmlToText(cells[iTitle]);
      const desc = iDesc >= 0 ? htmlToText(cells[iDesc] ?? '') : '';
      const start = parseDmy(htmlToText(cells[iStart]));
      const end = parseDmy(htmlToText(cells[iEnd]));
      const n = this.buildNotice({
        title,
        rowText: `${title} ${desc}`.trim(),
        docs,
        listing,
        publishedDate: start,
        // S3WaaS "End Date" is when the notice leaves the board, not necessarily the application last date.
        closingDate: end,
        closingDateKind: 'DISPLAY_END',
        pageUrl,
      });
      if (n) {
        n.metadata.listingDisplayEndDate = end;
        notices.push(n);
      }
    }
    return { notices, structureIntact: true };
  }

  private parseJson(text: string, pageUrl: string, listing: RegistryListing): ParseResult {
    let data: unknown;
    const raw = text.trim().replace(/^\uFEFF/, '');
    try {
      data = JSON.parse(raw);
    } catch {
      // ASMX web services append a second document ({"d":null}) after the JSON array.
      const end = raw.startsWith('[') ? raw.lastIndexOf(']') : -1;
      try {
        if (end <= 0) throw new Error('not json');
        data = JSON.parse(raw.slice(0, end + 1));
      } catch {
        return { notices: [], structureIntact: false };
      }
    }
    const notices: NormalizedNotice[] = [];
    const linkHtml = (url: string, label: string) => `<a href="${url.replace(/"/g, '&quot;')}">${label}</a>`;

    if (listing.jsonProfile === 'bau') {
      const rows = Array.isArray(data) ? data : Array.isArray((data as { d?: unknown }).d) ? (data as { d: unknown[] }).d : null;
      if (!rows) return { notices: [], structureIntact: false };
      for (const r of rows as Array<Record<string, unknown>>) {
        const title = String(r.Headline ?? '').trim();
        const files = ['filepath', 'filepath1', 'filepath2', 'filepath3', 'filepath4']
          .map((k) => String(r[k] ?? ''))
          .filter((u) => u && u !== 'fl-not-show' && u !== '-');
        const docs = this.documentLinks(files.map((u) => linkHtml(u, title)).join(' '), pageUrl, listing);
        const details = String(r.Details ?? '').replace(/^-$/, '');
        const n = this.buildNotice({
          title,
          rowText: `${title} ${details}`.trim(),
          docs,
          listing,
          publishedDate: extractDateFromText(String(r.new_date ?? '')),
          pageUrl,
        });
        if (n) notices.push(n);
      }
      return { notices, structureIntact: true };
    }

    if (listing.jsonProfile === 'nitp') {
      const rows = (data as { data?: unknown }).data;
      if (!Array.isArray(rows)) return { notices: [], structureIntact: false };
      const isoFromEpoch = (v: unknown) => {
        const n = Number(v);
        if (!Number.isFinite(n) || n <= 0) return null;
        // NITP epochs are midnight IST; shift to IST before taking the calendar date.
        return new Date(n + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
      };
      for (const r of rows as Array<Record<string, unknown>>) {
        if (r.isVisible === 0) continue;
        const title = String(r.title ?? '').trim();
        const atts = Array.isArray(r.attachments) ? (r.attachments as Array<{ url?: string; caption?: string }>) : [];
        const docs = this.documentLinks(atts.map((a) => linkHtml(String(a.url ?? ''), a.caption || title)).join(' '), pageUrl, listing);
        const n = this.buildNotice({
          title,
          rowText: `${title} ${String(r.notice_sub_type ?? '')}`.trim(),
          docs,
          listing,
          publishedDate: isoFromEpoch(r.openDate ?? r.timestamp),
          closingDate: isoFromEpoch(r.closeDate),
          closingDateKind: 'NOTICE_CLOSE',
          pageUrl,
        });
        if (n) notices.push(n);
      }
      return { notices, structureIntact: true };
    }

    return { notices: [], structureIntact: false };
  }
}
