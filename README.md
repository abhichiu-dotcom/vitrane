# Vitrane

An online 3D game for up to 8 riders. You cross a rain-wet arena on a motorcycle that pours a wall of glass behind it. Touch any glass and you shatter. The last one riding wins.

The name, bikes, arenas, art, music and sound are all original and made by the scripts in `art/`. The orchestra in the score is played with the MuseScore General sound library, which is free to use under the MIT license. See `CREDITS.md`.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.13 or newer. In a terminal, inside this folder:

```
npm install
npm run build
npm start
```

Open http://localhost:8787. Open it again in a private window to be a second player.

Friends on the same Wi-Fi can join at `http://YOUR-COMPUTER-IP:8787` (find the address with `ipconfig` on Windows or `ipconfig getifaddr en0` on a Mac).

While changing the code, use `npm run dev` and open http://localhost:5173 instead. The page updates as you save.

| Command | What it does |
| --- | --- |
| `npm test` | Rules, computer riders, live server, saved players, slow connections |
| `npm run typecheck` | Checks types |
| `npm run build:practice` | Makes `dist-practice`, a copy with no server that only offers practice |

## Controls

Hold A or D (or the arrows) to lean into a turn. W boosts, S slows for a tighter turn, Space breaks through one wall, C looks behind, Esc opens the menu. All but Esc can be changed in Settings. On a phone, hold the left or right half of the screen. Game controllers work too: left stick, triggers, bottom face button.

Riding close to glass speeds you up and fills your heat. Boosting and breaking spend it. After 55 seconds the edge of the arena closes in.

## Put it online for free

One server hosts both the page and the game, so there is nothing to connect. This uses three free accounts: GitHub, Neon (player database) and Render (the server). In December 2026, none of them asked for a card. Check before you sign up, since free plans change.

1. **Code.** Make an empty repository on GitHub, then run these here:
   ```
   git init
   git add .
   git commit -m "Vitrane"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/vitrane.git
   git push -u origin main
   ```
2. **Database.** On neon.com, make a project and copy its connection string. It starts with `postgresql://`. Keep it private. The game makes its own table.
3. **Server.** On render.com, choose New, then Blueprint, and pick the repository. Render reads `render.yaml`. When it asks for `DATABASE_URL`, paste the Neon string.
4. **Test.** Open the `onrender.com` address Render gives you, make a private room, copy the invite link and open it on your phone using mobile data.
5. **Invite people.** Send that link. Opening it puts them straight into your room.

To host the page somewhere else, build it with `VITE_SERVER_URL=https://your-server npm run build`, upload `dist`, and set `ALLOWED_ORIGINS` on the server to the page's address.

### What free hosting can't do

- Render's free server sleeps after 15 minutes without traffic. The first visitor then waits about a minute. The game says so while it connects.
- Its disk is erased whenever it sleeps or restarts. Without `DATABASE_URL`, levels and leaderboards disappear too.
- It has one location. Players far away get more delay.
- It has not been load tested. Expect a few dozen players, not thousands. The server caps itself at 40 rooms (`MAX_ROOMS`).

## Settings for the server

`PORT` (8787), `DATABASE_URL` (PostgreSQL), `DATABASE_FILE` (`data/vitrane.db`, used without `DATABASE_URL`), `MAX_ROOMS` (40), `ALLOWED_ORIGINS` (any).

## How it works

- `shared/` holds the rules, computer riders, arenas, unlocks and rooms. The same code runs on the server online and in the browser for practice.
- `server/` runs every online match 60 times a second and sends 20 updates a second. It decides all collisions, results and XP. Browsers only send what the player is holding down and the tick it is for, and the server checks that.
- `drive()` in `shared/sim.ts` is the motorcycle: handlebar, turning rate with inertia, an arc that widens with speed, thrust and braking. The server, your own prediction and the guess about where everyone else is all call that one function.
- `shared/trail.ts` holds the trails: smooth curves through points that know their heading. The server lays the points, collisions are tested against them on a grid, and the client draws the same curve.
- `client/game/world.ts` hides the delay. Your clock runs just far enough ahead that your controls reach the server before the tick they are for. Each update is replayed up to that clock, so your own bike normally matches the server exactly.
- `client/game/bike.ts` dresses the ride: the bank follows from speed and turning rate as on a real motorcycle, power and brakes shift the weight, and the rider moves first. Position and heading come from the rules.
- `client/game/surface.ts` is the one physically based material used by every solid object. `floor.ts` adds reflections that blur with roughness. `trail.ts` uploads each stretch of glass once and also paints its light onto a map that lights the floor, walls and bikes.
- `client/audio/score.ts` conducts the music: sections change on bar lines, a second layer swells with the danger, and the last two riders bring in the final part.
- `client/ui/` has the menus.

To add an arena, add an entry to `shared/arenas.ts` and a sky for it. To add a color, glass or light, add one to `shared/progress.ts`.

## The art

The finished files are already in `public/`, so you only need this to change them. It uses Blender as a Python module, so Blender itself doesn't have to be installed: `pip install bpy scipy scikit-image pillow` (Python 3.13) and ffmpeg. The scripts write to fixed folders at the top of each file, so change those first.

| Script | Makes |
| --- | --- |
| `art/heron.py`, `scarab.py`, `lancet.py`, `rider.py` | The three bikes and the rider, from `kit.py` and `bits.py` |
| `art/export.py`, `contact.py`, `pack.mjs` | Baked shading, three detail levels, contact shadows, compressed models |
| `art/arena.py`, `export_arena.py` | Barriers, galleries, ribs, piers, breakwaters |
| `art/pano.py`, `pack_sky.py` | The path-traced skylines, which also light the game |
| `art/textures.py` | Stone, metal, carbon and fabric |
| `art/sound.py` | Engines, impacts, menus, ambience |
| `art/score.py` | The score. Also needs `pip install mido`, FluidSynth and the MuseScore General sound library (`apt install fluidsynth musescore-general-soundfont`) |

## Using a licensed track

Put the file in `public/audio/` and name it in `public/audio/score.json`. For example, `"race": { "files": ["mytrack"], "loop": true, "gain": 0.8 }` replaces all the race music, and `menu`, `lobby`, `victory` and `defeat` can be replaced the same way. Only publish music you have the rights to.

## Status

**Done:** free for all, teams, private rooms with codes and invite links, matchmaking that fills seats with computer riders, practice at three levels, countdown, ready, rematch, spectating, reconnecting within 25 seconds, levels, XP, streaks, leaderboards, records, 3 bikes, 10 colors, 4 kinds of glass, 3 lights, 3 arenas, 4 graphics levels plus automatic, key changes, touch and controller support, positional sound, and music that follows the match.

**Not built:** accounts with passwords (a player is tied to one browser), friends lists, chat, ranked matching by skill, more than one server.

**Known limits:**
- The first visit downloads about 20 MB.
- Clearing browser data loses that player, because there is no login to recover it.
- On delays above about 200 ms, other riders can be drawn a few meters off while they start a turn. Their glass is always exact.
- Each match with five computer riders takes about 1% of a modern processor core. A free server has a tenth of a core, so expect a handful of matches at once there.
- In teams, everyone shares two colors, so your own color only shows in free for all.
- Someone who changes the game's code in their browser could steer automatically. They can't change speed, position, collisions or XP.
- Touch controls and Safari and Firefox still need testing on real devices.

Built with AI assistance.
