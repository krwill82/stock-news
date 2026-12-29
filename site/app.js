// The reader: draws the feed that data.js has unlocked.
const q=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KINDS={sec:'SEC filing',official:'Official',reporting:'Reporting',analyst:'Analyst',unconfirmed:'Unconfirmed'};
const VIEWS={bullish:'Bullish',bearish:'Bearish',mixed:'Mixed',neutral:'Neutral'};
const isSec=u=>/^https:\/\/([a-z0-9-]+\.)*sec\.gov\//i.test(u||'');
const LS='stocknews.v1';
const MONO=['#1d4f91','#00875a','#8a5300','#7b2cbf','#b3261e','#0f6e7a','#3d4a5c','#a23b72'];
let holdings={},db=null,uid=null,sample=null,canSearch=false,sampleState='wait',fT='all',fK='all',running=false,prog='';
const busy={},errs={};

const pad=n=>String(n).padStart(2,'0');
const TZ='Europe/London';
const ukKey=d=>new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const ukHM=d=>new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit'}).format(d);
const today=()=>ukKey(new Date());
const when=i=>{const m=/^(\d{4})-(\d\d)-(\d\d)/.exec(i.date||'');if(!m)return null;const t=/^(\d\d):(\d\d)$/.exec(i.time||'');return t?new Date(Date.UTC(+m[1],m[2]-1,+m[3],+t[1],+t[2])):new Date(Date.UTC(+m[1],m[2]-1,+m[3],12))};
const hk=i=>String(i.headline||'').toLowerCase().replace(/[^a-z0-9]+/g,'');
const uk=i=>String(i.url||'').toLowerCase().replace(/^https:\/\/(www\.)?/,'').replace(/[?#].*$/,'').replace(/\/+$/,'');
const sortKey=i=>{const d=when(i);if(!d)return i.seen||0;if(!i.time&&i.seen&&dayKey(new Date(i.seen))===dayKey(d))return i.seen;return d.getTime()};
const rel=t=>{const m=Math.round((Date.now()-t)/6e4);return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':Math.round(m/1440)+' d ago'};
const dayKey=d=>d?ukKey(d):'';
const dayLabel=k=>{if(!k)return 'Date not given';if(k===today())return 'Today';if(k===ukKey(new Date(Date.now()-864e5)))return 'Yesterday';const [a,b,c]=k.split('-');return new Date(Date.UTC(+a,b-1,+c,12)).toLocaleDateString('en-GB',{timeZone:TZ,weekday:'long',day:'numeric',month:'long'})};
const timeLine=i=>{if(!i.time){if(!i.seen)return '';const s=new Date(i.seen),hm=ukHM(s)+' UK time';return 'Added to feed '+(dayKey(s)===dayKey(when(i))?hm:s.toLocaleDateString('en-GB',{timeZone:TZ,day:'numeric',month:'short'})+', '+hm)+' (release time not given)'}const d=when(i);const s=ukHM(d)+' UK time';return Date.now()-d<48*36e5&&Date.now()>=d?s+' · '+rel(d.getTime()):s};
const initials=s=>{const w=String(s||'?').replace(/^the\s+/i,'').split(/[\s\-]+/).filter(Boolean);return (w.length>1?w[0][0]+w[1][0]:String(w[0]||'?').slice(0,2)).toUpperCase()};
const monoColor=s=>{let h=0;for(const c of String(s))h=(h*31+c.charCodeAt(0))>>>0;return MONO[h%MONO.length]};
const docId=t=>t.replace(/[^A-Z0-9]/g,'_');
const REF='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 4v5h-5"/></svg>';
const WARN='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/></svg>';
const X='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function render(){
  const list=Object.values(holdings).sort((a,b)=>a.ticker.localeCompare(b.ticker));
  if(fT!=='all'&&!holdings[fT])fT='all';
  const total=list.reduce((n,h)=>n+(h.items||[]).length,0);

  // top bar
  const all=q('#all');all.disabled=!sample||running||!list.length;
  all.classList.toggle('spin',running);
  all.querySelector('span').textContent=running?'Refreshing '+prog+'…':'Refresh all';
  const last=Math.max(0,...list.map(h=>h.fetchedAt||0));
  const nx=autoH&&list.length?nextAuto():0;
  q('#upd').textContent=(last?'Updated '+rel(last):'')+(nx?(last?' · ':'')+'next '+(nx<=Date.now()?'soon':ukHM(new Date(nx))+' UK'+(ukKey(new Date(nx))!==today()?' tomorrow':'')):'');

  // holdings chips
  q('#chips').innerHTML=(list.length?`<div class="hc all${fT==='all'?' on':''}"><button data-ft="all" aria-pressed="${fT==='all'}"><b>All</b><span class="cnt">${total}</span></button></div>`:'<span class="n" style="color:var(--mut)"></span>')+list.map(h=>{
    const t=esc(h.ticker),b=busy[h.ticker];
    return `<div class="hc${fT===h.ticker?' on':''}${errs[h.ticker]&&!b?' err':''}"><button data-ft="${t}" aria-pressed="${fT===h.ticker}" title="${esc(h.name||h.ticker)}"><b>${t}</b>${h.name?`<span class="n">${esc(h.name.length>18?h.name.slice(0,17)+'…':h.name)}</span>`:''}<span class="cnt">${(h.items||[]).length}</span></button><button data-r="${t}" class="${b?'spin':''}" ${b||!sample||running?'disabled':''} aria-label="Refresh ${t}">${REF}</button><button data-x="${t}" aria-label="Remove ${t}">${X}</button></div>`}).join('');

  // banners
  const bn=q('#banner');
  const msg=sampleState==='wait'?'Connecting to Claude…':sampleState==='none'?'News search needs this page open on claude.ai or in its desktop app while you are signed in. Your saved stories still show below.':!canSearch&&sample?'Web search isn’t available for your account here, so new stories can’t be fetched.':'';
  bn.style.display=msg?'block':'none';bn.textContent=msg;
  q('#msgs').innerHTML=list.filter(h=>busy[h.ticker]||errs[h.ticker]).map(h=>busy[h.ticker]?`<li>Searching the news for ${esc(h.ticker)}…</li>`:`<li class="e">${esc(h.ticker)}: ${esc(errs[h.ticker])}</li>`).join('')+list.filter(h=>!busy[h.ticker]&&!errs[h.ticker]&&h.fetchedAt&&typeof h.added==='number'&&Date.now()-h.fetchedAt<10*6e4).map(h=>`<li>${esc(h.ticker)}: ${h.added} new ${h.added===1?'story':'stories'} found ${rel(h.fetchedAt)}</li>`).join('');

  // type tabs
  const pool=list.filter(h=>fT==='all'||h.ticker===fT).flatMap(h=>(h.items||[]).map(i=>({...i,ticker:h.ticker,isNew:!!i.seen&&i.seen>readAt})));
  const unread=pool.filter(i=>i.isNew).length;if(fK==='new'&&!unread)fK='all';
  q('#fk').innerHTML=['all',...(unread?['new']:[]),...Object.keys(KINDS)].map(k=>{const n=k==='all'?pool.length:k==='new'?unread:pool.filter(i=>i.kind===k).length;return `<button data-fk="${k}" aria-pressed="${fK===k}">${k==='all'?'All stories':k==='new'?'New':KINDS[k]} <span style="opacity:.6">${n}</span></button>`}).join('')+(unread?'<button data-read style="margin-left:auto;color:var(--acc);font-weight:600">Mark all read</button>':'');

  // feed grouped by day
  const items=pool.filter(i=>fK==='all'||(fK==='new'?i.isNew:i.kind===fK)).sort((a,b)=>sortKey(b)-sortKey(a));
  let html='',cur=null;
  for(const i of items){
    const k=dayKey(when(i));
    if(k!==cur){html+=`<div class="day">${esc(dayLabel(k))}</div>`;cur=k}
    const tl=timeLine(i);
    html+=`<article><span class="mono" style="background:${monoColor(i.outlet)}">${esc(initials(i.outlet))}</span><div class="meta"><b>${esc(i.outlet||'Unknown source')}</b>${tl?`<span>${esc(tl)}</span>`:''}${i.isNew?'<span class="new">New</span>':''}</div><h3>${i.url?`<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.headline)}</a>`:esc(i.headline)}</h3><p>${esc(i.summary)}</p>${i.alert?`<div class="warn big">${WARN}<span><b>Big news:</b> ${esc(i.alert)}</span></div>`:''}${i.kind!=='sec'&&(VIEWS[i.view]||i.why)?`<div class="read"><div class="sh"><span class="src">Why it matters</span>${VIEWS[i.view]?`<span class="view ${i.view}">Claude’s read: ${VIEWS[i.view]}</span>`:''}</div>${i.why?`<p>${esc(i.why)}</p>`:''}</div>`:''}${i.kind==='analyst'&&(i.firm||i.rating||i.target)?`<dl class="call">${i.firm?`<div><dt>Firm</dt><dd>${esc(i.firm)}</dd></div>`:''}${i.rating?`<div><dt>Rating</dt><dd>${esc(i.rating)}</dd></div>`:''}${i.target?`<div><dt>Price target</dt><dd>${esc(i.target)}</dd></div>`:''}</dl>`:''}${i.kind==='sec'?`<div class="sec"><div class="sh">${i.form?`<span class="form">${esc(i.form)}</span>`:''}<span class="src">${isSec(i.url)?'Direct from SEC.gov':'Found via a news report'}</span>${VIEWS[i.view]?`<span class="view ${i.view}">Claude’s read: ${VIEWS[i.view]}</span>`:''}</div>${i.why?`<p>${esc(i.why)}</p>`:''}</div>`:''}${i.kind==='analyst'&&i.conflict?`<div class="warn"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/></svg><span><b>Possible conflict of interest:</b> ${esc(i.conflict)}</span></div>`:''}<div class="tags"><span class="tag tk">${esc(i.ticker)}</span><span class="tag ${esc(i.kind)}">${esc(KINDS[i.kind])}</span></div></article>`;
  }
  q('#feed').innerHTML=html||`<div class="empty">${!list.length?'<b>Your feed is empty</b>Stories from the last two weeks appear here, newest first.':list.some(h=>h.fetchedAt)?'<b>No stories here</b>Nothing matches these filters.':'<b>Ready when you are</b>Stories appear after the next hourly refresh.'}</div>`;

  // coverage
  const max=Math.max(1,...list.map(h=>(h.items||[]).length));
  q('#cov').innerHTML=list.length?list.map(h=>{const n=(h.items||[]).length;return `<div class="bar"><span>${esc(h.ticker)}</span><span><i style="width:${Math.max(2,n/max*100)}%"></i></span><span>${n}</span></div>`}).join(''):'<p class="fine">No holdings yet.</p>';
}

q('#chips').addEventListener('click',e=>{
  const f=e.target.closest('[data-ft]');
  if(f){fT=f.dataset.ft;render()}
});
// auto-refresh: runs only while the page or app is open
const AK='stocknews.auto',AT='stocknews.autoAt';
const lsGet=k=>{try{return localStorage.getItem(k)}catch(e){return null}};
const lsSet=(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}};
let autoH=0,autoAt=0; // in-page auto-refresh retired: the scheduled task on the owner's PC refreshes hourly
// unread: stories first seen after readAt are New; readAt moves on when the page closes or on Mark all read
const RK='stocknews.readAt',openedAt=Date.now();
let readAt=+(lsGet(RK)||0)||0;
if(!readAt){readAt=openedAt;lsSet(RK,String(readAt))}
addEventListener('pagehide',()=>{if(openedAt>readAt)lsSet(RK,String(openedAt))});
const oldest=()=>{const l=Object.values(holdings);return l.length?Math.min(...l.map(h=>h.fetchedAt||0)):Date.now()};
const nextAuto=()=>autoH?Math.max(oldest(),autoAt)+autoH*36e5:0;
q('#fk').addEventListener('click',e=>{const b=e.target.closest('[data-fk]');if(b){fK=b.dataset.fk;render()}if(e.target.closest('[data-read]')){readAt=Date.now();lsSet(RK,String(readAt));render()}});

function drawIcon(c){
  c=c||document.createElement('canvas');const S=c.width;c.height=S;const x=c.getContext('2d');x.setTransform(S/256,0,0,S/256,0,0);
  const rr=(X,Y,W,H,R)=>{x.beginPath();x.moveTo(X+R,Y);x.arcTo(X+W,Y,X+W,Y+H,R);x.arcTo(X+W,Y+H,X,Y+H,R);x.arcTo(X,Y+H,X,Y,R);x.arcTo(X,Y,X+W,Y,R);x.closePath()};
  rr(8,8,240,240,52);x.fillStyle='#00a86b';x.fill();
  rr(48,44,160,168,10);x.fillStyle='#ffd6e0';x.fill();
  x.fillStyle='#0a0a0a';x.fillRect(68,66,120,20);
  for(const [y,w] of [[100,120],[116,92],[132,108]])x.fillRect(68,y,w,8);
  x.strokeStyle='#0a0a0a';x.lineWidth=12;x.lineJoin='round';x.lineCap='round';
  x.beginPath();x.moveTo(70,188);x.lineTo(104,164);x.lineTo(130,176);x.lineTo(184,150);x.stroke();
  return c.toDataURL('image/png');
}
try{drawIcon(q('#logo'))}catch(e){}

render();
setInterval(render,60000);
const use=n=>window.claude&&window.claude.use?window.claude.use(n).catch(()=>null):Promise.resolve(null);

Promise.all([use('db'),use('user')]).then(async([d,u])=>{
  if(!d)return;
  db=d;uid='owner';
  db.collection('holdings').onSnapshot(snap=>{
    if(snap.metadata&&snap.metadata.fromCache&&!snap.docs.length)return;
    const next={};
    for(const doc of snap.docs){const v=doc.data();if(v&&v.ticker)next[v.ticker]={...v,items:Array.isArray(v.items)?v.items.slice():[]}}
    for(const t of Object.keys(holdings))if(!next[t]&&!holdings[t].fetchedAt&&Date.now()-(holdings[t].created||0)<15000)next[t]=holdings[t];
    holdings=next;render();
  },()=>{});
});
