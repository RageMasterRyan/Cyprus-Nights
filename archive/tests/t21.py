import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":420,"height":900})
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/index.html"); await pg.wait_for_timeout(2500)
        ev = pg.evaluate
        await ev("s.tab='bars'; s.view=null; render()")
        print("n bars paphos", await ev("vis().length"))
        await pg.click('[data-dist="Custom"]'); print("tab", await ev("s.tab+' drawing='+s.drawing+' custom='+s.custom"))
        cv = pg.locator('#mapcv'); await cv.scroll_into_view_if_needed(); bb = await cv.bounding_box(); print(bb)
        cx, cy = bb["x"]+bb["width"]/2, bb["y"]+bb["height"]/2
        await pg.mouse.move(cx-60, cy-60); await pg.mouse.down()
        for i in range(12):
            import math
            a = i/12*2*math.pi; await pg.mouse.move(cx+70*math.cos(a), cy+70*math.sin(a))
        await pg.mouse.up(); await pg.wait_for_timeout(300)
        print("after", await ev("s.tab+' dist='+s.dist+' area='+(s.area?s.area.length:0)+' vis='+vis().length"))
        print((await pg.inner_text('#app'))[200:420].replace("\n"," | "))
        await pg.click('[data-dist="Limassol"]'); await pg.click('[data-dist="Custom"]'); print("redraw needed:", await ev("s.tab+' '+s.drawing"))
        print(errs); await b.close()
asyncio.run(main())
