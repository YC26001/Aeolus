interface GuideSection {
  readonly title: string;
  /** [動作, 手勢] */
  readonly rows: ReadonlyArray<readonly [string, string]>;
}

const GUIDE: readonly GuideSection[] = [
  {
    title: '演奏',
    rows: [
      ['建立', '雙手捏合，拉開後放開'],
      ['撥奏', '食指劃過琴弦'],
      ['移動', '單手捏住琴弦拖動'],
      ['刪除', '三指併攏劃過琴弦'],
      ['鎖定', '停在左上角鎖頭'],
      ['設定', '停在右上角按鈕'],
    ],
  },
  {
    title: '設定',
    rows: [
      ['點擊', '捏合'],
      ['滑桿', '捏住左右拖動'],
      ['捲動', '兩指併攏上下移動'],
    ],
  },
  {
    title: '游標',
    rows: [
      ['紅點', '可撥奏'],
      ['灰圈', '太遠，不發聲'],
      ['紅叉', '刪除中'],
    ],
  },
];

/** 操作說明（設定頁內的子頁面）：簡潔的手勢對照表。 */
export const HelpGuide = () => (
  <div className="grid flex-1 content-start gap-4 md:grid-cols-3">
    {GUIDE.map((section) => (
      <section
        key={section.title}
        className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.04] p-4 sm:p-5"
      >
        <h2 className="text-sm tracking-widest text-slate-400">{section.title}</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-base">
          {section.rows.map(([action, gesture]) => (
            <div key={action} className="contents">
              <dt className="font-medium text-sky-100">{action}</dt>
              <dd className="text-slate-300">{gesture}</dd>
            </div>
          ))}
        </dl>
      </section>
    ))}
  </div>
);
