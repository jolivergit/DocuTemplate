import test from "node:test";
import assert from "node:assert/strict";
import { computeLogoDocSize, logoDataUrlSchema, MAX_LOGO_BYTES, parseLogoDataUrl } from "./logo";

// Minimal valid 2x1 PNG header + IHDR chunk (24+ bytes)
function makePngDataUrl(width: number, height: number): string {
  const buf = Buffer.alloc(32);
  // PNG signature
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  // IHDR length + type
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return `data:image/png;base64,${buf.toString("base64")}`;
}

function makeGifDataUrl(width: number, height: number): string {
  const buf = Buffer.alloc(14);
  buf.write("GIF89a", 0, "ascii");
  buf.writeUInt16LE(width, 6);
  buf.writeUInt16LE(height, 8);
  return `data:image/gif;base64,${buf.toString("base64")}`;
}

test("parseLogoDataUrl validates PNG/GIF headers and reads pixel dimensions", () => {
  const png = parseLogoDataUrl(makePngDataUrl(400, 100));
  assert.ok(png);
  assert.equal(png.mimeType, "image/png");
  assert.equal(png.extension, "png");
  assert.equal(png.width, 400);
  assert.equal(png.height, 100);

  const gif = parseLogoDataUrl(makeGifDataUrl(120, 120));
  assert.ok(gif);
  assert.equal(gif.mimeType, "image/gif");
  assert.equal(gif.extension, "gif");
  assert.equal(gif.width, 120);
  assert.equal(gif.height, 120);
});

test("logoDataUrlSchema rejects SVG, spoofed headers, and oversized payloads", () => {
  assert.equal(logoDataUrlSchema.parse(null), null);
  assert.equal(logoDataUrlSchema.parse(""), null);
  assert.equal(logoDataUrlSchema.safeParse("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=").success, false);
  // Claimed PNG but actually plain text
  assert.equal(logoDataUrlSchema.safeParse(`data:image/png;base64,${Buffer.from("not a png at all 1234567890").toString("base64")}`).success, false);
  // Oversized PNG
  const big = Buffer.alloc(MAX_LOGO_BYTES + 32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(big, 0);
  big.writeUInt32BE(100, 16);
  big.writeUInt32BE(100, 20);
  assert.equal(logoDataUrlSchema.safeParse(`data:image/png;base64,${big.toString("base64")}`).success, false);
});

test("computeLogoDocSize preserves aspect ratio within max header bounds", () => {
  // Wide logo (4:1) constrained by maxWidthPt = 180 -> 180 x 45
  const wide = computeLogoDocSize(400, 100);
  assert.equal(wide.width?.magnitude, 180);
  assert.equal(wide.height?.magnitude, 45);

  // Square logo (1:1) constrained by maxHeightPt = 72 -> 72 x 72
  const square = computeLogoDocSize(200, 200);
  assert.equal(square.width?.magnitude, 72);
  assert.equal(square.height?.magnitude, 72);

  // Unknown dimensions fall back to height-only so Docs preserves aspect ratio
  const fallback = computeLogoDocSize(null, null);
  assert.equal(fallback.width, undefined);
  assert.equal(fallback.height?.magnitude, 54);
});
