// The bits that aren't silicone: collars, buttons, caps, a leaf, a flame.
// Each piece is pinned to a point along the body's spine, so it rides along when
// the body bends, and sinks inside it when the body melts into something else.
import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, GLSL3, Group, LatheGeometry, Matrix3, Matrix4, Mesh,
  PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, TorusGeometry, Vector2, Vector3, Vector4, DoubleSide,
  AdditiveBlending,
} from '../vendor/three/three.module.js';
import { COMMON, STUDIO } from './glsl.js';

const VERTEX = /* glsl */ `
uniform mat3 uNormalWorld;
out vec3 vP;
out vec3 vN;
out vec3 vL;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vP = world.xyz;
  vN = uNormalWorld * normal;
  vL = position;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export function solid(shared, { colour, rough = 0.3, metal = 0, coat = 0, soft = 0, extra = '', uniforms = {}, side } = {}) {
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VERTEX,
    fragmentShader: `${COMMON}${STUDIO}
      in vec3 vP;
      in vec3 vN;
      in vec3 vL;
      uniform vec3 uColour;
      uniform vec4 uSkin;
      out vec4 colour;
      ${extra.includes('vec3 paint(') ? extra : 'vec3 paint(vec3 c, inout Skin s, inout vec3 n) { return c; }'}
      void main() {
        vec3 V = normalize(cameraPosition - vP);
        vec3 N = normalize(vN);
        if (dot(N, V) < 0.0) N = -N;
        Skin s = Skin(uColour, uSkin.x, uSkin.y, uSkin.z, uSkin.w);
        s.colour = paint(s.colour, s, N);
        vec3 c = lit(vP, N, V, s, 1.0, vec3(0.0), 0.0);
        colour = vec4(toSRGB(shoulder(c)) + (hash(gl_FragCoord.xy) - 0.5) / 160.0, 1.0);
      }`,
    uniforms: {
      ...shared,
      ...uniforms,
      uNormalWorld: { value: new Matrix3() },
      uColour: { value: new Color(colour) },
      uSkin: { value: new Vector4(rough, metal, coat, soft) },
    },
  });
  if (side) material.side = side;
  return material;
}

// Each mesh needs its own world-space normal matrix.
export function mesh(geometry, material) {
  const m = new Mesh(geometry, material);
  m.onBeforeRender = () => {
    material.uniforms.uNormalWorld.value.getNormalMatrix(m.matrixWorld);
    material.uniformsNeedUpdate = true;
  };
  return m;
}

const lathe = (points, segments = 64) => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), segments);

// A shallow domed button, sitting proud of the surface.
function button(size) {
  const pts = [[0, 0.26], [0.3, 0.255], [0.6, 0.22], [0.82, 0.14], [0.94, 0.02], [0.98, -0.2], [0.98, -0.6]];
  const g = lathe(pts.reverse(), 40);
  g.scale(size, size, size);
  return g;
}

function plusMinus(size, plus) {
  const parts = [new CylinderGeometry(0.07, 0.07, 0.62, 12).rotateZ(Math.PI / 2)];
  if (plus) parts.push(new CylinderGeometry(0.07, 0.07, 0.62, 12));
  const group = parts.map((g) => g.scale(size, size, size));
  return group;
}

function leafGeometry() {
  const g = new BufferGeometry();
  const n = 28;
  const m = 10;
  const pos = [];
  const idx = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const width = 0.27 * Math.sin(Math.PI * t ** 0.8) * (1 - 0.25 * t);
    const lift = 0.3 * Math.sin(t * 2.2);
    for (let j = 0; j <= m; j++) {
      const s = (j / m) * 2 - 1;
      pos.push(t * 0.95, lift + 0.16 * Math.abs(s) ** 1.4 * Math.sin(Math.PI * t), s * width);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * (m + 1) + j;
      idx.push(a, a + 1, a + m + 1, a + 1, a + m + 2, a + m + 1);
    }
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function flame(shared) {
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { ...shared, uShow: { value: 1 } },
    vertexShader: `out vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `precision highp float; in vec2 vUv; out vec4 colour; uniform float uTime; uniform float uShow;
      float n(vec2 p) { return sin(p.x * 3.1 + uTime * 3.7) * sin(p.y * 4.3 - uTime * 5.1); }
      void main() {
        vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
        float sway = (sin(uTime * 2.1) * 0.05 + n(p * 1.7) * 0.05) * p.y * p.y * 2.0;
        p.x += sway;
        // A teardrop: round at the wick, drawn up to a point.
        float h = clamp((p.y - 0.07) / 0.62, 0.0, 1.0);
        float body = 0.2 * sqrt(h) * pow(1.0 - h, 1.15) * 2.3;
        float d = abs(p.x) - body;
        float core = smoothstep(0.02, -0.07, d) * step(0.07, p.y) * step(p.y, 0.69);
        vec3 hot = mix(vec3(1.0, 0.42, 0.06), vec3(1.0, 0.92, 0.62), smoothstep(0.0, -0.1, d));
        hot = mix(vec3(0.16, 0.24, 0.9), hot, smoothstep(0.06, 0.2, p.y));
        vec2 g = (p - vec2(0.0, 0.42)) * vec2(1.0, 1.25);
        float halo = exp(-dot(g, g) * 5.5) * 0.32;
        halo *= smoothstep(1.0, 0.7, length(g));
        colour = vec4((hot * core * 1.15 + vec3(1.0, 0.45, 0.14) * halo) * uShow, 1.0);
      }`,
  });
  const m = new Mesh(new PlaneGeometry(1.5, 1.5).translate(0, 0.62, 0), material);
  m.renderOrder = 5;
  return m;
}

// at: 0 bottom to 1 top of the spine. angle: around it (PI/2 faces the camera).
// kind 'spine' sits on the axis, 'skin' sits on the surface.
const pieces = {
  peach(shared) {
    const stalk = mesh(new CylinderGeometry(0.035, 0.055, 0.42, 20).translate(0, 0.17, 0), solid(shared, { colour: '#7b3a1d', rough: 0.55 }));
    const leaf = mesh(leafGeometry(), solid(shared, { colour: '#1f9d55', rough: 0.3, coat: 0.8, soft: 0.6, side: DoubleSide }));
    leaf.position.set(0.02, 0.26, 0);
    leaf.rotation.set(0.35, -0.35, 0.1);
    const tilt = new Group();
    tilt.add(stalk, leaf);
    tilt.rotation.z = -0.14;
    return [{ kind: 'spine', at: 1, object: tilt }];
  },
  wand(shared) {
    const metal = { colour: '#ffd9b8', rough: 0.2, metal: 1 };
    const collar = mesh(lathe([[0.99, -0.045], [1.07, -0.04], [1.1, 0], [1.07, 0.04], [0.99, 0.045]]), solid(shared, metal));
    const out = [{ kind: 'spine', at: 0.555, object: collar, hug: true }];
    [0.33, 0.385, 0.44].forEach((at, i) => {
      const group = new Group();
      const size = i === 1 ? 0.088 : 0.068;
      group.add(mesh(button(size), solid(shared, i === 1 ? metal : { colour: '#ffffff', rough: 0.35, soft: 0.6, tint: 0.4 })));
      if (i !== 1) {
        plusMinus(size, i === 2).forEach((g) => {
          const bar = mesh(g, solid(shared, { colour: '#3a1408', rough: 0.6 }));
          bar.rotation.x = Math.PI / 2;
          bar.position.y = size * 0.24;
          group.add(bar);
        });
      }
      out.push({ kind: 'skin', at, angle: Math.PI / 2, object: group });
    });
    return out;
  },
  bullet(shared) {
    const dark = { colour: '#1b1330', rough: 0.5 };
    const groove = mesh(new TorusGeometry(1, 0.03, 12, 96).rotateX(Math.PI / 2), solid(shared, dark));
    const groove2 = mesh(new TorusGeometry(1, 0.03, 12, 96).rotateX(Math.PI / 2), solid(shared, dark));
    const cap = mesh(lathe([[0, -0.05], [0.18, -0.05], [0.23, -0.035], [0.245, 0], [0.245, 0.08]].reverse()), solid(shared, { colour: '#ffffff', rough: 0.4, soft: 0.5 }));
    const light = mesh(new SphereGeometry(0.028, 16, 12), solid(shared, { colour: '#ffffff', rough: 0.2 }));
    return [
      { kind: 'spine', at: 0.235, object: groove, hug: true },
      { kind: 'spine', at: 0.262, object: groove2, hug: true },
      { kind: 'spine', at: 0, object: cap },
      { kind: 'skin', at: 0.31, angle: Math.PI / 2, object: light },
    ];
  },
  curve(shared) {
    const metal = { colour: '#fff1c9', rough: 0.18, metal: 1 };
    const out = [0.17, 0.225].map((at, i) => {
      const group = new Group();
      group.add(mesh(button(0.085), solid(shared, metal)));
      plusMinus(0.085, i === 1).forEach((g) => {
        const bar = mesh(g, solid(shared, { colour: '#20342a', rough: 0.6 }));
        bar.rotation.x = Math.PI / 2;
        bar.position.y = 0.021;
        group.add(bar);
      });
      return { kind: 'skin', at, angle: Math.PI / 2, object: group };
    });
    return out;
  },
  ring(shared) {
    const metal = { colour: '#fff3d6', rough: 0.16, metal: 1 };
    return [{ kind: 'skin', at: 0.004, angle: Math.PI / 2, object: mesh(button(0.11), solid(shared, metal)) }];
  },
  bottle(shared) {
    const white = { colour: '#fbfdff', rough: 0.28, coat: 0.7, soft: 0.3 };
    const cap = mesh(lathe([[0, 0.5], [0.24, 0.5], [0.3, 0.485], [0.325, 0.44], [0.335, 0], [0.32, -0.035], [0.26, -0.04]].reverse()), solid(shared, white));
    const seam = mesh(new TorusGeometry(0.332, 0.008, 8, 80).rotateX(Math.PI / 2).translate(0, 0.27, 0), solid(shared, { colour: '#7d93a8', rough: 0.6 }));
    const group = new Group();
    group.add(cap, seam);
    return [{ kind: 'spine', at: 0.735, object: group, cap: true }];
  },
  candle(shared) {
    const wick = mesh(new CylinderGeometry(0.018, 0.02, 0.24, 10).translate(0, 0.1, 0), solid(shared, { colour: '#140a08', rough: 0.9 }));
    const fire = flame(shared);
    fire.position.y = 0.12;
    const group = new Group();
    group.add(wick, fire);
    return [{ kind: 'spine', at: 1, object: group, flame: fire }];
  },
  pebble(shared) {
    return [{ kind: 'skin', at: 0.3, angle: Math.PI / 2, object: mesh(button(0.12), solid(shared, { colour: '#fff3d6', rough: 0.18, metal: 1 })) }];
  },
};

const X = new Vector3();
const Y = new Vector3();
const Z = new Vector3();
const turn = new Matrix4();
const spin = new Quaternion();

export class Hardware {
  constructor(shared, shape) {
    this.group = new Group();
    this.pieces = (pieces[shape]?.(shared) || []).map((p) => {
      const pin = new Group();
      pin.add(p.object);
      this.group.add(pin);
      return { ...p, pin };
    });
    this.flame = this.pieces.find((p) => p.flame);
  }

  // Follow the body. `show` runs 0 (sunk inside) to 1 (fully out).
  update(body, show) {
    this.group.visible = show > 0.001;
    if (!this.group.visible) return;
    for (const p of this.pieces) {
      const at = body.spineAt(p.at);
      const s = Math.sin(at.theta);
      const c = Math.cos(at.theta);
      if (p.kind === 'spine') {
        // Local Y runs along the spine.
        X.set(c, -s, 0);
        Y.set(s, c, 0);
        Z.set(0, 0, 1);
        p.pin.position.set(at.x, at.y, 0);
        const size = p.hug ? at.r * (0.9 + 0.1 * show) : show;
        p.pin.scale.set(size, p.hug ? show : size, size);
      } else {
        // Local Y points out of the surface.
        const ca = Math.cos(p.angle);
        const sa = Math.sin(p.angle);
        Y.set(c * ca * at.b, -s * ca * at.b, sa * at.a).normalize();
        X.set(c, -s, 0).multiplyScalar(-sa).add(Z.set(0, 0, ca)).normalize();
        Z.crossVectors(X, Y);
        const r = at.r * (0.82 + 0.18 * show);
        p.pin.position.set(at.x + c * r * at.a * ca, at.y - s * r * at.a * ca, r * at.b * sa);
        p.pin.scale.setScalar(Math.max(show, 0.001));
      }
      p.pin.quaternion.copy(spin.setFromRotationMatrix(turn.makeBasis(X, Y, Z)));
    }
  }
}
