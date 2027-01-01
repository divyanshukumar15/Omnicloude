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
