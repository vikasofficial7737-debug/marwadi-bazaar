
  // ═════════════════════════════════════════════════════════════
  // Local fallback bargaining engine (no AI key)
  // ═════════════════════════════════════════════════════════════
  const HI_NUM = {
    'पाँच': 5, 'दस': 10, 'पंद्रह': 15, 'बीस': 20, 'पच्चीस': 25, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'साठ': 60, 'सत्तर': 70,
    'अस्सी': 80, 'नब्बे': 90, 'सौ': 100, 'एक सौ': 100, 'दो सौ': 200, 'तीन सौ': 300,
    'ढाई सौ': 250, 'पाँच सौ': 500, 'पांच सौ': 500, 'छै सौ': 600, 'सात सौ': 700, 'आठ सौ': 800, 'नौ सौ': 900,
    'हजार': 1000, 'एक हजार': 1000, 'हज़ार': 1000, 'डेढ़ हजार': 1500, 'दो हजार': 2000, 'ढाई हजार': 2500,
    'ग्यारह सौ': 1100, 'बारह सौ': 1200, 'तेरह सौ': 1300, 'चौदह सौ': 1400, 'पंद्रह सौ': 1500, 'सोलह सौ': 1600,
    'सत्रह सौ': 1700, 'अठारह सौ': 1800, 'उन्नीस सौ': 1900, 'बीस सौ': 2000, 'बाईस सौ': 2200, 'पच्चीस सौ': 2500
  };

  function extractOffer(text, st) {
    const found = [];
    const digitRe = /\d[\d,]*/g;
    let m;
    while ((m = digitRe.exec(text))) {
      const n = parseInt(m[0].replace(/,/g, ''), 10);
      if (!isNaN(n)) found.push(n);
    }
    for (const [w, n] of Object.entries(HI_NUM)) {
      if (text.includes(w)) found.push(n);
    }
    const sau = text.match(/(\d+)\s*सौ/);
    if (sau) found.push(parseInt(sau[1], 10) * 100);
    const minOffer = Math.max(5, Math.round(st.floor * 0.45));
    const offers = found.filter((n) => n >= minOffer);
    if (!offers.length) return null;
    return Math.max(...offers);
  }

  function localReply(scKey, rawText) {
    const st = local;
    const T = LOCAL_TALK[scKey];
    const items = LOCAL_ITEMS[scKey];
    const text = rawText.trim();
    const low = text.toLowerCase();

    const fill = (tpl, price) => String(tpl)
      .replace(/\{item\}/g, st.item)
      .replace(/\{unit\}/g, st.unit)
      .replace(/\{ask\}/g, st.ask)
      .replace(/\{floor\}/g, st.floor)
      .replace(/\{price\}/g, price != null ? price : st.ask)
      .replace(/\{addr\}/g, T.addr)
      .replace(/\{keeper\}/g, T.keeper);

    const say = (key, price) => {
      const arr = T[key] || T.default;
      const n = st.turn[key] || 0;
      let i = n % arr.length;
      let line = fill(arr[i], price);
      if (arr.length > 1 && line === st.lastText) {
        i = (i + 1) % arr.length;
        line = fill(arr[i], price);
      }
      st.turn[key] = n + 1;
      st.lastText = line;
      return line;
    };
    const reply = (key) => ({ text: say(key), done: false, item: st.item, unit: st.unit });

    if (st.closed) return { text: say('bye'), done: true, price: st.dealPrice, item: st.item, unit: st.unit };

    // The customer may talk about ANY item in this shop, not only the opening one.
    const hits = findItemIdx(text, items);
    let switched = false;
    if (hits.length) {
      const other = hits.find((i) => i !== st.itemIdx);
      const idx = other != null ? other : hits[0];
      if (idx !== st.itemIdx) {
        setLocalItem(st, items, idx);
        switched = true;
      }
    }

    // Customer wants to leave
    if (/छोड़ो|छोडो|रहने दो|रहने भी दो|नाइं लेना|नहीं लेना|ना लेना|जा रहा|जा रहो|जाने दो|bye|अलविदा|बाद में|ना भाई|छोड़ दो/i.test(low)) {
      if (extractOffer(text, st) == null) {
        st.ask = st.floor;
        return reply('walkaway');
      }
    }

    const offer = extractOffer(text, st);
    if (offer != null) {
      if (offer >= st.ask) {
        st.closed = true;
        st.dealPrice = st.ask;
        return { text: say('accept', st.ask), done: true, price: st.ask, item: st.item, unit: st.unit };
      }
      if (offer >= st.floor) {
        st.closed = true;
        st.dealPrice = offer;
        return { text: say('accept', offer), done: true, price: offer, item: st.item, unit: st.unit };
      }
      if (offer >= st.floor - st.step * 1.5) {
        st.ask = Math.min(st.ask, Math.max(st.floor, offer + st.step));
        return reply('counter');
      }
      return reply('scold');
    }

    const wantsBargain = /महंग|मंहग|ज्यादा|जादा|कम करो|कम कर|घटा|सस्ता|सस्तो|कम हो|kam kar|mehnga|mehngi|costly|zyada|ऊंचो|बहुत लेवो|थोड़ो कम|थोड़ा कम/i.test(low);

    // Customer named another item → quote that item fresh (unless they also bargain)
    if (switched && !wantsBargain) return reply('quote');

    if (/कित्तो|कित्ते|कितने|कितनी|कितना|भाव|दाम|रेट|price|rate|किमत|कांई लेवो|कांई चाहिए|how much|क्या रेट|क्या भाव/i.test(low)) {
      return reply('quote');
    }
    if (/कहाँ से|कहां से|कहाँ का|कहां का|कहा से|कठै से|कठे से|from where|where.*(from|se)/i.test(low)) {
      return reply('where');
    }
    if (/नाम|कौन हो|कौन है|who are you|your name/i.test(low)) {
      return reply('name');
    }
    if (/कैसे हो|कैसो है|क्या हाल|हाल चाल|how are you|kaise ho/i.test(low)) {
      return reply('hello');
    }
    if (wantsBargain) {
      st.ask = Math.max(st.floor, st.ask - st.step);
      return reply('counter');
    }
    if (/बढ़िया|बढियो|ताजा|ताज़ा|ताज़ो|फ्रेश|अच्छा|अच्छो|क्वालिटी|quality|badhiya|पक्का|पक्को|मजबूत|ठोस|साफ|fresh|good/i.test(low)) {
      return reply('praise');
    }
    if (/धन्यवाद|शुक्रिया|thanks|thank/i.test(low)) {
      return reply('bye');
    }
    if (/राम-राम|राम राम|नमस|नमस्ते|नमस्कार|हैलो|hello|जय राम|जय श्री|सलाम|^hi\b/i.test(low)) {
      return reply('hello');
    }
    if (/ठीक है|ठीक|ले लूं|ले लूँ|ले लिया|ले लेना|दे दो|देवो|ले लो|पैक|chalo|theek|ok|मंजूर|पक्का करो|final|चालू|चलो/i.test(low)) {
      st.closed = true;
      st.dealPrice = st.ask;
      return { text: say('accept', st.ask), done: true, price: st.ask, item: st.item, unit: st.unit };
    }
    if (/देखो|दिखाओ|है क्या|मिलेगा|available|stock|है के नाइं|किलो|दे दूं|देदो/i.test(low)) {
      return reply('quote');
    }
    return reply('default');
  }

  // ═════════════════════════════════════════════════════════════
  // Transcript drawer
  // ═════════════════════════════════════════════════════════════
  function appendDrawer(role, text) {
    const div = document.createElement('div');
    div.className = 'd-msg ' + (role === 'user' ? 'user' : 'shop');
    div.textContent = text;
    els.drawerList.appendChild(div);
    els.drawerList.scrollTop = els.drawerList.scrollHeight;
  }
  function updateChatCount() {
    const n = messages.length;
    els.chatCount.hidden = n === 0;
    els.chatCount.textContent = n > 99 ? '99+' : String(n);
  }
  function pushMessage(role, text) {
    messages.push({ role, content: text });
    if (messages.length > 30) messages = messages.slice(-30);
    appendDrawer(role, text);
    updateChatCount();
  }

  // ═════════════════════════════════════════════════════════════
  // Deal overlay
  // ═════════════════════════════════════════════════════════════
  function showDeal(detail) {
    const sc = SCENARIOS[currentKey];
    els.dealTitle.textContent = 'सौदा पक्को!';
    if (detail && detail.price != null) {
      els.dealText.textContent = '₹' + detail.price + ' में ' + (detail.item || sc.item) + ' मिल गयो। बढ़िया भाव-ताव कर्यो थे!';
    } else {
      els.dealText.textContent = 'बढ़िया भाव-ताव! ' + sc.keeper + ' मान गया।';
    }
    els.dealOverlay.hidden = false;
  }

  // ═════════════════════════════════════════════════════════════
  // Sending messages and streamed replies
  // ═════════════════════════════════════════════════════════════
  async function sendUserMessage(text) {
    const clean = text.trim();
    if (!clean || busy) return;
    busy = true;
    stopSpeech();
    els.toast.hidden = true;
    els.userLine.hidden = false;
    els.userLine.textContent = 'थे: ' + clean;
    pushMessage('user', clean);

    setPhase('thinking');
    els.lineText.textContent = '';
    els.lineText.classList.add('thinking');

    let replyText = '';
    let done = false;
    let dealPrice = null;
    let dealItem = null;
    let dealUnit = null;
    let usedAI = false;
    const gen = sceneGen;

    try {
      if (engine.ai) {
        const result = await callAI();
        if (result.mode === 'local') {
          engine.ai = false;
          updateBadge();
        } else if (result.mode === 'ai') {
          usedAI = true;
          const out = await readStream(result.stream, gen);
          replyText = out.text;
          done = out.done;
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        els.lineText.classList.remove('thinking');
        busy = false;
        setPhase('idle');
        return;
      }
      console.warn('AI call failed, using local replies:', err);
      usedAI = false;
      els.lineText.classList.add('thinking');
      els.lineText.textContent = '';
    }

    if (gen !== sceneGen) return; // scene changed while waiting

    if (!usedAI) {
      await new Promise((r) => setTimeout(r, 380));
      if (gen !== sceneGen) return;
      const rep = localReply(currentKey, clean);
      replyText = rep.text;
      done = rep.done;
      dealPrice = rep.price != null ? rep.price : null;
      dealItem = rep.item || null;
      dealUnit = rep.unit || null;
      els.lineText.classList.remove('thinking');
      els.lineText.textContent = replyText;
      enqueueSpeech(replyText);
    }

    if (replyText) pushMessage('assistant', replyText);

    busy = false;
    els.stage.classList.remove('thinking');
    els.lineText.classList.remove('thinking');
    if (!done) {
      if (currentSource || playQueue.length || inFlight > 0 || browserSpeaking) {
        els.talkLabel.textContent = STATE_LABELS.talking;
      } else {
        els.talkLabel.textContent = STATE_LABELS.idle;
      }
    }
    if (done) {
      setHandsFree(false);
      cancelListening();
      setTimeout(() => {
        if (gen === sceneGen) showDeal(dealPrice != null ? { price: dealPrice, item: dealItem, unit: dealUnit } : null);
      }, 650);
    } else if (handsFree) {
      scheduleResume(500);
    }
  }

  async function callAI() {
    abortCtrl = new AbortController();
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenarioId: currentKey, messages }),
      signal: abortCtrl.signal
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const data = await res.json();
      if (data.mode === 'local') return { mode: 'local' };
      return { mode: 'local' };
    }
    return { mode: 'ai', stream: res };
  }

  async function readStream(res, gen) {
    const bubble = els.lineText;
    bubble.classList.remove('thinking');
    bubble.textContent = '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let full = '';
    let spokenUpto = 0;
    let done = false;

    while (true) {
      const { value, done: streamDone } = await reader.read();
      if (streamDone) break;
      if (gen !== sceneGen) { try { reader.cancel(); } catch {} break; }
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        let obj;
        try { obj = JSON.parse(payload); } catch { continue; }
        if (obj.error) throw new Error(obj.error);
        if (obj.done) done = true;
        if (obj.delta) {
          full += obj.delta;
          bubble.textContent = cleanForSpeech(full);
          // speak finished sentences at once, so voice starts before the stream ends
          const slice = full.slice(spokenUpto);
          const re = /[^।?!.\n]+[।?!.\n]+/g;
          let m;
          let lastEnd = 0;
          while ((m = re.exec(slice))) {
            enqueueSpeech(m[0]);
            lastEnd = re.lastIndex;
          }
          spokenUpto += lastEnd;
        }
      }
    }

    const rest = full.slice(spokenUpto).trim();
    if (rest) enqueueSpeech(rest);
    const finalText = cleanForSpeech(full);
    if (!finalText) throw new Error('empty reply');
    bubble.textContent = finalText;
    return { text: finalText, done };
  }

  // ═════════════════════════════════════════════════════════════
  // Scenes
  // ═════════════════════════════════════════════════════════════
  function renderPills() {
    els.scenePills.innerHTML = '';
    SCENE_KEYS.forEach((key) => {
      const sc = SCENARIOS[key];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pill' + (key === currentKey ? ' active' : '');
      b.dataset.key = key;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', key === currentKey ? 'true' : 'false');
      b.innerHTML = `<span class="pill-emoji" aria-hidden="true">${sc.emoji}</span><span>${sc.name}</span><span class="pill-en">${sc.en}</span>`;
      b.addEventListener('click', () => selectScenario(key, true));
      els.scenePills.appendChild(b);
    });
  }

  function selectScenario(key, userAction) {
    sceneGen++;
    if (abortCtrl) { try { abortCtrl.abort(); } catch {} }
    setHandsFree(false);
    cancelListening();
    stopSpeech();

    currentKey = key;
    const sc = SCENARIOS[key];

    els.stage.classList.remove('sc-sabzi', 'sc-kapda', 'sc-bartan');
    els.stage.classList.add('sc-' + key);
    els.stage.classList.remove('listening', 'thinking', 'talking', 'tts-browser');
    els.dealOverlay.hidden = true;
    els.toast.hidden = true;
    els.typeBar.hidden = true;
    els.userLine.hidden = true;

    renderPills();
    els.speakerName.textContent = sc.keeper;
    els.goalChip.textContent = '🎯 ' + sc.goal;
    els.goods.innerHTML = sc.goods.map((g) => `<span>${g}</span>`).join('');
    setPhase('idle');

    // reset state & transcript
    messages = [];
    els.drawerList.innerHTML = '';
    updateChatCount();
    local = { itemIdx: 0, item: sc.item, unit: sc.unit, ask: sc.ask, floor: sc.floor, step: sc.step, turn: {}, lastText: '', closed: false, dealPrice: null };
    setLocalItem(local, LOCAL_ITEMS[key], 0);
    busy = false;

    els.lineText.classList.remove('thinking');
    els.lineText.textContent = sc.open;
    pushMessage('assistant', sc.open);
    if (userAction) enqueueSpeech(sc.open);
  }

  // ═════════════════════════════════════════════════════════════
  // Status
  // ═════════════════════════════════════════════════════════════
  function updateBadge() {
    const b = els.engineBadge;
    if (!engine.known) {
      b.className = 'badge badge-wait';
      b.textContent = 'जाँच हो रही है…';
    } else if (engine.ai && engine.tts) {
      b.className = 'badge badge-ai';
      b.textContent = '● AI + प्रो आवाज़';
      b.title = 'Live AI answers and natural studio voice are on.';
    } else if (engine.ai) {
      b.className = 'badge badge-ai';
      b.textContent = '● AI से जवाब';
      b.title = 'Live AI answers are on. Voice uses the browser voice.';
    } else {
      b.className = 'badge badge-local';
      b.textContent = '● प्रैक्टिस मोड';
      b.title = 'No AI key is set, so built-in Marwadi replies are used.';
    }
  }

  async function checkStatus() {
    try {
      const res = await fetch('/api/status', { cache: 'no-store' });
      const data = await res.json();
      engine = { ai: !!data.ai, tts: !!data.tts, stt: !!data.stt, known: true };
    } catch {
      engine = { ai: false, tts: false, stt: false, known: true };
    }
    updateBadge();
  }

  // ═════════════════════════════════════════════════════════════
  // Events
  // ═════════════════════════════════════════════════════════════
  // unlock audio on the first tap anywhere (browsers need a gesture before playing sound)
  document.addEventListener('pointerdown', () => ensureAudioCtx(), { passive: true });
  els.micBtn.addEventListener('click', onMicClick);
  els.muteQuick.addEventListener('click', () => {
    stopSpeech();
    if (!busy && !rec) {
      setPhase('idle');
      if (handsFree) scheduleResume(300);
    }
  });
  els.typeBtn.addEventListener('click', () => {
    els.typeBar.hidden = !els.typeBar.hidden;
    if (!els.typeBar.hidden) els.typeInput.focus();
  });
  els.typeBar.addEventListener('submit', (e) => {
    e.preventDefault();
    ensureAudioCtx();
    const v = els.typeInput.value.trim();
    if (!v || busy) return;
    els.typeInput.value = '';
    els.typeBar.hidden = true;
    els.userLine.hidden = false;
    els.userLine.textContent = 'थे: ' + v;
    sendUserMessage(v);
  });
  els.soundBtn.addEventListener('click', () => {
    speakOn = !speakOn;
    els.soundBtn.setAttribute('aria-pressed', String(speakOn));
    els.soundBtn.title = speakOn ? 'Shopkeeper voice on' : 'Shopkeeper voice off';
    if (!speakOn) stopSpeech();
  });
  els.chatBtn.addEventListener('click', () => {
    els.drawer.hidden = !els.drawer.hidden;
  });
  els.drawerClose.addEventListener('click', () => { els.drawer.hidden = true; });
  els.resetBtn.addEventListener('click', () => selectScenario(currentKey, true));
  els.dealAgain.addEventListener('click', () => selectScenario(currentKey, true));
  els.dealOther.addEventListener('click', () => {
    const i = SCENE_KEYS.indexOf(currentKey);
    selectScenario(SCENE_KEYS[(i + 1) % SCENE_KEYS.length], true);
  });

  // ═════════════════════════════════════════════════════════════
  // Start
  // ═════════════════════════════════════════════════════════════
  buildBunting();
  setupRecognition();
  selectScenario('sabzi', false);
  checkStatus();
