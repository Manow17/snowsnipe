// Every screen that is not the 3D world: menu, lobby, pause, result.

import { COOP, DEFAULT_LOOKS, GAMES, LOOK_OPTIONS, MATCH, POSES, sanitizeLook } from '../shared/config.js';
import { PALETTE } from '../palette.js';
import { h } from './dom.js';
import { Hud } from './hud.js';

const LABELS = {
  slots: { jacket: 'Jacket', hat: 'Hat', hair: 'Hair', beard: 'Beard', extra: 'Extra' },
  none: 'None', tophat: 'Top hat', flattop: 'Flat top', holdout: 'Hold it out', shoulder: 'On the shoulder', aim: 'Take aim', kneel: 'Kneel',
  flex: 'Flex', lean: 'Lean on it', dance: 'Dance', ready: 'At ease',
};
const label = (id) => LABELS[id] ?? id[0].toUpperCase() + id.slice(1);

const GAME_NAMES = {
  forest: ['Forest duel', 'You against your friend in the snow. First to three.'],
  field: ['Battlefield duel', 'You against your friend in a ruined war zone. First to three.'],
  coop: ['Hunt the Germans', `Side by side behind enemy lines. Take out all ${COOP.soldiers[1]} of them, or ${COOP.soldiers[0]} if you go alone.`],
};

const CONTROLS = [
  ['W A S D', 'Move'], ['Shift', 'Sprint, or hold your breath while scoped'], ['C', 'Crouch'], ['Z', 'Lie down'], ['Space', 'Jump, or climb out of a crack'],
  ['Left click', 'Shoot'], ['Right click', 'Look through the scope'], ['Scroll', 'Zoom the scope'], ['F', 'Wrap your wound'], ['Esc', 'Pause'],
];

export class UI {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    // First visit: a random outfit, so two new players rarely match.
    const jacket = LOOK_OPTIONS.jacket[Math.floor(Math.random() * LOOK_OPTIONS.jacket.length)];
    const outfit = DEFAULT_LOOKS[Math.floor(Math.random() * DEFAULT_LOOKS.length)];
    this.look = sanitizeLook(read('look'), { ...outfit, jacket });
    this.name = read('name') ?? '';
    this.hud = new Hud();
    this.invited = new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 4) ?? '';
    this.toasts = h('div.toasts', { role: 'status' });
    this.showMenu();
    root.addEventListener('click', (e) => { if (e.target.closest('button')) game.audio.play('ui_click', { gain: 0.35 }); });
  }

  #screen(...nodes) {
    this.overlay = null;
    this.root.replaceChildren(...nodes, this.toasts);
  }

  toast(text) {
    const t = h('div.toast', {}, text);
    this.toasts.append(t);
    setTimeout(() => t.remove(), 3200);
  }

  // ---------------------------------------------------------------- menu

  showMenu(problem = '') {
    const name = h('input', { value: this.name, maxLength: 14, placeholder: 'Snowman', id: 'name', autocomplete: 'off', spellcheck: false });
    const code = h('input.code', { value: this.invited, maxLength: 4, placeholder: 'ABCD', id: 'code', autocomplete: 'off', spellcheck: false });
    code.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''); });
    const go = (room) => {
      this.name = name.value.trim();
      write('name', this.name);
      panel.querySelectorAll('button, input').forEach((el) => { el.disabled = true; });
      warn.className = 'hint';
      warn.textContent = room ? 'Looking for your friend' : 'Opening your room';
      this.game.join(this.name, room);
    };
    const join = (e) => {
      e.preventDefault();
      if (code.value.length === 4) go(code.value);
      else { code.focus(); warn.textContent = 'Room codes are four letters.'; }
    };
    const warn = h('p.warn', { role: 'alert' }, problem);
    const panel = h('div.panel.stack', {},
      h('label', { htmlFor: 'name' }, 'Your name'), name,
      this.invited ? null : h('button.primary', { onclick: () => go('') }, 'Make a room'),
      h('form.join', { onsubmit: join },
        h('label', { htmlFor: 'code' }, this.invited ? 'You were invited to' : 'Or join a friend'),
        h('div.row', {}, code, h(this.invited ? 'button.primary' : 'button', { type: 'submit' }, 'Join'))),
      this.invited ? h('button.quiet', { onclick: () => { this.#forgetInvite(); this.showMenu(); } }, 'Make my own room instead') : null,
      warn);
    this.#screen(h('main.menu', {},
      h('h1.logo', {}, 'Snow', h('br'), 'snipe'),
      h('p.lede', {}, 'Duel a friend in the snow, or hunt the Germans together.'),
      panel));
  }

  #forgetInvite() {
    this.invited = '';
    history.replaceState(null, '', location.pathname);
  }

  // ---------------------------------------------------------------- lobby

  // code is null when this browser is offline: practising works, inviting does not.
  showLobby(code) {
    this.code = code;
    if (code) {
      this.invited = code;
      history.replaceState(null, '', `?room=${code}`);
    }

    this.roster = h('ul.roster');
    this.games = h('div.games', { role: 'group', ariaLabel: 'Game' }, Object.keys(GAMES).map((game) => h('button', { value: game, onclick: () => this.game.net.send('game', { game }) }, GAME_NAMES[game][0])));
    this.gameNote = h('p.hint');
    this.readyButton = h('button.primary.big', { onclick: () => this.game.net.send('ready', { on: !this.isReady }) }, 'Ready');
    this.botButton = h('button', { onclick: () => this.game.net.send('bot') }, 'Practise with a bot');
    this.poseRow = h('div.poses', { role: 'group', ariaLabel: 'Pose' }, POSES.map((pose) => h('button', { value: pose, onclick: () => this.game.net.send('pose', { pose }) }, label(pose))));

    const link = `${location.origin}${location.pathname}?room=${code}`;
    const copy = h('button', {
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(link);
          copy.textContent = 'Link copied';
          setTimeout(() => { copy.textContent = 'Copy invite link'; }, 1800);
        } catch {
          copy.replaceWith(h('input', { value: link, readOnly: true, onfocus: (e) => e.target.select() }));
        }
      },
    }, 'Copy invite link');
    const invite = code
      ? [h('div.code-line', {}, h('span', {}, 'Room'), h('strong', {}, code)), copy]
      : h('p.hint', {}, 'You are offline, so friends cannot join. You can still practise.');

    this.#screen(h('main.lobby', {},
      h('section.panel.room', {},
        h('h1.logo.small', {}, 'Snowsnipe'),
        invite, this.roster, this.games, this.gameNote,
        h('button.quiet', { onclick: () => { this.#forgetInvite(); this.game.leave(); } }, 'Leave')),
      this.#wardrobe(),
      h('section.bottom', {}, this.poseRow, h('div.row.actions', {}, this.botButton, this.readyButton))));
  }

  #wardrobe() {
    const change = (slot, value) => {
      this.look = { ...this.look, [slot]: value };
      write('look', this.look);
      this.game.net.send('look', { look: this.look });
      paint();
    };
    const step = (slot, by) => {
      const list = LOOK_OPTIONS[slot];
      change(slot, list[(list.indexOf(this.look[slot]) + by + list.length) % list.length]);
    };
    const values = {};
    const swatches = LOOK_OPTIONS.jacket.map((id) => h('button.swatch', { value: id, title: label(id), ariaLabel: `${label(id)} jacket`, style: `--c:${PALETTE.jacket[id][0]}`, onclick: () => change('jacket', id) }));
    const rows = ['hat', 'hair', 'beard', 'extra'].map((slot) => h('div.pick', {},
      h('span.slot', {}, LABELS.slots[slot]),
      h('button.arrow', { ariaLabel: `Previous ${slot}`, onclick: () => step(slot, -1) }, '‹'),
      (values[slot] = h('output', {})),
      h('button.arrow', { ariaLabel: `Next ${slot}`, onclick: () => step(slot, 1) }, '›')));
    const paint = () => {
      for (const slot of Object.keys(values)) values[slot].textContent = label(this.look[slot]);
      swatches.forEach((s) => s.setAttribute('aria-pressed', s.value === this.look.jacket));
    };
    paint();
    const shuffle = () => {
      for (const slot of Object.keys(LOOK_OPTIONS)) change(slot, LOOK_OPTIONS[slot][Math.floor(Math.random() * LOOK_OPTIONS[slot].length)]);
    };
    return h('section.panel.wardrobe', {}, h('h2', {}, 'Dress your guy'), h('div.swatches', {}, swatches), rows, h('button.quiet', { onclick: shuffle }, 'Surprise me'));
  }

  updateLobby(players, me, game) {
    if (!this.roster?.isConnected) this.showLobby(this.code);
    const mine = players.find((p) => p.id === me), { coop } = GAMES[game];
    for (const b of this.games.children) b.setAttribute('aria-pressed', b.value === game);
    this.gameNote.textContent = GAME_NAMES[game][1];
    this.isReady = mine.ready;
    this.roster.replaceChildren(
      ...players.map((p) => h('li', {}, h('span.who', {}, p.name + (p.id === me ? ' (you)' : '')), h(p.ready ? 'span.state.on' : 'span.state', {}, p.ready ? 'Ready' : 'Getting dressed'))),
      ...(players.length < 2 ? [h('li.empty', {}, coop ? 'Your friend can still join' : 'Waiting for your friend')] : []));
    this.readyButton.textContent = mine.ready ? 'Not ready' : 'Ready';
    this.readyButton.disabled = !coop && players.length < 2;
    this.botButton.hidden = coop || players.length > 1;
    for (const b of this.poseRow.children) b.setAttribute('aria-pressed', b.value === mine.pose);
  }

  // ---------------------------------------------------------------- match

  showHud(coop) {
    this.hud.reset(coop);
    this.#screen(this.hud.el);
  }

  setPaused(on) {
    if (on && this.overlay) return;
    this.overlay?.remove();
    this.overlay = null;
    if (!on) return;
    const { input, audio } = this.game;
    const slider = (text, min, max, value, set) => h('label.slider', {}, h('span', {}, text), h('input', { type: 'range', min, max, step: 0.05, value, oninput: (e) => set(Number(e.target.value)) }));
    this.overlay = h('div.veil', {}, h('div.panel.stack.pause', {},
      h('h2', {}, 'Paused, but they can still see you'),
      h('button.primary.big', { onclick: () => input.lock() }, 'Back to the hunt'),
      h('dl.keys', {}, CONTROLS.map(([key, what]) => [h('dt', {}, key), h('dd', {}, what)])),
      slider('Mouse speed', 0.2, 3, input.sensitivity, (v) => input.setSensitivity(v)),
      slider('Volume', 0, 1, audio.volume, (v) => audio.setVolume(v)),
      h('button.quiet', { onclick: () => this.game.leave() }, 'Leave match')));
    this.root.append(this.overlay);
  }

  // wait: seconds until everyone is back in the lobby.
  showResult({ outcome, coop, me, other, wait, ...battle }) {
    this.overlay?.remove();
    const count = h('span', {}, String(Math.round(wait)));
    const tick = setInterval(() => {
      count.textContent = String(Math.max(0, Number(count.textContent) - 1));
      if (!count.isConnected) clearInterval(tick);
    }, 1000);
    const { title, score, why } = coop ? battleReport(outcome, me, other, battle) : duelReport(outcome, me, other);
    this.overlay = h(`div.veil.result.${outcome}`, {}, h('div.panel.stack', {},
      h('h1.logo', {}, title), h('p.final', {}, score), h('p', {}, why),
      h('button.primary.big', { onclick: () => this.game.net.send('lobby') }, 'Back to the lobby'),
      h('p.hint', {}, 'Heading back in ', count)));
    this.root.append(this.overlay);
  }
}

const big = (n) => h('b', {}, String(n));

function duelReport(outcome, me, foe) {
  return {
    title: { win: 'You win', lose: `${foe.name} wins`, draw: 'Nobody wins' }[outcome],
    score: [big(me.kills), ' to ', big(foe.kills)],
    why: outcome === 'draw' ? 'Time ran out with no one ahead.' : Math.max(me.kills, foe.kills) >= MATCH.killsToWin ? 'First to three kills.' : 'Ahead when the five minutes ran out.',
  };
}

function battleReport(outcome, me, mate, { standing, germans, clock }) {
  const time = `${Math.floor(clock / 60)}:${String(Math.floor(clock % 60)).padStart(2, '0')}`;
  return {
    title: outcome === 'win' ? 'All clear' : 'They got you',
    score: mate ? ['You ', big(me.kills), ` ${mate.name} `, big(mate.kills)] : [big(me.kills), ' down'],
    why: outcome === 'win' ? `All ${germans} Germans taken out in ${time}.` : `${standing} of ${germans} Germans were still standing.`,
  };
}

function read(key) {
  try { return JSON.parse(localStorage.getItem(`snowsnipe.${key}`)); } catch { return null; }
}
function write(key, value) { localStorage.setItem(`snowsnipe.${key}`, JSON.stringify(value)); }
