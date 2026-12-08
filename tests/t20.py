import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":420,"height":900})
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/index.html"); await pg.wait_for_timeout(2500)
        ev = pg.evaluate
        await ev("setAcct(ACCTS['u-x']); s.view='bar'; s.id='meeting'; s.ci.meeting={status:'ready', start:Date.now()-3600000}; render()")
        await pg.click('[data-rev="open"]'); await pg.click('[data-rev="venue"]')
        await ev("ASP.forEach(a=>s.rf.r[a[0]]=5); redrawRF()"); await pg.click('[data-rev="submit"]')
        print("mine before", await ev("reviews.filter(r=>r.uid==='u-x').length"), await ev("vRev('meeting').length"))
        await pg.click('.modal [data-note=""]')
        await pg.click('[data-own="claim"]'); print("warn:", (await pg.inner_text('.modal'))[:200].replace("\n"," ")); print("still", await ev("reviews.filter(r=>r.uid==='u-x').length"), await ev("s.owner.meeting||'none'"))
        await pg.click('[data-cc="cancel"]'); print("after cancel", await ev("s.owner.meeting||'none'"), await ev("reviews.filter(r=>r.uid==='u-x').length"))
        await pg.click('[data-own="claim"]'); await ev("(()=>{const i=document.querySelector('[data-cslide]'); i.value=50; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true}));})()"); print("half", await ev("s.owner.meeting||'none'"))
        await ev("(()=>{const i=document.querySelector('[data-cslide]'); i.value=100; i.dispatchEvent(new Event('input',{bubbles:true}));})()"); print((await pg.inner_text('.modal'))[:120].replace("\n"," "), await ev("s.owner.meeting"))
        await pg.click('.modal [data-note=""]')
        print("after", await ev("reviews.filter(r=>r.uid==='u-x').length"), await ev("vRev('meeting').length"))
        await ev("s.ci.meeting={status:'ready', start:Date.now()-3600000}; render(true)"); await pg.click('[data-rev="open"]'); print("blocked:", (await pg.inner_text('.modal'))[:120].replace("\n"," "), await pg.locator('#rfm').count())
        await pg.click('.modal [data-note=""]')
        await pg.click('[data-acct="acct"]'); print("acct note:", await pg.locator('[data-nt]').count()); print(errs); await b.close()
asyncio.run(main())
