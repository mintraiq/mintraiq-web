/**
 * Turns the diagram's SVG frames into PNGs with rsvg-convert (no browser, nothing fetched).
 * render-frames uses it for the card's stills, render-reel for the reel's image sequence.
 * Set RSVG_CONVERT to use an rsvg-convert that is not on PATH.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { DIAGRAM_SECONDS, STILL_TIMES, diagramSvg, layout } from './diagram.mjs';
import { RenderError } from './render-frames.mjs';

export const DIAGRAM_TEMPLATE_VERSION = 'diagram-1';
const WIDTH = 1080;
const HEIGHT = 1920;
const STDERR_TAIL_CHARS = 2000;

const run = promisify(execFile);

async function rasterise(svgPath, pngPath) {
  const bin = process.env.RSVG_CONVERT || 'rsvg-convert';
  try {
    await run(bin, [svgPath, '-o', pngPath]);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new RenderError(`rsvg-convert not found (tried "${bin}"); install librsvg or set RSVG_CONVERT to its path`);
    }
    throw new RenderError(`rsvg-convert failed: ${(err.stderr || err.message).slice(-STDERR_TAIL_CHARS).trim()}`);
  }
}

/** Draws the reel at each time into the matching PNG path, one process per core. */
async function drawAll(draft, brand, shots) {
  const work = mkdtempSync(join(tmpdir(), 'render-diagram-'));
  let next = 0;
  let failure;
  const worker = async () => {
    while (next < shots.length && !failure) {
      const i = next++;
      const svg = join(work, `${i}.svg`);
      try {
        writeFileSync(svg, diagramSvg(draft, brand, shots[i].t));
        await rasterise(svg, shots[i].png);
        rmSync(svg);
      } catch (err) {
        failure ??= err;
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: availableParallelism() }, worker));
    if (failure) throw failure;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** One settled still per draft frame, named like the frame template's files. */
export async function renderDiagramStills(draft, outdir, { brand }) {
  layout(draft);
  mkdirSync(outdir, { recursive: true });
  const frames = draft.frames.map(({ role }, i) => ({ file: `frame-${i + 1}-${role}.png`, role, width: WIDTH, height: HEIGHT }));
  await drawAll(draft, brand, frames.map(({ file }, i) => ({ t: STILL_TIMES[i], png: join(outdir, file) })));
  return frames;
}

/** Every frame of the reel into `dir`; returns the ffmpeg input pattern. */
export async function renderDiagramSequence(draft, dir, { brand, fps }) {
  layout(draft);
  const name = (i) => `f${String(i).padStart(4, '0')}.png`;
  await drawAll(draft, brand, Array.from({ length: DIAGRAM_SECONDS * fps }, (_, i) => ({ t: i / fps, png: join(dir, name(i)) })));
  return join(dir, 'f%04d.png');
}
