const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],R=document.documentElement,rm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const cl=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
/* scroll + mouse driven parallax */
let mx=0,tk=false,ly=scrollY,vel=0;
function frame(){tk=false;const h=R.scrollHeight-innerHeight,y=scrollY;
 R.style.setProperty('--sp',h>0?y/h:0);
 if(rm)return;
 R.style.setProperty('--sy',y);R.style.setProperty('--hp',cl(y/(innerHeight*.8)));
 vel+=(cl(y-ly,-80,80)-vel)*.25;ly=y;R.style.setProperty('--v',vel.toFixed(2));
 $$('[data-s]').forEach(e=>{const r=e.parentElement.getBoundingClientRect();e.style.setProperty('--py',((r.top+r.height/2-innerHeight/2)*e.dataset.s).toFixed(1)+'px')});
 if(Math.abs(vel)>.05)req();
 const r=$('#how').getBoundingClientRect(),p=cl(-r.top/(r.height-innerHeight));
 R.style.setProperty('--pp',p);
 const i=Math.min(2,Math.floor(p*3));
 $$('.step').forEach((e,k)=>e.classList.toggle('on',k===i));$$('.dots i').forEach((e,k)=>e.classList.toggle('on',k===i));
 const s=$('.st .sent');s.classList.toggle('scan',i===1);s.classList.toggle('mid',i===2);}
const req=()=>{if(!tk){tk=true;requestAnimationFrame(frame)}};
addEventListener('scroll',req,{passive:true});addEventListener('resize',req);frame();
if(rm){$$('.step').forEach(e=>e.classList.add('on'));$$('.step').forEach((e,k)=>{e.style.position='static';e.style.marginBottom='24px'});$('.dots').classList.add('hid');$('.steps').style.minHeight='0';$('#how').style.height='auto';$('.pin').style.position='static';$('.pin').style.height='auto'}
if(!rm&&matchMedia('(pointer:fine)').matches)addEventListener('mousemove',e=>{R.style.setProperty('--mx',(e.clientX/innerWidth-.5)*2)},{passive:true});
/* particles */
(()=>{const c=$('#cv'),x=c.getContext('2d');let w,h,P=[];
 const sz=()=>{w=c.width=c.offsetWidth;h=c.height=c.offsetHeight;P=Array.from({length:innerWidth<860?28:70},()=>({x:Math.random()*w,y:Math.random()*h,r:Math.random()*1.6+.4,v:Math.random()*.4+.1,a:Math.random()*.6+.2}))};
 sz();addEventListener('resize',sz);
 (function d(){x.clearRect(0,0,w,h);for(const p of P){p.y-=p.v;if(p.y<0){p.y=h;p.x=Math.random()*w}x.fillStyle=`rgba(57,255,121,${p.a})`;x.beginPath();x.arc(p.x,p.y,p.r,0,7);x.fill()}if(!rm)requestAnimationFrame(d)})();})();
/* nav */
/* motion layer */
function scr(el){const t=el.textContent,ch='01<>/#%';let f=0;const id=setInterval(()=>{el.textContent=t.split('').map((c,i)=>c===' '||i<f/2?c:ch[Math.random()*ch.length|0]).join('');if(++f>t.length*2){el.textContent=t;clearInterval(id)}},30)}
if(!rm){R.classList.add('js');
 const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.15});
 $$('.head2,.term,.scanbox,#about .wrap>p').forEach(e=>{e.classList.add('rv');io.observe(e)});
 const mq=$('.mq div');mq.innerHTML+=mq.innerHTML;
 if(matchMedia('(pointer:fine)').matches){
  const c=document.createElement('div');c.id='cur';document.body.appendChild(c);let cx=0,cy=0,px=0,py=0;
  addEventListener('pointermove',e=>{px=e.clientX;py=e.clientY;c.classList.toggle('h',!!e.target.closest('a,button,#dz,textarea,label'))});
  (function l(){cx+=(px-cx)*.18;cy+=(py-cy)*.18;c.style.transform=`translate3d(${cx}px,${cy}px,0)`;requestAnimationFrame(l)})();
  document.addEventListener('pointermove',e=>{const b=e.target.closest('.btn');if(b&&!b.disabled){const r=b.getBoundingClientRect();b.style.translate=`${(e.clientX-r.left-r.width/2)*.22}px ${(e.clientY-r.top-r.height/2)*.3}px`}});
  document.addEventListener('pointerout',e=>{const b=e.target.closest('.btn');if(b)b.style.translate=''});
  const t=$('.term');t.addEventListener('pointermove',e=>{const r=t.getBoundingClientRect();t.style.setProperty('--ry',((e.clientX-r.left)/r.width-.5)*3+'deg');t.style.setProperty('--rx',((e.clientY-r.top)/r.height-.5)*-3+'deg')});
  t.addEventListener('pointerleave',()=>{t.style.setProperty('--rx','0deg');t.style.setProperty('--ry','0deg')});
 }}
$('#mb').onclick=()=>{const o=$('#nl').classList.toggle('open');$('#mb').setAttribute('aria-expanded',o)};
$$('#nl a').forEach(a=>a.onclick=()=>$('#nl').classList.remove('open'));
/* upload */
const OK=['pdf','txt','docx','md','png','jpg','jpeg','webp'],MAX=10*1048576;let file=null,pv=null;
const dz=$('#dz'),fi=$('#fi'),err=$('#err'),tx=$('#tx');
const fmt=b=>b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KB':(b/1048576).toFixed(1)+' MB';
function upd(){const fr=file&&$('#pf').style.width==='100%';$('#go').disabled=!(fr||tx.value.trim().length>=8)}
function setFile(f){err.textContent='';if(!f)return;const ext=f.name.split('.').pop().toLowerCase();
 if(!OK.includes(ext)){err.textContent=`".${ext}" is not supported. Use PDF, TXT, DOCX, MD, PNG, JPG or WEBP.`;return}
 if(f.size>MAX){err.textContent=`${f.name} is ${fmt(f.size)}. The limit is 10 MB. Choose a smaller file.`;return}
 file=f;$('#fc').classList.add('on');$('#fn').textContent=f.name;$('#fm').textContent=`${ext.toUpperCase()} · ${fmt(f.size)}`;
 const p=$('#pv');if(pv)URL.revokeObjectURL(pv);if(f.type.startsWith('image/')){pv=URL.createObjectURL(f);p.style.backgroundImage=`url(${pv})`;p.textContent=''}else{p.style.backgroundImage='';p.textContent=ext.toUpperCase()}
 // This bar indicates that the local file passed browser-side checks; server extraction starts on submit.
 $('#pf').style.width='100%';upd()}
function clear(){file=null;fi.value='';$('#fc').classList.remove('on');$('#pf').style.width='0';err.textContent='';upd()}
dz.onclick=()=>fi.click();dz.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fi.click()}};
fi.onchange=()=>setFile(fi.files[0]);$('#rep').onclick=()=>fi.click();$('#rem').onclick=clear;tx.oninput=upd;
['dragenter','dragover'].forEach(v=>dz.addEventListener(v,e=>{e.preventDefault();dz.classList.add('drag')}));
['dragleave','drop'].forEach(v=>dz.addEventListener(v,e=>{e.preventDefault();dz.classList.remove('drag')}));
dz.addEventListener('drop',e=>setFile(e.dataTransfer.files[0]));
/* investigation */
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const card=(h,b)=>`<div class="card"><h3>${h}</h3>${b}</div>`;
let busy=false;
$('#go').onclick=async()=>{
 if(busy)return;
 busy=true;$('#go').disabled=true;err.textContent='';
 const body=new FormData();
 body.append('text',tx.value.trim());
 if(file)body.append('file',file);
 $('#res').classList.add('hid');
 const pr=$('#proc');pr.classList.remove('hid');
 $('#stl').innerHTML='<li class="act"><b>…</b>Extracting claims, searching independent sources with Gemini, checking published fact-check reviews, and running the supplementary classifier.</li>';
 pr.scrollIntoView({behavior:rm?'auto':'smooth'});
 try{
  const r=await fetch('/api/verify',{method:'POST',body});
  const o=await r.json().catch(()=>({}));
  if(!r.ok||!Array.isArray(o.claims))throw Error(o.error||'Request failed. Check the server and database connection.');
  show(o);
 }catch(e){err.textContent=e.message||'Verification request failed.';$('#investigate').scrollIntoView({behavior:rm?'auto':'smooth'});}
 finally{pr.classList.add('hid');busy=false;upd();}
};

function show(o){
 const verdict=String(o.overallVerdict||'UNVERIFIED').toUpperCase();
 const key=verdict==='SUPPORTED'?'ok':verdict==='REFUTED'?'no':'mid';
 const label=verdict.replace(/_/g,' ');
 const evidence=Array.isArray(o.evidence)?o.evidence:[];
 const uploaded=Array.isArray(o.uploadedEvidence)?o.uploadedEvidence:[];
 const claims=Array.isArray(o.claims)?o.claims:[];
 const citationsFor=claim=>(claim.citations||[]).map(c=>{
  const e=evidence.find(x=>x.evidenceId===c.evidenceId);
  if(!e)return `<li>${esc(String(c.stance||'context').toUpperCase())}: Source details were not returned.</li>`;
  const title=esc(e.title||'Evidence source');
  const sourceLink=e.url?`<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${title}</a>`:title;
  const kind=e.sourceType==='google_fact_check'?'PUBLISHED FACT-CHECK':'GOOGLE SEARCH SOURCE';
  const date=e.publishedAt?` · reviewed ${esc(e.publishedAt)}`:'';
  const rating=e.publisherRating?` · publisher rating: ${esc(e.publisherRating)}`:'';
  return `<li><strong>${kind}</strong> — ${sourceLink}<br><span class="m">${esc(e.publisher||'Publisher unknown')}${date}${rating} · retrieved ${esc(e.retrievedAt||'unknown')}</span></li>`;
 }).join('');
 const gemini=o.geminiAnalysis||{};
 const sourceList=(items)=>items.length?`<ul>${items.map(e=>{const t=esc(e.title||'Source');const link=e.url?`<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${t}</a>`:t;return `<li>${link}<br><span class="m">${esc(e.publisher||'Publisher unknown')}${e.publishedAt?' · '+esc(e.publishedAt):''}</span></li>`}).join('')}</ul>`:'<p>No citable sources were returned by this provider.</p>';
 const claimsHtml=claims.map(c=>card(
  esc(String(c.verdict||'UNVERIFIED').replace(/_/g,' ')),
  `<p>${esc(c.claimText||'')}</p><p>${esc(c.explanation||'')}</p><p class="m">Evidence strength: ${esc(c.evidenceStrength||'Not assessed')}</p><ul>${citationsFor(c)}</ul>`
 )).join('');
 const uploadHtml=uploaded.length
  ?card('USER-SUPPLIED EVIDENCE — NOT INDEPENDENTLY VERIFIED',`<ul>${uploaded.map(u=>`<li>${esc(u.fileName||'Uploaded file')} · ${esc(u.mimeType||'unknown type')} · ${Number(u.extractedCharacters||0).toLocaleString()} extracted characters</li>`).join('')}</ul><p class="m">Uploaded content is not automatically treated as proof.</p>`)
  :'';
 const ml=o.mlClassification||{};
 const mlHtml=ml.status==='connected'
  ?`<p><strong>${esc(ml.prediction||'Unknown')}</strong> <span class="m">· ${esc(ml.modelMode||'model')} ${ml.modelVersion?'· '+esc(ml.modelVersion):''}</span></p><p class="m">${Object.entries(ml.probabilities||{}).map(([name,value])=>esc(name+': '+(Number(value)*100).toFixed(1)+'%')).join(' · ')||'Probabilities not provided by this model.'}</p><p class="m">${esc(ml.warning||'Supplementary classification only; not proof of factual accuracy.')}</p>`
  :`<p>ML service: ${esc(ml.status||'not_available')}. ${esc(ml.message||'A trained model is not currently available. The evidence-based review can still be inspected.')}</p>`;
 const limitations=(o.limitations||[]).map(x=>`<li>${esc(x)}</li>`).join('');
 const provider=Object.entries(o.providerStatus||{}).map(([a,b])=>esc(a+': '+b)).join(' · ');
 const checked=o.checkedAt?new Date(o.checkedAt).toLocaleString():'time unavailable';
 $('#vs').setAttribute('class','sent '+key);
 $('#rep2').className='reveal res-'+key;
 const factCheckEvidence=evidence.filter(e=>e.sourceType==='google_fact_check');
 const webEvidence=evidence.filter(e=>e.sourceType==='gemini_google_search');
 const geminiCard=card('GEMINI AI ASSESSMENT',`<p class="m">Provider: ${esc(gemini.status||o.providerStatus?.gemini||'not reported')} · Model: ${esc(gemini.model||o.providerStatus?.geminiModel||'not reported')}</p><p>${esc(gemini.summary||(gemini.status&&gemini.status!=='connected'?'The Gemini assessment did not run. See the error below. This result is not a real verdict.':'Gemini assessment details are shown in the claim-by-claim explanations above.'))}</p>${gemini.message?`<p class="m">${esc(gemini.message)}</p>`:''}`);
 const factCheckCard=card('PUBLISHED FACT-CHECK REVIEWS',factCheckEvidence.length?`<p>${factCheckEvidence.length} review(s) were returned by Google Fact Check Tools.</p>${sourceList(factCheckEvidence)}`:'<p>No matching Google Fact Check review was returned. No match does not establish truth or falsity.</p>');
 const webCard=card('INDEPENDENT WEB EVIDENCE',`${webEvidence.length?`<p>${webEvidence.length} web source(s) were returned through Gemini Google Search grounding. Open them and check their relevance and dates.</p>`:''}${sourceList(webEvidence)}`);
 const suggestions=gemini.searchSuggestionsHtml?`<div class="card google-search-suggestions"><h3>GOOGLE SEARCH SUGGESTIONS</h3>${gemini.searchSuggestionsHtml}</div>`:'';
 $('#rep2').innerHTML=`<h2 id="vt">${esc(label)}</h2>`
  +geminiCard
  +claimsHtml
  +webCard
  +factCheckCard
  +suggestions
  +uploadHtml
  +card('SCIKIT-LEARN CLASSIFICATION',mlHtml)
  +card('LIMITATIONS',`<ul>${limitations}</ul><p class="m">${provider}</p>`)
  +card('TEXT THAT WAS CHECKED',`<p>${esc((o.checkedText||o.submittedText||o.extractedText||'').slice(0,1000))}</p><p class="m">${esc(checked)}${o.id?' · Investigation #'+esc(o.id):''}</p>`);
 $('#res').dataset.o=key;$('#res').classList.remove('hid');
 setTimeout(()=>$('#res').scrollIntoView({behavior:rm?'auto':'smooth'}),60);
 loadHistory();
}

/* PostgreSQL-backed investigation history */
let H=[];
function rh(){
 const target=$('#hl');
 if(!H.length){target.innerHTML='<li><span class="m">No saved investigations yet. Submit evidence above to start one.</span></li>';return;}
 target.innerHTML=H.map(h=>`<li><span class="m">${esc(new Date(h.createdAt||h.checkedAt).toLocaleString())}</span><button type="button" class="history-open" data-id="${esc(h.id)}">${esc((h.submittedText||'').slice(0,80)||'Uploaded document')}</button><span class="m g">${esc(h.overallVerdict||'UNVERIFIED')}</span></li>`).join('');
}
async function loadHistory(){
 try{
  const r=await fetch('/api/history?limit=8');
  if(!r.ok)throw new Error('History unavailable');
  const data=await r.json();H=Array.isArray(data.items)?data.items:[];rh();
 }catch(e){$('#hl').innerHTML='<li><span class="m">Could not load database history. Check the server connection.</span></li>';}
}
$('#hl').addEventListener('click',async e=>{
 const button=e.target.closest('button[data-id]');
 if(!button)return;
 try{
  const r=await fetch('/api/history/'+encodeURIComponent(button.dataset.id));
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(data.error||'Could not load this investigation.');
  show(data);
 }catch(error){err.textContent=error.message||'History detail unavailable.';}
});
$('#clr').onclick=async()=>{
 try{
  const r=await fetch('/api/history',{method:'DELETE'});
  if(!r.ok)throw new Error('Could not clear database history');
  await loadHistory();
 }catch(e){err.textContent=e.message;}
};
loadHistory();
