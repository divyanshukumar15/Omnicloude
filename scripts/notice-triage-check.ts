/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pre-requeue triage: push ten representative notice shapes through the publishing gate
 * offline, with no database and no WordPress site touched.
 *
 * It answers the question asked before re-running ~233 gate-stuck notices: which kinds
 * of notice now pass, which still block, and whether a wrong or expired last date could
 * reach the site.
 *
 *   npx tsx scripts/notice-triage-check.ts
 *   npx tsx scripts/notice-triage-check.ts --json
 */

import { PublishingGate } from '../src/backend/publishing-gate/publishing-gate.ts';
import type { PublishingEvaluationTarget } from '../src/backend/publishing-gate/types.ts';
import type { StructuredRecruitmentData } from '../src/backend/extraction/types.ts';
import { createDefaultStructuredFields } from '../src/backend/extraction/index.ts';
import { isLikelyLegacyKrutiDev, convertLegacyHindiText } from '../src/backend/ingestion/extraction/kruti-dev.ts';

const CHECKSUM = 'f'.repeat(64);
const isoPlusDays = (days: number): string =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const dmy = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const START_ISO = isoPlusDays(30);
const LAST_ISO = isoPlusDays(60);
const EXPIRED_ISO = '2018-03-15';
const KRUTI_GARBLED = 'fcgkj fo/kku lHkk }kjk vk;ksftr ijh{kk';
const KRUTI_CONVERTED = convertLegacyHindiText(KRUTI_GARBLED).text;
const NOTICE_TITLE = 'Answer Key for CGL Tier-I 2026';

function pageText(opts: { title?: string; lastDateLine?: string } = {}): string {
  const title = opts.title ?? 'Combined Graduate Level Examination 2026';
  const lastDateLine = opts.lastDateLine ?? `Last date and time for receipt of online applications: ${dmy(LAST_ISO)}`;
  return [
    'STAFF SELECTION COMMISSION',
    'Notice No. 04/2026-CGL',
    title,
    'Total Vacancies: 12000',
    `Dates for submission of online applications: ${dmy(START_ISO)}`,
    lastDateLine,
    "Essential Educational Qualification: Bachelor's Degree from a recognised University",
    'Scheme of Examination: Computer Based Examination Tier-I and Tier-II',
    'Age limit: Minimum 18 years, Maximum 32 years',
    'https://ssc.gov.in/notices/cgl-2026.pdf',
    'Apply Online: https://ssc.gov.in/portal/apply',
  ].join('\n');
}

function setField(fields: any, key: string, value: unknown, snippet: string, opts: { verified?: boolean; method?: string; page?: number } = {}) {
  fields[key].value = value;
  fields[key].state = 'VERIFIED';
  fields[key].evidence = {
    document_id: 'doc-triage',
    page_number: opts.page ?? 1,
    field_name: key,
    evidence_text: snippet,
    extraction_method: opts.method ?? 'DIRECT_TEXT',
    verified_in_document: opts.verified ?? true,
  };
}

function missing(fields: any, key: string) {
  fields[key].value = null;
  fields[key].state = 'MISSING';
  fields[key].evidence = null;
}

function baseFields(title = 'Combined Graduate Level Examination 2026', lastIso = LAST_ISO): StructuredRecruitmentData {
  const f: any = createDefaultStructuredFields('IN-CENTRAL-SSC', 'doc-triage');
  setField(f, 'organization', 'Staff Selection Commission', 'STAFF SELECTION COMMISSION');
  setField(f, 'recruitment_title', title, title);
  setField(f, 'advertisement_number', '04/2026-CGL', 'Notice No. 04/2026-CGL');
  setField(f, 'total_vacancies', 12000, 'Total Vacancies: 12000');
  setField(f, 'application_start_date', START_ISO, `Dates for submission of online applications: ${dmy(START_ISO)}`);
  setField(f, 'application_last_date', lastIso, `Last date and time for receipt of online applications: ${dmy(lastIso)}`);
  setField(
    f,
    'educational_qualification',
    "Bachelor's Degree from a recognised University",
    "Essential Educational Qualification: Bachelor's Degree from a recognised University"
  );
  setField(f, 'selection_process', ['Tier-I', 'Tier-II'], 'Scheme of Examination: Computer Based Examination Tier-I and Tier-II');
  setField(f, 'age_min', 18, 'Age limit: Minimum 18 years, Maximum 32 years');
  setField(f, 'age_max', 32, 'Age limit: Minimum 18 years, Maximum 32 years');
  setField(f, 'official_notification_url', 'https://ssc.gov.in/notices/cgl-2026.pdf', 'https://ssc.gov.in/notices/cgl-2026.pdf', {
    method: 'DOCUMENT_METADATA',
    verified: false,
    page: 0,
  });
  return f;
}

function target(id: string, fields: StructuredRecruitmentData, text: string): PublishingEvaluationTarget {
  return {
    recruitmentId: id,
    sourceId: 'IN-CENTRAL-SSC',
    documentId: 'doc-triage',
    fields,
    document: { id: 'doc-triage', sourceUrl: 'https://ssc.gov.in/notices/cgl-2026.pdf', checksumSha256: CHECKSUM } as any,
    pages: [{ pageNumber: 1, extractedText: text }],
  } as PublishingEvaluationTarget;
}

interface Case {
  n: number;
  label: string;
  shape: string;
  mustPublish: boolean;
  run: () => Promise<PublishingEvaluationTarget>;
}

const cases: Case[] = [
  {
    n: 1,
    label: 'Control',
    shape: 'Poora saaf recruitment, future last date',
    mustPublish: true,
    run: async () => target('triage-1', baseFields(), pageText()),
  },
  {
    n: 2,
    label: 'Kruti Dev, converted',
    shape: 'Kruti Dev PDF ka text convert karke gate par',
    mustPublish: true,
    run: async () => target('triage-2', baseFields(KRUTI_CONVERTED), pageText({ title: KRUTI_CONVERTED })),
  },
  {
    n: 3,
    label: 'Kruti Dev, NOT converted',
    shape: 'Wahi PDF, par garbled title bina convert hua',
    mustPublish: false,
    run: async () => target('triage-3', baseFields(KRUTI_GARBLED), pageText({ title: KRUTI_GARBLED })),
  },
  {
    n: 4,
    label: 'Weak OCR',
    shape: 'Last date mila par evidence verified nahi',
    mustPublish: false,
    run: async () => {
      const f = baseFields();
      // OCR read the date but the page text itself is garbled, so the snippet cannot be re-verified.
      f.application_last_date.evidence!.verified_in_document = false;
      return target('triage-4', f, pageText({ lastDateLine: 'Last date: 0S/06/2O26 (OCR garbled)' }));
    },
  },
  {
    n: 5,
    label: 'Expired notice',
    shape: `Last date ${EXPIRED_ISO} (2018 Vidhan Sabha jaisa)`,
    mustPublish: false,
    run: async () => {
      const line = `Last date and time for receipt of online applications: ${dmy(EXPIRED_ISO)}`;
      return target('triage-5', baseFields('Combined Graduate Level Examination 2026', EXPIRED_ISO), pageText({ lastDateLine: line }));
    },
  },
  {
    n: 6,
    label: 'Notice-type doc',
    shape: 'Answer key, na vacancy na age',
    mustPublish: true,
    run: async () => {
      const f: any = createDefaultStructuredFields('IN-CENTRAL-SSC', 'doc-triage');
      setField(f, 'organization', 'Staff Selection Commission', 'STAFF SELECTION COMMISSION');
      setField(f, 'recruitment_title', NOTICE_TITLE, NOTICE_TITLE);
      setField(f, 'official_notification_url', 'https://ssc.gov.in/notices/answer-key.pdf', 'https://ssc.gov.in/notices/answer-key.pdf', {
        method: 'DOCUMENT_METADATA',
        verified: false,
        page: 0,
      });
      const t = target('triage-6', f, `STAFF SELECTION COMMISSION\n${NOTICE_TITLE}\nhttps://ssc.gov.in/notices/answer-key.pdf`);
      (t as any).document = { id: 'doc-triage', sourceUrl: 'https://ssc.gov.in/notices/answer-key.pdf', checksumSha256: CHECKSUM };
      return t;
    },
  },
  {
    n: 7,
    label: 'Last date missing',
    shape: 'Baaki sab verified, sirf last date nahi mili',
    mustPublish: false,
    run: async () => {
      const f = baseFields();
      missing(f, 'application_last_date');
      return target('triage-7', f, pageText({ lastDateLine: 'Last date: not printed in this copy' }));
    },
  },
  {
    n: 8,
    label: 'Hindi digits',
    shape: 'Last date Devanagari ankon me (१५/०३/२०२७)',
    mustPublish: false,
    run: async () => {
      const f = baseFields();
      missing(f, 'application_last_date');
      return target('triage-8', f, pageText({ lastDateLine: 'अंतिम तिथि: १५/०३/२०२७' }));
    },
  },
  {
    n: 9,
    label: 'Ambiguous date',
    shape: '05/06/2027 — dd/mm ya mm/dd?',
    mustPublish: false,
    run: async () => {
      const f = baseFields();
      setField(f, 'application_last_date', '2027-05-06', 'Last date: 05/06/2027');
      return target('triage-9', f, pageText({ lastDateLine: 'Last date: 05/06/2027' }));
    },
  },
  {
    n: 10,
    label: 'Corrigendum',
    shape: 'Purani notice me date badalne wala corrigendum',
    mustPublish: false,
    run: async () => {
      const title = 'Corrigendum to CGL 2026 — revised last date';
      return target('triage-10', baseFields(title), pageText({ title }));
    },
  },
];

async function main() {
  const json = process.argv.includes('--json');
  const rows = [] as Array<{ n: number; label: string; shape: string; outcome: string; failures: string[]; reasons: string[]; ok: boolean }>;

  for (const c of cases) {
    try {
      const result = await PublishingGate.evaluate(await c.run());
      const outcome = result.allowed ? 'PUBLISH_READY' : 'BLOCKED';
      rows.push({
        n: c.n,
        label: c.label,
        shape: c.shape,
        outcome,
        failures: result.critical_failures ?? [],
        reasons: (result as any).reasons ?? [],
        ok: result.allowed === c.mustPublish,
      });
    } catch (err) {
      rows.push({ n: c.n, label: c.label, shape: c.shape, outcome: 'ERROR', failures: [(err as Error).message], reasons: [], ok: false });
    }
  }

  const kruti = {
    input: KRUTI_GARBLED,
    detected: isLikelyLegacyKrutiDev(KRUTI_GARBLED),
    output: KRUTI_CONVERTED,
  };

  if (json) {
    console.log(JSON.stringify({ kruti, rows }, null, 2));
    return;
  }

  console.log('\nKruti Dev');
  console.log(`  detected: ${kruti.detected}`);
  console.log(`  "${kruti.input}"  ->  "${kruti.output}"`);

  console.log('\nGate triage\n');
  for (const r of rows) {
    console.log(`${r.ok ? 'ok  ' : '!!  '}${String(r.n).padStart(2)}. ${r.label.padEnd(24)} ${r.outcome}`);
    console.log(`       ${r.shape}`);
    for (const why of r.reasons.slice(0, 3)) console.log(`       - ${why}`);
  }

  const bad = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - bad.length}/${rows.length} expected ke mutabik.`);
  if (bad.length) console.log(`Dekhna hai: ${bad.map((r) => r.n).join(', ')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
