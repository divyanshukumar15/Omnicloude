/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { StructuredRecruitmentData } from '../extraction/types.ts';

/**
 * Google JobPosting structured data, emitted ONLY for a single-job, still-open recruitment
 * notification. Admit cards, results, answer keys, syllabus and other notices never get it,
 * and neither do multi-post notifications or recruitments whose last date has passed
 * (an expired post keeps its page, shows "Applications Closed", and drops the schema).
 *
 * Everything is derived from extracted fields only, and every value is deterministic for the
 * same inputs + day, so the post payload hash stays stable across idempotent retries.
 */

export type JobPostingStatus = 'ELIGIBLE' | 'NOT_RECRUITMENT' | 'MULTI_POST' | 'MISSING_FIELDS' | 'EXPIRED';

export interface JobPostingDecision {
  status: JobPostingStatus;
  jsonLd: Record<string, unknown> | null;
  /** true when the recruitment had a last date that is already in the past (show "Applications Closed"). */
  applicationsClosed: boolean;
  reason?: string;
}

const REGION_BY_SOURCE: Record<string, string> = {
  BIHAR: 'Bihar',
  JHARKHAND: 'Jharkhand',
  UP: 'Uttar Pradesh',
  WB: 'West Bengal',
  ODISHA: 'Odisha',
};

const RECRUITMENT_CATEGORIES = new Set(['NOTIFICATION', 'RECRUITMENT_NOTICE', 'RECRUITMENT_PDF', 'RECRUITMENT']);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's calendar date in India (all recruitment last dates are IST dates). */
export function todayInIndia(now: Date = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v).trim();
}

export function regionForSource(sourceId: string): string | null {
  const parts = sourceId.toUpperCase().split(/[-_]/);
  for (const p of parts) {
    if (REGION_BY_SOURCE[p]) return REGION_BY_SOURCE[p];
  }
  return null;
}

export function decideJobPosting(input: {
  fields: StructuredRecruitmentData;
  noticeCategory?: string | null;
  sourceId: string;
  officialSite?: string | null;
  isNoticeDoc: boolean;
  now?: Date;
}): JobPostingDecision {
  const { fields } = input;
  const category = (input.noticeCategory || 'NOTIFICATION').trim().toUpperCase();
  const lastDate = str(fields.application_last_date?.value);
  const today = todayInIndia(input.now);
  const closed = ISO_DATE.test(lastDate) && lastDate < today;

  const recruitmentCategory = RECRUITMENT_CATEGORIES.has(category);
  if (!recruitmentCategory || input.isNoticeDoc) {
    return { status: 'NOT_RECRUITMENT', jsonLd: null, applicationsClosed: false, reason: `category ${category}` };
  }
  if (closed) {
    return { status: 'EXPIRED', jsonLd: null, applicationsClosed: true, reason: `last date ${lastDate} < ${today}` };
  }

  const postNames = Array.isArray(fields.post_names?.value)
    ? fields.post_names!.value!.map(str).filter(Boolean)
    : [];
  if (new Set(postNames.map((p) => p.toLowerCase())).size > 1) {
    return { status: 'MULTI_POST', jsonLd: null, applicationsClosed: false, reason: `${postNames.length} posts` };
  }

  const startDate = str(fields.application_start_date?.value);
  const organization = str(fields.organization?.value);
  const title = postNames[0] || str(fields.recruitment_title?.value).replace(/^\s*(?:subject|विषय)\s*[:\-–]+\s*/i, '');
  const region = regionForSource(input.sourceId);
  if (!ISO_DATE.test(lastDate) || !ISO_DATE.test(startDate) || !organization || !title || !region) {
    return {
      status: 'MISSING_FIELDS',
      jsonLd: null,
      applicationsClosed: false,
      reason: 'needs title, organization, start date, last date and a known state',
    };
  }

  const descParts: string[] = [`${organization} recruitment: ${title}.`];
  const vac = fields.total_vacancies?.value;
  if (vac !== null && vac !== undefined) descParts.push(`Total vacancies: ${vac}.`);
  const qual = str(fields.educational_qualification?.value);
  if (qual) descParts.push(`Qualification: ${qual}.`);
  if (fields.age_min?.value != null || fields.age_max?.value != null) {
    descParts.push(`Age limit: ${fields.age_min?.value ?? '-'} to ${fields.age_max?.value ?? '-'} years.`);
  }
  const pay = str(fields.salary_pay_level?.value);
  if (pay) descParts.push(`Pay: ${pay}.`);
  descParts.push(`Apply online between ${startDate} and ${lastDate}. Refer to the official notification for full details.`);

  const hiringOrganization: Record<string, unknown> = { '@type': 'Organization', name: organization };
  if (input.officialSite) hiringOrganization.sameAs = input.officialSite;

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org/',
    '@type': 'JobPosting',
    title,
    description: descParts.map((p) => `<p>${p.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!)}</p>`).join(''),
    datePosted: startDate,
    validThrough: `${lastDate}T23:59:59+05:30`,
    hiringOrganization,
    jobLocation: {
      '@type': 'Place',
      address: { '@type': 'PostalAddress', addressRegion: region, addressCountry: 'IN' },
    },
    directApply: false,
  };
  const advt = str(fields.advertisement_number?.value);
  if (advt) jsonLd.identifier = { '@type': 'PropertyValue', name: organization, value: advt };
  if (typeof vac === 'number' && vac > 0) jsonLd.totalJobOpenings = vac;

  return { status: 'ELIGIBLE', jsonLd, applicationsClosed: false };
}

/** Script tag for embedding in post HTML. `<` is escaped so the JSON can never close the tag. */
export function jobPostingScriptTag(jsonLd: Record<string, unknown>): string {
  return `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`;
}
