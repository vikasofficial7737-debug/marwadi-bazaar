
  // ═════════════════════════════════════════════════════════════
  // Voice output — Sarvam TTS through the worker, browser voice fallback
  // ═════════════════════════════════════════════════════════════
  let audioCtx = null;
  let analyser = null;
  let bassFilter = null;
  let meterRaf = 0;
  let currentSource = null;
  let playQueue = [];
  let synthChain = Promise.resolve();
  let inFlight = 0;
  let speechGen = 0;

  // Browser TTS fallback state
  let browserQueue = [];
  let browserSpeaking = false;
  let voices = [];
  function loadVoices() {
    try { voices = window.speechSynthesis ? window.speechSynthesis.getVoices() || [] : []; } catch { voices = []; }
  }
  if ('speechSynthesis' in window) {
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }
  function pickVoice() {
    const female = /female|swara|kalpana|heera|aditi|ananya|kajal|neerja|shruti|priya|ishita/i;
    const hi = voices.filter((v) => /^hi/i.test(v.lang || ''));
    return (
      hi.find((v) => /hemant|madhur|rishi|ravi|male/i.test(v.name) && !female.test(v.name)) ||
      hi.find((v) => !female.test(v.name)) ||
      hi[0] ||
      voices.find((v) => /en[-_]IN/i.test(v.lang) && /ravi|rishi|hemant|male/i.test(v.name) && !female.test(v.name)) ||
      null
    );
  }

  function ensureAudioCtx() {
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.55;
        analyser.connect(audioCtx.destination);
        // chesty low end lift, so the voice sounds older and heavier
        bassFilter = audioCtx.createBiquadFilter();
        bassFilter.type = 'lowshelf';
        bassFilter.frequency.value = 180;
        bassFilter.gain.value = 6;
        bassFilter.connect(analyser);
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch { /* audio not available */ }
    return audioCtx;
  }

  function startMeter() {
    if (meterRaf || !analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const loop = () => {
      if (!analyser) return;
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      const level = Math.min(1, rms * 4.4);
      els.stage.style.setProperty('--talk', (0.12 + level * 0.88).toFixed(2));
      meterRaf = requestAnimationFrame(loop);
    };
    meterRaf = requestAnimationFrame(loop);
  }
  function stopMeter() {
    if (meterRaf) { cancelAnimationFrame(meterRaf); meterRaf = 0; }
    els.stage.style.setProperty('--talk', '0.3');
  }

  function cleanForSpeech(text) {
    return String(text)
      .replace(/\|\|DEAL\|\|/g, '')
      .replace(/[*_#`~>]/g, '')
      .replace(/\(.*?\)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function splitSentences(text) {
    const out = [];
    const re = /[^।?!.\n]+[।?!.\n]+|[^।?!.\n]+$/g;
    let m;
    while ((m = re.exec(text))) {
      const s = m[0].trim();
      if (s.replace(/[।?!.\s]/g, '')) out.push(s);
    }
    return out;
  }

  function updateTalking() {
    const active = !!currentSource || playQueue.length > 0 || inFlight > 0 || browserSpeaking;
    if (active) {
      els.stage.classList.remove('thinking');
      els.stage.classList.add('talking');
      if (!els.stage.classList.contains('tts-browser')) els.stage.style.removeProperty('--talk');
      els.talkLabel.textContent = STATE_LABELS.talking;
    } else if (!els.stage.classList.contains('listening') && !busy && !els.stage.classList.contains('thinking')) {
      els.stage.classList.remove('talking');
      els.stage.classList.remove('tts-browser');
      els.talkLabel.textContent = STATE_LABELS.idle;
      if (handsFree) scheduleResume(420);
    }
  }

  function enqueueSpeech(text) {
    if (!speakOn) return;
    splitSentences(cleanForSpeech(text)).forEach((part) => {
      if (engine.tts) synthesize(part);
      else browserEnqueue(part);
    });
  }

  function synthesize(part) {
    const gen = speechGen;
    inFlight++;
    updateTalking();
    synthChain = synthChain.then(async () => {
      if (gen !== speechGen) return;
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: part, scenarioId: currentKey })
        });
        if (!res.ok) throw new Error('tts ' + res.status);
        const data = await res.json();
        if (!data.audio) throw new Error('no audio');
        if (gen !== speechGen) return;
        const bin = atob(data.audio);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const ctx = ensureAudioCtx();
        if (!ctx) throw new Error('no audio context');
        const audioBuf = await ctx.decodeAudioData(bytes.buffer);
        if (gen !== speechGen) return;
        playQueue.push(audioBuf);
        pumpAudio();
      } catch (err) {
        if (gen === speechGen) {
          console.warn('Pro voice failed, using browser voice:', err);
          browserEnqueue(part);
        }
      } finally {
        if (gen === speechGen) {
          inFlight = Math.max(0, inFlight - 1);
          updateTalking();
        }
      }
    }).catch(() => {});
  }

  function pumpAudio() {
    if (currentSource || !playQueue.length) { updateTalking(); return; }
    const ctx = ensureAudioCtx();
    if (!ctx || !analyser) { playQueue = []; updateTalking(); return; }
    const buf = playQueue.shift();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(bassFilter || analyser);
    currentSource = src;
    els.stage.classList.add('talking');
    startMeter();
    src.onended = () => {
      if (currentSource === src) {
        currentSource = null;
        stopMeter();
        pumpAudio();
        updateTalking();
      }
    };
    try { src.start(); } catch { currentSource = null; stopMeter(); updateTalking(); }
  }

  function browserEnqueue(text) {
    if (!speakOn) return;
    browserQueue.push(text);
    pumpBrowser();
  }
  function pumpBrowser() {
    if (browserSpeaking || !browserQueue.length) { updateTalking(); return; }
    if (!('speechSynthesis' in window)) { browserQueue = []; updateTalking(); return; }
    const text = browserQueue.shift();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'hi-IN';
    u.rate = 0.84;
    u.pitch = 0.42; // deep, heavy, old-man style browser voice
    const v = pickVoice();
    if (v) u.voice = v;
    u.onstart = () => {
      browserSpeaking = true;
      els.stage.classList.add('tts-browser');
      updateTalking();
    };
    const done = () => {
      browserSpeaking = false;
      pumpBrowser();
      updateTalking();
    };
    u.onend = done;
    u.onerror = done;
    try { window.speechSynthesis.speak(u); } catch { done(); }
  }

  function stopSpeech() {
    speechGen++;
    inFlight = 0;
    playQueue = [];
    browserQueue = [];
    browserSpeaking = false;
    if (currentSource) {
      try { currentSource.onended = null; currentSource.stop(); } catch {}
      currentSource = null;
    }
    try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch {}
    stopMeter();
    els.stage.classList.remove('talking', 'tts-browser');
    els.stage.style.removeProperty('--talk');
    if (!els.stage.classList.contains('listening') && !busy && !els.stage.classList.contains('thinking')) {
      els.talkLabel.textContent = STATE_LABELS.idle;
    }
  }
