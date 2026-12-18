import type { MissionState, MissionStep } from '../types/fleet';

const TENSION_CHORD_NOTES = [
  [146.83, 220.0, 261.63, 329.63], // Dm9 (D3, A3, C4, E4)
  [146.83, 220.0, 293.66, 349.23], // Dm (D3, A3, D4, F4)
  [130.81, 196.0, 261.63, 329.63], // C6/sus (C3, G3, C4, E4)
  [116.54, 174.61, 220.0, 293.66], // Bbmaj7 (Bb2, F3, A3, D4)
];
const SPARSE_PING_FREQS = [587.33, 659.25, 698.46, 880.0]; // D5, E5, F5, A5

// Exact trimmed segment windows (seconds) for public/audio/*.mp3
const TRACK_SEGMENTS = {
  ambient: { url: '/audio/ambient.mp3', loopStart: 12.0, loopEnd: 40.0 }, // 28s steady drone
  combat: { url: '/audio/combat.mp3', loopStart: 24.0, loopEnd: 66.0 },   // 42s high-energy loop
  victory: { url: '/audio/victory.mp3', offset: 15.0, duration: 11.5 },   // 11.5s climactic fanfare
} as const;

export class DoomsdayBgmEngine {
  private ctx: AudioContext;
  private bgmGain: GainNode;
  private compressor: DynamicsCompressorNode;

  // MP3 Track Bus & Buffers
  private mp3Bus: GainNode;
  private ambientGain: GainNode;
  private combatGain: GainNode;
  private ambientBuffer: AudioBuffer | null = null;
  private combatBuffer: AudioBuffer | null = null;
  private victoryBuffer: AudioBuffer | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private combatSource: AudioBufferSourceNode | null = null;
  private victorySource: AudioBufferSourceNode | null = null;
  private usingMp3Tracks = false;

  // Procedural fallback atmospheric layers
  private droneOsc1: OscillatorNode;
  private droneOsc2: OscillatorNode;
  private subOsc: OscillatorNode;
  private droneFilter: BiquadFilterNode;
  private droneLfo: OscillatorNode;
  private droneLfoGain: GainNode;
  private droneGain: GainNode;

  private windSource: AudioBufferSourceNode;
  private windGain: GainNode;

  // Delay echo bus for sparse tactical sonar/arp pings
  private pingSend: GainNode;
  private delayNode: DelayNode;
  private delayFeedback: GainNode;

  // Lookahead scheduler state (used only when procedural fallback is active)
  private schedulerId: number | null = null;
  private nextBeatTime = 0;
  private beatIndex = 0;

  private missionState: MissionState = 'briefing';
  private missionStep: MissionStep = 1;
  private paused = false;
  private disposed = false;

  constructor(ctx: AudioContext, destination: AudioNode, pinkNoiseBuffer: AudioBuffer) {
    this.ctx = ctx;
    const now = ctx.currentTime;

    // Master BGM bus: DynamicsCompressor -> bgmGain -> NavalAudioEngine masterGain
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.006;
    this.compressor.release.value = 0.2;

    this.bgmGain = ctx.createGain();
    this.bgmGain.gain.setValueAtTime(0.21, now);

    this.compressor.connect(this.bgmGain);
    this.bgmGain.connect(destination);

    // MP3 track gains (routed directly to bgmGain -> masterGain)
    this.mp3Bus = ctx.createGain();
    this.mp3Bus.gain.setValueAtTime(1.0, now);
    this.mp3Bus.connect(this.bgmGain);

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.setValueAtTime(0.0001, now);
    this.ambientGain.connect(this.mp3Bus);

    this.combatGain = ctx.createGain();
    this.combatGain.gain.setValueAtTime(0.0001, now);
    this.combatGain.connect(this.mp3Bus);

    // 1. Procedural Fallback: Warm Sub-Bass + Cinematic Minor Pad Drone
    this.droneOsc1 = ctx.createOscillator();
    this.droneOsc1.type = 'triangle';
    this.droneOsc1.frequency.setValueAtTime(73.42, now);
    this.droneOsc1.detune.setValueAtTime(-6, now);

    this.droneOsc2 = ctx.createOscillator();
    this.droneOsc2.type = 'sawtooth';
    this.droneOsc2.frequency.setValueAtTime(110.0, now);
    this.droneOsc2.detune.setValueAtTime(6, now);

    this.subOsc = ctx.createOscillator();
    this.subOsc.type = 'sine';
    this.subOsc.frequency.setValueAtTime(36.71, now);

    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.setValueAtTime(220, now);
    this.droneFilter.Q.setValueAtTime(1.1, now);

    this.droneLfo = ctx.createOscillator();
    this.droneLfo.type = 'sine';
    this.droneLfo.frequency.setValueAtTime(0.09, now);

    this.droneLfoGain = ctx.createGain();
    this.droneLfoGain.gain.setValueAtTime(42, now);
    this.droneLfo.connect(this.droneLfoGain);
    this.droneLfoGain.connect(this.droneFilter.frequency);

    this.droneGain = ctx.createGain();
    this.droneGain.gain.setValueAtTime(0.0001, now);

    this.droneOsc1.connect(this.droneFilter);
    this.droneOsc2.connect(this.droneFilter);
    this.subOsc.connect(this.droneFilter);
    this.droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.compressor);

    this.droneOsc1.start(now);
    this.droneOsc2.start(now);
    this.subOsc.start(now);
    this.droneLfo.start(now);

    // 2. Soft Storm Wind Bed (procedural fallback)
    this.windSource = ctx.createBufferSource();
    this.windSource.buffer = pinkNoiseBuffer;
    this.windSource.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(430, now);
    windFilter.Q.setValueAtTime(0.85, now);

    this.windGain = ctx.createGain();
    this.windGain.gain.setValueAtTime(0.0001, now);

    this.windSource.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.compressor);
    this.windSource.start(now);

    // 3. Tactical Sonar / Tension Ping Delay Bus (procedural fallback)
    this.pingSend = ctx.createGain();
    this.pingSend.gain.setValueAtTime(0.9, now);

    this.delayNode = ctx.createDelay(1.0);
    this.delayNode.delayTime.setValueAtTime(0.34, now);

    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.setValueAtTime(0.34, now);

    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.setValueAtTime(1050, now);

    this.pingSend.connect(this.compressor);
    this.pingSend.connect(this.delayNode);
    this.delayNode.connect(delayFilter);
    delayFilter.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    delayFilter.connect(this.compressor);

    // Start procedural scheduler as fallback while MP3s load
    this.nextBeatTime = now + 0.08;
    this.schedulerId = window.setInterval(() => this.scheduleLoop(), 75);

    // Load & decode MP3 tracks asynchronously
    void this.loadMp3Tracks();
  }

  private async fetchDecode(url: string): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      if (this.disposed) return null;
      return await this.ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  private async loadMp3Tracks(): Promise<void> {
    const [ambientBuf, combatBuf, victoryBuf] = await Promise.all([
      this.fetchDecode(TRACK_SEGMENTS.ambient.url),
      this.fetchDecode(TRACK_SEGMENTS.combat.url),
      this.fetchDecode(TRACK_SEGMENTS.victory.url),
    ]);

    if (this.disposed) return;

    this.victoryBuffer = victoryBuf;

    // Only switch to MP3 loops if both main beds decoded cleanly
    if (!ambientBuf || !combatBuf) {
      return;
    }

    this.ambientBuffer = ambientBuf;
    this.combatBuffer = combatBuf;
    this.usingMp3Tracks = true;

    // Stop procedural scheduler and gently silence procedural beds
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }

    const now = this.ctx.currentTime;
    this.droneGain.gain.setTargetAtTime(0.0001, now, 0.25);
    this.windGain.gain.setTargetAtTime(0.0001, now, 0.25);

    // Route MP3s at unity through bgmGain so ambient/combat gains reflect exact mix
    if (!this.paused) {
      this.bgmGain.gain.setTargetAtTime(1.0, now, 0.15);
    }

    if (this.missionState === 'active' && this.missionStep === 3) {
      this.startMp3Loops(now);
    }
    this.applyMp3MixForState(now);
  }

  private startMp3Loops(startTime: number): void {
    if (!this.ambientBuffer || !this.combatBuffer) return;

    // Clean up any prior loop nodes
    this.stopMp3Loops();

    const amb = this.ctx.createBufferSource();
    amb.buffer = this.ambientBuffer;
    amb.loop = true;
    const ambStart = Math.min(TRACK_SEGMENTS.ambient.loopStart, Math.max(0, this.ambientBuffer.duration - 2));
    const ambEnd = Math.min(TRACK_SEGMENTS.ambient.loopEnd, this.ambientBuffer.duration);
    amb.loopStart = ambStart;
    amb.loopEnd = ambEnd > ambStart + 1 ? ambEnd : this.ambientBuffer.duration;
    amb.connect(this.ambientGain);
    amb.start(startTime, ambStart);
    this.ambientSource = amb;

    const cmb = this.ctx.createBufferSource();
    cmb.buffer = this.combatBuffer;
    cmb.loop = true;
    const cmbStart = Math.min(TRACK_SEGMENTS.combat.loopStart, Math.max(0, this.combatBuffer.duration - 2));
    const cmbEnd = Math.min(TRACK_SEGMENTS.combat.loopEnd, this.combatBuffer.duration);
    cmb.loopStart = cmbStart;
    cmb.loopEnd = cmbEnd > cmbStart + 1 ? cmbEnd : this.combatBuffer.duration;
    cmb.connect(this.combatGain);
    cmb.start(startTime, cmbStart);
    this.combatSource = cmb;
  }

  private stopMp3Loops(): void {
    for (const src of [this.ambientSource, this.combatSource]) {
      if (src) {
        try {
          src.stop();
          src.disconnect();
        } catch {
          // Ignore already-stopped nodes
        }
      }
    }
    this.ambientSource = null;
    this.combatSource = null;
  }

  private stopVictoryOneShot(): void {
    if (this.victorySource) {
      try {
        this.victorySource.stop();
        this.victorySource.disconnect();
      } catch {
        // Ignore already-stopped node
      }
      this.victorySource = null;
    }
  }

  private applyMp3MixForState(now: number): void {
    if (!this.usingMp3Tracks) return;

    if (this.missionState === 'active' && this.missionStep === 3) {
      this.ambientGain.gain.setTargetAtTime(0.14, now, 0.35);
      this.combatGain.gain.setTargetAtTime(0.42, now, 0.4);
    } else if (this.missionState === 'victory') {
      // Fade out both loops over ~0.3s, pause ~150ms, then play victory.mp3 once
      this.ambientGain.gain.cancelScheduledValues(now);
      this.combatGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.setValueAtTime(Math.max(this.ambientGain.gain.value, 0.0001), now);
      this.combatGain.gain.setValueAtTime(Math.max(this.combatGain.gain.value, 0.0001), now);
      this.ambientGain.gain.linearRampToValueAtTime(0.0001, now + 0.3);
      this.combatGain.gain.linearRampToValueAtTime(0.0001, now + 0.3);
      this.triggerVictoryOneShot(now + 0.45);
    } else {
      // Silent in briefing, early phases (step 1-2), and failed
      this.ambientGain.gain.setTargetAtTime(0.0001, now, 0.25);
      this.combatGain.gain.setTargetAtTime(0.0001, now, 0.25);
    }
  }

  private triggerVictoryOneShot(startAt: number): void {
    this.stopVictoryOneShot();
    if (!this.victoryBuffer) {
      this.triggerVictoryResolve();
      return;
    }

    const dur = this.victoryBuffer.duration;
    const offset = Math.min(TRACK_SEGMENTS.victory.offset, Math.max(0, dur - 2));
    const playDur = Math.min(TRACK_SEGMENTS.victory.duration, dur - offset);

    const src = this.ctx.createBufferSource();
    src.buffer = this.victoryBuffer;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(0.42, startAt + 0.12);
    gain.gain.setValueAtTime(0.42, startAt + Math.max(0.2, playDur - 1.5));
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + playDur);

    src.connect(gain);
    gain.connect(this.mp3Bus);
    src.start(startAt, offset, playDur);
    this.victorySource = src;
  }

  /** Smoothly crossfades BGM intensity and tempo based on mission state & step. */
  setState(missionState: MissionState, missionStep: MissionStep): void {
    if (this.disposed) return;
    const prevState = this.missionState;
    const stateChanged = prevState !== missionState || this.missionStep !== missionStep;
    this.missionState = missionState;
    this.missionStep = missionStep;

    const now = this.ctx.currentTime;
    const shouldPause = missionState === 'paused';
    if (shouldPause !== this.paused) {
      this.paused = shouldPause;
      const activeGain = this.usingMp3Tracks ? 1.0 : 0.21;
      this.bgmGain.gain.setTargetAtTime(shouldPause ? 0.0001 : activeGain, now, 0.08);
      if (!shouldPause) {
        this.nextBeatTime = now + 0.06;
      }
    }

    if (!stateChanged) return;

    if (this.usingMp3Tracks) {
      if (missionState === 'active' && missionStep === 3 && !this.combatSource) {
        this.startMp3Loops(now);
      }
      this.applyMp3MixForState(now);
      return;
    }

    if (missionState === 'active' && missionStep === 3) {
      this.droneOsc1.frequency.setTargetAtTime(73.42, now, 0.3);
      this.droneOsc2.frequency.setTargetAtTime(110.0, now, 0.3);
      this.subOsc.frequency.setTargetAtTime(36.71, now, 0.3);
      this.droneFilter.frequency.setTargetAtTime(360, now, 0.7);
      this.droneLfoGain.gain.setTargetAtTime(90, now, 0.5);
      this.droneGain.gain.setTargetAtTime(0.4, now, 0.4);
      this.windGain.gain.setTargetAtTime(0.05, now, 0.5);
    } else if (missionState === 'victory') {
      this.triggerVictoryResolve();
    } else if (missionState === 'failed') {
      this.triggerDefeatDrop();
    } else {
      this.droneGain.gain.setTargetAtTime(0.0001, now, 0.2);
      this.windGain.gain.setTargetAtTime(0.0001, now, 0.2);
    }
  }

  /** Resets beat phase and stops any active loops/one-shots cleanly on mission restart. */
  reset(): void {
    if (this.disposed) return;
    this.stopMp3Loops();
    this.stopVictoryOneShot();
    this.beatIndex = 0;
    this.nextBeatTime = this.ctx.currentTime + 0.06;
    this.setState('active', 1);
  }

  private scheduleLoop(): void {
    if (
      this.disposed ||
      this.paused ||
      this.usingMp3Tracks ||
      this.missionState !== 'active' ||
      this.missionStep !== 3
    ) {
      return;
    }
    if (this.ctx.state !== 'running') return;

    const lookAhead = 0.18;
    const bpm = this.missionStep === 3 ? 106 : 88;
    const eighthSec = 60 / bpm / 2;

    this.nextBeatTime = Math.max(this.nextBeatTime, this.ctx.currentTime);
    while (this.nextBeatTime < this.ctx.currentTime + lookAhead) {
      this.scheduleStep(this.nextBeatTime, this.beatIndex);
      this.nextBeatTime += eighthSec;
      this.beatIndex += 1;
    }
  }

  private scheduleStep(time: number, step: number): void {
    const isDownbeat = step % 2 === 0;
    const isMeasureStart = step % 8 === 0;
    const isPhraseStart = step % 16 === 0;

    if (isDownbeat) {
      const accent = isMeasureStart ? 1.0 : step % 4 === 0 ? 0.78 : 0.55;
      this.triggerWarDrum(time, accent);
      const bassNote = step % 16 >= 12 ? 116.54 : step % 16 >= 8 ? 130.81 : 146.83;
      this.triggerWarmBassPulse(time, bassNote, 0.14 * accent);
    } else if (this.missionStep === 3 && step % 4 === 3) {
      this.triggerWarDrum(time, 0.38);
    }

    if (isPhraseStart) {
      const chordIdx = Math.floor(step / 16) % TENSION_CHORD_NOTES.length;
      const barSec = (60 / (this.missionStep === 3 ? 106 : 88)) * 4;
      this.triggerMinorPadChord(time, TENSION_CHORD_NOTES[chordIdx], barSec * 1.9);
    }

    if (this.missionStep >= 2 && step % 8 === 4) {
      const noteFreq = SPARSE_PING_FREQS[(step >> 3) % SPARSE_PING_FREQS.length];
      this.triggerTensionPing(time, noteFreq, this.missionStep === 3 ? 0.08 : 0.06);
    }
  }

  private triggerWarDrum(time: number, accent: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.22);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.36 * accent, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.34);

    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(time);
    osc.stop(time + 0.36);
  }

  private triggerWarmBassPulse(time: number, freq: number, volume: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 0.5, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(310, time);
    filter.frequency.exponentialRampToValueAtTime(135, time + 0.28);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.3);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    osc.start(time);
    osc.stop(time + 0.32);
  }

  private triggerMinorPadChord(time: number, notes: number[], durationSec: number): void {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, time);
    filter.frequency.linearRampToValueAtTime(640, time + durationSec * 0.45);
    filter.frequency.linearRampToValueAtTime(320, time + durationSec);

    const chordGain = this.ctx.createGain();
    chordGain.gain.setValueAtTime(0.001, time);
    chordGain.gain.linearRampToValueAtTime(0.065, time + 0.65);
    chordGain.gain.exponentialRampToValueAtTime(0.001, time + durationSec);

    filter.connect(chordGain);
    chordGain.connect(this.compressor);

    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(notes[i], time);
      osc.detune.setValueAtTime(i % 2 === 0 ? -4 : 4, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + durationSec + 0.05);
    }
  }

  private triggerTensionPing(time: number, freq: number, volume: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.32);

    osc.connect(gain);
    gain.connect(this.pingSend);
    osc.start(time);
    osc.stop(time + 0.35);
  }

  private triggerVictoryResolve(): void {
    const now = this.ctx.currentTime;
    this.droneFilter.frequency.setTargetAtTime(290, now, 0.8);
    this.droneGain.gain.setTargetAtTime(0.08, now, 1.4);

    for (const freq of [146.83, 220.0, 369.99]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.5);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 4.4);

      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 4.5);
    }
  }

  private triggerDefeatDrop(): void {
    const now = this.ctx.currentTime;
    this.droneOsc1.frequency.setTargetAtTime(24.0, now, 0.9);
    this.droneOsc2.frequency.setTargetAtTime(36.0, now, 0.9);
    this.subOsc.frequency.setTargetAtTime(24.0, now, 0.9);
    this.droneFilter.frequency.setTargetAtTime(75, now, 0.9);
    this.droneGain.gain.setTargetAtTime(0.04, now, 1.5);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    this.stopMp3Loops();
    this.stopVictoryOneShot();
    try {
      this.droneOsc1.stop();
      this.droneOsc2.stop();
      this.subOsc.stop();
      this.droneLfo.stop();
      this.windSource.stop();
    } catch {
      // Ignore already-stopped nodes
    }
    this.bgmGain.disconnect();
  }
}
