import {
  BufferAttribute, BufferGeometry, Color, DataTexture, FloatType, GLSL3, Matrix3, Mesh,
  NearestFilter, RGBAFormat, ShaderMaterial, Vector2, Vector3, Vector4,
} from '../vendor/three/three.module.js';
import { COMMON, STUDIO, WALL } from './glsl.js';
import { SAMPLES, emptyShape, mixShapes } from './shapes.js';

const ROWS = 5;

// Sweeps the profile texture into a surface, then pushes it around: dents where
// you press, rings where you poked, a shiver when it vibrates.
const SURFACE = /* glsl */ `
in vec2 grid; // sample index, angle
uniform sampler2D tProfile;
uniform mat3 uNormalWorld;
uniform vec4 uPoke[4];      // where, and how long ago
uniform float uPokeSize[4];
uniform vec4 uPress;        // where, and how deep
uniform float uSoft;        // 0 rigid, 1 jelly
uniform float uShiver;
uniform float uClock;

float turn(float x) { return atan(sin(x), cos(x)); }

// Radius multiplier at angle v: a groove facing the camera, a spout to the side,
// and optional squaring-off for bottles.
vec3 crossSection(float v) {
  float g = turn(v - 1.5707963);
  float h = turn(v);
  float cheeks = exp(-sq(g / 0.3)) - 0.26 * exp(-sq((abs(g) - 0.9) / 0.5));
  float lip = exp(-sq(h / 0.3));
  float c = cos(v), s = sin(v);
  float quad = pow(c * c * c * c + s * s * s * s, -0.25);
  return vec3(cheeks, lip, quad);
}
float outline(vec3 x, vec4 cut, float square) {
  return (1.0 - cut.x * x.x + cut.z * x.y) * mix(1.0, x.z, square);
}

float ripple(vec3 p) {
  float d = 0.0;
  for (int i = 0; i < 4; i++) {
    if (uPokeSize[i] <= 0.0) continue;
    float x = distance(p, uPoke[i].xyz);
    float age = uPoke[i].w;
    float front = age * 3.6;
    d += uPokeSize[i] * exp(-age * 2.4) * sin(x * 9.5 - age * 24.0) * exp(-x * 0.9) * smoothstep(front, front - 0.6, x);
  }
  float q = dot(p - uPress.xyz, p - uPress.xyz) / 0.13;
  d -= uPress.w * (1.0 - 0.5 * q) * exp(-q);
  d *= uSoft;
  d += uShiver * 0.0075 * sin(p.y * 31.0 + uClock * 71.0) * sin(p.x * 23.0 - uClock * 53.0);
  return d;
}

out vec2 vAround;

void surface(out vec3 P, out vec3 N, out vec4 extra) {
  int i = int(grid.x);
  vec4 p0 = texelFetch(tProfile, ivec2(i, 0), 0); // spine x, y, angle, radius
  vec4 p1 = texelFetch(tProfile, ivec2(i, 1), 0); // d radius, d spine, d angle, occlusion
  vec4 p2 = texelFetch(tProfile, ivec2(i, 2), 0); // a, b, da, db
  vec4 p3 = texelFetch(tProfile, ivec2(i, 3), 0); // groove, d, spout, d
  vec4 p4 = texelFetch(tProfile, ivec2(i, 4), 0); // square, d, mask

  float v = grid.y, c = cos(v), s = sin(v);
  vAround = vec2(c, s);
  vec3 x = crossSection(v);
  float m = outline(x, p3, p4.x);
  float mv = (outline(crossSection(v + 0.02), p3, p4.x) - outline(crossSection(v - 0.02), p3, p4.x)) / 0.04;
  float mu = (-p3.y * x.x + p3.w * x.y) * mix(1.0, x.z, p4.x) + (1.0 - p3.x * x.x + p3.z * x.y) * (x.z - 1.0) * p4.y;

  vec3 T = vec3(sin(p0.z), cos(p0.z), 0.0);
  vec3 Q = vec3(cos(p0.z), -sin(p0.z), 0.0);
  vec3 B = vec3(0.0, 0.0, 1.0);
  float r = p0.w;
  float q = r * m * p2.x * c;
  float b = r * m * p2.y * s;
  P = vec3(p0.xy, 0.0) + Q * q + B * b;

  float du = p1.x * m + r * mu;
  vec3 along = T * (p1.y - p1.z * q) + Q * (du * p2.x + r * m * p2.z) * c + B * (du * p2.y + r * m * p2.w) * s;
  vec3 around = Q * p2.x * (mv * c - m * s) + B * p2.y * (mv * s + m * c);
  N = normalize(cross(along, around));

  float e = 0.012;
  float d = ripple(P);
  vec3 slope = vec3(ripple(P + vec3(e, 0, 0)), ripple(P + vec3(0, e, 0)), ripple(P + vec3(0, 0, e))) - d;
  slope /= e;
  P += N * d;
  N = normalize(N - (slope - dot(slope, N) * N));
  float cleft = 1.0 - min(0.85, p3.x * 2.6) * exp(-sq(turn(v - 1.5707963) / 0.17));
  extra = vec4(grid.x / ${(SAMPLES - 1).toFixed(1)}, r, p1.w * cleft, p4.z);
}
`;

const VERTEX = /* glsl */ `
${COMMON}
${SURFACE}
out vec3 vP;
out vec3 vN;
out vec4 vExtra;
void main() {
  vec3 p, n;
  surface(p, n, vExtra);
  vec4 world = modelMatrix * vec4(p, 1.0);
  vP = world.xyz;
  vN = uNormalWorld * n;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAGMENT = /* glsl */ `
${COMMON}
${STUDIO}
${WALL}
in vec3 vP;
in vec3 vN;
in vec4 vExtra;
in vec2 vAround;
uniform vec3 uLowA, uHighA, uLowB, uHighB; // colour at the bottom and top, now and next
uniform vec4 uSkinA, uSkinB;  // rough, metal, coat, soft
uniform vec2 uGelA, uGelB;    // how see-through, and how cloudy
uniform float uPour;          // the next colour runs down from the top, 0 to 1
uniform vec3 uInnerColour;    // second material: wax inside a candle
uniform vec4 uInnerSkin;
uniform float uBall;          // rough size of the lens, in world units
uniform float uGlow;          // wax lit from within
out vec4 colour;

// Look through the object as if it were locally a ball of jelly: bend going in,
// lose colour on the way across, bend again coming out, then see what's there.
vec3 through(vec3 P, vec3 N, vec3 V, vec3 tint) {
  vec3 sum = vec3(0.0);
  float R = max(vExtra.y, 0.55) * uBall;
  vec3 stain = -log(clamp(tint, 0.02, 0.98));
  for (int i = 0; i < 3; i++) {
    float ior = 1.27 + float(i) * 0.022;
    vec3 T = refract(-V, N, 1.0 / ior);
    float path = 2.0 * R * max(-dot(T, N), 0.05);
    vec3 P2 = P + T * path;
    vec3 N2 = normalize(T * path + N * R);
    vec3 T2 = refract(T, -N2, ior);
    if (dot(T2, T2) < 0.1) T2 = reflect(T, -N2);
    vec3 seen;
    if (T2.z < -0.08) {
      float k = (uWallZ - P2.z) / T2.z;
      seen = wallColour(P2.xy + T2.xy * max(k, 0.0), 1.2);
    } else {
      seen = room(T2);
    }
    seen += lamps(P2, T2, 0.16) * 0.8;
    vec3 pass = seen * exp(-stain * path * 0.42);
    sum[i] = pass[i];
  }
  return sum;
}

// The edge of poured icing: runs of different lengths with round ends.
float icing(float angle) {
  float cell = (angle / 6.2831853 + 0.5) * 11.0;
  float id = mod(floor(cell), 11.0);
  float x = fract(cell) * 2.0 - 1.0;
  float run = 0.05 + 0.2 * hash(vec2(id, 3.7));
  return run * pow(0.5 + 0.5 * cos(x * PI), 0.45);
}

void main() {
  vec3 V = normalize(cameraPosition - vP);
  vec3 N = normalize(vN);
  if (dot(N, V) < 0.0) N = normalize(N - 1.02 * dot(N, V) * V);
  float u = vExtra.x;
  float poured = step(0.999, uPour);
  if (uPour > 0.001 && uPour < 0.999) {
    float edge = uPour * 1.35 - 0.3 - (1.0 - u) + icing(atan(vAround.y, vAround.x)) * smoothstep(0.0, 0.2, uPour);
    poured = smoothstep(-0.006, 0.006, edge);
  }
  float shade = smoothstep(0.1, 0.95, u);
  vec3 paint = mix(mix(uLowA, uHighA, shade), mix(uLowB, uHighB, shade), poured);
  vec4 finish = mix(uSkinA, uSkinB, poured);
  vec2 gel = mix(uGelA, uGelB, poured);
  float inner = vExtra.w;
  finish = mix(finish, uInnerSkin, inner);
  Skin skin = Skin(mix(paint, uInnerColour, inner), finish.x, finish.y, finish.z, finish.w);
  vec3 inside = vec3(0.0);
  if (gel.x > 0.001) {
    inside = through(vP, N, V, paint);
    inside = mix(inside, paint * daylight(vP, N, 0.8) * 0.95, gel.y);
    inside *= mix(paint, vec3(1.0), vExtra.z);
  }
  vec3 c = lit(vP, N, V, skin, vExtra.z, inside, gel.x * (1.0 - inner));
  c += uInnerColour * vec3(1.0, 0.5, 0.2) * inner * uGlow * exp(-dot(vP.xz - uFlame.xz, vP.xz - uFlame.xz) * 3.2);
  c = toSRGB(shoulder(c));
  colour = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 160.0, 1.0);
}
`;

const SHADOW_VERTEX = /* glsl */ `
${COMMON}
${SURFACE}
uniform mat4 uCast;
void main() {
  vec3 p, n;
  vec4 extra;
  surface(p, n, extra);
  gl_Position = uCast * modelMatrix * vec4(p, 1.0);
}
`;

function tubeGeometry(across) {
  const grid = new Float32Array(SAMPLES * across * 2);
  for (let i = 0; i < SAMPLES; i++) {
    for (let j = 0; j < across; j++) {
      grid[(i * across + j) * 2] = i;
      grid[(i * across + j) * 2 + 1] = (j / across) * Math.PI * 2;
    }
  }
  const index = new Uint32Array((SAMPLES - 1) * across * 6);
  let k = 0;
  for (let i = 0; i < SAMPLES - 1; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * across + j;
      const b = i * across + ((j + 1) % across);
      index.set([a, a + across, b, b, a + across, b + across], k);
      k += 6;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('grid', new BufferAttribute(grid, 2));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

export class Body {
  constructor(shared, across) {
    this.now = emptyShape();
    this.spine = { x: new Float32Array(SAMPLES), y: new Float32Array(SAMPLES), theta: new Float32Array(SAMPLES) };
    this.bend = 0;
    this.pixels = new Float32Array(SAMPLES * ROWS * 4);
    this.profile = new DataTexture(this.pixels, SAMPLES, ROWS, RGBAFormat, FloatType);
    this.profile.minFilter = this.profile.magFilter = NearestFilter;

    this.uniforms = {
      ...shared,
      tProfile: { value: this.profile },
      uNormalWorld: { value: new Matrix3() },
      uPoke: { value: Array.from({ length: 4 }, () => new Vector4()) },
      uPokeSize: { value: [0, 0, 0, 0] },
      uPress: { value: new Vector4(0, 0, 0, 0) },
      uSoft: { value: 1 },
      uShiver: { value: 0 },
      uLowA: { value: new Color() },
      uHighA: { value: new Color() },
      uLowB: { value: new Color() },
      uHighB: { value: new Color() },
      uSkinA: { value: new Vector4() },
      uSkinB: { value: new Vector4() },
      uGelA: { value: new Vector2() },
      uGelB: { value: new Vector2() },
      uPour: { value: 0 },
      uInnerColour: { value: new Color() },
      uInnerSkin: { value: new Vector4() },
      uBall: { value: 1 },
      uGlow: { value: 0 },
    };
    const geometry = tubeGeometry(across);
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms,
    }));
    this.mesh.frustumCulled = false;
    this.shadowMaterial = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: SHADOW_VERTEX,
      fragmentShader: 'precision mediump float; out vec4 c; void main() { c = vec4(1.0); }',
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
    });
  }

  morph(from, to, t) {
    mixShapes(this.now, from, to, t);
    this.#sweep();
  }

  // Walk up the spine adding up bends, then write everything the shader needs.
  #sweep() {
    const { now, spine, pixels: px, bend } = this;
    const last = SAMPLES - 1;
    let x = 0;
    let y = 0;
    let mx = 0;
    let my = 0;
    let mass = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const ds = i ? now.s[i] - now.s[i - 1] : 0;
      spine.theta[i] = now.theta[i] + bend * (now.s[i] - now.s[0]) * 0.5;
      const mid = i ? (spine.theta[i] + spine.theta[i - 1]) / 2 : spine.theta[i];
      x += ds * Math.sin(mid);
      y += ds * Math.cos(mid);
      spine.x[i] = x;
      spine.y[i] = y;
      const w = Math.abs(ds) * now.r[i] * now.r[i] + 1e-6;
      mx += x * w;
      my += y * w;
      mass += w;
    }
    mx /= mass;
    my /= mass;
    const put = (row, i, p, q, r, s) => {
      const o = (row * SAMPLES + i) * 4;
      px[o] = p;
      px[o + 1] = q;
      px[o + 2] = r;
      px[o + 3] = s;
    };
    for (let i = 0; i < SAMPLES; i++) {
      spine.x[i] -= mx;
      spine.y[i] -= my;
      let lo = Math.max(0, i - 1);
      let hi = Math.min(last, i + 1);
      const edge = now.edge[i];
      const slope = (f) => {
        const mid = f[hi] - f[lo];
        if (!edge) return mid;
        const side = edge > 0 ? (f[hi] - f[i]) * 2 : (f[i] - f[lo]) * 2;
        return mid + (side - mid) * Math.abs(edge);
      };
      put(0, i, spine.x[i], spine.y[i], spine.theta[i], now.r[i]);
      put(1, i, slope(now.r), slope(now.s), slope(spine.theta), now.ao[i]);
      put(2, i, now.a[i], now.b[i], slope(now.a), slope(now.b));
      put(3, i, now.groove[i], slope(now.groove), now.spout[i], slope(now.spout));
      put(4, i, now.square[i], slope(now.square), now.mask[i], 0);
    }
    this.profile.needsUpdate = true;
  }

  syncNormals() {
    this.uniforms.uNormalWorld.value.getNormalMatrix(this.mesh.matrixWorld);
  }

  // Where the spine is at u (0 bottom, 1 top): used to pin buttons and caps on.
  spineAt(u) {
    const f = u * (SAMPLES - 1);
    const i = Math.min(SAMPLES - 2, Math.floor(f));
    const t = f - i;
    const mix = (a) => a[i] + (a[i + 1] - a[i]) * t;
    return {
      x: mix(this.spine.x), y: mix(this.spine.y), theta: mix(this.spine.theta),
      r: mix(this.now.r), a: mix(this.now.a), b: mix(this.now.b),
    };
  }

  point(i, v, out) {
    const { spine, now } = this;
    const th = spine.theta[i];
    const g = Math.atan2(Math.sin(v - Math.PI / 2), Math.cos(v - Math.PI / 2));
    const m = 1 - now.groove[i] * (Math.exp(-((g / 0.3) ** 2)) - 0.26 * Math.exp(-(((Math.abs(g) - 0.9) / 0.5) ** 2)));
    const q = now.r[i] * m * now.a[i] * Math.cos(v);
    const b = now.r[i] * m * now.b[i] * Math.sin(v);
    return out.set(spine.x[i] + Math.cos(th) * q, spine.y[i] - Math.sin(th) * q, b);
  }

  // Coarse hit test, run on the CPU against the shape as it is this instant.
  pick(ray, coarse = 32, around = 20) {
    const world = this.mesh.matrixWorld;
    const verts = (this.pickVerts ||= Array.from({ length: (coarse + 1) * around }, () => new Vector3()));
    for (let i = 0; i <= coarse; i++) {
      const row = Math.round((i / coarse) * (SAMPLES - 1));
      for (let j = 0; j < around; j++) {
        this.point(row, (j / around) * Math.PI * 2, verts[i * around + j]).applyMatrix4(world);
      }
    }
    const hit = new Vector3();
    let best = null;
    let near = Infinity;
    const test = (a, b, c) => {
      if (!ray.intersectTriangle(a, b, c, false, hit)) return;
      const d = hit.distanceToSquared(ray.origin);
      if (d < near) {
        near = d;
        best = (best || new Vector3()).copy(hit);
      }
    };
    for (let i = 0; i < coarse; i++) {
      for (let j = 0; j < around; j++) {
        const k = (j + 1) % around;
        const a = verts[i * around + j];
        const b = verts[i * around + k];
        const c = verts[(i + 1) * around + j];
        const d = verts[(i + 1) * around + k];
        test(a, c, b);
        test(b, c, d);
      }
    }
    return best;
  }
}
