import { expect, it } from 'vitest';
import { brightness, cardinal, glide, metal, readField, type Reading } from './radar';

it('reads the phone’s numbers, nulls kept', () => {
  expect(readField('{"uT":48.2,"deg":270,"tilt":3,"bx":0.01,"by":-0.02,"lux":140}')).toEqual({ uT: 48.2, deg: 270, tilt: 3, bx: 0.01, by: -0.02, lux: 140 });
  expect(readField('{"uT":60,"deg":null,"tilt":0,"bx":0,"by":0,"lux":null}').deg).toBeNull();
  expect(() => readField('{"uT":"x","deg":0,"tilt":0,"bx":0,"by":0,"lux":0}')).toThrow();
});

it('names the compass point and the field', () => {
  expect(cardinal(0)).toBe('N');
  expect(cardinal(90)).toBe('L');
  expect(cardinal(315)).toBe('NO');
  expect(cardinal(359)).toBe('N');
  expect(metal(45).label).toBe('Campo normal da Terra');
  expect(metal(100)).toEqual({ label: 'Algo de metal por perto', part: 0.5 });
  expect(metal(400).part).toBe(1);
  expect(brightness(null)).toBe('sem sensor de luz');
  expect(brightness(5)).toBe('escuro');
});

it('glides the short way around north', () => {
  const at = (deg: number): Reading => ({ uT: 0, deg, tilt: 0, bx: 0, by: 0, lux: 0 });
  expect(glide(at(350), at(10), 0.5).deg).toBeCloseTo(0); // 350 -> 10 passes through 0, not back through 180
  expect(glide(at(10), at(350), 0.5).deg).toBeCloseTo(0);
  expect(glide({ ...at(0), uT: 0 }, { ...at(0), uT: 100 }, 0.25).uT).toBeCloseTo(25);
});
