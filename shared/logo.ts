import { z } from "zod";

export const LOGO_MIME_TYPES = ["image/png", "image/jpeg", "image/gif"] as const;
export type LogoMimeType = (typeof LOGO_MIME_TYPES)[number];

export const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB
export const LOGO_DISPLAY_LABEL = "Uploaded logo";

const DATA_URL_RE = /^data:(image\/(?:png|jpeg|gif));base64,([A-Za-z0-9+/]+={0,2})$/;

export interface ParsedLogo {
  mimeType: LogoMimeType;
  extension: "png" | "jpg" | "gif";
  bytes: Uint8Array;
  width: number | null;
  height: number | null;
}

function decodeBase64(base64: string): Uint8Array | null {
  try {
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(base64, "base64"));
    }
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function matchesPng(bytes: Uint8Array): boolean {
  return bytes.length >= 24 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
}

function matchesJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function matchesGif(bytes: Uint8Array): boolean {
  return bytes.length >= 10 &&
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (offset + 2 > bytes.length) break;
    const segmentLength = readUint16BE(bytes, offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;
    const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 7 < bytes.length) {
      const height = readUint16BE(bytes, offset + 3);
      const width = readUint16BE(bytes, offset + 5);
      if (width > 0 && height > 0) return { width, height };
      return null;
    }
    offset += segmentLength;
  }
  return null;
}

export function parseLogoDataUrl(value: string | null | undefined): ParsedLogo | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = DATA_URL_RE.exec(trimmed);
  if (!match) return null;
  const mimeType = match[1] as LogoMimeType;
  const bytes = decodeBase64(match[2]);
  if (!bytes || bytes.length === 0 || bytes.length > MAX_LOGO_BYTES) return null;

  if (mimeType === "image/png") {
    if (!matchesPng(bytes)) return null;
    const width = readUint32BE(bytes, 16);
    const height = readUint32BE(bytes, 20);
    return { mimeType, extension: "png", bytes, width: width > 0 ? width : null, height: height > 0 ? height : null };
  }
  if (mimeType === "image/jpeg") {
    if (!matchesJpeg(bytes)) return null;
    const dims = parseJpegDimensions(bytes);
    return { mimeType, extension: "jpg", bytes, width: dims?.width ?? null, height: dims?.height ?? null };
  }
  if (mimeType === "image/gif") {
    if (!matchesGif(bytes)) return null;
    const width = readUint16LE(bytes, 6);
    const height = readUint16LE(bytes, 8);
    return { mimeType, extension: "gif", bytes, width: width > 0 ? width : null, height: height > 0 ? height : null };
  }
  return null;
}

export const logoDataUrlSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value) => {
    if (value == null) return null;
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  })
  .refine((value) => value === null || parseLogoDataUrl(value) !== null, {
    message: "Logo must be a valid PNG, JPG, or GIF image up to 2 MB.",
  });

export function computeLogoDocSize(
  width: number | null,
  height: number | null,
  maxWidthPt = 180,
  maxHeightPt = 72,
): { width?: { magnitude: number; unit: "PT" }; height?: { magnitude: number; unit: "PT" } } {
  if (width && height && width > 0 && height > 0) {
    const scale = Math.min(maxWidthPt / width, maxHeightPt / height);
    return {
      width: { magnitude: Math.max(12, Math.round(width * scale * 10) / 10), unit: "PT" },
      height: { magnitude: Math.max(12, Math.round(height * scale * 10) / 10), unit: "PT" },
    };
  }
  return { height: { magnitude: 54, unit: "PT" } };
}
