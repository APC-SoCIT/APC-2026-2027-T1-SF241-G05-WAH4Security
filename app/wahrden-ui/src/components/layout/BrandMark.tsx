/**
 * WAHrden brand mark. PLACEHOLDER: a shield on the action colour, drawn by us because the official WAHrden mark was not
 * available. Replace the SVG with the real asset (like wahgyu-mark.png for WAHgyu). Corner radius is 25% of size.
 * Never recolour, stretch or redraw the real mark.
 */
export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <span className="wah-brandmark" style={{ width: size, height: size, borderRadius: size * 0.25 }} aria-hidden="true">
      <svg width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8 7.5 9.5 4.4-1.5 7.5-4.9 7.5-9.5V6z" />
        <path d="m9 12 2.2 2.2L15.5 10" />
      </svg>
    </span>
  );
}
