// The last scene. The peach drops into a plain box, the flaps fold over it, and
// a strip of tape runs across the top.
import { BackSide, BoxGeometry, Group, PlaneGeometry, Vector3 } from '../vendor/three/three.module.js';
import { mesh, solid } from './hardware.js';
import { Spring, clamp, lerp, smooth } from './springs.js';

const W = 1.9;
const H = 1.12;
const D = 1.5;
const T = 0.03;
const FLAP = D / 2 - 0.006;

const CARD = /* glsl */ `
vec3 paint(vec3 c, inout Skin s, inout vec3 n) {
  float fibre = hash(floor(vL.xy * vec2(70.0, 210.0)) + floor(vL.z * 70.0) * 3.1);
  float flutes = 0.5 + 0.5 * sin((vL.x + vL.z) * 105.0);
  return c * (0.95 + 0.07 * fibre) * (0.985 + 0.02 * flutes);
}`;

const INSIDE = /* glsl */ `
vec3 paint(vec3 c, inout Skin s, inout vec3 n) {
  return c * mix(0.12, 0.62, smoothstep(-0.6, 0.56, vL.y));
}`;

// Address lines and a barcode, too vague to read. No logo.
const LABEL = /* glsl */ `
float bar(vec2 p, vec2 at, vec2 size) {
  vec2 d = abs(p - at - size * 0.5) - size * 0.5;
  return step(max(d.x, d.y), 0.0);
}
vec3 paint(vec3 c, inout Skin s, inout vec3 n) {
  vec2 p = vL.xy;
  float ink = bar(p, vec2(-0.31, 0.11), vec2(0.3, 0.032));
  ink += bar(p, vec2(-0.31, 0.05), vec2(0.42, 0.032));
  ink += bar(p, vec2(-0.31, -0.01), vec2(0.22, 0.032));
  ink = min(ink, 1.0) * 0.5;
  float stripes = step(0.5, hash(vec2(floor((p.x + 0.31) * 130.0), 4.0)));
  ink = max(ink, stripes * 0.86 * bar(p, vec2(-0.31, -0.17), vec2(0.42, 0.1)));
  return mix(c, vec3(0.05, 0.045, 0.04), ink);
}`;

export class Box {
  constructor(shared) {
    const card = () => solid(shared, { colour: '#b07c46', rough: 0.82, extra: CARD });
    const panel = (w, h, d, x, y, z) => {
      const m = mesh(new BoxGeometry(w, h, d), card());
      m.position.set(x, y, z);
      return m;
    };
    this.group = new Group();
    this.group.add(
      panel(W, H, T, 0, 0, D / 2 - T / 2),
      panel(W, H, T, 0, 0, -D / 2 + T / 2),
      panel(T, H, D, -W / 2 + T / 2, 0, 0),
      panel(T, H, D, W / 2 - T / 2, 0, 0),
      mesh(new BoxGeometry(W - T * 2.1, H, D - T * 2.1), solid(shared, {
        colour: '#a87440', rough: 0.9, side: BackSide, extra: INSIDE,
      })),
    );

    // Each flap hangs off its own hinge. Angle 0 is shut.
    const hinge = (w, d, x, z, px, pz, lift) => {
      const pivot = new Group();
      pivot.position.set(px, H / 2 + lift, pz);
      const m = mesh(new BoxGeometry(w, T * 0.7, d), card());
      m.position.set(x, 0, z);
      pivot.add(m);
      this.group.add(pivot);
      return pivot;
    };
    const half = FLAP / 2;
    this.left = hinge(FLAP, D - 0.02, half, 0, -W / 2, 0, 0);
    this.right = hinge(FLAP, D - 0.02, -half, 0, W / 2, 0, 0);
    this.back = hinge(W, FLAP, 0, half, 0, -D / 2, T * 0.8);
    this.front = hinge(W, FLAP, 0, -half, 0, D / 2, T * 0.8);

    // The strip's far end stays put while it unrolls towards you.
    const tape = { colour: '#d9b27c', rough: 0.3, coat: 0.9 };
    this.tape = new Group();
    this.tape.position.set(-W / 2, H / 2 + T * 1.25, 0);
    const strip = mesh(new BoxGeometry(W, 0.006, 0.24).translate(W / 2, 0, 0), solid(shared, tape));
    this.tape.add(strip);
    this.tails = [-1, 1].map((side) => {
      const tail = new Group();
      tail.position.set((side * W) / 2 + side * 0.004, H / 2 + T * 1.25, 0);
      tail.add(mesh(new BoxGeometry(0.006, 0.26, 0.24).translate(0, -0.13, 0), solid(shared, tape)));
      this.group.add(tail);
      return tail;
    });
    const label = mesh(new PlaneGeometry(0.74, 0.46), solid(shared, { colour: '#f4f1ea', rough: 0.6, extra: LABEL }));
    label.position.set(0.36, 0.12, D / 2 + 0.003);
    this.group.add(this.tape, label);

    this.thud = new Spring(260, 13, 0);
    this.landed = false;
    this.spot = new Vector3();
  }

  // rise: 0 off-screen, 1 in place. pack: 0 open and empty, 1 taped shut.
  update({ rise, pack, spot, tilt, time, calm, dt }) {
    const g = this.group;
    g.visible = rise > 0.001;
    if (!g.visible) return;

    const landed = pack > 0.3;
    if (landed !== this.landed) {
      this.landed = landed;
      if (landed && !calm) this.thud.kick(-1.7);
    }
    this.thud.step(dt);
    const { x, y, size } = spot;
    g.position.set(x, lerp(-4.2, y, 1 - (1 - rise) ** 3), 0);
    g.rotation.set(0.5 + tilt.y * 0.08, -0.52 + tilt.x * 0.22 + (calm ? 0 : Math.sin(time * 0.5) * 0.03), 0, 'XYZ');
    g.scale.set(size * (1 - this.thud.value * 0.4), size * (1 + this.thud.value), size * (1 - this.thud.value * 0.4));

    const shut = (a, b, open) => open * (1 - smooth(a, b, pack));
    this.left.rotation.z = shut(0.36, 0.56, 2.5);
    this.right.rotation.z = -shut(0.42, 0.62, 2.5);
    this.back.rotation.x = -shut(0.54, 0.74, 2.15);
    this.front.rotation.x = shut(0.62, 0.82, 2.65);

    const run = clamp((pack - 0.84) / 0.13);
    this.tape.visible = run > 0;
    this.tape.scale.x = Math.max(run, 0.001);
    this.tails[0].visible = run > 0;
    this.tails[1].visible = run >= 1;
    this.tails[1].scale.y = Math.max(smooth(0.97, 1, pack), 0.001);
    g.updateMatrixWorld(true);
  }

  // Where the peach should be: over the box, falling, or sitting inside it.
  hold(pack, radius) {
    const fall = smooth(0.04, 0.32, pack) ** 1.6;
    const floor = -H / 2 + T + radius * 0.96;
    this.spot.set(0, lerp(H / 2 + radius * 1.5, floor, fall), 0);
    return this.group.localToWorld(this.spot);
  }
}
