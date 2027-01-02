import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRecruitmentLead, isWeakRecruitmentTitle, buildNoticeLead, tidyLongValue, NOT_IN_NOTICE, buildNoticeSectionsHtml } from '../../src/backend/wordpress/notice-insights.ts';

test('expired walk-in lead never reads as live', () => {
  const lead = buildNoticeLead('WALK_IN' as any, 'NIT Patna', { interviewDate: '01/01/2020' } as any);
  assert.match(lead, /ho chuka hai/);
  assert.doesNotMatch(lead, /jaari kar di hai/);
});
test('closed answer key lead says objection closed', () => {
  assert.match(buildNoticeLead('ANSWER_KEY' as any, 'SSC', { objectionEnd: '01/01/2020' } as any), /band ho chuki/);
});
test('upcoming walk-in lead names the date', () => {
  assert.match(buildNoticeLead('WALK_IN' as any, 'NIT Patna', { interviewDate: '01/01/2099' } as any), /01\/01\/2099/);
});
test('long OCR qualification is tidied and shortened', () => {
  const raw = 'The candidates shall have Ph.D degree in relevant /equivalent discipline with first class in preceding degree , if specifically not mentioned. ' + 'x '.repeat(200);
  const t = tidyLongValue(raw);
  assert.ok(t.length < 300);
  assert.doesNotMatch(t, / ,| \//);
  assert.match(t, /official PDF/);
});
test('walk-in unknown fields use the standard not-in-notice wording', () => {
  const html = buildNoticeSectionsHtml({ kind: 'WALK_IN' as any, facts: {} as any, organization: 'NIT Patna', noticeTitle: 'x', officialSite: '', notificationUrl: '' }).join('');
  assert.ok(html.includes(NOT_IN_NOTICE));
  assert.ok(!html.includes('Notice me nahi di gayi'));
});

test('closed recruitment lead is Hinglish and says form closed', () => {
  const l = buildRecruitmentLead({ organization: 'DM Sitamarhi', vacancies: '178', lastDate: '31/07/2020' });
  assert.match(l, /band ho chuka/);
  assert.doesNotMatch(l, /has released/);
});
test('weak recruitment titles are detected', () => {
  assert.ok(isWeakRecruitmentTitle('समाहरणालय, सीतामढ़ी', 'District Administration, Sitamarhi'));
  assert.ok(isWeakRecruitmentTitle('Official Recruitment Notification', 'X'));
  assert.ok(isWeakRecruitmentTitle('Posts', 'Staff Selection Commission'));
  assert.ok(!isWeakRecruitmentTitle('02 कम्प्यूटर ऑपरेटर के चयन हेतु', 'District Administration, Saran'));
});

test('resolveOfficialPortalUrl replaces S3/S3WaaS CDN hosts with real official portal', async () => {
  const { resolveOfficialPortalUrl } = await import('../../src/backend/wordpress/content-builder.ts');
  assert.equal(
    resolveOfficialPortalUrl(
      'IN-BIHAR-NIT-PATNA',
      'https://nitp-database-s3.s3.ap-south-1.amazonaws.com/notices/default/abc.pdf',
      'https://nitp-database-s3.s3.ap-south-1.amazonaws.com/notices/default/abc.pdf'
    ),
    'https://www.nitp.ac.in'
  );
  assert.equal(
    resolveOfficialPortalUrl(
      'IN-BIHAR-DCOURT-KAIMUR',
      'https://cdnbbsr.s3waas.gov.in/s3ec044/uploads/2026/11/x.pdf',
      'https://cdnbbsr.s3waas.gov.in/s3ec044/uploads/2026/11/x.pdf'
    ),
    'https://kaimur.dcourts.gov.in'
  );
  assert.equal(
    resolveOfficialPortalUrl('IN-CENTRAL-SSC', 'https://ssc.gov.in/api/a.pdf', 'https://ssc.gov.in/notice'),
    'https://ssc.gov.in'
  );
});

test('buildSeoSlug produces concise keyword-rich slug instead of UUID identity hash', async () => {
  const { buildSeoSlug } = await import('../../src/backend/wordpress/content-builder.ts');
  const slug = buildSeoSlug(
    'SSC Stenographer Grade C & D 2026 Result Out: Skill Test ke liye Shortlist',
    'omnihub-in-central-ssc-rec-5741885f192de4df2fa2dfdd-4aad98dd2b10'
  );
  assert.ok(slug.startsWith('ssc-stenographer-grade-c-and-d-2026-result'));
  assert.ok(!slug.includes('omnihub-in-central'));
  assert.ok(slug.length <= 68);
});

test('resolveOfficialPortalUrl replaces cdn.s3waas.gov.in with district NIC portal', async () => {
  const { resolveOfficialPortalUrl } = await import('../../src/backend/wordpress/content-builder.ts');
  assert.equal(
    resolveOfficialPortalUrl(
      'IN-BIHAR-DIST-SARAN',
      'https://cdn.s3waas.gov.in/s3a49e94/uploads/2026/12/x.pdf',
      'https://cdn.s3waas.gov.in/s3a49e94/uploads/2026/12/x.pdf'
    ),
    'https://saran.nic.in'
  );
});

test('walk-in key details displays extracted vacancy count when provided', () => {
  const html = buildNoticeSectionsHtml({
    kind: 'WALK_IN' as any,
    facts: { interviewDate: '12/01/2027' } as any,
    organization: 'IGIMS Patna',
    noticeTitle: 'Senior Residency',
    officialSite: 'https://www.igims.org',
    notificationUrl: 'https://www.igims.org/notice.pdf',
    totalVacancies: '2',
  }).join('');
  assert.match(html, /<th>Vacancy<\/th><td>2<\/td>/);
  assert.ok(!html.includes(NOT_IN_NOTICE + '</td></tr><tr><th>Age Limit'));
});

test('Kruti Dev converter transliterates legacy Hindi notice text and leaves English intact', async () => {
  const { convertLegacyHindiText, krutiDevToUnicode } = await import('../../src/backend/ingestion/extraction/kruti-dev.ts');
  assert.match(krutiDevToUnicode('fcgkj'), /बिहार/);
  const eng = convertLegacyHindiText('Staff Selection Commission Recruitment Notice 2027');
  assert.equal(eng.converted, false);
});

test('extractOfflineApplicationDetails extracts mode, address, envelope, fee DD, and grounded documents only', async () => {
  const { extractOfflineApplicationDetails, buildOfflineDetailsSectionHtml } = await import('../../src/backend/wordpress/notice-insights.ts');
  const samplePdf = [
    'Candidates should send their duly filled application form by Speed Post to The Registrar, Sample Institute, Patna 800014.',
    'The envelope should be superscribed as "Application for Junior Assistant".',
    'Application fee by Demand Draft of Rs. 500 in favour of Director payable at Patna.',
    'Attach self-attested copies of educational marksheets, caste certificate, two recent passport size photographs and Aadhaar ID proof.',
  ].join(' ');

  const facts = extractOfflineApplicationDetails(samplePdf);
  assert.equal(facts.submissionMode, 'Speed Post');
  assert.match(facts.submissionAddress || '', /Sample Institute.*800014/);
  assert.match(facts.envelopeSubject || '', /Application for Junior Assistant/);
  assert.match(facts.offlineFeeMode || '', /Demand Draft.*Patna/i);
  assert.ok(facts.requiredDocuments && facts.requiredDocuments.length >= 4);
  // Must NOT invent unmentioned documents like Medical Council registration or NOC
  assert.ok(!facts.requiredDocuments.some((d) => /Council Registration|NOC/i.test(d)));

  const html = buildOfflineDetailsSectionHtml({
    facts,
    kind: 'RECRUITMENT',
    notificationUrl: 'https://example.gov.in/notice.pdf',
    includeSteps: true,
  }).join('\n');
  assert.match(html, /Offline Form Guide/);
  assert.match(html, /Zaroori Documents Checklist/);
  assert.match(html, /Form Fill aur Submit karne ka Aasaan Tareeka/);
  assert.match(html, /Sample Institute, Patna 800014/);
});

test('normalizePdfText fixes ligatures/spacing and isValidAdvtNumber rejects bogus values', async () => {
  const { normalizePdfText, isValidAdvtNumber, extractNoticeFacts } = await import('../../src/backend/wordpress/notice-insights.ts');
  assert.equal(normalizePdfText('Compe\u019f\u019fve Examina\u0275on \ufb01nal \ufb02ow'), 'Competitive Examination final flow');
  assert.equal(normalizePdfText('Walk - in:Interview:'), 'Walk-in Interview');
  assert.equal(isValidAdvtNumber('2'), false);
  assert.equal(isValidAdvtNumber('12'), false);
  assert.equal(isValidAdvtNumber('Refer Official Notification'), false);
  assert.equal(isValidAdvtNumber('N/A'), false);
  assert.equal(isValidAdvtNumber('SCI/IGIMS/GO/116/2026'), true);
  assert.equal(isValidAdvtNumber('07/2025'), true);

  const wf = extractNoticeFacts('WALK_IN', 'Date of Walk-in: The interview has been fixed on 31.12.2026 at 2:00 PM at Director Chamber.');
  assert.equal(wf.interviewDate, '31/12/2026');
});

test('WordPressRestClient pre-publish QA guard normalizes ligatures and blocks corrupted payloads', async () => {
  const { WordPressRestClient } = await import('../../src/backend/wordpress/wordpress-client.ts');
  const client = new WordPressRestClient({
    baseUrl: 'http://127.0.0.1:9999',
    username: 'u',
    appPassword: 'p',
    nodeEnv: 'test',
  });
  await assert.rejects(
    () =>
      client.createPost({
        externalIdentityKey: 'omnihub-test-bad-title',
        slug: 'omnihub-test-bad-title',
        title: 'Untitled',
        content: '<p>ok</p>',
        status: 'draft',
        sourceId: 'IN-TEST',
        recruitmentId: 'rec-1',
        canonicalSourceUrl: 'https://example.gov.in',
        officialNotificationUrl: 'https://example.gov.in/n.pdf',
        payloadHash: 'abc',
      }),
    /Pre-publish QA guard blocked invalid WordPress title/
  );
  await assert.rejects(
    () =>
      client.createPost({
        externalIdentityKey: 'omnihub-test-bad-content',
        slug: 'omnihub-test-bad-content',
        title: 'Valid SSC Result 2027',
        content: '<a href="PDF-url=1">Download</a>',
        status: 'draft',
        sourceId: 'IN-TEST',
        recruitmentId: 'rec-2',
        canonicalSourceUrl: 'https://example.gov.in',
        officialNotificationUrl: 'https://example.gov.in/n.pdf',
        payloadHash: 'def',
      }),
    /Pre-publish QA guard blocked corrupted WordPress content/
  );
});
