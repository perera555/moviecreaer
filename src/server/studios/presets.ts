import type { StudioKey, VisualStyleKey } from "../projects/styles";

/**
 * Studio presets (Phase 6). A preset is a ready-made recipe for a kind of video: it pre-fills the
 * project's style, shape and length, and gives the AI Creative Director a scene structure and a
 * camera/lighting language to follow. Customers pick one in one click; everything stays editable.
 */

export type Preset = {
  key: string;
  studio: StudioKey;
  name: string;
  icon: string;
  blurb: string; // one line for the customer
  example: string; // example idea (placeholder text)
  visualStyle: VisualStyleKey;
  aspectRatio: "16:9" | "9:16" | "1:1";
  lengthSec: number;
  genre?: string;
  /** Scene-by-scene structure the Creative Director should follow. */
  structure: string[];
  /** Camera, lighting, pacing and mood guidance for every scene prompt. */
  look: string;
  /** Which photos matter most (shown to the customer as a tip). */
  photoTip: string;
};

export const PRESETS: Preset[] = [
  // ───────────── Movies ─────────────
  {
    key: "travel-movie",
    studio: "LIVE_ACTION",
    name: "Travel movie",
    icon: "🏝️",
    blurb: "You, in beautiful places — a cinematic holiday film.",
    example: "Create a cinematic travel movie showing me enjoying a tropical beach holiday.",
    visualStyle: "PHOTOREALISTIC",
    aspectRatio: "16:9",
    lengthSec: 40,
    genre: "Travel",
    structure: [
      "Establishing aerial shot of the destination",
      "The person arrives (from their photo) — wide shot, natural movement",
      "The person enjoying an activity at the destination",
      "Close-up moment: smile, scenery reflection, small details",
      "Golden-hour or sunset shot of the person taking in the view",
      "Closing wide shot pulling away",
    ],
    look: "Warm natural light, golden hour where possible, smooth gimbal and drone movements, shallow depth of field on close-ups, relaxed pacing.",
    photoTip: "Add 1–3 clear photos of the person (face visible, good light), plus any photos of the place.",
  },
  {
    key: "family-memories",
    studio: "LIVE_ACTION",
    name: "Family story",
    icon: "👨‍👩‍👧",
    blurb: "A warm short film about family moments.",
    example: "A heart-warming short film of our family spending a sunny day at the park.",
    visualStyle: "PHOTOREALISTIC",
    aspectRatio: "16:9",
    lengthSec: 40,
    genre: "Family",
    structure: ["Gentle opening shot of the setting", "The family together", "A playful moment", "A quiet emotional close-up", "Warm closing shot"],
    look: "Soft, warm colour grade, handheld-but-steady camera, gentle pacing, natural expressions.",
    photoTip: "Add photos of each family member (with their consent).",
  },
  {
    key: "action-short",
    studio: "LIVE_ACTION",
    name: "Action short",
    icon: "💥",
    blurb: "Fast, dramatic, cinematic action scenes.",
    example: "An action short where I race through neon city streets at night.",
    visualStyle: "PHOTOREALISTIC",
    aspectRatio: "16:9",
    lengthSec: 30,
    genre: "Action",
    structure: ["Tense opening", "The chase or challenge begins", "Peak action moment", "Hero shot", "Final beat"],
    look: "High contrast, dynamic tracking shots, low angles, quick pacing, dramatic lighting. No violence against people, keep it suitable for all audiences.",
    photoTip: "Add a clear photo of the main character.",
  },
  {
    key: "documentary",
    studio: "LIVE_ACTION",
    name: "Mini documentary",
    icon: "🎥",
    blurb: "A calm, informative film about a place, business or story.",
    example: "A short documentary about our tea estate in the hills of Sri Lanka.",
    visualStyle: "PHOTOREALISTIC",
    aspectRatio: "16:9",
    lengthSec: 60,
    genre: "Documentary",
    structure: ["Establishing shot", "Introduce the subject", "Details and process", "People and their work", "Reflective closing shot"],
    look: "Natural light, steady observational camera, slow push-ins, informative calm pacing. Narration lines suit voice-over.",
    photoTip: "Add photos of the place, people and products involved.",
  },

  // ───────────── Cartoons ─────────────
  {
    key: "cartoon-3d-adventure",
    studio: "ANIMATION",
    name: "3D cartoon adventure",
    icon: "🧸",
    blurb: "A colourful 3D animated story, like a family animated film.",
    example: "A 3D cartoon about a brave little cat exploring space.",
    visualStyle: "CARTOON_3D",
    aspectRatio: "16:9",
    lengthSec: 45,
    genre: "Adventure",
    structure: ["Meet the hero in their world", "Something exciting happens", "The adventure", "A funny or touching moment", "Happy ending"],
    look: "Bright saturated colours, soft global illumination, expressive characters, playful camera moves, family-friendly.",
    photoTip: "Optional: add a photo or drawing of the character to turn into a cartoon.",
  },
  {
    key: "anime-short",
    studio: "ANIMATION",
    name: "Anime short",
    icon: "🌸",
    blurb: "Anime-style story with dramatic skies and emotion.",
    example: "An anime short of a girl chasing a paper plane over a seaside town.",
    visualStyle: "ANIME_INSPIRED",
    aspectRatio: "16:9",
    lengthSec: 30,
    structure: ["Atmospheric opening", "Character introduction", "Emotional build", "Climactic moment", "Lingering final frame"],
    look: "Anime style, detailed painted backgrounds, dramatic skies, wind and light effects, expressive eyes, cinematic framing.",
    photoTip: "Optional: add a photo to base the main character on.",
  },
  {
    key: "kids-story",
    studio: "ANIMATION",
    name: "Kids' bedtime story",
    icon: "🌙",
    blurb: "A gentle animated story for children.",
    example: "A bedtime story about a sleepy elephant who counts the stars.",
    visualStyle: "STORYBOOK",
    aspectRatio: "16:9",
    lengthSec: 45,
    genre: "Educational",
    structure: ["Cosy opening", "Meet the friendly character", "A small gentle adventure", "A kind lesson", "Sleepy happy ending"],
    look: "Soft pastel colours, rounded friendly shapes, slow gentle motion, calm pacing. Suitable for young children.",
    photoTip: "Optional: add your child's drawing to bring to life.",
  },

  // ───────────── Advertisements ─────────────
  {
    key: "product-ad",
    studio: "ADVERTISING",
    name: "Product commercial",
    icon: "🛍️",
    blurb: "Show off your product like a TV ad.",
    example: "A premium commercial for our handmade coconut soap.",
    visualStyle: "PHOTOREALISTIC",
    aspectRatio: "9:16",
    lengthSec: 20,
    structure: [
      "Hook: eye-catching opening in the first 2 seconds",
      "The product hero shot (from the product photo)",
      "Product in use / benefit shown",
      "Detail close-up (texture, quality)",
      "Logo end card (start from the logo photo, keep it exactly as it is)",
    ],
    look: "Studio-quality lighting, clean backgrounds, slow rotating or sliding product shots, macro detail, premium feel. Never change the product's shape, colours or label.",
    photoTip: "Add a clear product photo on a plain background, and your logo.",
  },
  {
    key: "hotel-ad",
    studio: "ADVERTISING",
    name: "Hotel / resort ad",
    icon: "🏨",
    blurb: "Bring your hotel photos to life.",
    example: "An inviting advertisement for our beachfront boutique hotel.",
    visualStyle: "PHOTOREALISTIC",
    aspectRatio: "16:9",
    lengthSec: 30,
    structure: [
      "Aerial or exterior arrival shot (from a hotel photo)",
      "Room or suite comes to life (from a room photo)",
      "Pool, beach or view",
      "Dining or experience moment",
      "Logo end card",
    ],
    look: "Bright airy light, slow elegant camera glides, inviting warm tones, luxury feel. Keep the real building and rooms recognisable — don't add features that don't exist.",
    photoTip: "Add photos of the outside, a room, the pool/view and your logo.",
  },
  {
    key: "social-reel",
    studio: "ADVERTISING",
    name: "Social media reel",
    icon: "📱",
    blurb: "A short vertical ad for Instagram, TikTok or Facebook.",
    example: "A fun Instagram reel for our new iced coffee.",
    visualStyle: "PHOTOREALISTIC",
    aspectRatio: "9:16",
    lengthSec: 15,
    structure: ["Hook in the first second", "Product or offer", "Reaction or benefit", "Logo end card"],
    look: "Punchy, energetic, quick cuts, bold colours, vertical framing with the subject centred.",
    photoTip: "Add a product photo and your logo.",
  },
  {
    key: "brand-story",
    studio: "ADVERTISING",
    name: "Brand story",
    icon: "🏢",
    blurb: "Who you are and why customers should choose you.",
    example: "A brand film for our family bakery, baking fresh bread every morning since 1985.",
    visualStyle: "PHOTOREALISTIC",
    aspectRatio: "16:9",
    lengthSec: 45,
    genre: "Business introduction",
    structure: ["The place / workshop", "The people behind it", "The craft or service", "Happy customers", "Logo end card with the brand promise as narration"],
    look: "Authentic, warm documentary style, natural light, close-ups of hands at work.",
    photoTip: "Add photos of your team (with consent), workplace, products and logo.",
  },
];

export function presetsFor(studio: StudioKey) {
  return PRESETS.filter((p) => p.studio === studio);
}

export function getPreset(key: string | null | undefined) {
  return PRESETS.find((p) => p.key === key) ?? null;
}

/** Extra Creative Director instructions for a preset. */
export function presetGuidance(p: Preset) {
  return [
    `Template: ${p.name}. Follow this scene structure (adapt the number of scenes to the length):`,
    ...p.structure.map((s, i) => `  ${i + 1}. ${s}`),
    `Look and feel for every scene: ${p.look}`,
  ].join("\n");
}
