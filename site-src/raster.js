// Stands in for the app's raster.js on the website. A drawing here is a function that paints itself, so it stays sharp at any size.
import { mkCanvas } from '../renderer/js/util.js';
const cells = new WeakMap();
const paint = (o, m, w, h) => { const c = mkCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(...m); o.paint(g); return c; };
export const limits = (w, h) => ({ x: 0, y: 0, x2: w, y2: h });
export function rasterObj(o, w, h) { let r = cells.get(o); if (!r) cells.set(o, r = { c: paint(o, [1, 0, 0, 1, -o.x, -o.y], o.w, o.h), x: o.x, y: o.y, w: o.w, h: o.h }); return r; }
export const cell = (objs, w, h) => rasterObj(objs[0], w, h);
export const crispCell = (objs, m, w, h) => ({ c: paint(objs[0], m, w, h), x: 0, y: 0, w: Math.ceil(w), h: Math.ceil(h) });
