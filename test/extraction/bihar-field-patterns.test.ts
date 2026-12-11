/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
// Regression: Bihar notices phrase dates/age/vacancies in ways the original patterns missed,
// which left APPLICATION_*_DATE / AGE / TOTAL_VACANCIES empty and blocked the publishing gate.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { StructuredExtractionService, toAsciiDigits } from '../../src/backend/extraction/extraction-service.ts';
import type { NormalizedDocument } from '../../src/backend/ingestion/types.ts';
import { initDatabase, closeDatabase, getRepositories } from '../../src/backend/database/index.ts';

import crypto from 'node:crypto';
const require_hash = (id: string) => crypto.createHash('sha256').update(id).digest('hex');

function seed(id: string) {
  const repos = getRepositories();
  repos.sourceDocuments.create({ id: `sdoc-${id}`, source_id: 'IN-BIHAR-BPSC', url: `https://bpsc.bihar.gov.in/${id}.pdf`, title: id, document_type: 'PDF', raw_hash: id.slice(0, 12), status: 'DISCOVERED', metadata_json: '{}' });
  repos.documents.create({ id, source_document_id: `sdoc-${id}`, source_url: `https://bpsc.bihar.gov.in/${id}.pdf`, canonical_url: `https://bpsc.bihar.gov.in/${id}.pdf`, source_domain: 'bpsc.bihar.gov.in', file_path: `/data/${id}.pdf`, file_size: 20000, page_count: 1, mime_type: 'application/pdf', sha256_hash: require_hash(id), storage_uri: `file:///data/${id}.pdf`, validation_status: 'VALID', validation_notes: null, extraction_status: 'EXTRACTED', extraction_method: 'DIRECT_TEXT', is_scanned: 0 } as any);
}

function doc(id: string, text: string): NormalizedDocument {
  return {
    id, sourceId: 'IN-BIHAR-BPSC', sourceUrl: `https://bpsc.bihar.gov.in/${id}.pdf`, canonicalUrl: `https://bpsc.bihar.gov.in/${id}.pdf`,
    sourceDomain: 'bpsc.bihar.gov.in', checksumSha256: 'a'.repeat(64), fileSize: 20000, pageCount: 1,
    discoveryTimestamp: new Date().toISOString(), downloadTimestamp: new Date().toISOString(), documentType: 'NOTIFICATION_PDF',
    extractionStatus: 'EXTRACTED', extractionMethod: 'DIRECT_TEXT', isScanned: false,
    pages: [{ documentId: id, pageNumber: 1, extractedText: text, charCount: text.length, extractionMethod: 'DIRECT_TEXT', isScanned: false }],
    qualityMetadata: { totalCharacters: text.length, avgCharsPerPage: text.length, scannedPageCount: 0, textPageCount: 1, isScannedDocument: false, extractionMethod: 'DIRECT_TEXT' },
  } as NormalizedDocument;
}

describe('Bihar notice field patterns', () => {
  before(() => {
    initDatabase({ path: ':memory:', forceNew: true });
    getRepositories().sources.create({ id: 'IN-BIHAR-BPSC', name: 'Bihar Public Service Commission', type: 'PORTAL', base_url: 'https://bpsc.bihar.gov.in', is_active: 1, check_interval_minutes: 60, config_json: '{}' } as any);
    seed('doc-bh-eng'); seed('doc-bh-hin');
  });
  after(() => closeDatabase());

  it('converts Devanagari digits', () => {
    assert.equal(toAsciiDigits('१५.०१.२०२६'), '15.01.2026');
  });

  it('extracts English-style Bihar phrasing', async () => {
    const r = await new StructuredExtractionService().extractRecruitment(doc('doc-bh-eng', `
Bihar Public Service Commission
Advt. No. 12/2026
Total No. of Posts: 125
Starting date of online application: 05th January 2026
Last Date: 25/01/2026
Age: 21 years to 37 years as on 01.08.2025
`));
    assert.equal(r.fields.application_start_date.value, '2026-01-05');
    assert.equal(r.fields.application_last_date.value, '2026-01-25');
    assert.equal(r.fields.total_vacancies.value, 125);
    assert.equal(r.fields.age_min.value, 21);
    assert.equal(r.fields.age_max.value, 37);
  });

  it('extracts Hindi phrasing with दिनांक filler and Devanagari digits', async () => {
    const r = await new StructuredExtractionService().extractRecruitment(doc('doc-bh-hin', `
बिहार लोक सेवा आयोग
रिक्त पदों की संख्या : ४०
ऑनलाइन आवेदन की प्रारंभ तिथि : दिनांक 10.02.2026
आवेदन करने की अंतिम तिथि - दिनांक १०.०३.२०२६
न्यूनतम उम्र सीमा : 18 वर्ष
अधिकतम आयु : 37 वर्ष
`));
    assert.equal(r.fields.application_start_date.value, '2026-02-10');
    assert.equal(r.fields.application_last_date.value, '2026-03-10');
    assert.equal(r.fields.total_vacancies.value, 40);
    assert.equal(r.fields.age_min.value, 18);
    assert.equal(r.fields.age_max.value, 37);
  });
});
