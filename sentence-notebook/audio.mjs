import {createOfflineVoice} from './offline-voice.mjs';

export function createAudio(onState, onProblem, env = window) {
  const synth = env.speechSynthesis;
  const native = Boolean(synth && env.SpeechSynthesisUtterance);
  const local = createOfflineVoice(env);
  const android = /Android/i.test(env.navigator?.userAgent || '');
  const available = native || local.available;
  let token=0, timer=0, watchdog=0, paused=false, phase='', engine='', lines=[], line=0, repetition=0, options, speech, message='';
  const state = () => onState({active:lines.length>0,paused,message,
    pauseAllowed:phase==='gap'||phase==='speak'&&(engine==='browser'||Boolean(options?.nativePause))});
  const clear = () => {env.clearTimeout(timer);env.clearTimeout(watchdog);};
  const voices = () => {
    try { return native ? Array.from(synth.getVoices()).filter(v=>/^en(?:[-_]|$)/i.test(v.lang)) : []; }
    catch { return []; }
  };
  const stopNative = () => {
    if(!speech)return;
    speech=null;
    synth.cancel();
  };
  const stop = () => {++token;clear();lines=[];paused=false;phase='';engine='';stopNative();local.stop();state();};
  const fatal = msg => {stop();onProblem(msg);};
  function guard(id,failure,ms) {
    env.clearTimeout(watchdog);
    watchdog=env.setTimeout(()=>{if(id===token&&!paused)failure();},ms);
  }
  function progressLabel() {
    return (engine==='browser'?'ブラウザ内の英語音声':'端末の英語音声')+' · '+(line+1)+' / '+lines.length+(options.repeat>1?' · '+(repetition+1)+'回目':'');
  }
  function next(id) {
    if(id!==token)return;
    env.clearTimeout(watchdog);
    repetition++;
    if(repetition>=options.repeat){repetition=0;line++;}
    if(line>=lines.length){stop();return;}
    phase='gap';message='次の音声を待っています';state();
    if(!paused)timer=env.setTimeout(()=>playLine(id),options.gap*1000);
  }
  const currentLength = () => Math.max(12000,(lines[line]?.length||0)*230/options.rate);
  function playLine(id) {
    if(id!==token||paused)return;
    let attempted=[];
    const startEngine=kind=>{
      if(id!==token||paused)return;
      attempted.push(kind);engine=kind;phase='starting';
      message=kind==='browser'?'ブラウザ内の英語音声を準備しています…':'端末の英語音声を準備しています…';state();
      const live=()=>id===token&&engine===kind;
      const failure=()=>{
        if(!live())return;
        env.clearTimeout(watchdog);
        if(kind==='browser')local.stop();else stopNative();
        const other=kind==='browser'?'device':'browser';
        if(options.engine==='auto'&&!attempted.includes(other)&&(other==='browser'?local.available:native)){
          options.selected=other;
          startEngine(other);return;
        }
        fatal(kind==='browser'
          ?'ブラウザ内の音声を再生できません。オンラインでアプリを開き直し、メディア音量を確認して再生してください。'
          :'端末の英語音声を再生できません。設定で「ブラウザ内の英語音声」をお試しください。');
      };
      if(kind==='browser'){
        if(!local.available){failure();return;}
        guard(id,failure,22000);
        local.speak(lines[line],options.rate,{
          start(duration){if(live()){phase='speak';message=progressLabel();state();guard(id,failure,Math.max(12000,Math.ceil(duration*1000)+6500));}},
          end(){if(live())next(id);},error:failure
        });
        return;
      }
      if(!native){failure();return;}
      const utterance = new env.SpeechSynthesisUtterance(lines[line]);
      speech=utterance;
      const availableVoices=voices();
      const chosen=availableVoices.find(v=>v.voiceURI===options.voice)||
        availableVoices.find(v=>v.localService&&/^en[-_]US$/i.test(v.lang))||
        availableVoices.find(v=>v.default)||availableVoices.find(v=>/^en[-_]US$/i.test(v.lang))||availableVoices[0];
      if(chosen)utterance.voice=chosen;
      utterance.lang=chosen?.lang||'en-US';
      utterance.rate=options.rate;utterance.volume=1;
      let started=false;
      utterance.onstart=()=>{
        if(!live()||speech!==utterance)return;
        started=true;phase='speak';message=progressLabel();state();
        guard(id,failure,currentLength());
      };
      utterance.onend=e=>{
        if(!live()||speech!==utterance)return;
        speech=null;
        if(e&&!started&&!(e.elapsedTime>0)){failure();return;}
        next(id);
      };
      utterance.onerror=()=>{if(live()&&speech===utterance)failure();};
      try{
        if(synth.paused && options.nativePause)synth.resume();
        // Do not cancel an empty native queue. The first speak stays in the
        // original button tap, and onstart is checked separately from onend.
        guard(id,failure,3000);synth.speak(utterance);
      }catch{failure();}
    };
    startEngine(options.selected);
  }
  return {available,android,deviceAvailable:native,browserAvailable:local.available,voices,
    listen(fn){synth?.addEventListener?.('voiceschanged',fn);},stop,
    play(values,prefs,repeat=prefs.repeat,engineOverride) {
      if(!available){onProblem('このブラウザでは読み上げが使えません。英文を表示して学習できます。');return;}
      const list=values.filter(v=>typeof v==='string'&&v.trim());
      if(!list.length){onProblem('読み上げる英文がありません。');return;}
      stop();
      const pref=engineOverride || prefs.audioEngine || 'auto';
      // Unlock Web Audio inside the tap, before loading any worker or data.
      if(local.available&&pref!=='device')local.unlock().catch(()=>{});
      const selected=pref==='auto'?(local.available&&(android||!native||!voices().length)?'browser':'device'):pref;
      lines=list;line=0;repetition=0;options={...prefs,repeat,engine:pref,selected,
        nativePause:!!synth?.pause&&!!synth?.resume&&!android};
      playLine(token);
    },
    pause() {
      if(!lines.length)return;
      if(phase==='gap'){
        paused=!paused;
        if(paused)env.clearTimeout(timer);else{const id=token;timer=env.setTimeout(()=>playLine(id),options.gap*1000);}
      }else if(phase==='speak'&&engine==='browser'){
        paused=!paused;
        const id=token;
        if(paused)env.clearTimeout(watchdog);
        local.pause(paused).then(()=>{
          if(id===token&&!paused)guard(id,()=>fatal('読み上げが止まりました。再生ボタンを押し直してください。'),currentLength());
        }).catch(()=>{if(id===token)fatal('音声を再開できませんでした。もう一度再生してください。');});
      }else if(phase==='speak'&&options.nativePause){
        try {
          if(paused){paused=false;synth.resume();guard(token,()=>fatal('読み上げが止まりました。再生ボタンを押し直してください。'),currentLength());}
          else{paused=true;synth.pause();env.clearTimeout(watchdog);}
        }catch{fatal('一時停止できない環境です。停止してから再生し直してください。');return;}
      }
      state();
    }};
}
