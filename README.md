# Vitrane

An online 3D game for up to 8 riders. You cross a rain-wet arena on a motorcycle that pours a wall of glass behind it. Touch any glass and you shatter. In Arcade you come back and the highest score wins. In Classic you don't, and the last one riding wins.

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
| `npm test` | Rules, scoring, respawns, whole matches, computer riders, live server, saved players, slow connections |
| `npm run typecheck` | Checks types |
| `npm run backup` | Saves every player to a file in `backups/` |
| `npm run restore -- FILE` | Puts such a file into an empty database |
| `npm run build:practice` | Makes `dist-practice`, a copy with no server that only offers practice |

## Controls

Hold A or D (or the arrows) to lean into a turn. W boosts, S slows for a tighter turn, Space breaks through one wall, C looks behind, Tab or Q holds up the scoreboard, Esc opens the menu. All but Esc can be changed in Settings. On a phone, hold the left or right half of the screen. Game controllers work too: left stick, triggers, bottom face button.

Riding close to glass speeds you up and fills your heat. Boosting and breaking spend it.

## Modes and scoring

| Mode | Crashing | Ends | Where |
| --- | --- | --- | --- |
| Arcade | Back in 3 seconds, protected for 3 more | 3, 5 or 10 minutes, highest score | Public, private, practice |
| Classic | Out for the round | One round, best of 3 or best of 5 | Public, private, practice |
| Team battle | As Arcade | As Arcade, highest team total | Public, private, practice |
| Team elimination | Out for the round | As Classic | Private, practice |

Public matches use 5 minutes and best of 3. A tie plays on for up to 45 seconds until someone scores.

| What | Points |
| --- | --- |
| Elimination | 100 |
| Assist (your glass crowded them) | 50 |
| Every 30 seconds in one life | 25 |
| Winning a round, winning the match | 250, 500 |
| Double, Triple, Dominating (5), Unstoppable (8) | 50, 100, 200, 300 |
| First break, Payback, Shutdown | 25, 25, 50 |
| Survivor, Last second, Untouchable | 50, 50, 150 |

Beating the same rider again and again pays 100%, 100%, 50%, 25%, then 10%. A person who never touched the controls is worth a quarter. All of these numbers are in `shared/score.ts`. Respawn times, protection, safe distances and how much old glass can stand (340 m per rider, oldest melts first) are in `shared/config.ts`. A mode is one entry in `shared/modes.ts`.

**Leaderboards.** Each public match earns 0 to 200 points for how many riders you beat, winning, and your ratio. It counts for less against computer riders. Today adds up your best 5 matches, this week your best 15, all time your best 40, so a bad match never costs anything. Days and weeks (from Monday) change at midnight UTC. Private matches earn XP but never count here. Other boards rank wins, eliminations, highest score, win rate (after 3, 5 or 10 matches), rating and level, for everyone or only your friends. All of it is worked out on the server from saved matches.

**Rating.** Everyone starts at 1000 and it moves up and down with who you beat, like chess ratings. It's shown after 5 ranked matches. Only public matches against real people count, computer riders never do, and leaving early counts as losing to everyone. XP and level only ever go up and say how much you've played, not how good you are.

## Accounts, friends and the garage

- **Guests** can play everything at once. Creating an account keeps what a guest has earned. An account is a username and a password. There is no email and no real name.
- **Passwords** never reach the server. The browser stretches them (PBKDF2, 600,000 rounds) and sends the result, which the server hashes again with a random salt (scrypt). Wrong guesses are limited per name and per address.
- **Lost password.** Without an email there is only the recovery code, shown once when the account is made. Using it, or changing the password, signs out every other browser.
- **Friends** are found by username, by friend code, or from a lobby or results screen. You see who is online or riding and can invite them into a private room. Asking someone who already asked you makes you friends.
- **Achievements.** 18 of them, listed in `shared/feats.ts`, checked by the server after each match. Some unlock a look.
- **Garage.** Bike, body color, finish, trail, glass, wheel light, light pattern and effect. Looks are earned by level or achievement, nothing is for sale, and no look changes how a bike rides. The server refuses a look you haven't earned.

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
2. **Database.** On neon.com, make a project and copy its connection string. It starts with `postgresql://`. Keep it private. The game makes its own tables, and adds new columns by itself when you update.
3. **Server.** On render.com, choose New, then Blueprint, and pick the repository. Render reads `render.yaml`. When it asks for `DATABASE_URL`, paste the Neon string.
4. **Test.** Open the `onrender.com` address Render gives you, make a private room, copy the invite link and open it on your phone using mobile data.
5. **Invite people.** Send that link. Opening it puts them straight into your room.

To host the page somewhere else, build it with `VITE_SERVER_URL=https://your-server npm run build`, upload `dist`, and set `ALLOWED_ORIGINS` on the server to the page's address.

### Where the big files come from

Models, textures and sounds are about 20 MB, and Render's free plan includes 5 GB of traffic a month. So on Render, visitors get those files from [jsDelivr](https://www.jsdelivr.com), a free delivery network that serves public GitHub repositories, pinned to the commit that is running. Nothing needs setting up as long as the repository is public and smaller than 50 MB. If jsDelivr can't be reached, the browser asks the game's own server. Set `ASSETS_URL` to another address to change that, or to nothing to turn it off.

### What free hosting can't do


- Render's free server sleeps after 15 minutes without traffic. The first visitor then waits about a minute. The game says so while it connects.
- It includes 5 GB of traffic a month (checked December 2026). A first visit takes about 0.5 MB of it and an hour of play 12 to 17 MB for each player, so that is very roughly 300 hours of play. Without a card on file, Render switches the game off until the next month when it runs out. See Billing, Included Usage.
- Its disk is erased whenever it sleeps or restarts. Without `DATABASE_URL`, accounts, friends, levels and leaderboards disappear too, and the game warns people on the account screen.
- It has one location. Players far away get more delay.
- It has a tenth of a processor core and 512 MB. How many players that carries hasn't been measured there. On a faster test machine, 160 riders in 20 matches used a fifth of a core and 140 MB. The server caps itself at 40 rooms (`MAX_ROOMS`).
- Neon's free plan has 1 GB of storage, 100 hours of compute a month and 6 hours of history. The game lets the database sleep whenever nobody needs it.

## Settings for the server

`PORT` (8787), `DATABASE_URL` (PostgreSQL), `DATABASE_FILE` (`data/vitrane.db`, used without `DATABASE_URL`), `MAX_ROOMS` (40), `ALLOWED_ORIGINS` (only the server's own page), `ASSETS_URL` (see above).

## Backups

Neon can go back 6 hours by itself on the free plan. For anything older, make your own copy once a week and before every update:

```
DATABASE_URL="postgresql://..." npm run backup
```

The file holds everyone's statistics and scrambled passwords. Keep it private and out of the repository (`backups/` is ignored). To recover, make a new empty Neon project, run `npm run restore -- backups/FILE` with its address, check it, then put that address into Render.

## How it's protected

- The server decides movement, crashes, scores, XP, achievements, unlocks and boards. A browser only sends which way it steers, and for which tick.
- Every address is limited in connections, new guests, accounts, wrong passwords, wrong room codes and web requests. Every connection is limited in messages, and expensive requests count for more. Broken messages are ignored.
- Only the game's own page may connect. The page itself may only run its own scripts.
- A match counts once, however often it is saved. The database refuses impossible values.
- If a match breaks, only that match stops. If the server is replaced, it saves finished matches first and tells people why they were cut off.
- Names are checked for slurs and for posing as the people who run the game. No list catches everything.
- Someone who plays a whole public match without touching the controls loses the seat.

## How it works

- `shared/` holds the rules, computer riders, arenas, unlocks and rooms. The same code runs on the server online and in the browser for practice.
- `shared/room.ts` runs a match from lobby to results, `shared/score.ts` keeps the points, and `shared/modes.ts` says how modes differ.
- `server/` runs every online match 60 times a second and sends 20 updates a second. It decides all collisions, results and XP. Browsers only send what the player is holding down and the tick it is for, and the server checks that.
- `drive()` in `shared/sim.ts` is the motorcycle: handlebar, turning rate with inertia, an arc that widens with speed, thrust and braking. The server, your own prediction and the guess about where everyone else is all call that one function.
- `shared/trail.ts` holds the trails: smooth curves through points that know their heading. The server lays the points, collisions are tested against them on a grid, and the client draws the same curve.
- `client/game/world.ts` hides the delay. Your clock runs just far enough ahead that your controls reach the server before the tick they are for. Each update is replayed up to that clock, so your own bike normally matches the server exactly.
- `client/game/bike.ts` dresses the ride: the bank follows from speed and turning rate as on a real motorcycle, power and brakes shift the weight, and the rider moves first. Position and heading come from the rules.
- `client/game/surface.ts` is the one physically based material used by every solid object. `floor.ts` adds reflections that blur with roughness. `trail.ts` uploads each stretch of glass once and also paints its light onto a map that lights the floor, walls and bikes.
- `client/audio/score.ts` conducts the music: sections change on bar lines, a second layer swells with the danger, and the last two riders bring in the final part.
- `server/store.ts` (SQLite) and `server/postgres.ts` keep players, sessions, friends and match results behind the same functions. `server/accounts.ts` has the hashing and the limits. If the database can't be reached, people still play, unsaved.
- `client/game/view.ts` also films the menus: every menu is drawn over the live 3D scene, and `hall.ts` is the room for the garage, profiles and lobbies.
- `shared/wire.ts` packs positions into bytes. They are sent 20 times a second, once per room, and take less than half the traffic of text.
- `client/ui/` has the menus. `nav.ts` moves through them with arrow keys or a controller.

To add an arena, add an entry to `shared/arenas.ts` and a sky for it. To add a color, finish, glass, light or effect, add one to `shared/progress.ts`.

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

**Done:** Arcade, Classic, Team battle and Team elimination, respawns with safe spots and protection, scoring with streaks and awards, a live scoreboard, results, private rooms with codes and invite links, matchmaking that fills seats with computer riders, practice at three levels, countdown, ready, rematch, spectating, reconnecting within 25 seconds, accounts, public profiles, friends with invites, levels, XP, achievements, rating, leaderboards, records, 3 bikes, 12 colors, 5 finishes, several kinds of glass, lights and effects, 3 arenas, detailed graphics settings, accessibility settings, key changes, touch and controller support, positional sound, and music that follows the match.

**Not built:** chat, matching by rating (there would rarely be enough people waiting), changing a username, more than one server.

**Known limits:**
- The first visit downloads about 20 MB.
- A guest lives in one browser. Clearing its data loses them unless they made an account.
- Losing both the password and the recovery code loses the account.
- On delays above about 200 ms, other riders can be drawn a few meters off while they start a turn. Their glass is always exact.
- The server's free plan has a tenth of a core. Expect a handful of matches at once there.
- In teams, everyone shares two colors, so your own color only shows in the other modes.
- Someone who changes the game's code in their browser could steer automatically. They can't change speed, position, collisions or XP.
- Tested in Chrome and Firefox. In WebKit, Safari's engine, everything but sound was tested. Safari itself, Edge, phones and controllers still need testing on real devices.

Built with AI assistance.
