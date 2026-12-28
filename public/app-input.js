
  // ═════════════════════════════════════════════════════════════
  // Hands-free call mode: keep listening until the user taps pause
  // ═════════════════════════════════════════════════════════════
  let resumeTimer = 0;
  const MIC_SVG = '<svg class="mic-svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0V6ZM5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7"/></svg>';
  const PAUSE_SVG = '<svg class="mic-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4.5" height="14" rx="1.5" fill="currentColor"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.5" fill="currentColor"/></svg>';

  function isSpeakingNow() {
    return !!currentSource || playQueue.length > 0 || inFlight > 0 || browserSpeaking;
  }

  function setHandsFree(on) {
    handsFree = !!on;
    els.stage.classList.toggle('handsfree', handsFree);
    els.micBtn.innerHTML = handsFree ? PAUSE_SVG : MIC_SVG;
    els.micBtn.setAttribute('aria-label', handsFree ? 'Tap to pause listening' : 'Tap to start talking');
    els.micBtn.title = handsFree ? 'सुनना रोको' : 'माइक दबाकर बात शुरू करो';
    if (!handsFree) clearTimeout(resumeTimer);
  }

  function canListenNow() {
    return handsFree && !busy && !rec && !browserListening && !isSpeakingNow() && els.dealOverlay.hidden;
  }

  function scheduleResume(delay) {
    if (!handsFree) return;
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
      if (canListenNow()) beginListening();
    }, delay == null ? 380 : delay);
  }

  function beginListening() {
    if (busy || rec || browserListening || !els.dealOverlay.hidden) return;
    if (isSpeakingNow()) stopSpeech();
    els.toast.hidden = true;
    if (engine.stt) startRecording();
    else startBrowserSR();
  }

  function cancelListening() {
    clearTimeout(resumeTimer);
    if (rec) {
      const r = rec;
      rec = null;
      cleanupRec(r);
    }
    if (browserListening && recognition) {
      try { recognition.abort(); } catch {}
      browserListening = false;
    }
    els.stage.classList.remove('listening');
    if (!isSpeakingNow() && !busy) els.talkLabel.textContent = STATE_LABELS.idle;
  }

  // ═════════════════════════════════════════════════════════════
  // Voice input
  //   Primary: record WAV → Sarvam Saaras STT (handles Marwadi/Hindi speech)
  //   Fallback: browser SpeechRecognition (hi-IN)
  // ═════════════════════════════════════════════════════════════
  let rec = null; // active recording session

  function bytesToBase64(u8) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      binary += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function encodeWav(chunks, sampleRate) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const buffer = new ArrayBuffer(44 + total * 2);
    const view = new DataView(buffer);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + total * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, total * 2, true);
    let off = 44;
    for (const c of chunks) {
      for (let i = 0; i < c.length; i++) {
        let s = Math.max(-1, Math.min(1, c[i]));
        view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        off += 2;
      }
    }
    return new Uint8Array(buffer);
  }

  async function startRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('माइक नाइं मिल रहो। टाइप करके बोलो।');
      return;
    }
    stopSpeech();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
    } catch (err) {
      if (handsFree) setHandsFree(false);
      toast('माइक की इजाज़त नाइं मिली। ब्राउज़र में Allow दबाओ।');
      return;
    }
    let ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC({ sampleRate: 16000 });
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      if (handsFree) setHandsFree(false);
      toast('आवाज़ रिकॉर्ड नाइं हो पाई। टाइप करो।');
      return;
    }
    const source = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    source.connect(proc);
    proc.connect(mute);
    mute.connect(ctx.destination);

    const chunks = [];
    let hasSpeech = false;
    let quietMs = 0;
    let lastT = performance.now();
    const startedAt = performance.now();

    proc.onaudioprocess = (e) => {
      if (!rec) return;
      const d = e.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(d));
      let sum = 0;
      let n = 0;
      for (let i = 0; i < d.length; i += 2) { sum += d[i] * d[i]; n++; }
      const rms = Math.sqrt(sum / Math.max(1, n));
      const now = performance.now();
      const dt = now - lastT;
      lastT = now;
      if (rms > 0.016) { hasSpeech = true; quietMs = 0; }
      else if (hasSpeech) { quietMs += dt; }
      if ((hasSpeech && quietMs > 1150) || now - startedAt > 15000) stopRecording();
    };

    rec = { ctx, stream, source, proc, mute, chunks, rate: ctx.sampleRate, hasSpeech: () => hasSpeech };

    els.stage.classList.add('listening');
    els.talkLabel.textContent = STATE_LABELS.listening;
    els.userLine.hidden = false;
    els.userLine.textContent = 'सुन रहा हूँ… बोलो';
    els.lineText.textContent = '';
    els.lineText.classList.remove('thinking');
  }

  function cleanupRec(r) {
    try { r.proc.disconnect(); r.source.disconnect(); r.mute.disconnect(); } catch {}
    try { r.stream.getTracks().forEach((t) => t.stop()); } catch {}
    try { r.ctx.close(); } catch {}
  }

  function stopRecording() {
    if (!rec) return;
    const r = rec;
    rec = null;
    cleanupRec(r);
    els.stage.classList.remove('listening');
    const speech = r.hasSpeech();
    const total = r.chunks.reduce((n, c) => n + c.length, 0);
    if (!speech || total < r.rate * 0.25) {
      els.userLine.hidden = true;
      els.talkLabel.textContent = STATE_LABELS.idle;
      if (handsFree) { scheduleResume(120); return; }
      toast('कुछ सुनाई नाइं दियो। फेर माइक दबाकर बोलो।');
      return;
    }
    const wav = encodeWav(r.chunks, r.rate);
    transcribe(wav);
  }

  async function transcribe(wavBytes) {
    setPhase('thinking');
    els.lineText.classList.add('thinking');
    els.lineText.textContent = '';
    let text = '';
    try {
      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audio: bytesToBase64(wavBytes), format: 'wav' })
      });
      if (!res.ok) throw new Error('stt ' + res.status);
      const data = await res.json();
      text = String(data.text || '').trim();
    } catch (err) {
      console.warn('transcribe failed', err);
      els.lineText.classList.remove('thinking');
      els.userLine.hidden = true;
      setPhase('idle');
      if (handsFree) { scheduleResume(250); return; }
      toast('आवाज़ समझ नाइं आई। टाइप करो या फिर बोलो।');
      return;
    }
    if (!text) {
      els.lineText.classList.remove('thinking');
      els.userLine.hidden = true;
      setPhase('idle');
      if (handsFree) { scheduleResume(200); return; }
      toast('आवाज़ साफ नाइं आई। फेर बोलो।');
      return;
    }
    els.userLine.hidden = false;
    els.userLine.textContent = 'थे: ' + text;
    sendUserMessage(text);
  }

  // ── Browser SpeechRecognition fallback ──
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let recognition = null;
  let browserListening = false;

  function setupRecognition() {
    if (!SR) return;
    recognition = new SR();
    recognition.lang = 'hi-IN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;

    recognition.onstart = () => {
      browserListening = true;
      els.stage.classList.add('listening');
      els.talkLabel.textContent = STATE_LABELS.listening;
      els.userLine.hidden = false;
      els.userLine.textContent = 'सुन रहा हूँ… बोलो';
    };
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0] ? res[0].transcript : '';
        if (res.isFinal) {
          if (text.trim()) {
            els.userLine.textContent = 'थे: ' + text.trim();
            browserListening = false;
            els.stage.classList.remove('listening');
            if (!busy) sendUserMessage(text.trim());
            return;
          }
        } else {
          interim += text;
        }
      }
      if (interim) els.userLine.textContent = 'सुन रहा हूँ… ' + interim;
    };
    recognition.onerror = (event) => {
      browserListening = false;
      els.stage.classList.remove('listening');
      els.talkLabel.textContent = STATE_LABELS.idle;
      const err = event.error || '';
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        if (handsFree) setHandsFree(false);
        toast('माइक की इजाज़त नाइं मिली। ब्राउज़र में Allow दबाओ।');
      } else if (err === 'no-speech') {
        if (!handsFree) toast('आवाज़ नाइं आई। फिर माइक दबाकर बोलो।');
      } else if (err !== 'aborted' && !handsFree) {
        toast('आवाज़ पकड़ने में दिक्कत आई। फिर कोशिश करो या टाइप करो।');
      }
    };
    recognition.onend = () => {
      browserListening = false;
      els.stage.classList.remove('listening');
      if (handsFree) scheduleResume(250);
      else if (!busy) els.talkLabel.textContent = STATE_LABELS.idle;
    };
  }

  function startBrowserSR() {
    if (!recognition) {
      if (handsFree) setHandsFree(false);
      toast('इस ब्राउज़र में आवाज़ पहचान नाइं है। Chrome खोलो या टाइप करो।');
      return;
    }
    els.toast.hidden = true;
    try { recognition.start(); } catch { /* already running */ }
  }

  function onMicClick() {
    ensureAudioCtx();
    els.toast.hidden = true;
    if (handsFree) {
      // pause: stop the loop, the mic and any speech
      setHandsFree(false);
      cancelListening();
      stopSpeech();
      if (!busy) setPhase('idle');
      return;
    }
    setHandsFree(true);
    if (isSpeakingNow()) stopSpeech();
    if (busy) return; // a reply is still coming; listening starts when it ends
    beginListening();
  }
