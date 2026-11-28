import type { IAudioEngine, PluckOptions } from '../interfaces/IAudioEngine';
import type { IToneEngine } from '../interfaces/IToneEngine';

const ATTACK_SECONDS = 0.005;
const DECAY_SECONDS = 1.8;
const SILENCE_GAIN = 0.0001;
const PEAK_GAIN = 0.35;
const MIN_VELOCITY = 0.15;
const OVERTONE_RATIO = 2;
const OVERTONE_GAIN = 0.25;
const FILTER_START_MULTIPLIER = 8;
const FILTER_END_MULTIPLIER = 1.5;
const FILTER_SWEEP_SECONDS = 0.6;
const STOP_PADDING_SECONDS = 0.05;
const DEFAULT_VOLUME = 0.7;
const VOLUME_RAMP_SECONDS = 0.05;

const COMPRESSOR = {
  threshold: -18,
  knee: 12,
  ratio: 4,
  attack: 0.003,
  release: 0.25,
} as const;

/** 拉弦持續音：鋸齒波 + 微失諧三角波 + 顫音，經低通濾波。 */
const TONE = {
  gain: 0.16,
  attackTimeConstant: 0.06,
  releaseTimeConstant: 0.06,
  releaseStopSeconds: 0.4,
  glideTimeConstant: 0.03,
  detuneCents: 7,
  filterMultiplier: 4,
  filterQ: 2,
  vibratoRateHz: 5.5,
  vibratoDepthHz: 3,
} as const;

interface ToneVoice {
  readonly oscillators: readonly OscillatorNode[];
  readonly lfo: OscillatorNode;
  readonly nodes: readonly AudioNode[];
  readonly filter: BiquadFilterNode;
  readonly gain: GainNode;
}

type AudioContextConstructor = typeof AudioContext;

const getAudioContextConstructor = (): AudioContextConstructor | undefined =>
  window.AudioContext ??
  (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * 以三角波 + 泛音 + 指數衰減包絡 + 掃頻低通濾波器模擬撥弦音色。
 * 不依賴外部音檔，觸發即發聲。
 */
export class WebAudioSynth implements IAudioEngine, IToneEngine {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private volume = DEFAULT_VOLUME;
  private tone: ToneVoice | null = null;

  startTone(frequency: number): void {
    const ctx = this.context;
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;
    this.stopTone();

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.setTargetAtTime(TONE.gain, now, TONE.attackTimeConstant);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = TONE.filterQ;
    filter.frequency.setValueAtTime(frequency * TONE.filterMultiplier, now);

    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    const triangle = ctx.createOscillator();
    triangle.type = 'triangle';
    triangle.detune.value = TONE.detuneCents;
    const oscillators = [saw, triangle];

    const lfo = ctx.createOscillator();
    lfo.frequency.value = TONE.vibratoRateHz;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = TONE.vibratoDepthHz;
    lfo.connect(lfoDepth);

    for (const osc of oscillators) {
      osc.frequency.setValueAtTime(frequency, now);
      lfoDepth.connect(osc.frequency);
      osc.connect(filter);
      osc.start(now);
    }
    lfo.start(now);
    filter.connect(gain).connect(this.masterGain);

    this.tone = { oscillators, lfo, nodes: [lfoDepth], filter, gain };
  }

  setToneFrequency(frequency: number): void {
    const ctx = this.context;
    if (!ctx || !this.tone) return;
    const now = ctx.currentTime;
    for (const osc of this.tone.oscillators) {
      osc.frequency.setTargetAtTime(frequency, now, TONE.glideTimeConstant);
    }
    this.tone.filter.frequency.setTargetAtTime(
      frequency * TONE.filterMultiplier,
      now,
      TONE.glideTimeConstant,
    );
  }

  stopTone(): void {
    const ctx = this.context;
    const voice = this.tone;
    if (!ctx || !voice) return;
    this.tone = null;

    const now = ctx.currentTime;
    const stopAt = now + TONE.releaseStopSeconds;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, TONE.releaseTimeConstant);
    for (const osc of [...voice.oscillators, voice.lfo]) osc.stop(stopAt);

    voice.lfo.onended = () => {
      for (const node of [...voice.oscillators, voice.lfo, ...voice.nodes, voice.filter, voice.gain]) {
        node.disconnect();
      }
    };
  }

  unlock(): void {
    if (!this.context) {
      const Ctor = getAudioContextConstructor();
      if (!Ctor) throw new Error('此瀏覽器不支援 Web Audio API');
      this.context = new Ctor();
      this.buildGraph(this.context);
    }
    // resume() 必須在使用者手勢的同步堆疊內呼叫（iOS Safari）。
    void this.context.resume();
    this.playSilentBuffer(this.context);
  }

  pluck({ frequency, velocity }: PluckOptions): void {
    const ctx = this.context;
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const peak = PEAK_GAIN * Math.max(MIN_VELOCITY, clamp01(velocity));

    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(SILENCE_GAIN, now);
    envelope.gain.linearRampToValueAtTime(peak, now + ATTACK_SECONDS);
    envelope.gain.exponentialRampToValueAtTime(SILENCE_GAIN, now + ATTACK_SECONDS + DECAY_SECONDS);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(frequency * FILTER_START_MULTIPLIER, now);
    filter.frequency.exponentialRampToValueAtTime(
      frequency * FILTER_END_MULTIPLIER,
      now + FILTER_SWEEP_SECONDS,
    );

    const fundamental = ctx.createOscillator();
    fundamental.type = 'triangle';
    fundamental.frequency.setValueAtTime(frequency, now);

    const overtone = ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(frequency * OVERTONE_RATIO, now);
    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime(OVERTONE_GAIN, now);

    fundamental.connect(filter);
    overtone.connect(overtoneGain).connect(filter);
    filter.connect(envelope).connect(this.masterGain);

    const stopAt = now + ATTACK_SECONDS + DECAY_SECONDS + STOP_PADDING_SECONDS;
    fundamental.start(now);
    overtone.start(now);
    fundamental.stop(stopAt);
    overtone.stop(stopAt);

    fundamental.onended = () => {
      fundamental.disconnect();
      overtone.disconnect();
      overtoneGain.disconnect();
      filter.disconnect();
      envelope.disconnect();
    };
  }

  setVolume(volume: number): void {
    this.volume = clamp01(volume);
    if (this.context && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.volume,
        this.context.currentTime,
        VOLUME_RAMP_SECONDS,
      );
    }
  }

  dispose(): void {
    this.stopTone();
    this.masterGain?.disconnect();
    this.compressor?.disconnect();
    if (this.context && this.context.state !== 'closed') {
      void this.context.close();
    }
    this.context = null;
    this.masterGain = null;
    this.compressor = null;
  }

  private buildGraph(ctx: AudioContext): void {
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = COMPRESSOR.threshold;
    this.compressor.knee.value = COMPRESSOR.knee;
    this.compressor.ratio.value = COMPRESSOR.ratio;
    this.compressor.attack.value = COMPRESSOR.attack;
    this.compressor.release.value = COMPRESSOR.release;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.volume;
    this.masterGain.connect(this.compressor).connect(ctx.destination);
  }

  /** 舊版 iOS 需要實際播放一段聲音才會完全解鎖。 */
  private playSilentBuffer(ctx: AudioContext): void {
    const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    source.onended = () => source.disconnect();
  }
}
