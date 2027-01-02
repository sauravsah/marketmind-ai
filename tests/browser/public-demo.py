"""Exercise anonymous access during delayed auth and quota UI without a provider."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os, subprocess, shutil

P=Path(__file__).resolve().parents[2]
MOCK=(P/'tests/browser/draft-regression.py').read_text().split("MOCK='''")[1].split("'''")[0].replace("generationEnabled:false","generationEnabled:true,compact:true,dailyLimit:4,sharedLimit:8")
anon=MOCK.replace("async()=>({configured:true,user,session:{user}})", "async()=>{await new Promise(resolve=>window.releaseAuth=resolve);return {configured:true,user:null,session:null}}")
srv=subprocess.Popen(['node','server.mjs'],cwd=P,env={**os.environ,'PORT':'4184'},stdout=subprocess.DEVNULL)
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.getenv('CHROME_BIN') or shutil.which('chromium'),args=['--no-sandbox'])
  for width in (320,390,1280):
   errors=[]; calls=[]
   page=b.new_page(viewport={'width':width,'height':830},reduced_motion='reduce')
   page.set_default_timeout(9000)
   page.on('pageerror',lambda e:errors.append(str(e)))
   page.route('**/js/auth.js',lambda r:r.fulfill(content_type='text/javascript',body=anon))
   page.route('**/api/**',lambda r:(calls.append(r.request.url),r.abort()))
   page.add_init_script("window.demoEvents=[]; window.marketmindTrack=(name)=>{window.demoEvents.push(name)};")
   page.goto('http://localhost:4184/')
   page.get_by_role("button",name="Try the free demo",exact=True).wait_for()
   page.screenshot(path=f"/tmp/landing-{width}.png",timeout=30000)
   page.get_by_role('button',name='Try the free demo',exact=True).click()
   page.evaluate('window.releaseAuth()')
   assert not page.locator('.public-loading').count()
   def click(name):
    page.get_by_role('button',name=name).first.click()
   assert 'Gen Z students' in page.locator('.guided-demo').inner_text()
   click('View sample research')
   click('Back')
   click('View sample research')
   click('Review audience claims')
   assert page.get_by_role('button',name='Open the radar').is_disabled()
   click('Approve')
   click('Open the radar')
   click('Campus run-club challenges')
   click('Build campaign direction')
   page.get_by_text('Run your first 5K',exact=False).first.wait_for()
   events=page.evaluate('() => Array.from(window.demoEvents)')
   print('milestones',width,events,flush=True)
   assert events==['Demo opened','Demo research viewed','Demo audience viewed','Demo radar viewed','Demo completed']
   if width!=390:
    click('Start my own brief for free')
    page.get_by_text('Create your account.',exact=True).wait_for()
    assert page.evaluate('window.demoEvents.at(-1)')=='Demo signup clicked'
    assert not calls and not errors,(calls,errors)
    page.close()
    print('demo to signup',width,'OK')
    continue
   page.keyboard.press('Escape')
   page.locator('.guided-demo').wait_for(state='detached')
   assert page.url.endswith("/")
   click('See pricing')
   assert '8 shared across the site' in page.locator('#pricing').inner_text()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
   assert not calls and not errors,(calls,errors)
   page.close()
   print('demo',width,'OK')
  page=b.new_page()
  page.set_default_timeout(4000)
  page.route('**/js/auth.js',lambda r:r.fulfill(content_type='text/javascript',body=MOCK))
  page.route('**/api/**',lambda r:(calls.append(r.request.url),r.abort()))
  page.route('**/api/usage?membership=1',lambda r:r.fulfill(json={'founding':None}))
  page.route('**/api/usage',lambda r:r.fulfill(json={'remaining':1,'sharedRemaining':1,'sharedAvailable':True,'resetAt':4102444800000}))
  page.goto('http://localhost:4184/#dashboard')
  click('Skip tour')
  page.goto('http://localhost:4184/#strategy')
  page.locator('#strategy-idea').fill('Coffee decision')
  page.locator('#strategy-market').fill('India')
  page.get_by_text('1 left sitewide',exact=False).first.wait_for()
  prompts=[]
  page.on('dialog',lambda d:(prompts.append(d.message),d.dismiss()))
  page.locator('#strategy-form [type=submit]').click()
  assert prompts and 'last available' in prompts[0] and not calls,(prompts,calls)
  assert page.locator('#strategy-idea').input_value()=='Coffee decision'
  print('cancel last run OK')
  page.locator('[data-action="open-feedback"]').first.evaluate("e=>e.click()")
  for theme in ("light","dark"):
   page.evaluate("t=>document.documentElement.dataset.theme=t",theme)
   for sel in ("#feedback-category","#feedback-category option:first-child","#feedback-message"):
    fg,bg=page.locator(sel).evaluate("el=>[getComputedStyle(el).color,getComputedStyle(el).backgroundColor]")
    assert fg!=bg and bg!="rgba(0, 0, 0, 0)",(theme,sel,fg,bg)
  print("feedback colors OK")
finally:srv.terminate()
