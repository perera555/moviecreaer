/**
 * Detects the real file type from its first bytes ("magic numbers"). The client's declared
 * Content-Type and file extension are never trusted. Only formats on this allow-list are accepted.
 * SVG is deliberately excluded: it can carry scripts. Logos should be uploaded as PNG or WebP.
 */

export type DetectedType = { mime: string; category: "image" | "video" | "audio" };

const ascii = (b: Uint8Array, start: number, len: number) => String.fromCharCode(...b.subarray(start, start + len));

export function detectFileType(head: Uint8Array): DetectedType | null {
  if (head.length < 12) return null;
  // Images
  if (head[0] === 0x89 && ascii(head, 1, 3) === "PNG") return { mime: "image/png", category: "image" };
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { mime: "image/jpeg", category: "image" };
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WEBP") return { mime: "image/webp", category: "image" };
  if (ascii(head, 0, 4) === "GIF8") return { mime: "image/gif", category: "image" };
  // Video (ISO-BMFF: MP4 / MOV)
  if (ascii(head, 4, 4) === "ftyp") {
    const brand = ascii(head, 8, 4);
    if (brand === "qt  ") return { mime: "video/quicktime", category: "video" };
    if (brand.startsWith("M4A")) return { mime: "audio/mp4", category: "audio" };
    return { mime: "video/mp4", category: "video" };
  }
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return { mime: "video/webm", category: "video" };
  // Audio
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WAVE") return { mime: "audio/wav", category: "audio" };
  if (ascii(head, 0, 3) === "ID3" || (head[0] === 0xff && (head[1]! & 0xe0) === 0xe0)) return { mime: "audio/mpeg", category: "audio" };
  if (ascii(head, 0, 4) === "OggS") return { mime: "audio/ogg", category: "audio" };
  if (ascii(head, 0, 4) === "fLaC") return { mime: "audio/flac", category: "audio" };
  return null;
}

export const KIND_CATEGORY = {
  IMAGE: "image",
  LOGO: "image",
  PRODUCT: "image",
  PERSON: "image",
  VIDEO: "video",
  AUDIO: "audio",
} as const;

export const MAX_BYTES: Record<"image" | "video" | "audio", number> = {
  image: 20 * 1024 * 1024,
  video: 200 * 1024 * 1024,
  audio: 50 * 1024 * 1024,
};

export const MAX_UPLOAD_BYTES = Math.max(...Object.values(MAX_BYTES));
