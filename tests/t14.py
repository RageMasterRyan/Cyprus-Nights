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
        await ev("s.view='bar'; s.id='meeting'; render()"); await pg.click('[data-own="claim"]'); await ok(); await pg.click('[data-own="verify"]')
        print("open after verify", await ev("s.ot['b:meeting'].open"), await pg.locator('[data-otab]').count())
        # add tab
        await pg.click('[data-otab="add"]')
        await pg.select_option('#own-day','4'); await pg.select_option('#own-start','1200'); await pg.select_option('#own-end','1380')
        await pg.fill('#of-title','Quiz night'); await pg.wait_for_timeout(200)
        print("prev:", await pg.inner_text('#ev-prev'))
        await pg.click('[data-own="add"]'); await ok()
        print(await ev("events.filter(e=>e.owner&&e.bar==='meeting').slice(0,2).map(e=>e.title+'|'+e.time)"))
        # edit profile
        await pg.click('[data-otab="edit"]')
        await pg.fill('#ed-name','The Meeting Bar X'); await pg.fill('#ed-bio','Best pool table in town.')
        await pg.select_option('#ed-hon','1')
        await pg.select_option('[data-edh="5:c"]','1560')
        await pg.click('[data-ed="save"]'); await ok()
        print(await ev("[bars.meeting.name, bars.meeting.hours, HRS.meeting[5]]"))
        print("about:", await pg.locator('h3', has_text='About').count())
        # collapse
        await pg.click('[data-ot="toggle"]'); print("tabs after collapse", await pg.locator('[data-otab]').count())
        # picture
        await pg.click('[data-ot="toggle"]'); await pg.click('[data-otab="edit"]')
        import base64
        open('/tmp/p.png','wb').write(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
        await pg.set_input_files('[data-edpic]','/tmp/p.png'); await pg.wait_for_timeout(600)
        await pg.click('[data-ed="save"]'); await ok(); print("pic", await ev("Object.keys(PICS)"))
        # act
        await ev("s.view='act'; s.id='cowboy'; render()"); await pg.click('[data-aown="claim"]'); await ok(); await pg.click('[data-aown="verify"]')
        await pg.click('[data-otab="add"]'); print("act prev:", await pg.inner_text('#ev-prev'))
        await pg.select_option('#af-bar', await ev("BAR_KEYS.filter(k=>bars[k].dist==='Paphos')[0]")); await pg.select_option('#aown-start','1260')
        await pg.click('[data-aown="add"]'); await ok()
        await pg.click('[data-otab="edit"]'); await pg.fill('#ed-bio','Country singer'); await pg.click('[data-ed="save"]'); await ok()
        print("act about", await pg.locator('h3', has_text='About').count())
        await pg.screenshot(path="/tmp/s.png")
        print("errs", errs); await b.close()
asyncio.run(main())
