import { externalAuditDate } from './externalAudit.js';
import { deptCodeForFinding, deptNameForFinding, isRealAuditFinding } from './dashboardHelpers.js';
import { uniqueFindingsByRef, SEV_LABEL, STAT_LABEL } from './helpers.js';

export function isRepeatNC(f) {
  return f?.repeatNC ?? (f?.type === 'repeat');
}

export function withAuditDates(findings, audits) {
  const ids = new Map(), refs = new Map(), findingRefs = new Map();
  for (const a of audits) {
    if (a.id) ids.set(a.id, a);
    if (a.ref) refs.set(a.ref, a);
    if (a.auditRef) refs.set(a.auditRef, a);
    for (const ref of a.findingRefs || []) findingRefs.set(ref, a);
  }
  return findings.map(f => {
    const audit = ids.get(f.auditId) || findingRefs.get(f.ref) || refs.get(f.auditRef);
    // An import timestamp or a CAPA due date cannot establish when the audit took place.
    let auditDate = '';
    for (const value of [f.auditDate, audit?.auditDate, audit?.date, audit?.startDate,
      f.auditSubmittedAt, audit?.submittedAt, f.submittedAt, f.date]) {
      auditDate = externalAuditDate(value);
      if (auditDate) break;
    }
    return { ...f, auditDate };
  });
}

export function findingsSheetRows(findings) {
  return [
    ['Audit Date', 'ID', 'Dept', 'Description', 'Severity', 'Clause', 'Due', 'Status', 'Repeat NC'],
    ...uniqueFindingsByRef(findings).map(f => [f.auditDate, f.ref, f.deptName, f.desc,
      SEV_LABEL[f.sev] || f.sev, f.clause, f.due, STAT_LABEL[f.status] || f.status, isRepeatNC(f) ? 'Yes' : 'No']),
  ];
}

export function repeatTrend(findings, audits, depts, from, to) {
  const months = new Set();
  const departments = new Map();
  for (const f of withAuditDates(uniqueFindingsByRef(findings), audits)) {
    if (!isRealAuditFinding(f)) continue;
    if ((from && f.auditDate < from) || (to && (!f.auditDate || f.auditDate > to))) continue;
    const month = f.auditDate.slice(0, 7);
    if (month || isRepeatNC(f)) months.add(month);
    const code = deptCodeForFinding(depts, f);
    if (!departments.has(code)) departments.set(code, { code, name: deptNameForFinding(depts, f), counts: {}, total: 0 });
    if (!isRepeatNC(f)) continue;
    const row = departments.get(code);
    row.counts[month] = (row.counts[month] || 0) + 1;
    row.total++;
  }
  const rows = [...departments.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return { months: [...months].sort().reverse(), rows };
}
