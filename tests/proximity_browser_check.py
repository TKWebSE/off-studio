# Run with python and playwright; CHROMIUM_PATH is optional.
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from threading import Thread
from os import environ
from playwright.sync_api import sync_playwright

class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def serve(directory):
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=str(directory)))
    Thread(target=server.serve_forever,daemon=True).start()
    return server,f'http://127.0.0.1:{server.server_port}/'

def launch(playwright):
    kw={'args':['--no-sandbox']}
    if environ.get('CHROMIUM_PATH'):
        kw['executable_path']=environ['CHROMIUM_PATH']
    return playwright.chromium.launch(**kw)

with sync_playwright() as playwright:
    server,url=serve(Path(__file__).resolve().parents[1])
    browser=launch(playwright)
    try:
        page=browser.new_page(viewport={'width':1280,'height':800})
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto(url)
        button=page.locator('.nav button[data-nav]').first
        button.wait_for()
        bounds=button.bounding_box()
        x=bounds['x']+bounds['width']/2
        y=bounds['y']+bounds['height']/2
        # Build a stable geometric grid on both sides of every original button
        # boundary, and at each adjacent gap's midpoint, at glyph and button heights.
        geometry=page.evaluate("""() => Array.from(document.querySelectorAll('.nav button[data-nav]'), button=>{
            const r=button.getBoundingClientRect(), glyph=button.querySelector('span'), g=glyph.getBoundingClientRect();
            return {name:button.dataset.nav,left:r.left,right:r.right,top:r.top,bottom:r.bottom,
                    gx:g.x,gy:g.y,gw:g.width,gh:g.height,pointer:getComputedStyle(glyph).pointerEvents};
        })""")
        points=[]
        expected=[]
        for g in geometry:
            assert g['pointer']=='none' and g['gw'] < g['right']-g['left'], g
            for yy in [g['gy']+g['gh']/2,(g['top']+g['bottom'])/2]:
                for xx,owner in [(g['left']-2,None),(g['left']+2,g['name']),
                                 (g['right']-2,g['name']),(g['right']+2,None)]:
                    points.append([xx,yy]); expected.append(owner)
        for a,b in zip(geometry,geometry[1:]):
            assert b['left']>a['right']
            points.append([(a['right']+b['left'])/2,(a['top']+a['bottom'])/2])
            expected.append(None)
        hits=lambda:page.evaluate("""points => points.map(([x,y])=>document.elementFromPoint(x,y)?.closest('button[data-nav]')?.dataset.nav ?? null)""",points)
        assert hits()==expected,(hits(),expected)
        before_boxes=page.locator('.nav button[data-nav]').evaluate_all(
            "(nodes)=>nodes.map(n=>n.getBoundingClientRect().toJSON())")
        page.mouse.move(x,y)
        page.wait_for_timeout(180)
        assert float(button.evaluate("(e)=>e.style.getPropertyValue('--near-scale')"))>1.10
        assert float(page.locator('.nav button[data-nav] > span').first.evaluate("(e)=>getComputedStyle(e).scale"))>1.10
        assert button.bounding_box()==bounds
        assert hits()==expected,(hits(),expected)
        assert page.locator('.nav button[data-nav]').evaluate_all(
            "(nodes)=>nodes.map(n=>n.getBoundingClientRect().toJSON())")==before_boxes
        if environ.get('OFFSTUDIO_MOTION_SCREENSHOT'):
            page.screenshot(path=environ['OFFSTUDIO_MOTION_SCREENSHOT'], type='jpeg', quality=88)
        # Clicking gap near active first icon must not navigate.
        gap=(geometry[0]['right']+geometry[1]['left'])/2
        old_hash=page.evaluate("location.hash")
        page.mouse.click(gap,y)
        assert page.evaluate("location.hash")==old_hash
        page.mouse.move(5,5)
        page.wait_for_timeout(180)
        assert not button.evaluate("(e)=>e.style.getPropertyValue('--near-scale')")
        page.emulate_media(reduced_motion='reduce')
        page.mouse.move(x,y)
        page.wait_for_timeout(120)
        assert not button.evaluate("(e)=>e.style.getPropertyValue('--near-scale')")
        assert page.locator('.nav button[data-nav] > span').first.evaluate("(e)=>getComputedStyle(e).scale") in ('none','1')

        page.locator('button[data-nav=dictionary]').focus(); page.keyboard.press('Enter')
        page.wait_for_function("location.hash==='#dictionary'")

        assert not errors,errors
        mobile=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
        mobile.goto(url)
        item=mobile.locator('.nav button[data-nav]').first
        item.wait_for()
        assert not item.evaluate("(e)=>e.style.getPropertyValue('--near-scale')")
        assert mobile.locator('.nav button[data-nav] > span').first.evaluate("(e)=>getComputedStyle(e).scale") in ('none','1')
        print('Gaussian hover / button boundaries and adjacent gaps / reduced motion / keyboard / mobile baseline: PASS')
    finally:
        browser.close(); server.shutdown()
