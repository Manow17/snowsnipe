# Snowsnipe

A 1v1 sniper duel in a snowy spruce forest. Five minutes, first to three kills.

**Play it: https://manow17.github.io/snowsnipe/**

## Play with a friend

1. Press **Make a room**, then **Copy invite link**, and send it. A room code works too.
2. Your friend opens the link and presses **Join**. You both press **Ready**.

The player who made the room runs the match in their browser, so they have to keep the game open. No friend online? Press **Practise with a bot**.

The two browsers talk directly to each other, so there is no game server. The free [PeerJS](https://peerjs.com) service only introduces them. As with any direct connection, both players' IP addresses are visible to each other. Some strict work or school networks block it.

## Controls

| Key | Does |
| --- | --- |
| W A S D | Move |
| Shift | Sprint, or hold your breath while scoped |
| C / Z | Crouch / lie down |
| Space | Jump, or climb out of a crack |
| Left / right click | Shoot / scope |
| Scroll | Zoom the scope |
| F | Wrap your wound |
| Esc | Pause, mouse speed, volume |

Heads kill at once. Chest, arms and legs cost 45 health. A hurt arm shakes your aim, a hurt leg makes you limp, and a bandage fixes both. Lying down is nearly silent.

## Run it yourself

```
npm install
npm run dev
```

Then open http://localhost:3000. `npm test` runs the tests. Every push to `main` builds the game and publishes it to GitHub Pages.

## Folders

| Folder | Holds |
| --- | --- |
| `src/shared/` | Rules, numbers and the forest layout |
| `src/match/` | The match itself: seats, rounds, damage, practice bot |
| `src/net/` | Connecting two browsers and smoothing the other player |
| `src/engine/` | Rendering, materials, sound mixer |
| `src/world/` | Sky, snow, trees, props, weather |
| `src/character/` | The guy: body, outfits, poses, animation, ragdoll |
| `src/weapon/` | The sniper and its scope |
| `src/player/` | Input, movement, first-person hands |
| `src/fx/` | Bullets, particles, marks in the snow |
| `src/ui/` | Menu, lobby, HUD |
| `public/sfx/` | Sounds, all CC0, listed in `CREDITS.md` |
| `tests/` | Match and room tests |

Most things you would want to tune live in `src/shared/config.js`.
