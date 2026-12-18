"""Browser test for chat file cards: real clicks, real downloads, downloaded files opened and checked."""
import subprocess, time, json, urllib.request, pathlib, sys, zipfile, os, py_compile, tempfile
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
shots = pathlib.Path(os.environ.get('SHOTS', root / 'tests' / 'screens')); shots.mkdir(exist_ok=True, parents=True)
srv = subprocess.Popen(['node', 'tests/serve.mjs'], cwd=root, stdout=subprocess.DEVNULL)
BASE = 'http://localhost:8799'; results = []
def check(name, cond): results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name)
def call(path, tok, body=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None)
    req.add_header('authorization', 'Bearer ' + tok); req.add_header('content-type', 'application/json')
    with urllib.request.urlopen(req) as r: return json.load(r)
try:
    time.sleep(1.5)
    with urllib.request.urlopen(urllib.request.Request('http://localhost:9911/auth/accounts:x', data=json.dumps({'email': 'ui@t.co'}).encode())) as r: auth = json.load(r)
    pid = call('/api/projects', auth['idToken'], {'agent': 'pixel', 'category': 'Business Websites'})['id']
    session = json.dumps({'id': auth['idToken'], 'refresh': 'r', 'exp': int(time.time() * 1000) + 3_000_000, 'email': 'ui@t.co'})
    tmp = pathlib.Path(tempfile.mkdtemp())
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1360, 'height': 860}, accept_downloads=True)
        ctx.add_init_script(f"try{{localStorage.setItem('tatya.session',{json.dumps(session)})}}catch(e){{}}")
        pg = ctx.new_page(); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto(f'{BASE}/#/project/{pid}'); pg.wait_for_selector('#in')
        def ask(text, n):
            pg.fill('#in', text); pg.click('#send button.p'); pg.wait_for_function(f"document.querySelectorAll('.fc').length>={n} || document.querySelectorAll('.msg .t').length>0 && !document.querySelector('.spin')", timeout=15000)
        # 1. simple HTML
        ask('Give me an HTML file.', 1)
        card = pg.locator('.fc').first
        check('file card shows name, type and size', 'index.html' in card.inner_text() and 'HTML Document' in card.inner_text() and ' B' in card.inner_text() and card.locator('.fi').inner_text() == 'HTML')
        check('chat shows a short sentence, not the code', '<html' not in pg.inner_text('#msgs'))
        with pg.expect_download() as d: pg.click('button:has-text("Download file")')
        f = tmp / d.value.suggested_filename; d.value.save_as(f); check('downloaded file is named index.html', f.name == 'index.html')
        html = f.read_text(); check('downloaded HTML content is exact', html.startswith('<!doctype html>') and 'Hello file' in html)
        o = ctx.new_page(); o.goto(f.as_uri()); o.wait_for_selector('h1'); check('downloaded HTML opens and runs', o.inner_text('h1') == 'Hello file' and o.evaluate('document.body.dataset.ran') == '1'); o.close()
        # preview in sandboxed iframe
        pg.click('.fc button[data-a=fpv]'); pg.wait_for_selector('iframe[data-fpv]')
        fr = pg.locator('iframe[data-fpv]'); check('preview iframe is sandboxed without same-origin', 'allow-scripts' in fr.get_attribute('sandbox') and 'allow-same-origin' not in fr.get_attribute('sandbox'))
        check('preview renders the page', pg.frame_locator('iframe[data-fpv]').locator('h1').inner_text() == 'Hello file')
        check('preview script cannot reach the app', pg.frame_locator('iframe[data-fpv]').locator('body').evaluate("()=>{try{return !!parent.document.title}catch(e){return false}}") is False)
        pg.screenshot(path=shots / 'file-card.png')
        # 5. ZIP with several files
        ask('Create a complete website and give me the ZIP.', 6)
        names = pg.locator('.fc .fm b').all_inner_texts(); check('multiple files listed with their own cards', all(n in names for n in ['style.css', 'script.js', 'assets/logo.svg']))
        with pg.expect_download() as d: pg.click('button:has-text("Download all as ZIP")')
        z = tmp / d.value.suggested_filename; d.value.save_as(z); zf = zipfile.ZipFile(z)
        check('ZIP is valid and keeps the folder structure', z.name.endswith('-files.zip') and zf.testzip() is None and sorted(zf.namelist()) == ['assets/logo.svg', 'index.html', 'script.js', 'style.css'])
        zf.extractall(tmp / 'site'); o = ctx.new_page(); o.goto((tmp / 'site' / 'index.html').as_uri()); o.wait_for_selector('h1')
        check('unzipped website works (css, js and image load)', o.evaluate("getComputedStyle(document.querySelector('h1')).color") == 'rgb(1, 2, 3)' and o.evaluate('document.body.dataset.ok') == 'yes'); o.close()
        # individual download of one of the website files + css type
        with pg.expect_download() as d: pg.locator('.fc:has-text("style.css") button:has-text("Download file")').click()
        check('individual css download works', d.value.suggested_filename == 'style.css')
        # 3. Python
        ask('Create a Python script.', 8)
        with pg.expect_download() as d: pg.locator('.fc:has-text("app.py") button:has-text("Download file")').click()
        py = tmp / 'app.py'; d.value.save_as(py); py_compile.compile(str(py), doraise=True)
        check('Python file is exact and compiles', py.read_text(encoding='utf-8') == 'def greet(name):\n\treturn f"héllo {name} ✓"  \n\nprint(greet("tatya"))\n')
        pg.locator('.fc:has-text("app.py") button:has-text("Preview")').click(); check('non-HTML preview shows the code', 'greet' in pg.locator('.fprev pre').inner_text())
        # 4. JSON
        ask('Give me a JSON file.', 9)
        with pg.expect_download() as d: pg.locator('.fc:has-text("config.json") button:has-text("Download file")').last.click()
        jf = tmp / 'config.json'; d.value.save_as(jf); check('JSON file downloads and parses', json.loads(jf.read_text())['items'] == [1, 2, 3])
        # 6. modify previously generated HTML
        ask('Please modify the HTML: add a footer to it', 10)
        pg.wait_for_function("[...document.querySelectorAll('.fc .fm b')].filter(b=>b.textContent==='index.html').length>=3")
        with pg.expect_download() as d: pg.locator('.fc:has-text("index.html") button:has-text("Download file")').last.click()
        mf = tmp / 'modified.html'; d.value.save_as(mf); o = ctx.new_page(); o.goto(mf.as_uri()); o.wait_for_selector('#f')
        check('modified file builds on the latest version and adds the change', o.inner_text('h1') == 'Full site' and o.inner_text('#f') == 'Added footer'); o.close()
        # normal chat still plain text and persists
        n = pg.locator('.fc').count(); ask('What is a JSON file?', n)
        check('normal question gets a plain answer with no file card', pg.locator('.fc').count() == n)
        pg.reload(); pg.wait_for_selector('.fc'); check('file cards survive a reload', pg.locator('.fc').count() >= n)
        # mobile layout
        m = b.new_context(viewport={'width': 390, 'height': 800}, accept_downloads=True); m.add_init_script(f"try{{localStorage.setItem('tatya.session',{json.dumps(session)})}}catch(e){{}}")
        mp = m.new_page(); mp.on('pageerror', lambda e: errors.append(str(e))); mp.goto(f'{BASE}/#/project/{pid}'); mp.wait_for_selector('.fc')
        mp.locator('.fc:has-text("index.html") button:has-text("Preview")').first.click(); mp.wait_for_selector('iframe[data-fpv]'); mp.screenshot(path=shots / 'file-card-mobile.png')
        check('no sideways scroll on phone with file cards', mp.evaluate('document.documentElement.scrollWidth<=innerWidth && document.querySelector(".msgs").scrollWidth<=document.querySelector(".msgs").clientWidth'))
        check('no browser errors', not errors); print(errors) if errors else None
        b.close()
finally:
    srv.terminate()
print(f"\n{sum(results)}/{len(results)} passed"); sys.exit(0 if all(results) else 1)
