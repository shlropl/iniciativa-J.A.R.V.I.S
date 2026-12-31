import { expect, it } from 'vitest';
import { calmWords, faceText, fingers, glide, handText, type Dot, type Mark } from './body';

// A flat hand: wrist at the origin, each finger a straight line up; a closed one folds back to the palm.
const hand = (up: boolean[]): Dot[] => {
  const p: Dot[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  p[1] = { x: -0.02, y: 0.02 }; p[2] = { x: -0.035, y: 0.04 }; p[3] = { x: -0.045, y: 0.06 }; p[4] = up[0] ? { x: -0.075, y: 0.08 } : { x: -0.005, y: 0.06 };
  for (let f = 0; f < 4; f++) {
    const x = -0.025 + f * 0.018, b = 5 + f * 4;
    p[b] = { x, y: 0.09 }; p[b + 1] = { x, y: 0.125 };
    p[b + 2] = { x, y: up[f + 1] ? 0.15 : 0.1 }; p[b + 3] = { x, y: up[f + 1] ? 0.17 : 0.07 };
  }
  return p;
};
it('counts the straight fingers and names the gesture', () => {
  expect(fingers(hand([true, true, true, true, true]))).toBe(5);
  expect(fingers(hand([false, true, true, false, false]))).toBe(2);
  expect(fingers(hand([false, false, false, false, false]))).toBe(0);
  expect(handText('direita', 'Victory', hand([false, true, true, false, false]))).toEqual(['Mão direita', 'paz e amor, 2 dedos']);
});
const face = (nose = 0.5, height = 0.55, tilt = 0): Dot[] => {
  const p: Dot[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  p[234] = { x: 0.3, y: 0.5 }; p[454] = { x: 0.7, y: 0.5 }; p[10] = { x: 0.5, y: 0.2 }; p[152] = { x: 0.5, y: 0.8 };
  p[1] = { x: 0.3 + nose * 0.4, y: 0.2 + height * 0.6 }; p[33] = { x: 0.4, y: 0.4 }; p[263] = { x: 0.6, y: 0.4 + tilt };
  return p;
};
it('says what the face does, from the person’s own side', () => {
  expect(faceText({}, face(), 1)).toEqual(['Expressão neutra', 'De frente']);
  expect(faceText({ mouthSmileLeft: 0.8, mouthSmileRight: 0.7, eyeBlinkLeft: 0.8, eyeBlinkRight: 0.2 }, face(0.8), 1)).toEqual(['Sorrindo, piscando o olho esquerdo', 'Rosto virado à esquerda']);
  expect(faceText({ eyeBlinkLeft: 0.8, eyeBlinkRight: 0.8 }, face(0.5, 0.55, 0.1), 1)).toEqual(['Olhos fechados', 'Cabeça inclinada']);
});
it('words wait a moment before changing, and the drawing glides', () => {
  const calm = calmWords(200);
  const m = (t: string, x = 0): Mark => ({ kind: 'hand', dots: [{ x, y: 0 }], lines: [], text: [t] });
  expect(calm([m('a')], 0)[0].text).toEqual(['a']);
  expect(calm([m('b')], 50)[0].text).toEqual(['a']);
  expect(calm([m('b')], 300)[0].text).toEqual(['b']);
  expect(glide([m('a')], [m('a', 0.2)], 0.5)[0].dots[0].x).toBeCloseTo(0.1);
});
