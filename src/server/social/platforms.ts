/**
 * Social platforms (Phase 11). Format guidance used by the Social centre to check a movie before
 * the customer posts it. Limits change often: these are starting values, NOT verified live, and are
 * shown to customers as guidance only. Confirm each platform's current limits before launch.
 * Pure module (no server imports) so the caption composer can use it in the browser too.
 */

export type Platform = {
  key: string;
  name: string;
  /** Screen shapes that look right on the platform, best first. */
  aspects: string[];
  maxDurationSec: number;
  captionMax: number;
  hashtagMax: number | null;
  titleMax: number | null;
  note: string;
};

export const PLATFORMS: Platform[] = [
  { key: "youtube", name: "YouTube", aspects: ["16:9"], maxDurationSec: 12 * 3600, captionMax: 5000, hashtagMax: 15, titleMax: 100, note: "Long videos need a verified channel." },
  { key: "youtube-shorts", name: "YouTube Shorts", aspects: ["9:16", "1:1"], maxDurationSec: 180, captionMax: 5000, hashtagMax: 15, titleMax: 100, note: "Vertical, up to about 3 minutes." },
  { key: "tiktok", name: "TikTok", aspects: ["9:16"], maxDurationSec: 600, captionMax: 2200, hashtagMax: null, titleMax: null, note: "Vertical works best." },
  { key: "instagram-reels", name: "Instagram Reels", aspects: ["9:16"], maxDurationSec: 180, captionMax: 2200, hashtagMax: 30, titleMax: null, note: "Vertical, up to about 3 minutes." },
  { key: "facebook-reels", name: "Facebook Reels", aspects: ["9:16"], maxDurationSec: 90, captionMax: 2200, hashtagMax: 30, titleMax: null, note: "Short vertical clips." },
  { key: "linkedin", name: "LinkedIn", aspects: ["16:9", "1:1", "9:16"], maxDurationSec: 600, captionMax: 3000, hashtagMax: null, titleMax: null, note: "Square or landscape suits feeds." },
];

export const PLATFORM_LIMITS_NOTE = "Platform limits change often. These are guidance only and were not checked live; confirm on the platform before posting.";

export type FitCheck = { platform: Platform; ok: boolean; problems: string[] };

/** Does a movie of this shape and length fit the platform? */
export function checkFit(p: Platform, aspectRatio: string, durationSec: number): FitCheck {
  const problems: string[] = [];
  if (!p.aspects.includes(aspectRatio)) problems.push(`Screen shape ${aspectRatio}; ${p.name} prefers ${p.aspects.join(" or ")}.`);
  if (durationSec > p.maxDurationSec) problems.push(`${Math.round(durationSec)}s is longer than ${p.name}'s ${fmtDuration(p.maxDurationSec)} limit.`);
  if (durationSec <= 0) problems.push("No finished scenes yet.");
  return { platform: p, ok: problems.length === 0, problems };
}

export function fmtDuration(sec: number) {
  if (sec >= 3600) return `${Math.round(sec / 3600)} h`;
  if (sec >= 60) return `${Math.round(sec / 60)} min`;
  return `${sec} s`;
}

/** Hashtags in a caption (#word, letters/digits/underscore in any script). */
export function countHashtags(caption: string) {
  return (caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
}

/** Problems with a caption for one platform (empty when it fits). */
export function captionProblems(p: Platform, caption: string): string[] {
  const out: string[] = [];
  const len = [...caption].length;
  if (len > p.captionMax) out.push(`${len - p.captionMax} characters too long for ${p.name} (max ${p.captionMax}).`);
  const tags = countHashtags(caption);
  if (p.hashtagMax !== null && tags > p.hashtagMax) out.push(`${tags} hashtags; ${p.name} allows ${p.hashtagMax}.`);
  return out;
}
