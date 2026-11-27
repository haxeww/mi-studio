// Minimal PDF 1.4 writer: A4 pages, Helvetica / Helvetica-Bold (built into every PDF reader,
// nothing to embed), WinAnsi text with French accents and €, lines, rectangles, colours.
// Enough for business documents without pulling a dependency.
import zlib from 'node:zlib';

export const A4 = { w: 595.28, h: 841.89 };
export type FontName = 'regular' | 'bold';
export type RGB = [number, number, number];

export const hex = (h: string): RGB => {
  const n = parseInt(h.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

// Encoding: Unicode → WinAnsi (cp1252)
const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
  0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
  // Spaces used by Intl.NumberFormat('fr-FR') and typographic dashes.
  0x202f: 0xa0, 0x2009: 0xa0, 0x2007: 0xa0, 0x2212: 0x2d, 0x2011: 0x2d,
};
function toWinAnsi(s: string): number[] {
  const out: number[] = [];
  for (const ch of s.normalize('NFC')) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x09) out.push(0x20);
    else if (cp >= 0x20 && cp <= 0x7e) out.push(cp);
    else if (cp >= 0xa0 && cp <= 0xff) out.push(cp);
    else if (CP1252[cp] !== undefined) out.push(CP1252[cp]);
    else out.push(0x3f); // '?'
  }
  return out;
}

// Glyph widths (Adobe core font metrics, 1/1000 em), indexed by WinAnsi code
function table(ascii: number[], hi: Record<number, number>, fill: number): number[] {
  const w = new Array<number>(256).fill(fill);
  ascii.forEach((v, i) => (w[32 + i] = v));
  for (const [k, v] of Object.entries(hi)) w[Number(k)] = v;
  return w;
}
const range = (from: number, to: number, v: number) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, v]));

const REGULAR = table(
  // 32–126
  [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
   1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
   333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584],
  {
    0x80: 556, 0x82: 222, 0x83: 556, 0x84: 333, 0x85: 1000, 0x86: 556, 0x87: 556, 0x88: 333, 0x89: 1000, 0x8a: 667, 0x8b: 333, 0x8c: 1000, 0x8e: 611,
    0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556, 0x97: 1000, 0x98: 333, 0x99: 1000, 0x9a: 500, 0x9b: 333, 0x9c: 944, 0x9e: 500, 0x9f: 667,
    0xa0: 278, 0xa1: 333, 0xa2: 556, 0xa3: 556, 0xa4: 556, 0xa5: 556, 0xa6: 260, 0xa7: 556, 0xa8: 333, 0xa9: 737, 0xaa: 370, 0xab: 556, 0xac: 584, 0xad: 333,
    0xae: 737, 0xaf: 333, 0xb0: 400, 0xb1: 584, 0xb2: 333, 0xb3: 333, 0xb4: 333, 0xb5: 556, 0xb6: 537, 0xb7: 278, 0xb8: 333, 0xb9: 333, 0xba: 365, 0xbb: 556,
    0xbc: 834, 0xbd: 834, 0xbe: 834, 0xbf: 611,
    ...range(0xc0, 0xc5, 667), 0xc6: 1000, 0xc7: 722, ...range(0xc8, 0xcb, 667), ...range(0xcc, 0xcf, 278), 0xd0: 722, 0xd1: 722, ...range(0xd2, 0xd6, 778),
    0xd7: 584, 0xd8: 778, ...range(0xd9, 0xdc, 722), 0xdd: 667, 0xde: 667, 0xdf: 611,
    ...range(0xe0, 0xe5, 556), 0xe6: 889, 0xe7: 500, ...range(0xe8, 0xeb, 556), ...range(0xec, 0xef, 278), 0xf0: 556, 0xf1: 556, ...range(0xf2, 0xf6, 556),
    0xf7: 584, 0xf8: 611, ...range(0xf9, 0xfc, 556), 0xfd: 500, 0xfe: 556, 0xff: 500,
  },
  556,
);
const BOLD = table(
  [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
   975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
   333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584],
  {
    0x80: 556, 0x82: 278, 0x83: 556, 0x84: 500, 0x85: 1000, 0x86: 556, 0x87: 556, 0x88: 333, 0x89: 1000, 0x8a: 667, 0x8b: 333, 0x8c: 1000, 0x8e: 611,
    0x91: 278, 0x92: 278, 0x93: 500, 0x94: 500, 0x95: 350, 0x96: 556, 0x97: 1000, 0x98: 333, 0x99: 1000, 0x9a: 556, 0x9b: 333, 0x9c: 944, 0x9e: 500, 0x9f: 667,
    0xa0: 278, 0xa1: 333, 0xa2: 556, 0xa3: 556, 0xa4: 556, 0xa5: 556, 0xa6: 280, 0xa7: 556, 0xa8: 333, 0xa9: 737, 0xaa: 370, 0xab: 556, 0xac: 584, 0xad: 333,
    0xae: 737, 0xaf: 333, 0xb0: 400, 0xb1: 584, 0xb2: 333, 0xb3: 333, 0xb4: 333, 0xb5: 611, 0xb6: 556, 0xb7: 278, 0xb8: 333, 0xb9: 333, 0xba: 365, 0xbb: 556,
    0xbc: 834, 0xbd: 834, 0xbe: 834, 0xbf: 611,
    ...range(0xc0, 0xc5, 722), 0xc6: 1000, 0xc7: 722, ...range(0xc8, 0xcb, 667), ...range(0xcc, 0xcf, 278), 0xd0: 722, 0xd1: 722, ...range(0xd2, 0xd6, 778),
    0xd7: 584, 0xd8: 778, ...range(0xd9, 0xdc, 722), 0xdd: 667, 0xde: 667, 0xdf: 611,
    ...range(0xe0, 0xe5, 556), 0xe6: 889, 0xe7: 556, ...range(0xe8, 0xeb, 556), ...range(0xec, 0xef, 278), 0xf0: 611, 0xf1: 611, ...range(0xf2, 0xf6, 611),
    0xf7: 584, 0xf8: 611, ...range(0xf9, 0xfc, 611), 0xfd: 556, 0xfe: 611, 0xff: 556,
  },
  611,
);
const WIDTHS: Record<FontName, number[]> = { regular: REGULAR, bold: BOLD };
const FONT_REF: Record<FontName, string> = { regular: 'F1', bold: 'F2' };

export function textWidth(s: string, font: FontName, size: number, spacing = 0): number {
  const codes = toWinAnsi(s);
  const w = WIDTHS[font];
  return codes.reduce((sum, c) => sum + w[c], 0) * (size / 1000) + spacing * Math.max(0, codes.length - 1);
}

/** Greedy word wrap honouring explicit line breaks; words longer than the line are split. */
export function wrap(text: string, font: FontName, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r\n?/g, '\n').split('\n')) {
    const words = para.split(/ +/);
    let line = '';
    for (let word of words) {
      while (textWidth(word, font, size) > maxWidth && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && textWidth(word.slice(0, cut), font, size) > maxWidth) cut--;
        if (line) {
          out.push(line);
          line = '';
        }
        out.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const candidate = line ? `${line} ${word}` : word;
      if (textWidth(candidate, font, size) <= maxWidth) line = candidate;
      else {
        if (line) out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

function pdfString(s: string): string {
  let out = '(';
  for (const b of toWinAnsi(s)) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += `\\${String.fromCharCode(b)}`;
    else if (b < 0x20 || b > 0x7e) out += `\\${b.toString(8).padStart(3, '0')}`;
    else out += String.fromCharCode(b);
  }
  return `${out})`;
}
/** Metadata strings (title, author): UTF-16BE so any character survives. */
function pdfTextString(s: string): string {
  let h = 'FEFF';
  for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${h.toUpperCase()}>`;
}
const n = (v: number) => (Math.round(v * 100) / 100).toString();

export interface TextOpts {
  font?: FontName;
  size?: number;
  color?: RGB;
  align?: 'left' | 'right' | 'center';
  spacing?: number; // extra space between characters, in points
}

/** One page. Coordinates are from the top-left corner, in points, y growing downwards. */
export class Page {
  ops: string[] = [];
  height: number;
  constructor(height = A4.h) {
    this.height = height;
  }
  private y(v: number) {
    return this.height - v;
  }

  text(s: string, x: number, top: number, o: TextOpts = {}) {
    if (!s) return;
    const font = o.font ?? 'regular';
    const size = o.size ?? 10;
    const spacing = o.spacing ?? 0;
    let tx = x;
    if (o.align === 'right') tx = x - textWidth(s, font, size, spacing);
    else if (o.align === 'center') tx = x - textWidth(s, font, size, spacing) / 2;
    const [r, g, b] = o.color ?? [0, 0, 0];
    // `top` is the top of the line box; the baseline sits ~80 % of the size lower.
    this.ops.push(
      `BT /${FONT_REF[font]} ${n(size)} Tf ${n(r)} ${n(g)} ${n(b)} rg ${spacing ? `${n(spacing)} Tc ` : ''}${n(tx)} ${n(this.y(top + size * 0.8))} Td ${pdfString(s)} Tj${spacing ? ' 0 Tc' : ''} ET`,
    );
  }

  rect(x: number, top: number, w: number, h: number, fill: RGB, radius = 0) {
    const [r, g, b] = fill;
    this.ops.push(`${n(r)} ${n(g)} ${n(b)} rg`);
    if (!radius) {
      this.ops.push(`${n(x)} ${n(this.y(top + h))} ${n(w)} ${n(h)} re f`);
      return;
    }
    const x0 = x;
    const x1 = x + w;
    const y0 = this.y(top + h);
    const y1 = this.y(top);
    const rr = Math.min(radius, w / 2, h / 2);
    const k = 0.5523 * rr;
    this.ops.push(
      [
        `${n(x0 + rr)} ${n(y0)} m`,
        `${n(x1 - rr)} ${n(y0)} l`,
        `${n(x1 - rr + k)} ${n(y0)} ${n(x1)} ${n(y0 + rr - k)} ${n(x1)} ${n(y0 + rr)} c`,
        `${n(x1)} ${n(y1 - rr)} l`,
        `${n(x1)} ${n(y1 - rr + k)} ${n(x1 - rr + k)} ${n(y1)} ${n(x1 - rr)} ${n(y1)} c`,
        `${n(x0 + rr)} ${n(y1)} l`,
        `${n(x0 + rr - k)} ${n(y1)} ${n(x0)} ${n(y1 - rr + k)} ${n(x0)} ${n(y1 - rr)} c`,
        `${n(x0)} ${n(y0 + rr)} l`,
        `${n(x0)} ${n(y0 + rr - k)} ${n(x0 + rr - k)} ${n(y0)} ${n(x0 + rr)} ${n(y0)} c`,
        'f',
      ].join(' '),
    );
  }

  line(x1: number, top1: number, x2: number, top2: number, color: RGB, width = 0.75) {
    const [r, g, b] = color;
    this.ops.push(`${n(r)} ${n(g)} ${n(b)} RG ${n(width)} w ${n(x1)} ${n(this.y(top1))} m ${n(x2)} ${n(this.y(top2))} l S`);
  }

  /** Large rotated text drawn first, behind everything (draft / cancelled stamps). */
  watermark(s: string, color: RGB, size = 96) {
    const angle = (24 * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const w = textWidth(s, 'bold', size);
    const cx = A4.w / 2;
    const cy = this.height / 2;
    const x = cx - (w / 2) * cos + (size * 0.35) * sin;
    const y = cy - (w / 2) * sin - (size * 0.35) * cos;
    const [r, g, b] = color;
    this.ops.unshift(`q ${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} ${n(x)} ${n(y)} cm BT /F2 ${size} Tf ${n(r)} ${n(g)} ${n(b)} rg 0 0 Td ${pdfString(s)} Tj ET Q`);
  }
}

export function buildPdf(pages: Page[], meta: { title: string; author: string }): Buffer {
  const objects: (string | Buffer)[] = [];
  const add = (o: string | Buffer) => objects.push(o) as number; // returns object number (1-based)

  add('<< /Type /Catalog /Pages 2 0 R >>'); // 1
  add(''); // 2, filled once page numbers are known
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); // 3
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'); // 4
  const pageRefs: number[] = [];
  for (const p of pages) {
    const content = zlib.deflateSync(Buffer.from(p.ops.join('\n'), 'latin1'));
    const contentObj = add(Buffer.concat([Buffer.from(`<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream', 'latin1')]));
    const pageObj = add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${p.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObj} 0 R >>`,
    );
    pageRefs.push(pageObj);
  }
  objects[1] = `<< /Type /Pages /Kids [${pageRefs.map((r) => `${r} 0 R`).join(' ')}] /Count ${pageRefs.length} >>`;
  const d = new Date();
  const stamp = `D:${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}Z`;
  const info = add(`<< /Title ${pdfTextString(meta.title)} /Author ${pdfTextString(meta.author)} /Producer (MI Studio) /CreationDate (${stamp}) >>`);

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let offset = chunks[0].length;
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(offset);
    const head = Buffer.from(`${i + 1} 0 obj\n`, 'latin1');
    const body = typeof o === 'string' ? Buffer.from(o, 'latin1') : o;
    const tail = Buffer.from('\nendobj\n', 'latin1');
    chunks.push(head, body, tail);
    offset += head.length + body.length + tail.length;
  });
  const xref = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n', ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
  chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(chunks);
}
