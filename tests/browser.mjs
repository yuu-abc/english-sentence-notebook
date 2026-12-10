// Dependency-free Chromium integration checks. Set CHROME_BIN if Chrome is
// installed at a different path (Node.js 22+ provides the WebSocket client).
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,extname} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

const base='/english-sentence-notebook/sentence-notebook/';
const key='english-sentence-notebook.cards.v1';
const legacy=[{id:'old-card',sentence:'I care about the time I save.',translation:'節約した時間を大事にする。',pronunciation:'/aɪ/',tag:'人生・価値観',isFavorite:true,words:[{word:'care',partOfSpeech:'動詞'}],grammar:[{name:'関係節',explanation:'timeを説明'}]}];
const pastBackup={sentence:'A walk clears my head.',translation:'散歩をすると頭がすっきりする。',tag:'日常会話',isFavorite:true};
let old=true, assetRoot=new URL('../sentence-notebook/',import.meta.url);
const types={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html; charset=utf-8','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.css':'text/css','.data':'application/octet-stream'};
const server=createServer(async(req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname;
  if(!route.startsWith(base)){res.writeHead(404).end();return;}
  const file=route.slice(base.length)||'index.html';
  if(!/^(?:vendor\/espeak\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)*$/i.test(file)){res.writeHead(404).end();return;}
  try{
    const source=old&&file==='index.html'?"<!doctype html><title>v1 fixture</title><script>navigator.serviceWorker.register('./service-worker.js')</script>":
      await readFile(old&&file==='service-worker.js'?new URL('./original-worker.js',import.meta.url):new URL(file,assetRoot));
    res.writeHead(200,{'Content-Type':types[extname(file)]||'text/plain','Cache-Control':'no-cache'}).end(source);
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,no)=>server.listen(0,'127.0.0.1',ok).once('error',no));
const url='http://127.0.0.1:'+server.address().port+base;
const profile=await mkdtemp(join(tmpdir(),'sentence-browser-test-'));
const binary=process.env.CHROME_BIN||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':'chromium');
const browser=spawn(binary,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,
  ...(process.env.CHROME_TEST_ARGS||'').split(' ').filter(Boolean),'about:blank'],{stdio:['ignore','ignore','pipe']});
let ws, browserSocket;
const timeout = (promise,ms,msg)=>Promise.race([promise,sleep(ms,null,{ref:false}).then(()=>{throw Error(msg);})]);
try{
  browserSocket=await timeout(new Promise((ok,no)=>{
    browser.once('error',no);
    let str='';
    browser.once('exit',code=>no(Error('Chromium exited before starting: '+code+' '+str.slice(-1200))));
    browser.stderr.on('data',x=>{str+=x;const m=str.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m)ok(m[1]);});
  }),12000,'Chromium did not start');
  const endpoint=new URL(browserSocket);
  const list=await (await fetch('http://'+endpoint.host+'/json/list')).json();
  ws=new WebSocket(list.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true});});
  let id=0;const pending=new Map(), errors=[];
  ws.addEventListener('message',ev=>{
    const m=JSON.parse(ev.data);
    if(m.id){const cb=pending.get(m.id);pending.delete(m.id);if(m.error)cb?.[1](Error(m.error.message));else cb?.[0](m.result);}
    else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
  });
  const call=(method,params={})=>timeout(new Promise((ok,no)=>{pending.set(++id,[ok,no]);ws.send(JSON.stringify({id,method,params}));}),12000,method+' timed out');
  const ev=async expr=>{
    const r=await call('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true,userGesture:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  };
  const wait=async expr=>{
    for(let i=0;i<80;i++){try{if(await ev(expr))return;}catch{}await sleep(125);}
    throw Error('Not reached: '+expr);
  };
  const click=sel=>ev('document.querySelector('+JSON.stringify(sel)+').click()');
  const nav=to=>click('#nav [data-nav="'+to+'"]');
  const action=(a,selector='')=>click(selector+'[data-do="'+a+'"]');
  const val=(sel,value,type='change')=>ev('(()=>{const n=document.querySelector('+JSON.stringify(sel)+'); n.value='+JSON.stringify(value)+';n.dispatchEvent(new Event('+JSON.stringify(type)+',{bubbles:true}));})()');
  const visible=sel=>ev('!!document.querySelector('+JSON.stringify(sel)+')?.getClientRects().length');
  const contents=sel=>ev('document.querySelector('+JSON.stringify(sel)+').textContent');
  const raw=JSON.stringify(legacy);
  const stored=()=>ev('JSON.parse(localStorage.getItem('+JSON.stringify(key)+'))');
  const file=(value)=>ev('(()=>{const x=new DataTransfer();x.items.add(new File(['+JSON.stringify(value)+'],"backup.json",{type:"application/json"}));const q=document.querySelector("#backupFile");q.files=x.files;q.dispatchEvent(new Event("change",{bubbles:true}));})()');
  await call('Page.enable');await call('Runtime.enable');await call('Network.enable');
  await call('Emulation.setDeviceMetricsOverride',{width:1400,height:960,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url});await wait('!!navigator.serviceWorker?.controller');
  await ev('localStorage.setItem('+JSON.stringify(key)+','+JSON.stringify(raw)+')');
  assert.equal(await ev('caches.keys().then(k=>k.some(x=>x.endsWith("/v1")))'),true);
  old=false;await call('Page.reload');await wait('!!document.querySelector("#nav button")');
  await wait('caches.keys().then(k=>k.some(x=>x.endsWith("/v3"))&&!k.some(x=>x.endsWith("/v1")))');
  assert.equal(await ev('localStorage.getItem('+JSON.stringify(key)+')'),raw);
  await nav('cards');assert.match(await contents('#cardResults'),/time I save/);
  assert.equal(await ev('document.querySelector(".star").getAttribute("aria-pressed")'),'true');
  await ev('document.querySelector("article details").open=true');
  assert.match(await contents('article details'),/関係節/);assert.match(await contents('article details'),/動詞/);
  await click('input[data-pref="ja"]');assert.equal(await visible('article .japanese'),false);
  await click('input[data-pref="ja"]');
  await action('star','#cards ');assert.equal((await stored())[0].favorite,false);
  await action('star','#cards ');assert.equal((await stored())[0].favorite,true);
  console.log('PASS desktop, v1→v3 worker update, legacy data migration and favorite');
  await nav('register');
  await val('#importInput','英語： A quiet room helps me think.\n日本語訳： 静かな部屋だと考えやすい。\n単語・表現：\nthink｜/θɪŋk/｜考える｜動詞｜\n\nquiet｜/ˈkwaɪət/｜静かな｜形容詞｜\n文法：\nhelps me think｜help構文｜原形不定詞\n\nquiet room｜形容詞｜roomを修飾\n---\n英語： Good food takes time.\n日本語訳： おいしいものには時間がかかる。\nタグ： 日常会話','input');
  await action('preview');assert.match(await contents('#importMessage'),/2 件/);await action('commit-import');
  assert.equal((await stored()).length,3);
  const multi=(await stored()).find(c=>c.sentence.startsWith('A quiet'));assert.equal(multi.words.length,2);assert.equal(multi.grammar.length,2);
  await nav('register');
  const json={format:'english-sentence-notebook.v2',cards:[{sentence:'I want to make time for the things I value.',translation:'大切なものに時間を作りたい。',tags:['哲学・思想','人生・価値観'],variants:[{type:'簡単な英語表現',sentence:'I make time for what matters.'}]}]};
  await val('#importInput',JSON.stringify(json),'input');await action('preview');await action('commit-import');
  await val('#search','what matters','input');await sleep(170);assert.match(await contents('#cardResults'),/1 件/);
  await val('#listTag','哲学・思想');assert.match(await contents('#cardResults'),/1 件/);
  await action('edit','#cards ');await val('#editForm [name=note]','自分の考えに近い。');await click('#editForm [type=submit]');
  assert.equal((await stored()).find(c=>c.sentence.startsWith('I want')).note,'自分の考えに近い。');
  await nav('register');await val('#idea','時間の使い方を大切にしたい。','input');await action('prompt');
  assert.match(await ev('document.querySelector("#promptOutput").value'),/english-sentence-notebook\.v2/);
  console.log('PASS legacy text and structured imports, phrase/grammar rows, editing, search, tags and prompt');
  for(const [mode,english,ja] of [['compose',false,true],['understand',true,false],['listen',false,false],['shadow',true,false],['auto',false,true]]){
    await nav('study');
    if(await visible('#study [data-do=study-menu]'))await action('study-menu');
    await click('#study [data-id="'+mode+'"]');
    if(mode==='auto'){
      assert.match(await contents('#study'),/おまかせ/);
      const actual=await contents('#study h1');
      assert.equal(await visible('#study .english'),['英文理解','シャドーイング'].includes(actual),mode);
      assert.equal(await visible('#study .japanese'),actual==='英作文',mode);
    }else{
      assert.equal(await visible('#study .english'),english,mode);
      assert.equal(await visible('#study .japanese'),ja,mode);
    }
    await action('reveal','#study ');assert.equal(await visible('#study .english'),true,mode);
    assert.equal(await visible('#study .japanese'),true,mode);
    await click('#study [data-do=rate][data-id=know]');
    await action('study-menu','#study ');
  }
  assert.equal((await stored()).flatMap(c=>c.history).length,5);
  console.log('PASS all study modes and saved spaced repetition history');
  await nav('settings');await file(JSON.stringify([pastBackup]));
  await wait('!document.querySelector("#restoreButton").hidden');
  assert.match(await contents('#backupMessage'),/追加 1/);await action('restore');
  assert.equal((await stored()).length,5);await file(JSON.stringify([pastBackup]));
  await wait('document.querySelector("#backupMessage").textContent.includes("重複 1")');assert.equal(await visible('#restoreButton'),false);
  await ev('window.exported=null; const oldBlob=URL.createObjectURL; URL.createObjectURL=blob=>{blob.text().then(s=>window.exported=JSON.parse(s));return oldBlob(blob);};');
  await action('export');await wait('!!window.exported');
  assert.equal(await ev('window.exported.cards.flatMap(c=>c.history).length'),5);
  const exported=await ev('window.exported');
  const refreshed=structuredClone(exported);
  const changed=refreshed.cards.find(c=>c.history.length);
  changed.lastReviewedAt='2090-01-01T00:00:00.000Z';changed.nextReviewAt='2090-01-15T00:00:00.000Z';changed.level=3;
  changed.history.push({id:'restore-check',at:changed.lastReviewedAt,mode:'compose',rating:'know',level:3});
  await file(JSON.stringify(refreshed));
  await wait('!document.querySelector("#restoreButton").hidden');await action('restore');
  assert.equal((await stored()).find(c=>c.id===changed.id).level,3);
  assert.equal((await stored()).flatMap(c=>c.history).length,6);
  assert.equal((await stored()).length,5);
  await val('#newTheme','建築','input');await action('add-theme');
  assert.equal(await ev('Array.from(document.querySelector("#renameFrom").options).some(x=>x.value==="建築")'),true);
  await val('#renameFrom','哲学・思想');await val('#renameTo','考え方');await action('rename-theme');
  assert.equal((await stored()).some(c=>c.tags.includes('考え方')),true);
  await val('#themeColor','dark');assert.equal(await ev('document.documentElement.dataset.theme'),'dark');
  console.log('PASS old/new restore, duplicate protection, export, theme management and settings');
  const instrument=`window.soundCheck={started:0,native:0,peak:0,samples:0};
    const originalStart=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      const signal=this.buffer.getChannelData(0);
      soundCheck.samples=signal.length;
      for(let i=0;i<signal.length;i+=7)soundCheck.peak=Math.max(soundCheck.peak,Math.abs(signal[i]));
      soundCheck.started++;return originalStart.apply(this,args);
    };`;
  await ev(instrument);
  await val('#audioEngine','browser');await action('test-audio');
  await wait('soundCheck.started>0');
  const wave=await ev('soundCheck');
  assert.ok(wave.peak>.05&&wave.samples>22050,JSON.stringify(wave));
  await action('pause');await wait('document.querySelector("#pauseAudio").textContent==="再開"');
  await action('pause');await wait('document.querySelector("#pauseAudio").textContent==="一時停止"');
  await action('stop');
  await val('#audioEngine','auto');
  const nativeEnglish=await ev('speechSynthesis.getVoices().some(v=>/^en/i.test(v.lang))');
  if(nativeEnglish){
    await ev('speechSynthesis.speak=u=>{soundCheck.native++;setTimeout(()=>u.onend({elapsedTime:0}),20)};');
    await action('test-audio');await wait('soundCheck.native===1&&soundCheck.started>1');
    await action('stop');
    console.log('PASS silent native speech switches automatically to local non-silent PCM');
  }
  console.log('PASS browser voice generates non-silent PCM, starts Web Audio and can pause/resume');
  await call('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 15; Pixel 10 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:instrument+'speechSynthesis.speak=()=>{soundCheck.native++;};'});
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
  await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await nav('cards');
  assert.equal(await ev('getComputedStyle(document.querySelector("#nav")).position'),'fixed');
  assert.equal(await ev('document.documentElement.scrollWidth<=document.documentElement.clientWidth'),true);
  await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await call('Page.reload');await wait('!!document.querySelector("#home h1")');
  assert.equal((await stored()).length,5);
  await nav('settings');assert.match(await contents('#audioEngine'),/Androidはブラウザ内音声/);
  await action('test-audio');await wait('soundCheck.started>0');
  assert.equal(await ev('soundCheck.native'),0);assert.ok(await ev('soundCheck.peak>.05'));
  await action('stop');
  await nav('cards');assert.equal(await visible('#cardResults article'),true);
  await nav('study');await click('#study [data-id=shadow]');await action('reveal','#study ');await click('#study [data-do=rate][data-id=some]');
  assert.equal((await stored()).flatMap(c=>c.history).length,7);
  assert.deepEqual(errors,[]);
  console.log('PASS emulated Android chooses offline browser audio, mobile viewport, offline learning and no JavaScript runtime errors');
}finally{
  ws?.close();browser.kill();server.close();
  await sleep(300);await rm(profile,{recursive:true,force:true,maxRetries:4}).catch(()=>{});
}
