# Snowsnipe

A sniper game for two, in the browser. Hunt each other, or hunt together.

**Play it: https://manow17.github.io/snowsnipe/**

## Three ways to play

| Game | What happens |
| --- | --- |
| **Forest duel** | You against your friend in the snow. Five minutes, first to three kills |
| **Battlefield duel** | The same, between the trenches and ruins of a 1940s battlefield |
| **Hunt the Germans** | The two of you behind enemy lines. Take out all 14 soldiers to win, or 9 if you go alone |

In the hunt, soldiers patrol, listen and look for you. Standing up gives you away at about 50 metres, crouching at 30, lying down only up close. A shot brings everyone near. If one of you falls, the other has to hold out for 20 seconds until they are back.

## Play with a friend

1. Press **Make a room**, then **Copy invite link**, and send it. A room code works too.
2. Your friend opens the link and presses **Join**.
3. Pick a game, dress your guy, and both press **Ready**.

The player who made the room runs the match in their browser, so they have to keep the game open. No friend online? Press **Practise with a bot**, or hunt the Germans alone.

The two browsers talk directly to each other, so there is no game server. The free [PeerJS](https://peerjs.com) service only introduces them. As with any direct connection, both players' IP addresses are visible to each other. Some strict work or school networks block it.

## Controls

| Key | Does |
| --- | --- |
| W A S D | Move |
| Shift | Sprint, or hold your breath while scoped |
| C / Z | Crouch / lie down |
| Space | Jump, or climb out of a trench |
| Left / right click | Shoot / scope |
| Scroll | Zoom the scope |
| F | Wrap your wound |
| Esc | Pause, mouse speed, volume |

Heads kill at once. Chest, arms and legs cost 45 health. A hurt arm shakes your aim, a hurt leg makes you limp, and a bandage fixes both. Lying down is nearly silent, and lets you aim through the gaps in the wooden screens.

## Run it yourself

```
npm install
npm run dev
```

Then open http://localhost:3000. `npm test` runs the tests. Every push to `main` builds the game and publishes it to GitHub Pages.

## Change a model

Every model is made in Blender by the scripts in `models/`. This rebuilds all of them, writes the game files to `public/models/` and checks their sizes:

```
blender -b --python models/build.py
```

It also saves a `.blend` scene next to each script to look around in. Those stay on your computer, and the next run overwrites them.

## Folders

| Folder | Holds |
| --- | --- |
| `models/` | Blender scripts for every model |
| `src/shared/` | Rules, numbers and both maps |
| `src/match/` | The match itself: seats, rounds, damage, soldiers, practice bot |
| `src/net/` | Connecting two browsers and smoothing the other player |
| `src/engine/` | Rendering, materials, model loading, sound mixer |
| `src/world/` | Sky, ground, trees, plants, props, fire, weather |
| `src/character/` | The guy: outfits, poses, hands, bandaging, wounds, ragdoll |
| `src/weapon/` | The sniper and its scope |
| `src/player/` | Input, movement, first-person view |
| `src/play/` | Everyone in the match: moving, shooting, spectating |
| `src/fx/` | Bullets, particles, marks on the ground |
| `src/ui/` | Menu, lobby, HUD |
| `public/models/` | Finished models the game loads |
| `public/sfx/` | Sounds, all CC0, listed in `CREDITS.md` |
| `tests/` | Match, room and co-op tests |

Most things you would want to tune live in `src/shared/config.js`.
