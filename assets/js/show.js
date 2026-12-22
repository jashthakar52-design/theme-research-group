// Runs the 3D stage and ties it to the page: scrolling, touch, colours, rhythm.
// If the 3D can't run, the page stays a plain, colourful shop.
import { $, $$, calm, root, say, shop, touch, wait, wear } from './page.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const themeColour = $('meta[name="theme-color"]');

export function actsFor(products) {
  return products.map((p) => ({
    shape: p.shape,
    worlds: p.colours.map((c) => ({ ...c, text: p.name.toLowerCase() })),
  }));
}

export async function loadStage() {
  const [{ Stage }] = await Promise.all([import(shop.stage), document.fonts.load('100px Shrikhand')]);
  return Stage;
}

export async function createShow(rhythm) {
  const show = $('[data-show]');
  const canvas = $('[data-stage]');
  const sections = $$('[data-act]');
  const panels = sections.map((section) => $('[data-panel]', section));
  const pins = sections.map((section) => section.firstElementChild);
  const last = sections.length - 1;

  let stage;
  let wearing; // the world whose colours the page has on
  let tops = []; // where each section starts, and how tall it is
  let heights = [];
  let view = 1;

  try {
    // If WebGL isn't here at all, skip straight to the plain shop without the
    // three.js error log.
    const probe = document.createElement('canvas');
    if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('No WebGL');
    const Stage = await loadStage();
    stage = new Stage(canvas, {
      acts: [
        { shape: 'peach', beside: 0.84, worlds: shop.hero },
        ...actsFor(shop.products),
        { shape: 'peach', look: 'parcel', beside: 0.5, worlds: [{ ...shop.box, text: shop.box.name.toLowerCase() }] },
      ],
      calm,
      lowPower: touch,
      onInk: colourPage,
    });
    stage.curtain.group.visible = !root.classList.contains('over18') && !calm;
    fit();
    await stage.warm();
  } catch (error) {
    console.warn('No 3D on this device, showing the plain shop.', error);
    root.classList.add('no-stage');
    return null;
  }

  // The header, bag button and the browser's own bars match the wall.
  function colourPage(world) {
    if (world === wearing) return;
    wearing = world;
    wear(document.body, world);
    themeColour.content = world.wall;
  }

  // --- Scrolling: each section is one act -------------------------------

  function fit() {
    // Phones hide their address bar on the way down. Measuring the pinned part
    // keeps everything still when they do.
    view = pins[0].offsetHeight;
    tops = sections.map((section) => section.offsetTop);
    heights = sections.map((section) => section.offsetHeight);
    // Keep each product clear of the header and of its own words.
    const header = $('.top');
    const rooms = panels.map((panel) => ({
      top: view > 560 ? header.offsetHeight * (innerWidth < 832 ? 0.9 : 0.4) : 8,
      bottom: view - panel.offsetHeight - 10,
    }));
    stage.resize(canvas.clientWidth, canvas.clientHeight, rooms);
    follow();
  }

  function follow() {
    const y = scrollY - show.offsetTop;
    let k = last;
    while (k > 0 && y < tops[k]) k--;
    // A section holds still for its extra height, then one screen of scrolling
    // turns it into the next.
    const into = y - tops[k];
    const rest = heights[k] - view;
    stage.target = k === last ? last : k + clamp((into - rest) / view);
    stage.packTarget = k === last ? clamp(into / (rest * 0.8)) : 0;
    panels.forEach((panel, i) => {
      const far = Math.abs(stage.target - i);
      const near = clamp((0.36 - far) / 0.26);
      if (panel.near === near) return;
      panel.near = near;
      // Faded, not hidden: keyboards and screen readers still need to get there.
      panel.style.setProperty('--near', near.toFixed(3));
      panel.style.pointerEvents = near ? '' : 'none';
    });
    if (rhythm.product && sections[Math.round(stage.target)].id !== rhythm.product) rhythm.stop();
  }

  let y = scrollY;
  let heading = 1; // 1 for down, -1 for up
  addEventListener('scroll', () => {
    heading = Math.sign(scrollY - y) || heading;
    y = scrollY;
    follow();
  }, { passive: true });

  // Stop halfway through a melt and it finishes by itself, whichever way you were
  // going. (CSS scroll snapping pulls people back instead, and never lets go of
  // anyone who scrolls one notch at a time.)
  addEventListener('scrollend', () => {
    const k = Math.floor(stage.target);
    if (k === stage.target) return;
    const next = heading > 0 ? tops[k + 1] : tops[k] + heights[k] - view;
    scrollTo({ top: show.offsetTop + next, behavior: calm ? 'instant' : 'smooth' });
  });

  // Tabbing to a product brings its turn round.
  show.addEventListener('focusin', (event) => {
    const k = sections.indexOf(event.target.closest('[data-act]'));
    if (k < 0 || Math.round(stage.target) === k || !event.target.matches(':focus-visible')) return;
    scrollTo({ top: show.offsetTop + tops[k], behavior: 'instant' });
  });

  addEventListener('resize', fit);
  document.fonts.ready.then(fit);

  // --- Drawing: only while the show is on screen --------------------------

  let running = false;
  let before = 0;
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const ms = now - before;
    before = now;
    stage.keepPace(ms);
    stage.buzzLevel = rhythm.level(now);
    stage.update(clamp(ms / 1000, 0, 0.1));
    stage.render();
  }
  new IntersectionObserver(([entry]) => {
    root.classList.toggle('past', !entry.isIntersecting);
    if (entry.isIntersecting === running) return;
    running = entry.isIntersecting;
    themeColour.content = running ? wearing.wall : getComputedStyle(root).getPropertyValue('--plum');
    before = performance.now();
    if (running) requestAnimationFrame(frame);
    else rhythm.stop();
  }, { rootMargin: '-1px 0px' }).observe(show); // so that just touching the edge doesn't count

  // --- Touching things ----------------------------------------------------

  const quiet = 'a, button, input, label, dialog, .panel > *';
  let held = null; // { id, x, y, moved }
  let said = 0;

  // The peach has something to say each time.
  function poke(point) {
    stage.poke(point);
    navigator.vibrate?.(12);
    if (Math.round(stage.target) !== 0) return;
    said = (said + 1) % shop.hero.length;
    stage.recolour(0, said, stage.behind(point));
    say(shop.hero[said].text);
  }

  show.addEventListener('pointerdown', (event) => {
    if (event.button || event.target.closest(quiet)) return;
    stage.aim(event.clientX, event.clientY);
    const point = stage.pick();
    if (!point) return;
    held = { id: event.pointerId, x: event.clientX, y: event.clientY, point, moved: 0 };
    stage.pressAt(point);
    show.classList.add('held');
  });
  addEventListener('pointermove', (event) => {
    if (!event.isPrimary) return;
    stage.aim(event.clientX, event.clientY);
    stage.hand = true;
    if (held?.id === event.pointerId) {
      const dx = event.clientX - held.x;
      const dy = event.clientY - held.y;
      held.moved = Math.max(held.moved, Math.hypot(dx, dy));
      stage.spinY.target = (dx / stage.width) * 5;
      if (event.pointerType === 'mouse') stage.spinX.target = clamp((dy / stage.height) * 3, -1, 1);
    } else if (event.pointerType === 'mouse' && running) {
      const over = !event.target.closest?.(quiet) && Boolean(stage.pick());
      show.classList.toggle('over', over);
    }
  });
  function letGo(event) {
    if (held?.id !== event.pointerId) return;
    // A tap pokes. A drag just spins, and springs back.
    if (event.type === 'pointerup' && held.moved < 12) poke(held.point);
    else stage.squash.kick(-0.5);
    held = null;
    stage.release();
    stage.spinX.target = 0;
    stage.spinY.target = 0;
    show.classList.remove('held');
  }
  addEventListener('pointerup', letGo);
  addEventListener('pointercancel', letGo);
  root.addEventListener('pointerleave', () => {
    stage.pointer.set(0, 0);
    stage.hand = false;
  });
  $('[data-poke]').addEventListener('click', () => poke(stage.front()));

  // Until someone touches the peach, it fidgets.
  async function fidget() {
    while (!calm) {
      await wait(3800);
      if (said) return;
      if (running && !held && stage.target === 0 && !document.hidden) stage.squash.kick(-0.9);
    }
  }

  root.classList.add('staged');
  if (root.classList.contains('over18')) {
    stage.curtain.group.visible = false; // they may have answered while this loaded
    settle();
  }

  function settle() {
    root.classList.add('settled');
    fidget();
  }

  return {
    // The age question lifts the hem when someone leans towards "yes".
    peek(amount) {
      stage.peek.target = amount;
    },
    // Is the 3D curtain up, and filling the screen? It isn't if the page opened
    // further down, or if the visitor asked for less motion.
    curtained() {
      const { top, bottom } = canvas.getBoundingClientRect();
      return stage.curtain.group.visible && top <= 0 && bottom >= innerHeight;
    },
    // Opens the curtain. Resolves when there's enough of a gap to start reading.
    async raise() {
      stage.raising = true;
      await wait(750);
    },
    settle,
    recolour(id, colour) {
      stage.recolour(shop.products.findIndex((p) => p.id === id) + 1, colour);
    },
  };
}
