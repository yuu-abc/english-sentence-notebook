// An independent Web Audio route for devices whose Web Speech engine is silent.
// The verbatim eSpeak worker and voice data are same-origin PWA assets.
export function createOfflineVoice(env) {
  const Audio = env.AudioContext || env.webkitAudioContext;
  const available = Boolean(Audio && env.Worker);
  let context, worker, ready, resetWorker, activeSource, finishSource, sequence = 0, serial = 0;
  const requests = new Map();

  function unlock() {
    if (!available) return Promise.reject(new Error('Web Audio is unavailable'));
    try {
      if (!context || context.state === 'closed') context = new Audio();
      return context.state === 'running' ? Promise.resolve() : context.resume();
    } catch (e) { return Promise.reject(e); }
  }

  function engine() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      worker = new env.Worker(new URL('./vendor/espeak/espeakng.worker.js', import.meta.url));
      const timeout = env.setTimeout(() => resetWorker(new Error('Voice initialization timed out')), 18000);
      resetWorker = error => {
        env.clearTimeout(timeout);
        worker?.terminate();
        worker = null; ready = null;
        reject(error);
        for (const request of requests.values()) request.reject(error);
        requests.clear();
      };
      worker.onerror = () => resetWorker(new Error('Voice engine could not load'));
      worker.onmessage = ({data}) => {
        if (data === 'ready') {
          env.clearTimeout(timeout);
          worker.postMessage({method:'set_voice',args:['en-us']});
          resolve(worker);
          return;
        }
        const req = requests.get(data?.callback);
        if (!req) return;
        if (data.done) {
          requests.delete(data.callback);
          if (!req.length) { req.reject(new Error('No PCM returned')); return; }
          req.resolve(req);
        } else if (data.result?.[0] instanceof ArrayBuffer) {
          const block = new Float32Array(data.result[0]);
          if (block.length) { req.blocks.push(block); req.length += block.length / 2; }
        }
      };
    });
    const loading = ready;
    loading.catch(() => { if (ready === loading) ready = null; });
    return loading;
  }

  function render(w, text, rate) {
    const request = 'speech-'+ ++serial;
    return new Promise((resolve, reject) => {
      requests.set(request,{resolve,reject,blocks:[],length:0});
      try {
        w.postMessage({method:'set_rate',args:[Math.round(165 * rate)]});
        w.postMessage({method:'synthesize',args:[text],callback:request});
      } catch (error) { requests.delete(request); reject(error); }
    });
  }

  function stop() {
    sequence++;
    if (activeSource) {
      activeSource.onended = null;
      try { activeSource.stop(); } catch {}
      activeSource.disconnect(); activeSource = null;
      finishSource?.(); finishSource = null;
    }
  }

  function speak(text, rate, events) {
    stop();
    const id = sequence;
    const chunks = text.replace(/[\u0000-\u001f\u007f]+/gu,' ').trim().match(/.{1,350}(?:\s|$)|.{1,350}/gu) ?? [];
    (async () => {
      const [w] = await Promise.all([engine(), unlock()]);
      for (let i = 0; i < chunks.length; i++) {
        if (id !== sequence) return;
        const {blocks,length} = await render(w, chunks[i], rate);
        if (id !== sequence) return;
        // The worker duplicates each 22.05 kHz mono sample into two channels.
        const buffer = context.createBuffer(1, length, 22050);
        const samples = buffer.getChannelData(0);
        let offset = 0;
        for (const block of blocks) for (let j = 0; j < block.length; j += 2) samples[offset++] = block[j];
        const source = context.createBufferSource();
        source.buffer = buffer; source.connect(context.destination);
        activeSource = source;
        await new Promise((resolve,reject) => {
          finishSource = resolve;
          source.onended = () => {
            if (activeSource === source) {activeSource = null;finishSource = null;}
            source.disconnect(); resolve();
          };
          try { source.start(); events.start(buffer.duration); }
          catch (e) { reject(e); }
        });
      }
      if (id === sequence) events.end();
    })().catch(() => { if (id === sequence) events.error(); });
  }

  return {available,unlock,speak,stop,reset(){stop();resetWorker?.(new Error('Offline voice reset'));},
    pause(p){return p ? context.suspend() : unlock();}};
}
