type Props = {
  abbreviation: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  shape?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const sizeMap = {
  sm: { box: 36, font: 11, stroke: 1 },
  md: { box: 56, font: 16, stroke: 1.4 },
  lg: { box: 88, font: 24, stroke: 1.8 },
};

function shapePath(shape: string | undefined, s: number): string {
  const pad = s * 0.12;
  const w = s - pad * 2;
  const h = s - pad * 2;
  const x = pad;
  const y = pad;
  switch (shape) {
    case "circle": {
      const r = w / 2;
      const cx = x + r;
      const cy = y + r;
      return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;
    }
    case "diamond":
      return `M ${x + w / 2} ${y} L ${x + w} ${y + h / 2} L ${x + w / 2} ${y + h} L ${x} ${y + h / 2} Z`;
    case "hexagon": {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const r = w / 2;
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 180) * (60 * i - 90);
        return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
      });
      return `M ${pts.join(" L ")} Z`;
    }
    case "crest":
      return `M ${x + w * 0.1} ${y} L ${x + w * 0.9} ${y} L ${x + w * 0.9} ${y + h * 0.62} L ${x + w / 2} ${y + h} L ${x + w * 0.1} ${y + h * 0.62} Z`;
    case "shield":
    default:
      return `M ${x + w * 0.12} ${y} L ${x + w * 0.88} ${y} L ${x + w * 0.88} ${y + h * 0.58} Q ${x + w * 0.88} ${y + h * 0.82} ${x + w / 2} ${y + h} Q ${x + w * 0.12} ${y + h * 0.82} ${x + w * 0.12} ${y + h * 0.58} Z`;
  }
}

export default function ClubBadge({
  abbreviation,
  primaryColor,
  secondaryColor,
  accentColor,
  shape = "shield",
  size = "md",
  className = "",
}: Props) {
  const s = sizeMap[size];
  const path = shapePath(shape, s.box);
  const innerScale = 0.78;
  const pad = s.box * 0.12;
  const w = s.box - pad * 2;
  const h = s.box - pad * 2;
  const ix = pad + (w * (1 - innerScale)) / 2;
  const iy = pad + (h * (1 - innerScale)) / 2;
  const innerPath = shapePath(shape, s.box * innerScale);
  // Re-center inner path by translating
  const tx = s.box * (1 - innerScale) / 2;
  const ty = s.box * (1 - innerScale) / 2;

  return (
    <svg
      width={s.box}
      height={s.box}
      viewBox={`0 0 ${s.box} ${s.box}`}
      className={className}
      aria-label={`${abbreviation} badge`}
      role="img"
    >
      <defs>
        <clipPath id={`clip-${abbreviation}-${size}-${shape}`}>
          <path d={path} />
        </clipPath>
      </defs>
      <path d={path} fill={primaryColor} stroke={accentColor} strokeWidth={s.stroke} />
      <g clipPath={`url(#clip-${abbreviation}-${size}-${shape})`}>
        <path d={`M ${s.box * 0.1} ${s.box * 0.55} L ${s.box * 0.9} ${s.box * 0.25} L ${s.box * 0.9} ${s.box * 0.45} L ${s.box * 0.1} ${s.box * 0.75} Z`} fill={secondaryColor} opacity="0.18" />
        <path d={`M ${s.box * 0.1} ${s.box * 0.72} L ${s.box * 0.9} ${s.box * 0.42} L ${s.box * 0.9} ${s.box * 0.58} L ${s.box * 0.1} ${s.box * 0.88} Z`} fill={secondaryColor} opacity="0.12" />
      </g>
      <g transform={`translate(${tx}, ${ty})`}>
        <path d={innerPath} fill="none" stroke={secondaryColor} strokeWidth={Math.max(0.8, s.stroke * 0.6)} opacity="0.45" />
      </g>
      <text
        x="50%"
        y="52%"
        dominantBaseline="middle"
        textAnchor="middle"
        fill={secondaryColor}
        fontSize={s.font}
        fontWeight="800"
        style={{ fontFamily: "var(--font-display), Impact, sans-serif", letterSpacing: "0.04em" }}
      >
        {abbreviation.slice(0, 3).toUpperCase()}
      </text>
    </svg>
  );
}
