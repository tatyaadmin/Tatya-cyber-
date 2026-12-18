"""End-to-end test: real app + real server code, with stand-in external services (tests/mock.mjs)."""
import subprocess, time, json, urllib.request, urllib.error, pathlib, sys, zipfile, io, os
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
shots = pathlib.Path(os.environ.get('SHOTS', root / 'tests' / 'screens')); shots.mkdir(exist_ok=True, parents=True)
srv = subprocess.Popen(['node', 'tests/serve.mjs'], cwd=root, stdout=subprocess.DEVNULL)
BASE = 'http://localhost:8799'; results = []
def check(name, cond): results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name)
def call(path, tok=None, body=None, method=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None, method=method)
    if tok: req.add_header('authorization', 'Bearer ' + tok)
    try:
        with urllib.request.urlopen(req) as r: return r.status, r.read().decode()
    except urllib.error.HTTPError as e: return e.code, e.read().decode()
def tok(email):
    with urllib.request.urlopen(urllib.request.Request('http://localhost:9911/auth/accounts:x', data=json.dumps({'email': email}).encode())) as r: return json.load(r)['idToken']
try:
    time.sleep(1.5)
    s, cfg = call('/api/config'); check('config hides server secrets', s == 200 and 'test-secret' not in cfg)
    check('unauthenticated request rejected', call('/api/projects')[0] == 401)
    check('tampered token rejected', call('/api/projects', tok('a@t.co')[:-6] + 'AAAAAA')[0] == 401)
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1360, 'height': 860}, accept_downloads=True); pg = ctx.new_page()
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('dialog', lambda d: d.accept())
        pg.goto(BASE); pg.wait_for_selector('.hero'); pg.screenshot(path=shots / 'home.png')
        pg.click('nav >> text=Start Building'); pg.click('text=Business Websites')
        pg.click('button:has-text("Select Atlas")'); pg.wait_for_selector('#auth')
        pg.fill('#em', 'client@t.co'); pg.fill('#pw', 'secret123'); pg.click('button:has-text("Create account")')
        pg.wait_for_selector('button:has-text("Select Atlas")'); pg.click('button:has-text("Select Atlas")')
        pg.click('text=Business Websites') if pg.url.endswith('categories') else None
        pg.wait_for_selector('#in', timeout=8000); check('project workspace opens', '#/project/' in pg.url)
        pg.fill('#in', 'A website for my bakery'); pg.click('#send button.p')
        pg.wait_for_selector('button.chip:has-text("Local families")'); check('agent replies with option chips (after model fallback)', True)
        pg.click('button:has-text("Create blueprint") >> nth=0'); pg.wait_for_selector('text=Awaiting your approval'); check('blueprint shown', True)
        pid = pg.url.split('/')[-1]; ct = tok('client@t.co')
        check('build blocked before approval', call(f'/api/projects/{pid}/plan', ct, {})[0] == 409)
        pg.screenshot(path=shots / 'blueprint.png')
        pg.click('text=Approve Project Plan'); pg.click('text=Start development')
        pg.wait_for_selector('#pv'); pg.frame_locator('#pv').locator('h1:has-text("Bakery")').wait_for(); check('build produces working preview', True)
        pg.frame_locator('#pv').locator('a:has-text("About")').click(); pg.frame_locator('#pv').locator('h1:has-text("About us")').wait_for(); check('preview page navigation works', True)
        pg.click('.tabs >> text=Checks'); pg.click('text=Run checks'); pg.wait_for_selector('.body table')
        check('automated checks pass', pg.locator('.body td.bad').count() == 0 and pg.locator('.body td.ok').count() > 5)
        pg.click('text=Sentinel code review'); pg.wait_for_selector('.msg >> text=code reading'); check('Sentinel review posted', True)
        pg.fill('#in', 'Make it more premium'); pg.click('#send button.p');   pg.frame_locator('#pv').locator('h1:has-text("Premium Bakery")').wait_for(); check('modification edits source', True)
        pg.screenshot(path=shots / 'workspace.png')
        pg.click('text=Undo last change'); pg.wait_for_function("!document.querySelector('.spin')")
        pg.click('.tabs >> text=Files'); pg.click('button.chip:has-text("index.html")'); check('undo restores previous version', 'Premium' not in pg.inner_text('.body pre'))
        with pg.expect_download() as d: pg.click('text=Download source ZIP')
        z = zipfile.ZipFile(d.value.path()); check('source ZIP is valid', z.testzip() is None and 'index.html' in z.namelist())
        pg.set_input_files('#up', files=[{'name': 'notes.txt', 'mimeType': 'text/plain', 'buffer': b'open 9 to 5'}]); pg.wait_for_selector('text=File attached.')
        pg.click('text=Back up to storage'); pg.wait_for_selector('text=Backup saved.'); check('upload and backup reach storage', True)
        pg.reload(); pg.wait_for_selector('.msg.u'); check('conversation persists after reload', 'bakery' in pg.inner_text('#msgs'))
        other = tok('other@t.co')
        check('another client cannot open the project', call(f'/api/projects/{pid}', other)[0] == 404)
        check('non-admin blocked from admin', call('/api/admin/overview', ct)[0] == 403)
        s, a = call('/api/admin/overview', tok('admin@t.co')); a = json.loads(a); check('admin sees clients, usage and model errors', s == 200 and a['projects'] and a['usage'])
        _, made = call('/api/projects', ct, {'agent': 'nova', 'category': 'SaaS Applications'}); made = json.loads(made)['id']
        check('project deletion works', call(f'/api/projects/{made}', ct, method='DELETE')[0] == 200 and call(f'/api/projects/{made}', ct)[0] == 404)
        pg.click('nav >> text=Dashboard'); pg.wait_for_selector('a.card'); pg.screenshot(path=shots / 'dashboard.png')
        m = b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=1).new_page(); m.on('pageerror', lambda e: errors.append(str(e)))
        for route in ['', '#/categories', '#/team', '#/auth', '#/settings']:
            m.goto(BASE + '/' + route); m.wait_for_selector('nav')
            check(f'no sideways scroll on phone {route or "home"}', m.evaluate('document.documentElement.scrollWidth<=innerWidth'))
        m.goto(BASE); m.screenshot(path=shots / 'mobile.png')
        m.goto(BASE + '/#/auth'); m.fill('#em', 'client@t.co'); m.fill('#pw', 'secret123'); m.click('button:has-text("Sign in") >> nth=-1'); m.wait_for_selector('a.card'); m.click('a.card'); m.wait_for_selector('#msgs'); m.screenshot(path=shots / 'mobile-chat.png')
        check('no sideways scroll on phone workspace', m.evaluate('document.documentElement.scrollWidth<=innerWidth'))
        f = b.new_page(); f.on('pageerror', lambda e: errors.append(str(e))); f.goto((root / 'tatya.html').as_uri()); f.wait_for_selector('.hero'); check('standalone HTML opens and explains setup', 'standalone page' in f.inner_text('body'))
        check('no browser errors', not errors); print(errors) if errors else None
        b.close()
finally:
    srv.terminate()
print(f"\n{sum(r for _, r in results)}/{len(results)} passed"); sys.exit(0 if all(r for _, r in results) else 1)
