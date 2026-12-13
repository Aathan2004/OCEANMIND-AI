/**
 * Page ambience. Ocean Dark: slow "marine snow" — the fine organic particles that
 * drift down through real deep water. Deep Navy and Light Scientific hide it (styles.css).
 * Disabled entirely when the user prefers reduced motion.
 */
const flakes = Array.from({ length: 26 }, (_, i) => ({
  left: `${(i * 37.7 + 3) % 100}%`,
  size: 1.5 + ((i * 7) % 4) * 0.6,
  duration: 38 + ((i * 11) % 30),
  delay: -((i * 5.3) % 40),
  opacity: 0.18 + ((i * 3) % 5) * 0.06,
}));

export function OceanBackground() {
  return (
    <div className="ocean-ambient pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      {flakes.map((f, i) => (
        <span
          key={i}
          className="marine-snow absolute top-0 rounded-full bg-white"
          style={{
            left: f.left,
            width: f.size,
            height: f.size,
            opacity: f.opacity,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
          }}
        />
      ))}
    </div>
  );
}
