import test from 'node:test';
import assert from 'node:assert/strict';
import { findingsSheetRows, repeatTrend, withAuditDates } from './findingInsights.js';
import { parseAdhocWorkbook } from './adhocAudit.js';
import { sessionAuditFindingRows } from './dashboardHelpers.js';

const audits = [{ id: 'a', ref: 'AUD', findingRefs: ['F1'], date: '2026-09-30', submittedAt: '2026-10-01T10:11:12Z' }];
const depts = [{ code: 'ASM', name: 'Assembly' }, { code: 'QA', name: 'Quality' }];

test('register and export use the audit date before submission and never substitute due or import dates', () => {
  const dated = withAuditDates([
    { ref: 'F1', repeatNC: true },
    { ref: 'F2', auditId: 'a', auditSubmittedAt: '2026-10-01' },
    { ref: 'F3', auditRef: 'AUD', auditDate: '01/08/2026' },
    { ref: 'F4', auditSubmittedAt: '2026-12-01T22:00:00Z' },
    { ref: 'F5', due: '2026-12-15', createdAt: '2026-11-10' },
  ], audits);
  const rows = findingsSheetRows(dated);
  assert.deepEqual(rows.map(r => r[0]), ['Audit Date', '2026-09-30', '2026-09-30', '2026-08-01', '2026-12-01', '']);
  assert.deepEqual(rows.slice(0, 3).map(r => r.at(-1)), ['Repeat NC', 'Yes', 'No']);
  assert.equal(findingsSheetRows([])[0][0], 'Audit Date');
});

test('department trend counts each flagged finding once, including closed and legacy repeats', () => {
  const findings = [
    { ref: 'F1', dept: 'ASM', repeatNC: true, status: 'closed' },
    { ref: 'F1', dept: 'ASM', repeatNC: true },
    { ref: 'F2', deptName: 'Assembly', type: 'repeat', auditDate: '2026-10-01' },
    { ref: 'F3', dept: 'QA', type: 'repeat', repeatNC: false, auditDate: '2026-10-01' },
    { ref: 'F4', dept: 'QA', repeatNC: true, deletedAt: '2026-10-01', auditDate: '2026-10-01' },
    { ref: 'F5', dept: 'QA', repeatNC: true, status: 'draft', auditDate: '2026-10-01' },
    { ref: 'F6', dept: 'QA', repeatNC: true },
  ];
  const trend = repeatTrend(findings, audits, depts);
  assert.deepEqual(trend.months, ['2026-10', '2026-09', '']);
  assert.deepEqual(trend.rows[0].counts, { '2026-09': 1, '2026-10': 1 });
  assert.equal(trend.rows[1].counts[''], 1);
  const filtered = repeatTrend(findings, audits, depts, '2026-10-01', '2026-10-01');
  assert.deepEqual(filtered.rows.map(r => [r.code, r.total]), [['ASM', 1], ['QA', 0]]);
});

test('standard draft retains repeat flag only on non-compliant answers at submission', () => {
  const finding = { desc: 'Issue', repeatNC: true };
  const session = { answers: { a: 'yes', b: 'no' }, findings: { a: finding, b: finding } };
  assert.deepEqual(sessionAuditFindingRows(JSON.parse(JSON.stringify(session))), [finding]);
});

test('ad hoc preview accepts legacy rows, validates Yes/No and only flags NCs', t => {
  const row = { Observation: 'Issue', Assessment: 'Not Adequate', Dept: 'ASM' };
  globalThis.window = { XLSX: {
    read: () => ({ SheetNames: ['Data'], Sheets: { Data: {} } }),
    utils: { sheet_to_json: () => [row, { ...row, 'Repeat NC': ' YES ' }, { ...row, 'Repeat NC': 'No' },
      { ...row, 'Repeat NC': 'Yes', Assessment: 'Adequate' }, { ...row, 'Repeat NC': 'bad' }] },
  } };
  t.after(() => { delete globalThis.window; });
  const preview = parseAdhocWorkbook(null, { depts });
  assert.deepEqual(preview.rows.map(r => r.repeatNC), [false, true, false, false, false]);
  assert.equal(preview.invalidRows, 1);
});
