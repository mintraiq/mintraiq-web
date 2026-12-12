/**
 * Tests for the diagram reel and its card stills, read back from the real files.
 * Run: npm run test:render-diagram   (needs rsvg-convert, ffmpeg and ffprobe; RSVG_CONVERT / FFMPEG / FFPROBE override)
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

import { renderDraft } from './render-frames.mjs';

const REEL_CLI = join(import.meta.dirname, 'render-reel.mjs');
const FRAMES_CLI = join(import.meta.dirname, 'render-frames.mjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'diagram-render-test-'));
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

function cli(script, d, extra = [], env = {}) {
  const dir = tmp();
  const out = join(dir, 'out');
  writeFileSync(join(dir, 'draft.json'), JSON.stringify(d));
  const res = spawnSync(process.execPath, [script, join(dir, 'draft.json'), out, ...extra], {
    encoding: 'utf8', env: { ...process.env, ...env },
  });
  return { ...res, out };
}

const pngSize = (file) => {
  const bytes = readFileSync(file);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

test('the reel is a 24 s 1080x1920 H.264 file with silent audio', () => {
  const res = cli(REEL_CLI, draft());
  assert.equal(res.status, 0, res.stderr);
  const manifest = JSON.parse(res.stdout);
  const file = join(res.out, 'reel.mp4');
  const probe = spawnSync(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-count_frames', '-show_entries',
    'stream=codec_type,codec_name,width,height,pix_fmt,nb_read_frames:format=duration', '-of', 'json', file], { encoding: 'utf8' });
  const info = JSON.parse(probe.stdout);
  const video = info.streams.find((s) => s.codec_type === 'video');
  assert.equal(video.codec_name, 'h264');
  assert.equal(video.pix_fmt, 'yuv420p');
  assert.deepEqual([video.width, video.height, Number(video.nb_read_frames)], [1080, 1920, 720]);
  assert.equal(info.streams.find((s) => s.codec_type === 'audio').codec_name, 'aac');
  assert.ok(Math.abs(Number(info.format.duration) - 24) < 0.1);
  assert.equal(manifest.sha256, createHash('sha256').update(readFileSync(file)).digest('hex'));
  assert.deepEqual([manifest.template_version, manifest.diagram, manifest.duration_seconds, manifest.file], ['diagram-1', 'group', 24, 'reel.mp4']);
});

// agent-shop passes no --preset.
test('render-frames with no --preset draws one 1080x1920 still per draft frame', () => {
  const res = cli(FRAMES_CLI, draft());
  assert.equal(res.status, 0, res.stderr);
  const names = ['frame-1-hook.png', 'frame-2-ache.png', 'frame-3-reveal.png', 'frame-4-close.png'];
  assert.deepEqual(JSON.parse(res.stdout).frames.map((f) => f.file), names);
  for (const name of names) assert.deepEqual(pngSize(join(res.out, name)), [1080, 1920], name);
});

for (const preset of ['square', 'feed']) {
  test(`an explicit ${preset} preset is refused for a diagram`, () => {
    const res = cli(FRAMES_CLI, draft(), ['--preset', preset]);
    assert.equal(res.status, 2);
    assert.match(res.stderr, /only as a reel/);
  });
}

test('a missing rsvg-convert fails loudly and leaves no reel', () => {
  const res = cli(REEL_CLI, draft(), [], { RSVG_CONVERT: '/nonexistent/rsvg-convert' });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /rsvg-convert not found/);
  assert.equal(res.stdout, '');
  assert.ok(!existsSync(res.out) || readdirSync(res.out).length === 0);
});

test('an unfittable headline fails the render and leaves no reel', () => {
  const d = draft();
  d.frames[0].headline = 'Grouped'.repeat(5);
  const res = cli(REEL_CLI, d);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /frames\[0\]/);
  assert.ok(!existsSync(res.out) || readdirSync(res.out).length === 0);
});

const noChromium = !existsSync(chromium.executablePath()) && 'Chromium is not installed (npx playwright install chromium)';

test('a draft without a diagram still uses the frame template', { skip: noChromium }, async () => {
  const { diagram, ...plain } = draft();
  const manifest = await renderDraft(plain, tmp());
  assert.equal(manifest.template_version, 'template-1');
});
