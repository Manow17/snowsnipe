// Every map by name. Each one is built once and shared by the match, the bots and the renderer.

import { BattlefieldWorld } from './battlefield.js';
import { ForestWorld } from './forest.js';

const MAPS = { forest: ForestWorld, battlefield: BattlefieldWorld };
const built = new Map();

export function worldOf(name) {
  if (!built.has(name)) built.set(name, new MAPS[name]());
  return built.get(name);
}
