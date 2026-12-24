// How each shape is lit, finished and held. Colours come from products.yaml.
//
//   rough, metal, coat, soft   the surface
//   clear, milk, ball          for see-through things: how much, how cloudy, how thick
//   give                       how far it wobbles when poked: 0 is rigid
//   lights                     key, strip, rim, fill
//   turn                       resting angle, in radians
//   fill                       share of the free space it takes up
//   over                       room to leave on top for a cap, leaf or flame

const DAY = [1, 1, 1, 1];
const SATIN = { rough: 0.4, metal: 0, coat: 0.18, soft: 0.9, clear: 0, milk: 0, ball: 1, give: 0.55, lights: DAY, over: 0 };

const LOOKS = {
  peach: {
    ...SATIN, rough: 0.34, coat: 1, soft: 1, clear: 0.88, milk: 0.42, give: 1,
    low: '#ff2f55', high: '#ffb347',
    turn: [0.16, -0.3, -0.16], fill: 0.9, over: 0.3,
  },
  wand: { ...SATIN, turn: [0.12, -0.35, -0.5], fill: 0.95 },
  bullet: { ...SATIN, rough: 0.13, metal: 1, coat: 0, soft: 0, give: 0.12, turn: [0.3, -0.3, 0.55], fill: 0.74 },
  curve: { ...SATIN, turn: [0.1, -0.3, -0.18], fill: 0.8 },
  ring: { ...SATIN, rough: 0.34, coat: 0.35, give: 0.8, turn: [0.22, 0.62, -1.75], fill: 0.74 },
  bottle: {
    ...SATIN, rough: 0.05, coat: 1, soft: 0.2, clear: 0.97, milk: 0.05, ball: 0.72, give: 0.1,
    turn: [0.1, 0.5, -0.24], fill: 0.88, over: 0.42,
  },
  candle: {
    ...SATIN, rough: 0.22, coat: 0.9, soft: 0.1, give: 0.04,
    inner: { colour: '#ffe2b8', rough: 0.42, metal: 0, coat: 0.35, soft: 1 },
    lights: [0.4, 0.55, 0.45, 0.2],
    turn: [0.42, 0.35, 0.03], fill: 0.8, over: 0.4,
  },
  pebble: { ...SATIN, turn: [0.1, -0.45, -0.35], fill: 0.7 },
  plug: { ...SATIN, turn: [0.25, -0.4, 0.3], fill: 0.76 },
};

// The closing scene: the same peach, held over an open box. Box.js moves it.
LOOKS.parcel = { ...LOOKS.peach, turn: [0.1, -0.3, -0.1] };

export const lookFor = (name) => LOOKS[name] || LOOKS.bullet;
