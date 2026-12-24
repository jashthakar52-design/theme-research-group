// Shader code shared by everything on the stage.
//
// STUDIO  A photo studio built from rectangles of light. Reflections are found by
//         shooting a ray at each softbox, so highlights stay crisp and slide over
//         the object the way they do on a real set.
// WALL    The coloured backdrop and its giant lettering, as a function. The wall
//         draws itself with it, and see-through objects call the same function to
//         work out what's behind them.

export const COMMON = /* glsl */ `
#define PI 3.14159265
precision highp float;

vec3 toSRGB(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
// Leaves mid-tones alone and rolls highlights off gently, so brand colours stay
// true and hot spots don't clip.
vec3 shoulder(vec3 c) {
  vec3 over = max(c - 0.62, 0.0);
  return min(c, 0.62) + 0.38 * (1.0 - exp(-over / 0.38));
}
float sq(float x) { return x * x; }
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

export const STUDIO = /* glsl */ `
uniform vec3 uRoom;    // light bounced off the wall
uniform vec4 uLights;  // key, strip, rim, fill
uniform vec3 uKey;     // key softbox position; it follows the pointer
uniform vec4 uFlame;   // candle flame: position, strength

float softbox(vec3 P, vec3 R, vec3 C, vec3 aim, vec2 h, float rough) {
  vec3 F = normalize(aim - C);
  vec3 X = normalize(cross(vec3(0.0, 1.0, 0.001), F));
  vec3 Y = cross(F, X);
  float facing = -dot(R, F);
  float t = dot(P - C, F) / max(facing, 1e-3);
  vec3 Q = P + R * t - C;
  vec2 q = vec2(dot(Q, X), dot(Q, Y));
  float corner = min(h.x, h.y) * 0.45;
  vec2 d = abs(q) - h + corner;
  float edge = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - corner;
  float blur = 0.05 + t * rough * rough * 1.7;
  float light = smoothstep(blur, -blur, edge);
  float area = 4.0 * h.x * h.y;
  light *= area / (area + 2.2 * blur * blur);
  light *= 1.0 - 0.32 * smoothstep(0.0, 1.0, length(q / h));
  return light * smoothstep(0.0, 0.18, facing) * step(0.0, t);
}

vec3 room(vec3 d) {
  float behind = smoothstep(-0.7, 0.8, -d.z);
  float up = d.y * 0.5 + 0.5;
  return uRoom * mix(0.24, 0.95, behind) * mix(0.6, 1.15, up);
}

vec3 lamps(vec3 P, vec3 R, float rough) {
  vec3 c = vec3(1.0, 0.985, 0.96) * 2.9 * uLights.x * softbox(P, R, uKey, vec3(0.0), vec2(1.9, 1.7), rough);
  c += vec3(0.96, 0.98, 1.0) * 2.3 * uLights.y * softbox(P, R, vec3(5.2, 0.4, 2.0), vec3(0.0), vec2(0.42, 3.4), rough);
  c += vec3(1.0) * 2.4 * uLights.z * softbox(P, R, vec3(-1.2, 5.6, -3.4), vec3(0.0), vec2(3.4, 0.8), rough);
  c += vec3(1.0) * 0.55 * uLights.w * softbox(P, R, vec3(-5.0, -2.6, 2.4), vec3(0.0), vec2(1.2, 2.2), rough);
  if (uFlame.w > 0.0) {
    vec3 L = uFlame.xyz - P;
    float spot = max(dot(normalize(L), R), 0.0);
    c += vec3(1.0, 0.62, 0.25) * uFlame.w * pow(spot, mix(420.0, 14.0, sqrt(rough))) * 2.2;
  }
  return c;
}

// Everything a surface at P sees when it looks along R.
vec3 studio(vec3 P, vec3 R, float rough) {
  return room(R) + lamps(P, R, rough);
}

// Polished metal is only as good as what's around it. These are the big white
// cards a photographer stands either side of anything chrome.
vec3 cards(vec3 P, vec3 R, float rough) {
  float power = max(uLights.x, 0.35);
  vec3 c = vec3(0.9) * softbox(P, R, vec3(-5.5, 0.6, 3.2), vec3(0.0), vec2(1.5, 4.2), rough + 0.12);
  c += vec3(0.75) * softbox(P, R, vec3(3.4, -1.6, 6.4), vec3(0.0), vec2(1.3, 3.4), rough + 0.16);
  c += vec3(0.2) + vec3(0.42) * smoothstep(-0.1, 0.9, R.y);
  return c * power;
}

float wrapped(vec3 N, vec3 L, float w) {
  return max((dot(N, normalize(L)) + w) / (1.0 + w), 0.0);
}

vec3 daylight(vec3 P, vec3 N, float wrap) {
  vec3 c = mix(vec3(dot(uRoom, vec3(0.333))), uRoom, 0.75) * (0.27 + 0.17 * N.y - 0.1 * N.z);
  c += vec3(1.0, 0.985, 0.96) * 0.92 * uLights.x * wrapped(N, uKey - P, wrap);
  c += vec3(0.95, 0.97, 1.0) * 0.26 * uLights.y * wrapped(N, vec3(5.2, 0.4, 2.0) - P, wrap);
  c += vec3(1.0) * 0.36 * uLights.z * wrapped(N, vec3(-1.2, 5.6, -3.4) - P, wrap);
  c += vec3(1.0) * 0.12 * uLights.w * wrapped(N, vec3(-5.0, -2.6, 2.4) - P, wrap);
  if (uFlame.w > 0.0) {
    vec3 L = uFlame.xyz - P;
    c += vec3(1.0, 0.52, 0.18) * uFlame.w * wrapped(N, L, 0.45) / (0.35 + dot(L, L) * 1.6);
  }
  return c;
}

// How much a surface reflects head-on and at a glance (Karis' fit).
vec2 reflectance(float rough, float NoV) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a + r.zw;
}

struct Skin { vec3 colour; float rough; float metal; float coat; float soft; };

// 'inside' is what shows through from behind, 'clear' how much of it.
vec3 lit(vec3 P, vec3 N, vec3 V, Skin m, float ao, vec3 inside, float clear) {
  float NoV = clamp(dot(N, V), 0.001, 1.0);
  vec3 R = reflect(-V, N);
  vec2 f = reflectance(m.rough, NoV);
  vec3 F0 = mix(vec3(0.04), m.colour, m.metal);

  vec3 light = daylight(P, N, 0.12 + 0.5 * m.soft);
  // Silicone lets a little light through: shadows keep their colour.
  vec3 deep = pow(max(m.colour, 1e-4), vec3(1.55));
  float dim = 1.0 - clamp(dot(light, vec3(0.333)), 0.0, 1.0);
  vec3 body = mix(m.colour, deep, m.soft * dim * 0.55) * light * (1.0 - m.metal);
  // A soft velvety lift at the edges, like satin silicone.
  body += m.colour * uRoom * m.soft * 0.4 * pow(1.0 - NoV, 3.0);

  body = mix(body * ao, inside, clear);

  vec3 seen = studio(P, R, m.rough);
  if (m.metal > 0.01) seen += cards(P, R, m.rough) * m.metal;
  vec3 c = body + seen * (F0 * f.x + f.y) * mix(ao, 1.0, 0.35);
  float glaze = (0.04 + 0.96 * pow(1.0 - NoV, 5.0)) * m.coat;
  return c * (1.0 - glaze) + studio(P, R, 0.04) * glaze * mix(ao, 1.0, 0.5);
}
`;

export const WALL = /* glsl */ `
uniform float uTime;
uniform vec2 uWallHalf;               // half size of the visible wall, world units
uniform float uWallZ;
uniform vec3 uWallA, uWallB;          // now and next
uniform vec3 uWordA, uWordB;
uniform sampler2D tWordA, tWordB;
uniform vec4 uFrameA, uFrameB;        // lettering: centre x, y, half width, half height
uniform vec4 uWipe;                   // centre x, y, radius, strength of the shock ring
uniform float uBuzz;                  // 0 to 1, how hard the product is vibrating
uniform vec2 uBuzzFrom;
uniform sampler2D tShadow;
uniform float uShade;

float word(sampler2D t, vec4 frame, vec2 w, float blur) {
  vec2 uv = (w - frame.xy) / frame.zw * 0.5 + 0.5;
  vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  return texture(t, uv, blur).r * inside.x * inside.y;
}

vec3 wallColour(vec2 w, float blur) {
  // Vibration travels out from the product and shakes the lettering.
  vec2 out1 = w - uBuzzFrom;
  float r1 = length(out1) + 1e-4;
  w += out1 / r1 * sin(r1 * 13.0 - uTime * 34.0) * 0.022 * uBuzz * exp(-r1 * 0.3);

  // The next world arrives as a ring spreading from the product.
  vec2 out2 = w - uWipe.xy;
  float r2 = length(out2) + 1e-4;
  float angle = atan(out2.y, out2.x);
  float wobble = (sin(angle * 5.0 + uTime * 1.7) + sin(angle * 3.0 - uTime * 2.3)) * 0.035 * uWipe.w;
  float edge = r2 - uWipe.z + wobble;
  float ring = exp(-sq(edge / 0.34)) * uWipe.w;
  w -= out2 / r2 * ring * 0.26;

  float aa = max(fwidth(edge), 0.004) + blur * 0.02;
  float next = smoothstep(aa, -aa, edge) * step(0.0001, uWipe.z);

  // A pool of light up and to the left. Peaks at 1 so walls match their hex codes.
  vec2 pool = w / uWallHalf - vec2(-0.25, 0.3);
  float light = 1.0 - 0.09 * dot(pool, pool);
  vec3 a = mix(uWallA, uWordA, word(tWordA, uFrameA, w, blur));
  vec3 b = mix(uWallB, uWordB, word(tWordB, uFrameB, w, blur));
  vec3 c = mix(a, b, next) * light;
  c *= 1.0 + ring * 0.16 * sign(-edge);

  // Shadows stay the colour of the wall instead of going grey.
  float sh = texture(tShadow, w / uWallHalf * 0.5 + 0.5).r * uShade;
  c *= mix(vec3(1.0), 0.32 + 0.5 * pow(max(mix(uWallA, uWallB, next), 0.0), vec3(0.8)), sh * 0.62);

  if (uFlame.w > 0.0) {
    vec2 f = w - uFlame.xy * 1.12;
    c += vec3(1.0, 0.42, 0.14) * uFlame.w * 0.34 * exp(-dot(f, f) * 0.42);
  }
  return c;
}
`;
