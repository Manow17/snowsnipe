// In-match readouts. Quiet by default, loud only when something matters.

import { COOP, HEALTH, MATCH, STAMINA } from '../shared/config.js';
import { h } from './dom.js';

const WOUNDS = {
  arm: 'They got your arm. Your aim is shaky.', leg: 'They got your leg. You are limping.',
  torso: 'They got you in the chest.', head: '',
};

const ALARMS = ['Unseen', 'They are searching', 'Spotted'];

export class Hud {
  constructor() {
    const pips = () => Array.from({ length: MATCH.killsToWin }, () => h('i'));
    this.clock = h('div.clock');
    this.mine = h('div.side.mine', {}, h('span.name'), h('span.pips', {}, pips()));
    this.theirs = h('div.side.theirs', {}, h('span.pips', {}, pips()), h('span.name'));
    this.left = h('b');
    this.germans = h('div.side.germans', {}, this.left, h('span', {}, 'Germans left'));
    this.alert = h('div.alert', { role: 'status' }, h('i'), h('span'));
    this.hpFill = h('i');
    this.hpText = h('b');
    this.health = h('div.health', {}, this.hpText, h('div.bar', {}, this.hpFill));
    this.cloth = h('div.cloth');
    this.prompt = h('div.prompt', {}, h('kbd', {}, 'F'), h('span', {}, 'Wrap your wound'));
    this.breathFill = h('i');
    this.breath = h('div.breath', {}, this.breathFill);
    this.dot = h('div.dot');
    this.marker = h('div.marker', {}, h('i'), h('i'), h('i'), h('i'));
    this.bannerTitle = h('strong');
    this.bannerNote = h('span');
    this.bannerBox = h('div.banner', { role: 'status' }, this.bannerTitle, this.bannerNote);
    this.note = h('div.note', { role: 'status' });
    this.el = h('div.hud', {},
      this.top = h('header.score'), this.alert,
      this.dot, this.marker, this.bannerBox, this.note,
      h('footer', {}, h('div.vitals', {}, this.health, this.cloth), this.prompt), this.breath);
    this.timers = {};
  }

  // coop swaps your rival for the Germans still standing.
  reset(coop) {
    this.top.replaceChildren(this.mine, this.clock, coop ? this.germans : this.theirs);
    this.el.classList.toggle('coop', coop);
    this.cloth.replaceChildren(...Array.from({ length: coop ? COOP.bandages : HEALTH.bandages }, () => h('i')));
    this.coop = coop;
    for (const box of [this.bannerBox, this.note, this.marker]) box.classList.remove('on');
  }

  #flash(key, el, seconds) {
    clearTimeout(this.timers[key]);
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    this.timers[key] = setTimeout(() => el.classList.remove('on'), seconds * 1000);
  }

  banner(title, note, seconds) {
    this.bannerTitle.textContent = title;
    this.bannerNote.textContent = note;
    this.#flash('banner', this.bannerBox, seconds);
  }

  wound(part) { this.say(WOUNDS[part]); }

  say(text) {
    this.note.textContent = text;
    this.#flash('note', this.note, 3.6);
  }

  // 0 unseen, 1 searching, 2 spotted.
  alarm(level) {
    this.alert.dataset.level = level;
    this.alert.lastChild.textContent = ALARMS[level];
  }

  hitmarker(head) {
    this.marker.classList.toggle('head', head);
    this.#flash('marker', this.marker, 0.32);
  }

  // left: Germans still standing, or null in a duel.
  score(me, foe, left) {
    if (left !== null) this.left.textContent = left;
    for (const [side, p] of [[this.mine, me], [this.theirs, foe]]) {
      if (!p) continue;
      side.querySelector('.name').textContent = p.name;
      side.querySelectorAll('.pips i').forEach((pip, i) => pip.classList.toggle('on', i < p.kills));
    }
  }

  update({ me, controller, clock, phase }) {
    const left = Math.ceil(clock);
    this.clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    this.clock.classList.toggle('hurry', !this.coop && left <= 30);
    this.hpText.textContent = me.hp;
    this.hpFill.style.transform = `scaleX(${me.hp / HEALTH.max})`;
    this.health.classList.toggle('low', me.hp <= 20);
    [...this.cloth.children].forEach((c, i) => c.classList.toggle('used', i >= me.bandages));
    this.el.classList.toggle('dead', !me.alive);
    this.el.classList.toggle('over', phase === 'result');

    const canWrap = me.alive && me.wounds.length > 0 && me.bandages > 0 && phase === 'live';
    this.prompt.classList.toggle('on', canWrap || !!me.bandage);
    this.prompt.lastChild.textContent = me.bandage ? 'Stop wrapping' : 'Wrap your wound';
    this.prompt.style.setProperty('--done', me.bandage ? me.bandage.t : 0);

    const s = controller.stamina / STAMINA.max;
    this.breath.classList.toggle('on', me.alive && s < 0.995);
    this.breath.classList.toggle('out', controller.exhausted);
    this.breathFill.style.transform = `scaleX(${s})`;
    this.dot.classList.toggle('on', me.alive && controller.scopeK < 0.25 && !controller.sprint && !me.bandage && phase !== 'result');
  }
}
