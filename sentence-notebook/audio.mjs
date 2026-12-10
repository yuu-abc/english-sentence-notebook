export function createAudio(onState, onProblem, env = window) {
  const synth = env.speechSynthesis;
  const available = Boolean(synth && env.SpeechSynthesisUtterance);
  let token=0, timer=0, watchdog=0, paused=false, phase='', lines=[], line=0, repetition=0, options, speech, message='';
  const state = () => onState({active:lines.length>0,paused,message,pauseAllowed:phase==='gap'||phase==='speak'&&Boolean(options?.nativePause)});
  const clear = () => {env.clearTimeout(timer);env.clearTimeout(watchdog);};
  const englishVoices = () => available ? Array.from(synth.getVoices()).filter(v=>/^en(?:[-_]|$)/i.test(v.lang)) : [];
  const stop = () => {++token;clear();lines=[];paused=false;phase='';speech=null;if(available)synth.cancel();state();};
  const error = msg => {stop();onProblem(msg);};
  const guard = id => {
    env.clearTimeout(watchdog);
    watchdog=env.setTimeout(()=>{if(id===token && phase==='speak' && !paused)error('音声の応答がありません。端末の英語音声を確認し、もう一度押してください。');},
      Math.max(12000,(lines[line]?.length||0)*230/options.rate));
  };
  const speak = id => {
    if(id!==token||paused)return;
    phase='speak';
    message='読み上げ '+(line+1)+' / '+lines.length+(options.repeat>1?' · '+(repetition+1)+'回目':'');
    state();
    const utterance = new env.SpeechSynthesisUtterance(lines[line]);
    speech=utterance;
    const voices=englishVoices();
    const chosen=voices.find(v=>v.voiceURI===options.voice)||voices.find(v=>v.default)||voices.find(v=>/^en[-_]US$/i.test(v.lang))||voices[0];
    if(chosen) utterance.voice=chosen;
    utterance.lang=chosen?.lang||'en-US';
    utterance.rate=options.rate;
    utterance.onend=()=>{
      if(id!==token || speech!==utterance)return;
      env.clearTimeout(watchdog);
      repetition++;
      if(repetition>=options.repeat){repetition=0;line++;}
      if(line>=lines.length){stop();return;}
      phase='gap';message='次の音声を待っています';state();
      if(!paused)timer=env.setTimeout(()=>speak(id),options.gap*1000);
    };
    utterance.onerror=e=>{
      if(id===token && speech===utterance)error(e.error==='not-allowed'
        ? 'ブラウザが読み上げを許可していません。再生ボタンをもう一度押してください。'
        : '英語の読み上げができません。端末の英語音声を確認するか、英文を表示して学習してください。');
    };
    try{synth.speak(utterance);guard(id);}catch{error('この環境では読み上げができません。');}
  };
  return {available,voices:englishVoices,listen(fn){synth?.addEventListener?.('voiceschanged',fn);},stop,
    play(values,prefs,repeat=prefs.repeat) {
      if(!available){onProblem('このブラウザでは読み上げが使えません。英文を表示して学習できます。');return;}
      const list=values.filter(v=>typeof v==='string'&&v.trim());
      if(!list.length){onProblem('読み上げる英文がありません。');return;}
      stop();lines=list;line=0;repetition=0;options={...prefs,repeat,nativePause:!!synth.pause&&!!synth.resume&&!/Android/i.test(env.navigator?.userAgent||'')};
      speak(token);
    },
    pause() {
      if(!lines.length) return;
      if(phase==='gap'){
        paused=!paused;
        if(paused)env.clearTimeout(timer);else{const id=token;timer=env.setTimeout(()=>speak(id),options.gap*1000);}
      } else if(phase==='speak'&&options.nativePause) {
        try { if(paused){paused=false;synth.resume();guard(token);}else{paused=true;synth.pause();env.clearTimeout(watchdog);} }
        catch {error('一時停止できない環境です。停止してから再生し直してください。');return;}
      }
      state();
    }};
}
