/**
 * Render plan (Phase 8). Turns the saved timeline into ONE ffmpeg command that joins the scene clips
 * into a single MP4: trims, cuts / fade-from-black / dissolves, on-screen text, each scene's
 * voice-over, background music and a soft subtitle track. Pure: no I/O, so it is unit-tested directly.
 */

export const EXPORT_SIZES: Record<string, { w: number; h: number }> = {
  "16:9": { w: 1920, h: 1080 },
  "9:16": { w: 1080, h: 1920 },
  "1:1": { w: 1080, h: 1080 },
  "4:5": { w: 1080, h: 1350 },
  "4:3": { w: 1440, h: 1080 },
};

export const FPS = 30;
export const MAX_EXPORT_CLIPS = 50;
const MAX_DISSOLVE = 0.5;
const FADE_IN = 0.5;

export type RenderClip = {
  videoPath: string;
  voicePath: string | null;
  /** Length of the clip before trimming (seconds). */
  durationSec: number;
  trimStart: number;
  trimEnd: number;
  transition: "CUT" | "FADE" | "DISSOLVE";
  /** Path to a UTF-8 text file with the on-screen text, or null. */
  textFile: string | null;
  muteVoice: boolean;
};

export type RenderInput = {
  clips: RenderClip[];
  music: { path: string; volume: number } | null;
  voiceVolume: number;
  aspectRatio: string;
  fontFile: string | null;
  subtitlesPath: string | null;
  outPath: string;
};

export type RenderPlan = { args: string[]; totalSec: number; starts: number[]; lengths: number[]; textSkipped: boolean };

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Files referenced inside the filter graph (font, text files) must be plain relative names: ffmpeg runs
 * in the job's temp folder, so no drive letters, spaces or quotes ever need filter escaping.
 */
export function filterValue(v: string) {
  if (!/^[\w.-]+$/.test(v)) throw new Error(`Unsafe file name in filter: ${v}`);
  return v;
}

export function clipLen(c: Pick<RenderClip, "durationSec" | "trimStart" | "trimEnd">) {
  return r3(Math.max(0.5, c.durationSec - c.trimStart - c.trimEnd));
}

/** Where each clip starts on the output timeline, accounting for dissolve overlaps. */
export function timelineLayout(clips: Pick<RenderClip, "durationSec" | "trimStart" | "trimEnd" | "transition">[]) {
  const lengths = clips.map(clipLen);
  const starts: number[] = [];
  const overlaps: number[] = [];
  let t = 0;
  lengths.forEach((len, i) => {
    const d = i > 0 && clips[i].transition === "DISSOLVE" ? r3(Math.min(MAX_DISSOLVE, len / 2, lengths[i - 1] / 2)) : 0;
    t = r3(t - d);
    starts.push(t);
    overlaps.push(d);
    t = r3(t + len);
  });
  return { lengths, starts, overlaps, totalSec: t };
}

export function buildRenderPlan(input: RenderInput): RenderPlan {
  if (input.clips.length === 0) throw new Error("Nothing to export: no finished scenes.");
  if (input.clips.length > MAX_EXPORT_CLIPS) throw new Error(`Exports are limited to ${MAX_EXPORT_CLIPS} scenes.`);
  const size = EXPORT_SIZES[input.aspectRatio] ?? EXPORT_SIZES["16:9"];
  const { lengths, starts, overlaps, totalSec } = timelineLayout(input.clips);
  const args: string[] = ["-hide_banner", "-nostdin", "-y"];
  const filters: string[] = [];
  let n = 0; // input index
  let textSkipped = false;
  const voiceVol = (input.voiceVolume / 100).toFixed(2);

  input.clips.forEach((c, i) => {
    const len = lengths[i];
    args.push("-ss", String(c.trimStart), "-t", String(len), "-i", c.videoPath);
    const vIn = n++;
    let v =
      `[${vIn}:v]scale=${size.w}:${size.h}:force_original_aspect_ratio=decrease,` +
      `pad=${size.w}:${size.h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${FPS},format=yuv420p,` +
      `trim=duration=${len},setpts=PTS-STARTPTS`;
    if (c.transition === "FADE" || (i === 0 && c.transition !== "CUT")) v += `,fade=t=in:st=0:d=${Math.min(FADE_IN, len / 2)}`;
    if (c.textFile) {
      if (input.fontFile) {
        v +=
          `,drawtext=fontfile=${filterValue(input.fontFile)}:textfile=${filterValue(c.textFile)}:` +
          `fontcolor=white:fontsize=h/18:box=1:boxcolor=black@0.45:boxborderw=24:x=(w-text_w)/2:y=h-text_h-h/9`;
      } else textSkipped = true;
    }
    filters.push(`${v}[v${i}]`);

    if (c.voicePath && !c.muteVoice) {
      args.push("-ss", String(c.trimStart), "-t", String(len), "-i", c.voicePath);
      const aIn = n++;
      filters.push(`[${aIn}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${voiceVol},apad,atrim=duration=${len},asetpts=PTS-STARTPTS[a${i}]`);
    } else {
      filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${len},asetpts=PTS-STARTPTS[a${i}]`);
    }
  });

  // Join clip by clip: dissolve = xfade + acrossfade, everything else = concat.
  let vAcc = "v0";
  let aAcc = "a0";
  let accLen = lengths[0];
  for (let i = 1; i < input.clips.length; i++) {
    const d = overlaps[i];
    const vOut = `vj${i}`;
    const aOut = `aj${i}`;
    if (d > 0) {
      filters.push(`[${vAcc}][v${i}]xfade=transition=fade:duration=${d}:offset=${r3(accLen - d)}[${vOut}]`);
      filters.push(`[${aAcc}][a${i}]acrossfade=d=${d}[${aOut}]`);
      accLen = r3(accLen - d + lengths[i]);
    } else {
      filters.push(`[${vAcc}][v${i}]concat=n=2:v=1:a=0[${vOut}]`);
      filters.push(`[${aAcc}][a${i}]concat=n=2:v=0:a=1[${aOut}]`);
      accLen = r3(accLen + lengths[i]);
    }
    vAcc = vOut;
    aAcc = aOut;
  }

  let aFinal = aAcc;
  if (input.music) {
    args.push("-stream_loop", "-1", "-i", input.music.path);
    const mIn = n++;
    filters.push(`[${mIn}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${(input.music.volume / 100).toFixed(2)},atrim=duration=${totalSec}[mus]`);
    filters.push(`[${aAcc}][mus]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix]`);
    aFinal = "amix";
  }

  let subIn: number | null = null;
  if (input.subtitlesPath) {
    args.push("-i", input.subtitlesPath);
    subIn = n++;
  }

  args.push("-filter_complex", filters.join(";"), "-map", `[${vAcc}]`, "-map", `[${aFinal}]`);
  if (subIn !== null) args.push("-map", `${subIn}:s`, "-c:s", "mov_text", "-metadata:s:s:0", "language=eng");
  args.push(
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-r", String(FPS),
    "-c:a", "aac", "-b:a", "160k", "-ar", "48000",
    "-movflags", "+faststart", "-t", String(totalSec),
    input.outPath,
  );
  return { args, totalSec, starts, lengths, textSkipped };
}

// ───────────────────────────── Subtitles on the edited timeline ─────────────────────────────

export type Cue = { start: number; end: number; text: string };

function parseTime(t: string) {
  const m = t.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, "0")) / 1000;
}

export function parseVtt(vtt: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of vtt.replace(/\r/g, "").split(/\n\n+/)) {
    const lines = block.split("\n");
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at < 0) continue;
    const [a, b] = lines[at].split("-->");
    const start = parseTime(a);
    const end = parseTime(b.trim().split(/\s+/)[0]);
    const text = lines.slice(at + 1).join("\n").trim();
    if (start === null || end === null || !text) continue;
    cues.push({ start, end, text });
  }
  return cues;
}

function fmt(t: number) {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
}

/**
 * Whole-movie subtitles for the edited timeline: each scene's cues are shifted to where the clip
 * starts, trimmed parts are dropped, and muted voice-overs have no subtitles.
 */
export function timelineSubtitles(clips: { vtt: string | null; trimStart: number; muteVoice: boolean }[], starts: number[], lengths: number[]): string | null {
  const out: Cue[] = [];
  clips.forEach((c, i) => {
    if (!c.vtt || c.muteVoice) return;
    for (const cue of parseVtt(c.vtt)) {
      const s = Math.max(cue.start - c.trimStart, 0);
      const e = Math.min(cue.end - c.trimStart, lengths[i]);
      if (e - s < 0.2) continue;
      out.push({ start: starts[i] + s, end: starts[i] + e, text: cue.text });
    }
  });
  if (out.length === 0) return null;
  return "WEBVTT\n\n" + out.map((c) => `${fmt(c.start)} --> ${fmt(c.end)}\n${c.text}`).join("\n\n") + "\n";
}
