// Plays a vibration pattern. The picture follows it and so does the phone, if
// it has a motor and the browser allows it (Android does, iPhones don't).
import { $$, shop, touch } from './page.js';

export function createRhythm() {
  let playing = null; // { button, beat, length, start, timer }

  if (touch && navigator.vibrate) $$('[data-feel]').forEach((el) => { el.textContent = 'Feel it in your hand'; });

  function stop() {
    if (!playing) return;
    clearInterval(playing.timer);
    navigator.vibrate?.(0);
    playing.button.setAttribute('aria-pressed', 'false');
    playing = null;
  }

  function play(button) {
    const product = shop.products.find((p) => p.id === button.dataset.product);
    const { beat } = product.rhythms[button.dataset.rhythm];
    const length = beat.reduce((sum, ms) => sum + ms, 0);
    const buzz = () => navigator.vibrate?.(beat);
    button.style.setProperty('--length', `${length}ms`);
    button.setAttribute('aria-pressed', 'true');
    playing = { button, beat, length, start: performance.now(), timer: setInterval(buzz, length) };
    buzz();
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-rhythm]');
    if (!button) return;
    const same = playing?.button === button;
    stop();
    if (!same) play(button);
  });
  document.addEventListener('visibilitychange', () => document.hidden && stop());

  return {
    stop,
    get product() {
      return playing?.button.dataset.product;
    },
    // 1 while the motor is on, 0 in the gaps.
    level(now) {
      if (!playing) return 0;
      let at = (now - playing.start) % playing.length;
      for (let i = 0; i < playing.beat.length; i++) {
        at -= playing.beat[i];
        if (at < 0) return i % 2 ? 0 : 1;
      }
      return 0;
    },
  };
}
