import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":420,"height":900})
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/index.html"); await pg.wait_for_timeout(2500)
        ev = pg.evaluate
        async def ok(): await pg.click('.modal [data-note=""]')
        await ev("s.view='bar'; s.id='meeting'; render()")
        print("links", await pg.locator('[data-show]').count())
        await pg.locator('[data-show]').first.click()
        print((await pg.inner_text('#app'))[:420].replace("\n"," | "))
        print("manage visible", await pg.locator('[data-shw="post"]').count())
        # verify owner, return
        await ev("s.owner.meeting='verified'; s.aown.cowboy='verified'; render(true)")
        await pg.fill('#sh-text','Doors open at 7. Free entry!'); await pg.click('[data-shw="post"]')
        await pg.fill('#sh-desc','A fun night.'); await pg.click('[data-shw="savedesc"]'); await ok()
        import base64
        open('/tmp/p.png','wb').write(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
        await pg.set_input_files('[data-shpic]','/tmp/p.png'); await pg.wait_for_timeout(600)
        print("pic", await pg.locator('.banner[style*="data:image"]').count(), "notes", await ev("Object.values(SHOWINFO)[0].notes.length"))
        await pg.click('[data-back]'); print("back view", await ev("s.view"))
        # calendar route
        await ev("s.view=null; s.tab='cal'; render()"); print("cal links", await pg.locator('[data-show]').count())
        await ev("s.view='act'; s.id='cowboy'; render()"); print("act links", await pg.locator('[data-show]').count())
        print("errs", errs); await b.close()
asyncio.run(main())
