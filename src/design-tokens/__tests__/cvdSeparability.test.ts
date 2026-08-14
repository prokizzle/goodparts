import { Colors, ColorsDark, makeRoles, type RoleKey, type ThemeColors } from '../colors';

// ---------------------------------------------------------------------------
// GOO-445 guard: the five IFS role colours must stay separable under the
// common colour-vision deficiencies. Two pairs were confusable under
// protanopia/tritanopia in light, and the dark set was worse — manager vs
// unknown measured 2.6 dE00 at NORMAL vision. CVD preserves lightness, so the
// fix rides an L* ladder; this guard pins every pair at >= 10 CIEDE2000 under
// Machado severity-1.0 protanopia, deuteranopia and tritanopia, in both
// palettes. Simulation and dE00 are implemented here (like the contrast and
// L* helpers in colors.test.ts) so the gate cannot drift with a library.
// Glyph + label redundancy (partRoleGlyph / role labels) stays regardless —
// colour is never the sole carrier (AC 2).
// ---------------------------------------------------------------------------

// Machado, Oliveira & Fernandes (2009), severity 1.0, applied in linear sRGB.
const MACHADO: Record<string, number[][]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

function channels(hexColor: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hexColor.slice(i, i + 2), 16)) as [number, number, number];
}
const srgbToLinear = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const linearToSrgb = (c: number): number => {
  const v = Math.max(0, Math.min(1, c));
  return (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255;
};

function simulate(rgb: [number, number, number], kind: string): [number, number, number] {
  const lin = rgb.map(srgbToLinear);
  const m = MACHADO[kind];
  return m.map((row) => linearToSrgb(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2])) as [
    number,
    number,
    number,
  ];
}

function rgbToLab(rgb: [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb.map(srgbToLinear);
  let x = 0.4124 * r + 0.3576 * g + 0.1805 * b;
  let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  let z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  [x, y, z] = [x / 0.95047, y, z / 1.08883];
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIEDE2000 — the perceptual pair distance the >= 10 floor is stated in. */
function deltaE2000(lab1: [number, number, number], lab2: [number, number, number]): number {
  const [l1, a1, b1] = lab1;
  const [l2, a2, b2] = lab2;
  const c1 = Math.hypot(a1, b1);
  const c2 = Math.hypot(a2, b2);
  const cBar = (c1 + c2) / 2;
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)));
  const ap1 = a1 * (1 + g);
  const ap2 = a2 * (1 + g);
  const cp1 = Math.hypot(ap1, b1);
  const cp2 = Math.hypot(ap2, b2);
  const h1 = (Math.atan2(b1, ap1) * 180) / Math.PI + (Math.atan2(b1, ap1) < 0 ? 360 : 0);
  const h2 = (Math.atan2(b2, ap2) * 180) / Math.PI + (Math.atan2(b2, ap2) < 0 ? 360 : 0);
  const dL = l2 - l1;
  const dC = cp2 - cp1;
  let dh = h2 - h1;
  if (Math.abs(dh) > 180) dh -= Math.sign(dh) * 360;
  const dH = 2 * Math.sqrt(cp1 * cp2) * Math.sin((dh / 2) * (Math.PI / 180));
  const lBar = (l1 + l2) / 2;
  const cpBar = (cp1 + cp2) / 2;
  let hBar = (h1 + h2) / 2;
  if (Math.abs(h1 - h2) > 180) hBar = (hBar + 180) % 360;
  const t =
    1 -
    0.17 * Math.cos(((hBar - 30) * Math.PI) / 180) +
    0.24 * Math.cos((2 * hBar * Math.PI) / 180) +
    0.32 * Math.cos(((3 * hBar + 6) * Math.PI) / 180) -
    0.2 * Math.cos(((4 * hBar - 63) * Math.PI) / 180);
  const sl = 1 + (0.015 * (lBar - 50) ** 2) / Math.sqrt(20 + (lBar - 50) ** 2);
  const sc = 1 + 0.045 * cpBar;
  const sh = 1 + 0.015 * cpBar * t;
  const dTheta = 30 * Math.exp(-(((hBar - 275) / 25) ** 2));
  const rc = 2 * Math.sqrt(cpBar ** 7 / (cpBar ** 7 + 25 ** 7));
  const rt = -rc * Math.sin((2 * dTheta * Math.PI) / 180);
  return Math.sqrt((dL / sl) ** 2 + (dC / sc) ** 2 + (dH / sh) ** 2 + rt * (dC / sc) * (dH / sh));
}

function minSimulatedDistance(hexA: string, hexB: string): number {
  const a = channels(hexA);
  const b = channels(hexB);
  let min = deltaE2000(rgbToLab(a), rgbToLab(b));
  for (const kind of Object.keys(MACHADO)) {
    min = Math.min(min, deltaE2000(rgbToLab(simulate(a, kind)), rgbToLab(simulate(b, kind))));
  }
  return min;
}

const ROLE_KEYS: readonly RoleKey[] = ['manager', 'exile', 'firefighter', 'protector', 'unknown'];
const FLOOR = 10;

function pairs(): Array<[RoleKey, RoleKey]> {
  const out: Array<[RoleKey, RoleKey]> = [];
  for (let i = 0; i < ROLE_KEYS.length; i += 1) {
    for (let j = i + 1; j < ROLE_KEYS.length; j += 1) out.push([ROLE_KEYS[i], ROLE_KEYS[j]]);
  }
  return out;
}

describe.each([
  ['light', Colors],
  ['dark', ColorsDark],
] as ReadonlyArray<readonly [string, ThemeColors]>)('GOO-445: CVD separability — %s', (_name, palette) => {
  it.each(pairs())('%s vs %s stays >= 10 dE00 under every simulation', (a, b) => {
    const roles = makeRoles(palette);
    expect(minSimulatedDistance(roles[a].color, roles[b].color)).toBeGreaterThanOrEqual(FLOOR);
  });
});

it('control: the pre-GOO-445 dark manager/unknown pair fails — even at normal vision', () => {
  // The values this ticket replaced: 2.6 dE00 with NO simulation applied.
  expect(minSimulatedDistance('#9aa896', '#9aa394')).toBeLessThan(3);
});

it('control: the pre-GOO-445 light manager/exile pair collapses under protanopia', () => {
  expect(minSimulatedDistance('#5c6b5a', '#8b6b5a')).toBeLessThan(FLOOR);
});