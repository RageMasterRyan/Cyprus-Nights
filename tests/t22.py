import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":420,"height":900})
        await pg.goto("http://localhost:8765/index.html"); await pg.wait_for_timeout(2500)
        ev = pg.evaluate
        print(await ev("(()=>{s.area=[[wX(32.38),wY(34.80)],[wX(32.46),wY(34.80)],[wX(32.46),wY(34.73)],[wX(32.38),wY(34.73)]]; s.tab='bars'; s.view=null; s.dist='Custom'; render(); return vis().length+' '+document.querySelectorAll('.card[data-bar]').length+' '+document.querySelector('p.muted').innerText})()"))
        await b.close()
asyncio.run(main())
