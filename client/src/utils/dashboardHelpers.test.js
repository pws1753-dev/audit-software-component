import test from 'node:test';
import assert from 'node:assert/strict';

import { auditQuestionForFinding } from './dashboardHelpers.js';

test('resolves a legacy standard finding through completed audit findingRefs', () => {
  const finding = { ref: 'ASM-2026-001', desc: 'Instruction was obsolete', dept: 'ASM' };
  const audits = [{
    id: 'audit-1',
    findingRefs: ['ASM-2026-001'],
    sections: [{ _checkpoints: [{ id: 'q-assembly', text: 'Are current assembly instructions available?' }] }],
    session: {
      answers: { 'q-assembly': 'no' },
      findings: { 'q-assembly': { desc: 'Instruction was obsolete', severity: 'major' } },
    },
  }];

  assert.equal(auditQuestionForFinding(finding, audits), 'Are current assembly instructions available?');
});

test('uses the saved question for new standard findings', () => {
  assert.equal(
    auditQuestionForFinding({ auditQuestion: 'Is traceability maintained?' }, []),
    'Is traceability maintained?'
  );
});

test('uses the imported checkpoint for legacy adhoc findings', () => {
  const finding = {
    type: 'adhoc',
    topic: 'AS9100D §8.5',
    desc: 'Torque records are available and traceable.',
  };

  assert.equal(
    auditQuestionForFinding(finding, []),
    'Torque records are available and traceable.'
  );
});
