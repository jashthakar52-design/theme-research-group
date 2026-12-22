// A weight on a spring. Everything that wobbles uses one of these.
export class Spring {
  constructor(stiffness, damping, value = 0) {
    this.k = stiffness;
    this.c = damping;
    this.value = value;
    this.target = value;
    this.speed = 0;
  }
  kick(v) {
    this.speed += v;
  }
  step(dt) {
    // Small fixed steps keep stiff springs stable when frames are slow.
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      this.speed += ((this.target - this.value) * this.k - this.speed * this.c) * h;
      this.value += this.speed * h;
    }
    return this.value;
  }
  settle() {
    this.value = this.target;
    this.speed = 0;
  }
}

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
// Frame-rate independent "move a bit closer each frame".
export const chase = (from, to, rate, dt) => lerp(from, to, 1 - Math.exp(-rate * dt));
