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
        print(await pg.inner_text('[data-own="claim"]'))
        await pg.click('[data-own="claim"]'); print("view", await ev("s.view"))
        await pg.click('[data-acct="prov"][data-v="google"]'); await pg.click('[data-acct="go"]'); await ok()
        print("back at", await ev("s.view+':'+s.id"), await pg.inner_text('[data-acct="acct"]'))
        await pg.click('[data-own="claim"]'); await ok(); await pg.click('[data-own="verify"]')
        print("tabs", await pg.locator('[data-otab]').count())
        await pg.click('[data-acct="acct"]'); print((await pg.inner_text('#app'))[200:520].replace("\n"," | "))
        await pg.click('[data-acct="out"]')
        await ev("s.view='bar'; s.id='meeting'; render()"); print("signed out card:", await pg.locator('[data-otab]').count())
        await pg.click('[data-acct="open"]'); await pg.click('[data-acct="prov"][data-v="facebook"]'); await pg.click('[data-acct="go"]'); await ok()
        await ev("s.view='bar'; s.id='meeting'; render()")
        print("fb sees:", (await pg.inner_text('#app'))[300:520].replace("\n"," | "))
        await pg.click('[data-acct="acct"]'); print("fb roles:", (await pg.inner_text('#app'))[150:330].replace("\n"," | "))
        print(errs); await b.close()
asyncio.run(main())
