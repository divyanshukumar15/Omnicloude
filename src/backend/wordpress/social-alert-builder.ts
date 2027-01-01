/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { StructuredRecruitmentData } from '../extraction/types.ts';
import { todayInIndia } from './job-posting-schema.ts';

export interface SocialAlertInput {
  organization: string;
  title: string;
  fields: StructuredRecruitmentData;
  officialNotificationUrl: string | null | undefined;
  articleUrl?: string | null;
  noticeCategory?: string | null;
  now?: Date;
}

export interface FormattedSocialAlert {
  eligible: boolean;
  reason?: string;
  channel: 'TELEGRAM' | 'WHATSAPP';
  text: string;
  status: 'OPEN' | 'CLOSING_SOON' | 'LAST_DAY' | 'CLOSED' | 'NOTICE';
}

const NOTICE_CATEGORIES = new Set(['ADMIT_CARD', 'ADMIT CARD', 'RESULT', 'RESULTS', 'ANSWER_KEY', 'CORRIGENDUM', 'SYLLABUS']);

function safeHttp(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? s : '';
  } catch {
    return '';
  }
}

function isoToIndian(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso.trim();
}

/**
 * Generates clean, zero-spam, trust-first Telegram / WhatsApp channel alerts strictly from
 * gate-verified official notification data. Never emits alerts without an official http(s) PDF URL,
 * and never prints "Apply Now" for expired recruitments.
 */
export function buildVerifiedSocialAlert(
  input: SocialAlertInput,
  channel: 'TELEGRAM' | 'WHATSAPP' = 'TELEGRAM'
): FormattedSocialAlert {
  const pdfUrl = safeHttp(input.officialNotificationUrl);
  if (!pdfUrl) {
    return {
      eligible: false,
      reason: 'MISSING_OFFICIAL_NOTIFICATION_URL',
      channel,
      status: 'NOTICE',
      text: '',
    };
  }

  const domain = new URL(pdfUrl).hostname.replace(/^www\./i, '');
  const articleUrl = safeHttp(input.articleUrl);
  const category = String(input.noticeCategory || 'NOTIFICATION').trim().toUpperCase();
  const isNotice = NOTICE_CATEGORIES.has(category);
  const lastIso = String(input.fields.application_last_date?.value || '').trim();
  const todayIso = todayInIndia(input.now);

  let status: FormattedSocialAlert['status'] = isNotice ? 'NOTICE' : 'OPEN';
  let headline = isNotice ? `Official ${category.replace(/_/g, ' ')} Update` : 'Verified Official Recruitment';
  if (!isNotice && /^\d{4}-\d{2}-\d{2}$/.test(lastIso)) {
    const daysLeft = Math.round((Date.parse(lastIso) - Date.parse(todayIso)) / 86400000);
    if (daysLeft < 0) {
      status = 'CLOSED';
      headline = 'Applications Closed (Update)';
    } else if (daysLeft === 0) {
      status = 'LAST_DAY';
      headline = 'Last Day Today!';
    } else if (daysLeft <= 3) {
      status = 'CLOSING_SOON';
      headline = `Closing Soon (${daysLeft} din bache)`;
    }
  }

  const bold = (s: string) => (channel === 'WHATSAPP' ? `*${s}*` : `<b>${s}</b>`);
  const escape = (s: string) =>
    channel === 'TELEGRAM'
      ? s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      : s;

  const lines: string[] = [
    bold(escape(`${headline} — ${input.organization.trim()}`)),
    escape(input.title.trim()),
    '',
  ];

  const vacancies = input.fields.total_vacancies?.value;
  if (vacancies !== null && vacancies !== undefined && !isNotice) {
    lines.push(`${bold('Total Posts:')} ${escape(String(vacancies))}`);
  }
  const qual = String(input.fields.educational_qualification?.value || '').trim();
  if (qual && !isNotice) {
    lines.push(`${bold('Qualification:')} ${escape(qual.slice(0, 120))}`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(lastIso)) {
    lines.push(`${bold('Last Date:')} ${escape(isoToIndian(lastIso))} (IST)`);
  }
  const advt = String(input.fields.advertisement_number?.value || '').trim();
  if (advt) {
    lines.push(`${bold('Advt No:')} ${escape(advt)}`);
  }

  lines.push(`${bold('Official Source:')} ${escape(domain)}`);
  lines.push(`${bold(status === 'CLOSED' ? 'Archived Notice:' : 'Official PDF:')} ${escape(pdfUrl)}`);
  if (articleUrl) {
    lines.push(`${bold('Full Details:')} ${escape(articleUrl)}`);
  }
  lines.push('', escape('OmniHub Daily • Zero spam, official source verified.'));

  return {
    eligible: true,
    channel,
    status,
    text: lines.join('\n'),
  };
}
