'use strict';
// Repairs question metadata lost when the June 2026 Assembly audit was reduced
// to a derived completed-audit summary. Dry-run by default; pass --apply to save.
require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const { MongoClient } = require('mongodb');

const REPAIRS = {
  'ASM-2026-088': 'Is a Foreign Object Damage (FOD) prevention programme in place?',
  'ASM-2026-091': 'Are risks and opportunities identified and actioned?',
  'ASM-2026-092': 'Are all controlled documents available at point of use?',
  'ASM-2026-095': 'Shop Floor visual management, 6S ratings.',
};

async function main() {
  const apply = process.argv.includes('--apply');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set');
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  try {
    const collection = client.db(process.env.MONGODB_DB || 'onepws_audit').collection('appdata');
    const doc = await collection.findOne({ key: 'ap_finds' });
    if (!doc || !Array.isArray(doc.value)) throw new Error('ap_finds is missing or invalid');

    const expectedRefs = new Set(Object.keys(REPAIRS));
    const matches = doc.value.filter(finding => expectedRefs.has(String(finding?.ref || '')));
    if (matches.length !== expectedRefs.size) {
      const found = new Set(matches.map(finding => String(finding.ref)));
      const missing = [...expectedRefs].filter(ref => !found.has(ref));
      throw new Error(`Expected four Assembly findings; missing: ${missing.join(', ')}`);
    }
    if (matches.some(finding => String(finding.auditRef || '') !== 'ASM-AUD-2026-3602')) {
      throw new Error('A target finding has an unexpected audit reference; no changes made');
    }

    const now = new Date().toISOString();
    const nextValue = doc.value.map(finding => {
      const ref = String(finding?.ref || '');
      if (!expectedRefs.has(ref)) return finding;
      return {
        ...finding,
        questionId: finding.questionId || `legacy-${ref.toLowerCase()}`,
        auditQuestion: REPAIRS[ref],
        updatedAt: now,
      };
    });

    console.log(JSON.stringify(matches.map(finding => ({
      ref: finding.ref,
      before: finding.auditQuestion || '',
      after: REPAIRS[finding.ref],
    })), null, 2));

    if (!apply) {
      console.log('\nDry run only. Re-run with --apply to save.');
      return;
    }

    const filter = { _id: doc._id };
    if (doc.updatedAt !== undefined) filter.updatedAt = doc.updatedAt;
    const result = await collection.updateOne(filter, {
      $set: {
        value: nextValue,
        updatedAt: now,
        updatedBy: 'repair-assembly-audit-questions',
      },
    });
    if (result.modifiedCount !== 1) throw new Error('Concurrent database update detected; no repair was applied');
    console.log('\nApplied four Assembly audit-question repairs.');
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error(`Repair failed: ${error.message}`);
  process.exit(1);
});
