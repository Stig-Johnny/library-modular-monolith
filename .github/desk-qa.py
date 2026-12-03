"""One-time screenshot and interaction check. Uses the image's local WebDriver."""
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

base = 'http://127.0.0.1:9515'
session = ''


def call(method, route, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = Request(base + route, data, {'Content-Type': 'application/json'}, method=method)
    try:
        with urlopen(req, timeout=20) as res:
            return json.load(res)['value']
    except HTTPError as e:
        raise RuntimeError(e.read().decode()[:2500]) from e


def post(route, body):
    return call('POST', session + route, body)


def js(code, *args):
    return post('/execute/sync', {'script': code, 'args': list(args)})


def cdp(cmd, params):
    return post('/goog/cdp/execute', {'cmd': cmd, 'params': params})


def wait(predicate):
    for _ in range(60):
        if predicate():
            return
        time.sleep(0.1)
    raise AssertionError('Timed out waiting for browser state')


def click(selector, touch):
    target = post('/element', {'using': 'css selector', 'value': selector})
    if touch:
        actions = [{'type': 'pointerMove', 'duration': 0, 'origin': target, 'x': 0, 'y': 0},
                   {'type': 'pointerDown', 'button': 0}, {'type': 'pointerUp', 'button': 0}]
        js("document.querySelector(arguments[0]).scrollIntoView({block:'center'})", selector)
        post('/actions', {'actions': [{'type': 'pointer', 'id': 'finger',
             'parameters': {'pointerType': 'touch'}, 'actions': actions}]})
        call('DELETE', session + '/actions')
    else:
        post('/element/' + next(iter(target.values())) + '/click', {})


def screenshot(name):
    js('window.scrollTo(0,0)')
    size = cdp('Page.getLayoutMetrics', {})['cssContentSize']
    payload = cdp('Page.captureScreenshot', {'format': 'png', 'captureBeyondViewport': True,
                  'clip': dict(size, scale=1)})['data']
    for start in range(0, len(payload), 3000):
        print('DEMO_PNG', name, start, payload[start:start+3000])
    print('DEMO_SIZE', name, size)


def no_overflow(width):
    bounds = js('return [innerWidth, document.documentElement.scrollWidth]')
    assert bounds[0] == width and bounds[1] <= width, bounds


def rendered(selector):
    return js("return document.querySelector(arguments[0]).textContent", selector)


def desk(label, backend, touch, origin):
    post('/url', {'url': origin})
    wait(lambda: js("return !document.querySelector('#reset').disabled"))
    js("const s=document.querySelector('#backend');s.value=arguments[0];s.dispatchEvent(new Event('change'))", backend)
    wait(lambda: not js("return document.querySelector('#backend').disabled"))
    click('#reset', touch)
    wait(lambda: not js("return document.querySelector('#reset').disabled"))
    for selector, value in [('#title','Browser Journal'),('#author','Sample Reader'),('#isbn','0201633612')]:
        js("document.querySelector(arguments[0]).value=arguments[1]",selector,value)
    click('#add-book', touch)
    wait(lambda: js("return document.querySelector('#copy-isbn').value")=='0201633612')
    click('#add-copy', touch)
    wait(lambda: '2 messages match' in rendered('#copy-comparison'))
    assert rendered('#selected-title')=='Browser Journal'
    click('#register', touch)
    wait(lambda: 'New patron selected' in rendered('#status'))
    click('#hold', touch)
    wait(lambda: '5 messages match' in rendered('#hold-comparison'))
    wait(lambda: 'Active' in rendered('#sheet-rows'))
    wait(lambda: js("return document.querySelectorAll('#live-events li').length")>=7)
    assert rendered('#patron')=='1'
    assert rendered('#book')=='Held for this patron'
    assert js("return document.querySelectorAll('#messages li').length")==5
    no_overflow(390 if touch else 1440)
    screenshot(label+'-'+backend)
    print('PASS',label,backend,'title/copy/patron/hold/sheet/SSE, diagrams, geometry',flush=True)


driver = subprocess.Popen([sys.argv[2], '--port=9515'], stdout=subprocess.DEVNULL)
api = subprocess.Popen([sys.argv[4], 'exec',sys.argv[5]], stdout=subprocess.PIPE,text=True)
api_origin = api.stdout.readline().strip().removeprefix('Open ')
assert re.fullmatch(r'http://127[.]0[.]0[.]1:[0-9]+',api_origin)
app = subprocess.Popen([sys.argv[1], '--disallow-code-generation-from-strings', 'demo/live-hold.mjs', '--dotnet', api_origin],
                       stdout=subprocess.PIPE, text=True)
try:
    line = app.stdout.readline()
    match = re.fullmatch(r'Open (http://127\.0\.0\.1:[0-9]+) to place a hold\.\n', line)
    assert match, line
    for attempt in range(40):
        try:
            if call('GET', '/status')['ready']:
                break
        except URLError:
            time.sleep(.2)
    caps = {'browserName': 'chrome', 'goog:chromeOptions': {'binary': sys.argv[3], 'args': [
        '--headless=new', '--disable-background-networking', '--no-first-run', '--disable-dev-shm-usage']}}
    session = '/session/' + call('POST', '/session', {'capabilities': {'alwaysMatch': caps}})['sessionId']
    for label, width, height, touch in [('desktop', 1440, 1000, False), ('phone', 390, 844, True)]:
        cdp('Emulation.setDeviceMetricsOverride', {'width': width, 'height': height,
            'deviceScaleFactor': 1, 'mobile': touch})
        cdp('Emulation.setTouchEmulationEnabled', {'enabled': touch})
        for backend in ['node','dotnet']:
            desk(label,backend,touch,match.group(1))
finally:
    try:
        if session:
            call('DELETE', session)
    finally:
        for proc in (app, api, driver):
            proc.terminate()
            proc.wait(timeout=10)
