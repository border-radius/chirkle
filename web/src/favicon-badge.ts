// The unread badge drawn on the app's icon (favicon.ts, §22.4): a chunk of its own, loaded once there is a count.

let icon: HTMLImageElement | undefined;

/** The icon with a red badge holding `label`, drawn on a canvas: a PNG data: URL. */
export async function badgedIcon(src: string, label: string): Promise<string> {
  icon ??= Object.assign(new Image(), { src });
  await icon.decode();
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  g.scale(2, 2);
  g.drawImage(icon, 0, 0, 32, 32);
  // Wider for more digits; the text is the largest that fits.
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
