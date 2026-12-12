// The unread badge drawn on the app's icon (favicon.ts, §22.4): a chunk of its own, loaded once there is a count.

/**
 * The icon's speech bubble and gradient, as `web/public/icons/icon.svg` has them (tests/unit/favicon.test.ts checks):
 * drawn here rather than loaded as an image, which fetched the icon a second time beside the page's own (PERF.md §17).
 */
export const BUBBLE =
  "M3.44,29.57A28.56,29.57 0 1 1 30.97,59.12C24.44,58.88 17.12,66.59 11.34,62.89C10.12,62.11 9.25,60.83 8.95,59.41C8.14,55.65 11.58,52.34 10.45,48.55C9.96,46.87 8.85,45.53 7.94,44.07C5.32,39.83 3.44,34.38 3.44,29.57Z";
export const GRADIENT = { from: [11.69, 9.26], to: [52.31, 49.88], stops: ["#7e46fd", "#8e43ed", "#aa38c0", "#c32d97", "#d3267a"] };

/** Icons drawn, by label: a count going back and forth (3, 4, 3) draws and encodes each once. At most "1".."99", "99+". */
const drawn = new Map<string, string>();

/** The icon with a red badge holding `label`, drawn on a canvas: a PNG data: URL. */
export function badgedIcon(label: string): string {
  const kept = drawn.get(label);
  if (kept) return kept;
  const url = draw(label);
  drawn.set(label, url);
  return url;
}

function draw(label: string): string {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  const fill = g.createLinearGradient(...(GRADIENT.from as [number, number]), ...(GRADIENT.to as [number, number]));
  for (const [i, color] of GRADIENT.stops.entries()) fill.addColorStop(i / (GRADIENT.stops.length - 1), color);
  g.fillStyle = fill;
  g.fill(new Path2D(BUBBLE));
  // The badge in the 32 × 32 icon's units. Wider for more digits; the text is the largest that fits.
  g.scale(2, 2);
  const w = label.length === 1 ? 20 : label.length === 2 ? 26 : 32;
  g.beginPath();
  g.roundRect(32 - w, 0, w, 20, 10);
  g.fillStyle = "#d1213b";
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = g.fillStyle = "#fff";
  g.stroke();
  g.font = `700 ${label.length === 3 ? 13 : 16}px Arial,Helvetica,sans-serif`;
  g.textAlign = "center";
  g.fillText(label, 32 - w / 2, 15);
  return c.toDataURL();
}
