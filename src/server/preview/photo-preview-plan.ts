/**
 * Free photo preview (no AI service, no keys). Builds the ffmpeg command that turns one scene into a
 * short clip: the scene's photo with a slow zoom or pan over a blurred fill, the narration as a caption,
 * fades in and out, and a small "Preview" label so it is never mistaken for AI-generated video.
 * Scenes without a photo get a moving colour background with the scene title. Pure: unit-tested directly.
 */

import { filterValue } from "../render/plan";

export const PREVIEW_PROVIDER = "cineforge-preview";
export const PREVIEW_MODEL = "photo-preview";
export const PREVIEW_FPS = 25;
/** The narration starts this long after the clip begins (after the fade-in). */
export const VOICE_DELAY_MS = 400;

/** One WebVTT cue showing the narration while it is spoken (start/end in seconds). */
export function narrationVtt(text: string, start: number, end: number): string {
  const ts = (s: number) => {
    const ms = Math.max(0, Math.round(s * 1000));
    const m = Math.floor(ms / 60_000);
    return `00:${String(m).padStart(2, "0")}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
  };
  return `WEBVTT\n\n1\n${ts(start)} --> ${ts(Math.max(start + 0.5, end))}\n${text.replace(/\s+/g, " ").trim()}\n`;
}

/** Preview size: two thirds of the export size (fast to make, still sharp). Always even numbers. */
export const PREVIEW_SIZES: Record<string, { w: number; h: number }> = {
  "16:9": { w: 1280, h: 720 },
  "9:16": { w: 720, h: 1280 },
  "1:1": { w: 720, h: 720 },
  "4:5": { w: 720, h: 900 },
  "4:3": { w: 960, h: 720 },
};

export type PreviewInput = {
  /** Relative file name of the photo in the job folder, or null for a title card. */
  photo: string | null;
  durationSec: number;
  aspectRatio: string;
  /** 0 = zoom in, 1 = zoom out, 2 = pan across (alternated per scene so the movie feels alive). */
  motion: number;
  /** Relative font file name, or null (then no text is drawn). */
  font: string | null;
  /** Relative text file names (UTF-8), or null. */
  titleFile: string | null;
  captionFile: string | null;
  labelFile: string | null;
  /** Relative audio file with the spoken narration, or null (then the clip has a silent track). */
  voice: string | null;
  out: string;
};

/** Breaks a caption into lines of about `max` characters (drawtext does not wrap by itself). */
export function wrapText(text: string, max: number): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if (line && (line + " " + w).length > max) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3).join("\n");
}

/** Characters per caption line that fit the frame at the caption font size. */
export function captionWidth(aspectRatio: string) {
  const s = PREVIEW_SIZES[aspectRatio] ?? PREVIEW_SIZES["16:9"];
  return Math.max(16, Math.floor((s.w * 0.85) / ((s.h / 18) * 0.55)));
}

export function buildPreviewArgs(p: PreviewInput): string[] {
  const { w, h } = PREVIEW_SIZES[p.aspectRatio] ?? PREVIEW_SIZES["16:9"];
  const d = Math.max(1, Math.min(60, Math.round(p.durationSec)));
  const frames = d * PREVIEW_FPS;
  const fadeOut = Math.max(0, d - 0.6);
  const args = ["-hide_banner", "-nostdin", "-y"];
  let chain: string;

  if (p.photo) {
    args.push("-i", filterValue(p.photo));
    const zoom = [
      { z: `1+0.15*on/${frames}`, x: "iw/2-(iw/zoom/2)" },
      { z: `1.15-0.15*on/${frames}`, x: "iw/2-(iw/zoom/2)" },
      { z: "1.12", x: `(iw-iw/zoom)*on/${frames}` },
    ][((p.motion % 3) + 3) % 3];
    chain =
      `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=20:2,setsar=1[bg];` +
      `[0:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,setsar=1[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,scale=${w * 2}:${h * 2},` +
      `zoompan=z='${zoom.z}':x='${zoom.x}':y='ih/2-(ih/zoom/2)':d=${frames}:s=${w}x${h}:fps=${PREVIEW_FPS}`;
  } else {
    args.push("-f", "lavfi", "-i", `gradients=s=${w}x${h}:c0=0x1e1b4b:c1=0x0f766e:x0=0:y0=0:x1=${w}:y1=${h}:speed=0.02:r=${PREVIEW_FPS}:d=${d}`);
    chain = "[0:v]setsar=1";
  }

  if (p.font) {
    const font = filterValue(p.font);
    const text = (file: string, extra: string) => `,drawtext=fontfile=${font}:textfile=${filterValue(file)}:expansion=none:fontcolor=white:${extra}`;
    if (p.titleFile) {
      chain += p.photo
        ? text(p.titleFile, `fontsize=h/26:box=1:boxcolor=black@0.4:boxborderw=12:x=h/24:y=h/24`)
        : text(p.titleFile, `fontsize=h/12:x=(w-text_w)/2:y=(h-text_h)/2-h/12`);
    }
    if (p.captionFile) {
      chain += text(p.captionFile, `fontsize=h/18:line_spacing=8:box=1:boxcolor=black@0.45:boxborderw=20:x=(w-text_w)/2:y=h-text_h-h/10`);
    }
    if (p.labelFile) {
      chain += text(p.labelFile, `fontsize=h/36:box=1:boxcolor=black@0.35:boxborderw=8:x=w-text_w-h/24:y=h/24`);
    }
  }

  chain += `,fade=t=in:st=0:d=0.5,fade=t=out:st=${fadeOut}:d=0.5,format=yuv420p[v]`;
  // Input 1: the narration (starting after a short pause), or silence, so every clip has an audio track.
  if (p.voice) {
    args.push("-i", filterValue(p.voice));
    chain += `;[1:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${VOICE_DELAY_MS}:all=1,apad,atrim=duration=${d}[a]`;
  } else {
    args.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
    chain += `;[1:a]atrim=duration=${d}[a]`;
  }
  args.push(
    "-filter_complex", chain,
    "-map", "[v]", "-map", "[a]",
    "-t", String(d),
    "-r", String(PREVIEW_FPS),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k",
    "-movflags", "+faststart",
    filterValue(p.out),
  );
  return args;
}
