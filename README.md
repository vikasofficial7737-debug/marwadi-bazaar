# मारवाड़ी बाज़ार — Marwadi Bazaar

A voice-first Marwadi (Rajasthani) bargaining simulator for the web.
Pick a market scene, tap the mic and talk — a live shopkeeper character answers
out loud in Marwadi with a deep male Indian voice, while his mouth moves in sync
with the audio. No chat screen on the main view: it is a call, not a chatbox.
A transcript drawer is there if you want to read what was said.

Built for a hackathon / Google Developer Fest style demo.

## Demo

Three scenes, each with its own shopkeeper, goal, price band and hidden lowest price:

| Scene | Shopkeeper | You bargain for | Starts at | Floor price |
|---|---|---|---|---|
| 🍅 सब्ज़ी मंडी / Sabzi Mandi | रामलाल जी | Tomatoes (per kg) | ₹40 | ₹28 |
| 🥻 कपड़ा घर / Kapda Ghar | शांतिलाल सेठ | Wedding saree | ₹2500 | ₹1600 |
| 🍽️ बर्तन दुकान / Bartan Dukan | मोहनलाल जी | Steel thali set | ₹1800 | ₹1200 |

When the deal is settled, a "सौदा पक्को!" card shows up with the price.

## What it does

- **फड़ चित्र (Phad painting) call UI**: red and yellow hand-painted double frame,
  cream paper, thick ink outlines, Kalam script. A jharokha arch with the animated
  shopkeeper, a stall counter with goods, a black goal banner, a paper speech card and
  a bold red mic button. Chat is an optional side drawer ("बातचीत").
- **Hands-free call**: tap the mic once and the shopkeeper keeps the call going — he
  listens, answers out loud, then starts listening again by himself until you tap the
  pause button (or the deal is done).
- **Talking character synced to real audio**: his mouth is driven by the actual audio
  volume (Web Audio AnalyserNode), so it opens and closes with the voice, while his
  head nods, brows move and voice arcs pulse. He tilts while listening, looks up while
  thinking, and blinks and sways when idle. Turban and kurta change per scene.
- **Marwadi voice**: Sarvam AI Bulbul v3 neural TTS in an old, heavy male voice:
  `pitch` at −0.5 (deepest allowed), slow `pace` ≈ 0.85, extra `loudness`, plus a
  low-shelf bass lift in the browser. `ratan` for the vegetable seller, `ashutosh` for
  the cloth merchant, `vijay` for the utensil seller. The browser fallback voice also
  uses a low pitch and slow rate.
- **Better Marwadi listening**: records your voice as WAV in the browser and sends it
  to Sarvam AI Saaras v4 speech-to-text (`hi-IN`, transcribe mode) — far better on
  Marwadi/Hindi speech than the browser's Hindi recogniser. Auto-stops when you pause.
  If Sarvam is not configured, it falls back to the browser SpeechRecognition API.
- **Fast replies**: the AI answer streams token by token; each finished sentence is
  sent to TTS at once, so the voice starts before the full reply is written.
- **No key needed to demo**: without keys the app runs in practice mode with built-in
  Marwadi replies and the browser's Hindi voice. The practice engine knows every item
  each shop sells (18 vegetables, 8 cloth items, 8 utensils) with its own price band,
  answers questions about freshness, origin and names, and changes its wording so it
  does not repeat the same line.
- **Keys stay private**: all keys are Worker secrets; the browser only talks to our
  own Worker endpoints, which check the request origin.

## Architecture

```
Browser (public/)
  index.html  · call stage, animated shopkeeper SVG, pills, drawer
  styles.css  · scene art, talking/listening animations, responsive call UI
  app-data.js + app.js + app-audio.js + app-input.js + app-engine.js
              · scenes, mic recorder → WAV, audio playback + mouth meter, SSE client,
                local bargaining fallback
      │  POST /api/transcribe  (JSON base64 WAV)   → Sarvam Saaras v4 → { text }
      │  POST /api/chat        (JSON history)      → BytePlus ModelArk  → SSE text stream
      │  POST /api/tts         (JSON sentence)     → Sarvam Bulbul      → { audio: base64 WAV }
      │  GET  /api/status                          → { ai, tts, stt }
      ▼
Cloudflare Worker (worker.js)
  · adds the per-scene system prompt and the hidden ||DEAL|| marker (stripped while
    streaming, turned into a { done: true } SSE event)
  · serves ./public as static assets
```

## Run locally

Requirements: Node.js 20+.

```bash
npm install
npm run dev        # wrangler dev on http://localhost:8787
```

Open `http://localhost:8787` in **Chrome** (best audio + mic support).
The app works immediately in practice mode (browser voice + built-in replies).

### Turn on the full experience

Create `.dev.vars` next to `wrangler.jsonc`:

```
# AI shopkeeper answers — BytePlus ModelArk (OpenAI-compatible)
ARK_API_KEY=your_byteplus_key
# optional: ARK_BASE_URL, ARK_MODEL (default dola-seed-2-1-turbo-260628)

# Marwadi voice + Marwadi listening — Sarvam AI (one key for both)
SARVAM_API_KEY=your_sarvam_key
# optional voice tuning:
# SARVAM_TTS_MODEL=bulbul:v3         (or bulbul:v4-flash)
# SARVAM_TTS_SPEAKER=ratan           (deep male Hindi; overrides per-scene voices)
# SARVAM_TTS_PITCH=-0.5              (-0.5 to 0.5, lower = deeper)
# SARVAM_TTS_PACE=0.85               (0.5 to 2.0, lower = slower)
# SARVAM_TTS_LOUDNESS=1.2            (0.1 to 2.5)
# SARVAM_STT_MODEL=saaras:v4
# SARVAM_STT_LANG=hi-IN
# SARVAM_STT_MODE=transcribe
```

Restart `npm run dev`. The badge changes to "● AI + प्रो आवाज़".

- BytePlus: create an account, enable ModelArk in the `ap-southeast-1` region and get an
  API key.
- Sarvam AI: sign up at `dashboard.sarvam.ai`, create an API key (free starter credits
  are included; Bulbul TTS costs ₹20 per 10,000 characters, STT ₹0.49 per minute).

### Deploy on Cloudflare

```bash
npx wrangler login
npx wrangler secret put ARK_API_KEY
npx wrangler secret put SARVAM_API_KEY
npm run deploy
```

### Deploy with Freebuff Sites

The repo ships `freebuff-site.json`. Create a site, deploy, then add `ARK_API_KEY` and
`SARVAM_API_KEY` in the Sites panel (Sites → Secrets).

## Low-latency notes

- `/api/chat` streams: the Worker forwards deltas as they arrive; the client speaks each
  finished sentence immediately and requests its TTS in parallel with the rest of the
  stream. Sentence 1 audio can start while sentence 2 is still being generated.
- Speech is sent as soon as the recorder sees ~1.1 s of silence after speech (or tap the
  mic again to send right away).
- Expect roughly: recorder stop → STT ~0.6–1.2 s → first AI tokens ~0.3–1 s → first TTS
  audio ~0.3–0.6 s. "Milliseconds" is not realistic for cloud AI + neural voice, but
  streaming and sentence-level audio make it feel quick.
- `max_tokens` is kept at 160 so the shopkeeper stays short like real bazaar talk.

## Honest limits

- Marwadi is a dialect, not one of Sarvam's 11 TTS languages: the voice is a deep male
  Hindi voice reading Marwadi written in Devanagari. It sounds close and natural, not
  a native Marwadi speaker. Saaras STT is set to `hi-IN`; it understands Marwadi speech
  well but is not a dedicated Marwadi model. The live "थे: …" line shows the transcript.
- Speech recognition, mic capture and audio playback need Chrome/Edge on `https://` or
  `localhost`, and the first tap on the page to unlock audio.
- If any service fails (quota, network, bad key), the app falls back gracefully:
  practice mode replies, browser voice, or browser speech recognition.

## Project layout

```
public/index.html   call stage, animated shopkeeper, drawer, deal overlay
public/styles.css   scene themes, animations, responsive layout
public/app-data.js  scenes, items and talk templates
public/app.js       elements, state and UI helpers
public/app-audio.js voice output: TTS queue, mouth meter, browser-voice fallback
public/app-input.js hands-free loop, mic recorder → WAV, browser speech recognition
public/app-engine.js replies: local engine, streamed AI, deal overlay, events
worker.js           Worker: static + /api/chat, /api/transcribe, /api/tts, /api/status
wrangler.jsonc      Cloudflare config
freebuff-site.json  Freebuff Sites deploy manifest
package.json        dev/deploy scripts
```

## License

MIT
