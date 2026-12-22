// The bag. It lives in the visitor's own browser and goes nowhere until they
// press the order button, which opens a ready-written message to the shop.
import { $, money, root, say, shop, wear } from './page.js';

const KEY = 'bag';
const MOST = 20; // of any one thing

const productOf = (line) => shop.products.find((p) => p.id === line.id);
const colourOf = (line) => productOf(line).colours.find((c) => c.name === line.colour);

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) || [];
    // Drop anything that has since left the shop.
    return saved.filter((line) => productOf(line) && colourOf(line) && line.count > 0);
  } catch {
    return [];
  }
}

export function createBag() {
  const dialog = $('[data-bag]');
  const list = $('[data-bag-lines]');
  const template = $('[data-bag-line]');
  const count = $('[data-bag-count]');
  const order = $('[data-order]');
  const copy = $('[data-copy]');
  let lines = load();

  const total = () => lines.reduce((sum, line) => sum + productOf(line).price * line.count, 0);
  const label = (line) => (productOf(line).colours.length > 1 ? `${productOf(line).name}, ${line.colour}` : productOf(line).name);

  function message() {
    return [
      `Hi ${shop.name}, I'd like to order:`,
      '',
      ...lines.map((line) => `${line.count} x ${label(line)}: ${money(productOf(line).price * line.count)}`),
      '',
      `Total: ${money(total())}`,
      '',
      'Name:',
      'Address:',
    ].join('\n');
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(lines));
    } catch { /* Private windows can refuse. The bag still works until they leave. */ }
    draw();
  }

  function change(line, by) {
    line.count = Math.min(MOST, line.count + by);
    if (line.count < 1) {
      lines = lines.filter((other) => other !== line);
      say(`${label(line)} removed`);
    } else {
      say(`${label(line)}: ${line.count}`);
    }
    save();
  }

  function row(line, index) {
    const product = productOf(line);
    const item = template.content.cloneNode(true).firstElementChild;
    wear($('.chip', item), colourOf(line));
    $('strong', item).textContent = product.name;
    $('.bag-colour', item).textContent = product.colours.length > 1 ? line.colour : product.kind;
    $('.line-price', item).textContent = money(product.price * line.count);
    $('output', item).textContent = line.count;
    const less = $('[data-less]', item);
    const more = $('[data-more]', item);
    less.setAttribute('aria-label', line.count > 1 ? `One less ${label(line)}` : `Remove ${label(line)}`);
    more.setAttribute('aria-label', `One more ${label(line)}`);
    more.disabled = line.count >= MOST;
    // Redrawing replaces the buttons, so put focus back where it was.
    const press = (by, which) => () => {
      change(line, by);
      const next = list.children[Math.min(index, list.children.length - 1)];
      const button = next && ($(`${which}:not(:disabled)`, next) || $('[data-less]', next));
      (button || $('[data-bag-close]')).focus();
    };
    less.addEventListener('click', press(-1, '[data-less]'));
    more.addEventListener('click', press(1, '[data-more]'));
    return item;
  }

  function draw() {
    const items = lines.reduce((sum, line) => sum + line.count, 0);
    count.textContent = items;
    $('[data-bag-count-words]').textContent = `, ${items} ${items === 1 ? 'item' : 'items'}`;
    list.replaceChildren(...lines.map(row));
    list.hidden = !items;
    $('[data-bag-empty]').hidden = items > 0;
    $('[data-bag-foot]').hidden = !items;
    $('[data-bag-total]').textContent = money(total());

    if (!order) return;
    const subject = encodeURIComponent(`Order for ${shop.name}`);
    // Mail apps want Windows line endings.
    const body = encodeURIComponent(message().replaceAll('\n', '\r\n'));
    order.href = `mailto:${shop.orders.email}?subject=${subject}&body=${body}`;
  }

  // For anyone without an email app set up on this device.
  copy?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(message());
      copy.textContent = `Copied. Send it to ${shop.orders.email}`;
    } catch {
      copy.textContent = `Email us at ${shop.orders.email}`;
    }
    say(copy.textContent);
  });

  $('[data-bag-open]').addEventListener('click', () => dialog.showModal());
  $('[data-bag-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close(); // the space around the bag
  });
  // The page behind stays put. Hiding its scrollbar instead would make it jump.
  dialog.addEventListener('wheel', (event) => {
    if (!list.contains(event.target)) event.preventDefault();
  }, { passive: false });
  // Keep two open tabs in step.
  addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    lines = load();
    draw();
  });
  draw();
  root.classList.add('has-bag');

  return {
    add(id, colour) {
      const found = lines.find((line) => line.id === id && line.colour === colour);
      if (found) found.count = Math.min(MOST, found.count + 1);
      else lines.push({ id, colour, count: 1 });
      save();
      say(`${label(found || lines[lines.length - 1])} added to your bag`);
      count.classList.remove('gulp');
      void count.offsetWidth; // restart the animation
      count.classList.add('gulp');
    },
  };
}
