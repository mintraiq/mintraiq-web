/**
 * Tests for the brand input (brand.mjs) and its --brand wiring in both CLIs.
 * Run: npm run test:render-frames   (the reel CLI test needs ffmpeg)
 *
 * The brand is interpolated into HTML and CSS, and its sha256 is part of the
 * approval pin, so: the default must render exactly what the renderer drew
 * before brands existed, a bad brand must never be drawn, and the manifest
 * must report the sha of the exact bytes it was given.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { BrandError, DEFAULT_BRAND, loadBrand, validateBrand } from './brand.mjs';
import { RenderError, renderDraft } from './render-frames.mjs';
import { BRAND_TEXT, CHIP_TEXT, renderFrameHtml } from './template.mjs';
import { TOKENS, TOKENS_VERSION } from './tokens.mjs';

const FRAMES_CLI = join(import.meta.dirname, 'render-frames.mjs');
const REEL_CLI = join(import.meta.dirname, 'render-reel.mjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'brand-test-'));
const frame = { role: 'hook', headline: 'Where did it go?', body: 'One place.' };
const draft = { kind: 'social', illustrative_chip: true, frames: [frame] };
const other = () => ({
  wordmark: 'Acme',
  chip_text: 'Illustrative example',
  tokens_version: 'acme-1',
  tokens: { ...TOKENS, accentGreen: '#123456' },
});
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

function writeJson(dir, name, value) {
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
}

test('the default brand is the values the renderer drew before brands existed', () => {
  assert.equal(DEFAULT_BRAND.wordmark, 'MintrAIQ');
  assert.equal(DEFAULT_BRAND.chip_text, 'Illustrative example');
  assert.equal(DEFAULT_BRAND.tokens_version, TOKENS_VERSION);
  assert.deepEqual(DEFAULT_BRAND.tokens, TOKENS);
  assert.equal(BRAND_TEXT, DEFAULT_BRAND.wordmark);
  assert.equal(CHIP_TEXT, DEFAULT_BRAND.chip_text);
});

test('a brand file holding the default values renders identical HTML to no brand at all', () => {
  const { brand } = loadBrand(writeJson(tmp(), 'brand.json', DEFAULT_BRAND));
  const without = renderFrameHtml({ frame, illustrativeChip: true, preset: 'reel' });
  const withBrand = renderFrameHtml({ frame, illustrativeChip: true, preset: 'reel', brand });
  assert.equal(withBrand, without);
});

test('another brand draws its own wordmark, colour and version, and the register chip', () => {
  const html = renderFrameHtml({ frame, illustrativeChip: true, brand: other() });
  assert.match(html, /data-testid="brand">Acme</);
  assert.match(html, /data-testid="illustrative-chip">Illustrative example</);
  assert.match(html, /#123456/);
  assert.match(html, /data-tokens-version="acme-1"/);
  assert.doesNotMatch(html, /MintrAIQ|tokens-1/);
});

test('the chip text must be the register disclosure word for word (FTA: the chip is the disclosure)', () => {
  for (const chip_text of ['Typical savings', 'Sample only', 'illustrative example', 'Illustrative example.']) {
    assert.throws(() => validateBrand({ ...other(), chip_text }), /chip_text must be the register/, chip_text);
  }
  assert.doesNotThrow(() => validateBrand(other()));
});

test('a wordmark the claims gate blocks is refused (retired and uncleared names)', () => {
  for (const wordmark of ['Mintr', 'Mintor', 'Kiko', 'Tui']) {
    assert.throws(() => validateBrand({ ...other(), wordmark }), /wordmark fails the claims gate/, wordmark);
  }
});

test('loadBrand applies the same copy checks to a brand file', () => {
  const path = writeJson(tmp(), 'brand.json', { ...other(), chip_text: 'Typical savings' });
  assert.throws(() => loadBrand(path), /chip_text must be the register/);
});

test('the wordmark is escaped, never injected as markup', () => {
  const html = renderFrameHtml({ frame, illustrativeChip: false, brand: { ...other(), wordmark: '<b>x</b>' } });
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
});

test('validateBrand rejects anything that does not fit its shape', () => {
  const bad = [
    null,
    [],
    { ...other(), extra: 1 },
    (({ wordmark, ...rest }) => rest)(other()),
    { ...other(), wordmark: '' },
    { ...other(), wordmark: 'W'.repeat(41) },
    { ...other(), chip_text: 7 },
    { ...other(), tokens_version: 'has space' },
    { ...other(), tokens: { ...TOKENS, canvas: 'red' } },
    { ...other(), tokens: { ...TOKENS, canvas: '#000; } body { display:none' } },
    { ...other(), tokens: { ...TOKENS, ambientBlue: 'rgba(1,2,3,0.2)' } },
    { ...other(), tokens: { ...TOKENS, radiusFull: '999em' } },
    { ...other(), tokens: { ...TOKENS, extra: '#000000' } },
    { ...other(), tokens: (({ canvas, ...rest }) => rest)(TOKENS) },
  ];
  for (const brand of bad) assert.throws(() => validateBrand(brand), BrandError, JSON.stringify(brand));
  assert.equal(bad.length, 14, 'every bad case above was checked');
});

test('renderDraft refuses an invalid brand as a RenderError before drawing', async () => {
  await assert.rejects(renderDraft(draft, tmp(), { brand: { ...other(), tokens: {} } }), RenderError);
});

test('loadBrand fails loudly on a missing or non-JSON file and hashes the exact bytes', () => {
  const dir = tmp();
  assert.throws(() => loadBrand(join(dir, 'missing.json')), /cannot read brand/);
  const junk = join(dir, 'junk.json');
  writeFileSync(junk, 'not json');
  assert.throws(() => loadBrand(junk), /is not JSON/);
  const bytes = JSON.stringify(other());
  const path = join(dir, 'ok.json');
  writeFileSync(path, bytes);
  assert.equal(loadBrand(path).sha256, sha(Buffer.from(bytes)));
});

test('CLI: --brand adds brand_sha256 of the file bytes; without it there is none', () => {
  const dir = tmp();
  const draftPath = writeJson(dir, 'draft.json', draft);
  const brandPath = writeJson(dir, 'brand.json', other());
  const withBrand = spawnSync(process.execPath, [FRAMES_CLI, draftPath, join(dir, 'a'), '--brand', brandPath], { encoding: 'utf8' });
  assert.equal(withBrand.status, 0, withBrand.stderr);
  const manifest = JSON.parse(withBrand.stdout);
  assert.equal(manifest.brand_sha256, sha(Buffer.from(JSON.stringify(other()))));
  assert.equal(manifest.tokens_version, 'acme-1');
  const plain = spawnSync(process.execPath, [FRAMES_CLI, draftPath, join(dir, 'b')], { encoding: 'utf8' });
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(JSON.parse(plain.stdout).brand_sha256, undefined);
});

test('CLI: a missing, invalid or valueless --brand exits 2 with nothing on stdout', () => {
  const dir = tmp();
  const draftPath = writeJson(dir, 'draft.json', draft);
  const invalid = writeJson(dir, 'bad.json', { ...other(), wordmark: '' });
  const cases = [
    [[FRAMES_CLI, draftPath, join(dir, 'o1'), '--brand', join(dir, 'nope.json')], /cannot read brand/],
    [[FRAMES_CLI, draftPath, join(dir, 'o2'), '--brand', invalid], /brand\.wordmark/],
    [[FRAMES_CLI, draftPath, join(dir, 'o3'), '--brand'], /usage: render-frames/],
    [[REEL_CLI, draftPath, join(dir, 'o4'), '--brand', join(dir, 'nope.json')], /cannot read brand/],
  ];
  for (const [args, message] of cases) {
    const res = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(res.status, 2, res.stderr);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, message);
  }
});

test('CLI: the reel reports brand_sha256 and a changed brand changes the video', () => {
  const dir = tmp();
  const draftPath = writeJson(dir, 'draft.json', draft);
  const run = (brand, out) => {
    const res = spawnSync(process.execPath, [REEL_CLI, draftPath, join(dir, out), '--brand', writeJson(dir, `${out}.json`, brand)], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  };
  const a = run(DEFAULT_BRAND, 'a');
  const b = run(other(), 'b');
  assert.equal(a.brand_sha256, sha(Buffer.from(JSON.stringify(DEFAULT_BRAND))));
  assert.notEqual(a.brand_sha256, b.brand_sha256);
  assert.notEqual(a.sha256, b.sha256);
});
