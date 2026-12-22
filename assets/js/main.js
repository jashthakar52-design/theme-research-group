import { createBag } from './bag.js';
import { createGate } from './gate.js';
import { $, $$, money, shop, wear } from './page.js';
import { createRhythm } from './rhythm.js';
import { createShow } from './show.js';
import { createTiles } from './tiles.js';

$$('[data-price]').forEach((el) => { el.textContent = money(Number(el.dataset.price)); });

// Which colour of each product is picked. Everything starts on its first.
const chosen = Object.fromEntries(shop.products.map((p) => [p.id, 0]));
// Browsers remember radio buttons across a reload.
$$('[data-colour]').forEach((input) => { input.checked = input.value === '0'; });

const bag = createBag();
const rhythm = createRhythm();
const showReady = createShow(rhythm);
const tiles = createTiles(chosen);
createGate(showReady);

let show = null;
showReady.then((ready) => { show = ready; });

document.addEventListener('change', (event) => {
  const id = event.target.dataset?.colour;
  if (!id) return;
  const colour = Number(event.target.value);
  const world = shop.products.find((p) => p.id === id).colours[colour];
  chosen[id] = colour;
  $(`[data-colour-name="${id}"]`).textContent = world.name;
  wear(document.getElementById(id), world);
  wear($(`[data-tile="${id}"]`), world);
  show?.recolour(id, colour);
  tiles.recolour(id, colour);
});

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-add]');
  if (!button) return;
  const product = shop.products.find((p) => p.id === button.dataset.add);
  bag.add(product.id, product.colours[chosen[product.id]].name);
  // Say so on the button itself, then go back to normal.
  button.dataset.words ||= button.textContent;
  button.style.minWidth = `${button.offsetWidth}px`;
  button.textContent = 'Added';
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { button.textContent = button.dataset.words; }, 1400);
});
