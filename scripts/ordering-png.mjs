import { inflateSync } from "node:zlib";

/** Decode Chromium's noninterlaced 8-bit RGB/RGBA screenshots for screen pixel assertions. */
export function screenshotPixels(png) {
  let width, height, channels;
  const data = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset), type = png.toString("ascii", offset + 4, offset + 8);
    const chunk = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = chunk.readUInt32BE(0); height = chunk.readUInt32BE(4);
      if (chunk[8] !== 8 || ![2, 6].includes(chunk[9]) || chunk[12] !== 0) throw new Error("Unsupported screenshot PNG");
      channels = chunk[9] === 6 ? 4 : 3;
    }
    if (type === "IDAT") data.push(chunk);
    offset += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels;
  const decoded = Buffer.alloc(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c);
    return x <= y && x <= z ? a : y <= z ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x, a = x >= channels ? decoded[i - channels] : 0;
      const b = y ? decoded[i - stride] : 0, c = y && x >= channels ? decoded[i - stride - channels] : 0;
      const predictor = [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)][filter];
      if (predictor === undefined) throw new Error("Unsupported PNG filter");
      decoded[i] = (raw[y * (stride + 1) + x + 1] + predictor) & 255;
    }
  }
  return {
    width, height,
    pixel(x, y) {
      const start = (Math.round(y) * width + Math.round(x)) * channels;
      return [...decoded.subarray(start, start + 3), channels === 4 ? decoded[start + 3] : 255];
    },
  };
}
