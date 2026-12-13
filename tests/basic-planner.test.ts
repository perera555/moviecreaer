/** Free built-in planner: used when no writing AI is connected (pure, no I/O). */
import { describe, expect, it } from "vitest";
import { basicPlan, extractPlace, type BasicInput } from "@/src/server/ai/basic-planner";

const base: BasicInput = {
  idea: "travel to thailand please",
  studio: "LIVE_ACTION",
  visualStyle: "PHOTOREALISTIC",
  presetKey: "travel-movie",
  targetDurationSec: 40,
  photos: [{ kind: "PERSON", subjectName: "Alex" }],
  canReference: true,
  minScene: 5,
  maxScene: 10,
  maxScenes: 12,
};

describe("built-in planner", () => {
  it("finds the destination in the idea", () => {
    expect(extractPlace("travel to thailand please")).toBe("Thailand");
    expect(extractPlace("Please create travel to lundon please")).toBe("Lundon");
    expect(extractPlace("a holiday in sri lanka with my family")).toBe("Sri Lanka");
    expect(extractPlace("a funny cat cartoon")).toBeNull();
  });

  it("plans a travel movie that features the person from the photo", () => {
    const plan = basicPlan(base);
    expect(plan.scenes.length).toBeGreaterThanOrEqual(4);
    expect(plan.scenes[0]).toMatchObject({ mode: "NONE", photos: [] }); // establishing shot
    expect(plan.scenes[0].title).toContain("Thailand");
    const withPerson = plan.scenes.filter((s) => s.photos.includes(1));
    expect(withPerson.length).toBeGreaterThanOrEqual(3);
    expect(withPerson.every((s) => s.mode === "REFERENCE")).toBe(true);
    expect(withPerson[0].prompt).toContain("reference photos");
    expect(plan.scenes.every((s) => s.durationSec >= 5 && s.durationSec <= 10)).toBe(true);
    expect(plan.photoAnalysis).toContain("no AI service was used");
  });

  it("uses one photo as the first frame when the video model can't use references", () => {
    const plan = basicPlan({ ...base, canReference: false, photos: [{ kind: "PERSON", subjectName: null }, { kind: "PERSON", subjectName: null }] });
    for (const s of plan.scenes.filter((x) => x.photos.length)) {
      expect(s.mode).toBe("FIRST_FRAME");
      expect(s.photos).toHaveLength(1);
    }
  });

  it("ends an advert on the logo as provided", () => {
    const plan = basicPlan({ ...base, studio: "ADVERTISING", presetKey: null, idea: "Ad for my bakery", photos: [{ kind: "PRODUCT", subjectName: null }, { kind: "LOGO", subjectName: null }] });
    expect(plan.scenes.at(-1)).toMatchObject({ mode: "FIRST_FRAME", photos: [2] });
    expect(plan.scenes[0].photos).toEqual([1]);
  });

  it("keeps short movies short", () => {
    const plan = basicPlan({ ...base, targetDurationSec: 10 });
    expect(plan.scenes.length).toBe(2);
    expect(plan.scenes[0].title).toContain("Arriving");
    expect(plan.scenes[1].title).toBe("Until next time");
  });
});
