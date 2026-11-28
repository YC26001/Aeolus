interface GuideItem {
  readonly title: string;
  readonly body: string;
}

interface GuideSection {
  readonly title: string;
  readonly items: readonly GuideItem[];
}

const GUIDE: readonly GuideSection[] = [
  {
    title: '演奏畫面',
    items: [
      {
        title: '建立琴弦',
        body: '雙手各用拇指與食指捏合，拉開到想要的長度後放開。虛線預覽會顯示音名；越長音越低，太短（灰色）不會建立。',
      },
      { title: '撥奏', body: '食指劃過琴弦。' },
      { title: '移動', body: '單手在琴弦旁捏住，拖到新位置後放開。' },
      {
        title: '刪除',
        body: '食指、中指、無名指伸直併攏，小指彎起，劃過琴弦。游標變成紅色叉圈表示正在刪除。',
      },
      {
        title: '鎖定',
        body: '手停在左上角鎖頭 1.5 秒切換。鎖起時只能撥奏，避免演奏時誤建或誤刪琴弦。',
      },
      { title: '開啟設定', body: '手停在右上角按鈕 2 秒。' },
    ],
  },
  {
    title: '設定畫面',
    items: [
      { title: '點擊', body: '食指移到按鈕上（游標會被吸過去、按鈕外框亮起），捏合即點擊。' },
      { title: '滑桿', body: '捏住滑桿後左右移動。' },
      {
        title: '捲動',
        body: '食指與中指併攏、無名指與小指彎起，上下移動。移得比較遠時會自動持續捲動，回到起點附近就停。',
      },
      { title: '關閉設定', body: '手停在右上角按鈕 2 秒。' },
    ],
  },
  {
    title: '游標代表的意思',
    items: [
      { title: '紅點', body: '可以撥奏。' },
      { title: '灰色空心圈', body: '手離鏡頭太遠，劃過不會發聲（可在「撥弦距離」調整）。' },
      { title: '藍色圓環', body: '捏合中。' },
      { title: '紅色叉圈', body: '刪除手勢。' },
      { title: '上下箭頭', body: '設定畫面捲動中。' },
    ],
  },
  {
    title: '小技巧',
    items: [
      {
        title: '校正撥弦距離',
        body: '把手放在最近的位置，用同一隻手捏合「設為最近」；再移到最遠的位置，捏合「設為最遠」。',
      },
      {
        title: '自動保存',
        body: '琴弦與設定會保存在這台裝置，下次開啟時還原。iPhone 上 Safari 與主畫面 App 各自保存。',
      },
    ],
  },
];

/** 操作說明（設定頁內的子頁面）。內容為純文字，可用兩指併攏捲動。 */
export const HelpGuide = () => (
  <div className="grid flex-1 content-start gap-4 md:grid-cols-2">
    {GUIDE.map((section) => (
      <section
        key={section.title}
        className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.04] p-4 sm:p-5"
      >
        <h2 className="text-sm tracking-widest text-slate-400">{section.title}</h2>
        <dl className="flex flex-col gap-3">
          {section.items.map((item) => (
            <div key={item.title}>
              <dt className="text-base font-medium text-sky-100">{item.title}</dt>
              <dd className="mt-0.5 text-sm leading-relaxed text-slate-300">{item.body}</dd>
            </div>
          ))}
        </dl>
      </section>
    ))}
  </div>
);
