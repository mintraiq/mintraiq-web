/**
 * The group diagram: a pure function from (draft, brand, time in seconds) to one SVG frame of the reel.
 *
 * Four scenes (0, 4, 11, 19 s): the whole idea on the first frame, charges dropping out of the uploaded file,
 * the charges flying into groups, then the logo and link. Each scene takes its headline from the draft's
 * frame of the same position, and its caption pill from that frame's body (the last scene has the link button
 * instead). The words the diagram draws itself are FIXED_LABELS, held to the social gate by a test.
 *
 * No clock, randomness or network. Words stay between y 270 and 1248: Facebook draws over the rest.
 * The charges are invented examples, so the disclosure chip shows whenever they do, whatever the draft says.
 * They are kinds of bill the app's recurring list keeps (it drops fitness and entertainment), three of each
 * (it needs three payments to spot a pattern).
 * Nothing here draws a bank: the input is a file the person uploads.
 */

import { readFileSync } from 'node:fs';

import { RenderError, validateDraft } from './render-frames.mjs';

export const DIAGRAMS = Object.freeze(['group']);
export const DIAGRAM_SECONDS = 24;
export const STILL_TIMES = Object.freeze([0, 10.4, 18.4, 23.5]);
export const GROUP_ROLES = Object.freeze(['hook', 'ache', 'reveal', 'close']);
export const FIXED_LABELS = Object.freeze([
  'Upload', 'Group', 'See', 'Your files', 'Rent', 'Power', 'Phone', 'weekly', 'monthly', 'mintraiq.com/go',
]);

const [UPLOAD, GROUP, SEE, YOUR_FILES, RENT, POWER, PHONE, WEEKLY, MONTHLY, LINK] = FIXED_LABELS;
const HEADLINE_LINE_CHARS = 22;
const HEADLINE_LARGE_CHARS = 18; // longest line that still fits at the large size
const CAPTION_LINE_CHARS = 34;
const MAX_LINES = 2;
const ACCENT_WORDS = 2;
const PANEL = '#0E1A30';
const FONT = 'Helvetica Neue, Liberation Sans, Arial, sans-serif';

// A logo is drawn only for the brand it belongs to; another product needs its own files here.
const LOGOS = Object.freeze({
  MintrAIQ: {
    leaf: new URL('../../assets/mintr-leaf-mark.png', import.meta.url),
    wordmark: new URL('./assets/mintraiq-wordmark-transparent.png', import.meta.url),
  },
});
const logoCache = new Map();

function logosFor(name) {
  if (!Object.hasOwn(LOGOS, name)) throw new RenderError(`no logo is registered for brand ${JSON.stringify(name)}`);
  if (!logoCache.has(name)) {
    const uri = (url) => `data:image/png;base64,${readFileSync(url).toString('base64')}`;
    logoCache.set(name, { leaf: uri(LOGOS[name].leaf), wordmark: uri(LOGOS[name].wordmark) });
  }
  return logoCache.get(name);
}

/** Greedy word wrap. Text that cannot fit is an error, never cut. */
export function wrapLines(text, maxChars, maxLines) {
  const lines = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (word.length > maxChars) throw new RenderError(`"${word}" is longer than a ${maxChars} character line`);
    const last = lines.length - 1;
    if (last >= 0 && lines[last].length + 1 + word.length <= maxChars) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  if (lines.length > maxLines) throw new RenderError(`text needs ${lines.length} lines, ${maxLines} fit: "${text}"`);
  return lines;
}

/** The two most even lines. Fits exactly when the greedy wrap does, which also refuses what cannot fit. */
function evenLines(fitted) {
  const words = fitted.join(' ').split(' ');
  if (words.length < 2) return fitted;
  const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
  const longest = (lines) => Math.max(...lines.map((line) => line.length));
  return splits.reduce((best, lines) => (longest(lines) < longest(best) ? lines : best));
}

/** Validates a diagram draft and wraps its words, so anything that cannot be drawn fails before rendering. */
export function layout(draft) {
  validateDraft(draft);
  if (!DIAGRAMS.includes(draft.diagram)) throw new RenderError(`unknown diagram ${JSON.stringify(draft.diagram)}`);
  const roles = draft.frames.map((frame) => frame.role).join();
  if (roles !== GROUP_ROLES.join()) throw new RenderError(`the ${draft.diagram} diagram needs frames ${GROUP_ROLES.join()}, got ${roles}`);
  if (draft.frames.at(-1).body.trim() !== '') throw new RenderError('frames[3] (close): the body must be empty; the link sits there');
  const fit = (wrap, i) => {
    try {
      return wrap();
    } catch (err) {
      throw new RenderError(`frames[${i}] (${draft.frames[i].role}): ${err.message}`);
    }
  };
  return draft.frames.map((frame, i) => ({
    // A headline is drawn in two colours, so it is split even when it would fit one line.
    headline: fit(() => evenLines(wrapLines(frame.headline, HEADLINE_LINE_CHARS, MAX_LINES)), i),
    caption: fit(() => {
      const lines = wrapLines(frame.body, CAPTION_LINE_CHARS, MAX_LINES);
      return lines.length > 1 ? evenLines(lines) : lines;
    }, i),
  }));
}

const escapeXml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const clamp = (v) => Math.max(0, Math.min(1, v));
const ease = (v) => (v < 0.5 ? 4 * v * v * v : 1 - ((-2 * v + 2) ** 3) / 2);
const overshoot = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : 1 + 2.6 * (v - 1) ** 3 + 1.6 * (v - 1) ** 2);
const progress = (t, start, length) => ease(clamp((t - start) / length));
const mix = (a, b, k) => a + (b - a) * k;
const during = (t, start, end, fade = 0.3) => progress(t, start, fade) * (1 - progress(t, end - fade, fade));

export function diagramSvg(draft, brand, t) {
  const scenes = layout(draft);
  const logo = logosFor(brand.wordmark);
  const c = brand.tokens;
  const [G, B, Y] = [c.accentGreen, c.accentBlue, c.accentYellow];

  const text = (x, y, s, size = 40, fill = c.textPrimary, weight = 700, anchor = 'middle') =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${escapeXml(s)}</text>`;
  const box = (x, y, w, h, stroke = 'rgba(148,163,184,.45)', fill = PANEL, r = 32) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="4"/>`;
  const fade = (o, body, dy = 0) => (o <= 0.001 ? '' : `<g opacity="${o}" transform="translate(0 ${dy})">${body}</g>`);
  const grow = (k, cx, cy, body) => (k <= 0.001 ? '' : `<g transform="translate(${cx} ${cy}) scale(${k}) translate(${-cx} ${-cy})">${body}</g>`);
  const image = (href, x, y, w, h) => `<image href="${href}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  const file = (x, y) => `<g transform="translate(${x} ${y})" fill="none" stroke="${c.textPrimary}" stroke-width="7" stroke-linejoin="round">`
    + `<path d="M0 0 H80 L120 40 V160 H0 Z"/><path d="M80 0 V40 H120"/><path d="M24 75 H96 M24 103 H96 M24 131 H70" stroke="${c.textSecondary}" stroke-linecap="round"/></g>`;
  const arrow = (x1, y, x2) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${G}" stroke-width="7" stroke-linecap="round" stroke-dasharray="2 18"/>`
    + `<path d="M${x2 - 20} ${y - 18} L${x2 + 4} ${y} L${x2 - 20} ${y + 18}" fill="none" stroke="${G}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;

  const headline = (i, start, end) => {
    const lines = scenes[i].headline;
    const size = Math.max(...lines.map((line) => line.length)) <= HEADLINE_LARGE_CHARS ? 80 : 68;
    const opacity = (start === 0 ? 1 : progress(t, start, 0.5)) * (1 - progress(t, end - 0.3, 0.3));
    const body = lines.map((line, n) => text(540, 450 + n * 95, line, size, n === 0 ? c.textPrimary : G, 800)).join('');
    return fade(opacity, body, start === 0 ? 0 : (1 - progress(t, start, 0.5)) * 30);
  };

  // The last words of a caption are drawn in the accent colour, wherever the line break falls.
  const captionPill = (i, start, end) => {
    const lines = scenes[i].caption;
    if (!lines.length) return '';
    const height = lines.length === 1 ? 96 : 120;
    const top = 1246 - height;
    let index = lines.join(' ').split(' ').length;
    const rows = lines.map((line) => line.split(' ')).reverse().map((row) => {
      index -= row.length;
      return { row, index };
    }).reverse();
    const total = rows.reduce((sum, { row }) => sum + row.length, 0);
    const body = rows.map(({ row, index: first }, n) => {
      const cut = Math.min(row.length, Math.max(0, total - ACCENT_WORDS - first));
      const plain = row.slice(0, cut).join(' ');
      const accent = row.slice(cut).join(' ');
      const spans = `${escapeXml(plain)}${plain && accent ? ' ' : ''}${accent ? `<tspan fill="${G}">${escapeXml(accent)}</tspan>` : ''}`;
      return `<text x="540" y="${top + (lines.length === 1 ? 62 : 50 + n * 48)}" font-size="42" font-weight="700" fill="${c.textPrimary}" text-anchor="middle" xml:space="preserve">${spans}</text>`;
    }).join('');
    return fade(during(t, start, end), `${box(110, top, 860, height, 'none', '#000000', 28)}${body}`);
  };

  const groups = [[RENT, WEEKLY, G], [POWER, MONTHLY, B], [PHONE, MONTHLY, Y]];
  // Which group each charge belongs to, in the order they drop out; they zigzag down two columns.
  const charges = [0, 1, 2, 1, 0, 2, 0, 2, 1].map((group, i, order) => [
    groups[group][0], i % 2 ? 720 : 450, 620 + i * 48, groups[group][2], group, order.slice(0, i).filter((g) => g === group).length,
  ]);
  const rowY = (i) => 630 + i * 160;

  const mark = image(logo.leaf, 84, 268, 58, 88) + image(logo.wordmark, 156, 290, 210, 45);
  let s = fade(1 - progress(t, 19, 0.4), mark);
  s += fade(progress(t, 4.2, 0.5) * (1 - progress(t, 19, 0.4)),
    box(640, 278, 352, 60, 'rgba(255,255,255,.3)', 'rgba(255,255,255,.1)', 30) + text(816, 318, brand.chip_text, 28));
  s += headline(0, 0, 4) + headline(1, 4, 11) + headline(2, 11, 19) + headline(3, 19, DIAGRAM_SECONDS + 1);

  // Scene 1: the whole idea. The file box then travels into scene 2.
  const leave = progress(t, 3.6, 0.8);
  s += fade(1 - progress(t, 10.8, 0.5),
    box(88, mix(640, 700, leave), mix(250, 240, leave), mix(380, 300, leave))
    + file(mix(153, 148, leave), mix(710, 750, leave))
    + fade(1 - leave, text(213, 965, UPLOAD)) + fade(leave, text(208, 965, YOUR_FILES, 34, c.textSecondary)));
  s += fade(1 - leave,
    box(415, 640, 250, 380, G) + image(logo.leaf, 468, 690, 145, 220) + text(540, 965, GROUP)
    + box(742, 640, 250, 380)
    + [G, B, Y].map((colour, i) => `${box(778, 700 + i * 70, 178, 48, colour, 'none', 24)}<circle cx="806" cy="${724 + i * 70}" r="10" fill="${colour}"/>`).join('')
    + text(867, 965, SEE) + arrow(348, 830, 402) + arrow(675, 830, 729));
  if (t < 3.6) {
    const k = (t % 1.8) / 1.8;
    const x = k < 0.5 ? mix(345, 410, ease(k * 2)) : mix(672, 737, ease((k - 0.5) * 2));
    s += `<circle cx="${x}" cy="830" r="17" fill="${c.textPrimary}" stroke="${G}" stroke-width="6"/>`;
  }

  // Scenes 2 and 3: charges drop out one at a time, then fly into their groups.
  s += fade(during(t, 4.3, 11.2, 0.4), arrow(345, 850, 420));
  s += groups.map(([name, every, colour], i) => {
    const k = progress(t, 11.1 + i * 0.25, 0.6) * (1 - progress(t, 19, 0.5));
    const y = rowY(i);
    return fade(k, box(88, y, 904, 136, colour) + text(132, y + 85, name, 46, c.textPrimary, 800, 'start')
      + text(430, y + 83, every, 34, c.textSecondary, 600, 'start'), (1 - k) * 30);
  }).join('');
  s += charges.map(([name, x, y, colour, group, slot], i) => {
    const appears = 4.8 + i * 0.5;
    const born = progress(t, appears, 0.55);
    if (born <= 0) return '';
    const fly = progress(t, 12.2 + i * 0.35, 0.8);
    const cx = mix(mix(208, x + 135, born), 930 - slot * 62, fly);
    const cy = mix(mix(850, y + 38, born), rowY(group) + 68, fly) - Math.sin(fly * Math.PI) * 46;
    const w = mix(270, 44, fly);
    const h = mix(76, 44, fly);
    const body = `<rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="${h / 2}" fill="${fly > 0.98 ? colour : PANEL}" stroke="${colour}" stroke-width="4"/>`
      + fade(1 - clamp(fly * 2.5), `<circle cx="${cx - w / 2 + 40}" cy="${cy}" r="12" fill="${colour}"/>`
        + text(cx - w / 2 + 68, cy + 13, name, 34, c.textPrimary, 700, 'start'));
    return fade(1 - progress(t, 19, 0.5), grow(overshoot(clamp((t - appears) / 0.55)), cx, cy, body));
  }).join('');

  // Ending
  s += fade(progress(t, 19.4, 0.6), grow(overshoot(clamp((t - 19.4) / 0.8)), 540, 800, image(logo.leaf, 420, 620, 240, 364))
    + image(logo.wordmark, 255, 1010, 570, 122));
  s += fade(progress(t, 20.6, 0.5), box(290, 1160, 500, 88, G, G, 44) + text(540, 1218, LINK, 40, c.canvas, 800));

  s += captionPill(0, -1, 3.9) + captionPill(1, 4.6, 10.8) + captionPill(2, 12.4, 18.8);
  const scene = t < 4 ? 0 : t < 11 ? 1 : 2;
  const dotY = scenes.some(({ caption }) => caption.length > 1) ? 1105 : 1110;
  s += fade(1 - progress(t, 19, 0.4), [0, 1, 2].map((i) => `<circle cx="${500 + i * 40}" cy="${dotY}" r="10" fill="${i <= scene ? G : '#2B3A55'}"/>`).join(''));

  const glow = (id, colour, opacity) => `<radialGradient id="${id}"><stop offset="0" stop-color="${colour}" stop-opacity="${opacity}"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" font-family="${FONT}">`
    + `<defs>${glow('a', G, 0.22)}${glow('b', B, 0.24)}</defs><rect width="1080" height="1920" fill="${c.canvas}"/>`
    + `<circle cx="130" cy="150" r="700" fill="url(#a)"/><circle cx="990" cy="1760" r="700" fill="url(#b)"/>${s}</svg>`;
}
