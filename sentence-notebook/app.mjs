import {KEY,PREFS,FORMAT,VARIANTS,LEVELS,MODES,cardStore,normalize,importCards,parseJSON,contentKey,planMerge,isDue,score,setLevel,queue,autoMode,splitTags,unique,preferences} from './model.mjs';
import {parseWords,parseGrammar} from './legacy-parser.mjs';
import {createAudio} from './audio.mjs';

const $ = id=>document.getElementById(id);
const esc = v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 home:'M3 10l9-7 9 7v10h-6v-6H9v6H3z',register:'M12 5v14M5 12h14',
 cards:'M4 4h16v12H4zM7 20h10M8 8h8M8 12h5',study:'M3 5a4 4 0 0 1 4 0l5 3 5-3a4 4 0 0 1 4 0v14a4 4 0 0 0-4 0l-5 3-5-3a4 4 0 0 0-4 0zM12 8v14',
 settings:'M4 7h16M4 17h16M9 4v6m6 4v6',sound:'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10',
 star:'m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z'};
const icon = name=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
const screens={home:'ホーム',register:'英文登録',cards:'カード一覧',study:'学習',settings:'設定'};
const modeCopy={auto:'苦手な文と今日の復習から',compose:'日本語から英語を思い出す',understand:'英文を読んで意味を考える',listen:'音声だけを聞いて意味を考える',shadow:'英文を見ながら音声をまねる'};
const availableStorage = ()=>{try{return window.localStorage;}catch{return {getItem(){throw Error();},setItem(){throw Error();}};}};
const storage=availableStorage(), store=cardStore(storage);
let prefs=preferences(storage), screen='home', session=null, studyTag='', edit=null, pending=[], backup=null, currentBackupRead=0;
let filters={q:'',tag:'',sort:'new',favorites:false,page:1};
let toastTimer, searchTimer;
const detailOpen=new Set();
const PAGE=24;
const getCards=()=>store.cards;
const find=id=>getCards().find(c=>c.id===id);
const labelDate=s=>s&&Number.isFinite(Date.parse(s))?new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium'}).format(new Date(s)):'—';
const newest=(a,b)=>(b.createdAt||'').localeCompare(a.createdAt||'');
const topics=()=>unique([...prefs.themes,...getCards().flatMap(c=>c.tags)]);
const opt=(v,label,s)=>'<option value="'+esc(v)+'"'+(String(v)===String(s)?' selected':'')+'>'+esc(label)+'</option>';
const topicOptions=(s,empty='すべてのテーマ')=>opt('',empty,s)+topics().map(x=>opt(x,x,s)).join('');
const act=(label,action,id='',extra='')=>'<button type="button" data-do="'+action+'"'+(id?' data-id="'+esc(id)+'"':'')+' '+extra+'>'+label+'</button>';
const goto=(label,to,extra='')=>'<button type="button" data-nav="'+to+'" '+extra+'>'+label+'</button>';
const press=(v)=>'aria-pressed="'+Boolean(v)+'"';
const checked=(v)=>v?' checked':'';
const head=(en,ja,sub='')=>'<div class="page-head"><p class="eyebrow">'+en+'</p><h1 tabindex="-1">'+ja+'</h1>'+(sub?'<p>'+sub+'</p>':'')+'</div>';
const banner=(el,msg,error=false)=>{el.textContent=msg;el.hidden=!msg;el.classList.toggle('error',error);};
function notify(msg) {clearTimeout(toastTimer);$('toast').textContent=msg;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,4300);}
function fail(e) {notify(e?.message||'操作を完了できませんでした。');}
function attempt(fn) {try{return fn();}catch(e){fail(e);}}
const audio=createAudio(s=>{
  $('player').hidden=!s.active;$('audioStatus').textContent=s.paused?'一時停止中':s.message;
  $('pauseAudio').disabled=!s.pauseAllowed;$('pauseAudio').textContent=s.paused?'再開':'一時停止';
},notify);
audio.listen(()=>{if(screen==='settings')updateVoices();});

function savePrefs(patch) {
  const next={...prefs,...patch};
  try {storage.setItem(PREFS,JSON.stringify(next));}
  catch {throw new Error('設定を保存できませんでした。');}
  prefs=next;applyTheme();
}
function applyTheme() {
  if(prefs.theme==='system')delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme=prefs.theme;
  const dark=prefs.theme==='dark'||prefs.theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches;
  document.querySelector('meta[name=theme-color]').content=dark?'#131b24':'#f6f5f1';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',applyTheme);
function navigate(to, focus=true) {
  if(!screens[to])return;
  if(screen!==to)audio.stop();
  screen=to;
  Object.keys(screens).forEach(k=>$(k).hidden=k!==to);
  $('nav').querySelectorAll('button').forEach(b=>b.dataset.nav===to?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  if(to==='home')renderHome();
  if(to==='cards')renderCards();
  if(to==='study')renderStudy();
  if(to==='settings')renderSettings();
  if(focus){window.scrollTo(0,0);const h=$(to).querySelector('h1');if(h){h.tabIndex=-1;h.focus({preventScroll:true});}}
}
function renderHome() {
  const c=getCards(), due=c.filter(x=>isDue(x)).length, learned=c.filter(x=>x.level===3).length;
  const stats=[[c.length,'登録した英文'],[due,'今日の復習'],[learned,'覚えた英文'],[c.filter(x=>x.favorite).length,'お気に入り']];
  $('home').innerHTML='<div class="hero panel"><p class="eyebrow">YOUR ENGLISH, IN YOUR WORDS</p><h1 tabindex="-1">自分の言葉を、英語に。</h1><p>'+esc(c.length?(due?'今日は '+due+' 件が復習の目安です。':'今日の復習は完了。気になる英文を練習できます。'):'心に残った一文や、英語で伝えたい考えから始めましょう。')+'</p>'+
    (c.length?act('学習を始める','quick','','class="primary"'):goto('最初の英文を登録','register','class="primary"'))+'</div>'+
    '<div class="stats">'+stats.map(([v,l])=>'<div class="stat"><strong>'+v+'</strong>'+l+'</div>').join('')+'</div>'+
    '<div class="panel"><div class="row spread"><h2>最近登録した英文</h2>'+goto('カード一覧へ','cards')+'</div>'+
    (c.length?[...c].sort(newest).slice(0,4).map(x=>act('<span class="english" lang="en">'+esc(x.sentence)+'</span>'+(x.translation?'<span class="muted">'+esc(x.translation)+'</span>':''),'recent',x.id,'class="recent"')).join(''):'<p class="muted block">まだ英文がありません。</p>')+'</div>';
}

const normSearch=v=>String(v??'').normalize('NFKC').toLowerCase();
const searchCache=new WeakMap();
function searchable(c) {
  if(!searchCache.has(c))searchCache.set(c,normSearch([c.title,c.sentence,c.translation,c.pronunciation,c.originalJapanese,c.source,c.note,...c.tags,...c.variants.map(v=>v.sentence),...c.words.flatMap(x=>[x.word,x.pronunciation,x.meaning,x.partOfSpeech,x.note]),...c.grammar.flatMap(x=>[x.target,x.name,x.explanation])].join(' ')));
  return searchCache.get(c);
}
function matches() {
  const q=normSearch(filters.q).trim();
  const items=getCards().filter(c=>(!filters.tag||c.tags.includes(filters.tag))&&(!filters.favorites||c.favorite)&&(!q||searchable(c).includes(q)));
  return items.sort(filters.sort==='low'?(a,b)=>a.level-b.level||newest(a,b):filters.sort==='high'?(a,b)=>b.level-a.level||newest(a,b):
    filters.sort==='old'?(a,b)=>newest(b,a):newest);
}
function renderCards() {
  if(filters.tag&&!topics().includes(filters.tag))filters.tag='';
  $('cards').innerHTML=head('YOUR LIBRARY','カード一覧')+'<div class="panel"><div class="filters"><label>キーワード<input id="search" type="search" placeholder="英文・和訳・単語など" value="'+esc(filters.q)+'"></label>'+
    '<label>テーマ<select id="listTag">'+topicOptions(filters.tag)+'</select></label><label>並び順<select id="sort">'+[['new','新しい順'],['old','古い順'],['low','習熟度が低い順'],['high','習熟度が高い順']].map(x=>opt(...x,filters.sort)).join('')+'</select></label></div>'+
    '<div class="row checks">'+[['en','英文'],['ja','日本語訳'],['ipa','発音記号']].map(([k,v])=>'<label><input type="checkbox" data-pref="'+k+'"'+checked(prefs[k])+'>'+v+'</label>').join('')+'</div><div class="row spread">'+
    act('お気に入りのみ','favorites','','id="favFilter" '+press(filters.favorites))+'<div class="row">'+act('絞り込み結果を連続再生','sequence','','id="sequenceButton"')+act('ランダム','shuffle-sequence','','id="shuffleButton"')+'</div></div></div><div id="cardResults" class="stack block"></div>';
  fillCards();
}
function cardDetails(c) {
  const w=c.words.filter(x=>x.word||x.meaning), g=c.grammar.filter(x=>x.name||x.target||x.explanation);
  if(!(w.length||g.length||c.variants.length||c.note||c.source||c.originalJapanese))return '';
  const list=(title,items)=>items.length?'<h3>'+title+'</h3><ul>'+items.map(t=>'<li>'+t+'</li>').join('')+'</ul>':'';
  return '<details data-card-detail="'+esc(c.id)+'"'+(detailOpen.has(c.id)?' open':'')+'><summary>単語・文法・別の表現</summary>'+
    list('単語・表現',w.map(v=>'<strong lang="en">'+esc(v.word)+'</strong> '+[v.pronunciation,v.meaning,v.partOfSpeech,v.note].filter(Boolean).map(esc).join(' · ')))+
    list('文法',g.map(v=>'<strong>'+[v.target,v.name].filter(Boolean).map(esc).join(' · ')+'</strong>'+(v.explanation?'<div class="linebreak">'+esc(v.explanation)+'</div>':'')))+
    list('別の英語表現',c.variants.map((v,i)=>'<span class="muted">'+esc(v.type||'別表現')+'</span><div lang="en">'+esc(v.sentence)+'</div>'+act('再生','variant',c.id,'data-index="'+i+'"'))) +
    [c.originalJapanese&&['元の日本語',c.originalJapanese],c.source&&['出典',c.source],c.note&&['メモ',c.note]].filter(Boolean).map(([k,v])=>'<p class="linebreak"><strong>'+k+'</strong>　'+esc(v)+'</p>').join('')+'</details>';
}
const soundBtn=(c,action='speak',label='音声')=>act(icon('sound')+'<span>'+label+'</span>',action,c.id,'class="icon"');
const starBtn=c=>act(icon('star'),'star',c.id,'class="icon only star" aria-label="お気に入り" '+press(c.favorite));
function cardHTML(c) {
  return '<article class="card"><div class="card-header"><div class="badges"><span class="level">'+LEVELS[c.level]+'</span>'+
    c.tags.map(t=>'<span class="badge">'+esc(t)+'</span>').join('')+'</div>'+starBtn(c)+'</div>'+
    (c.title!=='無題のカード'?'<h3>'+esc(c.title)+'</h3>':'')+
    (prefs.en?'<p class="english" lang="en">'+esc(c.sentence)+'</p>':'')+
    (prefs.ipa&&c.pronunciation?'<p class="ipa">'+esc(c.pronunciation)+'</p>':'')+
    (prefs.ja&&c.translation?'<p class="japanese">'+esc(c.translation)+'</p>':'')+
    '<div class="row">'+soundBtn(c)+act('英文コピー','copy-card',c.id)+act('編集','edit',c.id)+'</div>'+
    (c.lastReviewedAt?'<p class="muted">最終学習 '+labelDate(c.lastReviewedAt)+' ／ 次回 '+labelDate(c.nextReviewAt)+'</p>':'')+cardDetails(c)+'</article>';
}
function fillCards() {
  if(screen!=='cards'||!$('cardResults'))return;
  const items=matches(), start=(filters.page-1)*PAGE;
  if(start>=items.length&&filters.page>1){filters.page=Math.max(1,Math.ceil(items.length/PAGE));return fillCards();}
  $('sequenceButton').disabled=$('shuffleButton').disabled=!items.length;
  $('cardResults').innerHTML='<p class="muted" role="status">'+items.length+' 件'+(items.length>PAGE?' · '+(start+1)+'–'+Math.min(items.length,start+PAGE)+' 件を表示':'')+'</p>'+
    (items.length?items.slice(start,start+PAGE).map(cardHTML).join(''):'<div class="panel"><p>'+(getCards().length?'条件に合うカードがありません。':'まだ英文がありません。')+'</p>'+
      (getCards().length?act('絞り込みを解除','reset-filters'):goto('英文を登録','register'))+'</div>')+
    (items.length>PAGE?'<div class="row spread">'+act('前のページ','prev','','id="prevPage" '+(filters.page===1?'disabled':''))+'<span class="muted">'+filters.page+' / '+Math.ceil(items.length/PAGE)+'</span>'+
      act('次のページ','next','','id="nextPage" '+(start+PAGE>=items.length?'disabled':''))+'</div>':'');
}

function start(mode,tag='') {
  if(mode==='listen'&&!audio.available){notify('このブラウザでは音声を使えません。英文理解をお試しください。');return;}
  const ids=queue(getCards(),mode,tag);
  studyTag=tag;
  if(!ids.length){notify(getCards().length?'この条件で学べるカードがありません。英作文と英文理解には日本語訳が必要です。':'先に英文を登録してください。');return;}
  session={mode,ids,index:0,revealed:false,actual:'',rated:0};navigate('study');
}
function renderStudy(focus='') {
  const el=$('study');
  if(!session) {
    el.innerHTML=head('PRACTICE','学習','今日は、どんなふうに英語を使いますか。')+
      '<div class="panel stack"><label>学習するテーマ<select id="studyTag">'+topicOptions(studyTag)+'</select></label><div class="mode-grid">'+
      Object.entries(MODES).map(([k,v])=>act(esc(v)+'<small>'+modeCopy[k]+'</small>','mode',k,(k==='auto'?'class="primary" ':'')+(!getCards().length?'disabled':''))).join('')+
      '</div>'+(!getCards().length?goto('英文登録へ','register'):'')+'</div>';return;
  }
  const {ids,index,mode,rated}=session, c=find(ids[index]);
  if(!c) {
    if(index<ids.length){session.index++;session.actual='';renderStudy(focus);return;}
    el.innerHTML=head('PRACTICE COMPLETE','ひと区切りです。')+'<div class="panel stack"><p>'+rated+' 件の学習結果を保存しました。</p><div class="row">'+
      act('学習メニューへ','study-menu','','class="primary"')+goto('ホームへ','home')+'</div></div>';
    if(focus)el.querySelector('h1').focus();return;
  }
  const method=session.actual||(session.actual=mode==='auto'?autoMode(c,audio.available):mode);
  const revealed=session.revealed, hint={compose:'この日本語を、英語でどう言いますか？',understand:'この英文は、どんな意味ですか？',listen:'音声を聞いて、意味を考えましょう。',shadow:'英文を見ながら、音声に続けて声に出しましょう。'}[method];
  el.innerHTML=head('PRACTICE',MODES[method],hint)+'<div class="panel stack study-card"><div class="row spread"><p class="muted">'+(index+1)+' / '+ids.length+' 問'+(mode==='auto'?' · おまかせ':'')+'</p>'+
    act('学習を終了','study-menu')+'</div><progress max="'+ids.length+'" value="'+index+'" aria-label="学習の進行状況"></progress>'+
    (method==='compose'?'<p class="japanese">'+esc(c.translation)+'</p>':'')+
    (['understand','shadow'].includes(method)?'<p class="english" lang="en">'+esc(c.sentence)+'</p>':'')+
    (method==='listen'||method==='shadow'?'<div class="row">'+soundBtn(c,'speak','音声を再生')+(method==='shadow'?soundBtn(c,'repeat','3回聞く'):'')+'</div>':'')+
    (revealed?'<div class="answer stack">'+(!['understand','shadow'].includes(method)?'<p class="english" lang="en">'+esc(c.sentence)+'</p>':'')+
      (c.pronunciation?'<p class="ipa">'+esc(c.pronunciation)+'</p>':'')+(method!=='compose'&&c.translation?'<p class="japanese">'+esc(c.translation)+'</p>':'')+
      (['compose','understand'].includes(method)?'<div>'+soundBtn(c)+'</div>':'')+cardDetails(c)+'</div>'+
      '<div class="row rating" aria-label="自己評価">'+act('難しい','rate','hard','id="rateHard"')+act('もう少し','rate','some')+act('覚えた','rate','know','class="primary"')+'</div>':
      '<div class="row">'+act(method==='shadow'?'訳と解説を見る':'答えを見る','reveal','','class="primary" id="reveal"')+'</div>')+'</div>';
  if(focus)$(focus)?.focus();
}

function renderSettings() {
  $('settings').innerHTML=head('PREFERENCES','設定')+
    '<div class="stack"><div class="panel stack"><h2>表示と音声</h2><div class="form-grid">'+
    '<label>画面の配色<select id="themeColor" data-pref="theme">'+[['system','端末に合わせる'],['light','ライト'],['dark','ダーク']].map(x=>opt(...x,prefs.theme)).join('')+'</select></label>'+
    '<label>読み上げ方式<select id="audioEngine" data-pref="audioEngine">'+opt('auto','自動'+(audio.android?'（Androidはブラウザ内音声）':''),prefs.audioEngine)+
    opt('browser','ブラウザ内の英語音声',prefs.audioEngine)+opt('device','端末の英語音声',prefs.audioEngine)+'</select></label>'+
    '<label>端末の英語音声<select id="voices" data-pref="voice"></select></label>'+
    '<label>再生速度<select data-pref="rate">'+[.6,.75,.9,1,1.15,1.3,1.5].map(v=>opt(v,v+'倍',prefs.rate)).join('')+'</select></label>'+
    '<label>繰り返し回数<select data-pref="repeat">'+[1,2,3,4,5].map(v=>opt(v,v+'回',prefs.repeat)).join('')+'</select></label>'+
    '<label>英文間・繰り返しの間隔<select data-pref="gap">'+[0,1,2,3,5,10].map(v=>opt(v,v+'秒',prefs.gap)).join('')+'</select></label>'+
    '<label class="row"><input type="checkbox" data-pref="shuffle"'+checked(prefs.shuffle)+'>連続再生の順番をランダムにする</label></div>'+
    '<div class="row">'+act('音声を試す','test-audio','','class="primary" '+(audio.available?'':'disabled'))+'</div><p id="voiceNote" class="muted"></p></div>'+
    '<div class="panel stack"><h2>テーマを管理</h2><label>新しいテーマ名<input id="newTheme" placeholder="例  建築" maxlength="60"></label>'+
    '<div>'+act('テーマを追加','add-theme')+'</div><details><summary>テーマ名を変更</summary><div class="form-grid"><label>変更するテーマ<select id="renameFrom">'+topicOptions('','選択してください')+'</select></label>'+
    '<label>新しい名前<input id="renameTo" maxlength="60"></label></div><div class="block">'+act('名前を変更','rename-theme')+'</div></details></div>'+
    '<div class="panel stack"><h2>バックアップと復元</h2><p class="muted">カードと学習記録は今使っているブラウザに保存されます。別の端末に移すときはJSONを使います。</p>'+
    '<div class="row">'+act('バックアップを保存','export','','class="primary" '+(store.error?'disabled':''))+
    (store.error&&store.raw!==null?act('元データを退避','export-raw'):'')+'</div><label>バックアップから追加・統合<input id="backupFile" type="file" accept=".json,application/json"></label>'+
    '<p id="backupMessage" class="notice" hidden aria-live="polite"></p>'+act('確認して復元','restore','','id="restoreButton" hidden')+
    '<details><summary>すべてのカードを削除する</summary><p class="muted">削除すると学習履歴も消えます。残す場合は先にバックアップを保存してください。</p><div class="block">'+
    act('すべて削除','delete-all','','class="danger" '+(store.error||!getCards().length?'disabled':''))+'</div></details></div></div>';
  ++currentBackupRead;backup=null;updateVoices();
}
function updateVoices() {
  const select=$('voices');
  if(!select)return;
  const voices=audio.voices();
  select.innerHTML=opt('','端末の既定音声',prefs.voice)+voices.map(v=>opt(v.voiceURI,v.name+' ('+v.lang+')',prefs.voice)).join('');
  $('voiceNote').textContent=!audio.available?'このブラウザは音声読み上げに対応していません。':
    prefs.audioEngine==='device'?'端末の音声を使います。再生されない場合は「ブラウザ内の英語音声」に切り替えてください。':
    prefs.audioEngine==='browser'||audio.android&&audio.browserAvailable?
      'アプリ内の英語音声を使います。英文は外部に送信しません。音声の準備後はオフラインでも再生できます。':
      '自動では、端末の音声が使えないときに、利用可能ならブラウザ内の英語音声を使います。';
  select.disabled=!audio.deviceAvailable||prefs.audioEngine==='browser'||prefs.audioEngine==='auto'&&audio.android&&audio.browserAvailable;
  for (const option of $('audioEngine').options){
    if(option.value==='browser')option.disabled=!audio.browserAvailable;
    if(option.value==='device')option.disabled=!audio.deviceAvailable;
  }
}

const wordText = c=>c.words.map(w=>[w.word,w.pronunciation,w.meaning,w.partOfSpeech,w.note].join('｜')).join('\n');
const ruleText = c=>c.grammar.map(g=>[g.target,g.name,g.explanation].join('｜')).join('\n');
const field=(name,label,value='',type='input',attrs='')=>'<label>'+label+(type==='textarea'?'<textarea name="'+name+'" rows="3" '+attrs+'>'+esc(value)+'</textarea>':
  '<input name="'+name+'" value="'+esc(value)+'" '+attrs+'>')+'</label>';
function openEdit(c,at=-1) {
  edit={card:c,index:at,existing:at<0&&!!find(c.id)};
  $('editorTitle').textContent=edit.existing?'カードを編集':at>=0?'登録前のカードを編集':'英文を手入力';
  banner($('editMessage'),'');
  $('editFields').innerHTML=field('sentence','英文（必須）',c.sentence,'textarea','required lang="en"')+field('translation','日本語訳',c.translation,'textarea')+
    '<div class="form-grid">'+field('pronunciation','発音記号',c.pronunciation)+field('title','タイトル',c.title==='無題のカード'?'':c.title)+'</div>'+
    '<label>テーマ・タグ<input id="draftTags" name="tags" value="'+esc(c.tags.join('、'))+'" placeholder="複数ある場合は読点で区切る"></label>'+
    '<label>登録済みのテーマを追加<select id="pickTopic">'+topicOptions('','選択してください')+'</select></label>'+
    '<details><summary>単語・文法・別の英語表現など</summary><div class="stack">'+
    field('words','単語・表現（語句｜IPA｜意味｜品詞｜補足）',wordText(c),'textarea')+
    field('grammar','文法（英文の該当箇所｜文法名｜解説）',ruleText(c),'textarea')+
    VARIANTS.map((v,i)=>field('variant'+i,v,c.variants.find(x=>x.type===v)?.sentence,'textarea','lang="en"')).join('')+
    field('originalJapanese','元の日本語',c.originalJapanese,'textarea')+field('source','出典',c.source)+field('note','メモ',c.note,'textarea')+'</div></details>'+
    (edit.existing?'<label>習熟度<select name="level">'+LEVELS.map((l,i)=>opt(i,l,c.level)).join('')+'</select></label>'+
    '<details><summary>学習履歴とカード管理</summary><div class="stack">'+
    '<p>最終学習 '+labelDate(c.lastReviewedAt)+' ／ 次回復習 '+labelDate(c.nextReviewAt)+'</p><p>学習履歴 '+c.history.length+' 件</p>'+
    (c.history.length?'<ul>'+[...c.history].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,12).map(h=>'<li>'+labelDate(h.at)+' · '+esc(MODES[h.mode]||'手動設定')+' · '+esc({hard:'難しい',some:'もう少し',know:'覚えた',manual:LEVELS[h.level]}[h.rating]||'復習')+'</li>').join('')+'</ul>':'')+
    '<div>'+act('このカードを削除','delete',c.id,'class="danger"')+'</div></div></details>':'');
  $('editor').showModal();
  $('editForm').elements.sentence.focus();
}
function saveEdit(ev) {
  ev.preventDefault();
  if(!edit)return;
  const {card,index,existing}=edit, form=new FormData(ev.currentTarget), value=k=>String(form.get(k)||'').trim();
  try {
    if(!value('sentence'))throw new Error('英文を入力してください。');
    const tags=unique(splitTags(value('tags'))), sameTags=JSON.stringify(tags)===JSON.stringify(card.tags);
    const variants=[...card.variants];
    VARIANTS.forEach((type,i)=>{
      const j=variants.findIndex(v=>v.type===type), sentence=value('variant'+i);
      if(j!==-1&&sentence)variants[j]={...variants[j],sentence};
      else if(j!==-1)variants.splice(j,1);
      else if(sentence)variants.push({type,sentence});
    });
    let next=normalize({...card,sentence:value('sentence'),translation:value('translation'),pronunciation:value('pronunciation'),
      title:value('title'),originalJapanese:value('originalJapanese'),source:value('source'),note:value('note'),tags,tag:sameTags?card.tag:tags[0]||'未分類',variants,
      words:value('words')===wordText(card).trim()?card.words:parseWords(value('words')),
      grammar:value('grammar')===ruleText(card).trim()?card.grammar:parseGrammar(value('grammar'))});
    if(index>=0){pending[index]=next;showPreview();}
    else {
      const others=getCards().filter(c=>!existing||c.id!==card.id);
      if(others.some(c=>contentKey(c)===contentKey(next))&&(!existing||contentKey(card)!==contentKey(next)))throw new Error('同じ内容のカードがすでにあります。');
      if(existing&&Number(value('level'))!==card.level)next=setLevel(next,Number(value('level')));
      if(existing)store.save(getCards().map(c=>c.id===card.id?next:c));
      else store.save([...getCards(),{...next,createdAt:new Date().toISOString()}]);
      if(existing){fillCards();notify('カードを更新しました。');}
      else {filters={q:'',tag:'',sort:'new',favorites:false,page:1};navigate('cards');notify('カードを登録しました。');}
    }
    $('editor').close();
  }catch(e){banner($('editMessage'),e.message,true);}
}
function showPreview() {
  if(!pending.length){$('preview').replaceChildren();return;}
  $('preview').innerHTML='<div class="preview-area stack">'+pending.map((c,i)=>'<div class="panel stack"><p class="english" lang="en">'+esc(c.sentence)+'</p>'+
    (c.translation?'<p>'+esc(c.translation)+'</p>':'')+'<div class="row">'+act('修正','edit-pending',String(i))+act('取り込みから外す','remove-pending',String(i))+
    '</div>'+cardDetails(c)+'</div>').join('')+act(pending.length+' 件を登録','commit-import','','class="primary"')+'</div>';
}
function buildPrompt() {
  const ideas=$('idea').value.trim(), count=$('count').value, difficulty=$('difficulty').value;
  if(!ideas){notify('英語で伝えたいことを入力してください。');return;}
  const sample={format:FORMAT,cards:[{sentence:'A natural English sentence.',pronunciation:'/optional IPA/',translation:'自然な日本語訳',title:'短いタイトル',originalJapanese:'入力の日本語',tags:['テーマ'],words:[{word:'phrase',pronunciation:'/IPA/',meaning:'意味',partOfSpeech:'品詞や表現の種類',note:'補足'}],grammar:[{target:'該当箇所',name:'文法名',explanation:'日本語での説明'}],variants:[{type:'簡単な英語表現',sentence:'An alternative sentence.'}]}]};
  $('promptOutput').value='次の日本語を、自分の考えを表現するための英語学習カードにしてください。\n'+
    '英文数は'+(count==='auto'?'入力の内容と文の数に合わせてください。':count+'件です。入力の趣旨から外れないようにしてください。')+
    '\n難易度は「'+difficulty+'」です。自然な米国英語を用い、意味を足したり変えたりしないでください。\n'+
    '回答は次の形式の有効なJSONだけにしてください。前置き、Markdown、コードフェンス、末尾カンマは不要です。\n'+
    '単語・表現にはそのまま会話で使える語のまとまりも入れ、語句のIPA・品詞・意味を示してください。確信のないIPAは空文字にしてください。\n'+
    '別の表現は有用なものだけ入れてください。分類は「'+VARIANTS.join('」「')+'」から選び、主文と同じ意味を保ってください。\n'+
    'テーマ・タグは次の候補から選ぶか、適した短い日本語タグを付けてください。'+topics().slice(0,25).join('、')+'\n\n'+
    JSON.stringify(sample,null,2)+'\n\n【入力した日本語】\n'+ideas;
  $('promptResult').hidden=$('copyPrompt').hidden=false;$('promptOutput').focus();
}
async function copy(value, label) {
  try {await navigator.clipboard.writeText(value);notify(label);return;}catch {}
  const box=document.createElement('textarea');
  box.value=value;box.setAttribute('readonly','');box.style.position='fixed';box.style.left='-9999px';
  document.body.append(box);box.select();
  let copied=false;try{copied=document.execCommand('copy');}catch{} finally{box.remove();}
  if(copied)notify(label);else window.prompt('選択された内容をコピーしてください。',value);
}
function download(value,filename) {
  const url=URL.createObjectURL(new Blob([value],{type:'application/json;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function backupSummary(result) {return '追加 '+result.additions.length+' 件 ／ お気に入り・学習記録の統合 '+result.updated+' 件 ／ 重複 '+result.skipped+' 件';}
function shuffle(values) {
  for(let i=values.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[values[i],values[j]]=[values[j],values[i]];}
  return values;
}
const changeFilter=(k,v)=>{filters[k]=v;filters.page=1;fillCards();};
const blockSave=()=>{if(store.error)throw new Error(store.error);};
const actions={
  quick:()=>start('auto'),
  recent:id=>{const c=find(id);if(!c)return;filters={q:c.sentence,tag:'',sort:'new',favorites:false,page:1};navigate('cards');},
  preview:()=>{
    try{
      pending=importCards($('importInput').value);
      if(!pending.length)throw new Error('取り込めるカードがありません。');
      banner($('importMessage'),pending.length+' 件を読み取りました。まだ保存していません。');showPreview();
    }catch(e){pending=[];showPreview();banner($('importMessage'),e.message,true);}
  },
  'commit-import':()=>{
    blockSave();
    const dated=pending.map(c=>({...c,createdAt:c.createdAt||new Date().toISOString()}));
    const plan=planMerge(getCards(),dated);
    if(plan.additions.length)store.save(plan.cards);
    pending=[];$('importInput').value='';showPreview();banner($('importMessage'),'');
    filters={q:'',tag:'',sort:'new',favorites:false,page:1};navigate('cards');
    notify(plan.additions.length+' 件を登録しました。'+(plan.skipped?' 重複 '+plan.skipped+' 件は追加していません。':''));
  },
  new:()=>{blockSave();openEdit(normalize({}));},edit:id=>{blockSave();const c=find(id);if(c)openEdit(c);},
  'edit-pending':id=>{if(pending[Number(id)])openEdit(pending[Number(id)],Number(id));},
  'remove-pending':id=>{pending.splice(Number(id),1);showPreview();banner($('importMessage'),pending.length?'登録する候補は '+pending.length+' 件です。':'登録する候補はありません。');},
  close:()=> $('editor').close(),
  delete:id=>{
    const c=find(id);
    if(!c||!window.confirm('このカードと学習履歴を削除しますか？\n'+c.sentence))return;
    try{store.save(getCards().filter(x=>x.id!==id));$('editor').close();fillCards();notify('カードを削除しました。');}
    catch(e){banner($('editMessage'),e.message,true);}
  },
  prompt:buildPrompt,'copy-prompt':()=>copy($('promptOutput').value,'プロンプトをコピーしました。'),
  'copy-card':id=>{const c=find(id);if(c)copy(c.sentence,'英文をコピーしました。');},
  star:(id,button)=>{
    const c=find(id);if(!c)return;
    store.save(getCards().map(x=>x.id===id?{...x,favorite:!x.favorite}:x));
    if(filters.favorites&&c.favorite){fillCards();$('favFilter').focus();}
    else button.setAttribute('aria-pressed',String(!c.favorite));
  },
  favorites:()=>{changeFilter('favorites',!filters.favorites);$('favFilter').setAttribute('aria-pressed',String(filters.favorites));},
  'reset-filters':()=>{filters={q:'',tag:'',sort:'new',favorites:false,page:1};renderCards();$('search').focus();},
  prev:()=>page(-1),next:()=>page(1),
  speak:id=>{const c=find(id);if(c)audio.play([c.sentence],prefs);},
  repeat:id=>{const c=find(id);if(c)audio.play([c.sentence],prefs,3);},
  variant:(id,btn)=>{const v=find(id)?.variants[Number(btn.dataset.index)];if(v)audio.play([v.sentence],prefs);},
  sequence:()=>{const values=matches().map(c=>c.sentence);audio.play(prefs.shuffle?shuffle(values):values,prefs);},
  'shuffle-sequence':()=>audio.play(shuffle(matches().map(c=>c.sentence)),prefs),
  pause:()=>audio.pause(),stop:()=>audio.stop(),
  'test-audio':()=>audio.play(['Hello. This is a sound test for your English Sentence Notebook.'],prefs,1),
  mode:id=>start(id,studyTag),
  'study-menu':()=>{audio.stop();session=null;navigate('study');},
  reveal:()=>{if(session){session.revealed=true;renderStudy('rateHard');}},
  rate:id=>{
    if(!session?.revealed)return;
    const c=find(session.ids[session.index]);if(!c)return;
    const next=score(c,id,session.actual);
    store.save(getCards().map(v=>v.id===c.id?next:v));
    audio.stop();session.index++;session.rated++;session.revealed=false;session.actual='';
    renderStudy('reveal');
    if(!$('reveal'))$('study').querySelector('h1')?.focus();
  },
  'add-theme':()=>{
    const name=$('newTheme').value.trim();
    if(!name||splitTags(name).length!==1||splitTags(name)[0]!==name||name==='未分類')throw new Error('区切り記号を使わず、テーマ名を1つ入力してください。');
    if(topics().includes(name))throw new Error('同じ名前のテーマがあります。');
    savePrefs({themes:unique([...prefs.themes,name])});renderSettings();notify('テーマを追加しました。');
  },
  'rename-theme':()=>{
    const from=$('renameFrom').value,to=$('renameTo').value.trim();
    if(!from||!to||to==='未分類'||splitTags(to).length!==1||splitTags(to)[0]!==to)throw new Error('変更するテーマと、新しい名前を1つ入力してください。');
    if(topics().includes(to))throw new Error('同じ名前のテーマがあります。');
    const old=prefs.themes, next=unique([...old.map(x=>x===from?to:x),to]);
    const cards=getCards(), changes=cards.some(c=>c.tags.includes(from));
    if(changes)blockSave();
    savePrefs({themes:next});
    if(changes)try{store.save(cards.map(c=>c.tags.includes(from)?normalize({...c,tags:c.tags.map(x=>x===from?to:x),
      tag:splitTags(c.tag).map(x=>x===from?to:x).join('、')}):c));}catch(e){try{savePrefs({themes:old});}catch{}throw e;}
    if(filters.tag===from)filters.tag=to;if(studyTag===from)studyTag=to;
    renderSettings();notify('テーマ名を変更しました。');
  },
  export:()=>{blockSave();download(JSON.stringify({format:FORMAT,exportedAt:new Date().toISOString(),cards:getCards()},null,2),'sentence-notebook-backup.json');},
  'export-raw':()=>{if(store.raw!==null)download(store.raw,'sentence-notebook-original.json');},
  'delete-all':()=>{
    blockSave();const total=getCards().length;
    if(!total||!window.confirm(total+' 件のカードと学習履歴をすべて削除しますか？ この操作は取り消せません。'))return;
    store.save([]);session=null;renderSettings();notify('すべてのカードを削除しました。');
  },
  restore:()=>{
    blockSave();
    if(!backup)return;
    const plan=planMerge(getCards(),backup,true);
    if(!plan.additions.length&&!plan.updated)return;
    store.save(plan.cards);
    banner($('backupMessage'),backupSummary(plan)+'。復元しました。');$('restoreButton').hidden=true;$('backupFile').value='';backup=null;notify('バックアップを復元しました。');
  }
};
function page(delta) {
  filters.page+=delta;fillCards();
  $('cardResults').scrollIntoView({block:'start'});
  const count=$('cardResults').firstElementChild;count.tabIndex=-1;count.focus({preventScroll:true});
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('button');
  if(!btn)return;
  if(btn.dataset.nav)navigate(btn.dataset.nav);
  else if(actions[btn.dataset.do])attempt(()=>actions[btn.dataset.do](btn.dataset.id,btn));
});
document.addEventListener('input',e=>{
  if(e.target.id==='search'){
    clearTimeout(searchTimer);filters.q=e.target.value;filters.page=1;searchTimer=setTimeout(fillCards,110);
  }
  if(e.target.id==='importInput'&&pending.length){pending=[];showPreview();banner($('importMessage'),'貼り付け内容が変わりました。もう一度「内容を確認」を押してください。');}
});
document.addEventListener('toggle',e=>{
  const id=e.target.dataset?.cardDetail;
  if(id){if(e.target.open)detailOpen.add(id);else detailOpen.delete(id);}
},true);
document.addEventListener('change',async e=>{
  const t=e.target, key=t.dataset.pref;
  if(key){
    const value=t.type==='checkbox'?t.checked:['rate','repeat','gap'].includes(key)?Number(t.value):t.value;
    try{savePrefs({[key]:value});if(screen==='cards')fillCards();if(key==='audioEngine'){audio.stop();updateVoices();}}
    catch(e){if(t.type==='checkbox')t.checked=prefs[key];else t.value=prefs[key];fail(e);}
  }else if(t.id==='listTag')changeFilter('tag',t.value);
  else if(t.id==='sort')changeFilter('sort',t.value);
  else if(t.id==='studyTag')studyTag=t.value;
  else if(t.id==='pickTopic'&&t.value){const input=$('draftTags');input.value=unique([...splitTags(input.value),t.value]).join('、');t.value='';}
  else if(t.id==='backupFile'){
    const seq=++currentBackupRead, f=t.files[0];backup=null;$('restoreButton').hidden=true;
    if(!f){banner($('backupMessage'),'');return;}
    try{
      blockSave();
      const text=await f.text();
      if(seq!==currentBackupRead||screen!=='settings')return;
      backup=parseJSON(text);
      const plan=planMerge(getCards(),backup,true);
      banner($('backupMessage'),backupSummary(plan)+'。保存済みカードの本文は変更しません。');
      $('restoreButton').hidden=!plan.additions.length&&!plan.updated;
    }catch(e){if(seq===currentBackupRead&&screen==='settings')banner($('backupMessage'),e instanceof SyntaxError?'有効なJSONファイルではありません。データは変更していません。':e.message,true);}
  }
});
$('editForm').addEventListener('submit',saveEdit);
$('editor').addEventListener('close',()=>{edit=null;});
window.addEventListener('storage',e=>{if(e.key===KEY||e.key===null)notify('別の画面で保存データが変わりました。ここで変更する前に再読み込みしてください。');});
$('nav').innerHTML=Object.entries(screens).map(([k,v])=>goto(icon(k)+'<span>'+v+'</span>',k)).join('');
banner($('storageWarning'),store.error,true);
applyTheme();
navigate('home',false);
if(location.protocol!=='file:'&&'serviceWorker'in navigator){
  let hadController=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(hadController)notify('更新版を準備しました。編集中の内容を保存してから、開き直してください。');
    hadController=true;
  });
  window.addEventListener('load',async()=>{try{await navigator.serviceWorker.register('./service-worker.js',{scope:'./',updateViaCache:'none'});}catch{ console.warn('Offline setup was not available.'); }});
}
