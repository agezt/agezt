// Who an agent is on the screen: one colour and one shape. Both come from the
// slug, so an agent looks the same on every page, in both themes and after a restart.

/** How many crew colours `index.css` defines (`--crew-1` … `--crew-8`). */
export const CREW_COLOURS = 8;
export const FACE_SHAPES = ["circle", "square", "hexagon", "drop", "arch"] as const;
export type FaceShape = (typeof FACE_SHAPES)[number];

function hash(slug: string): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) h = Math.imul(h ^ slug.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** The class that sets `--crew` to this agent's colour. */
export function crewClass(slug: string): string {
  return `crew-${(hash(slug) % CREW_COLOURS) + 1}`;
}

export function faceShape(slug: string): FaceShape {
  return FACE_SHAPES[Math.floor(hash(slug) / CREW_COLOURS) % FACE_SHAPES.length];
}

/** What a face shows. Asking is the one that looks at you. */
export type FaceMood = "idle" | "working" | "asking" | "asleep" | "trouble";
