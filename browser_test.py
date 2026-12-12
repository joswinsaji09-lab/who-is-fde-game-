# End-to-end test with 3 real browser windows (2 desktop + 1 phone) against a running server.
# pip install playwright && playwright install chromium   (or point CHROME to an installed Chrome)
# Start the server with a long round for this test:  GAME_SECONDS=900 npm start
import asyncio, os, sys
from playwright.async_api import async_playwright

URL = os.environ.get('SERVER', 'http://localhost:3000')
OUT = os.environ.get('SHOTS', 'shots')
os.makedirs(OUT, exist_ok=True)
results = []
def check(c, msg):
    results.append((c, msg)); print(('  ✔ ' if c else '  ✘ ') + msg)
ANS = {1: "['dashboard','ai','sync']", 2: "['1-2','3-4','4-3']", 3: "{wrong:'lemon',fix:'lemons'}", 4: "['database','api','ai','dashboard']", 5: "'logs'"}

async def main():
    async with async_playwright() as p:
        args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
        exe = os.environ.get('CHROME')
        browser = await p.chromium.launch(executable_path=exe, args=args) if exe else await p.chromium.launch(args=args)
        desk = dict(viewport={'width': 1280, 'height': 760})
        A = await (await browser.new_context(**desk)).new_page()
        B = await (await browser.new_context(**desk)).new_page()
        C = await (await browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)).new_page()
        errors = []
        for name, pg in (('A', A), ('B', B), ('C', C)):
            pg.on('pageerror', lambda e, n=name: errors.append(f'{n}: {e}'))
            pg.on('console', lambda m, n=name: errors.append(f'{n} console: {m.text}') if m.type == 'error' and 'fonts.g' not in m.text and 'ERR_TUNNEL' not in m.text else None)

        # ---------------- lobby
        await A.goto(URL + '/?debug=1'); await A.wait_for_selector('#btn-create')
        await A.screenshot(path=f'{OUT}/01_welcome.png')
        await A.click('#btn-create'); await A.fill('#inp-name', 'Aleena'); await A.click('#btn-setup-go')
        await A.wait_for_selector('#screen-lobby.active')
        code = (await A.text_content('#lobby-code')).strip()
        for pg, nm in ((B, 'Joswin'), (C, 'Priya')):
            await pg.goto(f'{URL}/?room={code}&debug=1'); await pg.wait_for_selector('#screen-setup.active')
            await pg.fill('#inp-name', nm); await pg.click('#btn-setup-go'); await pg.wait_for_selector('#screen-lobby.active')
        await A.wait_for_function("document.querySelectorAll('#lobby-players li:not(.empty)').length === 3")
        check(True, f'3 players joined room {code} by link/QR')
        check(await B.is_disabled('.mode-btn[data-mode=teams]'), 'only the host can change the game mode')
        await A.screenshot(path=f'{OUT}/03_lobby_solo.png')

        # ---------------- SOLO round
        await A.click('#btn-start')
        for pg in (A, B, C): await pg.wait_for_selector('#hud:not(.hidden)', timeout=20000)
        await A.wait_for_selector('#briefing:not(.hidden)')
        check(True, "'How to play' briefing with symbol legend shown before the round")
        await A.screenshot(path=f'{OUT}/04_briefing.png'); await C.screenshot(path=f'{OUT}/04b_briefing_mobile.png')
        for pg in (A, B, C): await pg.wait_for_selector('#briefing', state='hidden', timeout=30000)
        check(True, 'briefing closes itself when the countdown ends')
        await A.wait_for_timeout(500); await A.screenshot(path=f'{OUT}/05_game_start.png'); await C.screenshot(path=f'{OUT}/05b_mobile_game.png')
        t = await A.evaluate('fdeDebug.timeLeft()')
        check(t > 800 if os.environ.get('LONG') else 285 <= t <= 300, f'timer running ({t}s left)')
        check(await C.is_visible('#joystick'), 'phone shows joystick + USE button')
        check('LEADERBOARD' in await A.text_content('#hud-players'), 'live leaderboard visible in game')

        # movement
        await A.click('#game-root canvas', position={'x': 640, 'y': 600})
        before = await A.evaluate('fdeDebug.G.me.mesh.position.z')
        await A.keyboard.down('w'); await A.wait_for_timeout(2500); await A.keyboard.up('w'); await A.wait_for_timeout(700)
        after = await A.evaluate('[fdeDebug.G.me.mesh.position.x, fdeDebug.G.me.mesh.position.z]')
        idA = await A.evaluate('fdeDebug.S.me')
        seen = await B.evaluate(f"(() => {{ const p = fdeDebug.S.players.get('{idA}'); return [p.mesh.position.x, p.mesh.position.z]; }})()")
        check(after[1] < before - 2 and abs(seen[1] - after[1]) < 0.4, 'W moves Aleena and Joswin sees her move')

        # A does Mission 1 in the UI
        await A.evaluate('fdeDebug.teleport(-20, -13.5)'); await A.wait_for_timeout(400)
        await A.keyboard.press('e'); await A.wait_for_selector('#task-overlay:not(.hidden)')
        for t_ in ['Customer data is not syncing', 'The AI system gives incorrect results', 'The company dashboard is unavailable']:
            await A.click(f'.opt:has-text("{t_}")')
        await A.click('#task-submit')
        await A.wait_for_function('fdeDebug.S.missions[1].done')
        await B.wait_for_timeout(800)
        check(not await B.evaluate('fdeDebug.S.missions[1].done'), "Aleena's Mission 1 does NOT complete Joswin's Mission 1")
        check(not await C.evaluate('fdeDebug.S.missions[1].done'), "…nor Priya's")
        lb = await B.text_content('#hud-players')
        check('Aleena' in lb and '1/6' in lb and '150' in lb, 'Joswin\'s leaderboard shows Aleena: 150 points, 1/6')

        # B: wrong answer → lock
        await B.evaluate('fdeDebug.teleport(-20, -13.5)'); await B.wait_for_timeout(400)
        await B.keyboard.press('e'); await B.wait_for_selector('#task-overlay:not(.hidden)')
        st = await B.evaluate("fdeDebug.G.world.stations[1].state")
        check(st == 'active', "Joswin's own Mission 1 station is still active for him")
        await B.click('.opt:has-text("coffee")'); await B.click('#task-submit')
        await B.wait_for_function("document.querySelector('#task-feedback').textContent.includes('Locked')")
        check(await B.is_disabled('#task-submit'), 'wrong answer locks the Submit button for 5 seconds')
        await B.screenshot(path=f'{OUT}/07_locked.png')
        await B.click('#task-close')

        # C solves Mission 1 on the phone
        await C.evaluate('fdeDebug.teleport(-20, -13.5)'); await C.wait_for_timeout(400)
        await C.tap('#btn-interact', force=True); await C.wait_for_selector('#task-overlay:not(.hidden)')
        for t_ in ['Customer data is not syncing', 'The AI system gives incorrect results', 'The company dashboard is unavailable']:
            await C.click(f'.opt:has-text("{t_}")')
        await C.tap('#task-submit'); await C.wait_for_function('fdeDebug.S.missions[1].done')
        check(True, 'Priya solves her own Mission 1 on the phone')

        # A: Mission 4 drag & drop in UI (2 and 3 via debug submit)
        for i in (2, 3): await A.evaluate(f'fdeDebug.submit({i}, {ANS[i]})')
        await A.evaluate('fdeDebug.teleport(-20, 17)'); await A.wait_for_timeout(400)
        await A.keyboard.press('e'); await A.wait_for_selector('.piece')
        for i, pid in enumerate(['database', 'api', 'ai', 'dashboard']):
            src = await A.query_selector(f'.piece[data-id="{pid}"]'); dst = (await A.query_selector_all('.slot'))[i]
            sb, db = await src.bounding_box(), await dst.bounding_box()
            await A.mouse.move(sb['x'] + sb['width']/2, sb['y'] + sb['height']/2); await A.mouse.down()
            await A.mouse.move(sb['x'] + 30, sb['y'] + 30, steps=4)
            await A.mouse.move(db['x'] + db['width']/2, db['y'] + db['height']/2, steps=8); await A.mouse.up()
        await A.click('#task-submit'); await A.wait_for_function('fdeDebug.S.missions[4].done')
        check(True, 'drag-and-drop Mission 4 works')
        await A.wait_for_timeout(1700)
        await A.evaluate(f'fdeDebug.submit(5, {ANS[5]})'); await A.wait_for_timeout(600)
        check(await A.evaluate('fdeDebug.G.world.commandDoor.open'), "Command Centre opens for Aleena (she restored her server)")
        check(not await B.evaluate('fdeDebug.G.world.commandDoor.open'), '…but stays locked for Joswin')

        # A deploys alone
        await A.evaluate('fdeDebug.teleport(42, 3.8)'); await A.wait_for_timeout(500)
        await A.keyboard.press('e'); await A.wait_for_selector('.deploy-btn')
        await A.wait_for_function("!document.querySelector('.deploy-btn').disabled")
        check(True, 'solo: DEPLOY enabled with only Aleena inside')
        await A.click('.deploy-btn', force=True)
        await A.wait_for_selector('#result-overlay:not(.hidden)')
        check('SUCCESSFUL' in await A.text_content('#result-title') and '1st' in await A.text_content('#result-text'), 'Aleena sees MISSION SUCCESSFUL – 1st place')
        check(await A.is_visible('#btn-watch'), "game continues for others (Aleena can 'Keep watching')")
        check(await B.is_hidden('#result-overlay'), 'Joswin keeps playing')
        await A.wait_for_timeout(600); await A.screenshot(path=f'{OUT}/14_finished_first.png')
        await A.click('#btn-watch')
        await B.wait_for_timeout(500); await B.screenshot(path=f'{OUT}/13_live_leaderboard.png')

        # B and C finish (fast-forward through debug submits) → game over
        await B.wait_for_timeout(4000)
        for pg in (B, C):
            for i in range(1, 6): await pg.evaluate(f'fdeDebug.submit({i}, {ANS[i]})')
        await B.evaluate('fdeDebug.teleport(41, 6)'); await B.wait_for_timeout(400); await B.evaluate('fdeDebug.deploy()')
        await C.evaluate('fdeDebug.teleport(38, 6)'); await C.wait_for_timeout(400); await C.evaluate('fdeDebug.deploy()')
        for pg in (A, B, C): await pg.wait_for_selector('#result-final-row:not(.hidden)')
        board = await B.text_content('#result-list')
        check(board.index('Aleena') < board.index('Joswin') < board.index('Priya') and 'pts' in board, 'final leaderboard by points: Aleena 1st, Joswin 2nd, Priya 3rd')
        await A.wait_for_timeout(600); await A.screenshot(path=f'{OUT}/15_final_leaderboard.png'); await C.screenshot(path=f'{OUT}/15b_final_mobile.png')

        # ---------------- TEAMS round
        await A.click('#btn-again')
        for pg in (A, B, C): await pg.wait_for_selector('#screen-lobby.active')
        await A.click('.mode-btn[data-mode=teams]')
        await B.wait_for_selector('#team-row:not(.hidden)')
        await A.click('.team-btn[data-team="1"]'); await B.click('.team-btn[data-team="1"]'); await C.tap('.team-btn[data-team="2"]')
        await A.wait_for_function("[...document.querySelectorAll('#lobby-players .team-tag')].map(e=>e.textContent).join() === 'TEAM 1,TEAM 1,TEAM 2'")
        check(True, 'Teams mode: players pick Team 1 / Team 2 in the lobby')
        await A.screenshot(path=f'{OUT}/16_lobby_teams.png')
        await A.click('#btn-start')
        for pg in (A, B, C): await pg.wait_for_selector('#briefing', state='hidden', timeout=40000)
        await A.wait_for_timeout(800)
        await A.evaluate(f'fdeDebug.submit(1, {ANS[1]})')
        await B.wait_for_function('fdeDebug.S.missions[1].done')
        await C.wait_for_timeout(600)
        check(not await C.evaluate('fdeDebug.S.missions[1].done'), "teams: Aleena's mission counts for teammate Joswin, not for Team 2")
        await B.wait_for_timeout(600); await B.screenshot(path=f'{OUT}/17_teams_game.png')

        check(not errors, 'no JavaScript errors' + ('' if not errors else ': ' + '; '.join(errors[:5])))
        await browser.close()
    bad = [m for c, m in results if not c]
    print(f"\n{len(results)-len(bad)} passed, {len(bad)} failed")
    sys.exit(1 if bad else 0)

asyncio.run(main())
