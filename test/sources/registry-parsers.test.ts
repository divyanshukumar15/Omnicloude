/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Parser tests on REAL page captures of Bihar official portals (taken 2026-12-09/10, see
 * test/sources/fixtures). Every document link a parser returns must be on the source's strict
 * allowlist from the registry.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sourceRegistry } from '../../src/backend/ingestion/adapters/registry.ts';
import { isHostAllowedForSource } from '../../src/backend/ingestion/discovery/official-domains.ts';
import {
  extractListingAdvtNo,
  extractApplicationLastDate,
  parseDmy,
} from '../../src/backend/ingestion/adapters/generic/config-driven.adapter.ts';
import type { NormalizedNotice } from '../../src/backend/ingestion/discovery/types.ts';

const FIX = path.resolve(import.meta.dirname, 'fixtures');
const read = (f: string) => fs.readFileSync(path.join(FIX, f), 'utf8');

function parse(sourceId: string, fixture: string, url: string) {
  const adapter = sourceRegistry.get(sourceId);
  assert.ok(adapter, `adapter registered for ${sourceId}`);
  return adapter!.parseNotices(read(fixture), url);
}

function assertAllDocsAllowed(sourceId: string, notices: NormalizedNotice[]) {
  for (const n of notices) {
    assert.ok(n.documents.length > 0, `notice has a document: ${n.title}`);
    for (const d of n.documents) {
      assert.ok(isHostAllowedForSource(d.url, sourceId), `${d.url} must be on the ${sourceId} allowlist`);
    }
  }
}

describe('Bihar registry parsers (real captures)', () => {
  it('S3WaaS district listing (Araria): rows, start/end dates, CDN PDFs under the district hash only', () => {
    const url = 'https://araria.nic.in/notice_category/recruitment/';
    const r = parse('IN-BIHAR-DIST-ARARIA', 's3waas-district-araria.html', url);
    assert.equal(r.structureIntact, true);
    assert.ok(r.notices.length >= 2, `expected rows, got ${r.notices.length}`);
    const first = r.notices[0];
    assert.match(first.title, /One-Stop Centre/);
    assert.equal(first.publishedDate, '2026-12-03');
    assert.equal(first.closingDate, '2027-01-02');
    // S3WaaS "End Date" is a display end date, never treated as the application last date.
    assert.equal(first.metadata.listingClosingDateKind, 'DISPLAY_END');
    assert.match(first.documents[0].url, /^https:\/\/cdn\.s3waas\.gov\.in\/s368ce199ec2c5517597ce0a4d89620f55\/uploads\//);
    assertAllDocsAllowed('IN-BIHAR-DIST-ARARIA', r.notices);
  });

  it('S3WaaS pagination: next page link /page/2/ is followed, other generated pages are not invented', () => {
    const adapter = sourceRegistry.get('IN-BIHAR-DIST-ARARIA')!;
    const url = 'https://araria.nic.in/notice_category/recruitment/';
    assert.equal(adapter.extractPaginationNextUrl(read('s3waas-district-araria.html'), url), `${url}page/2/`);
    assert.equal(adapter.getPageUrl(3, url), `${url}page/3/`);
    const csbc = sourceRegistry.get('IN-BIHAR-CSBC')!;
    assert.equal(csbc.getPageUrl(2, 'https://csbc.bihar.gov.in/'), null);
  });

  it('S3WaaS empty listing ("no notice matched") is a VALID empty listing, not a structure change', () => {
    const r = parse('IN-BIHAR-DIST-PATNA', 's3waas-district-patna-empty.html', 'https://patna.nic.in/notice_category/recruitment/');
    assert.equal(r.structureIntact, true);
    assert.equal(r.notices.length, 0);
  });

  it('S3WaaS district court (Patna civil court) uses cdnbbsr host restricted to the court hash', () => {
    const r = parse('IN-BIHAR-DCOURT-PATNA', 's3waas-dcourt-patna.html', 'https://patna.dcourts.gov.in/notice-category/recruitments/');
    assert.equal(r.structureIntact, true);
    assert.ok(r.notices.length >= 3);
    assertAllDocsAllowed('IN-BIHAR-DCOURT-PATNA', r.notices);
    assert.ok(r.notices.every((n) => n.documents[0].url.includes('/s3ec05a18630ab1c3b9f14454cf70dc711/')));
  });

  it('S3WaaS district (Bhagalpur): off-allowlist links on the page (tourism.bihar.gov.in) never become documents', () => {
    const r = parse('IN-BIHAR-DIST-BHAGALPUR', 's3waas-district-bhagalpur.html', 'https://bhagalpur.nic.in/notice_category/recruitment/');
    assert.equal(r.structureIntact, true);
    for (const n of r.notices) {
      for (const d of n.documents) assert.ok(!d.url.includes('tourism.bihar.gov.in'));
    }
    assertAllDocsAllowed('IN-BIHAR-DIST-BHAGALPUR', r.notices);
  });

  it('CSBC home table: date + subject rows, Advt. No. parsed, PDFs with spaces encoded', () => {
    const r = parse('IN-BIHAR-CSBC', 'csbc-home.html', 'https://csbc.bihar.gov.in/');
    assert.equal(r.structureIntact, true);
    assert.ok(r.notices.length >= 20);
    const n = r.notices[0];
    assert.equal(n.advertisementNumber, '02/2025');
    assert.equal(n.publishedDate, '2026-10-17');
    assert.equal(n.documents[0].url, 'https://csbc.bihar.gov.in/Advt/Notice-02-2025-17-10-2026.pdf');
    assert.ok(r.notices.every((x) => !/%20%20/.test(x.documents[0].url)));
    assertAllDocsAllowed('IN-BIHAR-CSBC', r.notices);
  });

  it('BSSC NoticeBoard (custom adapter): rows parsed, onlinebssc.com never a document host', () => {
    const r = parse('IN-BIHAR-BSSC', 'bssc-noticeboard.html', 'https://bssc.bihar.gov.in/NoticeBoard.htm');
    assert.equal(r.structureIntact, true);
    assert.ok(r.notices.length >= 20);
    assert.equal(r.notices[0].metadata.advtNo, '03/25');
    for (const n of r.notices) for (const d of n.documents) assert.ok(!/onlinebssc\.com/.test(d.url), d.url);
    assertAllDocsAllowed('IN-BIHAR-BSSC', r.notices);
  });

  it('SHSB advertisement table: one notice per row, advertisement PDF chosen as primary, raw-IP links rejected', () => {
    const r = parse('IN-BIHAR-SHSB', 'shsb-advertisement.html', 'https://shs.bihar.gov.in/Advertisement');
    assert.equal(r.structureIntact, true);
    assert.ok(r.notices.length >= 5, `got ${r.notices.length}`);
    const n = r.notices[0];
    assert.match(n.title, /SPECIALIST DOCTORS/i);
    assert.match(n.documents[0].url, /\/shs\/advertisement\/1785486104\.pdf$/);
    assert.equal(n.advertisementNumber, '03/2026');
    for (const x of r.notices) for (const d of x.documents) assert.ok(!/164\.100\.130\.11/.test(d.url));
    assertAllDocsAllowed('IN-BIHAR-SHSB', r.notices);
  });

  it('Vidhan Sabha recruitment advertisements: titles + Advt. No.', () => {
    const r = parse('IN-BIHAR-VIDHAN-SABHA', 'vidhansabha-recruitment.html', 'https://vidhansabha.bihar.gov.in/Recruitment%20Advertisment.html');
    assert.equal(r.structureIntact, true);
    assert.ok(r.notices.length >= 10);
    assert.match(r.notices[0].title, /Junior Secretariat Assistant/);
    assert.equal(r.notices[0].advertisementNumber, '01/2026');
    assertAllDocsAllowed('IN-BIHAR-VIDHAN-SABHA', r.notices);
  });

  it('BTSC header-mapped table: advt no column and explicit Application Last Date', () => {
    const r = parse('IN-BIHAR-BTSC', 'btsc-recruitment.html', 'https://btsc.bihar.gov.in/recruitment');
    assert.equal(r.structureIntact, true);
    assert.equal(r.notices.length, 10);
    const n = r.notices[0];
    assert.equal(n.advertisementNumber, '30/2026');
    assert.match(n.title, /SCIENTIFIC ASSISTANT/);
    assert.equal(n.publishedDate, '2026-09-25');
    assert.equal(n.closingDate, '2026-10-24');
    assert.equal(n.metadata.listingClosingDateKind, 'APPLICATION_LAST_DATE');
    assertAllDocsAllowed('IN-BIHAR-BTSC', r.notices);
  });

  it('BPSC admin-ajax JSON (custom adapter): advertisements with PDFs under /wp-content/uploads/BPSC_content/', () => {
    const url =
      'https://bpsc.bihar.gov.in/wp-admin/admin-ajax.php?action=fetch_category_data&category=advertisement&subcategory=all&year=all&page=1&post_per_page=50&page_group=home';
    const r = parse('IN-BIHAR-BPSC', 'bpsc-ajax.json', url);
    assert.equal(r.structureIntact, true);
    assert.ok(r.notices.length >= 10);
    assert.equal(r.notices[0].advertisementNumber, '27/2026');
    assert.ok(r.notices[0].documents.some((d) => d.url.includes('/wp-content/uploads/BPSC_content/Notices/')));
    assertAllDocsAllowed('IN-BIHAR-BPSC', r.notices);
  });

  it('BAU ASMX JSON: tolerates the trailing {"d":null} document and rejects localhost file paths', () => {
    const r = parse('IN-BIHAR-BAU', 'bau.json', 'https://www.bausabour.ac.in/webServices/WebService1.asmx/fetch_job_notice_details');
    assert.equal(r.structureIntact, true);
    assert.ok(r.notices.length >= 50);
    for (const n of r.notices) for (const d of n.documents) assert.ok(!/localhost/.test(d.url));
    assertAllDocsAllowed('IN-BIHAR-BAU', r.notices);
  });

  it('NIT Patna JSON: S3 attachment host allowed for NITP only, close date from epoch (IST)', () => {
    const r = parse('IN-BIHAR-NIT-PATNA', 'nitp.json', 'https://admin.nitp.ac.in/api/notice?type=job');
    assert.equal(r.structureIntact, true);
    assert.ok(r.notices.length >= 5);
    const n = r.notices[0];
    assert.match(n.title, /Part-Time Coaches/);
    assert.equal(n.closingDate, '2026-12-14');
    assert.equal(n.metadata.listingClosingDateKind, 'NOTICE_CLOSE');
    assertAllDocsAllowed('IN-BIHAR-NIT-PATNA', r.notices);
    assert.equal(
      isHostAllowedForSource('https://nitp-database-s3.s3.ap-south-1.amazonaws.com/notices/x.pdf', 'IN-BIHAR-BAU'),
      false
    );
  });

  it('garbage / redesigned pages report structure missing', () => {
    assert.equal(parse('IN-BIHAR-DIST-ARARIA', 'bau.json', 'https://araria.nic.in/notice_category/recruitment/').structureIntact, false);
    const a = sourceRegistry.get('IN-BIHAR-NIT-PATNA')!;
    assert.equal(a.parseNotices('<html>maintenance</html>', 'https://admin.nitp.ac.in/api/notice?type=job').structureIntact, false);
  });

  it('postback/js sources are never parsed as healthy', () => {
    const a = sourceRegistry.get('IN-BIHAR-BSPHCL')!;
    assert.equal(a.parseNotices('<html><a href="x.pdf">x</a></html>', 'https://www.bsphcl.co.in/Recruitment.aspx').structureIntact, false);
  });

  it('helpers: advt no, application last date, DMY validation', () => {
    assert.equal(extractListingAdvtNo('Important Notice-Ref.:Advt. No.-05/2025: Regarding'), '05/2025');
    assert.equal(extractListingAdvtNo('आवश्यक सूचना - विज्ञापन संख्या- 02/2025 (निजी सहायक)'), '02/2025');
    assert.equal(extractListingAdvtNo('no number here'), null);
    assert.equal(extractApplicationLastDate('Last date for submission of application: 15.01.2027'), '2027-01-15');
    assert.equal(extractApplicationLastDate('Hiring (Closing Date 2026-12-15 )'), '2026-12-15');
    assert.equal(parseDmy('31/02/2026'), null);
    assert.equal(parseDmy('05-12-26'), '2026-12-05');
  });
  it('BCECEB mixed filter drops counselling rank/stray-vacancy rounds but keeps recruitment', () => {
    const adapter = sourceRegistry.get('IN-BIHAR-BCECEB') as unknown as { passesFilter(t: string): boolean };
    assert.equal(typeof adapter.passesFilter, 'function');
    assert.equal(adapter.passesFilter('OPENING AND CLOSING RANK OF UGMAC[AYUSH]-2026 STRAY VACANCY ROUND-1 Paramedical'), false);
    assert.equal(adapter.passesFilter('UGMAC-2026 Stray Vacancy Round seat allotment result'), false);
    assert.equal(adapter.passesFilter('Advertisement for recruitment to the post of Programmer (contract basis)'), true);
    assert.equal(adapter.passesFilter('विज्ञापन संख्या 01/2026 नियुक्ति हेतु'), true);
  });
});
