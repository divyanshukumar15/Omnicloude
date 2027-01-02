/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createDefaultStructuredFields } from '../../src/backend/extraction/index.ts';
import type { StructuredRecruitmentData } from '../../src/backend/extraction/types.ts';
import { buildWordPressJobContent } from '../../src/backend/wordpress/content-builder.ts';
import { decideJobPosting, todayInIndia } from '../../src/backend/wordpress/job-posting-schema.ts';
import { GoogleIndexingClient, wordpressServiceAccountLoader } from '../../src/backend/wordpress/google-indexing-client.ts';

const NOW = new Date('2026-12-08T05:00:00Z'); // 10:30 IST

function set<T>(f: StructuredRecruitmentData, key: keyof StructuredRecruitmentData, value: T): void {
  (f as unknown as Record<string, { value: unknown; state: string; confidence: number }>)[key as string] = {
    value,
    state: 'VERIFIED',
    confidence: 0.95,
    evidence: null,
  } as never;
}

function jobFields(overrides: Partial<Record<keyof StructuredRecruitmentData, unknown>> = {}): StructuredRecruitmentData {
  const f = createDefaultStructuredFields();
  set(f, 'organization', 'Bihar Staff Selection Commission');
  set(f, 'recruitment_title', 'Inter Level Combined Competitive Exam 2026');
  set(f, 'advertisement_number', '05/26');
  set(f, 'total_vacancies', 1200);
  set(f, 'age_min', 18);
  set(f, 'age_max', 37);
  set(f, 'educational_qualification', '12th pass');
  set(f, 'application_start_date', '2026-12-01');
  set(f, 'application_last_date', '2026-12-31');
  set(f, 'official_notification_url', 'https://bssc.bihar.gov.in/advt.pdf');
  for (const [k, v] of Object.entries(overrides)) set(f, k as keyof StructuredRecruitmentData, v);
  return f;
}

function build(fields: StructuredRecruitmentData, noticeCategory = 'NOTIFICATION', now = NOW) {
  return buildWordPressJobContent({
    sourceId: 'IN-BIHAR-BSSC',
    recruitmentId: 'r1',
    canonicalSourceUrl: 'https://bssc.bihar.gov.in/notice',
    officialNotificationUrl: 'https://bssc.bihar.gov.in/advt.pdf',
    fields,
    noticeCategory,
    now,
  });
}

function allJsonLd(html: string): Array<Record<string, any>> {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

/** The JobPosting JSON-LD block (the publisher Organization block is present on every post). */
function extractJsonLd(html: string): Record<string, any> | null {
  return allJsonLd(html).find((ld) => ld['@type'] === 'JobPosting') ?? null;
}

describe('JobPosting schema', () => {
  it('IST day boundary', () => {
    assert.equal(todayInIndia(new Date('2026-12-08T19:00:00Z')), '2026-12-09');
  });

  it('open single-job recruitment gets valid JobPosting', () => {
    const out = build(jobFields());
    assert.equal(out.hasJobPosting, true);
    const ld = extractJsonLd(out.htmlContent)!;
    assert.equal(ld['@type'], 'JobPosting');
    assert.equal(ld.datePosted, '2026-12-01');
    assert.equal(ld.validThrough, '2026-12-31T23:59:59+05:30');
    assert.equal(ld.hiringOrganization.name, 'Bihar Staff Selection Commission');
    assert.equal(ld.jobLocation.address.addressRegion, 'Bihar');
    assert.equal(ld.jobLocation.address.addressCountry, 'IN');
    assert.equal(ld.totalJobOpenings, 1200);
    assert.ok(!out.htmlContent.includes('Applications Closed'));
  });

  for (const cat of ['ADMIT_CARD', 'RESULT', 'ANSWER_KEY', 'SYLLABUS', 'EXAM_NOTICE', 'CORRIGENDUM']) {
    it(`${cat} never gets JobPosting`, () => {
      const out = build(jobFields(), cat);
      assert.equal(out.hasJobPosting, false);
      assert.equal(extractJsonLd(out.htmlContent), null);
      assert.equal(out.jobPostingStatus, 'NOT_RECRUITMENT');
    });
  }

  it('multi-post notification gets no JobPosting', () => {
    const out = build(jobFields({ post_names: ['Clerk', 'Stenographer'] }));
    assert.equal(out.jobPostingStatus, 'MULTI_POST');
    assert.equal(extractJsonLd(out.htmlContent), null);
  });

  it('missing start date gets no JobPosting (datePosted must be deterministic)', () => {
    const f = jobFields();
    f.application_start_date = { ...f.application_start_date, value: null };
    assert.equal(build(f).jobPostingStatus, 'MISSING_FIELDS');
  });

  it('expired: page kept, Applications Closed shown, archived box & PDF label, no schema, no apply steps', () => {
    const out = build(jobFields(), 'NOTIFICATION', new Date('2027-01-02T05:00:00Z'));
    assert.equal(out.jobPostingStatus, 'EXPIRED');
    assert.equal(out.hasJobPosting, false);
    assert.ok(out.htmlContent.includes('omnihub-verified-box--closed'));
    assert.ok(out.htmlContent.includes('Applications Closed'));
    assert.ok(out.htmlContent.includes('View Archived Notice (Closed)'));
    assert.ok(!out.htmlContent.includes('Official Notification Dekhein'));
    assert.ok(!out.htmlContent.includes('>Download PDF<'));
    assert.ok(!out.htmlContent.includes('<h2>How to Apply</h2>'));
    assert.ok(!out.htmlContent.includes('<summary style="cursor:pointer;font-weight:600;font-size:17px;">How to Apply</summary>'));
    assert.equal(extractJsonLd(out.htmlContent), null);
  });

  it('open recruitment wraps How to Apply and FAQ in collapsible details accordions', () => {
    const out = build(jobFields());
    assert.ok(out.htmlContent.includes('<details class="omnihub-accordion"'));
    assert.ok(out.htmlContent.includes('>How to Apply</summary>'));
    assert.ok(out.htmlContent.includes('>FAQ ('));
  });

  it('payload hash stable for the same day', () => {
    assert.equal(build(jobFields()).payloadHash, build(jobFields()).payloadHash);
  });

  it('script content cannot break out of the tag', () => {
    const out = build(jobFields({ recruitment_title: 'Post </script><script>alert(1)' }));
    assert.ok(!/<\/script><script>alert/.test(out.htmlContent));
  });

  it('central sources get All-India JobPosting; unknown sources get none', () => {
    const central = decideJobPosting({ fields: jobFields(), sourceId: 'IN-CENTRAL-SSC', isNoticeDoc: false, now: NOW });
    assert.equal(central.status, 'ELIGIBLE');
    assert.equal((central.jsonLd as any).jobLocation.address.addressRegion, 'India');
    assert.equal((central.jsonLd as any).jobLocation.address.addressCountry, 'IN');

    const unknown = decideJobPosting({ fields: jobFields(), sourceId: 'CUSTOM-PORTAL-XYZ', isNoticeDoc: false, now: NOW });
    assert.equal(unknown.status, 'MISSING_FIELDS');
  });
});

describe('GoogleIndexingClient', () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = { client_email: 'bot@x.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };

  function fakeFetch(calls: Array<{ url: string; body: string }>, publishStatus = 200) {
    return async (url: string, init: { body: string }) => {
      calls.push({ url, body: init.body });
      const isToken = url.includes('oauth2');
      const status = isToken ? 200 : publishStatus;
      return {
        ok: status < 300,
        status,
        json: async () => (isToken ? { access_token: 'tok', expires_in: 3600 } : {}),
        text: async () => 'err',
      };
    };
  }

  it('disabled by default', async () => {
    const c = GoogleIndexingClient.fromEnv({});
    assert.equal((await c.notify('https://omnihubdaily.com/x/')).status, 'DISABLED');
  });

  it('sends URL_UPDATED with a signed JWT and reuses the token', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const c = new GoogleIndexingClient({ enabled: true, serviceAccount: sa, dailyCap: 10, fetchImpl: fakeFetch(calls) as never, now: () => NOW });
    assert.equal((await c.notify('https://omnihubdaily.com/a/')).status, 'SENT');
    assert.equal((await c.notify('https://omnihubdaily.com/b/')).status, 'SENT');
    assert.equal(calls.filter((x) => x.url.includes('oauth2')).length, 1);
    const assertion = new URLSearchParams(calls[0].body).get('assertion')!;
    assert.equal(assertion.split('.').length, 3);
    assert.deepEqual(JSON.parse(calls[1].body), { url: 'https://omnihubdaily.com/a/', type: 'URL_UPDATED' });
  });

  it('respects the daily cap and stops after a 429', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const c = new GoogleIndexingClient({ enabled: true, serviceAccount: sa, dailyCap: 1, fetchImpl: fakeFetch(calls) as never, now: () => NOW });
    assert.equal((await c.notify('https://omnihubdaily.com/a/')).status, 'SENT');
    assert.equal((await c.notify('https://omnihubdaily.com/b/')).status, 'CAPPED');

    const c2 = new GoogleIndexingClient({ enabled: true, serviceAccount: sa, dailyCap: 50, fetchImpl: fakeFetch([], 429) as never, now: () => NOW });
    assert.equal((await c2.notify('https://omnihubdaily.com/a/')).status, 'FAILED');
    assert.equal((await c2.notify('https://omnihubdaily.com/b/')).status, 'CAPPED');
  });

  it('loads the key lazily from WordPress, sends with it, and retries a failed load only after 10 min', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    let loads = 0;
    let fail = true;
    let t = NOW.getTime();
    const c = new GoogleIndexingClient({
      enabled: true,
      serviceAccount: null,
      dailyCap: 10,
      fetchImpl: fakeFetch(calls) as never,
      now: () => new Date(t),
      loadServiceAccount: async () => {
        loads += 1;
        if (fail) throw new Error('HTTP 404');
        return sa;
      },
    });
    assert.equal((await c.notify('https://omnihubdaily.com/a/')).status, 'FAILED');
    fail = false;
    assert.equal((await c.notify('https://omnihubdaily.com/b/')).status, 'FAILED');
    assert.equal(loads, 1);
    t += 11 * 60 * 1000;
    assert.equal((await c.notify('https://omnihubdaily.com/c/')).status, 'SENT');
    assert.equal((await c.notify('https://omnihubdaily.com/d/')).status, 'SENT');
    assert.equal(loads, 2);
  });

  it('WordPress loader calls the admin route with basic auth and keeps only email + key', async () => {
    const seen: Array<{ url: string; auth: string }> = [];
    const f = async (url: string, init: { headers: Record<string, string> }) => {
      seen.push({ url, auth: init.headers.Authorization });
      return { ok: true, status: 200, json: async () => ({ ...sa, extra: 'x' }), text: async () => '' };
    };
    assert.equal(wordpressServiceAccountLoader({ OMNIHUB_WP_URL: 'https://omnihubdaily.com' }), undefined);
    const load = wordpressServiceAccountLoader(
      { OMNIHUB_WP_URL: 'https://omnihubdaily.com/', OMNIHUB_WP_USERNAME: 'u', OMNIHUB_WP_APP_PASSWORD: 'p w' },
      f as never,
    )!;
    assert.deepEqual(await load(), sa);
    assert.equal(seen[0].url, 'https://omnihubdaily.com/wp-json/omnihub/v1/indexing-key');
    assert.equal(seen[0].auth, `Basic ${Buffer.from('u:p w').toString('base64')}`);
  });

  it('fromEnv uses WordPress only when opted in and no local key is set', async () => {
    const env = { GOOGLE_INDEXING_ENABLED: 'true', OMNIHUB_WP_URL: 'https://omnihubdaily.com', OMNIHUB_WP_USERNAME: 'u', OMNIHUB_WP_APP_PASSWORD: 'p' };
    assert.equal((await GoogleIndexingClient.fromEnv(env).notify('https://omnihubdaily.com/a/')).status, 'DISABLED');
  });
});
