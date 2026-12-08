import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":420,"height":900})
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/index.html"); await pg.wait_for_timeout(2500)
        ev = pg.evaluate
        await ev("s.view='bar'; s.id='meeting'; s.owner.meeting='verified'; render()")
        await pg.locator('[data-show]').first.click()
        import base64
        open('/tmp/p.png','wb').write(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
        await pg.set_input_files('[data-shpic]','/tmp/p.png'); await pg.wait_for_timeout(600)
        await pg.click('[data-back]')
        print("bar sched", await pg.locator('.hasbg').count())
        await ev("s.view=null; s.tab='cal'; render()"); print("cal", await pg.locator('.hasbg').count())
        print(errs); await b.close()
asyncio.run(main())
