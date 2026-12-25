// A face: how an agent looks everywhere in the console.
//
// The shape and the colour say WHO it is and never change; the eyes and the mouth say
// what it is doing. Nothing else in the console is drawn this way, so a face always
// means an agent. Beside a name it is decoration and hidden from assistive technology;
// give it a `label` where it stands alone.
import { cn } from "@/app/utils";
import { crewClass, faceShape, type FaceMood, type FaceShape } from "@/lib/agent";

const BODY: Record<FaceShape, React.ReactNode> = {
  circle: <circle cx="50" cy="50" r="46" />,
  square: <rect x="6" y="6" width="88" height="88" rx="24" />,
  hexagon: (
    <path d="M44 6.5a12 12 0 0 1 12 0l28 16a12 12 0 0 1 6 10.4v34.2a12 12 0 0 1-6 10.4l-28 16a12 12 0 0 1-12 0l-28-16a12 12 0 0 1-6-10.4v-34.2a12 12 0 0 1 6-10.4z" />
  ),
  drop: <path d="M50 4h34a12 12 0 0 1 12 12v34a46 46 0 1 1-46-46z" />,
  arch: <path d="M50 5a43 43 0 0 1 43 43v35a12 12 0 0 1-12 12H19A12 12 0 0 1 7 83V48A43 43 0 0 1 50 5z" />,
};

const stroke = { fill: "none", stroke: "var(--crew-ink)", strokeWidth: 6.5, strokeLinecap: "round" as const };

function Features({ mood }: { mood: FaceMood }) {
  const ink = "var(--crew-ink)";
  switch (mood) {
    case "asleep":
      return (
        <>
          <path d="M27 48q8 8 16 0M57 48q8 8 16 0" {...stroke} />
          <circle cx="50" cy="69" r="4.5" fill={ink} />
        </>
      );
    case "working":
      return (
        <>
          <g className="face-eyes-work">
            <circle cx="36" cy="46" r="7" fill={ink} />
            <circle cx="64" cy="46" r="7" fill={ink} />
          </g>
          <path d="M41 68h18" {...stroke} />
        </>
      );
    case "asking":
      return (
        <>
          <circle cx="35" cy="45" r="12" fill={ink} />
          <circle cx="65" cy="45" r="12" fill={ink} />
          <circle cx="37" cy="42" r="5" fill="var(--crew)" />
          <circle cx="67" cy="42" r="5" fill="var(--crew)" />
          <ellipse cx="50" cy="71" rx="6" ry="5" fill={ink} />
        </>
      );
    case "trouble":
      return (
        <>
          <circle cx="36" cy="48" r="6.5" fill={ink} />
          <circle cx="64" cy="48" r="6.5" fill={ink} />
          <path d="M37 73q13-11 26 0" {...stroke} />
        </>
      );
    default:
      return (
        <>
          <circle cx="36" cy="46" r="6.5" fill={ink} />
          <circle cx="64" cy="46" r="6.5" fill={ink} />
          <path d="M36 64q14 13 28 0" {...stroke} />
        </>
      );
  }
}

export function Face({
  slug,
  mood = "idle",
  size = 32,
  label,
  shape,
  muted = false,
  className,
}: {
  slug: string;
  mood?: FaceMood;
  size?: number;
  /** Names the face for assistive technology, where no name stands beside it. */
  label?: string;
  shape?: FaceShape;
  /** Drawn without its own colour: nobody in particular, or a retired agent. */
  muted?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      data-mood={mood}
      className={cn("shrink-0", crewClass(slug), className)}
      style={muted ? ({ "--crew": "var(--line-control)" } as React.CSSProperties) : undefined}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <g className={mood === "asleep" ? "face-asleep" : undefined}>
        <g fill="var(--crew)">{BODY[shape ?? faceShape(slug)]}</g>
        <Features mood={mood} />
      </g>
    </svg>
  );
}
