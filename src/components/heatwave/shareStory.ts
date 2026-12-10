import { MANROPE_EXTRABOLD, MANROPE_MEDIUM } from './shareFonts';

/**
 * The recap's share story, drawn pixel for pixel at 1080 x 1920 inside the Heatwave page (a 2D canvas, no view
 * capture): after Spotify Wrapped's share stories. The top half is the live heat with your own photos of the year laid
 * over it as square tiles (Wrapped's cover art), or, with no photos, your profile picture in a big circle; the bottom
 * half is a quiet grid, label over value over note, all in one tint, centred in the space below; the drink2 wordmark
 * sits in the top corner; a fine grain over everything. Plain data in, a JPEG data URL out.
 */
export type ShareStory = {
  tint: string;
  ink: string;
  cells: Array<{ label: string; value: string; note?: Array<{ text: string; bold?: boolean }> }>;
  /** Up to four photos (URLs), most loved first. */
  photos: string[];
  /** The profile picture, used when there are no photos. */
  portrait?: string | null;
};

const W = 1080;
const H = 1920;
const HEAT = 1015; // the heat's depth: it fades into the ink by here
// Wrapped's tile layout: where each top drink's square sits (fractions of the width), in drawing order.
const TILES = [{ x: .245, y: .065 }, { x: .049, y: .398 }, { x: .419, y: .489 }, { x: .611, y: .167 }];
const TILE = .343 * W;
// The drink2 wordmark (assets/brand/drink2-wordmark.svg: Manrope ExtraBold, outlined), 5594 x 1500 units.
const WORDMARK = 'M498 1500Q349 1500 237.0 1425.0Q125 1350 62.5 1221.0Q0 1092 0 930Q0 765 63.5 636.5Q127 508 242.0 434.0Q357 360 512 360Q666 360 771.0 435.0Q876 510 930.0 639.0Q984 768 984 930Q984 1092 929.5 1221.0Q875 1350 767.0 1425.0Q659 1500 498 1500ZM542 1258Q633 1258 687.5 1217.0Q742 1176 766.0 1102.0Q790 1028 790 930Q790 832 766.0 758.0Q742 684 689.5 643.0Q637 602 552 602Q461 602 402.5 646.5Q344 691 316.0 765.5Q288 840 288 930Q288 1021 315.0 1095.5Q342 1170 398.0 1214.0Q454 1258 542 1258ZM790 1470V730H756V30H1030V1470ZM1214.7619047619048 1470V390H1454.7619047619048V654L1428.7619047619048 620Q1449.7619047619048 564 1484.7619047619048 518.0Q1519.7619047619048 472 1570.7619047619048 442Q1609.7619047619048 418 1655.7619047619048 404.5Q1701.7619047619048 391 1750.7619047619048 387.5Q1799.7619047619048 384 1848.7619047619048 390V644Q1803.7619047619048 630 1744.2619047619048 634.5Q1684.7619047619048 639 1636.7619047619048 662Q1588.7619047619048 684 1555.7619047619048 720.5Q1522.7619047619048 757 1505.7619047619048 806.5Q1488.7619047619048 856 1488.7619047619048 918V1470ZM1963.5238095238096 240V0H2235.5238095238096V240ZM1963.5238095238096 1470V390H2235.5238095238096V1470ZM3176.285714285714 1470V960Q3176.285714285714 923 3172.285714285714 865.5Q3168.285714285714 808 3147.285714285714 750.0Q3126.285714285714 692 3078.785714285714 653.0Q3031.285714285714 614 2944.285714285714 614Q2909.285714285714 614 2869.285714285714 625.0Q2829.285714285714 636 2794.285714285714 667.5Q2759.285714285714 699 2736.785714285714 760.0Q2714.285714285714 821 2714.285714285714 922L2558.285714285714 848Q2558.285714285714 720 2610.285714285714 608.0Q2662.285714285714 496 2766.785714285714 427.0Q2871.285714285714 358 3030.285714285714 358Q3157.285714285714 358 3237.285714285714 401.0Q3317.285714285714 444 3361.785714285714 510.0Q3406.285714285714 576 3425.285714285714 647.5Q3444.285714285714 719 3448.285714285714 778.0Q3452.285714285714 837 3452.285714285714 864V1470ZM2438.285714285714 1470V390H2680.285714285714V748H2714.285714285714V1470ZM3615.0476190476193 1470 3617.0476190476193 30H3893.0476190476193V910L4259.047619047619 390H4595.047619047619L4205.047619047619 930L4621.047619047619 1470H4267.047619047619L3893.0476190476193 950V1470ZM4585.809523809524 1468V1232L5189.809523809524 696Q5257.809523809524 636 5285.809523809524 583.0Q5313.809523809524 530 5313.809523809524 484Q5313.809523809524 418 5286.809523809524 366.5Q5259.809523809524 315 5210.809523809524 285.5Q5161.809523809524 256 5095.809523809524 256Q5026.809523809524 256 4974.309523809524 287.5Q4921.809523809524 319 4892.809523809524 370.5Q4863.809523809524 422 4865.809523809524 482H4585.809523809524Q4585.809523809524 334 4650.809523809524 226.0Q4715.809523809524 118 4831.809523809524 59.0Q4947.809523809524 0 5101.809523809524 0Q5242.809523809524 0 5354.309523809524 61.5Q5465.809523809524 123 5529.809523809524 233.0Q5593.809523809524 343 5593.809523809524 488Q5593.809523809524 595 5563.809523809524 665.5Q5533.809523809524 736 5474.809523809524 795.5Q5415.809523809524 855 5329.809523809524 930L4939.809523809524 1272L4917.809523809524 1212H5593.809523809524V1468Z';
const WORDMARK_SIZE = { width: 5594, height: 1500 };
const RADIUS = 18; // the photos' corners
const MEDIUM = 'RecapManrope500';
const BOLD = 'RecapManrope800';

let fonts: Promise<void> | null = null;
function loadFonts() {
  fonts ??= Promise.all([
    new FontFace(MEDIUM, `url(data:font/ttf;base64,${MANROPE_MEDIUM})`).load(),
    new FontFace(BOLD, `url(data:font/ttf;base64,${MANROPE_EXTRABOLD})`).load(),
  ]).then((faces) => { faces.forEach((face) => document.fonts.add(face)); });
  return fonts;
}

/** Draws the story. `heat` are the Heatwave canvases on the page, drawn where they sit, scaled to the story's width. */
export async function drawShareStory(story: ShareStory, heat: HTMLCanvasElement[]): Promise<string> {
  await loadFonts();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  g.fillStyle = story.ink;
  g.fillRect(0, 0, W, H);

  // The heat: every Heatwave canvas at its place on the page, scaled so the page's width is the story's.
  const scale = W / Math.max(1, window.innerWidth);
  g.save();
  g.beginPath();
  g.rect(0, 0, W, HEAT);
  g.clip();
  for (const source of heat) {
    const box = source.getBoundingClientRect();
    try { g.drawImage(source, box.left * scale, box.top * scale, box.width * scale, box.height * scale); } catch { /* Lost context: no heat. */ }
  }
  g.restore();
  const fadeTop = HEAT * .74;
  const fade = g.createLinearGradient(0, fadeTop, 0, HEAT);
  fade.addColorStop(0, hexA(story.ink, 0));
  fade.addColorStop(1, hexA(story.ink, 1));
  g.fillStyle = fade;
  g.fillRect(0, fadeTop, W, HEAT - fadeTop + 1);

  // Your photos as tiles, cropped square; or, with none, your profile picture in a big circle.
  const photos = (await Promise.all(story.photos.slice(0, 4).map(loadImage))).filter((image): image is HTMLImageElement => !!image);
  if (photos.length) {
    photos.forEach((image, at) => {
      const tile = TILES[photos.length === 1 ? 0 : at];
      const size = photos.length === 1 ? TILE * 1.6 : TILE;
      const x = photos.length === 1 ? (W - size) / 2 : tile.x * W;
      const y = photos.length === 1 ? 110 : tile.y * W;
      g.save();
      roundRect(g, x, y, size, size, RADIUS);
      g.clip();
      drawCover(g, image, x, y, size, size);
      g.restore();
    });
  } else {
    const portrait = story.portrait ? await loadImage(story.portrait) : null;
    if (portrait) {
      g.save();
      g.beginPath();
      g.arc(W / 2, 480, 378, 0, Math.PI * 2);
      g.clip();
      drawCover(g, portrait, W / 2 - 378, 480 - 378, 756, 756);
      g.restore();
    }
  }

  // The grid: two columns, label over value (up to two lines) over note, centred in the space below the heat.
  const left = 80;
  const column = 485;
  const cellWidth = 420;
  const rows = [story.cells.slice(0, 2), story.cells.slice(2, 4)].filter((row) => row.length);
  const laid = rows.map((row) => row.map((cell) => {
    const size = fitSize(g, cell.value, cellWidth, 66, 44);
    g.font = `${size}px ${BOLD}`;
    const lines = wrap(g, cell.value, cellWidth, 2);
    const valueBottom = 34 + 28 + size * .92 + (lines.length - 1) * size * 1.14;
    return { cell, size, lines, valueBottom, height: valueBottom + (cell.note?.length ? 66 : 0) };
  }));
  const ROW_GAP = 112;
  const total = laid.reduce((sum, row) => sum + Math.max(...row.map((cell) => cell.height)), 0) + ROW_GAP * (laid.length - 1);
  let top = Math.max(HEAT - 10, HEAT - 10 + (H - 70 - (HEAT - 10) - total) / 2);
  for (const row of laid) {
    row.forEach(({ cell, size, lines, valueBottom }, col) => {
      const x = left + col * column;
      g.fillStyle = story.tint;
      g.textBaseline = 'alphabetic';
      g.font = `34px ${MEDIUM}`;
      g.fillText(cell.label, x, top + 34);
      g.font = `${size}px ${BOLD}`;
      lines.forEach((line, index) => { drawTracked(g, line, x, top + 34 + 28 + size * .92 + index * size * 1.14, -size * .02); });
      if (cell.note?.length) {
        let cursor = x;
        for (const run of cell.note) {
          g.font = `34px ${run.bold ? BOLD : MEDIUM}`;
          g.fillText(run.text, cursor, top + valueBottom + 66);
          cursor += g.measureText(run.text).width;
        }
      }
    });
    top += Math.max(...row.map((cell) => cell.height)) + ROW_GAP;
  }

  // The wordmark, white, in the top left corner over the heat.
  const markHeight = 46;
  const markScale = markHeight / WORDMARK_SIZE.height;
  g.save();
  g.translate(64, 58);
  g.scale(markScale, markScale);
  g.fillStyle = '#FFFFFF';
  g.fill(new Path2D(WORDMARK));
  g.restore();

  addGrain(g);
  return canvas.toDataURL('image/jpeg', .92);
}

function hexA(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** The largest size, down to `min`, at which every word fits the width. */
function fitSize(g: CanvasRenderingContext2D, text: string, width: number, max: number, min: number) {
  for (let size = max; size > min; size -= 2) {
    g.font = `${size}px ${BOLD}`;
    if (text.split(/\s+/).every((word) => g.measureText(word).width <= width) && wrap(g, text, width, 9).length <= 2) return size;
  }
  return min;
}

function wrap(g: CanvasRenderingContext2D, text: string, width: number, maxLines: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width <= width || !line) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && g.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}…`;
    return kept;
  }
  return lines;
}

/** Text with letter spacing (canvas has none everywhere yet). */
function drawTracked(g: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: 'left' | 'center' = 'left') {
  const glyphs = [...text];
  const total = glyphs.reduce((sum, glyph) => sum + g.measureText(glyph).width, 0) + spacing * (glyphs.length - 1);
  const saved = g.textAlign;
  g.textAlign = 'left';
  let cursor = align === 'center' ? x - total / 2 : x;
  for (const glyph of glyphs) { g.fillText(glyph, cursor, y); cursor += g.measureText(glyph).width + spacing; }
  g.textAlign = saved;
}

/** Fine monochrome grain over everything, like the Wrapped stories. */
function addGrain(g: CanvasRenderingContext2D) {
  const image = g.getImageData(0, 0, W, H);
  const data = image.data;
  let seed = 2026;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const n = ((seed >>> 24) - 128) * .09;
    data[i] += n; data[i + 1] += n; data[i + 2] += n;
  }
  g.putImageData(image, 0, 0);
}

/** An image from a URL, ready to draw (and to read back: it must allow cross-origin use), or null. */
function loadImage(url: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 8000);
    image.onload = () => { clearTimeout(timer); resolve(image); };
    image.onerror = () => { clearTimeout(timer); resolve(null); };
    image.src = url;
  });
}

/** Draws the image to fill the box, cropping the overflow from the middle (CSS object-fit: cover). */
function drawCover(g: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
  const sw = w / scale;
  const sh = h / scale;
  g.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
