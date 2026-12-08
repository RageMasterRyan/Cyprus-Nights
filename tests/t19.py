import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":420,"height":900})
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/index.html"); await pg.wait_for_timeout(2500)
        ev = pg.evaluate
        await ev("s.view='bar'; s.id='meeting'; s.ci.meeting={status:'ready', start:Date.now()-3600000}; render()")
        print("btn", await ev("[...document.querySelectorAll('[data-rev=open]')].length"))
        await ev("setAcct(ACCTS['u-facebook']); s.view='bar'; s.id='meeting'; render()")
        await pg.click('[data-rev="open"]'); await pg.click('[data-rev="venue"]')
        print("choices", await pg.locator('[data-rev="as"]').all_inner_texts())
        for a in ["1","2","3","4","5","1","2"][:0]: pass
        await ev("ASP.forEach(a=>s.rf.r[a[0]]=4); redrawRF()")
        await pg.click('[data-rev="as"][data-v="name"]'); await pg.click('[data-rev="submit"]')
        print(await ev("reviews.filter(r=>r.mine).map(r=>r.user)"), errs)
        await b.close()
asyncio.run(main())
