/** Procedural textures (SVG turbulence → data URIs). No image files, nothing fetched. */
const svg = (w: number, h: number, body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${body}</svg>`)}")`;
const noise = (id: string, freq: string, oct: number, seed: number, matrix: string) =>
  `<filter id='${id}' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='${oct}' seed='${seed}' stitchTiles='stitch'/><feColorMatrix values='${matrix}'/></filter><rect width='100%' height='100%' filter='url(#${id})'/>`;

/** Cork, top layer first: dark granules, light granules, large tonal blotches, base cork. */
export const CORK_LAYERS: { image: string; size: number }[] = [
  { image: svg(240, 240, noise('d', '.95', 2, 7, '0 0 0 0 .05  0 0 0 0 .025  0 0 0 0 .01  4.2 0 0 0 -2.45')), size: 240 },
  { image: svg(240, 240, noise('l', '1.05', 2, 19, '0 0 0 0 .82  0 0 0 0 .58  0 0 0 0 .34  4 0 0 0 -2.5')), size: 240 },
  { image: svg(720, 720, noise('b', '.007', 3, 5, '0 0 0 0 .04  0 0 0 0 .02  0 0 0 0 .01  1.1 0 0 0 -.46')), size: 720 },
  { image: svg(240, 240, noise('c', '.72', 3, 3, '.68 0 0 0 .07  .42 0 0 0 .025  .18 0 0 0 .004  0 0 0 0 1')), size: 240 },
];

const PAPER = svg(180, 180, noise('p', '.7 .05', 3, 2, '0 0 0 0 .5  0 0 0 0 .4  0 0 0 0 .26  .55 0 0 0 -.24') + noise('s', '2.4', 1, 9, '0 0 0 0 .3  0 0 0 0 .22  0 0 0 0 .12  3 0 0 0 -2.25'));
const GRAIN = svg(220, 220, noise('g', '.95', 3, 4, '0 0 0 .33 0  0 0 0 .33 0  0 0 0 .33 0  0 0 0 0 1'));

export function installTextures() {
  const r = document.documentElement.style;
  r.setProperty('--paper-tex', PAPER);
  r.setProperty('--grain', GRAIN);
}
