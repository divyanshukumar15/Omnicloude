/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultStructuredFields } from '../../src/backend/extraction/index.ts';
import type { StructuredRecruitmentData } from '../../src/backend/extraction/types.ts';
import {
  buildVerifiedBoxHtml,
  buildWordPressJobContent,
  formatIstDate,
} from '../../src/backend/wordpress/content-builder.ts';
import { DEFAULT_CORRECTIONS_URL, getPublicSiteConfig } from '../../src/backend/wordpress/site-config.ts';
import type { WordPressBuildContentInput } from '../../src/backend/wordpress/types.ts';

const NOW = new Date(Date.UTC(2026, 11, 8, 5, 0, 0)); // 2026-12-08 10:30 IST
const PDF = 'https://bpsc.bihar.gov.in/advt/05-2026.pdf';

function set(f: StructuredRecruitmentData, key: keyof StructuredRecruitmentData, value: unknown): void {
  (f as unknown as Record<string, unknown>)[key as string] = {
    value,
    state: 'VERIFIED',
    confidence: 0.95,
    evidence: null,
  };
}

function jobFields(overrides: Partial<Record<keyof StructuredRecruitmentData, unknown>> = {}): StructuredRecruitmentData {
  const f = createDefaultStructuredFields();
  set(f, 'organization', 'Bihar Public Service Commission');
  set(f, 'recruitment_title', 'Assistant Engineer Recruitment 2026');
  set(f, 'advertisement_number', '05/2026');
  set(f, 'total_vacancies', 120);
  set(f, 'age_min', 21);
  set(f, 'age_max', 37);
  set(f, 'application_start_date', '2026-12-01');
  set(f, 'application_last_date', '2026-12-31');
  set(f, 'official_notification_url', PDF);
  for (const [k, v] of Object.entries(overrides)) set(f, k as keyof StructuredRecruitmentData, v);
  return f;
}

function build(overrides: Partial<WordPressBuildContentInput> = {}) {
  return buildWordPressJobContent({
    sourceId: 'IN-BIHAR-BPSC',
    recruitmentId: 'r-bpsc-1',
    canonicalSourceUrl: 'https://bpsc.bihar.gov.in/notices',
    officialNotificationUrl: PDF,
    fields: jobFields(),
    noticeCategory: 'NOTIFICATION',
    now: NOW,
    sourceBodyName: 'Bihar Public Service Commission (BPSC)',
    verifiedAt: '2026-12-08T20:15:00.000Z', // 09 Dec 2026 01:45 IST
    siteConfig: { logoUrl: null, correctionsUrl: DEFAULT_CORRECTIONS_URL },
    ...overrides,
  });
}

function allJsonLd(html: string): Array<Record<string, any>> {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

describe('Phase-1 trust: verified box', () => {
  it('renders the green verified box first in the article with source, button, domain and IST date', () => {
    const html = build().htmlContent;
    const box = /<div class="omnihub-verified-box"[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
    assert.ok(box, 'verified box present');
    assert.ok(box.includes('border:2px solid #1a7f37'), 'green border (inline style)');
    assert.ok(box.includes('Official source se verified'));
    assert.ok(box.includes('<strong>Source:</strong> Bihar Public Service Commission (BPSC)'));
    assert.ok(box.includes(`href="${PDF}"`));
    assert.ok(box.includes('>Official Notification Dekhein</a>'));
    assert.ok(box.includes('>bpsc.bihar.gov.in</a>'));
    assert.ok(box.includes('href="https://bpsc.bihar.gov.in"'));
    assert.ok(box.includes('<strong>Last verified:</strong> 09 Dec 2026 (IST)'), 'IST calendar date');
    assert.ok(!/<style/i.test(html), 'no <style> tags');
    // Box comes before the lead paragraph.
    assert.ok(html.indexOf('omnihub-verified-box') < html.indexOf('omnihub-lead'));
    assert.ok(html.indexOf('<article') < html.indexOf('omnihub-verified-box'));
  });

  it('falls back to the extracted organization when no source body name is known', () => {
    const html = build({ sourceBodyName: null }).htmlContent;
    assert.ok(html.includes('<strong>Source:</strong> Bihar Public Service Commission</p>'));
  });

  it('omits "Last verified" when no fetched/verified timestamp is stored (never invents one)', () => {
    for (const verifiedAt of [null, undefined, '', 'not-a-date']) {
      const html = build({ verifiedAt }).htmlContent;
      assert.ok(html.includes('omnihub-verified-box'));
      assert.ok(!html.includes('Last verified'), `no date for ${String(verifiedAt)}`);
    }
  });

  it('renders a neutral "source pending verification" note when the official URL is missing', () => {
    const fields = jobFields({ official_notification_url: null });
    const out = build({ fields, officialNotificationUrl: null, canonicalSourceUrl: null });
    assert.ok(!out.htmlContent.includes('omnihub-verified-box'));
    assert.ok(!out.htmlContent.includes('Official source se verified'));
    assert.ok(out.htmlContent.includes('omnihub-source-pending'));
    assert.ok(out.htmlContent.includes('Source pending verification'));
  });

  it('never links a non-http official URL; shows the pending note instead', () => {
    const html = buildVerifiedBoxHtml({
      officialNotificationUrl: 'javascript:alert(1)',
      sourceBodyName: 'X',
      verifiedAt: null,
    }).join('\n');
    assert.ok(!html.includes('javascript:'));
    assert.ok(html.includes('omnihub-source-pending'));
  });

  it('escapes source names and URLs', () => {
    const html = buildVerifiedBoxHtml({
      officialNotificationUrl: 'https://ssc.gov.in/a.pdf?x="><script>alert(1)</script>',
      sourceBodyName: 'SSC <img src=x onerror=alert(1)> & "Co"',
      verifiedAt: '2026-12-01T00:00:00Z',
    }).join('\n');
    assert.ok(!html.includes('<script>'));
    assert.ok(!html.includes('<img'));
    assert.ok(html.includes('SSC &lt;img src=x onerror=alert(1)&gt; &amp; &quot;Co&quot;'));
  });

  it('formatIstDate handles IST day boundary and SQLite-style UTC timestamps', () => {
    assert.equal(formatIstDate('2026-12-08T18:29:00Z'), '08 Dec 2026');
    assert.equal(formatIstDate('2026-12-08T18:30:00Z'), '09 Dec 2026');
    assert.equal(formatIstDate('2026-12-08 18:30:00'), '09 Dec 2026');
    assert.equal(formatIstDate('garbage'), null);
    assert.equal(formatIstDate(null), null);
  });
});

describe('Phase-1 trust: important dates / links', () => {
  it('renders only rows for fields that exist', () => {
    const html = build().htmlContent;
    const block = /<div class="omnihub-quick-dates"[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
    assert.ok(block.includes('Important Dates / Links'));
    assert.ok(block.includes('<strong>Apply Start:</strong> 01/12/2026'));
    assert.ok(block.includes('<strong>Last Date:</strong> 31/12/2026'));
    assert.ok(!block.includes('Exam Date'), 'no exam date field -> no row');
    assert.ok(!block.includes('Apply Online'), 'no apply url -> no row');
    assert.ok(block.includes(`href="${PDF}"`));
  });

  it('includes exam date and apply link when present', () => {
    const fields = jobFields({ exam_date: '2027-02-14', official_application_url: 'https://onlinebpsc.bihar.gov.in/' });
    const block = /<div class="omnihub-quick-dates"[\s\S]*?<\/div>/.exec(build({ fields }).htmlContent)?.[0] ?? '';
    assert.ok(block.includes('<strong>Exam Date:</strong> 14/02/2027'));
    assert.ok(block.includes('href="https://onlinebpsc.bihar.gov.in/"'));
  });

  it('is omitted when no date or apply-link field exists', () => {
    const fields = jobFields({ application_start_date: null, application_last_date: null });
    assert.ok(!build({ fields }).htmlContent.includes('omnihub-quick-dates'));
  });
});

describe('Phase-1 trust: structured data', () => {
  it('emits publisher Organization JSON-LD alongside JobPosting; logo omitted unless configured', () => {
    const lds = allJsonLd(build().htmlContent);
    const org = lds.find((l) => l['@type'] === 'Organization')!;
    const job = lds.find((l) => l['@type'] === 'JobPosting')!;
    assert.equal(org.name, 'OmniHub Daily');
    assert.equal(org.url, 'https://omnihubdaily.com');
    assert.ok(!('logo' in org));
    assert.equal(job.hiringOrganization['@type'], 'Organization');
    assert.equal(job.hiringOrganization.name, 'Bihar Public Service Commission');
    assert.equal(job.directApply, false);
    assert.equal(job.validThrough, '2026-12-31T23:59:59+05:30');
  });

  it('includes the logo when configured', () => {
    const lds = allJsonLd(build({ siteConfig: { logoUrl: 'https://omnihubdaily.com/logo.png' } }).htmlContent);
    assert.equal(lds.find((l) => l['@type'] === 'Organization')!.logo, 'https://omnihubdaily.com/logo.png');
  });

  it('Organization JSON-LD is present even on non-recruitment notices', () => {
    const lds = allJsonLd(build({ noticeCategory: 'ADMIT_CARD' }).htmlContent);
    assert.equal(lds.length, 1);
    assert.equal(lds[0]['@type'], 'Organization');
  });

  it('JobPosting omits validThrough when the last date is unknown', () => {
    const out = build({ fields: jobFields({ application_last_date: null }) });
    const job = allJsonLd(out.htmlContent).find((l) => l['@type'] === 'JobPosting')!;
    assert.equal(out.jobPostingStatus, 'ELIGIBLE');
    assert.ok(!('validThrough' in job));
    assert.equal(job.directApply, false);
  });

  it('hiringOrganization falls back to the source body when the organization field is missing', () => {
    const out = build({ fields: jobFields({ organization: null }) });
    const job = allJsonLd(out.htmlContent).find((l) => l['@type'] === 'JobPosting')!;
    assert.equal(job.hiringOrganization.name, 'Bihar Public Service Commission (BPSC)');
  });
});

describe('Phase-1 trust: corrections line and idempotency', () => {
  it('ends the article with the corrections link (default URL)', () => {
    const html = build().htmlContent;
    assert.ok(html.includes(`Galti dikhe? <a href="${DEFAULT_CORRECTIONS_URL}"`));
    assert.ok(html.indexOf('omnihub-corrections') < html.indexOf('</article>'));
  });

  it('CORRECTIONS_URL is configurable with a safe default', () => {
    assert.equal(getPublicSiteConfig({}).correctionsUrl, 'https://omnihubdaily.com/corrections');
    assert.equal(getPublicSiteConfig({ CORRECTIONS_URL: 'https://omnihubdaily.com/sudhar' }).correctionsUrl, 'https://omnihubdaily.com/sudhar');
    assert.equal(getPublicSiteConfig({ CORRECTIONS_URL: 'javascript:alert(1)' }).correctionsUrl, DEFAULT_CORRECTIONS_URL);
    assert.equal(getPublicSiteConfig({}).logoUrl, null);
    const html = build({ siteConfig: { correctionsUrl: 'https://omnihubdaily.com/sudhar' } }).htmlContent;
    assert.ok(html.includes('href="https://omnihubdaily.com/sudhar"'));
  });

  it('payload hash is deterministic and only changes when rendered content changes', () => {
    const a = build().payloadHash;
    assert.equal(a, build().payloadHash);
    // Same IST day, different time of fetch -> same content -> same hash (no needless update).
    assert.equal(a, build({ verifiedAt: '2026-12-09T10:00:00.000Z' }).payloadHash);
    // Different verification day -> content changed -> hash changes.
    assert.notEqual(a, build({ verifiedAt: '2026-12-10T10:00:00.000Z' }).payloadHash);
  });
});
