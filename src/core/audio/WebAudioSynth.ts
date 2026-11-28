import type { IAudioEngine, PluckOptions } from '../interfaces/IAudioEngine';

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

type AudioContextConstructor = typeof AudioContext;

/**
 * Audio Session API（Safari / iOS 16.4+）。
 *   'playback'：視為媒體播放，不受 iOS 靜音開關影響（會暫停或壓低其他 App 的音樂）。
 *   'ambient' ：視為環境音，跟隨靜音開關，可與其他 App 的音樂混音。
 */
type AudioSessionType = 'auto' | 'playback' | 'transient' | 'transient-solo' | 'ambient' | 'play-and-record';

interface NavigatorWithAudioSession {
  audioSession?: { type: AudioSessionType };
}

const setAudioSessionType = (type: AudioSessionType): void => {
  const session = (navigator as NavigatorWithAudioSession).audioSession;
  if (!session) return; // 不支援的瀏覽器維持系統預設行為。
  try {
    session.type = type;
  } catch {
    // 部分版本在特定狀態下不允許切換，忽略即可。
  }
};

const getAudioContextConstructor = (): AudioContextConstructor | undefined =>
  window.AudioContext ??
  (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * 以三角波 + 泛音 + 指數衰減包絡 + 掃頻低通濾波器模擬撥弦音色。
 * 不依賴外部音檔，觸發即發聲。
 */
export class WebAudioSynth implements IAudioEngine {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private volume = DEFAULT_VOLUME;
  private ignoreSilentSwitch = true;

  setIgnoreSilentSwitch(enabled: boolean): void {
    this.ignoreSilentSwitch = enabled;
    // 已開始播放後切換也會立即生效。
    if (this.context) setAudioSessionType(enabled ? 'playback' : 'ambient');
  }

  unlock(): void {
    // 必須在建立 AudioContext 前設定，才會套用到這個音訊環境。
    setAudioSessionType(this.ignoreSilentSwitch ? 'playback' : 'ambient');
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
