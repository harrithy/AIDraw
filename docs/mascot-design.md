# AIDraw 绘画少女形象（v2 重设计）

## 角色与展示

新版原创绘画少女延续 AIDraw 鼠尾草绿 / 奶油白 / 嫩薄荷配色体系，并全面重塑造型轮廓与画室服饰层次：奶油白短发配清新薄荷绿内层渐变、顶部弯弯薄荷呆毛与一侧高扎蓬松侧马尾（以鼠尾草绿丝带蝴蝶结与迷你画笔发簪固定），小巧猫耳搭配斜戴滚边鼠尾草绿画师贝雷帽（叠层画布徽章 + 金色笔尖别针）；服装升级为荷叶立领白衬衫、墨绿薄荷宝石领结、香槟金扣奶油短披肩外套、高腰鼠尾草绿百褶画师裙与皮革彩笔腰袋，手持微光薄荷笔尖数位笔与窄边框数位板。Q 版、坨坨脸与 Live2D 严格沿用同一角色设定。

独立页面 `/mascot` 默认展示新版原创少女的 Live2D，工作区左侧“项目形象馆”入口在新标签页打开，同时保留 2D 立绘、Q 版与坨坨脸的透明 PNG 原图预览与下载。

- `client/public/mascot/aidraw-girl-2d-v2.png`：1254 × 1254 透明原画（去底并做暗底反混合防白边处理）。
- `client/public/mascot/aidraw-girl-chibi-v2.png`：1254 × 1254 Q 版全身立绘透明 PNG。
- `client/public/mascot/aidraw-girl-face-v2.png`：1254 × 1254 坨坨脸头像透明 PNG。
- `docs/assets/aidraw-girl-eyes-closed-v2.png`：基于新版 2D 原画像素对齐生成的闭眼补图，仅眼部切片用于模型。
- `client/public/mascot/live2d/`：原生 Cubism `.moc3`、`.model3.json`、参数说明与纹理图集。

## Live2D 制作与边界

运行时使用真实 `.moc3`，由本地 Cubism Core 5.1.0 解算，PixiJS 6.5.10 与 pixi-live2d-display 0.4.0 渲染。角色并非 CSS 整图摆动，也没有使用示例角色。

模型包含 5 个 ArtMesh 与 9 个参数：头部左右、点头、侧头、呼吸、发梢轻摆（覆盖左侧发梢、高侧马尾与呆毛）、目光横纵移动和双眼独立开合。原画主网格保留完整外观，双眼单独使用原画与闭眼补图的羽化纹理切片，左右眼互不重叠，眨单眼与开心笑时可无缝过渡。

页面提供陪伴、眨眼、点头、歪头、眨单眼、摇头、张望、开心笑，以及暂停与重置。目光跟随展示区域内的指针，离开区域后自然归中；页面隐藏或离开视口时停止渲染，系统减少动态效果时默认暂停。

## 复现模型

`scripts/mascot/build_live2d.py` 负责纹理切片、自动网格、参数关键形与图集打包。使用 Python 3.13，依赖 numpy 与 Pillow，执行 `py -3.13 scripts/mascot/build_live2d.py` 即可重新生成模型。第三方二进制写入器保留在 `scripts/mascot/vendor/`，来源、版本与许可证见 [Live2D 第三方声明](mascot-live2d-notices.md)。
