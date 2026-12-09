# API 接入说明

## 自定义中转接入

在「接口设置 → 自定义中转」中添加连接，填写地址、模型列表和 API Key，配置提交接口与结果字段，然后「保存并启用」。新任务会使用该中转，模型列表直接显示在创作面板中。可以保存多个连接并切换，也可以回到「内置供应商」启用原有凭据。

- 支持同步 JSON 接口和「创建任务 → GET 查询」异步接口，提交方法支持 GET/POST。
- 支持 Bearer、自定义请求头或无鉴权。当前不支持请求体密钥、签名算法、multipart、Base64 结果和流式生成协议。
- 请求模板可用 `{{prompt}}`、`{{model}}`、`{{size}}`、`{{width}}`、`{{height}}`、`{{image}}`、`{{images}}`、`{{duration}}`、`{{quality}}`。完整变量保留数组或数字类型；`{{image}}` 是第一张参考图 URL，`{{images}}` 是全部 URL。
- 结果字段支持 `data[].url`、`data[0].url` 等路径；异步配置还需任务 ID 字段、状态字段及成功/失败状态，查询地址用 `{id}` 代替 ID。
- 文档导入接受 OpenAPI JSON 或配置 JSON。普通文字/Markdown 文档可使用用户保存的 DeepSeek Key 生成草稿；文档会发送到 DeepSeek，导入前需移除真实密钥，生成后应检查字段映射。
- 「请求预览与测试」中的真实测试会保存配置并发送 1 个生成任务，可能计费；状态与结果保存在「中转接入测试」文件夹，关闭设置后仍可查看。
- 运行中任务绑定创建时的协议快照与凭据，修改配置或切换连接不会改变其查询方式。更新 Key 时会保留旧 Key 供旧任务追踪；删除连接会一并删除凭据，依赖它的任务将无法继续查询。

请求通过 `/api/provider-request` 同源函数转发，兼容未开放 CORS 的中转。该函数限制请求/响应大小，校验公开 HTTP(S) 地址并拒绝重定向。静态托管平台需要提供等价函数。配置和凭据保存在当前浏览器 IndexedDB；文件夹备份不包含中转凭据。

多米的创作面板支持 GPT Image、NANO-BANANA 图片模型，以及 GROK、可灵视频模型。

## 使用方式

打开接口设置弹窗，填写：

- Base URL，例如 `https://duomiapi.com`
- API Key

保存后，新建绘图任务会直接使用新的 URL 和 Key，不需要重启服务。具体模型在创建栏的“模型”下拉框中选择：

- GPT Image：`gpt-image-2`、`gpt-image-2.5-flare`、`gpt-image-2.5-sunburst`、`gpt-image-2.6-flare`、`gpt-image-2.6-sunburst`
- NANO-BANANA 分组包含 `gemini-3-pro-image-preview`、`gemini-2.5-flash-image`、`gemini-3.1-flash-image-preview`、`gemini-3.1-flash-lite-image-preview`、`gemini-nano-banana-2.1` 和 `gemini-nano-banana-3`。其中 `gemini-nano-banana-3` 的预计费用为 ¥0.10/次。

NANO-BANANA 默认选择 `gemini-3-pro-image-preview`。接口文档右侧显示的 `nano-banana-pro`、`nano-banana`、`nano-banana-2` 是模型说明名称，不作为下拉选项发送。

如果要删除已保存的 Key，勾选清空已保存 Key 后保存。完整 API Key 只保存在浏览器本地，界面只显示脱敏后的 Key。

## 当前行为

- 未配置 API Key 时，绘图任务继续使用本地模拟图，方便开发测试。
- GPT Image 文生图和带参考图任务均调用 `POST /v1/images/generations?async=true`，再用返回的任务 ID 查询 `GET /v1/tasks/{id}`。[创建接口](https://s.apifox.cn/b924931e-29c0-4127-b025-d68c90285060/api-192667743) · [查询接口](https://s.apifox.cn/b924931e-29c0-4127-b025-d68c90285060/api-447345474)
- GROK 视频调用 `POST /v1/videos/generations` 和 `GET /v1/videos/tasks/{id}`，最多可传 7 张参考图。[创建接口](https://s.apifox.cn/b924931e-29c0-4127-b025-d68c90285060/api-427255838)
- NANO-BANANA 文生图调用 `POST /api/gemini/nano-banana`。
- NANO-BANANA 图生图调用 `POST /api/gemini/nano-banana-edit`，参考图使用 `image_urls`，最多 10 张。
- NANO-BANANA 创建接口返回 `data.task_id`，项目轮询 `GET /api/gemini/nano-banana/{id}`，成功后读取 `data.data.images[0].url`。
- 选择内置图床时，上传或粘贴本地参考图会调用同源代理 `POST /image-upload/upload`，由 Vite/Vercel 转发到 `https://image.harrio.xyz/upload`。在 **接口设置 → 图床** 可保存多个自定义地址并设置默认图床。上传前选择自定义图床时，浏览器直接向对应的 HTTPS 接口上传 `multipart/form-data` 的 `file` 字段。上传成功后使用图床返回的公网 URL。
- 新上传的图片会在当前浏览器保存原文件副本，预览和下载优先使用这份副本。新上传的 SVG 预览使用栅格图片，下载可获取原件。打开旧图片的大图预览时，应用尝试补存浏览器能读取且不超过 25 MiB 的栅格图片。参考图提交给生成接口时仍使用图床返回的 URL，生成服务需要能读取该地址。文件夹 JSON 备份只保存媒体链接。
- 创建栏的 Size 会作为请求体 `size` 发送，默认值为 `auto`；选择自定义时会发送实际的 `宽x高`。
- GPT Image 任务完成后，从 `data.images` 读取图片地址。
- 真实接口请求单次超时时间为 60 秒，异步任务总等待时间为 30 分钟。
- 已完成或失败的任务可以在图片卡片上点击重新绘制按钮再次加入队列。

## 多米参考价格（2026-12-02 核对）

| 模型 | 单价 | 官方依据 |
| --- | --- | --- |
| GPT Image 2 | ¥0.10/张 | [11 月调价公告](https://duomiapi.com/blog/top/212.html) |
| GPT Image 2.5、2.6 的 Flare 和 Sunburst | ¥0.12/张 | [11 月调价公告](https://duomiapi.com/blog/top/212.html) |
| grok-video / grok-video-1.5 | 720p 分别为 ¥0.06/秒、¥0.10/秒 | [视频模型价目表](https://duomiapi.com/doc/98) |

GPT Image 的新价格自 2026-11-28 23:59 起生效，生成图片的 CDN 链接最长有效 3 天。需要长期保留图片时，请在到期前下载或转存。[多米调价公告](https://duomiapi.com/blog/top/212.html)

## GPT Image 创建任务请求

项目会发送：

以下示例使用 `jsonc` 注释解释字段，实际请求时需要发送不含注释的标准 JSON。

```jsonc
{
  // 使用 gpt-image-2 图片模型
  "model": "gpt-image-2",
  // 用户输入的绘图提示词
  "prompt": "用户提示词",
  // 支持预设比例、固定尺寸和自定义宽高
  "size": "auto、1024x1024、16:9 或自定义宽x高",
  // gpt-image-2 的生成质量
  "quality": "high",
  "oversea": false,
  // 图生图时发送公网参考图地址；文生图不发送该字段
  "image": [
    "https://example.com/reference.png"
  ]
}
```

有参考图时才发送 `image` 字段，其中只包含公网 `http(s)` 图片 URL。本地上传或粘贴的图片会先上传到当前配置的图床，再将返回的公开链接发送给多米。`size` 支持 `auto`、`1024x1024`、`1792x1024`、`1024x1792`、自定义 `宽x高`，以及 `1:1`、`3:2`、`2:3`、`16:9`、`9:16`、`1:2`、`2:1`、`4:3`、`3:4`、`5:4`、`4:5`。

自定义尺寸要求：宽和高都能被 16 整除；每条边范围为 16 到 3840；像素预算为 655,360 到 8,294,400。`quality` 支持 `low`、`medium`、`high`。

## 查询任务响应

项目期望查询接口返回：

```jsonc
{
  // 多米异步任务编号
  "id": "任务 id",
  // succeeded 表示任务生成成功
  "state": "succeeded",
  "data": {
    // 生成结果图片列表
    "images": [
      {
        "url": "https://cdn.example.com/output.png",
        "file_name": "output.png"
      }
    ],
    "description": ""
  },
  // 任务完成进度
  "progress": 100,
  "action": "generate"
}
```

## NANO-BANANA 请求

文生图请求示例：

```jsonc
{
  // NANO-BANANA 当前默认使用的底层模型
  "model": "gemini-3-pro-image-preview",
  // 用户输入的绘图提示词
  "prompt": "用户提示词",
  // 图片宽高比；选择 auto 时项目不发送该字段
  "aspect_ratio": "16:9",
  // 输出分辨率，K 必须大写
  "image_size": "4K",
  "oversea": false
}
```

图生图会改用 `/api/gemini/nano-banana-edit`，并增加公网参考图数组：

```jsonc
{
  // NANO-BANANA 当前默认使用的底层模型
  "model": "gemini-3-pro-image-preview",
  // 用户输入的图片编辑提示词
  "prompt": "用户提示词",
  // 最多传入 10 张公网参考图，不支持 base64
  "image_urls": [
    "https://example.com/reference.png"
  ],
  // 单参考图选择 auto 时项目不发送该字段
  "aspect_ratio": "16:9",
  // 输出分辨率，支持 1K、2K、4K
  "image_size": "4K"
}
```

Nano Pro 与 Nano 2 系列默认使用 `4K`，也可以选择 `1K`、`2K`；`gemini-2.5-flash-image` 和 `nano-banana` 不发送 `image_size`，由模型自动决定分辨率。NANO-BANANA 支持 `auto`、`1:1`、`2:3`、`3:2`、`3:4`、`4:3`、`4:5`、`5:4`、`9:16`、`16:9`、`21:9` 比例。选择 `auto` 时不会发送 `aspect_ratio`，由接口自适应。
