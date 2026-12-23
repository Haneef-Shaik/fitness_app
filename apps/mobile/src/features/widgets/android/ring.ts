/** The protein ring as an SVG string: a track, and an arc for the share reached from twelve o'clock. */
export function ringSvg(size: number, ratio: number | null, track: string, fill: string): string {
  const stroke = Math.round(size * 0.13);
  const radius = (size - stroke) / 2;
  const centre = size / 2;
  const circumference = 2 * Math.PI * radius;
  const share = ratio === null ? 0 : Math.max(0, Math.min(1, ratio));
  const circle = (colour: string, extra = '') =>
    `<circle cx="${centre}" cy="${centre}" r="${radius}" fill="none" stroke="${colour}" stroke-width="${stroke}"${extra}/>`;
  const arc =
    share === 0
      ? ''
      : circle(
          fill,
          ` stroke-linecap="round" stroke-dasharray="${circumference * share} ${circumference}" transform="rotate(-90 ${centre} ${centre})"`,
        );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${circle(track)}${arc}</svg>`;
}
