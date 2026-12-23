import '@fontsource/bagel-fat-one/latin-400.css';
import '@fontsource-variable/gabarito';
import './ui/style.css';
import { installFog } from './engine/materials.js';
import { loadModels } from './engine/models.js';
import { Game } from './game.js';
import { h } from './ui/dom.js';

// Must run before any material compiles.
installFog();

const ui = document.querySelector('#ui');
const bar = h('i'), loading = h('main.loading', {}, h('h1.logo', {}, 'Snow', h('br'), 'snipe'), h('div.bar', { role: 'progressbar', ariaLabel: 'Loading' }, bar));
ui.replaceChildren(loading);
try {
  await loadModels((part) => { bar.style.transform = `scaleX(${part})`; });
} catch (error) {
  loading.lastChild.replaceWith(h('p.lede', { role: 'alert' }, 'Some models did not load. Check your internet and reload the page.'));
  throw error;
}
const game = new Game(document.querySelector('#view'), ui);

let last = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
  last = now;
  game.frame(dt);
}
requestAnimationFrame(tick);

if (import.meta.env.DEV) window.game = game;
