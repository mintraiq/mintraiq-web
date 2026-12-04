/**
 * Tests for the reel renderer (draft -> 9:16 mp4).
 * Run: npm run test:render-reel   (needs ffmpeg and ffprobe; FFMPEG / FFPROBE override)
 *
 * Size, length and frame count are read back from the real mp4 with ffprobe,
 * so these cannot pass on an empty or missing file.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  FPS, MAX_REEL_SECONDS, REEL_FILE, SECONDS_PER_FRAME, RenderError, ffmpegArgs, renderReel,
} from './render-reel.mjs';
import { MAX_BODY_CHARS, MAX_HEADLINE_CHARS, PRESETS } from './template.mjs';

const CLI = join(import.meta.dirname, 'render-reel.mjs');
const FFPROBE = process.env.FFPROBE || 'ffprobe';
const tmp = () => mkdtempSync(join(tmpdir(), 'render-reel-test-'));
const draft = (over = {}) => ({
  kind: 'social',
  illustrative_chip: true,
  frames: [
    { role: 'hook', headline: 'Where did it go?', body: 'Find out in one place.' },
    { role: 'close', headline: 'Know your month', body: '' },
  ],
  ...over,
});

function probe(file) {
  const res = spawnSync(FFPROBE, [
    '-v', 'error', '-count_frames', '-show_entries',
    'stream=codec_type,codec_name,width,height,pix_fmt,nb_read_frames:format=duration',
    '-of', 'json', file,
  ], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const info = JSON.parse(res.stdout);
  return {
    video: info.streams.find((s) => s.codec_type === 'video'),
    audio: info.streams.find((s) => s.codec_type === 'audio'),
    duration: Number(info.format.duration),
  };
}

const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

test('renders a 1080x1920 H.264 reel with a silent audio track at the expected length', async () => {
  const out = tmp();
  const d = draft();
  const manifest = await renderReel(d, out);
  const file = join(out, REEL_FILE);
  const { video, audio, duration } = probe(file);

  assert.equal(video.codec_name, 'h264');
  assert.equal(video.pix_fmt, 'yuv420p');
  assert.deepEqual({ width: video.width, height: video.height }, { width: PRESETS.reel.width, height: PRESETS.reel.height });
  assert.equal(Number(video.nb_read_frames), d.frames.length * SECONDS_PER_FRAME * FPS);
  assert.ok(audio, 'reel has an audio stream');
  assert.equal(audio.codec_name, 'aac');
  assert.ok(Math.abs(duration - d.frames.length * SECONDS_PER_FRAME) < 0.1, `duration ${duration}`);

  assert.equal(manifest.file, REEL_FILE);
  assert.equal(manifest.duration_seconds, d.frames.length * SECONDS_PER_FRAME);
  assert.deepEqual(manifest.frames, ['hook', 'close']);
  assert.equal(manifest.sha256, sha(file));
  assert.deepEqual(readdirSync(out), [REEL_FILE], 'only reel.mp4 is left in outdir');
});

test('same draft renders byte-identical video (the approval hash is stable)', async () => {
  const a = await renderReel(draft(), tmp());
  const b = await renderReel(draft(), tmp());
  assert.equal(a.sha256, b.sha256);
});

test('a changed frame changes the video hash', async () => {
  const a = await renderReel(draft(), tmp());
  const changed = draft();
  changed.frames[1] = { ...changed.frames[1], headline: 'Know your week' };
  const b = await renderReel(changed, tmp());
  assert.notEqual(a.sha256, b.sha256);
});

// Overflow detection itself is tested in render-frames.test.mjs; this checks the
// reel safe area (inside Meta's caption and button overlays) still holds the
// schema-maximum text, so a valid draft never fails on the reel preset.
test('schema-maximum text renders into a reel without overflow', async () => {
  const worst = draft({ frames: [{ role: 'hook', headline: 'W'.repeat(MAX_HEADLINE_CHARS), body: 'W'.repeat(MAX_BODY_CHARS) }] });
  const manifest = await renderReel(worst, tmp());
  assert.equal(manifest.duration_seconds, SECONDS_PER_FRAME);
});

test('a draft longer than Meta allows is rejected before rendering', async () => {
  const frameCount = Math.floor(MAX_REEL_SECONDS / SECONDS_PER_FRAME) + 1;
  const frames = Array.from({ length: frameCount }, () => ({ role: 'proof', headline: 'Same', body: '' }));
  await assert.rejects(renderReel(draft({ frames }), tmp()), (err) => err instanceof RenderError && /Meta allows/.test(err.message));
});

test('an invalid draft is rejected', async () => {
  await assert.rejects(renderReel(draft({ frames: [] }), tmp()), RenderError);
});

test('ffmpeg args never fade into the first frame or out of the last', () => {
  const graph = ffmpegArgs(['a.png', 'b.png', 'c.png'], 'out.mp4')[ffmpegArgs(['a.png', 'b.png', 'c.png'], 'out.mp4').indexOf('-filter_complex') + 1];
  const [first, middle, last] = graph.split(';');
  assert.doesNotMatch(first, /fade=t=in/);
  assert.match(first, /fade=t=out/);
  assert.match(middle, /fade=t=in/);
  assert.match(middle, /fade=t=out/);
  assert.match(last, /fade=t=in/);
  assert.doesNotMatch(last, /fade=t=out/);
});

test('CLI: missing ffmpeg exits 2 with a clear error and nothing on stdout or in outdir', () => {
  const dir = tmp();
  const draftPath = join(dir, 'draft.json');
  writeFileSync(draftPath, JSON.stringify(draft()));
  const out = join(dir, 'out');
  const res = spawnSync(process.execPath, [CLI, draftPath, out], {
    encoding: 'utf8', env: { ...process.env, FFMPEG: join(dir, 'no-such-ffmpeg') },
  });
  assert.equal(res.status, 2);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /^render-reel: ffmpeg not found/);
  assert.equal(existsSync(join(out, REEL_FILE)), false);
});

test('CLI: ffmpeg failure exits 2, reports ffmpeg stderr, leaves no partial file', () => {
  const dir = tmp();
  const draftPath = join(dir, 'draft.json');
  writeFileSync(draftPath, JSON.stringify(draft()));
  const fake = join(dir, 'fake-ffmpeg');
  writeFileSync(fake, '#!/bin/sh\necho "boom from fake ffmpeg" >&2\nfor a; do last="$a"; done\necho partial > "$last"\nexit 1\n', { mode: 0o755 });
  const out = join(dir, 'out');
  const res = spawnSync(process.execPath, [CLI, draftPath, out], { encoding: 'utf8', env: { ...process.env, FFMPEG: fake } });
  assert.equal(res.status, 2);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /ffmpeg exited 1: boom from fake ffmpeg/);
  assert.deepEqual(readdirSync(out), []);
});

test('CLI: usage and unreadable draft exit 2', () => {
  const usage = spawnSync(process.execPath, [CLI], { encoding: 'utf8' });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /usage: render-reel\.mjs/);
  const missing = spawnSync(process.execPath, [CLI, join(tmp(), 'nope.json'), tmp()], { encoding: 'utf8' });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /cannot read draft/);
});

test('CLI: success prints the manifest as JSON', () => {
  const dir = tmp();
  const draftPath = join(dir, 'draft.json');
  writeFileSync(draftPath, JSON.stringify(draft()));
  const res = spawnSync(process.execPath, [CLI, draftPath, join(dir, 'out')], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const manifest = JSON.parse(res.stdout);
  assert.equal(manifest.sha256, sha(join(dir, 'out', REEL_FILE)));
});
