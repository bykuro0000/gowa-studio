import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf) {
  let table = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      if (c & 1) c = 0xedb88320 ^ (c >>> 1);
      else c = c >>> 1;
    }
    table[n] = c;
  }
  let crc = 0 ^ (-1);
  for (let i = 0; i < buf.length; i++) {
    crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  }
  return (crc ^ (-1)) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);

  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const toCrc = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(toCrc), 0);

  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createPng(size) {
  const width = size;
  const height = size;

  // RGBA raw scanlines: each row = 1 filter byte (0) + width * 4 bytes
  const rowBytes = 1 + width * 4;
  const rawData = Buffer.alloc(height * rowBytes);

  // Background dark rounded rect + teal accent
  // Center is size / 2
  const center = size / 2;
  const radius = size * 0.44;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowBytes;
    rawData[rowOffset] = 0; // Filter: none

    for (let x = 0; x < width; x++) {
      const pixelOffset = rowOffset + 1 + x * 4;

      // Check distance from center for rounded corner shape
      const dx = Math.abs(x - center);
      const dy = Math.abs(y - center);

      // Icon canvas border check
      if (dx <= radius && dy <= radius) {
        // Inner rounded box
        const cornerDist = Math.hypot(Math.max(0, dx - (radius - size * 0.15)), Math.max(0, dy - (radius - size * 0.15)));
        if (cornerDist <= size * 0.15) {
          // Inside icon base: Dark charcoal background (#141414)
          let r = 20, g = 20, b = 20, a = 255;

          // Note pad shape inside (teal border/lines)
          const padMargin = size * 0.22;
          if (x >= padMargin && x <= width - padMargin && y >= padMargin && y <= height - padMargin) {
            // Note body
            r = 26; g = 26; b = 26;

            // Header of note or top clip
            if (y <= padMargin + size * 0.12 && x >= size * 0.35 && x <= size * 0.65) {
              // Teal clip
              r = 20; g = 184; b = 166; // Teal #14b8a6
            }

            // Drawn note horizontal lines in teal/cyan
            const line1Y = Math.floor(size * 0.44);
            const line2Y = Math.floor(size * 0.58);
            const line3Y = Math.floor(size * 0.72);

            const isLine1 = Math.abs(y - line1Y) <= Math.max(1, Math.floor(size * 0.04)) && x >= size * 0.32 && x <= size * 0.68;
            const isLine2 = Math.abs(y - line2Y) <= Math.max(1, Math.floor(size * 0.04)) && x >= size * 0.32 && x <= size * 0.68;
            const isLine3 = Math.abs(y - line3Y) <= Math.max(1, Math.floor(size * 0.04)) && x >= size * 0.32 && x <= size * 0.52;

            if (isLine1 || isLine2 || isLine3) {
              r = 45; g = 212; b = 191; // #2dd4bf
            }
          }

          rawData[pixelOffset] = r;
          rawData[pixelOffset + 1] = g;
          rawData[pixelOffset + 2] = b;
          rawData[pixelOffset + 3] = a;
        } else {
          // Transparent outside corners
          rawData[pixelOffset] = 0;
          rawData[pixelOffset + 1] = 0;
          rawData[pixelOffset + 2] = 0;
          rawData[pixelOffset + 3] = 0;
        }
      } else {
        rawData[pixelOffset] = 0;
        rawData[pixelOffset + 1] = 0;
        rawData[pixelOffset + 2] = 0;
        rawData[pixelOffset + 3] = 0;
      }
    }
  }

  // Header chunk IHDR
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type: RGBA
  ihdrData[10] = 0; // compression: deflate
  ihdrData[11] = 0; // filter: standard
  ihdrData[12] = 0; // interlace: no

  const ihdrChunk = makeChunk('IHDR', ihdrData);
  const idatChunk = makeChunk('IDAT', zlib.deflateSync(rawData));
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([pngSignature, ihdrChunk, idatChunk, iendChunk]);
}

const iconsDir = path.resolve('public/icons');
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

[16, 32, 48, 128].forEach((size) => {
  const buf = createPng(size);
  const outPath = path.join(iconsDir, `icon-${size}.png`);
  fs.writeFileSync(outPath, buf);
  console.log(`Generated: ${outPath} (${buf.length} bytes)`);
});

const tauriIconsDir = path.resolve('src-tauri/icons');
if (!fs.existsSync(tauriIconsDir)) {
  fs.mkdirSync(tauriIconsDir, { recursive: true });
}

const png32 = createPng(32);
const png128 = createPng(128);
const png256 = createPng(256);

const tauriTargets = [
  ['32x32.png', png32],
  ['128x128.png', png128],
  ['128x128@2x.png', png256],
  ['icon.png', png256],
];

for (const [filename, buf] of tauriTargets) {
  const outPath = path.join(tauriIconsDir, filename);
  fs.writeFileSync(outPath, buf);
  console.log(`Generated Tauri icon: ${outPath} (${buf.length} bytes)`);
}

// Write PNG-wrapped 256x256 Windows .ico (6-byte ICONDIR + 16-byte ICONDIRENTRY + PNG bytes)
const icoHeader = Buffer.alloc(22);
icoHeader.writeUInt16LE(0, 0); // Reserved
icoHeader.writeUInt16LE(1, 2); // Type: 1 = ICO
icoHeader.writeUInt16LE(1, 4); // Image count: 1
icoHeader.writeUInt8(0, 6); // Width: 0 means 256px
icoHeader.writeUInt8(0, 7); // Height: 0 means 256px
icoHeader.writeUInt8(0, 8); // Color count
icoHeader.writeUInt8(0, 9); // Reserved
icoHeader.writeUInt16LE(1, 10); // Color planes
icoHeader.writeUInt16LE(32, 12); // Bits per pixel
icoHeader.writeUInt32LE(png256.length, 14); // Bytes in resource
icoHeader.writeUInt32LE(22, 18); // Image offset
const icoPath = path.join(tauriIconsDir, 'icon.ico');
fs.writeFileSync(icoPath, Buffer.concat([icoHeader, png256]));
console.log(`Generated Tauri icon: ${icoPath} (${22 + png256.length} bytes)`);
