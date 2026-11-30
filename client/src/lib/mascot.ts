/** 同一原创角色的四种表现，原图保留透明通道，供头像和项目图标使用。 */
export const MASCOT_VARIANTS = [
  {
    id: "anime",
    number: "01",
    label: "少女 · 2D",
    english: "THE ORIGINAL",
    title: "把灵感，轻轻画出来。",
    description: "清澈的翠绿眼瞳、薄荷挑染高侧马尾与画笔发簪，身着奶油画室小披肩与鼠尾草绿百褶裙，手执微光数位笔陪你探索无限画布。",
    detail: "全新重绘的精致 2D 立绘，适合品牌展示、项目介绍与个人头像。",
    source: "/mascot/aidraw-girl-2d-v2.png",
    accent: "sage"
  },
  {
    id: "chibi",
    number: "02",
    label: "Q 版",
    english: "LITTLE COMPANION",
    title: "小小一只，装着大大的灵感。",
    description: "把新版画师少女收进灵巧的 Q 版全身比例，贝雷帽叠层徽记、侧马尾、彩笔腰袋与数位笔依然一眼可认。",
    detail: "轻巧灵动的 Q 版形象，适合项目头像、小尺寸展示与可爱贴纸。",
    source: "/mascot/aidraw-girl-chibi-v2.png",
    accent: "cream"
  },
  {
    id: "face",
    number: "03",
    label: "坨坨脸",
    english: "A LITTLE EXPRESSION",
    title: "今天，也有一点小得意。",
    description: "软糯的糯米团子脸颊配上小得意斜眼笑，一手戳脸、一侧点着微光数位笔，一眼就能认出这位绘画少女。",
    detail: "轮廓集中、表情鲜明，适合应用图标、聊天头像与表情贴纸。",
    source: "/mascot/aidraw-girl-face-v2.png",
    accent: "peach"
  },
  {
    id: "live2d",
    number: "04",
    label: "Live2D",
    english: "DRAWN TO LIFE",
    title: "让画里的她，轻轻回应你。",
    description: "完整沿用新版 2D 原画的笔触与神情，用 Live2D 呈现自然的呼吸、笑眼眨眼、侧马尾轻摆与目光跟随。",
    detail: "Live2D 同步基于新版立绘重新绑定，下方展示她的透明立绘图标。",
    source: "/mascot/aidraw-girl-2d-v2.png",
    accent: "mist"
  }
] as const;

export type MascotVariant = (typeof MASCOT_VARIANTS)[number];
