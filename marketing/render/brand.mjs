/**
 * The brand a frame is drawn in: wordmark, chip text and colour tokens.
 *
 * agent-shop renders every product's reels with this one renderer, so the brand
 * is an input, not a constant. agent-shop validates the product's brand profile,
 * writes it as canonical JSON (brand.json) and passes its path with --brand; the
 * sha256 of those bytes is part of the approval pin, so changing the profile
 * voids an approval. Without --brand the renderer draws MintrAIQ (DEFAULT_BRAND),
 * which keeps this repo's own scripts and the bit-exact golden output unchanged.
 *
 * Every value is interpolated into HTML or CSS, so each is checked against a
 * narrow shape here; a value that does not fit is a BrandError (a RenderError at the CLI), never drawn.
 *
 * The wordmark and chip text are burned into the pixels, and the claims gate
 * never scans brand.json or the reel. So they are checked here too: the
 * wordmark must pass the full social gate (retired and uncleared names), and the
 * chip text must be the register's disclosure wording exactly, because the
 * chip is the FTA disclosure on illustrative figures and must not be reworded.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { REGISTER } from '../../scripts/claims-register.mjs';
import { findSocialViolations } from '../../scripts/social-copy-rules.mjs';
import { TOKENS, TOKENS_VERSION } from './tokens.mjs';

export const DEFAULT_BRAND = Object.freeze({
  wordmark: 'MintrAIQ',
  chip_text: 'Illustrative example',
  tokens_version: TOKENS_VERSION,
  tokens: TOKENS,
});

export const MAX_WORDMARK_CHARS = 40;
export const MAX_CHIP_CHARS = 40;
export const MAX_VERSION_CHARS = 40;

const HEX = /^#[0-9A-Fa-f]{6}$/;
const RGBA = /^rgba\(\d{1,3}, \d{1,3}, \d{1,3}, (0|1|0?\.\d+)\)$/;
const PX = /^\d{1,4}px$/;
const VERSION = /^[A-Za-z0-9._-]+$/;
const TOKEN_SHAPES = Object.freeze({
  canvas: HEX,
  textPrimary: HEX,
  textSecondary: HEX,
  accentGreen: HEX,
  accentBlue: HEX,
  accentYellow: HEX,
  ambientGreen: RGBA,
  ambientBlue: RGBA,
  radiusFull: PX,
});
const BRAND_KEYS = Object.freeze(['chip_text', 'tokens', 'tokens_version', 'wordmark']);

export class BrandError extends Error {}

function text(value, name, max) {
  if (typeof value !== 'string' || value.trim() === '') throw new BrandError(`brand.${name} must be a non-empty string`);
  if (value.length > max) throw new BrandError(`brand.${name} exceeds ${max} chars`);
}

export function validateBrand(brand) {
  if (brand === null || typeof brand !== 'object' || Array.isArray(brand)) throw new BrandError('brand is not an object');
  const keys = Object.keys(brand).sort();
  if (keys.join() !== BRAND_KEYS.join()) throw new BrandError(`brand keys must be exactly ${BRAND_KEYS.join(', ')}`);
  text(brand.wordmark, 'wordmark', MAX_WORDMARK_CHARS);
  text(brand.chip_text, 'chip_text', MAX_CHIP_CHARS);
  const violations = findSocialViolations(brand.wordmark);
  if (violations.length > 0) {
    throw new BrandError(`brand.wordmark fails the claims gate: ${violations.map((v) => v.id).join(', ')}`);
  }
  if (brand.chip_text !== REGISTER.illustrative_chip) {
    throw new BrandError(`brand.chip_text must be the register's disclosure "${REGISTER.illustrative_chip}"`);
  }
  text(brand.tokens_version, 'tokens_version', MAX_VERSION_CHARS);
  if (!VERSION.test(brand.tokens_version)) throw new BrandError('brand.tokens_version has characters outside [A-Za-z0-9._-]');
  const tokens = brand.tokens;
  if (tokens === null || typeof tokens !== 'object' || Array.isArray(tokens)) throw new BrandError('brand.tokens is not an object');
  const expected = Object.keys(TOKEN_SHAPES).sort();
  if (Object.keys(tokens).sort().join() !== expected.join()) {
    throw new BrandError(`brand.tokens keys must be exactly ${expected.join(', ')}`);
  }
  for (const [name, shape] of Object.entries(TOKEN_SHAPES)) {
    if (typeof tokens[name] !== 'string' || !shape.test(tokens[name])) {
      throw new BrandError(`brand.tokens.${name} is not a valid value`);
    }
  }
  return brand;
}

/** Reads and validates brand.json; returns the brand and the sha256 of the exact bytes read. */
export function loadBrand(path) {
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (err) {
    throw new BrandError(`cannot read brand ${path}: ${err.message}`);
  }
  let brand;
  try {
    brand = JSON.parse(bytes.toString('utf8'));
  } catch (err) {
    throw new BrandError(`brand ${path} is not JSON: ${err.message}`);
  }
  return { brand: validateBrand(brand), sha256: createHash('sha256').update(bytes).digest('hex') };
}
