import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, GLSL3, Group, Mesh, ShaderMaterial, Vector2, Vector4,
} from '../vendor/three/three.module.js';
import { COMMON } from './glsl.js';

const Z = 3.6;

const CLOTH = /* glsl */ `
in vec2 cloth;            // 0 outer edge to 1 inner edge, 0 hem to 1 rail
uniform float uSide;      // -1 left, 1 right
uniform vec2 uHalf;
uniform float uOpen;
uniform float uPeek;
uniform vec4 uBrush;      // pointer x, y, sideways push, strength
uniform float uTime;

float ease(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }

vec3 hang(vec2 c) {
  float s = c.x, t = c.y;
  // The rail is pulled first and the hem swings after it.
  float open = ease(uOpen * 1.55 - (1.0 - t) * 0.42 - (1.0 - s) * 0.13);
  float swing = sin(uOpen * 7.0 - (1.0 - t) * 2.4) * uOpen * (1.0 - uOpen) * (1.0 - t) * 0.5;
  // Peeking lifts the hem only, so the gap never opens behind the question.
  float gap = uPeek * ease(1.0 - t * 2.3) - 0.02;
  float outer = uHalf.x * 1.12;
  float inner = mix(gap, outer + 0.5, open) - swing * uSide;
  float gather = 1.0 - (inner / outer);
  float x = mix(outer + 0.45 * open, inner, s);

  // Pleats: rounder and deeper as the cloth bunches up.
  float drift = sin(uTime * 0.5 + s * 5.0) * 0.05 * (1.0 - t);
  float phase = 6.2831853 * (s * 9.0 + 0.22 * sin(s * 13.0 + 1.0) + drift) + (1.0 - t) * 0.5 * sin(s * 21.0);
  float depth = mix(0.085, 0.19, 1.0 - gather) * mix(1.0, 0.62, t);
  float z = depth * (sin(phase) + 0.22 * sin(phase * 2.0 + 0.6));
  x += 0.028 * sin(phase * 2.0) * (0.6 + open);

  vec3 p = vec3(x * uSide, mix(-1.22, 1.22, t) * uHalf.y, z);

  // A hand drawn across velvet.
  vec2 away = p.xy - uBrush.xy;
  float touch = exp(-dot(away, away) * 7.0) * uBrush.w;
  p.z -= touch * 0.16;
  p.x += touch * uBrush.z;
  return p;
}
`;

export class Curtain {
  constructor() {
    const columns = 260;
    const rows = 40;
    const cloth = [];
    const index = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= columns; i++) {
        cloth.push(i / columns, j / rows);
        if (i < columns && j < rows) {
          const a = j * (columns + 1) + i;
          index.push(a, a + 1, a + columns + 1, a + 1, a + columns + 2, a + columns + 1);
        }
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('cloth', new BufferAttribute(new Float32Array(cloth), 2));
    geometry.setIndex(index);

    this.uniforms = {
      uHalf: { value: new Vector2(1, 1) },
      uOpen: { value: 0 },
      uPeek: { value: 0 },
      uBrush: { value: new Vector4(0, 0, 0, 0) },
      uTime: { value: 0 },
      uVelvet: { value: new Color('#a80f2c') },
      uSheen: { value: new Color('#ff5a6e') },
      uBehind: { value: new Color('#f7a8b8') },
    };
    this.group = new Group();
    this.group.position.z = Z;
    [-1, 1].forEach((side) => {
      const material = new ShaderMaterial({
        glslVersion: GLSL3,
        side: DoubleSide,
        uniforms: { ...this.uniforms, uSide: { value: side } },
        vertexShader: `${COMMON}${CLOTH}
          out vec3 vP; out vec3 vN; out vec2 vCloth; out float vDepth;
          void main() {
            vec3 p = hang(cloth);
            float e = 0.0016;
            vec3 a = hang(cloth + vec2(e, 0.0)) - p;
            vec3 b = hang(cloth + vec2(0.0, 0.01)) - p;
            vN = normalize(cross(a, b)) * uSide;
            vDepth = p.z;
            vCloth = cloth;
            vec4 world = modelMatrix * vec4(p, 1.0);
            vP = world.xyz;
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
        fragmentShader: `${COMMON}
          in vec3 vP; in vec3 vN; in vec2 vCloth; in float vDepth;
          uniform vec3 uVelvet, uSheen, uBehind;
          uniform vec2 uHalf;
          uniform float uPeek, uOpen;
          out vec4 colour;
          void main() {
            vec3 V = normalize(cameraPosition - vP);
            vec3 N = normalize(vN);
            if (dot(N, V) < 0.0) N = -N;
            float NoV = dot(N, V);
            vec3 L = normalize(vec3(-0.55, 0.75, 0.5));
            float lit = max((dot(N, L) + 0.3) / 1.3, 0.0);
            // Velvet is backwards: dark where it faces you, bright where it turns away.
            float turn = 1.0 - NoV;
            float nap = 0.86 + 0.28 * hash(floor(gl_FragCoord.xy * 0.7));
            float valley = smoothstep(-0.13, 0.1, vDepth);
            // One soft follow-spot in the middle, where the question is.
            vec2 stagePos = vP.xy / uHalf * vec2(min(uHalf.x / uHalf.y, 1.3), 1.0) - vec2(0.0, 0.08);
            float fall = mix(0.34, 1.12, exp(-dot(stagePos, stagePos) * 0.95));
            vec3 c = uVelvet * (0.07 + 0.85 * lit) * mix(0.32, 1.0, valley);
            c += uSheen * (pow(turn, 2.6) * 0.62 + pow(turn, 7.0) * 0.5) * (0.25 + lit) * nap * mix(0.35, 1.0, valley);
            c *= fall;
            // Light from the other side leaks round the edge.
            float edge = (1.0 - vCloth.x);
            float leak = exp(-edge * 30.0) * (uPeek * 5.0 * smoothstep(0.6, 0.0, vCloth.y) + 0.8 * uOpen);
            c += mix(uSheen, uBehind, 0.25) * leak * (0.18 + 0.8 * turn) * mix(0.5, 1.0, valley);
            colour = vec4(toSRGB(shoulder(c)) + (hash(gl_FragCoord.xy) - 0.5) / 160.0, 1.0);
          }`,
      });
      const m = new Mesh(geometry, material);
      m.frustumCulled = false;
      m.renderOrder = 20;
      this.group.add(m);
    });
  }

  resize(fov, aspect, cameraZ) {
    const h = Math.tan((fov * Math.PI) / 360) * (cameraZ - Z);
    this.uniforms.uHalf.value.set(h * aspect, h);
  }

  get gone() {
    return this.uniforms.uOpen.value >= 1;
  }
}
