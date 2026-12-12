#!/usr/bin/env node
/**
 * Render a marketing_draft (kind social) to a 9:16 reel video.
 *
 *   node marketing/render/render-reel.mjs <draft.json> <outdir> [--brand brand.json]
 *
 * What it does: draws each frame with render-frames (reel preset, 1080x1920),
 * then joins the PNGs with ffmpeg into <outdir>/reel.mp4. Each frame holds for
 * SECONDS_PER_FRAME with a short fade between frames. The audio track is
 * silence, because Instagram rejects some reels that have no audio stream.
 *
 * A draft with a `diagram` is animated instead (diagram.mjs): every frame is drawn and rasterised with
 * rsvg-convert, for DIAGRAM_SECONDS, with the same codecs and silent track.
 *
 * --brand draws the reel in a product's brand (see brand.mjs) and adds
 * brand_sha256, the sha256 of that file's bytes, to the manifest.
 *
 * Why it exists: the reel is the post. Its sha256 goes into the approval hash,
 * so the video the founder approves in Slack is the exact file that publishes.
 *
 * Plain Node + ffmpeg, nothing agent-specific: any person, CI job or coding
 * agent can run it. Set FFMPEG to use an ffmpeg that is not on PATH.
 *
 * Output contract matches render-frames: a JSON manifest on stdout only on
 * success; any failure exits non-zero with the reason on stderr (2 for a
 * render error such as overflow or a missing ffmpeg, 1 otherwise), and no
 * partial reel.mp4 is left behind.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { BrandError, DEFAULT_BRAND, validateBrand } from './brand.mjs';
import { DIAGRAM_SECONDS } from './diagram.mjs';
import { DIAGRAM_TEMPLATE_VERSION, renderDiagramSequence } from './diagram-render.mjs';
import { RenderError, brandFromFlag, renderDraft, takeFlag, validateDraft } from './render-frames.mjs';

export { RenderError };

export const REEL_PRESET = 'reel';
export const REEL_FILE = 'reel.mp4';
export const SECONDS_PER_FRAME = 3;
export const FADE_SECONDS = 0.5;
export const FPS = 30;
// Meta's reel limits for FB and IG publishing via the Graph API.
export const MIN_REEL_SECONDS = 3;
export const MAX_REEL_SECONDS = 90;
const AUDIO_SAMPLE_RATE = 48000;
const STDERR_TAIL_CHARS = 2000;

export function reelDurationSeconds(frameCount) {
  return frameCount * SECONDS_PER_FRAME;
}

function checkDuration(frameCount) {
  const seconds = reelDurationSeconds(frameCount);
  if (seconds < MIN_REEL_SECONDS || seconds > MAX_REEL_SECONDS) {
    throw new RenderError(
      `reel would be ${seconds}s (${frameCount} frames x ${SECONDS_PER_FRAME}s); `
      + `Meta allows ${MIN_REEL_SECONDS}-${MAX_REEL_SECONDS}s`,
    );
  }
  return seconds;
}

const silentTrack = (seconds) => ['-f', 'lavfi', '-t', String(seconds), '-i', `anullsrc=channel_layout=stereo:sample_rate=${AUDIO_SAMPLE_RATE}`];

const outputArgs = (seconds, outFile) => [
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-threads', '1',
  '-c:a', 'aac', '-t', String(seconds),
  '-movflags', '+faststart',
  '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', '-map_metadata', '-1',
  '-f', 'mp4', outFile,
];

/** ffmpeg arguments that join the PNGs into one H.264 + silent AAC mp4. */
export function ffmpegArgs(pngPaths, outFile) {
  const n = pngPaths.length;
  const total = reelDurationSeconds(n);
  const inputs = pngPaths.flatMap((png) => [
    '-loop', '1', '-framerate', String(FPS), '-t', String(SECONDS_PER_FRAME), '-i', png,
  ]);
  // No fade into the first frame (it is the thumbnail and the hook) and no
  // fade out of the last (the close holds on screen).
  const segments = pngPaths.map((_, i) => {
    const fades = [];
    if (i > 0) fades.push(`fade=t=in:st=0:d=${FADE_SECONDS}`);
    if (i < n - 1) fades.push(`fade=t=out:st=${SECONDS_PER_FRAME - FADE_SECONDS}:d=${FADE_SECONDS}`);
    return `[${i}:v]${['format=yuv420p', ...fades].join(',')}[v${i}]`;
  });
  const concat = `${pngPaths.map((_, i) => `[v${i}]`).join('')}concat=n=${n}:v=1:a=0[v]`;
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    ...inputs,
    ...silentTrack(total),
    '-filter_complex', [...segments, concat].join(';'),
    '-map', '[v]', '-map', `${n}:a`,
    ...outputArgs(total, outFile),
  ];
}

function runFfmpeg(args) {
  const bin = process.env.FFMPEG || 'ffmpeg';
  const res = spawnSync(bin, args, { encoding: 'utf8' });
  if (res.error?.code === 'ENOENT') {
    throw new RenderError(`ffmpeg not found (tried "${bin}"); install ffmpeg or set FFMPEG to its path`);
  }
  if (res.error) throw new RenderError(`ffmpeg could not start: ${res.error.message}`);
  if (res.status !== 0) {
    throw new RenderError(`ffmpeg exited ${res.status}: ${(res.stderr || '').slice(-STDERR_TAIL_CHARS).trim()}`);
  }
}

async function renderDiagramReel(draft, outdir, brand) {
  try {
    validateBrand(brand);
  } catch (err) {
    if (err instanceof BrandError) throw new RenderError(err.message);
    throw err;
  }
  const work = mkdtempSync(join(tmpdir(), 'render-reel-'));
  const finalPath = join(outdir, REEL_FILE);
  const partialPath = `${finalPath}.partial`;
  try {
    const pattern = await renderDiagramSequence(draft, work, { brand, fps: FPS });
    mkdirSync(outdir, { recursive: true });
    runFfmpeg([
      '-hide_banner', '-loglevel', 'error', '-y',
      '-framerate', String(FPS), '-i', pattern,
      ...silentTrack(DIAGRAM_SECONDS),
      '-map', '0:v', '-map', '1:a',
      ...outputArgs(DIAGRAM_SECONDS, partialPath),
    ]);
    renameSync(partialPath, finalPath);
    return {
      template_version: DIAGRAM_TEMPLATE_VERSION,
      tokens_version: brand.tokens_version,
      preset: REEL_PRESET,
      file: REEL_FILE,
      width: 1080,
      height: 1920,
      fps: FPS,
      diagram: draft.diagram,
      duration_seconds: DIAGRAM_SECONDS,
      frames: draft.frames.map(({ role }) => role),
      sha256: createHash('sha256').update(readFileSync(finalPath)).digest('hex'),
    };
  } finally {
    rmSync(partialPath, { force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

export async function renderReel(draft, outdir, { brand = DEFAULT_BRAND } = {}) {
  validateDraft(draft);
  if (draft.diagram !== undefined) return renderDiagramReel(draft, outdir, brand);
  const seconds = checkDuration(draft.frames.length);
  const framesDir = mkdtempSync(join(tmpdir(), 'render-reel-'));
  mkdirSync(outdir, { recursive: true });
  const finalPath = join(outdir, REEL_FILE);
  const partialPath = `${finalPath}.partial`;
  try {
    const frames = await renderDraft(draft, framesDir, { preset: REEL_PRESET, brand });
    runFfmpeg(ffmpegArgs(frames.frames.map((f) => join(framesDir, f.file)), partialPath));
    renameSync(partialPath, finalPath);
    const sha256 = createHash('sha256').update(readFileSync(finalPath)).digest('hex');
    const { width, height } = frames.frames[0];
    return {
      template_version: frames.template_version,
      tokens_version: frames.tokens_version,
      preset: REEL_PRESET,
      file: REEL_FILE,
      width,
      height,
      fps: FPS,
      seconds_per_frame: SECONDS_PER_FRAME,
      duration_seconds: seconds,
      frames: frames.frames.map(({ role }) => role),
      sha256,
    };
  } finally {
    rmSync(partialPath, { force: true });
    rmSync(framesDir, { recursive: true, force: true });
  }
}

const USAGE = 'usage: render-reel.mjs <draft.json> <outdir> [--brand brand.json]';

async function main(argv) {
  const args = argv.slice();
  const { brand, sha256: brandSha } = brandFromFlag(takeFlag(args, '--brand', USAGE));
  const [draftPath, outdir, ...extra] = args;
  if (!draftPath || !outdir || extra.length) throw new RenderError(USAGE);
  let draft;
  try {
    draft = JSON.parse(readFileSync(draftPath, 'utf8'));
  } catch (err) {
    throw new RenderError(`cannot read draft ${draftPath}: ${err.message}`);
  }
  const manifest = await renderReel(draft, resolve(outdir), { brand });
  if (brandSha) manifest.brand_sha256 = brandSha;
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    process.stderr.write(`render-reel: ${err.message}\n`);
    process.exit(err instanceof RenderError ? 2 : 1);
  });
}
