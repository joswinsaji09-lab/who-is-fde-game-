# BECOME AN FDE – The MNC Mission

A browser-based **3D multiplayer** game for the AI Bootcamp FDE stall. 3–6 players join on their own phones or laptops and walk around a cartoon MNC office together. Each player (or team) solves five technical missions, then reaches the Command Centre and presses **DEPLOY SOLUTION** before the 5-minute timer runs out. A live leaderboard shows who is ahead.

Built with **HTML/CSS/JavaScript + Three.js** (3D), **Node.js + Express** (server) and **Socket.IO** (real-time multiplayer). No Supabase, no API keys, no bots.

---

## 1. Run it locally

You need **Node.js 18 or newer** (https://nodejs.org).

```bash
cd become-an-fde
npm install
npm start
```

The terminal prints something like:

```
BECOME AN FDE server running on port 3000
Local:   http://localhost:3000
Network: http://192.168.1.23:3000
Minimum players to start: 3
```

* Open **http://localhost:3000** on the stall laptop and click **Create Room**.
* Players scan the QR code in the waiting lobby, or open the **Network** address on their phones. Phones must be on the **same Wi-Fi / hotspot** as the laptop.
* When everyone is in the lobby, the host presses **Start Game**.

**Practising alone?** Run `npm run dev` instead. This lowers the minimum to 1 player.

> **Tip for the event:** College Wi-Fi often blocks devices from talking to each other ("client isolation"). If phones can't open the Network address, connect the laptop and all phones to a **mobile hotspot**, or deploy online (section 3).

## 2. How the game works

| Stage | Where | What players do |
| --- | --- | --- |
| Mission 1 – Understand the Client | Client Meeting Room | Read the client's message and select the 3 real problems |
| Mission 2 – Investigate the Data | Data Department | Flag the 3 bad cells: invalid email, missing value, impossible age |
| Mission 3 – Fix the AI System | AI Development Lab | Spot the wrong AI prediction, then choose the right training data |
| Mission 4 – Connect the Systems | API Integration Dept | Drag DATABASE → API → AI SYSTEM → DASHBOARD into order |
| Mission 5 – Restore the Server | Server Room | Read the server monitor and pick the fix. This unlocks the Command Centre |
| Final – Deploy the Solution | Command Centre | Everyone must be inside, then press DEPLOY SOLUTION |

**Game modes** (the host chooses in the waiting lobby):
* **Every player for themselves** (default): each player has their **own** missions. Solving a mission counts only for you. Fastest player to deploy wins.
* **Teams**: players pick **Team 1, 2 or 3** in the lobby. Teammates share missions, and the whole team must stand in the Command Centre to deploy. Fastest team wins.

**Points** (the leaderboard is ranked by points, and most points wins):

| Action | Points |
| --- | --- |
| Solve a mission | +100 |
| First player/team in the room to solve that mission | +50 bonus |
| Deploy the solution | +200 |
| Every second left on the clock when you deploy | +1 |
| Wrong answer | −20 (your score never goes below 0) |

You can change these numbers in `public/js/map-data.js` (`POINTS`).

**Round flow:**
* Every round opens with a 15-second **How to play** briefing. It explains what each symbol means: the next-mission ring, locked and done stations, the deploy console, the red force field, the mini-map, your name tag and the leaderboard. The clock starts for everyone when the countdown ends. Press **i** in the game to see the briefing again.
* The current mission is shown in large text at the top of the screen.
* Missions unlock **one after another**. A **wrong answer locks that mission for 5 seconds**.
* The Command Centre opens only for players/teams who restored their own server (Mission 5).
* The **live leaderboard** (top left) ranks everyone by points and also shows missions done (x/6). 🏁 means deployed. Your own score is shown in the top bar.
* Finishing early shows **MISSION SUCCESSFUL!** with your place, and you can keep watching. The round ends when everyone has deployed or the 5 minutes run out. Then everyone sees the **final leaderboard**. Anyone who didn't deploy sees **MISSION FAILED!**
* After a round, the host presses **Play Again** to take everyone back to the lobby.

**Controls**

| | Desktop | Phone / tablet |
| --- | --- | --- |
| Move | W A S D (arrow keys also work) | Joystick, bottom left |
| Camera | Drag with the mouse, scroll to zoom, ← → keys | Drag anywhere on the screen |
| Interact | E | **USE** button |
| Jump | Space | ⤒ button |
| Emotes | 1–4 | Emote buttons |

**Answers (keep these for the stall team):**
M1 = syncing, AI results, dashboard · M2 = Lukas's email, Tom's city, Mei's age · M3 = 🍋 lemon + "more labelled photos of lemons" · M4 = Database → API → AI System → Dashboard · M5 = "Archive and clear old log files…"

## 3. Deploy online (so phones can join from anywhere)

The game needs a host that keeps a Node.js server running and supports WebSockets. **Render** works on its free plan. Vercel and Netlify do not work, because they can't keep a Socket.IO server running.

**Render (recommended)**
1. Put this folder in a GitHub repository.
2. On https://render.com, choose **New → Web Service** and pick the repository.
3. Use these settings: Runtime **Node**, Build command `npm install`, Start command `npm start`.
4. Deploy. You'll get a URL like `https://become-an-fde.onrender.com`.

Free Render services go to sleep after about 15 minutes with no visitors. The first visit then takes around a minute. Open the URL a few minutes before the stall opens.

**Railway / Fly.io / any VPS:** the same steps apply. Run `npm install`, then `npm start`. The server reads the `PORT` environment variable automatically.

## 4. QR codes for participants

* **For each round:** the waiting lobby shows a QR code automatically. It points to `…/?room=CODE`, so scanning it opens the join screen with the code already filled in.
  * If you run locally and open `localhost`, the QR code uses the laptop's network IP, so phones can reach it.
* **For printed sheets / posters:** make a QR code of the game's main address, for example `https://become-an-fde.onrender.com` or `http://192.168.x.x:3000`. You can use any QR generator, or run this from the project folder:
  ```bash
  npx qrcode -o join-qr.png "https://YOUR-GAME-URL"
  ```
  Players scan it, tap **Join Room** and type the 4-letter code shown on the host screen.

## 5. Testing multiplayer

**Manual test (2+ browser windows)**
1. Run `npm run dev` (allows starting with fewer players).
2. Open `http://localhost:3000` in one window and **Create Room**.
3. Open a second window in private/incognito mode (or a different browser, or your phone), choose **Join Room** and enter the code.
4. Start the game. Walk with WASD in one window and watch your character move in the other.
5. Solve a mission in one window. It turns green only for that player. The other window still shows it as their next mission, and the leaderboard shows the first player at 1/6.

**Automated tests** (included and passing):
```bash
BRIEFING_SECONDS=0 npm start   # in one terminal (skips the countdown for the test)
npm test                       # 33 checks: rooms, joining, late-join block, movement sync, solo progress
                               # is individual, wrong-answer lock, points, leaderboard order, teams share progress,
                               # team deploy rules, play again
```
Timer-runs-out test (Mac/Linux syntax; on Windows PowerShell use `$env:GAME_SECONDS=4; $env:MIN_PLAYERS=1; npm start`):
```bash
GAME_SECONDS=4 MIN_PLAYERS=1 BRIEFING_SECONDS=0 npm start
node tests/timeout-test.js
```
Full browser test with 3 real windows (2 laptops + 1 phone-sized touch screen). It needs Python and Playwright:
```bash
pip install playwright && playwright install chromium
GAME_SECONDS=900 BRIEFING_SECONDS=6 npm start     # longer round, since 3 browsers in one test machine are slow
python tests/browser_test.py   # saves screenshots to ./shots
```

## 6. Project structure

```
become-an-fde/
├── package.json
├── server/
│   ├── index.js        # Express + Socket.IO: rooms, lobby, timer, movement relay, mission checks, QR API
│   └── tasks.js        # mission content and answers (answers never leave the server)
├── public/
│   ├── index.html      # screens: welcome, setup, lobby, HUD, task panel, results
│   ├── css/style.css
│   └── js/
│       ├── main.js       # game flow, networking, controls, camera, HUD, minimap
│       ├── world.js      # 3D office, furniture, signs, stations, collisions
│       ├── character.js  # original cartoon engineer avatars + animations
│       ├── tasks.js      # interactive mission UIs (incl. drag-and-drop)
│       └── map-data.js   # room layout + missions (shared by server and browser)
└── tests/
    ├── socket-test.js
    ├── timeout-test.js
    └── browser_test.py
```

## 7. Settings

| Environment variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 3000 | Server port |
| `MIN_PLAYERS` | 3 | Players needed before the host can start (`npm run dev` sets 1) |
| `GAME_SECONDS` | 300 | Round length (5 minutes). Only change it for testing |
| `BRIEFING_SECONDS` | 15 | Length of the How to play countdown before the clock starts |

To change the questions, edit `server/tasks.js`. Each mission's `public` part is what players see, and its `check` function holds the correct answer.

The game loads the Google font "Baloo 2" when internet is available. Offline, it falls back to a system font, and everything else still works without internet on a local network.
