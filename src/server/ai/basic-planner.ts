/**
 * Built-in planner (free). Used when no writing AI (Claude) is connected: turns the idea, studio,
 * template and photos into a scene plan from story templates, with no outside service and no cost.
 * It doesn't look inside the photos (only their type), so it is simpler than the AI Creative Director;
 * every scene stays editable. Pure module: no I/O.
 */

export type BasicPhoto = { kind: string; subjectName: string | null; characterName?: string | null };

export type BasicInput = {
  idea: string;
  studio: "LIVE_ACTION" | "ANIMATION" | "ADVERTISING";
  visualStyle: string;
  presetKey: string | null;
  targetDurationSec: number;
  photos: BasicPhoto[];
  canReference: boolean;
  minScene: number;
  maxScene: number;
  maxScenes: number;
};

export type BasicScene = { title: string; prompt: string; narration: string | null; photos: number[]; mode: "REFERENCE" | "FIRST_FRAME" | "NONE"; durationSec: number };
export type BasicPlan = { photoAnalysis: string; scenes: BasicScene[] };

/** A beat: who appears ("subject" = the person/character, "product", "logo", "place", or nobody). */
type Beat = { title: string; shot: string; uses: "subject" | "product" | "logo" | "place" | "none"; narration?: string };

const STYLE_TEXT: Record<string, string> = {
  PHOTOREALISTIC: "photorealistic, cinematic live-action footage, natural light, shallow depth of field",
  CARTOON_2D: "colourful 2D cartoon animation, clean outlines, smooth motion",
  CARTOON_3D: "high-quality 3D animated film style, soft global illumination, expressive characters",
  ANIME_INSPIRED: "anime-inspired animation, vibrant colours, dynamic camera",
  MIXED: "live-action footage blended with tasteful animated elements",
};

/** "travel to thailand please" → "Thailand"; null when no place is mentioned. */
export function extractPlace(idea: string): string | null {
  const m = idea.match(/\b(?:to|in|at|around|visit(?:ing)?|explor(?:e|ing)|trip to|holiday in)\s+((?:the\s+)?[\p{L}][\p{L}'’-]*(?:\s+[\p{L}][\p{L}'’-]*){0,2})/iu);
  if (!m) return null;
  const stop = new Set(["please", "with", "and", "for", "my", "our", "a", "an", "the", "me", "us", "make", "create", "video", "movie"]);
  const words = m[1].split(/\s+/).filter((w, i) => !(i === 0 && w.toLowerCase() === "the"));
  const kept: string[] = [];
  for (const w of words) {
    if (stop.has(w.toLowerCase())) break;
    kept.push(w);
  }
  if (!kept.length) return null;
  return kept.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}

function beatsFor(input: BasicInput, place: string | null): Beat[] {
  const where = place ?? "a beautiful destination";
  const key = input.presetKey ?? "";
  if (key === "travel-movie" || (!key && input.studio === "LIVE_ACTION" && /travel|trip|holiday|vacation|tour|visit/i.test(input.idea))) {
    return [
      { title: `Arriving in ${place ?? "paradise"}`, shot: `Sweeping aerial establishing shot of ${where} at sunrise, iconic landmarks and landscape, slow drone push-in`, uses: "none", narration: `Welcome to ${where}.` },
      { title: "Airport arrival", shot: `The traveller walks out of the airport arrivals hall in ${where} with a suitcase, into bright sunshine, smiling and looking around, outside view of the terminal, handheld tracking shot`, uses: "subject", narration: "The adventure begins." },
      { title: "Exploring the streets", shot: `The traveller explores lively streets and famous sights of ${where}, colourful details, gentle side-tracking shot`, uses: "subject", narration: "Every street tells a story." },
      { title: "Local flavours", shot: `The traveller tastes local food at a busy market in ${where}, steam and vibrant colours, close-up then medium shot`, uses: "subject" },
      { title: "Golden hour", shot: `The traveller enjoys a breathtaking golden-hour view over ${where}, warm sunlight, slow orbit around them`, uses: "subject", narration: "Moments like this stay forever." },
      { title: "Until next time", shot: `Night view of ${where} with glowing lights, the traveller looks back and waves goodbye, slow pull-back`, uses: "subject" },
    ];
  }
  if (key === "family-memories") {
    return [
      { title: "Home", shot: "Warm establishing shot of a cosy family home in soft morning light, slow dolly-in", uses: "none" },
      { title: "Together", shot: "The family laughs together in the living room, natural candid moments, handheld", uses: "subject", narration: "Some moments are worth keeping forever." },
      { title: "A day out", shot: `The family enjoys a day out${place ? ` in ${place}` : " in a sunny park"}, playing and walking, tracking shot`, uses: "subject" },
      { title: "Little details", shot: "Close-ups of hands holding, smiles and shared glances, shallow depth of field", uses: "subject" },
      { title: "Sunset memories", shot: "The family watches the sunset together, silhouettes in warm light, slow pull-back", uses: "subject", narration: "Together is our favourite place." },
    ];
  }
  if (key === "action-short") {
    return [
      { title: "The setup", shot: `Tense establishing shot of ${place ?? "a city at night"}, moody lighting, slow push-in`, uses: "none" },
      { title: "The hero", shot: "The hero turns to camera with determination, dramatic rim light, low angle", uses: "subject" },
      { title: "The chase", shot: "Fast-paced chase through streets, dynamic handheld camera, motion blur", uses: "subject" },
      { title: "The leap", shot: "The hero makes a daring leap across a gap, slow-motion peak, sweeping camera", uses: "subject" },
      { title: "Victory", shot: "The hero stands victorious as dust settles, heroic wide shot, sunrise behind", uses: "subject" },
    ];
  }
  if (key === "documentary") {
    return [
      { title: "Opening", shot: `Calm establishing shot of ${where}, natural light, slow pan`, uses: "none", narration: `This is the story of ${place ?? "a remarkable place"}.` },
      { title: "The people", shot: "The main subject at work in their everyday environment, observational handheld", uses: "subject" },
      { title: "Details", shot: "Close-up details of tools, textures and hands at work, shallow depth of field", uses: "place" },
      { title: "Reflection", shot: "The subject looks out thoughtfully, soft window light, slow push-in", uses: "subject", narration: "Every day brings something new." },
      { title: "Closing", shot: `Wide closing shot of ${where} at dusk, gentle crane up`, uses: "none" },
    ];
  }
  if (input.studio === "ADVERTISING") {
    const product = input.photos.some((p) => p.kind === "PRODUCT") ? "the product" : "the brand";
    return [
      { title: "The hook", shot: `Eye-catching opening: ${product} revealed with a dramatic light sweep, slow push-in`, uses: "product" },
      { title: "In use", shot: `A happy customer using ${product} in a real-life setting${place ? ` in ${place}` : ""}, natural light, tracking shot`, uses: "subject", narration: "Made for the way you live." },
      { title: "The benefit", shot: `Close-up showing why ${product} is special, beautiful detail shots, smooth slider move`, uses: "product" },
      { title: "Lifestyle", shot: "Smiling people enjoying the moment, upbeat energy, golden light", uses: "subject" },
      { title: "Brand end card", shot: "Clean end card with the brand logo shown exactly as provided, subtle light shimmer", uses: "logo", narration: "Try it today." },
    ];
  }
  if (input.studio === "ANIMATION") {
    return [
      { title: "Once upon a time", shot: `Magical establishing shot of ${place ?? "a colourful world"}, sparkling light, slow camera glide`, uses: "none", narration: "Once upon a time…" },
      { title: "Meet our hero", shot: "The main character waves happily and looks around with big curious eyes", uses: "subject" },
      { title: "The adventure", shot: `The character sets off on an adventure${place ? ` through ${place}` : ""}, bouncing with energy, tracking shot`, uses: "subject" },
      { title: "A new friend", shot: "The character meets a friendly creature and they share a funny moment", uses: "subject" },
      { title: "Happy ending", shot: "The character celebrates under a glowing sky full of stars, joyful finale", uses: "subject", narration: "And that was just the beginning." },
    ];
  }
  return [
    { title: "Opening", shot: `Cinematic establishing shot of ${where}, beautiful light, slow drone push-in`, uses: "none" },
    { title: "Introducing", shot: "The main subject appears and looks towards the camera, natural expression, medium shot", uses: "subject" },
    { title: "The journey", shot: `The subject moves through ${where}, discovering new things, tracking shot`, uses: "subject" },
    { title: "The moment", shot: "A meaningful, emotional moment for the subject, warm light, slow push-in", uses: "subject" },
    { title: "Finale", shot: "Wide closing shot as the subject walks into the distance, golden hour, crane up", uses: "subject" },
  ];
}

export function basicPlan(input: BasicInput): BasicPlan {
  const place = extractPlace(input.idea);
  const style = STYLE_TEXT[input.visualStyle] ?? STYLE_TEXT.PHOTOREALISTIC;
  const idx = (pred: (p: BasicPhoto) => boolean) => input.photos.map((p, i) => (pred(p) ? i + 1 : 0)).filter(Boolean);
  const people = idx((p) => p.kind === "PERSON" || !!p.characterName);
  const products = idx((p) => p.kind === "PRODUCT");
  const logos = idx((p) => p.kind === "LOGO");
  const places = idx((p) => p.kind === "IMAGE");
  const subjectPhotos = people.length ? people : products.length ? products : places;
  const who = input.photos.find((p) => p.kind === "PERSON" || p.characterName);
  const subjectText = who ? "the person from the reference photos (keep their face, hair and clothing identical in every scene)" : "the main subject";

  let beats = beatsFor(input, place);
  const sceneLen = Math.max(input.minScene, Math.min(input.maxScene, 6));
  const wanted = Math.max(1, Math.min(input.maxScenes, beats.length, Math.round(input.targetDurationSec / sceneLen)));
  if (wanted < beats.length) beats = [beats[0], ...beats.slice(1, wanted - 1), beats.at(-1)!].slice(0, wanted);
  const per = Math.max(input.minScene, Math.min(input.maxScene, Math.round(input.targetDurationSec / beats.length)));

  const scenes = beats.map((b): BasicScene => {
    let photos: number[] = [];
    if (b.uses === "subject") photos = subjectPhotos.slice(0, 3);
    else if (b.uses === "product") photos = (products.length ? products : subjectPhotos).slice(0, 2);
    else if (b.uses === "logo") photos = logos.slice(0, 1);
    else if (b.uses === "place") photos = places.slice(0, 2);
    let mode: BasicScene["mode"] = photos.length ? (b.uses === "logo" ? "FIRST_FRAME" : "REFERENCE") : "NONE";
    if (mode === "REFERENCE" && !input.canReference) {
      mode = "FIRST_FRAME";
      photos = photos.slice(0, 1);
    }
    const shot = b.uses === "subject" ? b.shot.replace(/\b(the traveller|the family|the hero|the main subject|the main character|the character|the subject|a happy customer|smiling people)\b/i, subjectText) : b.shot;
    return {
      title: b.title,
      prompt: `${shot}. Style: ${style}. Story: ${input.idea.slice(0, 300)}. No on-screen text, no watermarks.`.slice(0, 2000),
      narration: b.narration ?? null,
      photos,
      mode,
      durationSec: per,
    };
  });

  const kinds = input.photos.map((p, i) => `Photo ${i + 1}: ${p.kind === "PERSON" ? `person${p.subjectName ? ` (${p.subjectName})` : ""}` : p.kind.toLowerCase()}`);
  const photoAnalysis = [
    "Planned by the free built-in planner (no AI service was used, and your photos were not sent anywhere).",
    input.photos.length ? `It used your photos by type: ${kinds.join("; ")}.` : "No photos were added, so the scenes are described in words only.",
    place ? `Destination detected from your idea: ${place}.` : "",
    "Check each scene below and change anything you like before making the videos.",
  ]
    .filter(Boolean)
    .join(" ");
  return { photoAnalysis, scenes };
}
