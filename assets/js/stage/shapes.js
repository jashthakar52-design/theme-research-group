// Every product is one tube of "silicone" described by curves, not a mesh.
//
// A shape is a profile drawn from the bottom of the object to the top (radius
// against distance along a spine) plus how much the spine bends on the way.
// Because every shape is the same handful of 1D arrays, any product can melt
// into any other: we blend the arrays, bend the spine, and let the vertex
// shader sweep the surface. See body.js.

export const SAMPLES = 320;

const CHANNELS = ['r', 's', 'theta', 'a', 'b', 'groove', 'spout', 'square', 'mask', 'ao', 'edge'];

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bump = (x, centre, width) => Math.exp(-(((x - centre) / width) ** 2));

// Draws a profile in (radius, height), the way you'd draw half a vase.
class Pen {
  constructor(r, s) {
    this.points = [[r, s]];
  }
  curve(r1, s1, r2, s2, r3, s3, steps = 64) {
    const [r0, s0] = this.points[this.points.length - 1];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const k = 1 - t;
      this.points.push([
        k * k * k * r0 + 3 * k * k * t * r1 + 3 * k * t * t * r2 + t * t * t * r3,
        k * k * k * s0 + 3 * k * k * t * s1 + 3 * k * t * t * s2 + t * t * t * s3,
      ]);
    }
    return this;
  }
  line(r, s, steps = 24) {
    const [r0, s0] = this.points[this.points.length - 1];
    for (let i = 1; i <= steps; i++) {
      this.points.push([r0 + ((r - r0) * i) / steps, s0 + ((s - s0) * i) / steps]);
    }
    return this;
  }
  // Rounded corner: aims at (rc, sc), ends at (r, s).
  corner(rc, sc, r, s, steps = 24) {
    const [r0, s0] = this.points[this.points.length - 1];
    const k = 0.5523;
    return this.curve(
      r0 + (rc - r0) * k, s0 + (sc - s0) * k,
      r + (rc - r) * k, s + (sc - s) * k,
      r, s, steps,
    );
  }
  // Same number of samples for everyone, evenly spaced along the outline.
  resample() {
    const pts = this.points;
    const length = [0];
    for (let i = 1; i < pts.length; i++) {
      length.push(length[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    const total = length[length.length - 1];
    const r = new Float32Array(SAMPLES);
    const s = new Float32Array(SAMPLES);
    let j = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const d = (i / (SAMPLES - 1)) * total;
      while (j < pts.length - 2 && length[j + 1] < d) j++;
      const t = (d - length[j]) / (length[j + 1] - length[j] || 1);
      r[i] = Math.max(0, pts[j][0] + (pts[j + 1][0] - pts[j][0]) * t);
      s[i] = pts[j][1] + (pts[j + 1][1] - pts[j][1]) * t;
    }
    return { r, s };
  }
}

const constant = (v) => () => v;

// Turns a description into the arrays the body needs.
function build({
  pen, theta = constant(0), a = constant(1), b = constant(1),
  groove = constant(0), spout = constant(0), square = constant(0),
  mask = constant(0), shade = constant(1), closedLoop = false,
}) {
  const { r, s } = pen.resample();
  const shape = Object.fromEntries(CHANNELS.map((c) => [c, new Float32Array(SAMPLES)]));
  shape.r.set(r);
  shape.s.set(s);

  // Cheap ambient occlusion: anywhere thinner than its surroundings (a neck
  // under a head) sees less light.
  const wide = new Float32Array(SAMPLES);
  const reach = 26;
  for (let i = 0; i < SAMPLES; i++) {
    let sum = 0;
    let n = 0;
    for (let k = -reach; k <= reach; k++) {
      const j = i + k;
      if (j < 0 || j >= SAMPLES) continue;
      const w = 1 - Math.abs(k) / (reach + 1);
      sum += r[j] * w;
      n += w;
    }
    wide[i] = sum / n;
  }

  for (let i = 0; i < SAMPLES; i++) {
    const u = i / (SAMPLES - 1);
    const at = [s[i], u];
    shape.theta[i] = theta(...at);
    shape.a[i] = a(...at);
    shape.b[i] = b(...at);
    shape.groove[i] = groove(...at);
    shape.spout[i] = spout(...at);
    shape.square[i] = square(...at);
    shape.mask[i] = mask(...at);
    const pinched = Math.max(0, wide[i] - r[i]) / (wide[i] + 0.05);
    shape.ao[i] = Math.max(0.25, 1 - pinched * 1.5) * shade(...at);
  }

  // A ring's two ends butt together. Mark the rims so their normals ignore the
  // hidden end caps, otherwise the join shows as a crease.
  if (closedLoop) {
    shape.edge[1] = 1;
    shape.edge[SAMPLES - 2] = -1;
  }
  return shape;
}

const shapes = {
  // The opening act. Two soft halves and a dimple for the stalk.
  peach: () => build({
    pen: new Pen(0, -0.96)
      .curve(0.14, -0.96, 0.24, -0.9, 0.38, -0.82)
      .curve(0.74, -0.62, 1.04, -0.34, 1.06, 0.1)
      .curve(1.08, 0.56, 0.82, 0.93, 0.48, 0.93)
      .curve(0.26, 0.93, 0.13, 0.82, 0, 0.6),
    groove: (s, u) => 0.33 * smooth(0.06, 0.5, u) * (1 - 0.6 * smooth(0.86, 1, u)),
    shade: (s, u) => 1 - 0.5 * smooth(0.88, 1, u),
  }),

  wand: () => build({
    pen: new Pen(0, -1.76)
      .curve(0.17, -1.76, 0.275, -1.68, 0.285, -1.5)
      .curve(0.3, -0.9, 0.255, -0.25, 0.205, 0.38)
      .curve(0.175, 0.7, 0.145, 0.78, 0.17, 0.9)
      .curve(0.2, 1.04, 0.47, 0.98, 0.5, 1.32)
      .curve(0.52, 1.66, 0.3, 1.84, 0, 1.84),
    theta: (s) => 0.1 * smooth(-1.7, 1.2, s),
  }),

  bullet: () => build({
    pen: new Pen(0, -1.04)
      .line(0.29, -1.04)
      .corner(0.37, -1.04, 0.37, -0.96)
      .line(0.37, 0.16)
      .curve(0.37, 0.62, 0.22, 1.08, 0, 1.08),
  }),

  curve: () => build({
    pen: new Pen(0, -1.72)
      .curve(0.24, -1.72, 0.4, -1.58, 0.4, -1.28)
      .curve(0.4, -0.82, 0.21, -0.6, 0.195, -0.1)
      .curve(0.18, 0.42, 0.2, 0.62, 0.27, 0.98)
      .curve(0.36, 1.42, 0.22, 1.7, 0, 1.7),
    theta: (s) => -0.5 + 0.35 * smooth(-1.7, -0.6, s) + 1.5 * smooth(-0.7, 1.35, s),
    a: (s) => 1 - 0.26 * smooth(-0.6, -1.5, s) - 0.12 * smooth(0.6, 1.2, s),
    b: (s) => 1 + 0.12 * smooth(-0.6, -1.5, s) + 0.16 * smooth(0.6, 1.2, s),
  }),

  ring: () => {
    const radius = 0.86;
    const length = 2 * Math.PI * radius;
    const thick = (s) => {
      const fromJoin = Math.min(s, length - s);
      return 0.165 + 0.17 * Math.exp(-((fromJoin / 0.5) ** 2) * 1.1);
    };
    const pen = new Pen(0, 0);
    pen.points.push([thick(0), 0]);
    for (let i = 1; i <= 400; i++) {
      const s = (i / 400) * length;
      pen.points.push([thick(s), s]);
    }
    pen.points.push([0, length]);
    const shape = build({
      pen,
      theta: (s) => (s / length) * 2 * Math.PI,
      b: (s) => 1.22 - 0.12 * bump(Math.min(s, length - s), 0, 0.5),
      closedLoop: true,
    });
    // Resampling smears the end caps; pin the first and last two samples.
    const last = SAMPLES - 1;
    shape.r[0] = shape.r[last] = 0;
    shape.s[0] = shape.s[1] = 0;
    shape.s[last] = shape.s[last - 1] = length;
    for (let i = 1; i < last; i++) {
      const s = ((i - 1) / (last - 2)) * length;
      shape.s[i] = s;
      shape.r[i] = thick(s);
      shape.theta[i] = (s / length) * 2 * Math.PI;
      shape.ao[i] = 1;
    }
    shape.theta[last] = 2 * Math.PI;
    // To melt, it has to be cut open first. The cut ends are round.
    const end = thick(0);
    const dome = (x) => Math.sqrt(1 - (1 - Math.min(1, x)) ** 2);
    shape.cut = {
      r: shape.r.map((r, i) => r * dome(Math.min(shape.s[i], length - shape.s[i]) / end)),
      edge: new Float32Array(SAMPLES),
    };
    return shape;
  },

  bottle: () => build({
    pen: new Pen(0, -1.16)
      .line(0.5, -1.16)
      .corner(0.68, -1.16, 0.68, -0.98)
      .line(0.66, 0.3)
      .curve(0.65, 0.66, 0.5, 0.74, 0.34, 0.8)
      .curve(0.27, 0.83, 0.25, 0.86, 0.25, 0.94)
      .line(0.25, 1.06)
      .corner(0.25, 1.1, 0.2, 1.1)
      .line(0, 1.1),
    square: (s) => 0.62 * smooth(0.75, 0.2, s),
    a: () => 1.06,
    b: () => 0.8,
  }),

  candle: () => build({
    pen: new Pen(0, -0.66)
      .line(0.62, -0.66)
      .corner(0.8, -0.66, 0.84, -0.5)
      .curve(0.9, -0.2, 0.9, 0.2, 0.86, 0.6)
      .corner(0.855, 0.65, 0.81, 0.65, 14)
      .corner(0.765, 0.65, 0.765, 0.6, 14)
      .line(0.77, 0.36)
      .corner(0.77, 0.3, 0.71, 0.3, 14)
      .line(0, 0.31),
    spout: (s, u) => 0.17 * smooth(0.2, 0.62, s) * (u > 0.66 ? smooth(0.4, 0.62, s) : 1),
    mask: (s, u) => smooth(0.715, 0.735, u),
    shade: (s, u) => (u > 0.62 ? 0.55 + 0.45 * smooth(0.3, 0.64, s) + 0.35 * smooth(0.8, 1, u) : 1),
  }),

  pebble: () => build({
    pen: new Pen(0, -0.94)
      .curve(0.4, -0.94, 0.74, -0.66, 0.74, -0.16)
      .curve(0.74, 0.42, 0.46, 0.98, 0, 0.98),
    theta: (s) => 0.28 * smooth(-0.9, 0.9, s) - 0.14,
    a: () => 1,
    b: () => 0.6,
  }),

  plug: () => build({
    pen: new Pen(0, -1.0)
      .line(0.52, -1.0)
      .corner(0.62, -1.0, 0.62, -0.92, 14)
      .corner(0.62, -0.84, 0.5, -0.82, 14)
      .curve(0.24, -0.78, 0.17, -0.7, 0.17, -0.56)
      .curve(0.17, -0.3, 0.52, -0.26, 0.52, 0.08)
      .curve(0.52, 0.5, 0.2, 1.04, 0, 1.04),
    a: (s) => 1 - 0.36 * smooth(-0.76, -0.86, s),
    b: (s) => 1 + 0.12 * smooth(-0.76, -0.86, s),
  }),

  // Halfway between any two products.
  droplet: () => build({
    pen: new Pen(0, -0.72)
      .curve(0.44, -0.72, 0.76, -0.42, 0.74, -0.02)
      .curve(0.72, 0.42, 0.42, 0.82, 0, 0.84),
  }),
};

const cache = {};
export function getShape(name) {
  if (!shapes[name]) {
    console.warn(`Unknown shape "${name}" in products.yaml. Using "bullet".`);
    name = 'bullet';
  }
  return (cache[name] ||= shapes[name]());
}

export function emptyShape() {
  return Object.fromEntries(CHANNELS.map((c) => [c, new Float32Array(SAMPLES)]));
}

// Blend two shapes. `t` runs 0 to 1. On the way everything gathers into a
// droplet and stretches out again, the way a blob of something soft would. The
// top leads and the bottom trails, so the change pours down the object.
const STAGGER = 0.22;
function value(shape, channel, i, whole) {
  const x = shape[channel][i];
  const cut = shape.cut?.[channel];
  return cut ? cut[i] + (x - cut[i]) * whole : x;
}
export function mixShapes(out, from, to, t) {
  const drop = getShape('droplet');
  const leaving = 1 - smooth(0, 0.12, t);
  const arriving = smooth(0.88, 1, t);
  for (let i = 0; i < SAMPLES; i++) {
    const late = (1 - i / (SAMPLES - 1)) * STAGGER;
    const k = smooth(0, 1, (t - late) / (1 - STAGGER));
    const gather = smooth(0, 0.3, k) * smooth(1, 0.7, k); // all droplet at the halfway point
    for (const c of CHANNELS) {
      const a = value(from, c, i, leaving);
      const x = a + (value(to, c, i, arriving) - a) * k;
      out[c][i] = x + (drop[c][i] - x) * gather;
    }
  }
  return out;
}
