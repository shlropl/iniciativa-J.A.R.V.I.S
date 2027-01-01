/** O Radar lê os sensores livres do celular (Field.kt): campo magnético, inclinação e luz. Nada sai do aparelho. */

export type Reading = { uT: number; deg: number | null; tilt: number; bx: number; by: number; lux: number | null };

/** The reading the phone sent, as numbers. Throws if it is not the shape we send. */
export function readField(detail: string): Reading {
  const r = JSON.parse(detail) as Record<string, unknown>;
  const num = (v: unknown): number => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('leitura inválida');
    return v;
  };
  const orNull = (v: unknown): number | null => (v === null ? null : num(v));
  return { uT: num(r.uT), deg: orNull(r.deg), tilt: num(r.tilt), bx: num(r.bx), by: num(r.by), lux: orNull(r.lux) };
}

const POINTS = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
/** The compass point a heading falls in: 0 is north, 90 is east (Leste). */
export const cardinal = (deg: number): string => POINTS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];

/** What the magnetic strength means, and how full a 0..1 bar should be. Earth alone is about 25–65 µT. */
export function metal(uT: number): { label: string; part: number } {
  const part = Math.min(1, uT / 200);
  if (uT < 70) return { label: 'Campo normal da Terra', part };
  if (uT < 150) return { label: 'Algo de metal por perto', part };
  return { label: 'Ímã ou muito metal', part };
}

/** Light in words, from lux. Null when the phone has no light sensor. */
export function brightness(lux: number | null): string {
  if (lux === null) return 'sem sensor de luz';
  if (lux < 10) return 'escuro';
  if (lux < 200) return 'ambiente';
  if (lux < 1000) return 'bem iluminado';
  return 'sol forte';
}

/** Each reading moves part of the way to the next, so needles and bars glide. */
export function glide(old: Reading, now: Reading, part = 0.25): Reading {
  const mix = (a: number, b: number) => a + (b - a) * part;
  // North wraps at 360: take the short way round.
  let deg = now.deg;
  if (old.deg !== null && now.deg !== null) {
    let d = now.deg - old.deg;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    deg = (old.deg + d * part + 360) % 360;
  }
  return { uT: mix(old.uT, now.uT), deg, tilt: mix(old.tilt, now.tilt), bx: mix(old.bx, now.bx), by: mix(old.by, now.by), lux: now.lux };
}
