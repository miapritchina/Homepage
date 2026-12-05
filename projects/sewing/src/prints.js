// Prints: a piece's colour as stripes or a grid. Sizes are in cm on the flat pattern, so what is seen on the
// table and on the body is how the print really falls on the piece: along its length, across it, or on the bias.
export const PRINTS = {
  plain: { label: 'Plain' },
  stripe: { label: 'Stripes down', size: 3 },
  cross: { label: 'Stripes across', size: 3 },
  grid: { label: 'Grid', size: 4 },
};
export const printOf = piece => (PRINTS[piece.print] && piece.print !== 'plain' ? piece.print : null);

/** The ground of a print: the piece's colour, most of the way to white. */
export function pale(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#f4f1ea';
  const n = parseInt(m[1], 16), c = k => Math.round(((n >> k) & 255) * 0.3 + 255 * 0.7);
  return '#' + [16, 8, 0].map(k => c(k).toString(16).padStart(2, '0')).join('');
}

/** One repeat of a print, drawn on a square canvas of `px` pixels. */
export function drawPrint(ctx, px, kind, colour) {
  ctx.fillStyle = pale(colour); ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = colour;
  if (kind === 'stripe') ctx.fillRect(0, 0, px / 2, px);
  else if (kind === 'cross') ctx.fillRect(0, 0, px, px / 2);
  else if (kind === 'grid') { const w = px / 8; ctx.fillRect(0, 0, w, px); ctx.fillRect(0, 0, px, w); }
}

/** The same repeat as an SVG pattern body, in cm. */
export function svgPrint(kind, colour) {
  const s = PRINTS[kind].size, bg = `<rect width="${s}" height="${s}" fill="${pale(colour)}"/>`;
  if (kind === 'stripe') return bg + `<rect width="${s / 2}" height="${s}" fill="${colour}"/>`;
  if (kind === 'cross') return bg + `<rect width="${s}" height="${s / 2}" fill="${colour}"/>`;
  return bg + `<rect width="${s / 8}" height="${s}" fill="${colour}"/><rect width="${s}" height="${s / 8}" fill="${colour}"/>`;
}
