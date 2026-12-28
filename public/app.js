  // ═════════════════════════════════════════════════════════════
  // Elements
  // ═════════════════════════════════════════════════════════════
  const $ = (id) => document.getElementById(id);
  const els = {
    stage: $('stage'),
    scenePills: $('scenePills'),
    goalChip: $('goalChip'),
    soundBtn: $('soundBtn'),
    chatBtn: $('chatBtn'),
    chatCount: $('chatCount'),
    resetBtn: $('resetBtn'),
    bunting: $('bunting'),
    goods: $('goods'),
    lineText: $('lineText'),
    userLine: $('userLine'),
    speakerName: $('speakerName'),
    micBtn: $('micBtn'),
    wave: $('wave'),
    talkLabel: $('talkLabel'),
    typeBtn: $('typeBtn'),
    muteQuick: $('muteQuick'),
    typeBar: $('typeBar'),
    typeInput: $('typeInput'),
    toast: $('toast'),
    dealOverlay: $('dealOverlay'),
    dealEmoji: $('dealEmoji'),
    dealTitle: $('dealTitle'),
    dealText: $('dealText'),
    dealAgain: $('dealAgain'),
    dealOther: $('dealOther'),
    drawer: $('drawer'),
    drawerList: $('drawerList'),
    drawerClose: $('drawerClose'),
    engineBadge: $('engineBadge')
  };

  // ═════════════════════════════════════════════════════════════
  // State
  // ═════════════════════════════════════════════════════════════
  let currentKey = 'sabzi';
  let messages = [];              // full transcript [{role, content}]
  let local = null;               // local bargaining engine state
  let busy = false;               // waiting for the reply
  let handsFree = false;          // keep listening until the user taps pause
  let speakOn = true;
  let engine = { ai: false, tts: false, stt: false, known: false };
  let abortCtrl = null;
  let sceneGen = 0;

  // ═════════════════════════════════════════════════════════════
  // UI helpers
  // ═════════════════════════════════════════════════════════════
  let toastTimer = 0;
  function toast(msg, ms = 3600) {
    els.toast.hidden = false;
    els.toast.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, ms);
  }

  const STATE_LABELS = {
    idle: 'माइक दबाओ — फिर लगातार सुनूंगा',
    listening: 'सुन रहा हूँ… बोलो (रोकने के लिए माइक दबाओ)',
    thinking: 'समझ रहा हूँ…',
    talking: 'बोल रहा हूँ…'
  };
  function setPhase(phase) {
    els.stage.classList.toggle('listening', phase === 'listening');
    els.stage.classList.toggle('thinking', phase === 'thinking');
    if (phase !== 'talking') els.stage.classList.toggle('talking', false);
    els.talkLabel.textContent = STATE_LABELS[phase] || STATE_LABELS.idle;
  }

  function buildBunting() {
    const colors = ['#f0b429', '#d9541e', '#fff5e0', '#1f7f5b', '#e8a317', '#c23b22'];
    els.bunting.innerHTML = '';
    for (let i = 0; i < 16; i++) {
      const s = document.createElement('span');
      s.style.setProperty('--flag', colors[i % colors.length]);
      els.bunting.appendChild(s);
    }
  }
