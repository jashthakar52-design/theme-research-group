// The shop tiles. One small off-screen stage draws every product into its tile,
// and brings a tile to life while the mouse is over it.
import { $, $$, calm, shop, touch } from './page.js';
import { actsFor, loadStage } from './show.js';

export function createTiles(chosen) {
  const tiles = $$('[data-tile]')
    .map((element) => ({
      element,
      canvas: $('canvas', element),
      index: shop.products.findIndex((p) => p.id === element.dataset.tile),
    }))
    .filter((tile) => tile.canvas); // the rest have photos
  let stage = null;
  let live = null;
  let before = 0;

  // Keep the pictures clear of the captions.
  const rooms = (height) => shop.products.map((p) => {
    const words = $(`[data-tile="${p.id}"] .tile-words`);
    return { top: height * 0.04, bottom: height - words.offsetHeight };
  });

  function draw(tile, dt = 0) {
    const { clientWidth: width, clientHeight: height } = tile.canvas;
    if (!width) return;
    if (stage.width !== width || stage.height !== height) stage.resize(width, height, rooms(height));
    stage.show(tile.index);
    stage.update(dt);
    stage.render();
    const from = stage.canvas;
    if (tile.canvas.width !== from.width || tile.canvas.height !== from.height) {
      tile.canvas.width = from.width;
      tile.canvas.height = from.height;
    }
    tile.canvas.getContext('2d').drawImage(from, 0, 0);
    tile.canvas.classList.add('drawn');
  }

  const drawAll = () => tiles.forEach((tile) => tile !== live && draw(tile));

  function frame(now) {
    if (!live) return;
    draw(live, Math.min((now - before) / 1000, 0.1));
    before = now;
    requestAnimationFrame(frame);
  }

  function watch(tile) {
    const at = (event) => {
      const box = tile.canvas.getBoundingClientRect();
      stage.aim(event.clientX - box.left, event.clientY - box.top);
    };
    tile.element.addEventListener('pointerenter', (event) => {
      const idle = !live;
      live = tile;
      at(event);
      stage.squash.kick(-0.9);
      before = performance.now();
      if (idle) requestAnimationFrame(frame);
    });
    tile.element.addEventListener('pointermove', at);
    tile.element.addEventListener('pointerleave', () => { if (live === tile) live = null; });
  }

  async function start() {
    try {
      const Stage = await loadStage();
      stage = new Stage(document.createElement('canvas'), { acts: actsFor(shop.products), card: true, calm, lowPower: true });
      stage.acts.forEach((act, i) => { act.world = chosen[shop.products[i].id]; });
      stage.time = 1.2;
      const { clientWidth, clientHeight } = tiles[0].canvas;
      stage.resize(clientWidth, clientHeight, rooms(clientHeight));
      await stage.warm();
    } catch {
      return; // The tiles already show their names on their own colours.
    }
    drawAll();
    if (!touch && !calm) tiles.forEach(watch);
    let timer;
    addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(drawAll, 150);
    });
  }

  if (tiles.length) {
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      start();
    }, { rootMargin: '150% 0px' });
    near.observe($('.tiles'));
  }

  return {
    recolour(id, colour) {
      const tile = tiles.find((t) => t.element.dataset.tile === id);
      if (!stage || !tile) return;
      stage.acts[tile.index].world = colour;
      draw(tile);
    },
  };
}
