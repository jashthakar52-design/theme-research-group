import {
  Color, Euler, GLSL3, Matrix4, NoToneMapping, PerspectiveCamera, Raycaster, Scene, ShaderMaterial, Vector2, Vector3,
  Vector4, WebGLRenderer,
} from '../vendor/three/three.module.js';
import { Body } from './body.js';
import { Box } from './box.js';
import { Curtain } from './curtain.js';
import { Hardware } from './hardware.js';
import { lookFor } from './looks.js';
import { SAMPLES, getShape } from './shapes.js';
import { Spring, chase, clamp, ease, lerp, smooth } from './springs.js';
import { Wall, WALL_Z, wallUniforms } from './wall.js';

const CAMERA_Z = 10;
const FOV = 24;
const REACH = Math.tan((FOV * Math.PI) / 360); // half the view's height, per unit away

const other = new Color();
const v3 = new Vector3();
const turned = new Euler();

// How much space a shape takes up once it's turned to its resting angle.
function measure(body, form, look) {
  const box = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
  turned.set(...look.turn, 'ZYX');
  body.morph(form, form, 0);
  for (let i = 0; i < SAMPLES; i += 6) {
    for (let v = 0; v < 6.28; v += 0.5) {
      const { x, y } = body.point(i, v, v3).applyEuler(turned);
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.bottom = Math.min(box.bottom, y);
      box.top = Math.max(box.top, y);
    }
  }
  box.top += look.over;
  return box;
}

// One stage shows a list of acts and morphs between them.
//
//   acts      [{ shape, look, beside, worlds: [{ text, body, wall, word, ink }] }]
//   card      true for the little stage that draws the shop tiles
//   calm      true when the visitor has asked for less motion
//   onInk     called with the current world, so the page can match its colours
export class Stage {
  constructor(canvas, { acts, card = false, calm = false, lowPower = false, onInk = () => {} }) {
    this.canvas = canvas;
    this.card = card;
    this.calm = calm;
    this.onInk = onInk;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.autoClear = false;
    this.ratio = Math.min(window.devicePixelRatio || 1, lowPower ? 1.75 : 2);

    this.shared = {
      ...wallUniforms(),
      uRoom: { value: new Color(1, 1, 1) },
      uLights: { value: new Vector4(1, 1, 1, 1) },
      uKey: { value: new Vector3(-3.6, 3.9, 4.6) },
      uFlame: { value: new Vector4(0, 0, 0, 0) },
      uCast: { value: new Matrix4() },
      uClock: { value: 0 },
    };

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(FOV, 1, 0.1, 40);
    this.wall = new Wall(this.shared, card || lowPower ? 1024 : 2048);
    this.shared.uCast.value = this.wall.cast;
    this.body = new Body(this.shared, lowPower ? 72 : 112);
    this.scene.add(this.wall.mesh, this.body.mesh);
    if (!card) {
      this.curtain = new Curtain();
      this.box = new Box(this.shared);
      this.scene.add(this.curtain.group, this.box.group);
    }
    // Flattens anything that isn't the body onto the wall.
    this.castMaterial = new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms: { uCast: this.shared.uCast },
      vertexShader: 'uniform mat4 uCast; void main() { gl_Position = uCast * modelMatrix * vec4(position, 1.0); }',
      fragmentShader: 'precision mediump float; out vec4 c; void main() { c = vec4(1.0); }',
      depthTest: false,
      depthWrite: false,
    });

    this.acts = acts.map((act) => {
      const form = getShape(act.shape);
      const look = lookFor(act.look || act.shape);
      const size = measure(this.body, form, look);
      return { ...act, form, look, size, hardware: new Hardware(this.shared, act.shape), world: act.world || 0 };
    });
    this.acts.forEach((a) => this.body.mesh.add(a.hardware.group));

    this.target = 0; // where the page wants us: 0 is the opening, 1 the first product...
    this.progress = 0; // where we are, on the way there
    this.packTarget = 0; // how far the box has closed
    this.pack = 0;
    this.swap = null; // a colour change in flight
    this.time = 0;
    this.squash = new Spring(170, 6.5);
    this.sway = new Spring(70, 4.5);
    this.press = new Spring(260, 22);
    this.spinX = new Spring(60, 9);
    this.spinY = new Spring(60, 9);
    this.peek = new Spring(50, 9, 0.05); // how far the curtain's hem is lifted
    this.raising = false;
    this.hand = false; // is there a pointer to stroke the velvet with?
    this.pokes = [];
    this.pointer = new Vector2();
    this.pointerSmooth = new Vector2();
    this.ray = new Raycaster();
    this.buzzLevel = 0;
    this.shiver = 0;
    this.pace = { sum: 0, count: 0 };
  }

  // `rooms` lists the space each act has to itself, clear of the page's own
  // words: { top, bottom } in pixels from the top of the canvas.
  resize(width, height, rooms = this.rooms) {
    this.width = width;
    this.height = height;
    this.rooms = rooms;
    const aspect = width / height;
    this.layout = this.card ? 'card' : aspect < 0.8 ? 'tall' : 'wide';
    // Changing the size wipes the picture, so only do it when it's needed.
    const size = `${width} ${height} ${this.ratio}`;
    if (size !== this.size) this.renderer.setDrawingBufferSize(width, height, this.ratio);
    this.size = size;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    const half = REACH * (CAMERA_Z - WALL_Z);
    this.wall.resize(half * aspect, half, this.layout);
    this.curtain?.resize(FOV, aspect, CAMERA_Z);
    this.acts.forEach((act, i) => this.#settle(act, rooms[i]));
  }

  // Work out where an act rests on this screen, and how big it can be.
  #settle(act, room) {
    const { layout } = this;
    const { look, size } = act;
    const share = (px) => 1 - (2 * px) / this.height; // pixels to -1 (bottom) .. 1 (top)
    const wall = REACH * (CAMERA_Z - WALL_Z);
    const half = REACH * CAMERA_Z;
    const across = half * this.camera.aspect;
    act.band = { top: share(room.top) * wall, bottom: share(room.bottom) * wall };

    const [rx, ry, rz] = look.turn;
    const squeeze = Math.min(1, this.camera.aspect / 1.5);
    if (act.look === lookFor('parcel')) {
      act.box = layout === 'tall'
        ? { x: 0, y: -0.12, size: Math.min(0.94, this.camera.aspect * 1.34) }
        : { x: across * 0.46, y: 0.02, size: 0.94 * squeeze };
      act.rest = { rx, ry, rz, scale: act.box.size * 0.47 };
      return;
    }
    if (act.beside && layout === 'wide') {
      act.rest = { rx, ry, rz, x: across * 0.66, y: 0.72, z: 0, scale: 0.94 * squeeze };
      return;
    }
    // On phones, start halfway down the word so there's something to overlap.
    let top = share(room.top);
    const bottom = share(room.bottom);
    if (layout === 'tall') top -= (top - bottom) * (act.beside ? 0.4 : 0.24);
    const fill = layout === 'wide' ? look.fill : Math.sqrt(look.fill);
    const tall = size.top - size.bottom;
    const broad = size.right - size.left;
    const scale = Math.min((half * (top - bottom) * fill) / tall, (across * 2 * (act.beside ? 0.76 : 0.86)) / broad);
    const x = act.beside ? across * 0.2 : 0;
    act.rest = {
      rx, ry, rz, z: 0, scale,
      x: x - ((size.left + size.right) / 2) * scale,
      y: (half * (top + bottom)) / 2 - ((size.top + size.bottom) / 2) * scale,
    };
  }

  // If the device can't keep up, trade sharpness for smoothness. If that doesn't
  // help, the frame rate is capped rather than struggling, so put it back.
  keepPace(ms) {
    const p = this.pace;
    if (p.done || ms > 250) return;
    p.sum += ms;
    p.count += 1;
    if (p.count < 45) return;
    const average = p.sum / p.count;
    p.sum = 0;
    p.count = 0;
    if (p.before && average > p.before.average * 0.92) {
      this.ratio = p.before.ratio;
      p.done = true;
    } else if (average > 22 && this.ratio > 1) {
      p.before = { average, ratio: this.ratio };
      this.ratio = Math.max(1, this.ratio * 0.75);
    } else {
      p.done = true;
      return;
    }
    this.resize(this.width, this.height);
  }

  // Build every shader up front, so nothing stutters the first time it appears.
  async warm() {
    const { renderer, scene, camera } = this;
    if (renderer.extensions.has('KHR_parallel_shader_compile')) await renderer.compileAsync(scene, camera);
    else renderer.compile(scene, camera);
    this.update(0);
    this.render();
  }

  // Cut straight to one act.
  show(index) {
    this.target = index;
    this.progress = index;
  }

  // --- Things visitors do -------------------------------------------------

  aim(x, y) {
    this.pointer.set((x / this.width) * 2 - 1, 1 - (y / this.height) * 2);
  }

  pick() {
    if (this.pack > 0.25) return null; // it's in the box
    this.ray.setFromCamera(this.pointer, this.camera);
    return this.body.pick(this.ray.ray);
  }

  pressAt(point) {
    this.press.target = 1;
    this.body.mesh.worldToLocal(v3.copy(point));
    const press = this.body.uniforms.uPress.value;
    press.set(v3.x, v3.y, v3.z, press.w);
  }

  release() {
    this.press.target = 0;
  }

  poke(point, strength = 1) {
    const { x, y, z } = this.body.mesh.worldToLocal(v3.copy(point));
    this.pokes.unshift({ x, y, z, age: 0, size: 0.085 * strength });
    this.pokes.length = Math.min(this.pokes.length, 4);
    this.squash.kick(-1.5 * strength);
    this.sway.kick(-clamp(x, -1, 1) * 2.4 * strength);
  }

  // The spot nearest the camera, for poking without a pointer.
  front() {
    return this.body.mesh.localToWorld(new Vector3(0.12, 0.1, 0.9));
  }

  // Where on the wall something appears to be, seen from the camera.
  behind(point) {
    const eye = this.camera.position;
    const k = (WALL_Z - eye.z) / (point.z - eye.z);
    return { x: eye.x + (point.x - eye.x) * k, y: eye.y + (point.y - eye.y) * k };
  }

  // Change an act's colours, and its words, with a wave that starts at `from`.
  recolour(index, world, from = null) {
    const act = this.acts[index];
    if (act.world === world) return;
    this.swap = { act: index, from: act.world, t: 0, at: from };
    act.world = world;
  }

  // --- Each frame ---------------------------------------------------------

  #dress(side, act, world, zoom) {
    const u = this.shared;
    const word = this.wall.word(world.text);
    u[`uWall${side}`].value.set(world.wall);
    u[`uWord${side}`].value.set(world.word);
    u[`tWord${side}`].value = word.texture;
    this.wall.frame(word, zoom, act.beside, act.band, u[`uFrame${side}`].value);
  }

  // Load one side of the paint job: A is what the body is, B what it's becoming.
  #paint(side, look, world) {
    const u = this.body.uniforms;
    u[`uLow${side}`].value.set(look.low || world.body);
    u[`uHigh${side}`].value.set(look.high || world.body);
    u[`uSkin${side}`].value.set(look.rough, look.metal, look.coat, look.soft);
    u[`uGel${side}`].value.set(look.clear, look.milk);
  }

  #skin(from, to, t) {
    const a = from.look;
    const b = to.look;
    const u = this.body.uniforms;
    this.#paint('A', a, from.worlds[from.world]);
    this.#paint('B', b, to.worlds[to.world]);
    u.uPour.value = smooth(0.1, 0.85, t);
    u.uBall.value = lerp(a.ball, b.ball, t);
    u.uSoft.value = lerp(a.give, b.give, t);
    const inner = b.inner || a.inner;
    if (inner) {
      u.uInnerColour.value.set(inner.colour);
      u.uInnerSkin.value.set(inner.rough, inner.metal, inner.coat, inner.soft);
    }
    this.shared.uLights.value.set(...a.lights.map((x, i) => lerp(x, b.lights[i], t)));
  }

  #place(act) {
    if (!act.box) return act.rest;
    const { x, y, z } = this.box.hold(this.pack, act.rest.scale / act.box.size);
    return { ...act.rest, x, y, z };
  }

  #pose(from, to, t) {
    const a = this.#place(from);
    const b = this.#place(to);
    const mix = (k) => lerp(a[k], b[k], t);
    const alive = this.calm ? 0 : 1 - this.pack;
    const wave = (speed, size, start = 0) => Math.sin(this.time * speed + start) * size * alive;
    const m = this.body.mesh;
    m.position.set(mix('x'), mix('y') + wave(0.9, 0.035), mix('z'));
    m.rotation.set(
      mix('rx') + this.spinX.value + wave(0.7, 0.04),
      mix('ry') + this.spinY.value + wave(0.5, 0.14) + Math.sin(t * Math.PI) * 0.9 * alive,
      mix('rz') + wave(0.6, 0.02, 1),
      'ZYX',
    );
    const size = mix('scale') * (1 - 0.12 * Math.sin(t * Math.PI));
    const sq = this.squash.value;
    m.scale.set(size * (1 - sq * 0.5), size * (1 + sq), size * (1 - sq * 0.5));
    m.updateMatrixWorld(true);
  }

  update(dt) {
    const { shared, acts, body } = this;
    const last = acts.length - 1;
    this.time += dt;
    // On a long jump, cut to the last act or so instead of strobing through them all.
    const gap = this.target - this.progress;
    if (Math.abs(gap) > 1.2) this.progress = this.target - Math.sign(gap) * 1.2;
    this.progress = chase(this.progress, this.target, 7, dt);
    if (Math.abs(this.progress - this.target) < 0.0005) this.progress = this.target;
    this.pack = chase(this.pack, this.packTarget, 9, dt);
    const p = clamp(this.progress, 0, last);
    const i = Math.min(Math.floor(p), last - 1);
    const f = p - i;
    const from = acts[i];
    const to = acts[i + 1];
    const t = smooth(0.12, 0.9, f);

    this.sway.target = clamp((this.target - this.progress) * 0.4, -0.25, 0.25);
    [this.squash, this.sway, this.press, this.spinX, this.spinY].forEach((s) => s.step(dt));
    this.pointerSmooth.lerp(this.pointer, 1 - Math.exp(-6 * dt));

    this.box?.update({
      rise: i + 1 === last ? smooth(0.42, 0.96, f) : 0,
      pack: this.pack,
      spot: acts[last].box,
      tilt: this.pointerSmooth,
      time: this.time,
      calm: this.calm,
      dt,
    });

    this.#skin(from, to, t);
    body.bend = this.sway.value * body.uniforms.uSoft.value;
    body.morph(from.form, to.form, t);
    this.#pose(from, to, t);
    body.syncNormals();

    // Lights first: the walls below tint the room.
    const { x: px, y: py } = this.pointerSmooth;
    shared.uKey.value.set(-3.4 + px * 1.5, 3.9 + py * 0.8, 4.6);
    this.camera.position.set(px * 0.22, py * 0.14, CAMERA_Z);
    this.camera.lookAt(0, 0, WALL_Z);
    this.camera.updateMatrixWorld();

    this.#walls(from, to, f, dt);

    this.shiver = chase(this.shiver, this.buzzLevel * (this.calm ? 0.25 : 1), 26, dt);
    shared.uBuzz.value = this.shiver;
    shared.uTime.value = this.calm ? 0 : this.time;
    shared.uClock.value = this.time;
    body.uniforms.uShiver.value = this.shiver;

    body.uniforms.uPress.value.w = this.press.value * 0.2;
    this.pokes.forEach((poke) => { poke.age += dt; });
    this.pokes = this.pokes.filter((poke) => poke.age < 2.2);
    for (let k = 0; k < 4; k++) {
      const poke = this.pokes[k];
      body.uniforms.uPokeSize.value[k] = poke ? poke.size : 0;
      if (poke) body.uniforms.uPoke.value[k].set(poke.x, poke.y, poke.z, poke.age);
    }

    this.#attach(i, f);
    if (this.curtain?.group.visible) this.#drapes(dt);
  }

  #drapes(dt) {
    const { uBrush, uHalf, uOpen, uPeek, uTime } = this.curtain.uniforms;
    const { x, y } = this.pointerSmooth;
    const push = clamp((this.pointer.x - x) * 1.6, -0.25, 0.25);
    uTime.value = this.time;
    uPeek.value = Math.max(0, this.peek.step(dt));
    uBrush.value.set(x * uHalf.value.x, y * uHalf.value.y, push, chase(uBrush.value.w, this.hand ? 1 : 0, 6, dt));
    if (!this.raising) return;
    uOpen.value = Math.min(1, uOpen.value + dt / 1.7);
    if (uOpen.value === 1) this.curtain.group.visible = false;
  }

  // Scrolling owns the wave that swaps walls. A colour change can borrow it.
  #walls(from, to, f, dt) {
    const { shared, body } = this;
    const { x: halfW, y: halfH } = shared.uWallHalf.value;
    const centre = this.behind(body.mesh.position);
    const far = Math.hypot(halfW + Math.abs(centre.x), halfH + Math.abs(centre.y)) + 0.7;
    const wipe = shared.uWipe.value;
    shared.uBuzzFrom.value.set(centre.x, centre.y);

    if (this.swap && f > 0.02 && f < 0.98) this.swap = null;
    if (this.swap) {
      const swap = this.swap;
      swap.t = Math.min(1, swap.t + dt / (this.calm ? 0.35 : 0.95));
      const act = this.acts[swap.act];
      const was = act.worlds[swap.from];
      const now = act.worlds[act.world];
      const at = swap.at || centre;
      this.#dress('A', act, was, 1);
      this.#dress('B', act, now, 1);
      this.#paint('A', act.look, was);
      this.#paint('B', act.look, now);
      body.uniforms.uPour.value = smooth(0, 0.7, swap.t);
      wipe.set(at.x, at.y, (1 - (1 - swap.t) ** 2.2) * far * 1.35, 1 - swap.t);
      shared.uRoom.value.set(was.wall).lerp(other.set(now.wall), smooth(0, 0.6, swap.t));
      if (swap.t > 0.3) this.onInk(now);
      if (swap.t >= 1) this.swap = null;
      return;
    }
    const a = from.worlds[from.world];
    const b = to.worlds[to.world];
    const zoom = smooth(0.1, 0.95, f);
    this.#dress('A', from, a, 1 + 0.08 * zoom);
    this.#dress('B', to, b, 0.9 + 0.1 * zoom);
    wipe.set(centre.x, centre.y, ease(clamp((f - 0.08) / 0.84)) * far, Math.sin(clamp((f - 0.05) / 0.9) * Math.PI));
    shared.uRoom.value.set(a.wall).lerp(other.set(b.wall), smooth(0.25, 0.8, f));
    this.onInk(f < 0.55 ? a : b);
  }

  // Buttons and caps sink away early and come out late.
  #attach(i, f) {
    const { shared, body } = this;
    shared.uFlame.value.w = 0;
    body.uniforms.uGlow.value = 0;
    this.acts.forEach((act, k) => {
      const show = k === i ? 1 - smooth(0.05, 0.3, f) : k === i + 1 ? smooth(0.74, 0.97, f) : 0;
      act.hardware.update(body, show);
      const lit = act.hardware.flame;
      if (!lit || show < 0.001) return;
      const flicker = this.calm ? 1 : 0.9 + 0.07 * Math.sin(this.time * 11) + 0.05 * Math.sin(this.time * 17.3 + 1);
      lit.pin.updateWorldMatrix(true, true);
      lit.flame.getWorldPosition(v3);
      shared.uFlame.value.set(v3.x, v3.y + 0.42, v3.z, show * flicker * 1.5);
      // Flames always point up, whichever way the candle leans.
      lit.flame.quaternion.copy(lit.flame.parent.getWorldQuaternion(lit.flame.quaternion).invert());
      lit.flame.material.uniforms.uShow.value = show;
      body.uniforms.uGlow.value = show * flicker * 0.75;
    });
  }

  render() {
    const { renderer, scene, camera, body, wall } = this;
    const swapped = [];
    const hide = [wall.mesh, this.curtain?.group].filter(Boolean).map((o) => [o, o.visible]);
    wall.renderShadow(renderer, () => {
      hide.forEach(([o]) => { o.visible = false; });
      scene.traverse((o) => {
        if (!o.isMesh) return;
        swapped.push([o, o.material, o.visible]);
        if (o.material.transparent) o.visible = false;
        o.material = o === body.mesh ? body.shadowMaterial : this.castMaterial;
      });
      renderer.render(scene, camera);
      swapped.forEach(([o, material, visible]) => {
        o.material = material;
        o.visible = visible;
      });
      hide.forEach(([o, visible]) => { o.visible = visible; });
    });
    renderer.clear();
    renderer.render(scene, camera);
  }
}
