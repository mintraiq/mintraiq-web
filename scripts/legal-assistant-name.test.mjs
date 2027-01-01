/**
 * The legal documents must not name the assistant.
 *
 * "Mintr" and "Mintor" are retired names and the assistant is unnamed
 * (marketing/claims/rules.json, rule brand-retired-names). Until 1 Jan 2027 the
 * privacy policy still said "the questions you ask Mintor", so the IPP3 notice
 * described something the app does not call by that name. The patterns are read
 * from the claims rule so the two cannot drift.
 *
 * Mobile's consent card (finance-ai-mobile lib/aiDisclosure.ts) has the same guard.
 *
 * Run: node --test scripts/legal-assistant-name.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const legal = JSON.parse(readFileSync(join(root, 'legal.json'), 'utf8'));
const rules = JSON.parse(readFileSync(join(root, 'marketing/claims/rules.json'), 'utf8'));

const LEGAL_DOCS = ['terms_of_service', 'privacy_policy'];

function retiredNamePatterns() {
  const rule = (rules.rules ?? []).find((r) => r.id === 'brand-retired-names');
  assert.ok(rule, 'marketing/claims/rules.json has no brand-retired-names rule');
  const patterns = rule.match.filter((m) => m.type === 'regex');
  assert.ok(patterns.length > 0, 'brand-retired-names has no regex patterns');
  return patterns.map((m) => new RegExp(m.pattern, m.flags));
}

test('the retired-name patterns catch the old wording', () => {
  const patterns = retiredNamePatterns();
  assert.ok(patterns.some((p) => p.test('answer the questions you ask Mintor.')));
  assert.ok(!patterns.some((p) => p.test('the questions you ask the MintrAIQ assistant.')));
});

test('no legal document uses a retired assistant name', () => {
  const patterns = retiredNamePatterns();
  for (const key of LEGAL_DOCS) {
    const content = legal.documents?.[key]?.content;
    assert.equal(typeof content, 'string', `legal.json has no ${key} content`);
    assert.ok(content.length > 0, `${key} content is empty`);
    for (const pattern of patterns) {
      const hit = content.match(pattern);
      assert.equal(hit, null, `${key} uses a retired name: "${hit?.[0]}"`);
    }
  }
});
