import { getAudioCtx } from './audio.js';

// D Kurd / D minor pentatonic handpan tones (Hz)
var TONES = [
  146.83, // D3 ding
  220.00, // A3
  233.08, // Bb3
  261.63, // C4
  293.66, // D4
  329.63, // E4
  349.23, // F4
  440.00  // A4
];

var PHRASES = [
  [0, 3, 5, 4],
  [0, 2, 4, 7],
  [1, 4, 5, 3],
  [0, 4, 6, 5, 3],
  [2, 3, 5, 7, 4],
  [0, 1, 3, 4]
];

var playing = false;
var master = null;
var timer = null;
var volume = 0.42;
var unlocked = false;

function ensureGraph(ctx) {
  if (master) return;
  master = ctx.createGain();
  master.gain.value = 0;
  var dry = ctx.createGain();
  dry.gain.value = 0.78;
  var delayL = ctx.createDelay(1.2);
  var delayR = ctx.createDelay(1.2);
  delayL.delayTime.value = 0.27;
  delayR.delayTime.value = 0.41;
  var fbL = ctx.createGain(); fbL.gain.value = 0.28;
  var fbR = ctx.createGain(); fbR.gain.value = 0.24;
  var wet = ctx.createGain(); wet.gain.value = 0.34;
  var panL = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  var panR = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  master.connect(dry);
  dry.connect(ctx.destination);
  master.connect(delayL);
  master.connect(delayR);
  delayL.connect(fbL); fbL.connect(delayR);
  delayR.connect(fbR); fbR.connect(delayL);
  if (panL && panR) {
    panL.pan.value = -0.35;
    panR.pan.value = 0.38;
    delayL.connect(panL); panL.connect(wet);
    delayR.connect(panR); panR.connect(wet);
  } else {
    delayL.connect(wet);
    delayR.connect(wet);
  }
  wet.connect(ctx.destination);
}

export function unlockHandpan() {
  var ctx = getAudioCtx();
  ensureGraph(ctx);
  var resume = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
  return resume.then(function () {
    if (unlocked) return;
    var buf = ctx.createBuffer(1, 1, ctx.sampleRate);
    var src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
    unlocked = true;
  });
}

function strike(freq, when, vel) {
  var ctx = getAudioCtx();
  ensureGraph(ctx);
  var partials = [
    { ratio: 1, amp: 1, decay: 3.4 },
    { ratio: 2, amp: 0.38, decay: 2.4 },
    { ratio: 1.5, amp: 0.22, decay: 2.8 },
    { ratio: 3, amp: 0.08, decay: 1.6 }
  ];
  var voice = ctx.createGain();
  voice.gain.value = vel;
  var filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2400, when);
  filter.frequency.exponentialRampToValueAtTime(900, when + 1.8);
  voice.connect(filter);
  filter.connect(master);

  partials.forEach(function (p) {
    var osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq * p.ratio;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(p.amp, when + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, when + p.decay);
    osc.connect(g);
    g.connect(voice);
    osc.start(when);
    osc.stop(when + p.decay + 0.05);
  });

  var noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.04), ctx.sampleRate);
  var nd = noiseBuf.getChannelData(0);
  for (var i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (1 - i / nd.length);
  var noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;
  var ng = ctx.createGain();
  ng.gain.setValueAtTime(0.045 * vel, when);
  ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
  var bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq * 2.2;
  bp.Q.value = 1.4;
  noise.connect(bp); bp.connect(ng); ng.connect(master);
  noise.start(when);
  noise.stop(when + 0.06);
}

function schedulePhrase() {
  if (!playing) return;
  var ctx = getAudioCtx();
  var phrase = PHRASES[Math.floor(Math.random() * PHRASES.length)];
  var t = ctx.currentTime + 0.05;
  phrase.forEach(function (idx, i) {
    var gap = 0.72 + Math.random() * 0.55;
    strike(TONES[idx], t, 0.16 + Math.random() * 0.1);
    t += gap;
    if (i === 0 && Math.random() > 0.55) {
      strike(TONES[0], t - gap + 0.02, 0.1);
    }
  });
  var rest = 2.4 + Math.random() * 2.8;
  timer = setTimeout(schedulePhrase, (t - ctx.currentTime + rest) * 1000);
}

export function setHandpanVolume(v) {
  volume = Math.max(0, Math.min(1, v));
  if (master) master.gain.setTargetAtTime(playing ? volume * 0.55 : 0, getAudioCtx().currentTime, 0.08);
}

export function isHandpanPlaying() {
  return playing;
}

export function startHandpan() {
  return unlockHandpan().then(function () {
    if (playing) return;
    playing = true;
    var ctx = getAudioCtx();
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(volume * 0.55, ctx.currentTime, 0.2);
    schedulePhrase();
  });
}

export function stopHandpan() {
  playing = false;
  if (timer) { clearTimeout(timer); timer = null; }
  if (master) {
    var ctx = getAudioCtx();
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
  }
}

export function toggleHandpan() {
  if (playing) {
    stopHandpan();
    return Promise.resolve(false);
  }
  return startHandpan().then(function () { return true; });
}
