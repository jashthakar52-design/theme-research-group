import {
  CanvasTexture, Color, GLSL3, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh,
  OrthographicCamera, PlaneGeometry, RedFormat, Scene, ShaderMaterial, Vector2, Vector4,
  WebGLRenderTarget,
} from '../vendor/three/three.module.js';
import { COMMON, STUDIO, WALL } from './glsl.js';

export const WALL_Z = -1.7;
const FONT = 'Shrikhand';

// Breaks a phrase into lines that suit the shape of the screen.
function breakLines(ctx, text, tall) {
  const words = text.split(' ');
  if (words.length === 1) return words;
  const width = (t) => ctx.measureText(t).width;
  if (tall) {
    const limit = Math.max(...words.map(width)) * 1.18;
    return words.reduce((lines, w) => {
      const joined = lines.length ? `${lines[lines.length - 1]} ${w}` : w;
      if (lines.length && width(joined) <= limit) lines[lines.length - 1] = joined;
      else lines.push(w);
      return lines;
    }, []);
  }
  let best = [text];
  let narrowest = Infinity;
  for (let i = 1; i < words.length; i++) {
    const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const w = Math.max(...pair.map(width));
    if (w < narrowest) {
      narrowest = w;
      best = pair;
    }
  }
  return best;
}

// The giant words are drawn once with the page's own font and used as a mask.
function letterTexture(text, tall, maxSize) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const size = 200;
  const leading = 0.84;
  ctx.font = `${size}px ${FONT}`;
  const lines = breakLines(ctx, text, tall);
  const boxes = lines.map((l) => ctx.measureText(l));
  const left = Math.max(...boxes.map((m) => m.actualBoundingBoxLeft));
  const right = Math.max(...boxes.map((m) => m.actualBoundingBoxRight));
  const top = boxes[0].actualBoundingBoxAscent;
  const bottom = boxes[boxes.length - 1].actualBoundingBoxDescent;
  const pad = size * 0.05;
  const w = left + right + pad * 2;
  const h = top + bottom + (lines.length - 1) * size * leading + pad * 2;
  const k = Math.min(maxSize / w, maxSize / h);
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  ctx.scale(k, k);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fff';
  ctx.font = `${size}px ${FONT}`;
  lines.forEach((l, i) => ctx.fillText(l, left + pad, top + pad + i * size * leading));

  const texture = new CanvasTexture(canvas);
  texture.format = RedFormat;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  return { texture, aspect: w / h, lines: lines.length };
}

const QUAD = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class Wall {
  constructor(shared, maxTexture) {
    this.maxTexture = maxTexture;
    this.words = new Map();
    this.half = shared.uWallHalf.value;
    this.uniforms = shared;
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms: shared,
      depthTest: false,
      depthWrite: false,
      vertexShader: `out vec2 vW; uniform vec2 uWallHalf; uniform float uWallZ;
        void main() {
          vW = position.xy * uWallHalf * 1.15;
          gl_Position = projectionMatrix * viewMatrix * vec4(vW, uWallZ, 1.0);
        }`,
      fragmentShader: `${COMMON}${STUDIO}${WALL}
        in vec2 vW;
        out vec4 colour;
        void main() {
          colour = vec4(toSRGB(wallColour(vW, 0.0)) + (hash(gl_FragCoord.xy) - 0.5) / 160.0, 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;

    // Shadow: flatten the object onto the wall along the light, then blur.
    const make = () => new WebGLRenderTarget(256, 160, { depthBuffer: false });
    this.targets = [make(), make()];
    shared.tShadow.value = this.targets[0].texture;
    this.cast = new Matrix4();
    this.blurScene = new Scene();
    this.blurCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.blurMaterial = new ShaderMaterial({
      glslVersion: GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: { t: { value: null }, step: { value: new Vector2() } },
      vertexShader: QUAD,
      fragmentShader: `precision highp float; in vec2 vUv; out vec4 c; uniform sampler2D t; uniform vec2 step;
        void main() {
          float s = 0.0, n = 0.0;
          for (int i = -9; i <= 9; i++) {
            float w = exp(-float(i * i) / 32.0);
            s += texture(t, vUv + step * float(i)).r * w;
            n += w;
          }
          c = vec4(s / n);
        }`,
    });
    this.blurScene.add(new Mesh(new PlaneGeometry(2, 2), this.blurMaterial));
  }

  // layout: 'wide' and 'tall' are pages, 'card' is a shop tile.
  resize(halfW, halfH, layout) {
    this.half.set(halfW, halfH);
    this.layout = layout;
    const h = 150;
    this.targets.forEach((t) => t.setSize(Math.round((h * halfW) / halfH), h));
    const kx = 0.42;
    const ky = -0.5;
    this.cast.set(
      1 / halfW, 0, kx / halfW, (-WALL_Z * kx) / halfW,
      0, 1 / halfH, ky / halfH, (-WALL_Z * ky) / halfH,
      0, 0, 0, 0,
      0, 0, 0, 1,
    );
  }

  word(text) {
    const tall = this.layout === 'tall';
    const key = `${tall}:${text}`;
    if (!this.words.has(key)) this.words.set(key, letterTexture(text, tall, this.maxTexture));
    return this.words.get(key);
  }

  // Where a word sits on the wall. `band` is the free space it has, in world
  // units. `beside` is for words that share the wall with the peach or the box:
  // the share of the width they get, hung to the left. Phones have no "beside",
  // so there the words go up top and the product hangs below them.
  frame(word, zoom, beside, band, out) {
    const { x: w, y: h } = this.half;
    const wide = this.layout !== 'tall';
    const room = (band.top - band.bottom) / 2;
    let maxH = Math.min(h * 0.62, room * 0.96);
    if (beside && wide) maxH = Math.min(h * (word.lines > 1 ? 0.64 : 0.44), room * 0.94);
    if (!wide) maxH = room * 0.5;
    let halfW = w * (beside && wide ? beside : 0.93);
    let halfH = halfW / word.aspect;
    if (halfH > maxH) {
      halfH = maxH;
      halfW = maxH * word.aspect;
    }
    let y = (band.top + band.bottom) / 2;
    if (!wide) y = beside && word.lines > 1 ? band.top - halfH : band.top - room * 0.52;
    const x = beside && (wide || word.lines > 1) ? halfW - w * 0.94 : 0;
    return out.set(x, y, halfW * zoom, halfH * zoom);
  }

  renderShadow(renderer, draw) {
    const [a, b] = this.targets;
    renderer.setRenderTarget(a);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    draw();
    const { t, step } = this.blurMaterial.uniforms;
    t.value = a.texture;
    step.value.set(1 / a.width, 0);
    renderer.setRenderTarget(b);
    renderer.render(this.blurScene, this.blurCamera);
    t.value = b.texture;
    step.value.set(0, 1 / a.height);
    renderer.setRenderTarget(a);
    renderer.render(this.blurScene, this.blurCamera);
    renderer.setRenderTarget(null);
  }
}

export function wallUniforms() {
  return {
    uTime: { value: 0 },
    uWallHalf: { value: new Vector2(1, 1) },
    uWallZ: { value: WALL_Z },
    uWallA: { value: new Color() },
    uWallB: { value: new Color() },
    uWordA: { value: new Color() },
    uWordB: { value: new Color() },
    tWordA: { value: null },
    tWordB: { value: null },
    uFrameA: { value: new Vector4(0, 0, 1, 1) },
    uFrameB: { value: new Vector4(0, 0, 1, 1) },
    uWipe: { value: new Vector4() },
    uBuzz: { value: 0 },
    uBuzzFrom: { value: new Vector2() },
    tShadow: { value: null },
    uShade: { value: 1 },
  };
}
