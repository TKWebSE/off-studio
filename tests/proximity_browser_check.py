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
        page.mouse.move(x,y)
        page.wait_for_timeout(180)
        assert float(button.evaluate("(e)=>e.style.getPropertyValue('--near-scale')"))>1.10
        assert float(page.locator('.nav button[data-nav] > span').first.evaluate("(e)=>getComputedStyle(e).scale"))>1.10
        assert button.bounding_box()==bounds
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
        print('Gaussian hover / unchanged hit area / reduced motion / keyboard / mobile baseline: PASS')
    finally:
        browser.close(); server.shutdown()
