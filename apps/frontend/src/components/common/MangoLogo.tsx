// Ventra brand mark — uses the exact approved logo file directly (no hand-redrawn
// vector) so the app always shows the pixel-accurate icon, not an approximation.
// 256 px copy of ventra-logo.png: the original (2048 px, 1.4 MB) was decoded on every launch.
export function MangoLogo({ className = 'w-10 h-10' }: { className?: string }) {
  // data-nv-gorro: en diciembre el CSS (index.css, html.navidad) le pone el gorrito encima, sin JS.
  // El envoltorio no se apaga con el logo (opacity/grayscale van adentro), así el gorrito se ve igual.
  return (
    <span data-nv-gorro className="inline-flex shrink-0">
      <div className={`${className} rounded-[22%] overflow-hidden shrink-0`}>
        <img src="/ventra-logo-256.png" alt="Ventra" className="w-full h-full object-cover" />
      </div>
    </span>
  );
}

// Bare mango glyph, no background chip — for contexts where the logo needs to
// sit directly on the page (e.g. login screen) instead of as an app-icon tile.
export function MangoIcon({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <img src="/ventra-logo-256.png" alt="Ventra" className={`${className} shrink-0 rounded-[22%]`} />
  );
}
