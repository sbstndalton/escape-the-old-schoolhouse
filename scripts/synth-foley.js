#!/usr/bin/env node
/**
 * Physical-modeling acoustic foley generator & FFmpeg mastering pipeline
 * for "Escape the Old Schoolhouse" (collegiate archival indie escape room).
 *
 * Generates 12 realistic, room-convolved acoustic foley WAVs from first-principles
 * physical synthesis (modal brass/iron resonators, stick-slip oak creak, dual-stage
 * parchment friction, damped rubber-on-inkpad thump, geared clockwork escapement,
 * Victorian schoolhouse bell harmonics, warm wood-panelled archive hall early
 * reflections), masters them through FFmpeg (warm EQ, limiting, MP3 48k mono),
 * renders waveform diagnostics, and emits a compact JSON/JS base64 audio map.
 *
 * Run: node scripts/synth-foley.js
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const SR = 24000; // crisp 12kHz Nyquist bandwidth, compact & natural for foley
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

// Modal resonator: damped sinusoid bank excited at t0 (seconds)
function addModes(buf, t0, modes, rand, amp = 1.0) {
  const start = Math.floor(t0 * SR);
  for (const [freq, decaySec, gain, pitchDrop = 0] of modes) {
    const ph0 = rand() * Math.PI * 2;
    const len = Math.min(buf.length - start, Math.ceil(decaySec * 5 * SR));
    let phase = ph0;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const env = Math.exp(-t / decaySec) * Math.min(1, i / 12);
      const f = freq * (1 - pitchDrop * (1 - Math.exp(-t / (decaySec * 0.35))));
      phase += (2 * Math.PI * f) / SR;
      buf[start + i] += Math.sin(phase) * env * gain * amp;
    }
  }
}

// Filtered noise burst shaped with attack/decay envelope
function addNoiseBurst(buf, t0, dur, type, freq, q, gain, rand, atk = 0.003) {
  const n = Math.ceil(dur * SR);
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const a = atk > 0 ? Math.min(1, t / atk) : 1;
    const d = Math.exp(-Math.max(0, t - atk) / Math.max(0.004, dur * 0.28));
    raw[i] = (rand() * 2 - 1) * a * d;
  }
  const filt = biquad(raw, type, freq, q);
  const start = Math.floor(t0 * SR);
  for (let i = 0; i < filt.length && start + i < buf.length; i++) {
    buf[start + i] += filt[i] * gain;
  }
}

// Warm wood-panelled archive hall early reflections + short natural room tail
function convolveArchiveRoom(buf, wet = 0.16, tailSec = 0.22, seed = 9001) {
  const rand = mulberry32(seed);
  const out = new Float64Array(buf.length + Math.ceil(tailSec * SR));
  for (let i = 0; i < buf.length; i++) out[i] += buf[i];
  // Early reflections from walnut bookshelves, oak floor, plaster ceiling
  const taps = [
    [0.009, 0.26], [0.015, -0.21], [0.023, 0.17], [0.034, -0.14],
    [0.048, 0.11], [0.067, -0.08], [0.091, 0.06], [0.124, -0.04]
  ];
  const refl = new Float64Array(out.length);
  for (const [dt, g] of taps) {
    const off = Math.floor(dt * SR);
    for (let i = 0; i < buf.length && i + off < refl.length; i++) {
      refl[i + off] += buf[i] * g;
    }
  }
  // Short diffuse wooden-room reverb scatter
  const scatterTaps = 18;
  for (let k = 0; k < scatterTaps; k++) {
    const dt = 0.025 + rand() * (tailSec * 0.75);
    const off = Math.floor(dt * SR);
    const g = (rand() * 2 - 1) * 0.045 * Math.exp(-dt / (tailSec * 0.45));
    for (let i = 0; i < buf.length && i + off < refl.length; i++) {
      refl[i + off] += buf[i] * g;
    }
  }
  const warmRefl = biquad(refl, "lp", 3200, 0.7);
  for (let i = 0; i < out.length; i++) out[i] += warmRefl[i] * wet;
  return out;
}

function finalize(buf, fadeOutSec = 0.025, peakTarget = 0.88) {
  // Remove DC offset
  let mean = 0;
  for (let i = 0; i < buf.length; i++) mean += buf[i];
  mean /= buf.length || 1;
  for (let i = 0; i < buf.length; i++) buf[i] -= mean;

  // Soft analog tape saturation + fade edges
  const fadeIn = Math.min(24, Math.floor(buf.length * 0.05));
  const fadeOut = Math.min(Math.floor(fadeOutSec * SR), Math.floor(buf.length * 0.35));
  for (let i = 0; i < fadeIn; i++) buf[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i++) buf[buf.length - 1 - i] *= i / fadeOut;

  let peak = 0;
  for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
  if (peak > 1e-6) {
    const s = peakTarget / peak;
    for (let i = 0; i < buf.length; i++) {
      buf[i] = Math.tanh(buf[i] * s * 1.15) / Math.tanh(1.15);
    }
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
// 12 BESPOKE COLLEGIATE ARCHIVE FOLEY CUES
// =========================================================================
const CUES = {
  // 1. Brass padlock tumbler click (crisp metallic detent + spring settle)
  tick() {
    const rand = mulberry32(101);
    const b = makeBuf(0.085);
    addNoiseBurst(b, 0.0, 0.012, "bp", 3400, 2.2, 0.75, rand, 0.0006);
    addModes(b, 0.0, [
      [1820, 0.014, 0.65],
      [3940, 0.009, 0.45],
      [6480, 0.006, 0.25],
      [680, 0.012, 0.35]
    ], rand);
    addNoiseBurst(b, 0.016, 0.009, "bp", 2400, 1.8, 0.28, rand, 0.001);
    return finalize(convolveArchiveRoom(b, 0.08, 0.06, 101), 0.015, 0.72);
  },

  // 2. Heavy cotton-rag parchment lift / page turn
  rustle() {
    const rand = mulberry32(202);
    const b = makeBuf(0.26);
    // Sweeping filtered friction simulating stiff archival paper flexing
    const raw = new Float64Array(b.length);
    for (let i = 0; i < raw.length; i++) {
      const t = i / SR;
      const env1 = Math.sin(Math.PI * Math.min(1, t / 0.14)) * Math.exp(-t / 0.16);
      const env2 = t > 0.07 ? Math.sin(Math.PI * Math.min(1, (t - 0.07) / 0.16)) * 0.75 : 0;
      raw[i] = (rand() * 2 - 1) * (env1 + env2);
    }
    const bandA = biquad(raw, "bp", 1750, 1.1);
    const bandB = biquad(raw, "bp", 4200, 1.5);
    const lowBody = biquad(raw, "bp", 420, 1.4);
    for (let i = 0; i < b.length; i++) {
      b[i] = bandA[i] * 0.7 + bandB[i] * 0.48 + lowBody[i] * 0.22;
    }
    // Soft crisp paper fold snap
    addNoiseBurst(b, 0.045, 0.025, "bp", 2900, 2.0, 0.32, rand, 0.002);
    return finalize(convolveArchiveRoom(b, 0.12, 0.1, 202), 0.04, 0.68);
  },

  // 3. Hardwood timeline card / book snap into shelf slot
  clack() {
    const rand = mulberry32(303);
    const b = makeBuf(0.14);
    addNoiseBurst(b, 0.0, 0.015, "bp", 1300, 1.4, 0.8, rand, 0.0008);
    addModes(b, 0.0, [
      [295, 0.024, 0.85, 0.08],
      [640, 0.019, 0.55],
      [1290, 0.012, 0.35],
      [2650, 0.007, 0.2]
    ], rand);
    // Subtle secondary wooden settle tap 22ms later
    addModes(b, 0.022, [
      [330, 0.018, 0.32],
      [780, 0.012, 0.2]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.14, 0.1, 303), 0.02, 0.8);
  },

  // 4. Turned-wood rubber stamp on ink-pad & archival paper
  thump() {
    const rand = mulberry32(404);
    const b = makeBuf(0.19);
    // Heavy rubber-and-wood desk impact
    addModes(b, 0.0, [
      [112, 0.042, 1.0, 0.36],
      [225, 0.028, 0.55, 0.15],
      [480, 0.015, 0.25]
    ], rand);
    addNoiseBurst(b, 0.0, 0.022, "lp", 520, 0.9, 0.75, rand, 0.001);
    // Wet rubber ink-lift micro-suction release 55ms later
    addNoiseBurst(b, 0.055, 0.032, "bp", 2100, 2.5, 0.22, rand, 0.006);
    addModes(b, 0.058, [[720, 0.012, 0.12]], rand);
    return finalize(convolveArchiveRoom(b, 0.15, 0.12, 404), 0.03, 0.85);
  },

  // 5. Antique brass key jingle & tumbler engagement
  key() {
    const rand = mulberry32(505);
    const b = makeBuf(0.32);
    // Primary key tooth hit
    addModes(b, 0.0, [
      [2340, 0.065, 0.55],
      [3790, 0.048, 0.45],
      [5410, 0.035, 0.32],
      [7120, 0.024, 0.2]
    ], rand);
    addNoiseBurst(b, 0.0, 0.01, "hp", 3500, 1.0, 0.45, rand, 0.0005);
    // Neighboring brass keys lightly clinking on key ring
    addModes(b, 0.038, [
      [2680, 0.055, 0.42],
      [4120, 0.042, 0.34],
      [6200, 0.025, 0.22]
    ], rand);
    addModes(b, 0.082, [
      [2190, 0.075, 0.35],
      [3520, 0.052, 0.26]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.16, 0.16, 505), 0.04, 0.78);
  },

  // 6. Heavy cast-iron padlock shackle & bolt unlock clunk
  clunk() {
    const rand = mulberry32(606);
    const b = makeBuf(0.36);
    // Spring-loaded pin release click
    addModes(b, 0.0, [
      [2950, 0.015, 0.45],
      [5120, 0.01, 0.3]
    ], rand);
    // Heavy forged-iron bolt throw + shackle pop 35ms later
    addNoiseBurst(b, 0.035, 0.035, "bp", 880, 1.1, 0.85, rand, 0.001);
    addModes(b, 0.035, [
      [138, 0.065, 0.95, 0.22],
      [345, 0.048, 0.65],
      [890, 0.042, 0.52],
      [1940, 0.036, 0.38],
      [3180, 0.024, 0.22]
    ], rand);
    // Shackle ring settle 110ms later
    addModes(b, 0.11, [
      [1480, 0.045, 0.28],
      [2860, 0.032, 0.2]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.2, 0.18, 606), 0.05, 0.88);
  },

  // 7. Geared brass cipher wheel / safe vault ratchet turn
  turn() {
    const rand = mulberry32(707);
    const b = makeBuf(0.22);
    // Oiled brass bearing friction under 3 crisp gear teeth clicks
    addNoiseBurst(b, 0.0, 0.14, "bp", 640, 1.8, 0.22, rand, 0.015);
    const clicks = [0.008, 0.054, 0.102];
    clicks.forEach((t, idx) => {
      const fShift = 1 + idx * 0.06;
      addNoiseBurst(b, t, 0.012, "bp", 2800 * fShift, 2.0, 0.52, rand, 0.0008);
      addModes(b, t, [
        [1420 * fShift, 0.018, 0.5],
        [3120 * fShift, 0.011, 0.32],
        [420, 0.02, 0.35]
      ], rand);
    });
    return finalize(convolveArchiveRoom(b, 0.14, 0.12, 707), 0.03, 0.78);
  },

  // 8. Heavy oak archive door latch & authentic stick-slip wood creak
  creak() {
    const rand = mulberry32(808);
    const b = makeBuf(0.68);
    // Brass door latch unseating first (balanced below the oak hinge creak)
    addModes(b, 0.0, [[920, 0.02, 0.34], [2480, 0.012, 0.24], [210, 0.028, 0.38]], rand);
    addNoiseBurst(b, 0.0, 0.016, "bp", 1700, 1.5, 0.35, rand, 0.001);
    // Stick-slip wooden hinge groaning (0.065s to 0.56s): modulated impulse train through door body formants
    const creakRaw = new Float64Array(b.length);
    let phase = 0;
    for (let i = Math.floor(0.065 * SR); i < Math.floor(0.56 * SR); i++) {
      const t = (i / SR) - 0.065;
      const u = t / 0.495;
      // Realistic slow hinge speed curve: accelerates then drags
      const rate = 42 + 34 * Math.sin(u * Math.PI) + 12 * Math.sin(u * Math.PI * 3.2);
      phase += rate / SR;
      if (phase >= 1) {
        phase -= 1;
        creakRaw[i] = (0.75 + 0.5 * rand()) * Math.sin(u * Math.PI);
      }
    }
    const f1 = biquad(creakRaw, "bp", 310, 3.8);
    const f2 = biquad(creakRaw, "bp", 690, 4.5);
    const f3 = biquad(creakRaw, "bp", 1380, 3.5);
    for (let i = 0; i < b.length; i++) {
      b[i] += f1[i] * 5.2 + f2[i] * 3.8 + f3[i] * 2.1;
    }
    // Deep oak door open air-whoosh
    addNoiseBurst(b, 0.14, 0.34, "lp", 320, 0.8, 0.25, rand, 0.08);
    return finalize(convolveArchiveRoom(b, 0.24, 0.24, 808), 0.08, 0.82);
  },

  // 9. Victorian cast-brass archive desk bell / room solved chime
  chime() {
    const rand = mulberry32(909);
    const b = makeBuf(1.05);
    // Authentic cast-brass bell harmonic ratios (hum, prime, minor-3rd/tierce, quint, nominal, superquint)
    const hit = (t0, f0, amp) => {
      addNoiseBurst(b, t0, 0.008, "bp", f0 * 5.2, 2.5, 0.35 * amp, rand, 0.0004);
      addModes(b, t0, [
        [f0 * 0.5, 0.52, 0.32 * amp],
        [f0 * 1.0, 0.44, 0.85 * amp],
        [f0 * 1.2, 0.34, 0.28 * amp],
        [f0 * 1.5, 0.30, 0.36 * amp],
        [f0 * 2.0, 0.26, 0.52 * amp],
        [f0 * 2.98, 0.16, 0.22 * amp],
        [f0 * 4.02, 0.09, 0.12 * amp]
      ], rand);
    };
    // Warm rising two-note brass chime (D5 -> A5)
    hit(0.0, 587.33, 0.78);
    hit(0.14, 880.0, 0.92);
    return finalize(convolveArchiveRoom(b, 0.26, 0.32, 909), 0.14, 0.86);
  },

  // 10. Locked iron shackle / timber door rattle (wrong answer — tactile, never harsh)
  thud() {
    const rand = mulberry32(1010);
    const b = makeBuf(0.28);
    const knock = (t0, amp) => {
      addModes(b, t0, [
        [98, 0.048, 0.95 * amp, 0.25],
        [196, 0.032, 0.62 * amp, 0.12],
        [430, 0.022, 0.35 * amp],
        [1180, 0.015, 0.22 * amp]
      ], rand);
      addNoiseBurst(b, t0, 0.024, "bp", 420, 1.2, 0.65 * amp, rand, 0.001);
    };
    knock(0.0, 1.0);
    knock(0.095, 0.72);
    return finalize(convolveArchiveRoom(b, 0.18, 0.14, 1010), 0.04, 0.84);
  },

  // 11. Tactile brass toggle / wooden drawer catch press
  press() {
    const rand = mulberry32(1111);
    const b = makeBuf(0.09);
    addNoiseBurst(b, 0.0, 0.01, "bp", 2200, 1.8, 0.6, rand, 0.0005);
    addModes(b, 0.0, [
      [520, 0.016, 0.65, 0.12],
      [1480, 0.011, 0.42],
      [3100, 0.006, 0.22]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.1, 0.07, 1111), 0.015, 0.74);
  },

  // 12. Dawn escape cupola tower bells (warm celebratory 3-bell chord)
  escape() {
    const rand = mulberry32(1212);
    const b = makeBuf(1.65);
    const bell = (t0, f0, amp) => {
      addNoiseBurst(b, t0, 0.01, "bp", f0 * 4.5, 2.2, 0.28 * amp, rand, 0.0005);
      addModes(b, t0, [
        [f0 * 0.5, 0.72, 0.35 * amp],
        [f0 * 1.0, 0.62, 0.85 * amp],
        [f0 * 1.5, 0.42, 0.40 * amp],
        [f0 * 2.0, 0.36, 0.48 * amp],
        [f0 * 3.01, 0.20, 0.18 * amp]
      ], rand);
    };
    // Warm collegiate carillon: D5 -> F#5 -> A5 -> D6
    bell(0.00, 587.33, 0.72);
    bell(0.18, 739.99, 0.78);
    bell(0.36, 880.00, 0.84);
    bell(0.56, 1174.66, 0.92);
    return finalize(convolveArchiveRoom(b, 0.30, 0.42, 1212), 0.22, 0.88);
  },

  // 13. Interlocking brass clockwork vault gear-train spin + sliding iron bolt retract
  gear() {
    const rand = mulberry32(1313);
    const b = makeBuf(0.56);
    // Accelerating brass gear tooth clicks (7 meshing detents)
    const ticks = [0.0, 0.048, 0.092, 0.132, 0.17, 0.205, 0.238];
    ticks.forEach((t0, idx) => {
      const fShift = 1 + idx * 0.04;
      addNoiseBurst(b, t0, 0.011, "bp", 2800 * fShift, 2.4, 0.45, rand, 0.0006);
      addModes(b, t0, [
        [840 * fShift, 0.018, 0.42],
        [2140 * fShift, 0.014, 0.34],
        [4320 * fShift, 0.009, 0.20]
      ], rand);
    });
    // Heavy sliding iron vault bolt scraping & locking back at 0.27s
    addNoiseBurst(b, 0.26, 0.09, "bp", 1250, 1.8, 0.38, rand, 0.008);
    addModes(b, 0.33, [
      [124, 0.068, 0.98, 0.24],
      [310, 0.046, 0.62],
      [780, 0.036, 0.48],
      [1820, 0.028, 0.32]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.20, 0.18, 1313), 0.06, 0.86);
  },

  // 14. Warm brass signet pressing into molten crimson sealing wax on cotton vellum
  wax() {
    const rand = mulberry32(1414);
    const b = makeBuf(0.24);
    // Soft low-pitched cushioned wax press
    addModes(b, 0.0, [
      [88, 0.055, 0.92, 0.32],
      [176, 0.034, 0.48, 0.14],
      [390, 0.018, 0.22]
    ], rand);
    addNoiseBurst(b, 0.0, 0.032, "lp", 440, 0.9, 0.62, rand, 0.003);
    // Subtle brass signet ring & crisp wax lift release 85ms later
    addNoiseBurst(b, 0.085, 0.028, "bp", 1650, 2.2, 0.24, rand, 0.005);
    addModes(b, 0.088, [
      [1420, 0.025, 0.22],
      [2760, 0.018, 0.14]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.14, 0.12, 1414), 0.04, 0.84);
  }
};

const audioMap = {};
let totalBytes = 0;

for (const [name, fn] of Object.entries(CUES)) {
  const samples = fn();
  const wavPath = path.join(WAV_DIR, `${name}.wav`);
  const mp3Path = path.join(MP3_DIR, `${name}.mp3`);
  writeWav(wavPath, samples);
  // Master through FFmpeg: gentle archival warmth + brickwall safety + compact 48k mono MP3
  execFileSync("ffmpeg", [
    "-y", "-v", "error",
    "-i", wavPath,
    "-af", "highpass=f=55,lowpass=f=9500,equalizer=f=240:t=q:w=1.1:g=1.5,alimiter=limit=0.92",
    "-codec:a", "libmp3lame", "-b:a", "48k", "-ac", "1", "-ar", "24000",
    mp3Path
  ]);
  const bytes = fs.readFileSync(mp3Path);
  totalBytes += bytes.length;
  audioMap[name] = bytes.toString("base64");
  console.log(`  ${name.padEnd(8)} ${(samples.length / SR).toFixed(2)}s  wav=${(fs.statSync(wavPath).size / 1024).toFixed(1)}KB  mp3=${(bytes.length / 1024).toFixed(2)}KB`);
}

// Also render a contact sheet of waveforms so we can visually inspect envelopes & zero clipping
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
