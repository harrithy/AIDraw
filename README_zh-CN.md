# 🎨 AIDraw — AI 绘图工作流

[![English Docs](https://img.shields.io/badge/Docs-English-blue?style=flat-square)](./README.md)
[![日本語](https://img.shields.io/badge/ドキュメント-日本語-red?style=flat-square)](./README_ja.md)

一个以浏览器本地数据为核心的多模态 AI 创作工作流管理器，支持图片、视频、音频、文本和文件类能力，以文件夹组织任务，并在可缩放画布上展示结果。

> **体验地址**：部署后通过浏览器直接访问，无需安装任何客户端。

---

## ✨ 功能特性

- **📁 文件夹工作区** — 按主题创建文件夹（人物设定、背景图、表情包等），每个文件夹拥有独立的画布
- **🧰 多模态能力库** — 除文生图 / 图生图外，还支持视频、音频、文本、文件等注册表能力
- **📋 任务队列管理** — 最多 30 个任务并发，自动轮询异步任务状态，支持重试失败任务
- **🤖 画布创作助手** — 用自然语言规划一批图片：助手读取当前画布与选中的成图，先展示每张的提示词和预计费用，确认后才加入绘图队列
- **🗺️ 无限画布** — 可缩放、平移的画布，任务卡片支持拖拽排序，画布状态自动保存
- **🌓 深色模式** — 支持浅色 / 深色主题切换，偏好自动持久化
- **🔌 灵活 API 配置** — 可视化的 API 设置面板，支持任意兼容 OpenAI Images 接口的服务（默认适配多米 API `gpt-image-2`）
- **📱 响应式布局** — 适配桌面和移动端，左侧面板可折叠
- **✨ 丝滑动效** — 基于 GSAP 的页面过渡与交互动画
- **💾 Local-first 持久化** — 文件夹、任务、设置和媒体链接保存在浏览器 IndexedDB；媒体原文件仍由对应远程服务保存
- **🚀 一键部署** — 已配置 Vercel 部署，支持 SPA 路由重写

---

## 🛠️ 技术栈

| 类别 | 技术 |
|------|------|
| **前端框架** | React 19 |
| **类型系统** | TypeScript 5.9（严格模式） |
| **构建工具** | Vite 7 |
| **CSS 方案** | Tailwind CSS v4 |
| **组件库** | shadcn/ui + Radix UI |
| **动画库** | GSAP 3 + `@gsap/react` |
| **图标库** | Lucide React |
| **数据存储** | IndexedDB（浏览器本地） |
| **部署平台** | Vercel |

---

## 📂 项目结构

```
AIDraw/
├── client/                     # 前端应用（React + Vite）
│   ├── public/
│   │   ├── favicon.png         # 网站图标
│   │   └── logo.png            # 品牌 Logo
│   ├── src/
│   │   ├── components/
│   │   │   ├── canvas/         # 画布相关组件
│   │   │   │   ├── EmptyCanvas.tsx       # 空画布占位
│   │   │   │   ├── JobCard.tsx           # 任务卡片
│   │   │   │   ├── WorkflowCanvas.tsx    # 画布主组件
│   │   │   │   └── WorkflowLinks.tsx     # 卡片连接线
│   │   │   ├── layout/         # 布局组件
│   │   │   │   ├── CanvasToolbar.tsx     # 画布工具栏
│   │   │   │   └── LeftSidebar.tsx       # 左侧文件夹面板
│   │   │   ├── modals/         # 弹窗组件
│   │   │   │   ├── ApiSettingsDialog.tsx # API 设置弹窗
│   │   │   │   ├── ImagePreview.tsx      # 图片预览
│   │   │   │   └── OnboardingGuide.tsx   # 新手引导
│   │   │   ├── panels/         # 面板组件
│   │   │   │   ├── ApiSettingsPanel.tsx  # API 设置面板
│   │   │   │   └── CreateJobPanel.tsx    # 创建任务面板
│   │   │   └── ui/             # 通用 UI 组件（shadcn/ui 风格）
│   │   ├── hooks/              # 自定义 Hooks
│   │   │   ├── useAppAnimations.ts       # 应用级动画
│   │   │   ├── useCanvasInteractions.ts  # 画布交互逻辑
│   │   │   └── useModalTransition.ts     # 弹窗过渡动画
│   │   ├── lib/                # 工具函数库
│   │   │   ├── canvas.ts       # 画布布局计算
│   │   │   ├── download.ts     # 图片下载
│   │   │   ├── format.ts       # 日期格式化
│   │   │   ├── jobImages.ts    # 任务图片处理
│   │   │   ├── jobLabels.ts    # 任务标签
│   │   │   ├── motion.ts       # 动画工具
│   │   │   └── utils.ts        # 通用工具
│   │   ├── types/              # 类型定义
│   │   │   └── ui.ts           # UI 相关类型
│   │   ├── api.ts              # API 层（数据存储 + 绘图接口调用）
│   │   ├── App.tsx             # 根组件
│   │   ├── main.tsx            # 入口文件
│   │   ├── styles.css          # 全局样式 + Tailwind
│   │   └── types.ts            # 核心类型定义
│   ├── tests/                  # 按组件、Hook、工具库和 API 分类的测试
│   ├── index.html              # HTML 入口
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts          # Vite 配置（含代理 + 路径别名）
│   └── vercel.json             # Vercel 部署配置
├── server/                     # 服务端（预留，当前为静态文件存储）
│   └── data/
│       └── uploads/            # 上传文件目录
├── package.json                # 根 monorepo 配置
├── vercel.json                 # 根级 Vercel 配置
├── AI绘图工作流制作流程.md       # 产品设计文档
└── API接入说明.md               # API 接入技术文档
```

---

## 🚀 快速开始

### 环境要求

- **Node.js** `^20.19.0` 或 `>=22.12.0`
- **npm** >= 9（项目使用 npm workspaces）

### 本地开发

```bash
# 1. 克隆项目
git clone <your-repo-url>
cd AIDraw

# 2. 安装依赖
npm install

# 3. 启动开发服务器
npm run dev
```

开发服务器默认运行在 `http://127.0.0.1:5173`。

### 构建生产版本

```bash
npm run build
```

构建产物输出到 `client/dist/`。

### 类型检查

```bash
npm run check
```

### 测试

测试文件统一放在 `client/tests/`，按 `components/`、`hooks/`、`lib/` 和 `api/` 分目录管理。单独运行一个测试文件：`npm run test --workspace client -- tests/lib/jobRetry.test.ts`。

```bash
npm test
```

---

## 🔧 配置说明

### API 接入

项目默认适配 **多米 API**（`gpt-image-2` 模型），兼容 OpenAI Images 接口规范。使用步骤：

1. 打开应用，点击右上角 **⚙️ 设置** 按钮
2. 填写 API 配置：
   - **Base URL**：API 服务地址，如 `https://duomiapi.com`
   - **Model**：模型名称，如 `gpt-image-2`
   - **API Key**：你的 API 密钥
3. 点击保存即可开始绘图

> **未配置 API Key 时**，系统使用本地模拟图片，方便开发调试。

### 画布创作助手

选择文件夹后点击工具栏的 **创作助手**，或在某个生成结果上点击 **基于这张图继续**。助手面板会与画布并排显示，窄屏上显示在画布下方。你可以边看画布边选参考图，收起面板后也可以回到当前对话。

在 **接口设置** 中添加 DeepSeek Key 后，可以用自然语言要求生成不同版本。选中的公网图片会随要求一起发给 DeepSeek。助手通过 `read_canvas` 读取当前文件夹，用 `create_image_jobs` 准备逐张提示词。确认方案后，任务会进入现有绘图队列，点击助手里的任务可定位到画布。

没有 DeepSeek Key 时，可以点击 **试用示例** 体验相同的工具流程，本地演示每行生成一张。最终绘图使用当前配置的绘图服务。如果也没有配置绘图服务，浏览器会生成模拟图片。

### 图片上传

图生图模式下，本地参考图会先上传到图床，再将公网链接发送给绘图 API。内置图床为 `image.harrio.xyz`。

打开 **接口设置 → 图床**，点击 **添加图床** 可保存多个图床。填写 `https://your-imgbed.pages.dev/` 这样的 HTTPS 站点地址会使用该站点的 `/upload` 接口，也可以填写带查询参数的完整 HTTPS 上传接口。如果图床要求认证，请填写上传认证码或具有上传权限的 API Token，二选一。

可将列表中的任一图床设为默认。上传参考图或总素材库文件前可以临时改选，上传生成结果时会弹出图床菜单。已有的自定义图床会自动加入列表，并保留为默认图床。

浏览器会直接向自定义图床上传文件。图床需允许跨域 `POST`，接收 `multipart/form-data` 的 `file` 字段，并以 JSON 返回 `src`、`url` 或 `publicUrl` 形式的公网图片链接。CloudFlare ImgBed 使用这种上传格式。[CloudFlare ImgBed 上传 API](https://cfbed.sanyue.de/api/upload.html)

### 支持的图片尺寸

| 固定尺寸 | 宽高比 |
|----------|--------|
| `auto`、`1024x1024`、`1792x1024`、`1024x1792` | `1:1`、`3:2`、`2:3`、`16:9`、`9:16`、`1:2`、`2:1`、`4:3`、`3:4`、`5:4`、`4:5` |

也支持自定义尺寸（格式 `宽x高`，如 `800x600`），要求宽高均可被 16 整除。

---

## 🚢 部署

### Vercel 部署（推荐）

项目已配置好 Vercel 部署文件，一键导入即可：

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new)

或通过 CLI：

```bash
npx vercel --prod
```

关键配置项：

- **Build Command**：`npm run build`
- **Output Directory**：`client/dist`
- **Install Command**：`npm install`

### 其他平台

核心应用是浏览器端 SPA，但下载跨域媒体和远程媒体转存使用了 `/api/media-proxy`、`/api/media-upload` 两个轻量函数。部署到其他平台时，除 SPA 路由回退外，还需要提供等价的安全代理；若只部署静态文件，这两项辅助能力不可用。

---

## 📖 使用指南

### 1. 创建文件夹

在左侧面板输入文件夹名称，点击 ➕ 创建。建议按主题分类，如"人物设定"、"背景图"、"表情包"。

### 2. 新建绘图任务

选中文件夹后，点击画布中的 **新建绘图** 按钮：

- **文生图**：输入提示词（Prompt），可选填反向提示词、选择尺寸和生成数量
- **图生图**：上传 / 粘贴参考图，设置重绘强度，输入提示词

### 3. 查看与管理任务

- 任务卡片显示在画布中，**拖拽**可调整位置
- 点击卡片上的 ⬅️➡️ 按钮可排序
- 已完成的任务可**点击预览大图**、**下载**或**用作新任务的参考图**
- 失败的任务可点击 🔄 重试

### 4. 画布操作

- **滚轮**：缩放画布
- **拖拽空白区域**：平移画布
- 画布状态（缩放、位置）自动保存

### 5. 文件夹备份

顶栏可以导出 / 导入文件夹 JSON。备份包含任务参数、画布状态、结果历史和素材记录，但只保存媒体 URL，不包含图片或视频原文件；长期归档时请同时单独保存重要媒体。

---

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！在提交代码前请确保通过类型检查和测试：

```bash
npm run check
npm test
```

---

## 📄 许可证

[MIT](LICENSE)

---

<p align="center">
  <sub>Made with ❤️ and 🐱</sub>
</p>
