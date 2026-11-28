/**
 * 音階定義。新增音階只需在 SCALES 陣列加入新項目（OCP），
 * 物理核心與控制器不需要任何修改。
 */
export interface Note {
  readonly name: string;
  readonly frequency: number;
}

export interface Scale {
  readonly id: string;
  readonly label: string;
  readonly notes: readonly Note[];
}

const A4_MIDI = 69;
const A4_FREQUENCY = 440;
const SEMITONES_PER_OCTAVE = 12;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const MIDI_OCTAVE_OFFSET = 1;

/** 十二平均律：MIDI 編號轉頻率。 */
export const midiToFrequency = (midi: number): number =>
  A4_FREQUENCY * Math.pow(2, (midi - A4_MIDI) / SEMITONES_PER_OCTAVE);

const midiToName = (midi: number): string => {
  const octave = Math.floor(midi / SEMITONES_PER_OCTAVE) - MIDI_OCTAVE_OFFSET;
  return `${NOTE_NAMES[midi % SEMITONES_PER_OCTAVE]}${octave}`;
};

/** 頻率轉最接近的音名（例如 440 → A4）。 */
export const frequencyToNoteName = (frequency: number): string =>
  midiToName(
    Math.round(A4_MIDI + SEMITONES_PER_OCTAVE * Math.log2(frequency / A4_FREQUENCY)),
  );

/** 依根音與音程（半音數）產生音符列表。 */
const buildScale = (rootMidi: number, intervals: readonly number[]): Note[] =>
  intervals.map((interval) => {
    const midi = rootMidi + interval;
    return { name: midiToName(midi), frequency: midiToFrequency(midi) };
  });

const C4_MIDI = 60;

export const SCALES: readonly Scale[] = [
  {
    id: 'c-major-pentatonic',
    label: 'C 大調五聲',
    // C D E G A C D E
    notes: buildScale(C4_MIDI, [0, 2, 4, 7, 9, 12, 14, 16]),
  },
  {
    id: 'c-major',
    label: 'C 自然大調',
    // C D E F G A B C
    notes: buildScale(C4_MIDI, [0, 2, 4, 5, 7, 9, 11, 12]),
  },
  {
    id: 'miyako-bushi',
    label: '日本都節音階',
    // 都節音階（Miyako-bushi）：1 ♭2 4 5 ♭6，延伸至高八度
    notes: buildScale(C4_MIDI, [0, 1, 5, 7, 8, 12, 13, 17]),
  },
];

export const DEFAULT_SCALE_ID = SCALES[0].id;

export const findScale = (id: string): Scale => SCALES.find((scale) => scale.id === id) ?? SCALES[0];
