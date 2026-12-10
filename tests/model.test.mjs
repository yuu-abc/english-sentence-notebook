import test from 'node:test';
import assert from 'node:assert/strict';
import {KEY,FORMAT,cardStore,importCards,normalize,parseJSON,planMerge,score,isDue,queue,autoMode,setLevel} from '../sentence-notebook/model.mjs';
import {createAudio} from '../sentence-notebook/audio.mjs';

const old={id:'a',sentence:'I make time for things that matter.',pronunciation:'/aɪ/',translation:'大切なことに時間を使う。',tag:'人生・価値観',isFavorite:true,customField:'keep',words:[{word:'make time',meaning:'時間をつくる',custom:'keep'}],grammar:[{name:'関係節',explanation:'thingsを説明'}]};
function storage(value) {
  const s=new Map(value===undefined?[]:[[KEY,value]]);
  return {getItem:k=>s.get(k)??null,setItem:(k,v)=>s.set(k,v)};
}
const raw=JSON.stringify([old]);

test('existing key and raw bytes untouched on open; unknown fields, favorite and tags survive a save/reload',()=>{
  const s=storage(raw), a=cardStore(s), c=a.cards[0];
  assert.equal(s.getItem(KEY),raw);assert.equal(c.favorite,true);assert.deepEqual(c.tags,['人生・価値観']);
  a.save([{...c,note:'new'}]);
  const b=cardStore(s).cards[0];assert.equal(b.customField,'keep');assert.equal(b.words[0].custom,'keep');assert.equal(b.note,'new');
  assert.equal(b.favorite,true);
});
test('invalid storage, conflicts and quota failures do not replace cards',()=>{
  for(const input of ['{broken','null','[null]','[{"sentence":"ok","words":[null]}]']){
    const s=storage(input), a=cardStore(s);assert.ok(a.error);assert.throws(()=>a.save([]));assert.equal(s.getItem(KEY),input);
  }
  const s=storage(raw), a=cardStore(s), b=cardStore(s);a.save(a.cards.map(c=>({...c,favorite:false})));
  assert.throws(()=>b.save([]),/別の画面/);assert.equal(cardStore(s).cards.length,1);
  s.setItem=()=>{throw Error('quota');};
  assert.throws(()=>a.save([]),/保存できません/);assert.equal(a.cards.length,1);
});
test('legacy text, CRLF and blank lines preserve multiple cards, words and grammar',()=>{
  const fixture=[
    '**英語：** I make time for things that matter.','発音記号： /aɪ meɪk/','日本語訳： 大切なことに時間を使う。','タグ： 人生・価値観',
    '単語・表現：','- make time｜/meɪk taɪm/｜時間をつくる｜動詞句｜会話でも使う','','- matter｜/ˈmætər/｜重要である｜動詞｜',
    '文法：','- things that matter｜関係節｜thingsを説明する','','- I make time｜現在形｜習慣','---',
    '【英語】 Good food takes time. 【日本語訳】 おいしいものには時間がかかる。','【単語・表現】','take time (teɪk taɪm)＝時間がかかる',
    '【文法】','現在形｜一般的なことを述べる'
  ].join('\r\n');
  const [a,b]=importCards(fixture);assert.equal(a.words.length,2);assert.equal(a.grammar.length,2);assert.equal(a.words[0].partOfSpeech,'動詞句');
  assert.equal(a.words[0].pronunciation,'/meɪk taɪm/');assert.equal(a.grammar[0].target,'things that matter');
  assert.equal(b.sentence,'Good food takes time.');assert.equal(b.words[0].meaning,'時間がかかる');assert.equal(b.grammar[0].name,'現在形');
  assert.equal(importCards('  Good food takes time.  ')[0].sentence,b.sentence);
});
test('structured JSON supports themes and variants, old object and BOM and duplicate detection',()=>{
  const card={...old,tags:['日常会話','哲学・思想'],variants:[{type:'簡単な英語表現',sentence:'I do what matters.'}]};
  const [a,b]=importCards('```json\n'+JSON.stringify({format:FORMAT,cards:[card,{sentence:'Good food takes time.'}]})+'\n```');
  assert.deepEqual(a.tags,['日常会話','哲学・思想','人生・価値観']);assert.equal(a.variants[0].sentence,'I do what matters.');
  assert.equal(b.sentence,'Good food takes time.');
  assert.equal(parseJSON('\uFEFF'+JSON.stringify(old))[0].favorite,true);
  const out=planMerge([a],[a,{...b,id:a.id},b]);
  assert.equal(out.additions.length,1);assert.equal(out.skipped,2);assert.notEqual(out.cards[1].id,a.id);
  assert.throws(()=>parseJSON('{"format":"other","cards":[]}'));
  assert.throws(()=>importCards('{"cards": ['));
});
test('restore merges last review, history and favorites without altering existing content or re-adding events',()=>{
  const card=normalize({...old,favorite:false});
  const known=score({...card,favorite:true},'know','compose',new Date('2026-12-10T12:00Z'));
  const backup=JSON.stringify({format:FORMAT,cards:[known]});
  const one=planMerge([card],parseJSON(backup),true);
  assert.equal(one.additions.length,0);assert.equal(one.updated,1);assert.equal(one.cards[0].history.length,1);
  assert.equal(one.cards[0].favorite,true);assert.equal(one.cards[0].level,1);assert.equal(one.cards[0].sentence,card.sentence);
  const two=planMerge(one.cards,parseJSON(backup),true);
  assert.equal(two.updated,0);assert.equal(two.skipped,1);
  const changed={...card,translation:'A different translation.'};
  assert.equal(planMerge([card],[changed],true).additions.length,1);
});
test('review queues prioritize difficult and overdue cards, use local dates and rotate modes',()=>{
  const now=new Date(2026,11,10,14), a=normalize(old), b=normalize({sentence:'I see.',id:'b',tag:'日常会話'});
  const hard=score(a,'hard','compose',now), some=score(hard,'some','understand',now), high=setLevel(a,3,now);
  assert.equal(isDue(hard,now),true);assert.equal(isDue(some,now),false);assert.equal(high.level,3);
  assert.equal(isDue(some,new Date(2026,11,11)),true);
  assert.deepEqual(queue([b,hard],'auto','',now),['a','b']);
  assert.deepEqual(queue([b,hard],'compose','',now),['a']);
  assert.deepEqual(queue([b,high],'auto','人生・価値観',now),['a']);
  assert.equal(autoMode(hard,true),'understand');assert.equal(autoMode(b,false),'shadow');
});
test('speech selection, speed, repeat, next, pause and unavailable fallback',()=>{
  let last, count=0, problem, called, jobs=new Map(), i=0;
  const voice={lang:'en-GB',voiceURI:'gb'};
  const env={navigator:{userAgent:'Desktop'},setTimeout:(f,d)=>{jobs.set(++i,{f,d});return i;},clearTimeout:n=>jobs.delete(n),
    SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},
    speechSynthesis:{getVoices:()=>[voice],speak:u=>{last=u;count++;},cancel(){called='cancel';},pause(){called='pause';},resume(){called='resume';}}};
  const a=createAudio(()=>{},e=>problem=e,env);
  a.play(['First','Second'],{voice:'gb',rate:.75,repeat:2,gap:2});
  assert.equal(last.voice,voice);assert.equal(last.rate,.75);assert.equal(last.text,'First');
  assert.equal(called,undefined);
  last.onstart();
  a.pause();assert.equal(called,'pause');a.pause();assert.equal(called,'resume');
  const runGap=()=>{const [key,task]=[...jobs].find(([,v])=>v.d===2000);jobs.delete(key);task.f();};
  last.onend();runGap();assert.equal(last.text,'First');assert.equal(count,2);
  last.onstart();last.onend();runGap();assert.equal(last.text,'Second');
  a.stop();assert.equal(called,'cancel');assert.equal(jobs.size,0);
  createAudio(()=>{},e=>problem=e,{}).play(['a'],{});assert.match(problem,/使えません/);
});
