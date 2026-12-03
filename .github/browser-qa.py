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


def replay(label, touch):
    post('/url', {'url': Path('demo/duplicate-hold.html').resolve().as_uri()})
    for port in ['node', 'dotnet']:
        if port == 'dotnet':
            click('input[value="dotnet"] + span', touch)
        for step in range(1, 13):
            click('#next', touch)
            assert js("return document.querySelector('#progress').value") == step
            assert js("return document.querySelectorAll('[aria-current=step]').length") == 1
        assert js("return !document.querySelector('#result').hidden")
        assert js("return document.querySelector('#counter').textContent").startswith(
            'Node' if port == 'node' else 'C#')
    errors = js("""
      const centers = [...document.querySelectorAll('#heads span')].map(e=>{
        const r=e.getBoundingClientRect();return (r.left+r.right)/2})
      const {steps,lanes}=JSON.parse(document.querySelector('#replay-data').textContent)
      const errors=[]
      for(const [i,row] of [...document.querySelectorAll('.message')].entries()){
        const {sender,receiver}=steps[i], a=row.querySelector('.arrow').getBoundingClientRect(),
          c=row.querySelector('.caption').getBoundingClientRect(), r=row.getBoundingClientRect(),
          start=centers[lanes.indexOf(sender)], end=centers[lanes.indexOf(receiver)]
        if(Math.abs(a.left-Math.min(start,end))>2 ||
          (start!==end && Math.abs(a.right-Math.max(start,end))>2) ||
          c.left<r.left-1 || c.right>r.right+1 || c.bottom>r.bottom+1) errors.push(i+1)
      }
      return errors""")
    screenshot('replay-' + label)
    assert not errors, ('misaligned arrows or clipped captions', errors)


def live(label, touch, origin):
    post('/url', {'url': origin})
    wait(lambda: js("return !document.querySelector('#hold').disabled"))
    click('#hold', touch)
    wait(lambda: js("return document.querySelector('#heading').textContent==='Recorded messages'"))
    assert js("return document.querySelector('#messages').children.length") == 5
    assert js("return ['status','book','patron','sheet'].map(id=>document.getElementById(id).textContent)") == [
        'Node · 5 messages match the diagram', 'Held for this patron', '1', 'Active']
    screenshot('live-' + label)
    click('#reset', touch)
    wait(lambda: js("return !document.querySelector('#hold').disabled"))
    assert js("return document.querySelector('#book').textContent") == 'Available'


driver = subprocess.Popen([sys.argv[2], '--port=9515'], stdout=subprocess.DEVNULL)
app = subprocess.Popen([sys.argv[1], '--disallow-code-generation-from-strings', 'demo/live-hold.mjs'],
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
        replay(label, touch)
        no_overflow(width)
        live(label, touch, match.group(1))
        no_overflow(width)
        print('PASS', label, width, height, 'both recordings, geometry, hold, reset and overflow')
finally:
    try:
        if session:
            call('DELETE', session)
    finally:
        for proc in (app, driver):
            proc.terminate()
            proc.wait(timeout=10)
