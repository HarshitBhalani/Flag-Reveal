/** Wordmark: a flag on a pole with a "peek hole" + chunky outlined title. */
export function Logo({ small }: { small?: boolean }) {
  return (
    <div className={`logo ${small ? 'small' : ''}`}>
      <svg className="logo-mark" viewBox="0 0 64 64" aria-hidden>
        <rect x="9" y="6" width="6" height="54" rx="3" fill="#e9d8a6" stroke="#1d1838" strokeWidth="3.5" />
        <circle cx="12" cy="6" r="5" fill="#ffd43b" stroke="#1d1838" strokeWidth="3.5" />
        <path d="M15 12 H56 L49 24 L56 36 H15 Z" fill="#2a2450" stroke="#1d1838" strokeWidth="3.5" strokeLinejoin="round" />
        <clipPath id="peek">
          <circle cx="33" cy="24" r="9" />
        </clipPath>
        {/* the peek hole shows the Indian tricolour: saffron / white with Ashoka Chakra / green */}
        <g clipPath="url(#peek)">
          <rect x="15" y="12" width="41" height="9" fill="#ff9933" />
          <rect x="15" y="21" width="41" height="6" fill="#ffffff" />
          <rect x="15" y="27" width="41" height="9" fill="#138808" />
          <circle cx="33" cy="24" r="2.4" fill="none" stroke="#000080" strokeWidth="0.9" />
          <circle cx="33" cy="24" r="0.7" fill="#000080" />
        </g>
        <circle cx="33" cy="24" r="9" fill="none" stroke="#ffd43b" strokeWidth="3" strokeDasharray="4 3" />
      </svg>
      <div className="logo-text">
        <span>Flag</span>
        <span className="alt">Reveal</span>
      </div>
    </div>
  );
}
