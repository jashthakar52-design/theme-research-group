// The age question. Yes is remembered on this device; no gets a polite goodbye.
import { $, root, wait } from './page.js';

export function createGate(showReady) {
  if (root.classList.contains('over18')) return;
  const gate = $('[data-gate]');
  const ask = $('[data-gate-ask]');
  const refused = $('[data-gate-refused]');
  const yes = $('[data-gate-yes]');
  let show = null;
  let answered = false;
  showReady.then((ready) => {
    show = ready;
    gate.classList.toggle('on-stage', Boolean(show?.curtained()));
  });

  gate.showModal();
  // Escape shouldn't be a way in, and neither should a phone's back gesture.
  gate.addEventListener('keydown', (event) => { if (event.key === 'Escape') event.preventDefault(); });
  gate.addEventListener('cancel', (event) => event.preventDefault());
  gate.addEventListener('close', () => { if (!answered) gate.showModal(); });

  const lean = (amount) => () => show?.peek(amount);
  yes.addEventListener('pointerenter', lean(0.34));
  yes.addEventListener('pointerleave', lean(0.05));
  yes.addEventListener('focus', () => { if (yes.matches(':focus-visible')) lean(0.34)(); });
  yes.addEventListener('blur', lean(0.05));

  yes.addEventListener('click', async () => {
    if (answered) return;
    answered = true;
    try {
      localStorage.setItem('over18', '1');
    } catch { /* Then we'll just ask again next time. */ }
    gate.classList.add('leaving');
    await Promise.race([showReady, wait(6000)]); // the curtain may still be on its way
    if (gate.classList.contains('on-stage')) {
      await show.raise();
    } else {
      gate.classList.add('open');
      await wait(400);
    }
    root.classList.add('over18');
    gate.close();
    await wait(600);
    show?.settle();
  });

  const turn = (away) => {
    ask.hidden = away;
    refused.hidden = !away;
    show?.peek(away ? 0 : 0.05);
    (away ? $('.gate-refused') : yes).focus();
  };
  $('[data-gate-no]').addEventListener('click', () => turn(true));
  $('[data-gate-undo]').addEventListener('click', () => turn(false));
}
