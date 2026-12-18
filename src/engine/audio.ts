import { DoomsdayBgmEngine } from './bgm';
import type { MissionState, MissionStep } from '../types/fleet';

export type RadioTone = 'info' | 'alert' | 'success';

export class NavalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private turbineOsc1: OscillatorNode | null = null;
  private turbineOsc2: OscillatorNode | null = null;
  private turbineGain: GainNode | null = null;
  private bgm: DoomsdayBgmEngine | null = null;
  private pendingBgmState: { state: MissionState; step: MissionStep } = {
    state: 'briefing',
    step: 1,
  };
  private muted = false;
  private started = false;
  private lastRadioAt = -10;
  private lastKillReportAt = -10;
  private lastGunAt = -10;
  private lastExplosionAt = -10;

  /**
   * Lazily initializes AudioContext and starts ambient gas-turbine + ocean wash
   * on the first user gesture.
   */
  unlock(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.48;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.16;

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      this.noiseBuffer = this.createPinkNoiseBuffer(2.0);
      this.whiteNoiseBuffer = this.createWhiteNoiseBuffer(1.5);
      this.startAmbientLoop();
      if (this.masterGain) {
        this.bgm = new DoomsdayBgmEngine(this.ctx, this.masterGain, this.noiseBuffer);
        this.bgm.setState(this.pendingBgmState.state, this.pendingBgmState.step);
      }
      this.started = true;
    } catch {
      // Ignore Web Audio errors on restricted environments
    }
  }

  setBgmState(state: MissionState, step: MissionStep): void {
    this.pendingBgmState = { state, step };
    this.bgm?.setState(state, step);
  }

  resetBgm(): void {
    this.pendingBgmState = { state: 'active', step: 1 };
    this.bgm?.reset();
  }

  private get outputNode(): AudioNode | null {
    return this.masterGain;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.48, this.ctx.currentTime, 0.05);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  private createPinkNoiseBuffer(durationSec: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink/brownish noise for natural ocean & engine rumble
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 2.8;
    }
    return buffer;
  }

  private createWhiteNoiseBuffer(durationSec: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private startAmbientLoop(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // 1. Low naval gas-turbine hum
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const humFilter = this.ctx.createBiquadFilter();
    const humGain = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.value = 54;
    osc2.type = 'triangle';
    osc2.frequency.value = 108;

    humFilter.type = 'lowpass';
    humFilter.frequency.value = 135;
    humGain.gain.value = 0.025;

    osc1.connect(humFilter);
    osc2.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(out);

    this.turbineOsc1 = osc1;
    this.turbineOsc2 = osc2;
    this.turbineGain = humGain;

    osc1.start(now);
    osc2.start(now);

    // 2. Rolling Ocean Swells (Deep surf rumble + foamy wave hiss)
    const surfSource = this.ctx.createBufferSource();
    surfSource.buffer = this.noiseBuffer;
    surfSource.loop = true;

    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 165;
    const surfGain = this.ctx.createGain();
    surfGain.gain.value = 0.06;

    const surfLfo = this.ctx.createOscillator();
    const surfLfoGain = this.ctx.createGain();
    surfLfo.frequency.value = 0.11;
    surfLfoGain.gain.value = 0.025;
    surfLfo.connect(surfLfoGain);
    surfLfoGain.connect(surfGain.gain);

    surfSource.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(out);
    surfSource.start(now);
    surfLfo.start(now);

    const waveSource = this.ctx.createBufferSource();
    waveSource.buffer = this.noiseBuffer;
    waveSource.loop = true;

    const waveFilter = this.ctx.createBiquadFilter();
    waveFilter.type = 'bandpass';
    waveFilter.frequency.value = 560;
    waveFilter.Q.value = 0.7;

    const waveGain = this.ctx.createGain();
    waveGain.gain.value = 0.04;

    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.19;
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain);
    lfoGain.connect(waveFilter.frequency);

    waveSource.connect(waveFilter);
    waveFilter.connect(waveGain);
    waveGain.connect(out);

    waveSource.start(now);
    lfo.start(now);
  }

  /** Helper: short PTT mic key click + bandpass radio static burst. */
  private triggerRadioSquelch(startTime: number, duration: number, intensity = 0.11): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.whiteNoiseBuffer) return;

    // PTT key-up mechanical click
    const clickOsc = this.ctx.createOscillator();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(2400, startTime);
    clickOsc.frequency.exponentialRampToValueAtTime(420, startTime + 0.018);

    const clickGain = this.ctx.createGain();
    clickGain.gain.setValueAtTime(intensity * 1.15, startTime);
    clickGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.022);

    clickOsc.connect(clickGain);
    clickGain.connect(out);
    clickOsc.start(startTime);
    clickOsc.stop(startTime + 0.025);

    // Bandpass-filtered VHF/UHF carrier static
    const staticSrc = this.ctx.createBufferSource();
    staticSrc.buffer = this.whiteNoiseBuffer;
    staticSrc.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1450;
    bp.Q.value = 1.65;

    const staticGain = this.ctx.createGain();
    staticGain.gain.setValueAtTime(0.001, startTime);
    staticGain.gain.linearRampToValueAtTime(intensity, startTime + 0.018);
    staticGain.gain.setValueAtTime(intensity * 0.65, startTime + Math.max(0.04, duration - 0.09));
    staticGain.gain.linearRampToValueAtTime(intensity * 1.1, startTime + Math.max(0.05, duration - 0.06));
    staticGain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    staticSrc.connect(bp);
    bp.connect(staticGain);
    staticGain.connect(out);
    staticSrc.start(startTime);
    staticSrc.stop(startTime + duration + 0.02);
  }

  /** Helper: plays a radio-bandpass-filtered tone pulse. */
  private playRadioTone(
    freq: number,
    startTime: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine',
    endFreq?: number
  ): void {
    const out = this.outputNode;
    if (!this.ctx || !out) return;

    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
    }

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1350;
    bp.Q.value = 0.9;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.setValueAtTime(volume, startTime + Math.max(0.01, duration - 0.015));
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(bp);
    bp.connect(gain);
    gain.connect(out);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  /**
   * Authentic military VHF/UHF radio transmission with PTT click, carrier static,
   * tone-specific tactical signal, and roger-beep squelch tail.
   */
  playRadioBeep(tone: RadioTone = 'info'): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastRadioAt < 0.14) return;
    this.lastRadioAt = now;

    if (tone === 'alert') {
      // Priority CIC alert over radio carrier + double roger beep
      this.triggerRadioSquelch(now, 0.56, 0.13);
      this.playRadioTone(960, now + 0.025, 0.09, 0.24, 'triangle');
      this.playRadioTone(1380, now + 0.125, 0.09, 0.26, 'triangle');
      this.playRadioTone(960, now + 0.225, 0.08, 0.22, 'triangle');
      // Sharp double roger beep
      this.playRadioTone(1860, now + 0.36, 0.045, 0.19, 'sine');
      this.playRadioTone(1860, now + 0.425, 0.055, 0.19, 'sine');
    } else if (tone === 'success') {
      // Ascending 3-note Bravo Zulu tactical confirmation + roger beep
      this.triggerRadioSquelch(now, 0.5, 0.1);
      this.playRadioTone(880, now + 0.03, 0.065, 0.18, 'sine');
      this.playRadioTone(1175, now + 0.1, 0.065, 0.2, 'sine');
      this.playRadioTone(1568, now + 0.17, 0.09, 0.22, 'sine');
      this.playRadioTone(1920, now + 0.34, 0.06, 0.17, 'sine');
    } else {
      // Standard WNC / Sonar / Radar sitrep data-chirp + roger beep
      this.triggerRadioSquelch(now, 0.42, 0.095);
      this.playRadioTone(1240, now + 0.03, 0.055, 0.17, 'sine', 1520);
      this.playRadioTone(1040, now + 0.11, 0.06, 0.14, 'triangle');
      this.playRadioTone(1760, now + 0.27, 0.055, 0.16, 'sine');
    }
  }

  /** Crisp target-neutralized / kill-feed tactical reporting confirmation. */
  playKillReport(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastKillReportAt < 0.16) return;
    this.lastKillReportAt = now;

    this.triggerRadioSquelch(now, 0.34, 0.09);
    this.playRadioTone(1320, now + 0.025, 0.055, 0.2, 'sine');
    this.playRadioTone(1760, now + 0.095, 0.075, 0.22, 'sine');
    this.playRadioTone(2093, now + 0.21, 0.045, 0.15, 'sine');
  }

  /** WNC mission sortie deployment chime over tactical net. */
  playMissionStart(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;

    this.triggerRadioSquelch(now, 0.62, 0.11);
    this.playRadioTone(587.33, now + 0.04, 0.11, 0.22, 'triangle');
    this.playRadioTone(880, now + 0.16, 0.12, 0.24, 'triangle');
    this.playRadioTone(1174.66, now + 0.29, 0.16, 0.25, 'sine');
    this.playRadioTone(1760, now + 0.49, 0.055, 0.17, 'sine');
  }

  /** Mission victory fanfare & WNC confirmation. */
  playMissionVictory(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;

    this.triggerRadioSquelch(now, 0.85, 0.11);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playRadioTone(freq, now + 0.04 + idx * 0.11, 0.16, 0.24, 'triangle');
    });
    this.playRadioTone(1920, now + 0.68, 0.065, 0.18, 'sine');
  }

  /** Mission failed critical alarm & radio carrier drop. */
  playMissionFailed(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;

    this.triggerRadioSquelch(now, 0.78, 0.15);
    this.playRadioTone(520, now + 0.03, 0.22, 0.26, 'sawtooth', 320);
    this.playRadioTone(390, now + 0.28, 0.34, 0.26, 'sawtooth', 180);
  }

  /** Tactical HUD/system engagement click or cooldown-recharging warning buzz. */
  playSystemReport(status: 'ready' | 'cooldown'): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;

    if (status === 'cooldown') {
      for (let i = 0; i < 2; i++) {
        const t = now + i * 0.095;
        this.playRadioTone(340, t, 0.065, 0.18, 'sawtooth', 260);
      }
      return;
    }

    this.playRadioTone(1480, now, 0.04, 0.14, 'sine', 1840);
  }

  /** Mechanical AK-630 rotary cannon BRRRRRT burst. */
  playCiwsBurst(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1250;
    filter.Q.value = 1.4;

    // Rapid 38 Hz rotary gating
    const gate = this.ctx.createGain();
    gate.gain.setValueAtTime(0.01, now);

    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = 38;
    const oscGain = this.ctx.createGain();
    oscGain.gain.value = 0.28;
    osc.connect(oscGain);
    oscGain.connect(gate.gain);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.5, now + 0.04);
    env.gain.setValueAtTime(0.5, now + 0.55);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

    src.connect(filter);
    filter.connect(gate);
    gate.connect(env);
    env.connect(out);

    src.start(now);
    osc.start(now);
    src.stop(now + 0.78);
    osc.stop(now + 0.78);
  }

  /** DRDO EW Jammer electromagnetic pulse. */
  playEwJammer(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.35);
    osc.frequency.exponentialRampToValueAtTime(180, now + 1.1);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 1.2);
  }

  /** Kavach chaff rocket launch pop & fizz. */
  playKavachPop(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // Pop thump
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.16);
    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.42, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(oscGain);
    oscGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.2);

    // Chaff burst hiss (crisp white noise)
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const hissGain = this.ctx.createGain();
    hissGain.gain.setValueAtTime(0.001, now + 0.12);
    hissGain.gain.linearRampToValueAtTime(0.26, now + 0.18);
    hissGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    src.connect(filter);
    filter.connect(hissGain);
    hissGain.connect(out);
    src.start(now + 0.1);
    src.stop(now + 0.8);
  }

  /** Resonant naval sonar PING. */
  playSonarPing(urgent = false): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = urgent ? 1480 : 1240;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.96, now + 0.45);

    const overtone = this.ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(baseFreq * 2.02, now);

    const overGain = this.ctx.createGain();
    overGain.gain.setValueAtTime(0.001, now);
    overGain.gain.linearRampToValueAtTime(0.04, now + 0.01);
    overGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(urgent ? 0.22 : 0.15, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

    const delay = this.ctx.createDelay(0.6);
    delay.delayTime.setValueAtTime(0.24, now);
    const echoFilter = this.ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.setValueAtTime(1500, now);
    const feedback = this.ctx.createGain();
    feedback.gain.setValueAtTime(0.28, now);
    const echoOut = this.ctx.createGain();
    echoOut.gain.setValueAtTime(0.45, now);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(out);
    gain.connect(out);
    gain.connect(delay);
    delay.connect(echoFilter);
    echoFilter.connect(feedback);
    feedback.connect(delay);
    echoFilter.connect(echoOut);
    echoOut.connect(out);
    osc.start(now);
    overtone.start(now);
    osc.stop(now + 0.68);
    overtone.stop(now + 0.25);
  }

  /** Cruise missile inbound whoosh. */
  playMissileWhoosh(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.45);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.9);
    filter.Q.value = 2.0;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(now);
    src.stop(now + 1.0);
  }

  /** Heavy 76mm OTO Melara naval deck gun: supersonic crack + deep cannon boom + breech echo. */
  playDeckGun(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastGunAt < 0.05) return;
    this.lastGunAt = now;

    // Deep chest-thumping cannon boom
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.28);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.7, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(oscGain);
    oscGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.34);

    // High-energy supersonic muzzle crack
    const crackSrc = this.ctx.createBufferSource();
    crackSrc.buffer = this.whiteNoiseBuffer;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime(2200, now);
    crackFilter.frequency.exponentialRampToValueAtTime(320, now + 0.22);
    crackFilter.Q.value = 0.85;

    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.55, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    crackSrc.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(out);
    crackSrc.start(now);
    crackSrc.stop(now + 0.26);

    // Metallic breech clank
    const clank = this.ctx.createOscillator();
    clank.type = 'square';
    clank.frequency.setValueAtTime(420, now + 0.06);
    clank.frequency.exponentialRampToValueAtTime(140, now + 0.14);
    const clankGain = this.ctx.createGain();
    clankGain.gain.setValueAtTime(0.12, now + 0.06);
    clankGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    clank.connect(clankGain);
    clankGain.connect(out);
    clank.start(now + 0.06);
    clank.stop(now + 0.16);
  }

  /** Supersonic BrahMos VLS booster ignition roar. */
  playBrahMosLaunch(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(240, now);
    filter.frequency.exponentialRampToValueAtTime(1850, now + 0.35);
    filter.frequency.exponentialRampToValueAtTime(420, now + 1.1);
    filter.Q.value = 1.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.6, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(now);
    src.stop(now + 1.25);

    const sub = this.ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(95, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.6);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.32, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    sub.connect(subGain);
    subGain.connect(out);
    sub.start(now);
    sub.stop(now + 0.68);
  }

  /** Crisp hit-marker / metallic target hit chime. */
  playHitMarker(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1920, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.08);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /** Shell water splash plume SFX. */
  playWaterSplash(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(380, now + 0.32);
    filter.Q.value = 1.1;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(now);
    src.stop(now + 0.36);
  }

  /** Speed-reactive naval gas-turbine pitch & rumble. */
  setTurbineSpeed(speedNorm: number): void {
    if (!this.ctx || !this.turbineOsc1 || !this.turbineOsc2 || !this.turbineGain) return;
    const clamped = Math.max(0, Math.min(1.5, speedNorm));
    const baseFreq = 48 + clamped * 26;
    const now = this.ctx.currentTime;
    this.turbineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.15);
    this.turbineOsc2.frequency.setTargetAtTime(baseFreq * 2, now, 0.15);
    this.turbineGain.gain.setTargetAtTime(0.045 + clamped * 0.03, now, 0.15);
  }

  /** Metallic hull impact thud when a tanker or player ship is struck. */
  playHullImpact(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.35);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  /** Tactical bridge alarm chime for missile lock / critical hull damage. */
  playBridgeAlarm(): void {
    const out = this.outputNode;
    if (!this.ctx || !out || this.muted) return;
    const now = this.ctx.currentTime;

    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.18;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.setValueAtTime(660, t + 0.08);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.16);
    }
  }

  /** Deep surface or underwater mine detonation. */
  playExplosion(underwater = false): void {
    const out = this.outputNode;
    if (!this.ctx || !out || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastExplosionAt < 0.05) return;
    this.lastExplosionAt = now;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(underwater ? 95 : 135, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.65);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.6, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(subGain);
    subGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.75);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(underwater ? 280 : 850, now);
    filter.frequency.exponentialRampToValueAtTime(90, now + 0.8);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.5, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(out);
    src.start(now);
    src.stop(now + 0.9);
  }

  dispose(): void {
    if (this.bgm) {
      this.bgm.dispose();
      this.bgm = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
