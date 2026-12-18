/*__FILEDETECT__*/
const AG = {
  nova:{name:'Nova',role:'SaaS Development',c:'#3b46b8',intro:'Turns a software idea into a product with accounts, plans and dashboards.',skills:['SaaS architecture','Authentication','Subscriptions','User dashboards','Multi-tenancy'],cats:['SaaS Applications','Web Applications','Custom Projects']},
  carter:{name:'Carter',role:'E-commerce Development',c:'#a4501c',intro:'Plans shops that are easy to browse, buy from and manage.',skills:['Product management','Carts','Checkout','Payment planning','Order management'],cats:['E-Commerce']},
  atlas:{name:'Atlas',role:'Business Websites',c:'#17614a',intro:'Builds credible company sites that bring in enquiries.',skills:['Corporate sites','Landing pages','Portfolios','Content structure','SEO basics'],cats:['Business Websites']},
  pixel:{name:'Pixel',role:'UI/UX and Frontend',c:'#8a2f6b',intro:'Designs clear, responsive interfaces people enjoy using.',skills:['UI design','User experience','Responsive layout','Animation','Design systems'],cats:['Business Websites','E-Commerce','Web Applications','Custom Projects']},
  orion:{name:'Orion',role:'Backend and Database',c:'#1f5a7a',intro:'Designs the data model, APIs and access rules behind your product.',skills:['Backend architecture','Database design','APIs','Auth systems','Integrations'],cats:['SaaS Applications','Web Applications','Custom Projects']},
  sentinel:{name:'Sentinel',role:'Security and QA',c:'#3c4048',intro:'Reviews code for security holes, weak input handling and defects.',skills:['Security review','Auth review','Input validation','Performance checks','Release readiness'],cats:['SaaS Applications','Web Applications','E-Commerce','Custom Projects']}
};
const CATS = [
  ['Business Websites','A credible home for your company or personal brand.',['Corporate and company websites','Portfolio and personal brand','Agency websites','Landing pages'],'atlas'],
  ['E-Commerce','Sell physical or digital products online.',['Online and fashion stores','Multi-vendor marketplaces','Wholesale and subscriptions','Digital products'],'carter'],
  ['SaaS Applications','Software your customers subscribe to.',['AI-powered SaaS','CRM, ERP, business tools','Analytics dashboards','Subscription apps'],'nova'],
  ['Web Applications','Tools for your customers or team.',['Customer portals and admin','Booking platforms','Management systems','Education and community'],'nova'],
  ['Custom Projects','Something new that needs its own plan.',['Startup MVPs','Custom software','API-based applications','AI-powered applications'],'orion'],
  ['I have a different idea','Describe it in your own words and we will shape it together.',[],'nova']
];
const ART = i => '<svg class="art" viewBox="0 0 240 110" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' + [
  '<rect x="60" y="20" width="120" height="70" rx="6"/><path d="M60 36h120M76 52h50M76 64h34"/><rect x="138" y="50" width="28" height="26" rx="3"/>',
  '<path d="M70 28h14l12 42h60l12-30H90"/><circle cx="104" cy="85" r="6"/><circle cx="148" cy="85" r="6"/>',
  '<path d="M62 88h116M76 88V62M104 88V42M132 88V54M160 88V26M70 48l34-22 28 14 30-24"/>',
  '<rect x="55" y="18" width="90" height="66" rx="6"/><rect x="132" y="38" width="44" height="56" rx="8"/><path d="M68 36h50M68 50h40"/>',
  '<circle cx="80" cy="55" r="14"/><circle cx="160" cy="30" r="10"/><circle cx="158" cy="82" r="14"/><path d="M93 50l58-17M92 63l53 15"/>',
  '<path d="M120 20v14M120 76v14M85 55H70M170 55h-15M95 30l10 10M145 30l-10 10"/><circle cx="120" cy="55" r="20"/>'][i] + '</svg>';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mem = {};
const LS = { get(k){ try { return localStorage.getItem(k) ?? mem[k] } catch { return mem[k] } }, set(k,v){ mem[k]=v; try { v==null?localStorage.removeItem(k):localStorage.setItem(k,v) } catch {} } };
const av = (k,s='') => `<span class="av ${s}" style="background:${AG[k]?.c||'#666'}">${esc(AG[k]?.name[0]||'?')}</span>`;
let toastT; function toast(m){ const t=$('#toast'); t.textContent=m; t.style.display='block'; clearTimeout(toastT); toastT=setTimeout(()=>t.style.display='none',7000) }
const S = { cfg:null, cfgError:'', session:JSON.parse(LS.get('tatya.session')||'null'), me:null, projects:[], cur:null, msgs:[], files:[], tab:'overview', view:'chat', busy:'', category:null, errors:[], page:'index.html', mobilePv:false };
const base = () => (LS.get('tatya.server') || (location.protocol.startsWith('http') ? '' : null));

async function loadConfig(){
  S.cfg=null; S.cfgError='';
  if (base()===null) return void (S.cfgError='no-server');
  try { const r=await fetch(base()+'/api/config'); if(!r.ok) throw 0; S.cfg=await r.json(); if(typeof S.cfg.ai!=='boolean') throw 0; }
  catch { S.cfg=null; S.cfgError='unreachable'; }
}

/* ---------- auth (Firebase REST; Google popup uses the Firebase SDK) ---------- */
const AUTHMSG = {EMAIL_EXISTS:'That email already has an account.',INVALID_LOGIN_CREDENTIALS:'Wrong email or password.',INVALID_PASSWORD:'Wrong email or password.',EMAIL_NOT_FOUND:'No account with that email.',INVALID_EMAIL:'Enter a valid email.',OPERATION_NOT_ALLOWED:'This sign-in method is not enabled in Firebase.',TOO_MANY_ATTEMPTS_TRY_LATER:'Too many attempts. Try again later.'};
async function fbAuth(method, body){
  const f=S.cfg.firebase, r=await fetch(`${f.authBase}/accounts:${method}?key=${encodeURIComponent(f.apiKey)}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const d=await r.json(); if(!r.ok){ const c=(d.error?.message||'').split(' ')[0]; throw new Error(AUTHMSG[c]||d.error?.message||'Sign-in failed.') } return d;
}
function setSession(s){ S.session=s; LS.set('tatya.session', s?JSON.stringify(s):null); if(!s){S.me=null;S.cur=null;S.projects=[]} }
async function token(){
  const s=S.session; if(!s) throw new Error('Please sign in.');
  if(Date.now()<s.exp-60000) return s.id;
  const f=S.cfg.firebase, r=await fetch(`${f.tokenBase}/token?key=${encodeURIComponent(f.apiKey)}`,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:s.refresh})});
  if(!r.ok){ setSession(null); location.hash='#/auth'; throw new Error('Please sign in again.') }
  const d=await r.json(); setSession({...s,id:d.id_token,refresh:d.refresh_token,exp:Date.now()+d.expires_in*1000}); return d.id_token;
}
async function api(path, opts={}){
  if(!S.cfg) throw new Error('The server is not connected.');
  const h={authorization:'Bearer '+await token()}; let body=opts.body;
  if(body && !(body instanceof FormData) && !(body instanceof Blob)){ h['content-type']='application/json'; body=JSON.stringify(body) }
  const r=await fetch(base()+'/api/'+path,{method:opts.method||(body?'POST':'GET'),headers:h,body});
  const d=await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||`Request failed (${r.status}).`); return d;
}
const signedIn = d => setSession({id:d.idToken,refresh:d.refreshToken,exp:Date.now()+Number(d.expiresIn||3600)*1000,email:d.email});
async function afterSignIn(){ S.me=null; location.hash = S.category ? '#/team' : '#/dashboard'; }
async function googleSignIn(){
  const [{initializeApp},A]=await Promise.all([import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js')]);
  const f=S.cfg.firebase; S.fbApp ||= initializeApp({apiKey:f.apiKey,authDomain:f.authDomain,projectId:f.projectId,appId:f.appId});
  const u=(await A.signInWithPopup(A.getAuth(S.fbApp), new A.GoogleAuthProvider())).user;
  signedIn({idToken:await u.getIdToken(),refreshToken:u.refreshToken,email:u.email});
}

/* ---------- shell ---------- */
const nav = () => `<nav><div class="wrap"><a class="logo" href="#/">tatya<small>Website builder</small></a>
<a class="l" href="#/categories">Services</a><a class="l" href="#/team">AI team</a>
${S.session?`<a class="l keep" href="#/dashboard">Dashboard</a>${S.me?.admin?'<a class="l keep" href="#/admin">Admin</a>':''}<button class="btn sm" data-a="logout">Sign out</button>`:'<a class="btn sm" href="#/auth">Sign in</a><a class="btn sm p" href="#/categories">Start Building</a>'}</div></nav>`;
const notice = () => S.cfgError==='no-server' ? '<div class="notice">This is the standalone page. To sign in and build, open your deployed tatya address, or <a href="#/settings"><u>enter your server address</u></a>.</div>'
  : S.cfgError ? '<div class="notice">Cannot reach the tatya server. <a href="#/settings"><u>Check the server address</u></a>.</div>'
  : S.cfg && (!S.cfg.firebase||!S.cfg.ai) ? `<div class="notice">Setup incomplete: ${[!S.cfg.firebase&&'Firebase is not configured (accounts are unavailable)',!S.cfg.ai&&'The AI assistant is not configured (agents cannot reply)'].filter(Boolean).join('; ')}.</div>` : '';
const agentCards = () => `<div class="grid">${Object.entries(AG).map(([k,a])=>`<div class="card"><div class="row">${av(k)}<div><h3>${a.name}</h3><span class="small mute">${a.role}</span></div></div><p>${a.intro}</p><div class="chips">${a.skills.map(s=>`<span class="chip">${s}</span>`).join('')}</div><p class="small">Works on: ${a.cats.join(', ')}</p><button class="btn ${S.category&&a.cats.includes(S.category)?'p':''}" style="margin-top:14px" data-a="pick" data-v="${k}">Select ${a.name}</button></div>`).join('')}</div>`;
const catCards = () => `<div class="grid">${CATS.map((c,i)=>`<button class="card hov ${S.category===c[0]?'sel':''}" data-a="cat" data-v="${i}">${ART(i)}<h3>${c[0]}</h3><p>${c[1]}</p>${c[2].length?`<ul>${c[2].map(x=>`<li>${x}</li>`).join('')}</ul>`:''}</button>`).join('')}</div>`;
const sec = (h,p,inner='') => `<section><div class="wrap"><h2>${h}</h2><p class="mute">${p}</p>${inner}</div></section>`;
const cards = list => `<div class="grid">${list.map(([h,p])=>`<div class="card"><h3>${h}</h3><p>${p}</p></div>`).join('')}</div>`;
const home = () => `<div class="wrap">${notice()}</div><header class="hero wrap"><h1>Your Vision. Our Intelligence. Built Into Reality.</h1><p>Meet your AI development team. Describe your idea, collaborate with specialized AI agents, and transform your vision into a fully functional digital product.</p><div class="row"><a class="btn p" href="#/categories">Start Building</a><button class="btn" data-a="scroll" data-v="build">Explore Our Services</button></div></header>
${sec('How It Works','From first idea to a site you can download.',cards([['1. Describe','Pick a category and an agent, then answer one question at a time.'],['2. Approve','Read a plain-language blueprint. Nothing is built until you approve it.'],['3. Build and refine','Watch files being written, preview the site, ask for changes and download the code.']]))}
<div id="build">${sec('What You Can Build','Websites and browser-based apps. Features that need a server or payment account are listed clearly in your blueprint.',catCards())}</div>
${sec('Meet Your AI Development Team','Six specialists with their own instructions and areas of responsibility.',agentCards())}
${sec('Why Choose Us','Built for business owners, not programmers.',cards([['You stay in control','Approve the plan first. Undo a change you do not like.'],['Honest status','Automated checks say exactly what was and was not tested.'],['Your code','Download the full source as a ZIP and host it anywhere.']]))}
${sec('Technology Stack','What runs tatya and what your project is made of.',`<div class="chips">${['HTML','CSS','JavaScript','Firebase Authentication','Cloud Firestore','Backblaze B2','AI language models','Cloudflare Workers'].map(t=>`<span class="chip">${t}</span>`).join('')}</div>`)}
${sec('Frequently Asked Questions','',[['Do I need to know coding?','No. You describe what you want in everyday language.'],['Will payments and logins work straight away?','No. The preview runs in your browser. Real payments, email and databases need your own accounts to be connected and deployed.'],['Is the work tested?','Automated checks look for broken links, script errors and exposed keys. They do not replace testing by a person.'],['Which AI is used?','A set of leading language models, managed automatically. At busy times a reply can take longer.']].map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join(''))}
<section class="center"><div class="wrap"><h2>Ready to build?</h2><p class="mute" style="margin:10px auto 24px">Start with one sentence about your idea.</p><a class="btn p" href="#/categories">Get Started</a></div></section><footer><div class="wrap">© tatya · Website builder</div></footer>`;

const keyHelp = () => S.cfg && !S.cfg.firebase ? `<div class="notice"><b>One setting is missing: the Firebase Web API key.</b><br>1. Open console.firebase.google.com → tatya-data-analytics → Project settings → General, and copy <b>Web API Key</b>.<br>2. Netlify → Project configuration → Environment variables → add <b>FIREBASE_API_KEY</b> with that value.<br>3. Deploys → Trigger deploy → Deploy project. The key only takes effect after a new deploy.</div>` : '';
const authPage = () => `<div class="wrap narrow">${S.cfg&&!S.cfg.firebase?keyHelp():notice()}<div class="card"><h2>Welcome to tatya</h2><p class="mute">Sign in or create your account.</p><form id="auth"><label for="em">Email</label><input id="em" type="email" required autocomplete="email"><label for="pw">Password</label><input id="pw" type="password" minlength="6" required autocomplete="current-password"><div class="row" style="margin-top:18px"><button class="btn p" data-m="in" ${S.cfg?.firebase?'':'disabled'}>Sign in</button><button class="btn" data-m="up" ${S.cfg?.firebase?'':'disabled'}>Create account</button></div></form><div class="row" style="margin-top:14px"><button class="btn" data-a="google" ${S.cfg?.firebase?'':'disabled'}>Continue with Google</button><button class="btn sm" data-a="reset" ${S.cfg?.firebase?'':'disabled'}>Forgot password</button></div></div></div>`;

const statusOrder=['Discovery','Planning','Awaiting Approval','Development','Testing','Ready for Review','Completed'];
function projectCards(list){ return list.length?`<div class="grid">${list.map(p=>`<a class="card hov" href="#/project/${esc(p.id)}"><div class="row">${av(p.agent,'s')}<h3>${esc(p.name)}</h3></div><p>${esc(p.category)}</p><p><span class="badge">${esc(p.status)}</span> <span class="small">${new Date(p.updatedAt).toLocaleDateString()}</span></p></a>`).join('')}</div>`:'<p class="mute" style="margin-top:12px">Nothing here yet.</p>' }
const dashboard = () => { const act=S.projects.filter(p=>p.status!=='Completed'), done=S.projects.filter(p=>p.status==='Completed'), recent=S.projects.flatMap(p=>(p.log||[]).map(l=>({...l,p:p.name}))).sort((a,b)=>b.at-a.at).slice(0,8);
  return `<div class="wrap page">${notice()}<div class="row"><div style="margin-right:auto"><h2>Welcome${S.me?.name?', '+esc(S.me.name):''}</h2><p class="mute">${S.loading?'Loading your projects…':act.length+' active · '+done.length+' completed'}</p></div><a class="btn p" href="#/categories">Create New Project</a></div>
  <h3 style="margin-top:36px">Active projects</h3>${projectCards(act)}<h3 style="margin-top:36px">Completed projects</h3>${projectCards(done)}
  <h3 style="margin-top:36px">Recent activity</h3>${recent.length?`<div class="card scroll" style="margin-top:12px"><table>${recent.map(r=>`<tr><td>${new Date(r.at).toLocaleString()}</td><td>${esc(r.p)}</td><td>${esc(r.text)}</td></tr>`).join('')}</table></div>`:'<p class="mute">No activity yet.</p>'}
  <div class="row" style="margin-top:36px"><a class="btn" href="#/team">AI development team</a><a class="btn" href="#/settings">Account settings</a></div></div>` };

const settings = () => `<div class="wrap narrow">${S.session?`<div class="card"><h3>Account</h3><p class="small">${esc(S.session.email)}</p><form id="profile"><label for="nm">Your name</label><input id="nm" value="${esc(S.me?.name)}"><label for="co">Company</label><input id="co" value="${esc(S.me?.prefs?.company)}"><button class="btn p" style="margin-top:16px">Save</button></form><button class="btn sm" style="margin-top:12px" data-a="verify">Send email verification</button></div><br>`:''}
<div class="card"><h3>Server connection</h3><p class="small">Leave empty when you open tatya from your deployed address.</p><form id="server"><label for="sv">Server address</label><input id="sv" type="url" placeholder="https://tatya.your-name.workers.dev" value="${esc(LS.get('tatya.server'))}"><button class="btn" style="margin-top:14px">Connect</button></form></div></div>`;

/* ---------- workspace ---------- */
/* ---------- files offered in chat: cards, preview, download ---------- */
const MIME={html:'text/html',htm:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',json:'application/json',py:'text/x-python',md:'text/markdown',csv:'text/csv',svg:'image/svg+xml',xml:'application/xml',yml:'text/yaml',yaml:'text/yaml',sql:'application/sql',sh:'text/x-shellscript',ts:'text/typescript',tsx:'text/typescript',jsx:'text/javascript',php:'text/x-php'};
const KIND={html:'HTML Document',htm:'HTML Document',css:'CSS Stylesheet',js:'JavaScript File',mjs:'JavaScript File',json:'JSON File',py:'Python Script',md:'Markdown Document',csv:'CSV Spreadsheet',svg:'SVG Image',xml:'XML File',yml:'YAML File',yaml:'YAML File',sql:'SQL File',sh:'Shell Script',ts:'TypeScript File',tsx:'TypeScript File',jsx:'JavaScript File',php:'PHP File',txt:'Text Document'};
const extOf=p=>(p.split('.').pop()||'txt').toLowerCase();
const baseName=p=>p.split('/').pop();
const bytes=s=>new TextEncoder().encode(s).length;
const fmtSize=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(n<10240?1:0)+' KB':(n/1048576).toFixed(1)+' MB';
function saveBlob(blob,name){ const url=URL.createObjectURL(blob), a=document.createElement('a'); a.href=url; a.download=name; a.rel='noopener'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000) }
const findFile=v=>{ const [at,i]=String(v).split(':'), m=S.msgs.find(x=>String(x.at)===at); return m?.files?.[+i]?{m,f:m.files[+i],i:+i}:null };
function filesHtml(m){
  if(!m.files?.length) return '';
  const cards=m.files.map((f,i)=>{ const e=extOf(f.path), key=m.at+':'+i, open=S.fpv===key, hasPv=true;
    return `<div class="fc"><span class="fi" aria-hidden="true">${esc(e.slice(0,4).toUpperCase())}</span><div class="fm"><b title="${esc(f.path)}">${esc(f.path)}</b><span class="small mute">${KIND[e]||e.toUpperCase()+' File'} · ${fmtSize(bytes(f.content))}</span></div><div class="fa"><button class="btn sm p" data-a="fdl" data-v="${key}" aria-label="Download ${esc(f.path)}">Download file</button>${hasPv?`<button class="btn sm" data-a="fpv" data-v="${key}" aria-expanded="${open}">${open?'Hide preview':'Preview'}</button>`:''}</div></div>${open?previewHtml(f,key):''}` }).join('');
  return `<div class="files">${cards}${m.files.length>1?`<div class="fc"><span class="fi" aria-hidden="true">ZIP</span><div class="fm"><b>All ${m.files.length} files</b><span class="small mute">ZIP Archive · ${fmtSize(m.files.reduce((a,f)=>a+bytes(f.content),0))} before compression</span></div><div class="fa"><button class="btn sm p" data-a="fzip" data-v="${m.at}">Download all as ZIP</button></div></div>`:''}</div>`;
}
function previewHtml(f,key){
  const e=extOf(f.path);
  if(e==='html'||e==='htm') return `<div class="fprev"><iframe data-fpv="${key}" sandbox="allow-scripts allow-forms" title="Preview of ${esc(f.path)}"></iframe></div>`;
  if(e==='svg') return `<div class="fprev"><img alt="${esc(f.path)}" style="max-width:100%;margin-top:8px" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(f.content)}"></div>`;
  const big=f.content.length>200000;
  return `<div class="fprev"><pre>${esc(big?f.content.slice(0,200000):f.content)}</pre>${big?'<p class="small mute">Preview shortened. The download has the whole file.</p>':''}</div>`;
}
function msgHtml(m,last){
  const opts=/\[\[options:([^\]]+)\]\]/i.exec(m.text), text=esc(m.text.replace(/\[\[(options:[^\]]+|ready)\]\]/gi,'').trim()).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>');
  if(m.role==='user') return `<div class="msg u"><div class="t">${text}</div></div>`;
  return `<div class="msg">${av(m.agent,'s')}<div style="min-width:0"><div class="small mute">${AG[m.agent]?.name||''}</div><div class="t">${text}</div>${filesHtml(m)}${opts&&last?`<div class="chips">${opts[1].split('|').map(o=>`<button class="chip" data-a="opt" data-v="${esc(o.trim())}">${esc(o.trim())}</button>`).join('')}</div>`:''}</div></div>`;
}
const list = a => Array.isArray(a)&&a.length?`<ul>${a.map(x=>`<li>${esc(typeof x==='object'?Object.values(x).join(' · '):x)}</li>`).join('')}</ul>`:'<p class="mute">None</p>';
const table = (a,cols) => Array.isArray(a)&&a.length?`<div class="scroll"><table><tr>${cols.map(c=>`<th>${c}</th>`).join('')}</tr>${a.map(r=>`<tr>${cols.map(c=>`<td>${esc(Array.isArray(r?.[c])?r[c].join(', '):r?.[c]??(c===cols[0]?r:''))}</td>`).join('')}</tr>`).join('')}</table></div>`:'<p class="mute">None</p>';
const busyBtn = (a,label,cls='',dis=false) => `<button class="btn ${cls}" data-a="${a}" ${S.busy||dis?'disabled':''}>${S.busy===a?'<span class="spin"></span>':''}${label}</button>`;
function panel(){
  const p=S.cur, bp=p.blueprint, plan=p.plan||[], built=plan.length&&plan.every(f=>f.done);
  if(S.tab==='overview') return `<h3>${esc(p.name)}</h3><p class="mute">${esc(p.category)} · led by ${AG[p.agent].name}</p><p><span class="badge">${esc(p.status)}</span></p><h3>Progress</h3><ol>${statusOrder.map((s,i)=>`<li class="${i<=statusOrder.indexOf(p.status)?'':'mute'}">${s}${s===p.status?' ←':''}</li>`).join('')}</ol>
   <h3>Next step</h3>${!bp?`<p>Chat with your agent. When the idea is clear, create the blueprint.</p>${busyBtn('blueprint','Create blueprint','p')}`:!p.approved?'<p>Review the Blueprint tab and approve it.</p>':!built?'<p>Open Build and start development.</p>':'<p>Preview the site, run checks, and ask for changes.</p>'}
   <h3>Attachments</h3>${(p.attachments||[]).length?`<ul>${p.attachments.map(a=>`<li>${esc(a.name)} ${a.key?`<button class="btn sm" data-a="dl" data-v="${esc(a.id)}">Download</button>`:'<span class="small mute">(text only, not stored as a file)</span>'}</li>`).join('')}</ul>`:'<p class="mute">None</p>'}
   <h3>Manage</h3>${busyBtn('delete','Delete project','sm')}`;
  if(S.tab==='blueprint') return !bp?`<p class="mute">No blueprint yet.</p>${busyBtn('blueprint','Create blueprint','p')}`:`<p><span class="badge">${p.approved?'Approved':'Awaiting your approval'}</span></p><h3>Overview</h3><p>${esc(bp.overview)}</p><h3>Website structure</h3><p>${esc(typeof bp.structure==='string'?bp.structure:JSON.stringify(bp.structure))}</p><h3>Pages</h3>${table(bp.pages,['name','purpose'])}<h3>Features</h3>${list(bp.features)}<h3>User journey</h3>${list(bp.userJourney)}<h3>Database</h3>${table(bp.database,['collection','fields','access'])}<h3>Technology</h3>${list(bp.stack)}<h3>APIs</h3>${list(bp.apis)}<h3>Security</h3>${list(bp.security)}<h3>Stages</h3>${list(bp.stages)}<h3>Needs your accounts before it works</h3>${list(bp.notInPreview)}<h3>Open questions</h3>${list(bp.openQuestions)}
   <div class="row" style="margin-top:20px">${p.approved?'':busyBtn('approve','Approve Project Plan','p')}${busyBtn('changes','Request Changes')}</div>`;
  if(S.tab==='build') return !p.approved?'<p class="mute">Building starts only after you approve the blueprint.</p>':`<h3>Feature and file checklist</h3>${plan.length?`<table>${plan.map(f=>`<tr><td>${f.done?'<span class="ok">✓</span>':S.busy==='build'&&S.building===f.path?'<span class="spin"></span>':'○'}</td><td><b>${esc(f.path)}</b><br><span class="mute">${esc(f.purpose)}</span></td><td>${AG[f.owner]?.name}</td></tr>`).join('')}</table>`:'<p class="mute">Your agent will first plan the files, then the team writes them one by one.</p>'}
   <div class="row" style="margin-top:16px">${built?'<span class="ok">All planned files are written.</span>':busyBtn('build',plan.length?'Continue / Retry build':'Start development','p')}</div>`;
  if(S.tab==='preview') return !S.files.length?'<p class="mute">The preview appears once files are written.</p>':`<div class="row" style="margin-bottom:10px"><select id="pg" style="width:auto">${S.files.filter(f=>/\.html$/.test(f.path)).map(f=>`<option ${f.path===S.page?'selected':''}>${esc(f.path)}</option>`).join('')}</select><button class="btn sm" data-a="device">${S.mobilePv?'Desktop':'Mobile'} view</button></div><iframe class="pv ${S.mobilePv?'m':''}" id="pv" sandbox="allow-scripts allow-forms" title="Website preview"></iframe>`;
  if(S.tab==='files') return !S.files.length?'<p class="mute">No files yet.</p>':`<div class="chips">${S.files.map(f=>`<button class="chip" data-a="file" data-v="${esc(f.path)}">${esc(f.path)}</button>`).join('')}</div><h3>${esc(S.open||S.files[0].path)}</h3><pre>${esc((S.files.find(f=>f.path===S.open)||S.files[0]).content)}</pre><div class="row" style="margin-top:12px">${busyBtn('zip','Download source ZIP','p')}${busyBtn('archive','Back up to storage','',!S.cfg?.storage)}</div>${S.cfg?.storage?'':'<p class="small mute">Storage backup is unavailable: Backblaze is not configured.</p>'}`;
  if(S.tab==='quality') return !built?'<p class="mute">Checks become available when the build is complete.</p>':`<h3>Automated checks</h3><p class="small mute">These check file links, script syntax, page errors on load and exposed keys. They do not click through forms or test a server.</p><div class="row">${busyBtn('checks','Run checks','p')}${busyBtn('review','Sentinel code review')}</div>${p.checks?`<table style="margin-top:12px">${p.checks.map(c=>`<tr><td class="${c.ok?'ok':'bad'}">${c.ok?'Pass':'Fail'}</td><td>${esc(c.name)}</td></tr>`).join('')}</table>`:'<p class="mute">Not run yet.</p>'}
   <h3>Error report from preview</h3>${S.errors.length?list(S.errors):'<p class="mute">No errors seen.</p>'}<h3>Finish</h3>${p.status==='Completed'?'<span class="ok">Marked completed.</span>':busyBtn('complete','Mark project completed')}`;
  if(S.tab==='deploy') return `<h3>Deployment status</h3><p><span class="badge">Not deployed</span></p><p class="mute">tatya does not deploy for you yet.</p><h3>Put your site online</h3><ol><li>Download the source ZIP from the Files tab and unzip it.</li><li>Netlify: open app.netlify.com/drop and drop the folder.</li><li>Cloudflare: Workers & Pages → Create → upload assets.</li><li>Open your new address and test every page on a phone.</li></ol>${S.files.length?busyBtn('zip','Download source ZIP','p'):''}<h3>Advanced information</h3><p class="small mute">Project ID: ${esc(p.id)}</p>`;
  if(S.tab==='history') return `<h3>Development history</h3>${(p.log||[]).length?`<table>${[...p.log].reverse().map(l=>`<tr><td>${new Date(l.at).toLocaleString()}</td><td>${esc(l.text)}</td></tr>`).join('')}</table>`:'<p class="mute">Empty.</p>'}`;
}
const TABS=[['overview','Overview'],['blueprint','Blueprint'],['build','Build'],['preview','Preview'],['files','Files'],['quality','Checks'],['history','History'],['deploy','Deploy']];
function workspace(){
  const p=S.cur; if(!p) return '<div class="wrap page"><p class="mute"><span class="spin"></span> Loading project…</p></div>';
  const built=p.plan?.length&&p.plan.every(f=>f.done);
  return `<div class="ws show-${S.view}"><aside class="side"><a href="#/categories">+ New project</a><h4>Current project</h4><a class="on">${esc(p.name)}</a><h4>Previous projects</h4>${S.projects.filter(x=>x.id!==p.id).map(x=>`<a href="#/project/${esc(x.id)}">${esc(x.name)}</a>`).join('')||'<a>None yet</a>'}<h4>More</h4><a data-a="tab" data-v="history" href="javascript:void 0">Development history</a><a href="#/settings">Settings</a></aside>
  <div class="tabs mob"><button data-a="view" data-v="chat" class="${S.view==='chat'?'on':''}">Chat</button><button data-a="view" data-v="panel" class="${S.view==='panel'?'on':''}">Project & preview</button></div>
  <main class="chat"><div class="head">${av(p.agent)}<div style="min-width:0"><b>${AG[p.agent].name}</b><div class="small mute">${esc(p.name)}</div></div><select id="who" aria-label="Who should reply">${Object.entries(AG).map(([k,a])=>`<option value="${k}" ${k===(S.who||p.agent)?'selected':''}>Ask ${a.name}</option>`).join('')}</select></div>
  <div class="msgs" id="msgs">${S.msgs.map((m,i)=>msgHtml(m,i===S.msgs.length-1)).join('')}${S.busy==='chat'||S.busy==='modify'?`<div class="msg">${av(S.who||p.agent,'s')}<div class="mute"><span class="spin"></span> ${S.busy==='modify'?'Editing your website…':'Thinking…'}</div></div>`:''}</div>
  <div class="compose">${built?`<div class="row" style="margin-bottom:8px"><label style="margin:0"><input type="checkbox" id="mod" style="width:auto" ${S.modMode!==false?'checked':''}> Change the website</label>${busyBtn('undo','Undo last change','sm')}</div>`:p.blueprint?'':`<div style="margin-bottom:8px">${busyBtn('blueprint','Create blueprint','sm')}</div>`}
  <form id="send" class="box"><label class="btn" style="margin:0" title="Attach a file">＋<span class="small">File</span><input type="file" id="up" hidden></label><textarea id="in" rows="1" placeholder="${built?'What should change?':'Describe your idea…'}" aria-label="Message">${esc(S.draft)}</textarea><button class="btn p" ${S.busy?'disabled':''}>Send</button></form></div></main>
  <div class="panel"><div class="tabs">${TABS.map(([k,l])=>`<button data-a="tab" data-v="${k}" class="${S.tab===k?'on':''}">${l}</button>`).join('')}</div><div class="body">${panel()}</div></div></div>`;
}

/* ---------- admin ---------- */
function admin(){
  const d=S.admin; if(!S.me?.admin) return '<div class="wrap page"><p>Administrator access only.</p></div>';
  if(!d) return '<div class="wrap page"><p class="mute"><span class="spin"></span> Loading…</p></div>';
  const tok=d.usage.reduce((a,u)=>a+u.prompt+u.completion,0), by={}; d.usage.forEach(u=>{const k=u.agent+' · '+u.model; by[k]??={agent:u.agent,model:u.model,requests:0,tokens:0}; by[k].requests++; by[k].tokens+=u.prompt+u.completion});
  return `<div class="wrap page"><h2>Administrator</h2><p class="mute">${d.users.length} clients · ${d.projects.length} projects · ${d.usage.length} AI requests · ${tok} tokens (first ${d.shown} clients)</p>
  <h3 style="margin-top:28px">Integrations</h3><div class="card scroll"><table>${d.integrations.map(i=>`<tr><td>${esc(i.name)}</td><td class="${i.available?'ok':'mute'}">${i.available?'Configured':'Unavailable'}</td><td>${esc(i.note)}</td></tr>`).join('')}</table></div>
  <h3 style="margin-top:28px">Clients</h3><div class="card">${table(d.users,['email','name'])}</div><h3 style="margin-top:28px">Projects</h3><div class="card">${table(d.projects,['name','owner','agent','status'])}</div>
  <h3 style="margin-top:28px">Usage and token consumption</h3><div class="card">${table(Object.values(by),['agent','model','requests','tokens'])}</div>
  <h3 style="margin-top:28px">AI and development errors</h3><div class="card">${table(d.errors,['owner','agent','detail'])}</div>
  <h3 style="margin-top:28px">Agent instructions and models</h3><p class="small mute">Free models available now: ${d.models.length}. ${esc(d.modelError)} Leave a model empty for automatic choice.</p><form id="adm" class="card">${Object.entries(AG).map(([k,a])=>`<label>${a.name}: preferred model</label><select name="m-${k}"><option value="">Automatic</option>${d.models.map(m=>`<option ${d.settings.models?.[k]===m?'selected':''}>${esc(m)}</option>`).join('')}</select><label>${a.name}: extra instructions</label><textarea name="e-${k}" rows="2">${esc(d.settings.extra?.[k])}</textarea>`).join('')}<button class="btn p" style="margin-top:16px">Save agent settings</button></form></div>`;
}

/* ---------- preview, checks, zip ---------- */
const fileMap = () => Object.fromEntries(S.files.map(f=>[f.path,f.content]));
const local = h => h && !/^(https?:|mailto:|tel:|data:|#|\/\/|javascript:)/i.test(h) ? h.replace(/^\.?\//,'').split(/[?#]/)[0] : null;
function buildDoc(path, tag, fm){
  const files=fm||fileMap(), doc=new DOMParser().parseFromString(files[path]||'<p>Missing page</p>','text/html');
  doc.querySelectorAll('link[rel="stylesheet"]').forEach(l=>{const f=local(l.getAttribute('href')); if(f&&files[f]!=null){const s=doc.createElement('style'); s.textContent=files[f]; l.replaceWith(s)}});
  const later=[];
  doc.querySelectorAll('script[src]').forEach(el=>{const f=local(el.getAttribute('src')); if(f&&files[f]!=null){const s=doc.createElement('script'); if(el.type) s.type=el.type; s.textContent=files[f].replace(/<\/script/gi,'<\\/script'); if(el.defer||el.type==='module'){later.push(s); el.remove()} else el.replaceWith(s)}});
  later.forEach(s=>doc.body.appendChild(s));
  doc.querySelectorAll('img[src]').forEach(i=>{const f=local(i.getAttribute('src')); if(f&&/\.svg$/.test(f)&&files[f]) i.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(files[f])});
  const shim=doc.createElement('script');
  shim.textContent=`(function(){var T=${JSON.stringify(tag)};function send(o){o.tag=T;parent.postMessage(o,'*')}
  ['localStorage','sessionStorage'].forEach(function(n){var m={};Object.defineProperty(window,n,{configurable:true,value:{getItem:function(k){return k in m?m[k]:null},setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}}}})});
  addEventListener('error',function(e){send({error:String(e.message||'Resource failed to load')})});addEventListener('unhandledrejection',function(e){send({error:String(e.reason)})});
  addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href');if(h.charAt(0)==='#'){e.preventDefault();var t=h.length>1&&document.getElementById(h.slice(1));if(t)t.scrollIntoView();return}if(!/^(https?:|mailto:|tel:)/i.test(h)){e.preventDefault();send({nav:h})}else{e.preventDefault()}},true)})()`;
  doc.head.prepend(shim);
  return '<!doctype html>'+doc.documentElement.outerHTML;
}
addEventListener('message',e=>{
  const d=e.data||{}; if(d.tag==='preview'){
    if(d.error&&!S.errors.includes(S.page+': '+d.error)) S.errors.push(S.page+': '+d.error);
    if(d.nav){const f=local(d.nav); if(f&&fileMap()[f]!=null){S.page=f; render()} else toast('That link has no page yet: '+d.nav)}
  }
});
async function runChecks(){
  const files=fileMap(), out=[], add=(ok,name)=>out.push({ok:!!ok,name});
  add(files['index.html'],'Home page exists');
  for(const [path,c] of Object.entries(files)){
    if(path.endsWith('.html')){
      const doc=new DOMParser().parseFromString(c,'text/html');
      add(doc.querySelector('title')?.textContent.trim(),path+' has a title');
      add(doc.querySelector('meta[name="viewport"]'),path+' is set up for mobile screens');
      const missing=[...doc.querySelectorAll('[href],[src]')].map(el=>local(el.getAttribute('href')??el.getAttribute('src'))).filter(f=>f&&files[f]==null);
      add(!missing.length,path+(missing.length?' links to missing files: '+missing.join(', '):' local links all resolve'));
      const errs=await new Promise(res=>{const tag='chk'+Math.random(), errs=[], fr=document.createElement('iframe');
        const h=e=>{if(e.data?.tag===tag&&e.data.error) errs.push(e.data.error)}; addEventListener('message',h);
        fr.sandbox='allow-scripts'; fr.style.cssText='position:fixed;left:-9999px;width:800px;height:600px'; fr.srcdoc=buildDoc(path,tag); document.body.appendChild(fr);
        setTimeout(()=>{removeEventListener('message',h); fr.remove(); res(errs)},1500)});
      add(!errs.length,path+(errs.length?' error on load: '+errs[0]:' loads without script errors'));
    }
    if(path.endsWith('.js')&&!/^\s*(import|export)\s/m.test(c)){ let err=''; try{ new Function(c) }catch(e){ if(e instanceof SyntaxError) err=e.message } add(!err,path+(err?' syntax error: '+err:' syntax is valid')) }
    if(path.endsWith('.json')){ let ok=true; try{JSON.parse(c)}catch{ok=false} add(ok,path+' is valid JSON') }
    add(!/sk-(or-|ant-|proj-)?[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|sk_live_[A-Za-z0-9]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY/.test(c),path+' contains no obvious secret keys');
  }
  return out;
}
function zip(files){
  const te=new TextEncoder(), T=Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++) n=n&1?0xedb88320^(n>>>1):n>>>1; return n>>>0});
  const crc=b=>{let c=-1; for(const x of b) c=T[(c^x)&255]^(c>>>8); return (c^-1)>>>0};
  const u=(n,l)=>Array.from({length:l},(_,i)=>(n>>>(8*i))&255), parts=[], dir=[]; let off=0;
  for(const f of files){ const n=te.encode(f.path), d=te.encode(f.content), c=crc(d);
    const common=[...u(20,2),...u(0x800,2),...u(0,2),...u(0,2),...u(0x5921,2),...u(c,4),...u(d.length,4),...u(d.length,4),...u(n.length,2),...u(0,2)];
    const h=new Uint8Array([...u(0x04034b50,4),...common]); parts.push(h,n,d);
    dir.push(new Uint8Array([...u(0x02014b50,4),...u(20,2),...common,...u(0,2),...u(0,2),...u(0,2),...u(0,4),...u(off,4)]),n); off+=h.length+n.length+d.length; }
  const size=dir.reduce((a,x)=>a+x.length,0);
  return new Blob([...parts,...dir,new Uint8Array([...u(0x06054b50,4),...u(0,4),...u(files.length,2),...u(files.length,2),...u(size,4),...u(off,4),...u(0,2)])],{type:'application/zip'});
}

/* ---------- actions ---------- */
async function run(name, fn){
  if(S.busy) return; S.busy=name; render();
  try { await fn() } catch(e) { toast(e.message) }
  S.busy=''; render();
}
const P = () => 'projects/'+S.cur.id;
async function reload(){ const d=await api(P()); S.cur=d.project; S.msgs=d.messages; S.files=d.files }
const actions = {
  logout(){ setSession(null); location.hash='#/'; render() },
  scroll:v=>document.getElementById(v)?.scrollIntoView({behavior:'smooth'}),
  cat(v){ S.category=CATS[v][0]; location.hash='#/team'; },
  pick(v){
    if(!S.category) return void (location.hash='#/categories', toast('First choose what you want to build.'));
    if(!S.session) return void (location.hash='#/auth');
    run('pick',async()=>{ const p=await api('projects',{body:{agent:v,category:S.category,name:(S.category==='I have a different idea'?'My idea':S.category)+' project'}}); S.category=null; location.hash='#/project/'+p.id });
  },
  google(){ run('google',async()=>{ await googleSignIn(); await afterSignIn() }) },
  reset(){ const e=$('#em').value; if(!e) return toast('Enter your email first.'); run('reset',async()=>{ await fbAuth('sendOobCode',{requestType:'PASSWORD_RESET',email:e}); toast('Password reset email sent.') }) },
  verify(){ run('verify',async()=>{ await fbAuth('sendOobCode',{requestType:'VERIFY_EMAIL',idToken:await token()}); toast('Verification email sent. Sign out and in again after confirming.') }) },
  tab(v){ S.tab=v; S.view='panel'; render() },
  view(v){ S.view=v; render() },
  device(){ S.mobilePv=!S.mobilePv; render() },
  file(v){ S.open=v; render() },
  opt(v){ send(v) },
  blueprint(){ run('blueprint',async()=>{ S.cur=await api(P()+'/blueprint',{body:{agent:S.cur.agent}}); S.tab='blueprint'; S.view='panel' }) },
  changes(){ const c=prompt('What should change in the plan?'); if(c) run('changes',async()=>{ S.cur=await api(P()+'/blueprint',{body:{changes:c}}) }) },
  approve(){ run('approve',async()=>{ S.cur=await api(P()+'/approve',{body:{}}); S.tab='build' }) },
  build(){ run('build',async()=>{
    if(!S.cur.plan?.length) S.cur=await api(P()+'/plan',{body:{}});
    for(const f of S.cur.plan){ if(f.done) continue; S.building=f.path; render();
      const r=await api(P()+'/generate',{body:{path:f.path}}); S.cur=r.project; S.files=[...S.files.filter(x=>x.path!==f.path),r.file]; }
    S.errors=[]; S.page='index.html'; S.tab='preview'; toast('Build finished. Now run the checks.');
  }) },
  fdl(v){ const r=findFile(v); if(!r) return toast('That file is no longer available.'); const e=extOf(r.f.path); saveBlob(new Blob([r.f.content],{type:(MIME[e]||'text/plain')+';charset=utf-8'}),baseName(r.f.path)) },
  fzip(v){ const m=S.msgs.find(x=>String(x.at)===String(v)); if(!m?.files?.length) return; const slug=(S.cur?.name||'tatya').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'tatya'; saveBlob(zip(m.files),slug+'-files.zip') },
  fpv(v){ S.fpv=S.fpv===v?null:v; render() },
  zip(){ const a=document.createElement('a'); a.href=URL.createObjectURL(zip(S.files)); a.download='tatya-project.zip'; document.body.appendChild(a); a.click(); a.remove() },
  archive(){ run('archive',async()=>{ await api(P()+'/archive',{body:zip(S.files)}); await reload(); toast('Backup saved.') }) },
  dl(v){ run('dl',async()=>{ const r=await api(P()+'/files/download?id='+encodeURIComponent(v)); location.href=r.url }) },
  checks(){ run('checks',async()=>{ const c=await runChecks(); S.cur=await api(P()+'/status',{body:{status:c.every(x=>x.ok)?'Ready for Review':'Testing',checks:c}}) }) },
  review(){ run('review',async()=>{ await api(P()+'/review',{body:{}}); await reload(); S.view='chat' }) },
  complete(){ run('complete',async()=>{ S.cur=await api(P()+'/status',{body:{status:'Completed'}}) }) },
  undo(){ run('undo',async()=>{ await api(P()+'/undo',{body:{}}); await reload() }) },
  delete(){ if(confirm('Delete this project permanently?')) run('delete',async()=>{ while((await api(P(),{method:'DELETE'})).more); location.hash='#/dashboard' }) }
};
function send(text){
  text=(text||'').trim(); if(!text||S.busy) return;
  const modify=$('#mod')?.checked&&!wantsFile(text,S.msgs.slice(-8).some(m=>m.files?.length)), agent=$('#who')?.value||S.cur.agent; S.draft='';
  S.msgs.push({role:'user',agent,text});
  run(modify?'modify':'chat',async()=>{
    try{
      if(modify){ const r=await api(P()+'/modify',{body:{text,agent}}); await reload(); S.errors=[]; S.tab='preview'; const h=r.changed.filter(f=>f.endsWith('.html')); if(h.length&&!h.includes(S.page)) S.page=h[0] }
      else { const r=await api(P()+'/chat',{body:{text,agent}}); S.msgs.splice(-1,1,r.user,r.reply); S.cur=r.project }
    }catch(e){ S.msgs.pop(); S.draft=text; throw e }
  });
}
document.addEventListener('click',e=>{ const el=e.target.closest('[data-a]'); if(el){ e.preventDefault(); actions[el.dataset.a](el.dataset.v) } });
document.addEventListener('input',e=>{ if(e.target.id==='in') S.draft=e.target.value });
document.addEventListener('keydown',e=>{ if(e.target.id==='in'&&e.key==='Enter'&&!e.shiftKey&&innerWidth>700){ e.preventDefault(); send(e.target.value) } });
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='who') S.who=t.value;
  if(t.id==='mod') S.modMode=t.checked;
  if(t.id==='pg'){ S.page=t.value; render() }
  if(t.id==='up'&&t.files[0]){ const fd=new FormData(); fd.append('file',t.files[0]); run('upload',async()=>{ await api(P()+'/upload',{body:fd}); await reload(); toast('File attached.') }) }
});
document.addEventListener('submit',e=>{
  e.preventDefault(); const f=e.target;
  if(f.id==='send') send($('#in').value);
  if(f.id==='auth'){ const up=e.submitter?.dataset.m==='up', body={email:$('#em').value,password:$('#pw').value,returnSecureToken:true};
    run('auth',async()=>{ signedIn(await fbAuth(up?'signUp':'signInWithPassword',body)); await afterSignIn() }) }
  if(f.id==='server'){ LS.set('tatya.server',$('#sv').value.trim().replace(/\/$/,'')||null); setSession(null); loadConfig().then(()=>{ toast(S.cfg?'Connected.':'Could not connect to that address.'); render() }) }
  if(f.id==='profile') run('profile',async()=>{ const name=$('#nm').value, prefs={company:$('#co').value}; await api('me',{body:{name,prefs}}); Object.assign(S.me,{name,prefs}); toast('Saved.') });
  if(f.id==='adm'){ const d=new FormData(f), pick=p=>Object.fromEntries(Object.keys(AG).map(k=>[k,d.get(p+k)])); run('adm',async()=>{ const s={models:pick('m-'),extra:pick('e-')}; await api('admin/settings',{body:s}); S.admin.settings=s; toast('Saved.') }) }
});

/* ---------- router ---------- */
function render(){
  const [,page='',id]=location.hash.split('/');
  const ae=document.activeElement, keep=ae?.id==='in'?ae.selectionStart:null;
  const sc=$('.body')?.scrollTop, key=page+S.tab;
  let html;
  if(page==='project') html=workspace();
  else if(page==='categories') html=`<div class="wrap page"><h2>What would you like to build?</h2><p class="mute">Choose the closest match. You can change direction in the chat.</p>${catCards()}</div>`;
  else if(page==='team') html=`<div class="wrap page"><h2>Meet Your AI Development Team</h2><p class="mute">${S.category?'For '+esc(S.category)+', the highlighted agents are a good fit.':'Each agent has its own instructions and responsibilities.'}</p>${agentCards()}</div>`;
  else if(page==='auth') html=authPage();
  else if(page==='dashboard') html=dashboard();
  else if(page==='settings') html=settings();
  else if(page==='admin') html=admin();
  else html=home();
  $('#app').innerHTML=nav()+html;
  if($('.body')&&S.lastKey===key) $('.body').scrollTop=sc;
  S.lastKey=key;
  const m=$('#msgs'); if(m) m.scrollTop=m.scrollHeight;
  if(keep!=null&&$('#in')){ $('#in').focus(); $('#in').setSelectionRange(keep,keep) }
  document.querySelectorAll('iframe[data-fpv]').forEach(fr=>{ const r=findFile(fr.dataset.fpv); if(r) fr.srcdoc=buildDoc(r.f.path,'fpv',Object.fromEntries(r.m.files.map(x=>[x.path,x.content]))) });
  const pv=$('#pv'); if(pv){ if(fileMap()[S.page]==null) S.page='index.html'; pv.srcdoc=buildDoc(S.page,'preview') }
}
async function route(){
  const [,page='',id]=location.hash.split('/');
  if(['dashboard','project','admin'].includes(page)&&!S.session) return void (location.hash='#/auth');
  if(page==='project'&&S.cur?.id!==id){ S.cur=null; S.msgs=[]; S.files=[]; S.errors=[]; S.tab='overview'; S.view='chat'; S.who=null; S.draft=''; S.page='index.html'; S.open=null }
  S.loading=page==='dashboard'; render(); scrollTo(0,0);
  if(!S.session||!S.cfg) return;
  try{
    if(!S.me) S.me=await api('me');
    if(page==='dashboard'||page==='project') S.projects=await api('projects');
    if(page==='project'){ const d=await api('projects/'+encodeURIComponent(id)); if(location.hash!=='#/project/'+id) return; S.cur=d.project; S.msgs=d.messages; S.files=d.files }
    if(page==='admin'&&S.me.admin){ S.admin=null; render(); S.admin=await api('admin/overview') }
  }catch(e){ toast(e.message) }
  S.loading=false; render();
}
addEventListener('hashchange',route);
if('serviceWorker' in navigator&&location.protocol.startsWith('http')) navigator.serviceWorker.register('/sw.js').catch(()=>{});
loadConfig().then(route);
