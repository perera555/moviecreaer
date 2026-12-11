/**
 * Studio ↔ visual-style rules. Shared by server validation and the client form, so the UI
 * only offers styles the server will accept. Pure data: safe to import from client components.
 */

export const STUDIOS = ["LIVE_ACTION", "ANIMATION", "ADVERTISING"] as const;
export type StudioKey = (typeof STUDIOS)[number];

export const VISUAL_STYLES = [
  "PHOTOREALISTIC",
  "CARTOON_2D",
  "CARTOON_3D",
  "ANIME_INSPIRED",
  "STORYBOOK",
  "COMIC_BOOK",
  "MOTION_GRAPHICS",
  "WHITEBOARD",
  "EXPLAINER",
  "MIXED",
] as const;
export type VisualStyleKey = (typeof VISUAL_STYLES)[number];

// 3D animation first: it's the default style for new animation projects (owner preference).
const ANIMATED: VisualStyleKey[] = [
  "CARTOON_3D",
  "CARTOON_2D",
  "ANIME_INSPIRED",
  "STORYBOOK",
  "COMIC_BOOK",
  "MOTION_GRAPHICS",
  "WHITEBOARD",
  "EXPLAINER",
];

/** MIXED is listed for every studio but always needs an explicit customer request. */
export const STUDIO_STYLES: Record<StudioKey, VisualStyleKey[]> = {
  LIVE_ACTION: ["PHOTOREALISTIC", "MIXED"],
  ANIMATION: [...ANIMATED, "MIXED"],
  ADVERTISING: ["PHOTOREALISTIC", ...ANIMATED, "MIXED"],
};

export const STUDIO_INFO: Record<StudioKey, { name: string; short: string; accent: string; desc: string }> = {
  LIVE_ACTION: {
    name: "Live-Action Movie Studio",
    short: "Movies",
    accent: "var(--live)",
    desc: "Photorealistic AI-generated films with realistic people, places and camera work.",
  },
  ANIMATION: {
    name: "Cartoon & Animation Studio",
    short: "Animations",
    accent: "var(--anim)",
    desc: "2D and 3D cartoons, anime-inspired, storybook, motion graphics and explainers.",
  },
  ADVERTISING: {
    name: "Advertisement Studio",
    short: "Advertisements",
    accent: "var(--ads)",
    desc: "Product, brand and business ads in a live-action, animated or mixed style.",
  },
};

export const STYLE_LABELS: Record<VisualStyleKey, string> = {
  PHOTOREALISTIC: "Photorealistic live-action",
  CARTOON_2D: "2D cartoon",
  CARTOON_3D: "3D animated cartoon",
  ANIME_INSPIRED: "Anime-inspired",
  STORYBOOK: "Storybook illustration",
  COMIC_BOOK: "Comic-book",
  MOTION_GRAPHICS: "Motion graphics",
  WHITEBOARD: "Whiteboard animation",
  EXPLAINER: "Explainer animation",
  MIXED: "Mixed live-action + animation",
};

export const GENRES: Record<StudioKey, string[]> = {
  LIVE_ACTION: [
    "Action", "Adventure", "Romance", "Drama", "Thriller", "Mystery", "Documentary", "Family", "Business",
    "Travel", "Historical", "Science fiction", "Crime drama", "Educational", "Inspirational",
  ],
  ANIMATION: ["Children's", "Comedy", "Educational", "Adventure", "Family", "Fantasy", "Explainer", "Logo / intro", "Product"],
  ADVERTISING: [
    "Corporate", "Product", "Hotel", "Restaurant", "Travel & tourism", "Jewellery", "Fashion", "Automobile",
    "Real estate", "Social media", "Promotional campaign", "Business introduction", "Event",
  ],
};

export const ASPECT_RATIOS = ["16:9", "9:16", "1:1", "4:5"] as const;

export function isStyleAllowed(studio: StudioKey, style: VisualStyleKey): boolean {
  return STUDIO_STYLES[studio].includes(style);
}
