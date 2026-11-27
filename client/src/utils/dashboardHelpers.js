// client/src/utils/dashboardHelpers.js

export function parseAuditDate(value, yr) {
  if (!value) return null;
  if (value instanceof Date && !isNaN(value)) return value;
  if (typeof value === 'number') {
    const n = new Date(value);
    return isNaN(n) ? null : n;
  }
  const s = String(value).trim();
  if (!s) return null;
  const dm = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dm) {
    let y = +dm[3];
    if (y < 100) y += 2000;
    const dd = new Date(y, +dm[2] - 1, +dm[1]);
    return isNaN(dd) ? null : dd;
  }
  if (!/\d{4}/.test(s) && /[A-Za-z]/.test(s)) {
    const named = new Date(s + ' ' + (yr || new Date().getFullYear()));
    if (!isNaN(named)) return named;
  }
  let d = new Date(s);
  if (!isNaN(d)) return d;
  d = new Date(s + ' ' + (yr || new Date().getFullYear()));
  return isNaN(d) ? null : d;
}

export function normalizeAuditSeverity(sev) {
  const s = String(sev || 'obs').toLowerCase().trim();
  if (s.indexOf('critical') > -1) return 'critical';
  if (s.indexOf('major') > -1) return 'major';
  if (s.indexOf('minor') > -1) return 'minor';
  if (s === 'ob' || s === 'obs' || s.indexOf('observation') > -1) return 'obs';
  return 'obs';
}

export function scoreFromFindingCounts(counts) {
  counts = counts || {};
  const score = 100 - (Number(counts.critical || 0) * 15) - (Number(counts.major || 0) * 10) - (Number(counts.minor || 0) * 5) - (Number(counts.obs || 0) * 2);
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function auditFindingCounts(findings) {
  let c = 0, ma = 0, mi = 0, ob = 0;
  (findings || []).forEach(f => {
    if (!isRealAuditFinding(f)) return;
    const sev = normalizeAuditSeverity(f && (f.sev !== undefined ? f.sev : f.severity));
    if (sev === 'critical') c++;
    else if (sev === 'major') ma++;
    else if (sev === 'minor') mi++;
    else ob++;
  });
  return { critical: c, major: ma, minor: mi, obs: ob, total: c + ma + mi + ob };
}

export function isRealAuditFinding(finding) {
  if (!finding || typeof finding !== 'object') return false;
  if (finding.deletedAt || String(finding.status || '').toLowerCase() === 'draft') return false;
  return Boolean(String(finding.desc || finding.description || finding.ref || '').trim());
}

export function sessionAuditFindingEntries(session, audit) {
  const findings = session && session.findings && typeof session.findings === 'object' ? session.findings : {};
  const answers = session && session.answers && typeof session.answers === 'object' ? session.answers : {};
  const checkpointIds = new Set(
    ((audit && audit.sections) || []).flatMap(section => section._checkpoints || [])
      .map(checkpoint => String((checkpoint && checkpoint.id) || ''))
      .filter(Boolean)
  );
  return Object.entries(findings).filter(([qid, finding]) => {
    if (!isRealAuditFinding(finding)) return false;
    if (Object.prototype.hasOwnProperty.call(answers, qid)) return answers[qid] === 'no';
    return !checkpointIds.size || checkpointIds.has(String(qid));
  });
}

export function sessionAuditFindingRows(session, audit) {
  return sessionAuditFindingEntries(session, audit).map(([, finding]) => finding);
}

export function auditQuestionForFinding(finding, completedAudits) {
  if (!finding) return '';
  const savedQuestion = finding.auditQuestion || finding.questionText || finding.checkpointQuestion || finding.question;
  if (String(savedQuestion || '').trim()) return String(savedQuestion).trim();

  const auditId = String(finding.auditId || '').trim();
  const auditRef = String(finding.auditRef || '').trim();
  const findingRef = String(finding.ref || '').trim();
  const audit = (completedAudits || []).find(item =>
    (auditId && String(item?.id || '') === auditId) ||
    (auditRef && [item?.ref, item?.auditRef].some(ref => String(ref || '') === auditRef)) ||
    (findingRef && (item?.findingRefs || []).some(ref => String(ref || '') === findingRef))
  );
  if (audit) {
    const entries = sessionAuditFindingEntries(audit.session, audit);
    let questionId = String(finding.questionId || finding.checkpointId || '').trim();
    if (!questionId && finding.desc) {
      const matchingEntries = entries.filter(([, savedFinding]) =>
        String(savedFinding?.desc || '').trim() === String(finding.desc).trim()
      );
      if (matchingEntries.length === 1) questionId = String(matchingEntries[0][0]);
    }
    if (!questionId && findingRef && Array.isArray(audit.findingRefs)) {
      const findingIndex = audit.findingRefs.findIndex(ref => String(ref || '') === findingRef);
      if (findingIndex >= 0) questionId = String(entries[findingIndex]?.[0] || '');
    }
    if (questionId) {
      const checkpoint = (audit.sections || [])
        .flatMap(section => section?._checkpoints || [])
        .find(item => String(item?.id || '') === questionId);
      if (String(checkpoint?.text || '').trim()) return String(checkpoint.text).trim();
    }
  }

  // Older adhoc findings stored the imported checkpoint only in `desc` and the
  // category/clause in `topic`. Keep those records useful without a migration.
  if (finding.adhocAudit || finding.auditType === 'adhoc' || finding.type === 'adhoc' || finding.source === 'adhoc-audit') {
    return String(finding.desc || finding.description || finding.topic || '').trim();
  }

  return String(finding.topic || '').trim();
}

export function auditScore(findings) {
  return scoreFromFindingCounts(auditFindingCounts(findings));
}

export function closureRate(findings) {
  if (!findings || !findings.length) return 0;
  return Math.round(findings.filter(f => f.status === 'closed').length / findings.length * 100);
}

export function completedAuditKey(audit, depts) {
  if (!audit) return '';
  const primary = audit.ref || audit.auditRef || audit.id || audit.auditId || '';
  const dept = deptCodeForAudit(depts, audit) || audit.dept || '';
  if (primary) return [dept, primary].join('|').toLowerCase();
  return [dept, audit.submittedAt || audit.date || ''].join('|').toLowerCase();
}

let _derivedAuditsCache = { findings: null, depts: null, completed: null, result: null };

export function derivedCompletedAuditsFromFindings(findings, depts, completed) {
  if (_derivedAuditsCache.findings === findings && _derivedAuditsCache.depts === depts && _derivedAuditsCache.completed === completed) {
    return _derivedAuditsCache.result;
  }
  const existingKeys = new Set((completed || []).map(a => completedAuditKey(a, depts)).filter(Boolean));
  const existingRefs = new Set((completed || []).map(a => String(a && (a.ref || a.auditRef || a.id) || '').trim().toLowerCase()).filter(Boolean));
  const deptIndex = getDeptIndex(depts);
  const groups = {};
  (findings || []).forEach(f => {
    if (!f || (!f.dept && !f.deptName)) return;
    const deptCode = deptCodeForFinding(depts, f);
    const auditRef = String(f.auditRef || f.auditId || '').trim();
    if (auditRef && existingRefs.has(auditRef.toLowerCase())) return;
    const date = f.auditSubmittedAt || f.submittedAt || f.createdAt || f.date || '';
    const d = parseAuditDate(date);
    const day = d ? d.toISOString().slice(0, 10) : String(date || '').slice(0, 10);
    const stableDay = day || 'nodate';
    const key = deptCode + '|' + (auditRef || ('findings-' + stableDay));
    if (!groups[key]) {
      const dept = deptIndex.byCode.get(String(deptCode).toUpperCase()) || { code: deptCode, name: f.deptName || deptCode };
      const autoRef = auditRef || ('AUTO-' + dept.code + '-' + stableDay);
      groups[key] = { dept: dept.code, deptName: f.deptName || dept.name, ref: autoRef, submittedAt: date || '', date: date || '', rows: [] };
    }
    groups[key].rows.push(f);
  });
  const result = Object.keys(groups).map(key => {
    const g = groups[key];
    if (!g.submittedAt) return null;
    const counts = auditFindingCounts(g.rows);
    const audit = {
      id: 'derived_' + key.replace(/[^a-z0-9]+/gi, '_').toLowerCase(),
      ref: g.ref,
      dept: g.dept,
      deptName: g.deptName,
      status: 'submitted',
      submittedAt: g.submittedAt,
      date: g.date,
      findingRefs: g.rows.map(f => f.ref).filter(Boolean),
      auditScoreFrozen: scoreFromFindingCounts(counts),
      auditFindingCountsFrozen: counts,
      derivedFromFindings: true
    };
    return existingKeys.has(completedAuditKey(audit, depts)) ? null : audit;
  }).filter(Boolean);
  _derivedAuditsCache = { findings, depts, completed, result };
  return result;
}

export function completedAuditsSorted(completed, findings, depts, deptCode) {
  const normalized = completed || [];
  const derived = derivedCompletedAuditsFromFindings(findings, depts, normalized);
  return normalized.concat(derived).filter(a => (!deptCode || auditMatchesDeptCode(depts, a, deptCode)) && (!a.status || a.status === 'submitted')).slice().sort((a, b) => {
    return new Date(a.submittedAt || a.date || 0) - new Date(b.submittedAt || b.date || 0);
  });
}

// An adhoc audit is scored on its checkpoints: % of assessed rows that were Adequate. An import
// listing only Not Adequate rows therefore scores 0%, not the severity-deduction score.
export function isAdhocCompletedAudit(audit) {
  return Boolean(audit && (audit.adhocAudit || audit.auditType === 'adhoc' || audit.auditSource === 'adhoc'));
}
export function adhocScoreFromStats(audit) {
  // A combined (several audits in one month) record carries its own averaged score; it only
  // copies the last audit's fields, so its stats must not be re-read here.
  if (audit && audit.combinedAuditScore) return null;
  if (!isAdhocCompletedAudit(audit) || !audit.stats) return null;
  const adequate = Number(audit.stats.adequate), notAdequate = Number(audit.stats.notAdequate);
  if (!Number.isFinite(adequate) || !Number.isFinite(notAdequate) || adequate + notAdequate <= 0) return null;
  return Math.round((adequate / (adequate + notAdequate)) * 100);
}

export function frozenAuditScore(audit) {
  if (!audit) return null;
  const adhoc = adhocScoreFromStats(audit);
  if (adhoc !== null) return adhoc;
  const frozen = Number(audit.auditScoreFrozen);
  if (Number.isFinite(frozen)) return Math.max(0, Math.min(100, Math.round(frozen)));
  if (audit.auditFindingCountsFrozen) return scoreFromFindingCounts(audit.auditFindingCountsFrozen);
  if (audit.session && audit.session.findings) return auditScore(sessionAuditFindingRows(audit.session, audit));
  return null;
}

export function latestDeptAudit(completed, findings, depts, deptCode) {
  const audits = completedAuditsSorted(completed, findings, depts, deptCode);
  return audits.length ? audits[audits.length - 1] : null;
}

export function isExternalCompletedAudit(audit) {
  return Boolean(audit && (audit.externalAudit || audit.auditSource === 'external' || audit.source === 'external-audit' || audit.auditType === 'external'));
}

export function frozenAuditCounts(audit) {
  const empty = { critical: 0, major: 0, minor: 0, obs: 0, total: 0 };
  if (!audit) return empty;
  const f = audit.auditFindingCountsFrozen;
  if (f && typeof f === 'object') {
    const c = { critical: Number(f.critical || 0), major: Number(f.major || 0), minor: Number(f.minor || 0), obs: Number(f.obs || 0) };
    return { ...c, total: c.critical + c.major + c.minor + c.obs };
  }
  if (audit.session && audit.session.findings) return auditFindingCounts(sessionAuditFindingRows(audit.session, audit));
  return empty;
}

function combinedScoreSnapshot(audits) {
  if (!audits.length) return null;
  const internal = audits.filter(a => !isExternalCompletedAudit(a));
  const external = audits.filter(isExternalCompletedAudit);
  const componentAudits = [];
  if (internal.length) componentAudits.push(internal[internal.length - 1]);
  if (external.length) componentAudits.push(external[external.length - 1]);
  const scores = componentAudits.map(frozenAuditScore).filter(Number.isFinite);
  if (!scores.length) return null;
  const counts = componentAudits.map(frozenAuditCounts).reduce((sum, c) => ({
    critical: sum.critical + c.critical, major: sum.major + c.major, minor: sum.minor + c.minor, obs: sum.obs + c.obs, total: sum.total + c.total,
  }), { critical: 0, major: 0, minor: 0, obs: 0, total: 0 });
  return {
    score: Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length),
    audit: audits[audits.length - 1],
    componentAudits,
    counts,
    internalScore: internal.length ? frozenAuditScore(internal[internal.length - 1]) : null,
    externalScore: external.length ? frozenAuditScore(external[external.length - 1]) : null,
  };
}

export function latestDeptAuditScore(completed, findings, depts, deptCode) {
  const audits = completedAuditsSorted(completed, findings, depts, deptCode);
  if (!audits.length) return null;
  const current = combinedScoreSnapshot(audits);
  if (!current) return null;
  const previous = combinedScoreSnapshot(audits.slice(0, -1));
  const score = current.score;
  const prevScore = previous ? previous.score : null;
  return {
    ...current, prevScore,
    prev: previous ? previous.audit : null,
    delta: (typeof score === 'number' && typeof prevScore === 'number') ? score - prevScore : null
  };
}

export function orgLatestAuditScore(completed, findings, depts) {
  const scores = (depts || []).map(d => {
    const s = latestDeptAuditScore(completed, findings, depts, d.code);
    return s && typeof s.score === 'number' ? s.score : null;
  }).filter(v => v !== null);
  if (!scores.length) return null;
  return Math.round(scores.reduce((sum, v) => sum + v, 0) / scores.length);
}

export function findingRaisedDate(f, yr) {
  if (!f) return null;
  return parseAuditDate(f.createdAt || f.submittedAt || f.auditSubmittedAt || f.date, yr) || parseAuditDate(f.due, yr);
}

export function findingClosedDate(f, yr) {
  if (!f) return null;
  return parseAuditDate(f.auditClosureDate || f.closedAt || f.decisionDate || f.closureDate, yr);
}

export function cumulativeClosureRateAt(findings, deptCode, monthEnd, yr, depts) {
  const target = findings.filter(f => {
    if (deptCode && !findingMatchesDeptCode(depts, f, deptCode)) return false;
    const raised = findingRaisedDate(f, yr);
    return raised && raised <= monthEnd;
  });
  if (!target.length) return null;
  const closed = target.filter(f => {
    if (f.status !== 'closed') return false;
    const closedAt = findingClosedDate(f, yr);
    return !closedAt || closedAt <= monthEnd;
  }).length;
  return Math.round((closed / target.length) * 100);
}

export function latestDeptAuditInMonth(completed, findings, depts, deptCode, yr, monthIndex) {
  const start = new Date(yr, monthIndex, 1);
  const end = new Date(yr, monthIndex + 1, 0, 23, 59, 59, 999);
  const audits = completedAuditsSorted(completed, findings, depts, deptCode).filter(a => {
    const d = parseAuditDate(a.submittedAt || a.date, yr);
    return d && d >= start && d <= end;
  });
  const snapshot = combinedScoreSnapshot(audits);
  if (!snapshot) return null;
  if (snapshot.componentAudits.length === 1) return snapshot.componentAudits[0];
  return {
    ...snapshot.audit,
    id: `combined_${deptCode}_${yr}_${monthIndex}`,
    ref: `Combined ${snapshot.componentAudits.map(a => a.ref || a.auditRef).filter(Boolean).join(' + ')}`,
    auditScoreFrozen: snapshot.score,
    combinedAuditScore: true,
    componentAuditRefs: snapshot.componentAudits.map(a => a.ref || a.auditRef).filter(Boolean),
  };
}

export function deptHasAuditInYear(completed, findings, depts, deptCode, yr) {
  return completedAuditsSorted(completed, findings, depts, deptCode).some(a => {
    const d = parseAuditDate(a.submittedAt || a.date, yr);
    return d && d.getFullYear() === yr;
  });
}

export function closureTrendDeptHasData(findings, deptCode, yr, depts) {
  return findings.some(f => {
    if (deptCode && !findingMatchesDeptCode(depts, f, deptCode)) return false;
    const raised = findingRaisedDate(f, yr);
    return raised && raised.getFullYear() === yr;
  });
}


// Two Master Library records can name the same department ("Surtec Paint Shop" and "Surtec & Paint Shop"
// normalise to the same token), and the matching helpers treat them as one, so a table that lists every
// record shows that department twice with identical numbers. Keep one record per token: the one that
// really owns audits or findings (by exact code), else the first.
export function dedupeDeptAliases(depts, findings, completed) {
  const audits = completed || [], finds = findings || [];
  const owns = (d) => (audits.some(a => a && String(a.dept || '').toUpperCase() === String(d.code || '').toUpperCase()) ? 2 : 0)
    + (finds.some(f => f && String(f.dept || '').toUpperCase() === String(d.code || '').toUpperCase()) ? 1 : 0);
  const chosen = new Map();
  (depts || []).forEach(d => {
    const key = deptToken(d.name) || deptToken(d.code);
    const prev = chosen.get(key);
    if (!prev || owns(d) > owns(prev)) chosen.set(key, d);
  });
  const keep = new Set(chosen.values());
  return (depts || []).filter(d => keep.has(d));
}

export function deptToken(value) {
  return String(value || '').trim()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' ')
    .replace(/\band\b/ig, ' ')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

const _deptIndexCache = new WeakMap();

export function getDeptIndex(depts) {
  if (!depts) return { byCode: new Map(), byToken: new Map() };
  let idx = _deptIndexCache.get(depts);
  if (idx) return idx;
  const byCode = new Map();
  const byToken = new Map();
  depts.forEach(d => {
    if (!d) return;
    if (d.code) byCode.set(String(d.code).toUpperCase(), d);
    if (d.id) byCode.set(String(d.id).toUpperCase(), d);
    const t1 = deptToken(d.name); if (t1 && !byToken.has(t1)) byToken.set(t1, d);
    const t2 = deptToken(d.code); if (t2 && !byToken.has(t2)) byToken.set(t2, d);
    const t3 = deptToken((d.name || '') + ' ' + (d.code || '')); if (t3 && !byToken.has(t3)) byToken.set(t3, d);
  });
  idx = { byCode, byToken };
  _deptIndexCache.set(depts, idx);
  return idx;
}

export function deptRecordForValue(depts, value) {
  const raw = String(value || '').trim();
  if (!raw || !depts) return null;
  const idx = getDeptIndex(depts);
  const rawUp = raw.toUpperCase();
  if (idx.byCode.has(rawUp)) return idx.byCode.get(rawUp);
  const token = deptToken(raw);
  if (idx.byToken.has(token)) return idx.byToken.get(token);
  return null;
}

export function deptValuesMatch(depts, a, b) {
  const da = deptRecordForValue(depts, a), db = deptRecordForValue(depts, b);
  if (da && db) return da.code === db.code || deptToken(da.name) === deptToken(db.name);
  if (da) return String(da.code || '').toUpperCase() === String(b || '').trim().toUpperCase() || deptToken(da.name) === deptToken(b);
  if (db) return String(db.code || '').toUpperCase() === String(a || '').trim().toUpperCase() || deptToken(db.name) === deptToken(a);
  return deptToken(a) && deptToken(a) === deptToken(b);
}

export function deptRecordForFinding(depts, f) {
  return deptRecordForValue(depts, f && f.dept) || deptRecordForValue(depts, f && f.deptName) || null;
}

export function deptCodeForFinding(depts, f) {
  const d = deptRecordForFinding(depts, f);
  return d ? d.code : String((f && f.dept) || (f && f.deptName) || 'Other').trim();
}

export function deptNameForFinding(depts, f) {
  const d = deptRecordForFinding(depts, f);
  return d ? d.name : String((f && f.deptName) || (f && f.dept) || 'Other').trim();
}

export function findingMatchesDept(depts, f, d) {
  if (!f || !d) return false;
  return deptValuesMatch(depts, f.dept, d.code) || deptValuesMatch(depts, f.deptName, d.code) || deptValuesMatch(depts, f.dept, d.name) || deptValuesMatch(depts, f.deptName, d.name);
}

export function findingMatchesDeptCode(depts, f, code) {
  const d = deptRecordForValue(depts, code);
  if (d) return findingMatchesDept(depts, f, d);
  return deptValuesMatch(depts, f && f.dept, code) || deptValuesMatch(depts, f && f.deptName, code);
}

export function deptCodeInList(depts, value, codes) {
  return (codes || []).some(code => deptValuesMatch(depts, value, code));
}

export function auditMatchesDeptCode(depts, audit, code) {
  if (!code) return true;
  return deptValuesMatch(depts, audit && audit.dept, code)
    || deptValuesMatch(depts, audit && audit.deptName, code)
    || deptValuesMatch(depts, audit && audit.department, code);
}

export function deptCodeForAudit(depts, audit) {
  const d = deptRecordForValue(depts, audit && audit.dept)
    || deptRecordForValue(depts, audit && audit.deptName)
    || deptRecordForValue(depts, audit && audit.department);
  return d ? d.code : String((audit && (audit.dept || audit.deptName || audit.department)) || '').trim();
}

export function rootCauseKey(name) {
  return String(name || '').trim().toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
}

export const ROOT_CAUSE_ALIASES = {
  man: 'Man (Training)',
  manmonitoring: 'Man (Training)',
  mantraining: 'Man (Training)',
  monitoring: 'Man (Training)',
  training: 'Man (Training)',
  machineresources: 'Machine/System',
  machineresource: 'Machine/System',
  machinesystem: 'Machine/System',
  machine: 'Machine/System',
  resources: 'Machine/System',
  methodsystem: 'Method (SOP)',
  methodsop: 'Method (SOP)',
  method: 'Method (SOP)',
  sop: 'Method (SOP)',
  material: 'Material',
  measurement: 'Measurement',
  environment: 'Environment',
  unclassified: 'Unclassified'
};

export function canonicalRootCauseName(name) {
  const raw = String(name || '').trim();
  if (!raw) return 'Unclassified';
  const key = rootCauseKey(raw);
  return ROOT_CAUSE_ALIASES[key] || raw;
}

export function dashboardRootCauseCategories(findings) {
  const cats = ['Man (Training)', 'Machine/System', 'Method (SOP)', 'Material', 'Measurement', 'Environment'];
  const add = (name) => {
    if (!name) return;
    const clean = canonicalRootCauseName(name);
    if (clean && !cats.includes(clean)) cats.push(clean);
  };
  (findings || []).forEach(f => {
    add(f.rc || f.rootCause || 'Unclassified');
  });
  if (!cats.includes('Unclassified')) cats.push('Unclassified');
  return cats;
}

// ── TASK / DATE HELPERS (ported from original portal) ──
export function capaKey(f) {
  return encodeURIComponent(String((f && (f.ref || f.id)) || ''));
}

export function localDateOnly(value) {
  if (!value) return null;
  const s = String(value).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function todayLocalDate() {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

export function delayDays(f) {
  const d = localDateOnly(f && f.due);
  if (!d) return 0;
  return Math.max(0, Math.floor((todayLocalDate() - d) / 86400000));
}

export function daysUntilDue(f) {
  const d = localDateOnly(f && f.due);
  if (!d) return null;
  return Math.ceil((d - todayLocalDate()) / 86400000);
}

// Departments a user can manage: admin/auditor see all; manager sees own dept + reportingEmail matches; spoc sees own dept.
export function managerDeptCodes(user, depts, emailMaster) {
  if (!user) return [];
  const role = user.role;
  if (role === 'admin' || role === 'auditor') return (depts || []).map(d => d.code);
  if (role === 'manager' && user.accessScope === 'businessUnit') {
    const units = new Set((user.businessUnits || []).map(v => String(v).trim().toLowerCase()));
    return (depts || []).filter(d => units.has(String(d.businessUnit || '').trim().toLowerCase())).map(d => d.code);
  }
  const codes = new Set();
  if (user.dept) codes.add(user.dept);
  (emailMaster || []).forEach(r => {
    if (r.reportingEmail && user.email && String(r.reportingEmail).toLowerCase() === String(user.email).toLowerCase()) {
      codes.add(r.deptCode);
    }
  });
  return [...codes];
}

// ── CLAUSE MAP (ported from original portal) ──
export const CLAUSE_DESCRIPTIONS = {
  '4': 'Context of the organization',
  '4.3': 'Determining the scope of the quality management system',
  '4.4': 'Quality management system and its processes',
  '5': 'Leadership',
  '5.1': 'Leadership and commitment',
  '5.2': 'Quality policy',
  '5.3': 'Organizational roles, responsibilities and authorities',
  '6': 'Planning',
  '6.1': 'Actions to address risks and opportunities',
  '6.2': 'Quality objectives and planning to achieve them',
  '7': 'Support',
  '7.1': 'Resources',
  '7.1.3': 'Infrastructure',
  '7.1.4': 'Environment for operation of processes',
  '7.1.5': 'Monitoring and measuring resources',
  '7.2': 'Competence',
  '7.3': 'Awareness',
  '7.5': 'Documented information',
  '7.5.2': 'Creating and updating documented information',
  '7.5.3': 'Control of documented information',
  '8': 'Operation',
  '8.2': 'Requirements for products and services',
  '8.3': 'Design and development of products and services',
  '8.3.6': 'Design and development changes',
  '8.4': 'Control of externally provided processes, products and services',
  '8.4.1': 'General requirements for externally provided processes',
  '8.5': 'Production and service provision',
  '8.5.1': 'Control of production and service provision',
  '8.5.2': 'Identification and traceability',
  '8.5.3': 'Property belonging to customers or external providers',
  '8.5.4': 'Preservation',
  '8.5.5': 'Post-delivery activities',
  '8.5.6': 'Control of changes',
  '8.6': 'Release of products and services',
  '8.7': 'Control of nonconforming outputs',
  '8.7.1': 'Control of nonconforming product or service outputs',
  '9': 'Performance evaluation',
  '9.1': 'Monitoring, measurement, analysis and evaluation',
  '9.1.2': 'Customer satisfaction',
  '9.2': 'Internal audit',
  '9.3': 'Management review',
  '9.3.3': 'Management review outputs',
  '10': 'Improvement',
  '10.2': 'Nonconformity and corrective action',
};

export function clauseName(clause) {
  return String(clause || '—').trim() || '—';
}

export function clauseKey(clause) {
  const m = clauseName(clause).replace(/AS9100D|ISO\s*9001|ISO\s*14001|ISO\s*45001/ig, '').match(/(\d+(?:\.\d+)*)/);
  return m ? m[1] : '';
}

export function clauseDescription(clause) {
  let key = clauseKey(clause);
  while (key) {
    if (CLAUSE_DESCRIPTIONS[key]) return CLAUSE_DESCRIPTIONS[key];
    const parts = key.split('.');
    parts.pop();
    key = parts.join('.');
  }
  return 'Clause description not mapped';
}

export function auditScoreColorVar(score) {
  return score >= 80 ? 'green' : score >= 60 ? 'amber' : 'red';
}

// Date-range filter matching the original filterByDateRange (keeps items with no matching date field).
export function filterFindingsByDateRange(findings, dateFrom, dateTo, fields) {
  if (!dateFrom && !dateTo) return findings || [];
  const flds = fields || ['due', 'date', 'createdAt', 'submittedAt', 'auditSubmittedAt', 'closureDate', 'closureSubmittedAt', 'decisionDate', 'decisionAt', 'auditClosureDate', 'closedAt', 'updatedAt'];
  const from = dateFrom ? new Date(dateFrom) : null;
  const to = dateTo ? new Date(dateTo + 'T23:59:59') : null;
  return (findings || []).filter(item => {
    let sawDate = false;
    for (let i = 0; i < flds.length; i++) {
      const raw = item && item[flds[i]];
      if (!raw) continue;
      const d = new Date(raw);
      if (isNaN(d.getTime())) continue;
      sawDate = true;
      if (from && d < from) continue;
      if (to && d > to) continue;
      return true;
    }
    return !sawDate;
  });
}
