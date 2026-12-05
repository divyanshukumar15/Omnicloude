/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BaseSourceAdapter } from '../base-adapter.ts';
import { validateTargetUrl, SecurityViolationError } from '../../../security/url-security.ts';
import { classifyNetworkOrHttpError } from '../../discovery/network-error-classifier.ts';
import { configureGlobalFetchDispatcher, resolveConnectionTimeoutMs } from '../../discovery/http-dispatcher.ts';
import { isOfficialDomain } from '../../discovery/official-domains.ts';
import { IngestionError } from '../../types.ts';
import type {
  NormalizedNotice,
  DiscoveredDocumentLink,
  RetryDiagnosticEntry,
  StructuredFetchDiagnostic,
} from '../../discovery/types.ts';
import {
  extractAdvertisementNumber,
  extractDateFromText,
  isRecruitmentRelated,
} from '../../discovery/classifier.ts';

export interface BpscNoticeClassificationResult {
  rule: string;
  category: NormalizedNotice['category'];
  recruitmentType: NormalizedNotice['recruitmentType'];
  isRecruitmentRelated: boolean;
  reason: string;
  confidence: number;
}

export class BpscSourceAdapter extends BaseSourceAdapter {
  readonly sourceId = 'IN-BIHAR-BPSC';
  readonly name = 'Bihar Public Service Commission (BPSC)';
  readonly jurisdiction = 'BIHAR' as const;
  readonly baseUrl = 'https://bpsc.bihar.gov.in';
  override readonly adapterVersion = '2.0.0';

  /**
   * BPSC moved to a WordPress portal (bpsc.bihar.gov.in) in 2026. The advertisement
   * table is filled by a POST to admin-ajax.php (action=fetch_category_data). The
   * query string of this URL is sent as the POST form body by fetchWithRetry below.
   */
  static readonly AJAX_LISTING_URL =
    'https://bpsc.bihar.gov.in/wp-admin/admin-ajax.php?action=fetch_category_data&category=advertisement&subcategory=all&year=all&page=1&post_per_page=50&page_group=home';

  override getFallbackEndpoints(): string[] {
    return [BpscSourceAdapter.AJAX_LISTING_URL, 'https://bpsc.bihar.gov.in'];
  }

  override async fetchWithRetry(
    targetUrl: string,
    options: Parameters<BaseSourceAdapter['fetchWithRetry']>[1] = {}
  ): ReturnType<BaseSourceAdapter['fetchWithRetry']> {
    if (!targetUrl.includes('/wp-admin/admin-ajax.php')) {
      return super.fetchWithRetry(targetUrl, options);
    }

    const u = new URL(targetUrl);
    const endpoint = `${u.origin}${u.pathname}`;
    const timeoutMs = Math.min(Math.max(options?.timeoutMs ?? 20000, 5000), 30000);
    const connectionTimeoutMs = resolveConnectionTimeoutMs(timeoutMs, options?.connectionTimeoutMs);
    const maxRetries = Math.min(Math.max(options?.maxRetries ?? 2, 0), 3);
    const maxRedirectHops = Math.min(Math.max(options?.maxRedirectHops ?? 5, 0), 10);
    const body = new URLSearchParams();
    u.searchParams.forEach((v, k) => body.append(k, v));
    const dispatcher = await configureGlobalFetchDispatcher(timeoutMs, connectionTimeoutMs);

    let attemptsUsed = 0;
    let retriesUsed = 0;
    const retryReasons: string[] = [];
    const retryDiagnostics: RetryDiagnosticEntry[] = [];
    const attemptDiagnostics: StructuredFetchDiagnostic[] = [];
    let lastDiagnostic: StructuredFetchDiagnostic | null = null;
    let lastError: Error | null = null;
    const started = Date.now();

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      attemptsUsed++;
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () =>
          controller.abort(
            Object.assign(new Error(`Request timeout after ${timeoutMs}ms`), {
              name: 'TimeoutError',
              code: 'ETIMEDOUT',
            })
          ),
        timeoutMs
      );

      try {
        let currentUrl = endpoint;
        let hops = 0;
        const redirectChain = [endpoint];
        let response: Response | null = null;

        // Same SSRF policy as the base adapter: validate every hop and refuse any
        // redirect that leaves the official domain, before reading the body.
        while (hops <= maxRedirectHops) {
          await validateTargetUrl(currentUrl, { allowHttp: false });
          if (hops > 0 && !isOfficialDomain(currentUrl, this.sourceId).allowed) {
            throw new SecurityViolationError(
              `Redirected to unapproved domain: ${currentUrl}`,
              'DOMAIN_NOT_ALLOWED'
            );
          }
          response = await fetch(currentUrl, {
            method: 'POST',
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 OmniHub-GovJobs/1.1',
              Accept: 'application/json, text/javascript, */*; q=0.01',
              'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
              'X-Requested-With': 'XMLHttpRequest',
              Referer: 'https://bpsc.bihar.gov.in/advertisement/',
            },
            body: body.toString(),
            ...(dispatcher ? { dispatcher } : {}),
          } as unknown as RequestInit);
          if ([301, 302, 303, 307, 308].includes(response.status)) {
            hops++;
            if (hops > maxRedirectHops) {
              throw new SecurityViolationError(
                `Exceeded redirect limit of ${maxRedirectHops}`,
                'SSRF_BLOCKED'
              );
            }
            const location = response.headers.get('location');
            if (!location) {
              throw new IngestionError('Redirect response missing Location header', 'DOWNLOAD_FAILED');
            }
            currentUrl = new URL(location, currentUrl).toString();
            redirectChain.push(currentUrl);
            continue;
          }
          break;
        }

        clearTimeout(timeoutId);
        if (!response) {
          throw new IngestionError('No HTTP response received', 'SOURCE_UNAVAILABLE');
        }

        if (response.status === 401 || response.status === 403) {
          const diag = classifyNetworkOrHttpError({
            httpStatus: response.status,
            requestUrl: targetUrl,
            timeoutMs,
            connectionTimeoutMs,
            attempt,
            maxAttempts: maxRetries + 1,
            retryDelayMs: 0,
          });
          diag.errorMessage = `Access blocked by official portal (HTTP ${response.status})`;
          attemptDiagnostics.push(diag);
          lastDiagnostic = diag;
          this.lastStatus = 'ACCESS_BLOCKED';
          throw new IngestionError(
            `Access blocked by official portal (HTTP ${response.status})`,
            'SOURCE_UNAVAILABLE',
            {
              status: response.status,
              httpStatus: response.status,
              url: targetUrl,
              attemptsUsed,
              retriesUsed,
              retryReasons,
              retryDiagnostics,
              attemptDiagnostics,
              lastDiagnostic: diag,
              errorType: diag.errorType,
              errorCode: diag.errorCode,
              errorName: diag.errorName,
              errorMessage: diag.errorMessage,
            },
            false
          );
        }

        if (response.status === 404) {
          const diag = classifyNetworkOrHttpError({
            httpStatus: 404,
            requestUrl: targetUrl,
            timeoutMs,
            connectionTimeoutMs,
            attempt,
            maxAttempts: maxRetries + 1,
            retryDelayMs: 0,
          });
          diag.errorMessage = `Official URL not found (HTTP 404): ${currentUrl}`;
          attemptDiagnostics.push(diag);
          lastDiagnostic = diag;
          throw new IngestionError(
            `Official URL not found (HTTP 404): ${currentUrl}`,
            'SOURCE_UNAVAILABLE',
            {
              status: 404,
              httpStatus: 404,
              url: currentUrl,
              attemptsUsed,
              retriesUsed,
              retryReasons,
              retryDiagnostics,
              attemptDiagnostics,
              lastDiagnostic: diag,
              errorType: diag.errorType,
              errorCode: diag.errorCode,
              errorName: diag.errorName,
              errorMessage: diag.errorMessage,
            },
            false
          );
        }

        if (response.status >= 500 && attempt < maxRetries) {
          const diag = classifyNetworkOrHttpError({
            httpStatus: response.status,
            requestUrl: targetUrl,
            timeoutMs,
            connectionTimeoutMs,
            attempt,
            maxAttempts: maxRetries + 1,
            retryDelayMs: 0,
          });
          lastDiagnostic = diag;
          attemptDiagnostics.push(diag);
          retriesUsed++;
          retryReasons.push(diag.errorType);
          retryDiagnostics.push({
            attempt: attempt + 1,
            maxAttempts: maxRetries + 1,
            reason: diag.errorType,
            statusCode: response.status,
            delayMs: 0,
            errorType: diag.errorType,
            errorCode: diag.errorCode,
            httpStatus: response.status,
          });
          continue;
        }

        const text = await response.text();
        return {
          status: response.status,
          text,
          finalUrl: currentUrl,
          attemptsUsed,
          retriesUsed,
          retryReasons,
          retryDiagnostics,
          attemptDiagnostics,
          retryDiagnosticsUnavailable: undefined,
          contentType: response.headers.get('content-type') || 'application/json',
          redirectChain,
          responseBytes: Buffer.byteLength(text, 'utf8'),
          responseTimeMs: Date.now() - started,
          runnerUsed: 'LOCAL' as any,
          executionOrigin: 'REAL_LIVE_LOCAL' as any,
          workerId: null,
          executionTimestamp: new Date().toISOString(),
        } as unknown as Awaited<ReturnType<BaseSourceAdapter['fetchWithRetry']>>;
      } catch (err) {
        clearTimeout(timeoutId);
        lastError = err as Error;
        const httpStatus =
          err instanceof IngestionError && typeof (err.details as any)?.httpStatus === 'number'
            ? ((err.details as any).httpStatus as number)
            : null;
        const diag = classifyNetworkOrHttpError({
          error: err,
          httpStatus,
          requestUrl: targetUrl,
          timeoutMs,
          connectionTimeoutMs,
          attempt,
          maxAttempts: maxRetries + 1,
          retryDelayMs: 0,
        });
        lastDiagnostic = diag;
        attemptDiagnostics.push(diag);

        const permanent =
          diag.errorType === 'SSRF_BLOCKED' ||
          diag.errorType === 'DOMAIN_NOT_ALLOWED' ||
          diag.errorType === 'INVALID_URL' ||
          diag.errorType === 'HTTP_403' ||
          diag.errorType === 'HTTP_404';

        if (diag.retryable && !permanent && attempt < maxRetries) {
          retriesUsed++;
          retryReasons.push(diag.errorType);
          retryDiagnostics.push({
            attempt: attempt + 1,
            maxAttempts: maxRetries + 1,
            reason: diag.errorType,
            statusCode: diag.httpStatus ?? null,
            delayMs: 0,
            errorType: diag.errorType,
            errorCode: diag.errorCode,
            httpStatus: diag.httpStatus,
          });
          continue;
        }

        throw new IngestionError(
          err instanceof Error ? err.message : `BPSC ajax listing fetch failed: ${String(err)}`,
          err instanceof IngestionError ? err.code : 'SOURCE_UNAVAILABLE',
          {
            url: targetUrl,
            timeoutMs,
            connectionTimeoutMs,
            attemptsUsed,
            retriesUsed,
            retryReasons,
            retryDiagnostics,
            attemptDiagnostics,
            lastDiagnostic: diag,
            errorType: diag.errorType,
            errorCode: diag.errorCode,
            errorName: diag.errorName,
            errorMessage: diag.errorMessage,
            httpStatus: diag.httpStatus,
            status: diag.httpStatus,
          },
          diag.retryable
        );
      }
    }

    throw new IngestionError(
      lastError?.message ?? 'BPSC ajax listing fetch failed',
      'SOURCE_UNAVAILABLE',
      {
        url: targetUrl,
        attemptsUsed,
        retriesUsed,
        retryReasons,
        retryDiagnostics,
        attemptDiagnostics,
        lastDiagnostic,
      },
      false
    );
  }

  /** Parses the admin-ajax JSON listing into notices. */
  private parseAjaxListing(json: any, currentUrl: string) {
    const posts: any[] = Array.isArray(json?.data?.posts) ? json.data.posts : [];
    const notices: NormalizedNotice[] = [];
    const strip = (h: string) =>
      String(h || '').replace(/<[^>]+>/g, ' ').replace(/&#8216;|&#8217;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    let index = 1;
    for (const p of posts) {
      const f = p && typeof p.fields === 'object' && !Array.isArray(p.fields) ? p.fields : null;
      if (!f) continue;
      const advtRaw = strip(f.home_advertisement_no || '');
      const subject = strip(f.home_subject_details || '');
      const linksHtml = String(f.home_view_download || '');
      const docLinks = this.extractDocumentLinks(linksHtml, currentUrl);
      if (docLinks.length === 0) continue;
      const linkLabels = strip(linksHtml);
      const advtNo = this.extractBpscAdvtNumber(advtRaw) ?? (advtRaw.replace(/[()]/g, '').trim() || null);
      const subjectClean = subject.replace(/^for\s+(the\s+)?(post|posts)\s+of\s+/i, '').replace(/^for\s+/i, '');
      const title = `BPSC Recruitment ${advtRaw ? advtRaw.replace(/[()]/g, '').trim() + ' - ' : ''}${subjectClean}`.slice(0, 300);
      const ctx = `${advtRaw} ${subject} ${linkLabels} ${p.subcategory || ''} ${p.category || ''}`;
      const classification = this.classifyBpscNotice(title, ctx);
      if (!classification.isRecruitmentRelated) continue;
      // Put the actual Advertisement PDF first.
      const anchorTitles: string[] = [];
      linksHtml.replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href, inner) => {
        anchorTitles.push(`${href}|||${strip(inner)}`);
        return '';
      });
      const labelFor = (url: string) => {
        const hit = anchorTitles.find((a) => a.startsWith(url + '|||') || url.endsWith(a.split('|||')[0].split('/').pop() || '#'));
        return hit ? hit.split('|||')[1] : '';
      };
      const sorted = [...docLinks].sort((a, b) => {
        const rank = (u: string) => {
          const l = labelFor(u);
          if (/^\s*(advertisement|विज्ञापन)/i.test(l)) return 0;
          if (!l && /advertisement/i.test(u)) return 1;
          return 2;
        };
        const la = rank(a.url);
        const lb = rank(b.url);
        return la - lb;
      });
      const categorizedDocs: DiscoveredDocumentLink[] = sorted.map((d, i) => ({
        ...d,
        title: labelFor(d.url) || d.title,
        isPrimaryNotification: i === 0 && d.documentType === 'PDF',
        documentCategory: classification.category === 'CORRIGENDUM' ? 'CORRIGENDUM' : 'RECRUITMENT_NOTIFICATION',
        classificationReason: classification.reason,
        classificationConfidence: classification.confidence,
        sourceSpecificRule: classification.rule,
      }));
      const detailReq = this.deriveNoticeDetailRequirement(categorizedDocs, categorizedDocs[0].url);
      const publishedDate = f.home_date ? String(f.home_date) : extractDateFromText(String(p.date || ''));
      notices.push({
        sourceId: this.sourceId,
        externalId: `bpsc-${advtNo ? advtNo.replace(/[^0-9A-Za-z]+/g, '-') : `notice-${index}`}-${String(publishedDate || '').replace(/-/g, '')}`,
        title,
        advertisementNumber: advtNo,
        category: classification.category,
        isRecruitmentRelated: true,
        recruitmentType: classification.recruitmentType,
        publishedDate,
        closingDate: null,
        rawNoticeUrl: categorizedDocs[0].url,
        detailUrl: detailReq.detailUrl,
        detailRequired: detailReq.detailRequired,
        detailResolved: detailReq.detailResolved,
        documentFlow: detailReq.documentFlow,
        documents: categorizedDocs,
        classificationReason: classification.reason,
        confidence: classification.confidence,
        classificationConfidence: classification.confidence,
        sourceSpecificRule: classification.rule,
        metadata: { advtNo, rawRowText: ctx.slice(0, 1000), bpscRule: classification.rule, subcategory: p.subcategory || null, listing: 'ajax' },
      });
      index++;
    }
    return {
      notices,
      structureIntact: json?.success === true && Array.isArray(json?.data?.posts),
      detailRequired: false,
      documentFlow: 'LISTING_TO_DOCUMENT' as const,
    };
  }

  /**
   * Applies source-specific classification rules for BPSC bilingual portal notices.
   */
  classifyBpscNotice(title: string, contextText: string): BpscNoticeClassificationResult {
    const combined = `${title} ${contextText}`.toLowerCase();

    // 1. Tenders / E-Procurement / Quotation
    if (
      combined.includes('निविदा') ||
      combined.includes('tender') ||
      combined.includes('quotation') ||
      combined.includes('वाहन') ||
      combined.includes('maintenance')
    ) {
      return {
        rule: 'BPSC_TENDER_REJECT',
        category: 'IRRELEVANT_NOTICE',
        recruitmentType: 'IRRELEVANT',
        isRecruitmentRelated: false,
        reason: 'Commercial tender or administrative procurement notice (निविदा)',
        confidence: 0.98,
      };
    }

    // 2. Corrigenda / Amendment / Date Extension (शुद्धिपत्र / संशोधन / तिथि विस्तार)
    if (
      combined.includes('शुद्धिपत्र') ||
      combined.includes('शुद्धि-पत्र') ||
      combined.includes('संशोधन') ||
      combined.includes('corrigendum') ||
      combined.includes('amendment') ||
      combined.includes('addendum') ||
      combined.includes('तिथि विस्तार') ||
      combined.includes('extension of date')
    ) {
      return {
        rule: 'BPSC_CORRIGENDUM',
        category: 'CORRIGENDUM',
        recruitmentType: combined.includes('विस्तार') || combined.includes('extension') ? 'EXTENSION' : 'CORRIGENDUM',
        isRecruitmentRelated: true,
        reason: 'BPSC Corrigendum or application extension notice (शुद्धिपत्र / तिथि विस्तार)',
        confidence: 0.95,
      };
    }

    // 3. Results & Cut-off Marks (परीक्षाफल)
    if (
      combined.includes('परीक्षाफल') ||
      combined.includes('final result') ||
      combined.includes('results:') ||
      combined.includes('cut-off marks') ||
      combined.includes('marks sheet')
    ) {
      return {
        rule: 'BPSC_RESULT',
        category: 'RESULT',
        recruitmentType: 'RECRUITMENT_UPDATE',
        isRecruitmentRelated: true,
        reason: 'BPSC examination result or merit list publication (परीक्षाफल)',
        confidence: 0.95,
      };
    }

    // 4. Answer Key (उत्तर पुस्तिका / कुंजी)
    if (
      combined.includes('answer key') ||
      combined.includes('उत्तर पुस्तिका') ||
      combined.includes('औपबंधिक उत्तर') ||
      combined.includes('provisional answer key')
    ) {
      return {
        rule: 'BPSC_ANSWER_KEY',
        category: 'ANSWER_KEY',
        recruitmentType: 'RECRUITMENT_UPDATE',
        isRecruitmentRelated: true,
        reason: 'BPSC provisional or final answer key notice',
        confidence: 0.95,
      };
    }

    // 5. Admit Cards (प्रवेश पत्र)
    if (
      combined.includes('प्रवेश पत्र') ||
      combined.includes('admit card') ||
      combined.includes('e-admit')
    ) {
      return {
        rule: 'BPSC_ADMIT_CARD',
        category: 'ADMIT_CARD',
        recruitmentType: 'RECRUITMENT_UPDATE',
        isRecruitmentRelated: true,
        reason: 'BPSC e-admit card download notice (प्रवेश पत्र)',
        confidence: 0.95,
      };
    }

    // 6. Exam Programme / Interview Schedule (परीक्षा कार्यक्रम)
    if (
      combined.includes('परीक्षा कार्यक्रम') ||
      combined.includes('examination programme') ||
      combined.includes('interview program') ||
      combined.includes('time table')
    ) {
      return {
        rule: 'BPSC_EXAM_PROGRAMME',
        category: 'EXAM_NOTICE',
        recruitmentType: 'RECRUITMENT_UPDATE',
        isRecruitmentRelated: true,
        reason: 'BPSC examination or interview programme schedule (परीक्षा कार्यक्रम)',
        confidence: 0.93,
      };
    }

    // 7. Authoritative Recruitment Advertisement (विज्ञापन संख्या / Important Notice & Advertisement)
    if (
      combined.includes('विज्ञापन संख्या') ||
      combined.includes('advertisement') ||
      combined.includes('advt no') ||
      combined.includes('संयुक्त प्रतियोगिता परीक्षा') ||
      combined.includes('combined competitive') ||
      combined.includes('school teacher') ||
      combined.includes('headmaster') ||
      combined.includes('recruitment')
    ) {
      return {
        rule: 'BPSC_RECRUITMENT_ADVT',
        category: 'NOTIFICATION',
        recruitmentType: 'NEW_RECRUITMENT',
        isRecruitmentRelated: true,
        reason: 'Authoritative BPSC recruitment advertisement or vacancy notice (विज्ञापन संख्या)',
        confidence: 0.95,
      };
    }

    return {
      rule: 'BPSC_GENERIC_NOTICE',
      category: 'NOTIFICATION',
      recruitmentType: 'NEW_RECRUITMENT',
      isRecruitmentRelated: true,
      reason: 'General BPSC official notice',
      confidence: 0.85,
    };
  }

  /**
   * Extracts BPSC advertisement numbers in Hindi or English (e.g. 26/2026, 05/2026).
   */
  extractBpscAdvtNumber(text: string): string | null {
    const patterns = [
      /(?:Advt\.?\s*No\.?|विज्ञापन\s*संख्या)\s*([0-9]{1,3}\/[0-9]{4})/i,
      /([0-9]{1,3}\/[0-9]{4})/i,
    ];

    for (const pat of patterns) {
      const match = text.match(pat);
      if (match) {
        return match[1].trim();
      }
    }
    return extractAdvertisementNumber(text, this.sourceId);
  }

  parseNotices(htmlContent: string, currentUrl: string): {
    notices: NormalizedNotice[];
    structureIntact: boolean;
    detailRequired?: boolean;
    documentFlow?: 'LISTING_TO_DOCUMENT' | 'LISTING_TO_DETAIL_TO_DOCUMENT';
  } {
    if (!htmlContent || typeof htmlContent !== 'string') {
      return {
        notices: [],
        structureIntact: false,
        detailRequired: false,
        documentFlow: 'LISTING_TO_DOCUMENT',
      };
    }

    const trimmed = htmlContent.trim();
    if (trimmed.startsWith('{')) {
      try {
        return this.parseAjaxListing(JSON.parse(trimmed), currentUrl);
      } catch {
        return { notices: [], structureIntact: false, detailRequired: false, documentFlow: 'LISTING_TO_DOCUMENT' };
      }
    }

    const lower = htmlContent.toLowerCase();
    if (
      lower.includes('<app-root') &&
      !lower.includes('<table') &&
      !lower.includes('<a ')
    ) {
      return {
        notices: [],
        structureIntact: false,
        detailRequired: false,
        documentFlow: 'LISTING_TO_DOCUMENT',
      };
    }

    const hasStructure =
      lower.includes('<table') ||
      lower.includes('bpsc') ||
      lower.includes('bihar') ||
      lower.includes('important notice') ||
      lower.includes('advertisement') ||
      lower.includes('विज्ञापन');

    if (!hasStructure) {
      return {
        notices: [],
        structureIntact: false,
        detailRequired: false,
        documentFlow: 'LISTING_TO_DOCUMENT',
      };
    }

    const notices: NormalizedNotice[] = [];
    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>|<li[^>]*>\s*(<a[^>]+\.pdf[\s\S]*?)<\/li>/gi;
    let rowMatch: RegExpExecArray | null;
    let index = 1;

    while ((rowMatch = rowRegex.exec(htmlContent)) !== null) {
      const rowHtml = rowMatch[1] ?? rowMatch[2] ?? '';
      if (rowHtml.includes('<th')) continue;

      const docLinks = this.extractDocumentLinks(rowHtml, currentUrl);
      if (docLinks.length === 0) continue;

      const rowText = rowHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const cleanedRowTitle = rowText
        .replace(/\b(?:Download\s*(?:PDF)?|Notification\s*(?:PDF)?|Notice\s*(?:PDF)?|View\s*Details|Click\s*Here)\b/gi, '')
        .trim();

      const title = cleanedRowTitle.length > 5 ? cleanedRowTitle : (docLinks[0].title || rowText.slice(0, 120));
      const classification = this.classifyBpscNotice(title, rowText);

      if (!classification.isRecruitmentRelated) continue;

      const advtNo = this.extractBpscAdvtNumber(rowText);
      const publishedDate = extractDateFromText(rowText);

      const categorizedDocs: DiscoveredDocumentLink[] = docLinks.map((d) => ({
        ...d,
        isPrimaryNotification: d.documentType === 'PDF',
        documentCategory: classification.category === 'CORRIGENDUM' ? 'CORRIGENDUM' : 'RECRUITMENT_NOTIFICATION',
        classificationReason: classification.reason,
        classificationConfidence: classification.confidence,
        sourceSpecificRule: classification.rule,
      }));

      const detailReq = this.deriveNoticeDetailRequirement(categorizedDocs, docLinks[0].url);

      notices.push({
        sourceId: this.sourceId,
        externalId: `bpsc-${advtNo ? advtNo.replace(/\//g, '-') : `notice-${index}`}`,
        title,
        advertisementNumber: advtNo,
        category: classification.category,
        isRecruitmentRelated: true,
        recruitmentType: classification.recruitmentType,
        publishedDate,
        closingDate: null,
        rawNoticeUrl: docLinks[0].url,
        detailUrl: detailReq.detailUrl,
        detailRequired: detailReq.detailRequired,
        detailResolved: detailReq.detailResolved,
        documentFlow: detailReq.documentFlow,
        documents: categorizedDocs,
        classificationReason: classification.reason,
        confidence: classification.confidence,
        classificationConfidence: classification.confidence,
        sourceSpecificRule: classification.rule,
        metadata: {
          advtNo,
          rawRowText: rowText,
          bpscRule: classification.rule,
        },
      });
      index++;
    }

    const detailRequired =
      notices.length > 0 &&
      notices.some((n) => n.detailRequired === true) &&
      !notices.some((n) => n.detailRequired === false);
    const documentFlow = detailRequired
      ? ('LISTING_TO_DETAIL_TO_DOCUMENT' as const)
      : ('LISTING_TO_DOCUMENT' as const);

    return {
      notices,
      structureIntact: true,
      detailRequired,
      documentFlow,
    };
  }
}
