/** Phase 8: the ffmpeg command plan and subtitle timing for the edited timeline (pure, no ffmpeg needed). */
import { describe, expect, it } from "vitest";
import { buildRenderPlan, filterValue, parseVtt, timelineLayout, timelineSubtitles, type RenderClip } from "@/src/server/render/plan";

const clip = (over: Partial<RenderClip> = {}): RenderClip => ({
  videoPath: "v.mp4", voicePath: null, durationSec: 5, trimStart: 0, trimEnd: 0, transition: "CUT", textFile: null, muteVoice: false, ...over,
});

describe("timeline layout", () => {
  it("adds lengths for cuts and overlaps dissolves", () => {
    const l = timelineLayout([clip(), clip({ transition: "DISSOLVE", trimStart: 1 }), clip({ transition: "FADE" })]);
    expect(l.lengths).toEqual([5, 4, 5]);
    expect(l.starts).toEqual([0, 4.5, 8.5]);
    expect(l.totalSec).toBe(13.5);
  });
});

describe("render plan", () => {
  it("builds one ffmpeg command with trims, transitions, text, voice, music and subtitles", () => {
    const plan = buildRenderPlan({
      clips: [
        clip({ videoPath: "v0.mp4", voicePath: "a0.mp3", trimStart: 1, textFile: "t0.txt" }),
        clip({ videoPath: "v1.mp4", transition: "DISSOLVE" }),
        clip({ videoPath: "v2.mp4", transition: "FADE", voicePath: "a2.mp3", muteVoice: true }),
      ],
      music: { path: "music.audio", volume: 30 },
      voiceVolume: 80,
      aspectRatio: "9:16",
      fontFile: "font.ttf",
      subtitlesPath: "subs.vtt",
      outPath: "movie.mp4",
    });
    const a = plan.args;
    const graph = a[a.indexOf("-filter_complex") + 1];
    expect(a.slice(a.indexOf("v0.mp4") - 5, a.indexOf("v0.mp4") + 1)).toEqual(["-ss", "1", "-t", "4", "-i", "v0.mp4"]);
    expect(a).toContain("a0.mp3");
    expect(a).not.toContain("a2.mp3"); // muted
    expect(graph).toContain("scale=1080:1920");
    expect(graph).toContain("drawtext=fontfile=font.ttf:textfile=t0.txt");
    expect(graph).toContain("xfade=transition=fade:duration=0.5:offset=3.5");
    expect(graph).toContain("acrossfade=d=0.5");
    expect(graph).toContain("fade=t=in:st=0:d=0.5");
    expect(graph).toContain("volume=0.80");
    expect(graph).toContain("amix=inputs=2");
    expect(a).toContain("mov_text");
    expect(a.at(-1)).toBe("movie.mp4");
    expect(plan.totalSec).toBe(13.5);
    expect(plan.textSkipped).toBe(false);
  });

  it("skips text without a font, refuses empty exports and unsafe filter names", () => {
    const plan = buildRenderPlan({ clips: [clip({ textFile: "t0.txt" })], music: null, voiceVolume: 100, aspectRatio: "16:9", fontFile: null, subtitlesPath: null, outPath: "o.mp4" });
    expect(plan.textSkipped).toBe(true);
    expect(plan.args.join(" ")).not.toContain("drawtext");
    expect(() => buildRenderPlan({ clips: [], music: null, voiceVolume: 100, aspectRatio: "16:9", fontFile: null, subtitlesPath: null, outPath: "o.mp4" })).toThrow();
    expect(() => filterValue("C:/Windows/Fonts/arial.ttf")).toThrow();
    expect(() => filterValue("a'b.txt")).toThrow();
  });
});

describe("timeline subtitles", () => {
  const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello there\n\n00:00:02.000 --> 00:00:04.000\nWelcome to Ella\n";

  it("parses WebVTT cues", () => {
    expect(parseVtt(vtt)).toEqual([
      { start: 0, end: 1.5, text: "Hello there" },
      { start: 2, end: 4, text: "Welcome to Ella" },
    ]);
  });

  it("shifts cues to each clip's place, drops trimmed parts and muted scenes", () => {
    const out = timelineSubtitles(
      [
        { vtt, trimStart: 1, muteVoice: false },
        { vtt, trimStart: 0, muteVoice: true },
        { vtt, trimStart: 0, muteVoice: false },
      ],
      [0, 4, 9],
      [4, 5, 5],
    );
    const cues = parseVtt(out!);
    expect(cues[0]).toEqual({ start: 0, end: 0.5, text: "Hello there" });
    expect(cues[1]).toEqual({ start: 1, end: 3, text: "Welcome to Ella" });
    expect(cues[2]).toEqual({ start: 9, end: 10.5, text: "Hello there" });
    expect(cues).toHaveLength(4);
    expect(timelineSubtitles([{ vtt: null, trimStart: 0, muteVoice: false }], [0], [5])).toBeNull();
  });
});
