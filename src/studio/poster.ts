import { deflateSync } from "node:zlib";

const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01111", "10000", "10000", "10011", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "10101", "01010"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
};

type RGB = [number, number, number];

export class Canvas {
  readonly width: number;
  readonly height: number;
  private data: Uint8Array;

  constructor(width: number, height: number, fill: RGB = [18, 16, 13]) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 3);
    this.fill(fill);
  }

  fill(colour: RGB) {
    for (let i = 0; i < this.data.length; i += 3) {
      this.data[i] = colour[0];
      this.data[i + 1] = colour[1];
      this.data[i + 2] = colour[2];
    }
  }

  rect(x: number, y: number, w: number, h: number, colour: RGB) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));
    for (let yy = y0; yy < y1; yy += 1) {
      for (let xx = x0; xx < x1; xx += 1) this.pixel(xx, yy, colour);
    }
  }

  circle(cx: number, cy: number, r: number, colour: RGB) {
    const r2 = r * r;
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(this.height, Math.ceil(cy + r));
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(this.width, Math.ceil(cx + r));
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) this.pixel(x, y, colour);
      }
    }
  }

  text(x: number, y: number, message: string, scale: number, colour: RGB) {
    let cursor = x;
    const gap = Math.max(2, Math.round(scale * 0.45));
    for (const char of message.toUpperCase()) {
      const glyph = FONT[char] ?? FONT[" "];
      if (!glyph) continue;
      for (let row = 0; row < glyph.length; row += 1) {
        const bits = glyph[row] ?? "";
        for (let col = 0; col < bits.length; col += 1) {
          if (bits[col] === "1") {
            this.rect(cursor + col * scale, y + row * scale, scale, scale, colour);
          }
        }
      }
      cursor += 5 * scale + gap;
    }
    return cursor;
  }

  png(): Buffer {
    const raw = Buffer.alloc((this.width * 3 + 1) * this.height);
    for (let y = 0; y < this.height; y += 1) {
      const rowStart = y * (this.width * 3 + 1);
      raw[rowStart] = 0;
      const slice = this.data.subarray(y * this.width * 3, (y + 1) * this.width * 3);
      Buffer.from(slice).copy(raw, rowStart + 1);
    }
    const compressed = deflateSync(raw);
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.width, 0);
    ihdr.writeUInt32BE(this.height, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    return Buffer.concat([
      signature,
      chunk("IHDR", ihdr),
      chunk("IDAT", compressed),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  }

  private pixel(x: number, y: number, colour: RGB) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 3;
    this.data[i] = colour[0];
    this.data[i + 1] = colour[1];
    this.data[i + 2] = colour[2];
  }
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return ~c >>> 0;
}

export type PosterInput = {
  words: string[];
  kicker: string;
  variant: number;
};

const INK: RGB = [16, 14, 12];
const PAPER: RGB = [243, 238, 228];
const GOLD: RGB = [224, 177, 90];
const CLAY: RGB = [196, 107, 74];
const OLIVE: RGB = [154, 175, 134];

export function renderPoster(input: PosterInput): Buffer {
  const canvas = new Canvas(1280, 720, INK);
  const accent = [GOLD, CLAY, OLIVE, PAPER][input.variant % 4] ?? GOLD;
  canvas.rect(0, 0, 18, 720, accent);
  const figureX = input.variant % 2 === 0 ? 280 : 980;
  canvas.circle(figureX, 470, 210, [42, 36, 30]);
  canvas.circle(figureX, 300, 118, accent);
  canvas.rect(figureX - 46, 268, 92, 18, INK);
  canvas.circle(figureX - 28, 292, 8, INK);
  canvas.circle(figureX + 30, 292, 8, INK);
  canvas.rect(48, 48, 420, 8, accent);
  canvas.text(48, 78, input.kicker.slice(0, 22), 6, GOLD);
  const lines = input.words.map((word) => word.toUpperCase()).slice(0, 3);
  let y = input.variant % 3 === 0 ? 430 : 180;
  const textX = figureX > 640 ? 72 : 560;
  for (const line of lines) {
    canvas.text(textX, y, line, 22, PAPER);
    y += 22 * 7 + 18;
  }
  canvas.text(48, 660, "FUTBOLKING", 5, GOLD);
  canvas.text(860, 660, "ORIGINAL ART", 4, [163, 152, 139]);
  return canvas.png();
}

export function renderCard(title: string, line: string): Buffer {
  const canvas = new Canvas(1280, 720, INK);
  canvas.rect(0, 0, 1280, 8, GOLD);
  canvas.text(80, 180, "FUTBOLKING", 6, GOLD);
  canvas.text(80, 280, title.toUpperCase().slice(0, 18), 16, PAPER);
  const words = line.toUpperCase().replace(/[^A-Z0-9' -]/g, "").split(/\s+/).slice(0, 8);
  canvas.text(80, 460, words.slice(0, 4).join(" "), 7, [212, 204, 190]);
  canvas.text(80, 530, words.slice(4, 8).join(" "), 7, [212, 204, 190]);
  return canvas.png();
}

export function renderCreditStrip(credit: string): Buffer {
  const canvas = new Canvas(1920, 72, [16, 14, 12]);
  canvas.rect(0, 0, 1920, 4, GOLD);
  const line = credit.replace(/\//g, " - ").replace(/:/g, " ").toUpperCase().slice(0, 78);
  canvas.text(24, 18, line, 4, PAPER);
  return canvas.png();
}
