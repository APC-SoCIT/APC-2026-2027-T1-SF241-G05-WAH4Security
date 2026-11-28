/**
 * WAH4Security logo (the capped mascot, supplied by the team). Shown on the action-colour tile with a corner radius of
 * 25% of the size. Never recolour, stretch or redraw it. The full-size original is in docs/branding/.
 */
export function BrandMark({ size = 40 }: { size?: number }) {
  // Corner radius is 25% of the size. Set on the image as well as the tile so the corners stay round in every browser.
  const radius = Math.round(size * 0.25);
  return (
    <span className="wah-brandmark" style={{ width: size, height: size, borderRadius: radius }} aria-hidden="true">
      <img src="/logo.png" width={size} height={size} alt="" style={{ display: 'block', width: '100%', height: '100%', borderRadius: radius }} />
    </span>
  );
}
