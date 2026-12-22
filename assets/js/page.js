// Small things every part of the page uses.

export const shop = JSON.parse(document.getElementById('shop-data').textContent);
export const root = document.documentElement;

export const $ = (selector, from = document) => from.querySelector(selector);
export const $$ = (selector, from = document) => [...from.querySelectorAll(selector)];

export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const touch = matchMedia('(pointer: coarse)').matches;

export function money(amount) {
  const digits = Number.isInteger(amount) ? 0 : 2;
  const { symbol, locale } = shop.currency;
  return symbol + amount.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// Tells screen readers about something that just changed.
export function say(text) {
  $('[data-say]').textContent = text;
}

export function wear(element, world) {
  for (const key of ['wall', 'word', 'ink', 'body']) {
    if (world[key]) element.style.setProperty(`--${key}`, world[key]);
  }
}

export const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
