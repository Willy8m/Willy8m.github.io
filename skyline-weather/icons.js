// Small hand-drawn-ish SVG weather icons. Colors come from CSS custom properties.
const sun = `<circle cx="24" cy="24" r="8" fill="var(--ic-sun)"/><g stroke="var(--ic-sun)" stroke-width="3" stroke-linecap="round"><path d="M24 6v4M24 38v4M6 24h4M38 24h4M11.3 11.3l2.8 2.8M33.9 33.9l2.8 2.8M11.3 36.7l2.8-2.8M33.9 14.1l2.8-2.8"/></g>`;
const moon = `<path d="M30 8a14 14 0 1 0 10 22A12 12 0 0 1 30 8z" fill="var(--ic-moon)"/>`;
const cloudShape = (dy = 0, fill = 'var(--ic-cloud)') =>
  `<path transform="translate(0 ${dy})" d="M14 36h20a8 8 0 0 0 0-16 11 11 0 0 0-21-2 7 7 0 0 0 1 18z" fill="${fill}"/>`;
const drops = (n, color = 'var(--ic-rain)') => {
  const xs = n === 2 ? [18, 28] : [14, 22, 30];
  return xs.map((x) => `<path d="M${x} 40l-2 5" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`).join('');
};
const flakes = `<g fill="var(--ic-snow)"><circle cx="15" cy="42" r="2"/><circle cx="23" cy="45" r="2"/><circle cx="31" cy="42" r="2"/></g>`;
const bolt = `<path d="M25 33l-5 8h5l-3 7 9-10h-5l3-5z" fill="var(--ic-sun)"/>`;
const fog = `<g stroke="var(--ic-cloud)" stroke-width="3" stroke-linecap="round"><path d="M8 18h28M12 25h30M8 32h28M14 39h22"/></g>`;

export function iconSvg(kind, isDay = 1, size = 48) {
  const celestial = isDay ? sun : moon;
  let body;
  switch (kind) {
    case 'clear': body = celestial; break;
    case 'partly':
      body = `<g transform="translate(6 -6) scale(.8)">${celestial}</g>${cloudShape(4)}`; break;
    case 'cloud': body = cloudShape(); break;
    case 'fog': body = fog; break;
    case 'drizzle': body = cloudShape(-4) + drops(2); break;
    case 'rain': body = cloudShape(-4) + drops(3); break;
    case 'snow': body = cloudShape(-4) + flakes; break;
    case 'storm': body = cloudShape(-6, 'var(--ic-storm)') + bolt; break;
    default: body = cloudShape();
  }
  return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true" focusable="false">${body}</svg>`;
}
