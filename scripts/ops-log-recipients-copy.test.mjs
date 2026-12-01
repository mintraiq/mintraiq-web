/**
 * Guards the disclosure that server error-log excerpts go to Anthropic.
 *
 * Since 4 Nov 2026 the agent-shop watchtower has sent short excerpts of
 * production ERROR logs to Anthropic's API to diagnose faults. The excerpts are
 * pattern-redacted (emails, UUIDs, object IDs, JWTs, IPv4, NZ phone numbers),
 * but names, bank and card numbers, IRD numbers and free text are not. Until
 * 1 Dec 2026 no user-facing surface named Anthropic at all.
 *
 * Two ways this goes wrong, both Privacy Act IPP3 / Fair Trading Act s 9:
 *   - the recipient disappears from the policy while the watchtower still runs;
 *   - the redaction is described as complete ("we remove personal
 *     information"), which it is not.
 *
 * Mobile carries the same claim in lib/aiDisclosure.ts (OPS_LOG_RECIPIENTS);
 * keep the two in step.
 *
 * Run: node --test scripts/ops-log-recipients-copy.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const legal = JSON.parse(readFileSync(join(root, 'legal.json'), 'utf8'));
const intro = readFileSync(join(root, 'intro.html'), 'utf8');

/** Same list as OPS_LOG_RECIPIENTS in finance-ai-mobile lib/aiDisclosure.ts. */
const OPS_LOG_RECIPIENTS = ['Anthropic'];

function privacyPolicy() {
  const doc = legal.documents?.privacy_policy;
  // Fail loudly rather than skipping: a renamed key must not retire this guard.
  assert.ok(doc, 'legal.json has no documents.privacy_policy');
  assert.equal(typeof doc.content, 'string', 'privacy_policy.content is not a string');
  assert.ok(doc.content.length > 0, 'privacy_policy.content is empty');
  return doc.content;
}

function errorDiagnosisParagraph() {
  const para = privacyPolicy()
    .split('\n')
    .find((line) => line.startsWith('Error Diagnosis:'));
  assert.ok(para, 'the "Error Diagnosis:" paragraph is gone from the Privacy Policy');
  return para;
}

test('the Privacy Policy names every error-log recipient', () => {
  const para = errorDiagnosisParagraph();
  for (const name of OPS_LOG_RECIPIENTS) {
    assert.ok(para.includes(name), `Error Diagnosis paragraph does not name ${name}`);
  }
});

test('the Privacy Policy does not describe the redaction as complete', () => {
  const para = errorDiagnosisParagraph();
  assert.match(para, /some identifiers/, 'redaction must be described as partial');
  assert.match(para, /can remain/, 'must say what can remain after redaction');
  assert.match(para, /bank account/, 'must say a bank account number can remain');
  assert.doesNotMatch(
    para,
    // Any removal verb followed by a completeness word in the same sentence.
    /\b(?:remov|strip|redact|scrub|delet|anonymi[sz])\w*\b[^.]{0,40}\b(?:all|every|any|fully|completely|entirely|PII|personally identifiable)\b/i,
    'redaction is pattern-based and partial; never claim it removes all personal information',
  );
});

test('the intro FAQ names every error-log recipient and says redaction is partial', () => {
  const faq = intro.match(/Which AI services see my data\?<\/summary><p>([^<]*)<\/p>/);
  assert.ok(faq, 'the "Which AI services see my data?" FAQ is gone from intro.html');
  for (const name of OPS_LOG_RECIPIENTS) {
    assert.ok(faq[1].includes(name), `intro FAQ does not name ${name}`);
  }
  assert.match(faq[1], /but not all/, 'intro FAQ must say not all identifiers are removed');
});
