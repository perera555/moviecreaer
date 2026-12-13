import { describe, expect, it } from "vitest";
import { buildPreviewArgs, captionWidth, narrationVtt, wrapText } from "@/src/server/preview/photo-preview-plan";

const base = { durationSec: 7, aspectRatio: "16:9", motion: 0, font: "font.ttf", titleFile: "title.txt", captionFile: "caption.txt", labelFile: "label.txt", voice: null, out: "clip.mp4" };

describe("photo preview plan", () => {
  it("animates the photo with voice and captions", () => {
    const args = buildPreviewArgs({ ...base, photo: "photo.img", voice: "voice.mp3" });
    const graph = args[args.indexOf("-filter_complex") + 1];
    expect(args.slice(0, 6)).toContain("photo.img");
    expect(args).toContain("voice.mp3");
    expect(graph).toContain("zoompan=z='1+0.15*on/175'");
    expect(graph).toContain("textfile=caption.txt:expansion=none");
    expect(graph).toContain("textfile=label.txt");
    expect(graph).toContain("[1:a]aresample=48000");
    expect(args).toEqual(expect.arrayContaining(["-map", "[v]", "[a]", "-t", "7", "clip.mp4"]));
  });

  it("makes a title card with silence when there is no photo or narration", () => {
    const args = buildPreviewArgs({ ...base, photo: null, captionFile: null });
    expect(args.join(" ")).toContain("gradients=s=1280x720");
    expect(args.join(" ")).toContain("anullsrc");
    expect(args.join(" ")).not.toContain("caption.txt");
  });

  it("alternates the camera move and skips text without a font", () => {
    const pan = buildPreviewArgs({ ...base, photo: "photo.img", motion: 2, font: null });
    const graph = pan[pan.indexOf("-filter_complex") + 1];
    expect(graph).toContain("z='1.12'");
    expect(graph).not.toContain("drawtext");
  });

  it("rejects unsafe file names in the filter graph", () => {
    expect(() => buildPreviewArgs({ ...base, photo: "../x;y.jpg" })).toThrow();
    expect(() => buildPreviewArgs({ ...base, photo: null, captionFile: "a:b.txt" })).toThrow();
  });

  it("wraps captions and writes a subtitle cue", () => {
    expect(wrapText("Moments like this stay forever and ever and ever", 20).split("\n").every((l) => l.length <= 20)).toBe(true);
    expect(captionWidth("9:16")).toBeGreaterThanOrEqual(16);
    expect(narrationVtt("Hello  world", 0, 2.5)).toBe("WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.500\nHello world\n");
  });
});
