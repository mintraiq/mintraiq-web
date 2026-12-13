/**
 * Tests for the group diagram (draft, time -> SVG). Pure: no ffmpeg, no rsvg-convert, no browser.
 * Run: npm run test:render-diagram
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { findSocialViolations } from '../../scripts/social-copy-rules.mjs';
import { DEFAULT_BRAND } from './brand.mjs';
import { FIXED_LABELS, STILL_TIMES, diagramSvg, wrapLines } from './diagram.mjs';
import { RenderError } from './render-frames.mjs';

const draft = (over = {}) => ({
  kind: 'social',
  diagram: 'group',
  illustrative_chip: false,
  frames: [
    { role: 'hook', headline: 'This month looked fine.', body: 'Nothing big. Nothing strange.' },
    { role: 'ache', headline: 'Then the small charges lined up.', body: '' },
    { role: 'reveal', headline: 'Grouped where we can match.', body: 'Repeat charges from statements you upload.' },
    { role: 'close', headline: 'See your month grouped.', body: '' },
  ],
  ...over,
});
const withFrame = (index, over) => {
  const d = draft();
  d.frames[index] = { ...d.frames[index], ...over };
  return d;
};
const svg = (d, t, brand = DEFAULT_BRAND) => diagramSvg(d, brand, t);
const words = (markup) => [...markup.matchAll(/>([^<>]+)</g)].map(([, word]) => word.trim()).filter(Boolean);

test('frame one already shows the whole idea', () => {
  const markup = svg(draft(), 0);
  for (const word of ['This month', 'looked fine.', 'Upload', 'Group', 'See']) assert.ok(markup.includes(`>${word}<`), word);
});

test('invented charges always carry the disclosure chip', () => {
  const markup = svg(draft({ illustrative_chip: false }), 10);
  assert.ok(markup.includes('>Rent<'));
  assert.ok(markup.includes('>Illustrative example<'));
});

test('every word the diagram adds passes the social gate', () => {
  assert.ok(FIXED_LABELS.length >= 10);
  for (const label of FIXED_LABELS) assert.deepEqual(findSocialViolations(label), [], label);
});

test('nothing is drawn that is not in the draft or the fixed labels', () => {
  const allowed = new Set([...FIXED_LABELS, DEFAULT_BRAND.chip_text]);
  const drafted = draft().frames.map((f) => `${f.headline} ${f.body}`).join(' ');
  const seen = STILL_TIMES.flatMap((t) => words(svg(draft(), t)));
  assert.ok(seen.length > 20);
  for (const word of seen) assert.ok(allowed.has(word) || drafted.includes(word), `${word} was added`);
});

test('a two line headline that fits is wrapped in order', () => {
  assert.deepEqual(wrapLines('Then the small charges lined up.', 22, 2), ['Then the small charges', 'lined up.']);
});

test('a headline that cannot fit is refused and names the frame', () => {
  const d = withFrame(2, { headline: 'Grouped'.repeat(5) });
  assert.throws(() => svg(d, 12), (e) => e instanceof RenderError && /frames\[2\]/.test(e.message));
});

test('a body too long for two caption lines is refused', () => {
  const d = withFrame(0, { body: 'word '.repeat(20).trim() });
  assert.throws(() => svg(d, 1), (e) => e instanceof RenderError && /frames\[0\]/.test(e.message));
});

test('an empty body draws no caption pill', () => {
  const PILL = 'fill="#000000"';
  assert.ok(svg(draft(), 1).includes(PILL));
  assert.ok(!svg(withFrame(0, { body: '' }), 1).includes(PILL));
});

test('a close body is refused because the link button sits there', () => {
  assert.throws(() => svg(withFrame(3, { body: 'One more line.' }), 0), RenderError);
});

test('markup in copy is escaped', () => {
  const markup = svg(withFrame(0, { headline: 'A & B <x> "y"' }), 0);
  assert.ok(markup.includes('&amp;'));
  assert.ok(markup.includes('&lt;x&gt;'));
  assert.ok(!markup.includes('<x>'));
});

test('another brand is refused, never drawn with this logo', () => {
  assert.throws(() => svg(draft(), 0, { ...DEFAULT_BRAND, wordmark: 'LOCKD' }), (e) => e instanceof RenderError && /logo/.test(e.message));
});

test('an unknown diagram or the wrong roles are refused', () => {
  assert.throws(() => svg(draft({ diagram: 'pie' }), 0), RenderError);
  assert.throws(() => svg(draft({ frames: [draft().frames[0], draft().frames[3]] }), 0), RenderError);
});

test('the same draft and time give the same picture', () => {
  assert.equal(svg(draft(), 13.3), svg(draft(), 13.3));
});

test('a two line caption never leaves one word on its own, and clears the progress dots', () => {
  const markup = svg(draft(), 13);
  const rows = [...markup.matchAll(/<text [^>]*font-size="42"[^>]*>(.*?)<\/text>/g)].map(([, inner]) => inner.replace(/<[^>]+>/g, ''));
  assert.equal(rows.length, 2);
  for (const row of rows) assert.ok(row.split(' ').length >= 2, row);
  const pillTop = Number(markup.match(/<rect x="110" y="(\d+)"/)[1]);
  const [, dotY, radius] = markup.match(/<circle cx="500" cy="(\d+)" r="(\d+)"/);
  assert.ok(pillTop - (Number(dotY) + Number(radius)) >= 10, `dot reaches ${Number(dotY) + Number(radius)}, pill starts ${pillTop}`);
});

// The app's recurring list drops fitness and entertainment, and needs three payments to spot a monthly pattern.
test('the examples are kinds of bill the app lists, three of each', () => {
  for (const label of ['Rent', 'Power', 'Phone']) assert.ok(FIXED_LABELS.includes(label), label);
  for (const label of ['Gym', 'Streaming']) assert.ok(!FIXED_LABELS.includes(label), label);
  const settled = svg(draft(), 18.4);
  const dots = [...settled.matchAll(/width="44" height="44" rx="22" fill="(#[0-9A-Fa-f]{6})"/g)].map(([, colour]) => colour);
  assert.equal(dots.length, 9);
  const perColour = Object.values(Object.groupBy(dots, (colour) => colour)).map((group) => group.length);
  assert.deepEqual(perColour, [3, 3, 3]);
});

test('the uploaded input is more than one file', () => {
  assert.ok(svg(draft(), 10).includes('>Your files<'));
});
