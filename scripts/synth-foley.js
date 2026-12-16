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
// 14 BESPOKE COLLEGIATE ARCHIVE FOLEY CUES (velvety, warm, classroom-respectful)
// =========================================================================
const CUES = {
  // 1. Swiss horology brass escapement micro-tick (delicate, zero harsh hiss)
  tick() {
    const rand = mulberry32(101);
    const b = makeBuf(0.055);
    addNoiseBurst(b, 0.0, 0.004, "bp", 2100, 2.2, 0.24, rand, 0.0006);
    addModes(b, 0.0, [
      [1380, 0.011, 0.58],
      [2680, 0.006, 0.22],
      [540, 0.013, 0.42]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.05, 0.035, 101), 0.014, 0.46);
  },

  // 2. Silky cotton-rag vellum touch (ultra-warm, hushed, never scratchy)
  rustle() {
    const rand = mulberry32(202);
    const b = makeBuf(0.09);
    const raw = new Float64Array(b.length);
    for (let i = 0; i < raw.length; i++) {
      const t = i / SR;
      const env = Math.sin(Math.PI * Math.min(1, t / 0.082)) * Math.exp(-t / 0.055);
      raw[i] = (rand() * 2 - 1) * env;
    }
    const warm = biquad(biquad(raw, "bp", 760, 1.3), "lp", 1380, 0.85);
    const lowBody = biquad(raw, "bp", 290, 1.6);
    for (let i = 0; i < b.length; i++) {
      b[i] = warm[i] * 0.68 + lowBody[i] * 0.32;
    }
    return finalize(convolveArchiveRoom(b, 0.05, 0.035, 202), 0.025, 0.28);
  },

  // 3. Ivory-on-walnut wooden domino / book settle click (warm, musical wood tap)
  clack() {
    const rand = mulberry32(303);
    const b = makeBuf(0.11);
    addNoiseBurst(b, 0.0, 0.008, "bp", 1100, 1.6, 0.42, rand, 0.0008);
    addModes(b, 0.0, [
      [340, 0.022, 0.88, 0.06],
      [710, 0.017, 0.52],
      [1340, 0.011, 0.26]
    ], rand);
    addModes(b, 0.018, [
      [390, 0.014, 0.24],
      [820, 0.01, 0.14]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.12, 0.08, 303), 0.02, 0.72);
  },

  // 4. Cushioned walnut rubber-stamp on leather desk blotter (cozy deep thud)
  thump() {
    const rand = mulberry32(404);
    const b = makeBuf(0.16);
    addModes(b, 0.0, [
      [104, 0.044, 1.0, 0.32],
      [212, 0.028, 0.52, 0.12],
      [440, 0.014, 0.22]
    ], rand);
    addNoiseBurst(b, 0.0, 0.018, "lp", 440, 0.9, 0.58, rand, 0.0012);
    // Soft blotter lift kiss 48ms later
    addNoiseBurst(b, 0.048, 0.022, "bp", 1450, 2.2, 0.12, rand, 0.006);
    return finalize(convolveArchiveRoom(b, 0.14, 0.10, 404), 0.028, 0.80);
  },

  // 5. Soft antique brass key tap (warm muted brass, gentle highs)
  key() {
    const rand = mulberry32(505);
    const b = makeBuf(0.22);
    addModes(b, 0.0, [
      [1960, 0.045, 0.48],
      [3180, 0.032, 0.32],
      [4420, 0.020, 0.16]
    ], rand);
    addNoiseBurst(b, 0.0, 0.007, "bp", 2800, 1.8, 0.26, rand, 0.0006);
    addModes(b, 0.036, [
      [2240, 0.038, 0.30],
      [3480, 0.025, 0.18]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.14, 0.12, 505), 0.035, 0.68);
  },

  // 6. Precision brass padlock tumbler release & solid spring shackle pop
  clunk() {
    const rand = mulberry32(606);
    const b = makeBuf(0.32);
    // Crisp pin-tumbler click
    addModes(b, 0.0, [
      [2420, 0.016, 0.42],
      [4120, 0.010, 0.22]
    ], rand);
    // Satisfying cast-brass bolt throw & shackle release 32ms later
    addNoiseBurst(b, 0.032, 0.026, "bp", 780, 1.2, 0.68, rand, 0.001);
    addModes(b, 0.032, [
      [142, 0.060, 0.92, 0.20],
      [360, 0.045, 0.62],
      [880, 0.038, 0.46],
      [1760, 0.030, 0.30]
    ], rand);
    // Subtle brass shackle chime settle 98ms later
    addModes(b, 0.098, [
      [1320, 0.042, 0.26],
      [2640, 0.028, 0.16]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.18, 0.16, 606), 0.045, 0.84);
  },

  // 7. Smooth oiled-brass key turn & deadbolt slide
  turn() {
    const rand = mulberry32(707);
    const b = makeBuf(0.20);
    addNoiseBurst(b, 0.0, 0.11, "bp", 580, 1.9, 0.16, rand, 0.014);
    [0.008, 0.056, 0.104].forEach((t, idx) => {
      const fShift = 1 + idx * 0.07;
      addNoiseBurst(b, t, 0.009, "bp", 2200 * fShift, 2.2, 0.34, rand, 0.0008);
      addModes(b, t, [
        [1240 * fShift, 0.017, 0.48],
        [2480 * fShift, 0.010, 0.24],
        [390, 0.020, 0.36]
      ], rand);
    });
    return finalize(convolveArchiveRoom(b, 0.14, 0.11, 707), 0.028, 0.74);
  },

  // 8. Dignified antique library door latch release & velvety oak swing (zero harsh creak buzz)
  creak() {
    const rand = mulberry32(808);
    const b = makeBuf(0.46);
    // Warm brass latch unseating cleanly
    addModes(b, 0.0, [
      [840, 0.024, 0.44],
      [1820, 0.014, 0.24],
      [215, 0.032, 0.52, 0.1]
    ], rand);
    addNoiseBurst(b, 0.0, 0.014, "bp", 1350, 1.6, 0.32, rand, 0.001);
    // Soft oiled-hinge woody glide (gentle damped resonance, no harsh buzz)
    addModes(b, 0.065, [
      [148, 0.14, 0.24, -0.06],
      [296, 0.11, 0.14, -0.05],
      [440, 0.08, 0.08]
    ], rand);
    // Warm low air whoosh of heavy oak panel opening
    const air = new Float64Array(b.length);
    for (let i = Math.floor(0.05 * SR); i < Math.floor(0.42 * SR); i++) {
      const u = (i / SR - 0.05) / 0.37;
      const env = Math.sin(Math.PI * u) * Math.sin(Math.PI * u);
      air[i] = (rand() * 2 - 1) * env;
    }
    const lowAir = biquad(air, "lp", 260, 0.75);
    const midAir = biquad(air, "bp", 480, 1.4);
    for (let i = 0; i < b.length; i++) b[i] += lowAir[i] * 0.42 + midAir[i] * 0.14;
    return finalize(convolveArchiveRoom(b, 0.22, 0.20, 808), 0.07, 0.76);
  },

  // 9. Luminous antique celesta / vibraphone major-9th unlock bloom (pure warm harmonics, calm & magical)
  chime() {
    const rand = mulberry32(909);
    const b = makeBuf(1.02);
    const celesta = (t0, f0, amp) => {
      // Soft felt-mallet touch
      addNoiseBurst(b, t0, 0.007, "bp", f0 * 2.5, 2.0, 0.10 * amp, rand, 0.0012);
      // Warm harmonic overtones (octave + twelfth + double octave — zero clangy minor-3rd clash!)
      addModes(b, t0, [
        [f0 * 1.0, 0.42, 0.90 * amp],
        [f0 * 2.0, 0.26, 0.34 * amp],
        [f0 * 3.0, 0.14, 0.10 * amp],
        [f0 * 4.0, 0.08, 0.04 * amp]
      ], rand);
    };
    // Warm rising Dmaj9 arpeggio: D5 -> F#5 -> A5 -> E6
    celesta(0.00, 587.33, 0.72);
    celesta(0.09, 739.99, 0.78);
    celesta(0.18, 880.00, 0.86);
    celesta(0.28, 1318.51, 0.56);
    return finalize(convolveArchiveRoom(b, 0.28, 0.32, 909), 0.16, 0.82);
  },

  // 10. Calm muffled wooden latch double-knock (wrong answer — dignified, never harsh or jarring)
  thud() {
    const rand = mulberry32(1010);
    const b = makeBuf(0.25);
    const knock = (t0, amp) => {
      addModes(b, t0, [
        [108, 0.042, 0.92 * amp, 0.20],
        [218, 0.028, 0.52 * amp, 0.10],
        [440, 0.016, 0.22 * amp]
      ], rand);
      addNoiseBurst(b, t0, 0.018, "lp", 380, 1.0, 0.48 * amp, rand, 0.0015);
    };
    knock(0.0, 0.95);
    knock(0.095, 0.68);
    return finalize(convolveArchiveRoom(b, 0.16, 0.12, 1010), 0.035, 0.76);
  },

  // 11. Warm felt-lined mahogany key/switch press (pleasurable, quiet, zero fatigue)
  press() {
    const rand = mulberry32(1111);
    const b = makeBuf(0.075);
    addNoiseBurst(b, 0.0, 0.007, "bp", 1500, 1.9, 0.30, rand, 0.0008);
    addModes(b, 0.0, [
      [420, 0.016, 0.68, 0.10],
      [1120, 0.010, 0.34],
      [2200, 0.005, 0.14]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.08, 0.05, 1111), 0.015, 0.64);
  },

  // 12. Regal collegiate dawn carillon (warm lush D major resolution chord)
  escape() {
    const rand = mulberry32(1212);
    const b = makeBuf(1.55);
    const bell = (t0, f0, amp) => {
      addNoiseBurst(b, t0, 0.008, "bp", f0 * 2.8, 2.2, 0.12 * amp, rand, 0.0015);
      addModes(b, t0, [
        [f0 * 0.5, 0.68, 0.28 * amp],
        [f0 * 1.0, 0.58, 0.88 * amp],
        [f0 * 1.5, 0.34, 0.24 * amp],
        [f0 * 2.0, 0.30, 0.34 * amp],
        [f0 * 3.0, 0.15, 0.10 * amp]
      ], rand);
    };
    // Warm collegiate carillon: D5 -> F#5 -> A5 -> D6 + shimmering E6 halo
    bell(0.00, 587.33, 0.72);
    bell(0.15, 739.99, 0.76);
    bell(0.30, 880.00, 0.82);
    bell(0.46, 1174.66, 0.88);
    bell(0.62, 1318.51, 0.44);
    return finalize(convolveArchiveRoom(b, 0.32, 0.40, 1212), 0.22, 0.84);
  },

  // 13. Oiled brass clockwork vault gear-train + weighted iron bolt retract
  gear() {
    const rand = mulberry32(1313);
    const b = makeBuf(0.50);
    [0.0, 0.044, 0.084, 0.122, 0.158, 0.192, 0.224].forEach((t0, idx) => {
      const fShift = 1 + idx * 0.045;
      addNoiseBurst(b, t0, 0.009, "bp", 2200 * fShift, 2.4, 0.30, rand, 0.0007);
      addModes(b, t0, [
        [780 * fShift, 0.017, 0.44],
        [1860 * fShift, 0.012, 0.28],
        [3420 * fShift, 0.008, 0.14]
      ], rand);
    });
    // Weighted iron bolt sliding & seating cleanly at 0.26s
    addNoiseBurst(b, 0.25, 0.075, "bp", 960, 1.8, 0.28, rand, 0.008);
    addModes(b, 0.31, [
      [128, 0.062, 0.94, 0.22],
      [310, 0.042, 0.58],
      [760, 0.032, 0.38]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.18, 0.16, 1313), 0.055, 0.82);
  },

  // 14. Cozy brass signet press into warm sealing wax
  wax() {
    const rand = mulberry32(1414);
    const b = makeBuf(0.21);
    addModes(b, 0.0, [
      [92, 0.052, 0.90, 0.28],
      [184, 0.032, 0.44, 0.12],
      [380, 0.016, 0.20]
    ], rand);
    addNoiseBurst(b, 0.0, 0.026, "lp", 380, 0.9, 0.48, rand, 0.003);
    addNoiseBurst(b, 0.078, 0.022, "bp", 1350, 2.2, 0.14, rand, 0.005);
    addModes(b, 0.082, [
      [1280, 0.022, 0.18],
      [2460, 0.014, 0.10]
    ], rand);
    return finalize(convolveArchiveRoom(b, 0.14, 0.10, 1414), 0.035, 0.78);
  }
};

const audioMap = {};
let totalBytes = 0;

for (const [name, fn] of Object.entries(CUES)) {
  const samples = fn();
  const wavPath = path.join(WAV_DIR, `${name}.wav`);
  const mp3Path = path.join(MP3_DIR, `${name}.mp3`);
  writeWav(wavPath, samples);
  // Master through FFmpeg: silky warm archival roll-off + gentle body + compact 40k mono MP3
  execFileSync("ffmpeg", [
    "-y", "-v", "error",
    "-i", wavPath,
    "-af", "highpass=f=60,lowpass=f=6800,equalizer=f=260:t=q:w=1.2:g=1.8,alimiter=limit=0.90",
    "-codec:a", "libmp3lame", "-b:a", "40k", "-ac", "1", "-ar", "24000",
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
