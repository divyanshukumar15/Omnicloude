/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultStructuredFields } from '../../src/backend/extraction/index.ts';
import type { StructuredRecruitmentData } from '../../src/backend/extraction/types.ts';
import { buildVerifiedSocialAlert } from '../../src/backend/wordpress/social-alert-builder.ts';
import { buildWordPressJobContent } from '../../src/backend/wordpress/content-builder.ts';
import { isOcrLookalikeAdvtMismatch } from '../../src/backend/publishing-gate/gate-rules.ts';

function set(f: StructuredRecruitmentData, key: keyof StructuredRecruitmentData, value: unknown): void {
  (f as unknown as Record<string, unknown>)[key as string] = {
    value,
    state: 'VERIFIED',
    confidence: 0.95,
    evidence: null,
  };
}

function makeFields(lastDate: string): StructuredRecruitmentData {
  const f = createDefaultStructuredFields();
  set(f, 'organization', 'BPSC');
  set(f, 'recruitment_title', 'Assistant Engineer Recruitment 2026');
  set(f, 'advertisement_number', '05/2026');
  set(f, 'total_vacancies', 120);
  set(f, 'educational_qualification', 'B.E./B.Tech');
  set(f, 'application_start_date', '2026-12-01');
  set(f, 'application_last_date', lastDate);
  set(f, 'official_notification_url', 'https://bpsc.bihar.gov.in/advt/05-2026.pdf');
  return f;
}

describe('Verified social alert builder (Telegram & WhatsApp)', () => {
  const PDF = 'https://bpsc.bihar.gov.in/advt/05-2026.pdf';

  it('refuses to emit alerts without an official http(s) URL', () => {
    const out = buildVerifiedSocialAlert({
      organization: 'BPSC',
      title: 'Test',
      fields: makeFields('2026-12-31'),
      officialNotificationUrl: 'javascript:alert(1)',
    });
    assert.equal(out.eligible, false);
    assert.equal(out.reason, 'MISSING_OFFICIAL_NOTIFICATION_URL');
    assert.equal(out.text, '');
  });

  it('formats OPEN, CLOSING_SOON, LAST_DAY, and CLOSED states honestly', () => {
    const open = buildVerifiedSocialAlert(
      { organization: 'BPSC', title: 'AE 2026', fields: makeFields('2027-01-20'), officialNotificationUrl: PDF, now: new Date('2027-01-01T05:00:00Z') },
      'TELEGRAM'
    );
    assert.equal(open.status, 'OPEN');
    assert.ok(open.text.includes('<b>Verified Official Recruitment'));
    assert.ok(open.text.includes('bpsc.bihar.gov.in'));

    const soon = buildVerifiedSocialAlert(
      { organization: 'BPSC', title: 'AE 2026', fields: makeFields('2027-01-03'), officialNotificationUrl: PDF, now: new Date('2027-01-01T05:00:00Z') },
      'WHATSAPP'
    );
    assert.equal(soon.status, 'CLOSING_SOON');
    assert.ok(soon.text.includes('*Closing Soon (2 din bache)'));

    const lastDay = buildVerifiedSocialAlert(
      { organization: 'BPSC', title: 'AE 2026', fields: makeFields('2027-01-01'), officialNotificationUrl: PDF, now: new Date('2027-01-01T05:00:00Z') },
      'TELEGRAM'
    );
    assert.equal(lastDay.status, 'LAST_DAY');
    assert.ok(lastDay.text.includes('Last Day Today!'));

    const closed = buildVerifiedSocialAlert(
      { organization: 'BPSC', title: 'AE 2026', fields: makeFields('2026-12-31'), officialNotificationUrl: PDF, now: new Date('2027-01-01T05:00:00Z') },
      'TELEGRAM'
    );
    assert.equal(closed.status, 'CLOSED');
    assert.ok(closed.text.includes('Applications Closed'));
    assert.ok(closed.text.includes('Archived Notice:'));
  });

  it('escapes HTML for Telegram messages', () => {
    const out = buildVerifiedSocialAlert(
      { organization: 'A & B <Corp>', title: 'Post > 1', fields: makeFields('2027-02-01'), officialNotificationUrl: PDF, now: new Date('2027-01-01T05:00:00Z') },
      'TELEGRAM'
    );
    assert.ok(out.text.includes('A &amp; B &lt;Corp&gt;'));
    assert.ok(out.text.includes('Post &gt; 1'));
  });
});

describe('Brand UX: Closing Soon badge & OCR advt lookalike detection', () => {
  it('renders Closing Soon and Last Day badges deterministically for open recruitments', () => {
    const soon = buildWordPressJobContent({
      sourceId: 'IN-BIHAR-BPSC',
      recruitmentId: 'r-soon',
      canonicalSourceUrl: 'https://bpsc.bihar.gov.in/notices',
      officialNotificationUrl: 'https://bpsc.bihar.gov.in/advt/05-2026.pdf',
      fields: makeFields('2027-01-03'),
      noticeCategory: 'NOTIFICATION',
      now: new Date('2027-01-01T05:00:00Z'),
    });
    assert.ok(soon.htmlContent.includes('omnihub-closing-soon'));
    assert.ok(soon.htmlContent.includes('Closing Soon: Sirf 2 din bache'));

    const today = buildWordPressJobContent({
      sourceId: 'IN-BIHAR-BPSC',
      recruitmentId: 'r-today',
      canonicalSourceUrl: 'https://bpsc.bihar.gov.in/notices',
      officialNotificationUrl: 'https://bpsc.bihar.gov.in/advt/05-2026.pdf',
      fields: makeFields('2027-01-01'),
      noticeCategory: 'NOTIFICATION',
      now: new Date('2027-01-01T05:00:00Z'),
    });
    assert.ok(today.htmlContent.includes('Last Day Today!'));

    const far = buildWordPressJobContent({
      sourceId: 'IN-BIHAR-BPSC',
      recruitmentId: 'r-far',
      canonicalSourceUrl: 'https://bpsc.bihar.gov.in/notices',
      officialNotificationUrl: 'https://bpsc.bihar.gov.in/advt/05-2026.pdf',
      fields: makeFields('2027-01-20'),
      noticeCategory: 'NOTIFICATION',
      now: new Date('2027-01-01T05:00:00Z'),
    });
    assert.ok(!far.htmlContent.includes('omnihub-closing-soon'));
  });

  it('catches WI vs W1 and O3 vs 03 OCR lookalike advertisement mismatches', () => {
    assert.equal(isOcrLookalikeAdvtMismatch('Advt. No. WI/2026', 'W1/2026'), true);
    assert.equal(isOcrLookalikeAdvtMismatch('O3/2026', '03/2026'), true);
    assert.equal(isOcrLookalikeAdvtMismatch('03/2026', '03/2026'), false);
    assert.equal(isOcrLookalikeAdvtMismatch('29/2026', '31/2026'), false);
  });
});
