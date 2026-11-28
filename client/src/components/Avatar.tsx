import { parseAvatar, type AvatarConfig } from '@flag/shared';

/*
 * Original "map blob" characters: a round body + eyes + mouth + headgear.
 * Everything is drawn in a 100×100 box with the same ink outline as the UI.
 */

const INK = '#1d1838';
const SW = 4; // outline width

export const AVATAR_COLORS = [
  '#ff6b6b', '#ff9f43', '#ffd43b', '#8ce99a', '#38d9a9', '#4dabf7',
  '#748ffc', '#b197fc', '#f783ac', '#c0eb75', '#e8a87c', '#dee2e6',
];

const line = { fill: 'none', stroke: INK, strokeWidth: SW, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const ink = { fill: INK };

const EYES: React.ReactNode[] = [
  // 0 dots
  <g key="e0">
    <circle cx="39" cy="52" r="4.5" {...ink} />
    <circle cx="61" cy="52" r="4.5" {...ink} />
  </g>,
  // 1 big eyes
  <g key="e1">
    <circle cx="38" cy="50" r="8.5" fill="#fff" stroke={INK} strokeWidth={3} />
    <circle cx="62" cy="50" r="8.5" fill="#fff" stroke={INK} strokeWidth={3} />
    <circle cx="40" cy="51" r="3.8" {...ink} />
    <circle cx="64" cy="51" r="3.8" {...ink} />
  </g>,
  // 2 happy arcs
  <g key="e2">
    <path d="M32 53 Q38 45 44 53" {...line} />
    <path d="M56 53 Q62 45 68 53" {...line} />
  </g>,
  // 3 sleepy
  <g key="e3">
    <path d="M32 50 Q38 56 44 50" {...line} />
    <path d="M56 50 Q62 56 68 50" {...line} />
  </g>,
  // 4 surprised
  <g key="e4">
    <circle cx="38" cy="50" r="9" fill="#fff" stroke={INK} strokeWidth={3} />
    <circle cx="62" cy="50" r="9" fill="#fff" stroke={INK} strokeWidth={3} />
    <circle cx="38" cy="50" r="2.2" {...ink} />
    <circle cx="62" cy="50" r="2.2" {...ink} />
  </g>,
  // 5 wink
  <g key="e5">
    <circle cx="39" cy="51" r="4.5" {...ink} />
    <path d="M55 52 Q61 46 67 52" {...line} />
  </g>,
  // 6 determined
  <g key="e6">
    <path d="M30 42 L45 46" {...line} />
    <path d="M70 42 L55 46" {...line} />
    <circle cx="39" cy="53" r="4" {...ink} />
    <circle cx="61" cy="53" r="4" {...ink} />
  </g>,
  // 7 shades
  <g key="e7">
    <path d="M27 46 H73" {...line} strokeWidth={3} />
    <rect x="28" y="45" width="19" height="12" rx="5" {...ink} />
    <rect x="53" y="45" width="19" height="12" rx="5" {...ink} />
    <path d="M32 48 L37 48" stroke="#fff" strokeWidth={2} strokeLinecap="round" opacity={0.7} />
  </g>,
];

const MOUTHS: React.ReactNode[] = [
  <path key="m0" d="M41 67 Q50 76 59 67" {...line} />,
  <path key="m1" d="M38 65 H62 Q60 79 50 79 Q40 79 38 65 Z" fill="#fff" stroke={INK} strokeWidth={3.5} strokeLinejoin="round" />,
  <ellipse key="m2" cx="50" cy="71" rx="5" ry="6" {...ink} />,
  <path key="m3" d="M42 70 H58" {...line} />,
  <g key="m4">
    <path d="M40 66 Q50 76 60 66" {...line} />
    <path d="M46 71 Q46 79 50.5 79 Q55 79 55 71" fill="#ff8fab" stroke={INK} strokeWidth={3} />
  </g>,
  <path key="m5" d="M42 71 Q53 73 60 64" {...line} />,
  <path key="m6" d="M37 70 Q41.5 65 46 70 Q50.5 75 55 70 Q59.5 65 64 70" {...line} />,
  <path key="m7" d="M40 66 Q45 72 50 66 Q55 72 60 66" {...line} />,
];

const HATS: React.ReactNode[] = [
  null,
  // 1 explorer helmet
  <g key="h1">
    <path d="M27 31 Q50 -2 73 31 Z" fill="#d9b779" stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
    <rect x="29" y="24" width="42" height="6" fill="#8a6a3a" />
    <ellipse cx="50" cy="31" rx="31" ry="5.5" fill="#d9b779" stroke={INK} strokeWidth={SW} />
  </g>,
  // 2 beanie
  <g key="h2">
    <path d="M25 33 Q27 9 50 9 Q73 9 75 33 Z" fill="#ff6b6b" stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
    <rect x="22" y="27" width="56" height="10" rx="5" fill="#fff" stroke={INK} strokeWidth={SW} />
    <circle cx="50" cy="8" r="6" fill="#fff" stroke={INK} strokeWidth={SW} />
  </g>,
  // 3 cap
  <g key="h3">
    <path d="M27 32 Q28 10 50 10 Q72 10 73 32 Z" fill="#4dabf7" stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
    <path d="M68 31 Q88 28 93 35 L68 36 Z" fill="#4dabf7" stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
    <circle cx="50" cy="11" r="3" {...ink} />
  </g>,
  // 4 party cone
  <g key="h4">
    <path d="M50 1 L36 29 H64 Z" fill="#b197fc" stroke={INK} strokeWidth={SW} strokeLinejoin="round" />
    <path d="M43 15 L57 15 M39.5 22 L60.5 22" stroke="#ffd43b" strokeWidth={3.5} />
    <circle cx="50" cy="2" r="4.5" fill="#ffd43b" stroke={INK} strokeWidth={3} />
  </g>,
  // 5 flag antenna — on theme
  <g key="h5">
    <path d="M50 24 V3" {...line} />
    <path d="M50 4 L71 10 L50 16 Z" fill="#ff6b6b" stroke={INK} strokeWidth={3} strokeLinejoin="round" />
  </g>,
  // 6 top hat
  <g key="h6">
    <rect x="34" y="2" width="32" height="25" rx="2" {...ink} />
    <rect x="34" y="18" width="32" height="5" fill="#ff6b6b" />
    <rect x="23" y="24" width="54" height="7" rx="3.5" {...ink} />
  </g>,
  // 7 headphones
  <g key="h7">
    <path d="M17 55 Q17 13 50 13 Q83 13 83 55" fill="none" stroke={INK} strokeWidth={6} strokeLinecap="round" />
    <rect x="10" y="45" width="14" height="22" rx="6" fill="#ffd43b" stroke={INK} strokeWidth={SW} />
    <rect x="76" y="45" width="14" height="22" rx="6" fill="#ffd43b" stroke={INK} strokeWidth={SW} />
  </g>,
];

/** Only plain ISO alpha-2 codes are ever turned into an image URL. */
export const isFlagCode = (c: string | undefined | null): c is string => !!c && /^[a-z]{2}$/.test(c);

export function Avatar({
  code,
  config,
  size = 48,
  className,
  title,
  country,
}: {
  code?: string;
  config?: AvatarConfig;
  size?: number;
  className?: string;
  title?: string;
  /** player's country: a small flag badge pinned to the top-right of the head */
  country?: string | null;
}) {
  const cfg = config ?? (code ? parseAvatar(code) : null) ?? { color: 0, eyes: 0, mouth: 0, hat: 0 };
  const fill = AVATAR_COLORS[cfg.color] ?? AVATAR_COLORS[0];
  const svg = (
    <svg
      className={`avatar-svg ${className ?? ''}`}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {/* body: slightly squashed blob with a shine */}
      <path
        d="M50 22 C74 22 86 38 86 58 C86 78 70 90 50 90 C30 90 14 78 14 58 C14 38 26 22 50 22 Z"
        fill={fill}
        stroke={INK}
        strokeWidth={SW}
      />
      <path d="M26 50 Q28 36 40 30" fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" opacity={0.55} />
      <ellipse cx="29" cy="64" rx="5" ry="3" fill="#ff8fab" opacity={0.45} />
      <ellipse cx="71" cy="64" rx="5" ry="3" fill="#ff8fab" opacity={0.45} />
      {EYES[cfg.eyes]}
      {MOUTHS[cfg.mouth]}
      {HATS[cfg.hat]}
    </svg>
  );
  if (!isFlagCode(country)) return svg;
  const badgeW = Math.round(size * 0.46);
  return (
    <span className="avatar-wrap" style={{ width: size, height: size }}>
      {svg}
      <img
        className="avatar-flag"
        src={`/flags/${country}.svg`}
        alt=""
        draggable={false}
        loading="lazy"
        style={{ width: badgeW, height: Math.round(badgeW * 0.75), borderWidth: Math.max(1.5, size / 34) }}
      />
    </span>
  );
}
