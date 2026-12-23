// AURORA APEX GP — synthesised sound. No audio files exist in this game;
// every note is an oscillator shaped by a gain envelope. A small step
// sequencer loops a bright arpeggio over a bass line (the menu and race
// share it, the race just adds an engine note whose pitch tracks speed),
// and one-shot helpers voice the countdown, item roulette, drift hiss,
// boosts, bumps and the finish fanfare. Browsers only allow audio after
// a user gesture, so the context is created lazily on first interaction
// and the whole module stays silent — never erroring — until then.

const NOTE = {
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0,
  B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0,
  C6: 1046.5, E6: 1318.5, G6: 1567.98,
};

// Eight bars of driving arpeggio in C major pentatonic, written as note
// names so the tune can be read and tweaked like sheet music.
const MELODY = [
  'E5', 'G5', 'C6', 'G5', 'A5', 'G5', 'E5', 'D5',
  'E5', 'G5', 'A5', 'C6', 'A5', 'G5', 'E5', 'D5',
  'C5', 'E5', 'G5', 'E5', 'A5', 'G5', 'E5', 'C5',
  'D5', 'E5', 'G5', 'A5', 'G5', 'E5', 'D5', 'C5',
];
const BASS = ['C3', 'G3', 'A3', 'G3', 'F3', 'G3', 'C3', 'G3'];
const STEP_SECONDS = 0.155;

export class SoundBox {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.step = 0;
    this.nextStepAt = 0;
    this.musicOn = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.driftSource = null;
    this.driftGain = null;
  }

  // Create the context on a user gesture. Safe to call repeatedly.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const Factory = window.AudioContext || window.webkitAudioContext;
    if (!Factory) return false;
    try {
      this.ctx = new Factory();
    } catch {
      return false;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    this.nextStepAt = this.ctx.currentTime + 0.05;
    return true;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  tone(freq, seconds, type = 'square', volume = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const start = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), start + seconds);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    osc.connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + seconds + 0.02);
  }

  noise(seconds, volume = 0.12, filterFreq = 1200, delay = 0) {
    if (!this.ctx || this.muted) return;
    const start = this.ctx.currentTime + delay;
    const length = Math.max(1, Math.floor(this.ctx.sampleRate * seconds));
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(start);
  }

  // Advance the music sequencer. Called every animation frame; it only
  // schedules notes a little ahead of the audio clock, so frame hitches
  // never turn into tempo wobbles.
  updateMusic() {
    if (!this.ctx || !this.musicOn || this.muted) return;
    while (this.nextStepAt < this.ctx.currentTime + 0.18) {
      const delay = Math.max(0, this.nextStepAt - this.ctx.currentTime);
      const note = MELODY[this.step % MELODY.length];
      this.tone(NOTE[note], STEP_SECONDS * 0.92, 'square', 0.055, null, delay);
      if (this.step % 4 === 0) {
        const bass = BASS[Math.floor(this.step / 4) % BASS.length];
        this.tone(NOTE[bass], STEP_SECONDS * 3.6, 'triangle', 0.14, null, delay);
      }
      if (this.step % 2 === 1) this.noise(0.03, 0.018, 7000, delay);
      this.step += 1;
      this.nextStepAt += STEP_SECONDS;
    }
  }

  startMusic() {
    this.musicOn = true;
    if (this.ctx) this.nextStepAt = Math.max(this.nextStepAt, this.ctx.currentTime + 0.05);
  }

  stopMusic() {
    this.musicOn = false;
  }

  // The engine is one sawtooth through a low-pass filter. Pitch follows
  // the speed fraction; a boost adds a fifth on top so it sounds eager.
  setEngine(speedFraction, boosting) {
    if (!this.ctx) return;
    if (!this.engineOsc) {
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(filter).connect(this.engineGain).connect(this.master);
      this.engineOsc.start();
    }
    const base = 55 + speedFraction * 165 + (boosting ? 38 : 0);
    this.engineOsc.frequency.setTargetAtTime(base, this.ctx.currentTime, 0.05);
    const level = this.muted ? 0 : 0.028 + speedFraction * 0.045;
    this.engineGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.08);
  }

  silenceEngine() {
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  setDrift(active) {
    if (!this.ctx) return;
    if (active && !this.driftSource) {
      const length = this.ctx.sampleRate;
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
      this.driftSource = this.ctx.createBufferSource();
      this.driftSource.buffer = buffer;
      this.driftSource.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 2400;
      this.driftGain = this.ctx.createGain();
      this.driftGain.gain.value = 0.035;
      this.driftSource.connect(filter).connect(this.driftGain).connect(this.master);
      this.driftSource.start();
    } else if (!active && this.driftSource) {
      try { this.driftSource.stop(); } catch { /* already stopped */ }
      this.driftSource = null;
      this.driftGain = null;
    }
  }

  countdownBeep(final) {
    this.tone(final ? NOTE.C6 : NOTE.G4, final ? 0.55 : 0.22, 'square', 0.18);
  }

  rouletteTick() {
    this.tone(880 + Math.random() * 440, 0.05, 'square', 0.05);
  }

  itemReady() {
    this.tone(NOTE.E5, 0.1, 'square', 0.12);
    this.tone(NOTE.G5, 0.1, 'square', 0.12, null, 0.08);
    this.tone(NOTE.C6, 0.18, 'square', 0.14, null, 0.16);
  }

  itemFired(id) {
    if (id === 'rocket') this.noise(0.5, 0.14, 900);
    else if (id === 'thunder') { this.noise(0.7, 0.2, 300); this.tone(90, 0.6, 'sawtooth', 0.16, 40); }
    else if (id === 'comet') [0, 1, 2, 3].forEach((i) => this.tone(NOTE.C5 * (1 + i * 0.25), 0.16, 'square', 0.1, null, i * 0.07));
    else if (id === 'magnet') this.tone(300, 0.4, 'sine', 0.16, 900);
    else if (id === 'bubble') this.tone(600, 0.3, 'sine', 0.14, 1200);
    else this.tone(220, 0.25, 'sine', 0.12, 110);
  }

  boostWhoosh(tier) {
    this.noise(0.55, 0.16, tier > 1 ? 1800 : 1200);
    this.tone(tier > 1 ? 520 : 420, 0.45, 'sawtooth', 0.07, tier > 1 ? 1180 : 900);
  }

  bump() {
    this.tone(120, 0.16, 'triangle', 0.2, 60);
    this.noise(0.12, 0.1, 500);
  }

  spinOut() {
    this.tone(700, 0.7, 'square', 0.12, 140);
  }

  lapChime(finalLap) {
    this.tone(NOTE.G5, 0.14, 'square', 0.13);
    this.tone(finalLap ? NOTE.E6 : NOTE.C6, 0.3, 'square', 0.13, null, 0.12);
  }

  fanfare() {
    ['C5', 'E5', 'G5', 'C6', 'G5', 'C6'].forEach((name, i) => {
      this.tone(NOTE[name], 0.34, 'square', 0.14, null, i * 0.16);
    });
  }

  menuMove() {
    this.tone(NOTE.A4, 0.06, 'square', 0.06);
  }

  menuPick() {
    this.tone(NOTE.E5, 0.09, 'square', 0.1);
    this.tone(NOTE.A5, 0.14, 'square', 0.1, null, 0.07);
  }
}
