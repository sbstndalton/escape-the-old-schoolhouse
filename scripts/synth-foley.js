#!/usr/bin/env node
/**
 * Physical-modeling acoustic foley generator & FFmpeg studio mastering pipeline
 * for "Escape the Old Schoolhouse" (collegiate archival indie escape room).
 *
 * Generates 14 realistic, room-convolved acoustic foley WAVs at 44.1 kHz from
 * first-principles physical synthesis (modal brass/iron resonators with natural
 * harmonic beating, stick-slip oak door glide, dual-stage cotton-rag parchment
 * friction, damped rubber-on-blotter thump, geared clockwork escapement, Victorian
 * schoolhouse celesta & carillon harmonics, dual-band wood-panelled archive hall
 * early reflections + diffuse tail), masters them through FFmpeg (warm analog EQ,
 * limiting, MP3 80k mono 44.1 kHz), and emits src/foley-clips.json.
 *
 * Run: node scripts/synth-foley.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const SR = 44100; // full 22.05 kHz Nyquist studio clarity for crisp yet velvety archival foley
const OUT_DIR = path.resolve(__dirname, "../.foley-build");
const WAV_DIR = path.join(OUT_DIR, "wav");
const MP3_DIR = path.join(OUT_DIR, "mp3");
fs.mkdirSync(WAV_DIR, { recursive: true });
fs.mkdirSync(MP3_DIR, { recursive: true });

// Deterministic PRNG so builds are 100% reproducible!
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBuf(sec) {
  return new Float64Array(Math.ceil(sec * SR));
}

// Biquad filter (bandpass, lowpass, highpass, peaking)
function biquad(buf, type, freq, q = 1.0, gainDb = 0) {
  const out = new Float64Array(buf.length);
  const w0 = (2 * Math.PI * Math.min(freq, SR * 0.45)) / SR;
  const cos = Math.cos(w0), sin = Math.sin(w0);
  const alpha = sin / (2 * q);
  const A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === "lp") {
    b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (type === "hp") {
    b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (type === "bp") {
    b0 = alpha; b1 = 0; b2 = -alpha;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else { // peaking
    b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A;
    a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x0 = buf[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  return out;
}

// Modal resonator: damped sinusoid bank excited at t0 (seconds) with raised-cosine onset
// and optional natural acoustic beating (detuneHz) for bronze bells & celesta bars.
function addModes(buf, t0, modes, rand, amp = 1.0, atkSec = 0.0006) {
  const start = Math.floor(t0 * SR);
  const atkN = Math.max(1, Math.round(atkSec * SR));
  for (const [freq, decaySec, gain, pitchDrop = 0, detuneHz = 0] of modes) {
    const ph0 = rand() * Math.PI * 2;
    const ph1 = rand() * Math.PI * 2;
    const len = Math.min(buf.length - start, Math.ceil(decaySec * 5.5 * SR));
    let phase = ph0, phase2 = ph1;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const a = i < atkN ? 0.5 * (1 - Math.cos(Math.PI * i / atkN)) : 1;
      const env = Math.exp(-t / decaySec) * a;
      const f = freq * (1 - pitchDrop * (1 - Math.exp(-t / (decaySec * 0.35))));
      phase += (2 * Math.PI * f) / SR;
      let s = Math.sin(phase);
      if (detuneHz) {
        phase2 += (2 * Math.PI * (f + detuneHz)) / SR;
        s = 0.72 * s + 0.28 * Math.sin(phase2);
      }
      buf[start + i] += s * env * gain * amp;
    }
  }
}

// Filtered noise burst shaped with C1 raised-cosine attack and smooth exponential decay
function addNoiseBurst(buf, t0, dur, type, freq, q, gain, rand, atk = 0.003) {
  const n = Math.ceil(dur * SR);
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const a = atk > 0 && t < atk ? 0.5 * (1 - Math.cos(Math.PI * t / atk)) : 1;
    const d = Math.exp(-Math.max(0, t - atk) / Math.max(0.004, dur * 0.28));
    raw[i] = (rand() * 2 - 1) * a * d;
  }
  const filt = biquad(raw, type, freq, q);
  const start = Math.floor(t0 * SR);
  for (let i = 0; i < filt.length && start + i < buf.length; i++) {
    buf[start + i] += filt[i] * gain;
  }
}

// Dual-band wood-panelled archive hall: crisp walnut early reflections + warm air-absorbed tail
function convolveArchiveRoom(buf, wet = 0.16, tailSec = 0.24, seed = 9001) {
  const rand = mulberry32(seed);
  const out = new Float64Array(buf.length + Math.ceil(tailSec * SR));
  for (let i = 0; i < buf.length; i++) out[i] += buf[i];
  const earlyTaps = [
    [0.007, 0.25], [0.013, -0.20], [0.019, 0.17], [0.028, -0.14], [0.039, 0.11],
    [0.052, -0.09], [0.068, 0.07], [0.089, -0.05], [0.114, 0.038], [0.142, -0.026]
  ];
  const early = new Float64Array(out.length);
  for (const [dt, g] of earlyTaps) {
    const off = Math.floor(dt * SR);
    for (let i = 0; i < buf.length && i + off < early.length; i++) early[i + off] += buf[i] * g;
  }
  const late = new Float64Array(out.length);
  const scatterTaps = 34;
  for (let k = 0; k < scatterTaps; k++) {
    const dt = 0.024 + rand() * (tailSec * 0.78);
    const off = Math.floor(dt * SR);
    const g = (rand() * 2 - 1) * 0.036 * Math.exp(-dt / (tailSec * 0.44));
    for (let i = 0; i < buf.length && i + off < late.length; i++) late[i + off] += buf[i] * g;
  }
  const warmEarly = biquad(early, "lp", 4400, 0.72);
  const warmLate = biquad(late, "lp", 2500, 0.7);
  for (let i = 0; i < out.length; i++) out[i] += (warmEarly[i] * 0.72 + warmLate[i] * 0.62) * wet;
  return out;
}

function finalize(buf, fadeOutSec = 0.028, peakTarget = 0.84) {
  // Remove DC offset
  let mean = 0;
  for (let i = 0; i < buf.length; i++) mean += buf[i];
  mean /= buf.length || 1;
  for (let i = 0; i < buf.length; i++) buf[i] -= mean;

  // C1 raised-cosine fade-in & fade-out (zero click on start or end)
  const fadeIn = Math.min(Math.round(0.0014 * SR), Math.floor(buf.length * 0.06));
  const fadeOut = Math.min(Math.floor(fadeOutSec * SR), Math.floor(buf.length * 0.35));
  for (let i = 0; i < fadeIn; i++) buf[i] *= 0.5 * (1 - Math.cos(Math.PI * i / fadeIn));
  for (let i = 0; i < fadeOut; i++) buf[buf.length - 1 - i] *= 0.5 * (1 - Math.cos(Math.PI * i / fadeOut));

  // Soft analog tape saturation scaled cleanly to peakTarget
  let peak = 0;
  for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
  if (peak > 1e-6) {
    const s = peakTarget / peak;
    for (let i = 0; i < buf.length; i++) {
      buf[i] = (Math.tanh(buf[i] * s * 1.12) / Math.tanh(1.12)) * peakTarget / peakTarget;
    }
    // Re-normalize exact peak to peakTarget
    let p2 = 0;
    for (let i = 0; i < buf.length; i++) p2 = Math.max(p2, Math.abs(buf[i]));
    if (p2 > 1e-6) {
      const k = peakTarget / p2;
      for (let i = 0; i < buf.length; i++) buf[i] *= k;
    }
  }

  // Final post-saturation DC trim & 32-sample zero-crossing edge guard
  let m2 = 0;
  for (let i = 0; i < buf.length; i++) m2 += buf[i];
  m2 /= buf.length || 1;
  for (let i = 0; i < buf.length; i++) buf[i] -= m2;
  const edge = Math.min(32, Math.floor(buf.length / 4));
  for (let i = 0; i < edge; i++) {
    const w = 0.5 * (1 - Math.cos(Math.PI * i / edge));
    buf[i] *= w;
    buf[buf.length - 1 - i] *= w;
  }
  return buf;
}

function writeWav(filePath, samples) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
}

// =========================================================================
// 14 BESPOKE COLLEGIATE ARCHIVE FOLEY CUES (velvety, tactile, classroom-friendly)
// =========================================================================
const CUES = {
  // 1. Swiss horology brass escapement micro-tick (pallet jewel impulse + subtle 4ms recoil)
  tick() {
    const rand = mulberry32(101);
    const b = makeBuf(0.058);
    addNoiseBurst(b, 0.0, 0.004, "bp", 2300, 2.3, 0.24, rand, 0.0005);
    addModes(b, 0.0, [
      [1420, 0.011, 0.56],
      [2840, 0.006, 0.22],
      [560, 0.012, 0.42]
    ], rand);
    // Tiny secondary pallet-fork settle 4.2ms later
    addModes(b, 0.0042, [
      [1860, 0.007, 0.16],
      [690, 0.008, 0.12]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.06, 0.038, 101), 0.018, 0.37);
  },

  // 2. Silky cotton-rag vellum touch & slide (airy fiber whisper + warm body, never harsh)
  rustle() {
    const rand = mulberry32(202);
    const b = makeBuf(0.105);
    const raw = new Float64Array(b.length);
    for (let i = 0; i < raw.length; i++) {
      const t = i / SR;
      const env = Math.sin(Math.PI * Math.min(1, t / 0.095)) * Math.exp(-t / 0.062);
      raw[i] = (rand() * 2 - 1) * env;
    }
    const lowBody = biquad(raw, "bp", 310, 1.5);
    const midWarm = biquad(biquad(raw, "bp", 820, 1.3), "lp", 1550, 0.85);
    const airySilk = biquad(raw, "bp", 2750, 1.9);
    for (let i = 0; i < b.length; i++) {
      b[i] = midWarm[i] * 0.58 + lowBody[i] * 0.30 + airySilk[i] * 0.12;
    }
    return finalize(convolveArchiveRoom(b, 0.07, 0.045, 202), 0.030, 0.32);
  },

  // 3. Ivory/hardcover book settle on oak shelf (warm woody resonance + natural micro-settle)
  clack() {
    const rand = mulberry32(303);
    const b = makeBuf(0.115);
    addNoiseBurst(b, 0.0, 0.008, "bp", 1180, 1.7, 0.40, rand, 0.0007);
    addModes(b, 0.0, [
      [310, 0.023, 0.88, 0.06],
      [670, 0.017, 0.52],
      [1290, 0.011, 0.26],
      [2140, 0.006, 0.10]
    ], rand);
    addModes(b, 0.017, [
      [375, 0.015, 0.24],
      [790, 0.010, 0.14]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.13, 0.085, 303), 0.025, 0.46);
  },

  // 4. Cushioned walnut rubber-stamp on leather desk blotter (deep resilient thud + ink-lift kiss)
  thump() {
    const rand = mulberry32(404);
    const b = makeBuf(0.165);
    addModes(b, 0.0, [
      [98, 0.046, 1.0, 0.34],
      [204, 0.028, 0.52, 0.12],
      [420, 0.014, 0.22]
    ], rand);
    addNoiseBurst(b, 0.0, 0.018, "lp", 430, 0.9, 0.56, rand, 0.0012);
    // Soft blotter rubber-ink lift kiss 48ms later
    addNoiseBurst(b, 0.048, 0.024, "bp", 1520, 2.3, 0.13, rand, 0.006);
    addModes(b, 0.050, [[520, 0.012, 0.08]], rand);
    return finalize(convolveArchiveRoom(b, 0.14, 0.10, 404), 0.032, 0.54);
  },

  // 5. Antique cast-brass skeleton key tap (two-stage ward clink with gentle metallic warmth)
  key() {
    const rand = mulberry32(505);
    const b = makeBuf(0.23);
    addModes(b, 0.0, [
      [1880, 0.048, 0.48, 0, 1.2],
      [3080, 0.034, 0.30],
      [4320, 0.020, 0.14]
    ], rand);
    addNoiseBurst(b, 0.0, 0.007, "bp", 2700, 1.9, 0.24, rand, 0.0006);
    addModes(b, 0.035, [
      [2190, 0.040, 0.30, 0, 0.9],
      [3420, 0.026, 0.17],
      [620, 0.022, 0.14]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.15, 0.13, 505), 0.042, 0.66);
  },

  // 6. Heavy brass padlock pin-tumbler click, cast bolt throw & forged-steel shackle release
  clunk() {
    const rand = mulberry32(606);
    const b = makeBuf(0.34);
    // Stage 1: Crisp pin-tumbler seat click
    addNoiseBurst(b, 0.0, 0.006, "bp", 3100, 2.2, 0.28, rand, 0.0005);
    addModes(b, 0.0, [
      [2380, 0.017, 0.44],
      [4060, 0.010, 0.20]
    ], rand);
    // Stage 2: Cast-brass bolt throw & coil-spring shackle pop 31ms later
    addNoiseBurst(b, 0.031, 0.026, "bp", 760, 1.25, 0.66, rand, 0.001);
    addModes(b, 0.031, [
      [138, 0.062, 0.94, 0.22],
      [348, 0.046, 0.62],
      [860, 0.039, 0.44, 0, 1.4],
      [1720, 0.030, 0.28]
    ], rand);
    // Stage 3: Forged-steel shackle spring settle 96ms later
    addModes(b, 0.096, [
      [1290, 0.046, 0.26, 0, 1.1],
      [2580, 0.028, 0.15]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.19, 0.17, 606), 0.052, 0.66);
  },

  // 7. Smooth oiled-brass key turn & 3 progressive deadbolt tumbler detents
  turn() {
    const rand = mulberry32(707);
    const b = makeBuf(0.21);
    addNoiseBurst(b, 0.0, 0.115, "bp", 560, 1.9, 0.17, rand, 0.014);
    [0.008, 0.056, 0.104].forEach((t, idx) => {
      const fShift = 1 + idx * 0.075;
      addNoiseBurst(b, t, 0.009, "bp", 2250 * fShift, 2.2, 0.34, rand, 0.0007);
      addModes(b, t, [
        [1220 * fShift, 0.018, 0.48],
        [2440 * fShift, 0.011, 0.23],
        [380, 0.021, 0.36]
      ], rand);
    });
    return finalize(convolveArchiveRoom(b, 0.15, 0.12, 707), 0.034, 0.50);
  },

  // 8. Dignified antique library oak door latch release & velvety hinge glide (zero grating screech)
  creak() {
    const rand = mulberry32(808);
    const b = makeBuf(0.48);
    // Crisp brass thumb-latch unseating
    addModes(b, 0.0, [
      [820, 0.025, 0.44],
      [1780, 0.014, 0.22],
      [210, 0.034, 0.54, 0.10]
    ], rand);
    addNoiseBurst(b, 0.0, 0.014, "bp", 1320, 1.6, 0.30, rand, 0.001);
    // Warm oiled-iron hinge wooden resonance (gentle harmonic rise, organic & never harsh)
    addModes(b, 0.062, [
      [152, 0.15, 0.25, -0.07],
      [304, 0.115, 0.14, -0.06],
      [456, 0.085, 0.08]
    ], rand, 1.0, 0.014);
    // Heavy oak panel low air displacement whoosh
    const air = new Float64Array(b.length);
    for (let i = Math.floor(0.05 * SR); i < Math.floor(0.43 * SR); i++) {
      const u = (i / SR - 0.05) / 0.38;
      const env = Math.sin(Math.PI * u) * Math.sin(Math.PI * u);
      air[i] = (rand() * 2 - 1) * env;
    }
    const lowAir = biquad(air, "lp", 250, 0.75);
    const midAir = biquad(air, "bp", 470, 1.45);
    for (let i = 0; i < b.length; i++) b[i] += lowAir[i] * 0.44 + midAir[i] * 0.14;
    return finalize(convolveArchiveRoom(b, 0.23, 0.22, 808), 0.085, 0.60);
  },

  // 9. Luminous antique celesta / vibraphone Dmaj9 unlock bloom (shimmering acoustic warmth)
  chime() {
    const rand = mulberry32(909);
    const b = makeBuf(1.14);
    const celesta = (t0, f0, amp) => {
      // Soft felt-mallet touch
      addNoiseBurst(b, t0, 0.008, "bp", f0 * 2.4, 2.0, 0.09 * amp, rand, 0.0014);
      // Warm harmonic overtones with subtle acoustic shimmer beating (0.9–1.5 Hz)
      addModes(b, t0, [
        [f0 * 1.0, 0.48, 0.90 * amp, 0, 1.1],
        [f0 * 2.0, 0.28, 0.33 * amp, 0, 1.6],
        [f0 * 3.0, 0.15, 0.10 * amp],
        [f0 * 4.0, 0.08, 0.04 * amp]
      ], rand, 1.0, 0.0012);
    };
    // Warm rising Dmaj9 arpeggio: D5 -> F#5 -> A5 -> E6
    celesta(0.00, 587.33, 0.72);
    celesta(0.09, 739.99, 0.78);
    celesta(0.18, 880.00, 0.86);
    celesta(0.28, 1318.51, 0.56);
    return finalize(convolveArchiveRoom(b, 0.30, 0.38, 909), 0.22, 0.69);
  },

  // 10. Calm muffled oak door double-knock (wrong answer — warm, dignified, never jarring)
  thud() {
    const rand = mulberry32(1010);
    const b = makeBuf(0.26);
    const knock = (t0, amp) => {
      addModes(b, t0, [
        [104, 0.044, 0.94 * amp, 0.20],
        [214, 0.029, 0.52 * amp, 0.10],
        [432, 0.016, 0.21 * amp]
      ], rand);
      addNoiseBurst(b, t0, 0.018, "lp", 370, 1.0, 0.46 * amp, rand, 0.0016);
    };
    knock(0.0, 0.95);
    knock(0.096, 0.68);
    return finalize(convolveArchiveRoom(b, 0.16, 0.12, 1010), 0.040, 0.51);
  },

  // 11. Warm felt-lined mahogany key/switch press (delicate tactile detent, zero ear fatigue)
  press() {
    const rand = mulberry32(1111);
    const b = makeBuf(0.080);
    addNoiseBurst(b, 0.0, 0.007, "bp", 1550, 1.9, 0.28, rand, 0.0007);
    addModes(b, 0.0, [
      [410, 0.016, 0.68, 0.10],
      [1100, 0.010, 0.34],
      [2180, 0.005, 0.13]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.09, 0.055, 1111), 0.020, 0.36);
  },

  // 12. Regal collegiate dawn carillon (warm bronze-and-celesta D major resolution)
  escape() {
    const rand = mulberry32(1212);
    const b = makeBuf(1.72);
    const bell = (t0, f0, amp) => {
      addNoiseBurst(b, t0, 0.008, "bp", f0 * 2.6, 2.2, 0.11 * amp, rand, 0.0016);
      addModes(b, t0, [
        [f0 * 0.5, 0.76, 0.29 * amp, 0, 0.55],
        [f0 * 1.0, 0.66, 0.88 * amp, 0, 1.05],
        [f0 * 1.5, 0.38, 0.24 * amp, 0, 1.3],
        [f0 * 2.0, 0.32, 0.33 * amp, 0, 1.7],
        [f0 * 3.0, 0.16, 0.10 * amp]
      ], rand, 1.0, 0.0014);
    };
    // Warm collegiate carillon: D5 -> F#5 -> A5 -> D6 + shimmering E6 halo
    bell(0.00, 587.33, 0.72);
    bell(0.15, 739.99, 0.76);
    bell(0.30, 880.00, 0.82);
    bell(0.46, 1174.66, 0.88);
    bell(0.62, 1318.51, 0.46);
    return finalize(convolveArchiveRoom(b, 0.34, 0.48, 1212), 0.28, 0.73);
  },

  // 13. Oiled brass clockwork vault gear-train + weighted cast-iron bolt retract
  gear() {
    const rand = mulberry32(1313);
    const b = makeBuf(0.52);
    // Subtle oiled-brass gear whir underneath the 7 advancing teeth
    addNoiseBurst(b, 0.0, 0.24, "bp", 680, 2.4, 0.11, rand, 0.02);
    [0.0, 0.044, 0.084, 0.122, 0.158, 0.192, 0.224].forEach((t0, idx) => {
      const fShift = 1 + idx * 0.046;
      addNoiseBurst(b, t0, 0.009, "bp", 2250 * fShift, 2.4, 0.29, rand, 0.0006);
      addModes(b, t0, [
        [770 * fShift, 0.017, 0.44],
        [1840 * fShift, 0.012, 0.27],
        [3380 * fShift, 0.008, 0.13]
      ], rand);
    });
    // Weighted iron bolt sliding & seating cleanly at 0.31s
    addNoiseBurst(b, 0.25, 0.078, "bp", 940, 1.8, 0.28, rand, 0.008);
    addModes(b, 0.31, [
      [124, 0.064, 0.96, 0.22],
      [304, 0.044, 0.58],
      [750, 0.034, 0.38, 0, 1.2]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.19, 0.17, 1313), 0.062, 0.54);
  },

  // 14. Cozy brass signet press into warm sealing wax + subtle viscous seal & lift ring
  wax() {
    const rand = mulberry32(1414);
    const b = makeBuf(0.22);
    addModes(b, 0.0, [
      [88, 0.054, 0.92, 0.30],
      [178, 0.033, 0.44, 0.13],
      [370, 0.016, 0.19]
    ], rand);
    // Soft yielding warm wax press texture
    addNoiseBurst(b, 0.0, 0.028, "lp", 360, 0.9, 0.48, rand, 0.003);
    addNoiseBurst(b, 0.024, 0.034, "bp", 880, 2.0, 0.11, rand, 0.008);
    // Delicate brass signet lift & ring 80ms later
    addNoiseBurst(b, 0.078, 0.022, "bp", 1380, 2.3, 0.14, rand, 0.005);
    addModes(b, 0.082, [
      [1260, 0.025, 0.20, 0, 0.8],
      [2440, 0.015, 0.11]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.15, 0.11, 1414), 0.040, 0.50);
  }
};

const audioMap = {};
let totalBytes = 0;

for (const [name, fn] of Object.entries(CUES)) {
  const samples = fn();
  const wavPath = path.join(WAV_DIR, `${name}.wav`);
  const mp3Path = path.join(MP3_DIR, `${name}.mp3`);
  writeWav(wavPath, samples);
  // Master through FFmpeg: warm archival EQ curve, crisp ceiling, clean 80k mono 44.1 kHz MP3
  execFileSync("ffmpeg", [
    "-y", "-v", "error",
    "-i", wavPath,
    "-af", "highpass=f=50,lowpass=f=11500,equalizer=f=240:t=q:w=1.1:g=1.4,equalizer=f=3400:t=q:w=1.4:g=-1.2,alimiter=limit=0.88",
    "-codec:a", "libmp3lame", "-b:a", "80k", "-ac", "1", "-ar", String(SR),
    mp3Path
  ]);
  const bytes = fs.readFileSync(mp3Path);
  totalBytes += bytes.length;
  audioMap[name] = bytes.toString("base64");
  console.log(`  ${name.padEnd(8)} ${(samples.length / SR).toFixed(2)}s  wav=${(fs.statSync(wavPath).size / 1024).toFixed(1)}KB  mp3=${(bytes.length / 1024).toFixed(2)}KB`);
}

// Render a contact sheet of waveforms so we can visually inspect envelopes & zero clipping
const concatList = Object.keys(CUES).map(n => `file '${path.join(WAV_DIR, n + ".wav")}'`).join("\n");
fs.writeFileSync(path.join(OUT_DIR, "list.txt"), concatList);
execFileSync("ffmpeg", [
  "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", path.join(OUT_DIR, "list.txt"),
  "-filter_complex", "showwavespic=s=1200x260:colors=#e4b653|#1c4d46:split_channels=0",
  "-frames:v", "1", path.join(OUT_DIR, "foley-waveforms.png")
]);

const outJson = path.join(__dirname, "../src/foley-clips.json");
fs.writeFileSync(outJson, JSON.stringify(audioMap));
console.log(`\nTotal mastered MP3 payload: ${(totalBytes / 1024).toFixed(1)} KB (base64 JSON: ${(fs.statSync(outJson).size / 1024).toFixed(1)} KB)`);
console.log(`Saved ${outJson} and ${path.join(OUT_DIR, "foley-waveforms.png")}`);
