/** Ikon Golf: bendera di lubang + bola (gaya garis, ukuran/warna mengikuti ikon menu lain). */
export const GolfIcon = ({ size = 18 }: { size?: number }) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 18V3" /><path d="M9 3l8 3.5L9 10" /><ellipse cx="9" cy="19" rx="6" ry="2" /><circle cx="19" cy="17.5" r="1.4" />
  </svg>
