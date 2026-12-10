import { parseText, parseWords, parseGrammar } from './legacy-parser.mjs';

export const KEY = 'english-sentence-notebook.cards.v1';
export const PREFS = 'english-sentence-notebook.preferences.v2';
export const FORMAT = 'english-sentence-notebook.v2';
export const THEMES = ['日常会話','仕事','旅行','投資・経済','AI・テクノロジー','哲学・思想','文学・芸術','人生・価値観','趣味','その他'];
export const VARIANTS = ['自然な日常英会話','簡単な英語表現','丁寧な英語表現','ビジネス英語','知的・洗練された英語表現'];
export const LEVELS = ['まだ覚えていない','少し覚えた','ほぼ覚えた','覚えた'];
export const MODES = {auto:'おまかせ',compose:'英作文',understand:'英文理解',listen:'リスニング',shadow:'シャドーイング'};
export const DEFAULTS = {theme:'system',en:true,ja:true,ipa:true,audioEngine:'auto',voice:'',rate:1,repeat:1,gap:1,shuffle:false,themes:THEMES};
const cardKeys = ['title','sentence','pronunciation','translation','tag','originalJapanese','source','note'];
const wordKeys = ['word','pronunciation','meaning','partOfSpeech','note'];
const ruleKeys = ['target','name','explanation'];
const variantKeys = ['type','sentence'];
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clean = v => String(v ?? '').replace(/\r\n?/g,'\n').normalize('NFC').trim();
const validFields = (v, keys) => keys.every(k => v[k] == null || typeof v[k] === 'string');
const validList = (v,keys) => v == null || Array.isArray(v) && v.every(x => plain(x) && validFields(x,keys));
const fields = (v,keys) => keys.map(k => clean(v[k]));
const fill = (v,keys) => ({...v,...Object.fromEntries(keys.map(k => [k,v[k] ?? '']))});
export const splitTags = v => String(v ?? '').split(/[,，、\n]/).map(x=>x.trim()).filter(Boolean);
export const unique = values => [...new Set(values.filter(Boolean))];
const dateValid = x => typeof x === 'string' && x.length > 0 && Number.isFinite(Date.parse(x));
const mastery = x => Number.isInteger(x) && x >= 0 && x <= 3 ? x : 0;
export const newId = () => globalThis.crypto?.randomUUID?.() ?? 'card-'+Date.now()+'-'+Math.random().toString(36).slice(2);

export function normalize(v, id = v.id || newId()) {
  const list = (items,keys) => (items ?? []).map(x => fill(x,keys));
  return {...fill(v,cardKeys),id,title:v.title || '無題のカード',tag:v.tag || '未分類',
    tags:unique([...(v.tags ?? []),...splitTags(v.tag)]).filter(x => x !== '未分類'),
    words:list(v.words,wordKeys),grammar:list(v.grammar,ruleKeys),variants:list(v.variants,variantKeys).filter(x=>x.sentence.trim()),
    favorite:Boolean(v.favorite ?? v.isFavorite),createdAt:v.createdAt || '',
    level:mastery(v.level),lastReviewedAt:dateValid(v.lastReviewedAt)?v.lastReviewedAt:'',
    nextReviewAt:dateValid(v.nextReviewAt)?v.nextReviewAt:'',history:[...(v.history ?? [])]};
}

function validCard(v) {
  return plain(v) && typeof v.sentence === 'string' && v.sentence.trim() && validFields(v,[...cardKeys,'id','createdAt','lastReviewedAt','nextReviewAt'])
    && validList(v.words,wordKeys) && validList(v.grammar,ruleKeys) && validList(v.variants,variantKeys)
    && (v.tags == null || Array.isArray(v.tags) && v.tags.every(x=>typeof x==='string'))
    && (v.history == null || Array.isArray(v.history) && v.history.every(x=>plain(x) && dateValid(x.at)));
}
export function normalizeList(list) {
  if (!Array.isArray(list) || !list.every(validCard)) throw new Error('カードの形式を確認できません。元のデータは変更していません。');
  const reserved = new Set(list.map(v=>v.id).filter(Boolean));
  const seen = new Set();
  return list.map((v,i) => {
    let id = v.id;
    if (!id || seen.has(id)) {
      id = 'legacy-'+i;
      while (reserved.has(id) || seen.has(id)) id += '-';
    }
    seen.add(id);
    return normalize(v,id);
  });
}
export function cardStore(storage) {
  let raw;
  let cards = [];
  let error = '';
  let readable = false;
  try {
    raw = storage.getItem(KEY);
    readable = true;
    if (raw !== null) cards = normalizeList(JSON.parse(raw));
  } catch {
    error = '保存済みデータを読み込めませんでした。上書きは行いません。設定から元のデータを退避できます。';
  }
  return {get cards(){return cards;},get raw(){return readable?raw:null;},error, save(next) {
    if (error) throw new Error(error);
    normalizeList(next);
    const value = JSON.stringify(next);
    if (storage.getItem(KEY) !== raw) throw new Error('別の画面でカードが更新されました。この画面を開き直してからもう一度お試しください。');
    try { storage.setItem(KEY,value); }
    catch { throw new Error('この端末に保存できませんでした。元のデータは変更していません。空き容量やブラウザの設定をご確認ください。'); }
    raw=value; cards=next;
  }};
}

export function parseJSON(text) {
  const doc = JSON.parse(text.replace(/^\uFEFF/,''));
  let rows = Array.isArray(doc) ? doc : [doc];
  if (plain(doc) && 'cards' in doc) {
    if (doc.format != null && doc.format !== FORMAT) throw new Error('未対応のバックアップ形式です。');
    rows=doc.cards;
  }
  return normalizeList(rows);
}
export function importCards(raw) {
  const input = raw.trim().replace(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i,'$1').trim();
  if (/^[{[]/.test(input)) {
    try { return parseJSON(input); }
    catch (e) { if (!(e instanceof SyntaxError)) throw e; throw new Error('JSONを読み取れません。回答の最初から最後まで貼り付けてください。'); }
  }
  return parseText(raw).map(d => {
    if (!d.sentence?.trim()) throw new Error('英文がない項目があります。「英語：」の行を確認してください。');
    return normalize({...d,words:parseWords(d.words||''),grammar:parseGrammar(d.grammar||''),createdAt:new Date().toISOString()});
  });
}
export function contentKey(c) {
  return JSON.stringify([...fields(c,cardKeys.filter(k=>k!=='tag')),c.tags.map(clean).sort(),
    c.words.map(x=>fields(x,wordKeys)),c.grammar.map(x=>fields(x,ruleKeys)),c.variants.map(x=>fields(x,variantKeys)).sort()]);
}
const eventKey = x => JSON.stringify([x.id ?? '',x.at,x.mode,x.rating,x.level]);
export function planMerge(current, incoming, restore = false) {
  const cards = [...current], idx = new Map(), ids = new Set(current.map(c=>c.id));
  cards.forEach((c,i)=>{const k=contentKey(c);if(!idx.has(k))idx.set(k,i);});
  const additions = [];
  let updated=0, skipped=0;
  for (const c of incoming) {
    const key = contentKey(c);
    if (idx.has(key)) {
      const i = idx.get(key), old = cards[i];
      if (!restore) {skipped++;continue;}
      const times = new Set(old.history.map(eventKey));
      const newHistory = c.history.filter(x=>{const k=eventKey(x);if(times.has(k))return false;times.add(k);return true;});
      const newer = c.lastReviewedAt && (!old.lastReviewedAt || Date.parse(c.lastReviewedAt)>Date.parse(old.lastReviewedAt));
      const level = newer ? c.level : !old.lastReviewedAt && !c.lastReviewedAt ? Math.max(old.level,c.level) : old.level;
      const favorite=old.favorite||c.favorite, next=c.nextReviewAt;
      if (newHistory.length || newer || level!==old.level || favorite!==old.favorite || (!old.nextReviewAt && next && !old.lastReviewedAt)) {
        cards[i] = {...old,favorite,level,history:[...old.history,...newHistory].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)),
          lastReviewedAt:newer?c.lastReviewedAt:old.lastReviewedAt,nextReviewAt:newer||(!old.lastReviewedAt&&!old.nextReviewAt)?next:old.nextReviewAt};
        updated++;
      } else skipped++;
      continue;
    }
    let id = c.id;
    while (ids.has(id)) id=newId();
    ids.add(id);idx.set(key,cards.length);additions.push(id);
    cards.push({...c,id});
  }
  return {cards,additions,updated,skipped};
}
export function isDue(card, now = new Date()) {
  const end = new Date(now);
  end.setHours(23,59,59,999);
  return !card.nextReviewAt || Date.parse(card.nextReviewAt)<=+end;
}
export function score(c,rating,mode,now = new Date()) {
  const next=new Date(now);
  const level=rating==='hard'?0:rating==='some'?Math.min(2,Math.max(1,c.level)):Math.min(3,c.level+1);
  const days=rating==='hard'?0:rating==='some'?(level===2?2:1):level===1?2:level===2?5:
    Math.min(60,c.level===3?Math.max(14,Math.round((Date.parse(c.nextReviewAt)-Date.parse(c.lastReviewedAt))/86400000 || 7)*2):14);
  if(days) { next.setDate(next.getDate()+days);next.setHours(0,0,0,0); }
  const at=now.toISOString();
  return {...c,level,lastReviewedAt:at,nextReviewAt:next.toISOString(),history:[...c.history,{id:newId(),at,rating,mode,level}]};
}
export function setLevel(c,level,now = new Date()) {
  const next=new Date(now), l=mastery(level);
  if(l){next.setDate(next.getDate()+[0,1,4,14][l]);next.setHours(0,0,0,0);}
  return {...c,level:l,lastReviewedAt:now.toISOString(),nextReviewAt:next.toISOString(),
    history:[...c.history,{id:newId(),at:now.toISOString(),rating:'manual',mode:'manual',level:l}]};
}
export const eligible = (c,mode) => !['compose','understand'].includes(mode) || Boolean(c.translation.trim());
export function autoMode(c,canListen) {
  const modes = c.translation.trim() ? ['compose','understand','shadow'] : ['shadow'];
  if (canListen) modes.push('listen');
  const used=c.history.filter(x=>modes.includes(x.mode));
  if (!used.length) return modes[0];
  const i=modes.indexOf(used.at(-1).mode);
  return modes[(i+1)%modes.length];
}
export function queue(cards,mode,tag,now=new Date(),limit=10) {
  const matching=cards.filter(c=>(!tag||c.tags.includes(tag))&&eligible(c,mode));
  const due=matching.filter(c=>isDue(c,now));
  const source=mode==='auto'&&due.length?due:matching;
  return source.sort((a,b)=>Number(isDue(b,now))-Number(isDue(a,now)) || a.level-b.level ||
    Number(Boolean(b.lastReviewedAt))-Number(Boolean(a.lastReviewedAt)) || (a.nextReviewAt||'').localeCompare(b.nextReviewAt||''))
    .slice(0,limit).map(c=>c.id);
}
export function preferences(storage) {
  try {
    const o=JSON.parse(storage.getItem(PREFS)||'{}');
    if(!plain(o)) return {...DEFAULTS};
    return {...DEFAULTS,...o,theme:['light','dark','system'].includes(o.theme)?o.theme:'system',
      audioEngine:['auto','browser','device'].includes(o.audioEngine)?o.audioEngine:'auto',
      themes:Array.isArray(o.themes)?unique(o.themes.filter(x=>typeof x==='string'&&x.trim())):THEMES,
      rate:Math.min(1.5,Math.max(.6,Number(o.rate)||1)),repeat:[1,2,3,4,5].includes(o.repeat)?o.repeat:1,
      gap:[0,1,2,3,5,10].includes(o.gap)?o.gap:1};
  } catch {return {...DEFAULTS};}
}
