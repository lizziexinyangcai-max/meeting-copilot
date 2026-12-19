# 懂王 · Meeting Copilot 使用手册

[返回项目首页](README.md) · [版本记录](CHANGELOG.md)

[English quick start](README.en.md) · [贡献指南](CONTRIBUTING.md) · [安全与隐私](SECURITY.md)

Meeting Copilot 是面向个人 VC / PE 投资会议的本地优先桌面工作台。创建会议后，可以录音或导入录音、写 Markdown 笔记、校正逐字稿、生成带原文引用的纪要，并按项目、星标或全文搜索回查记录。

**Windows 10/11 x64 预览版**　可选择安装程序或便携版。请先查看 [Windows 使用、源码构建与实机验收](WINDOWS.md)。以下原生启动器及权限步骤适用于 Mac。

**快速开始**　[安装与启动](#安装与启动) · [第一次会议](#第一次会议) · [会后文件识别](#豆包会后文件识别) · [数据边界](SECURITY.md) · [参与开发](CONTRIBUTING.md)

在 macOS 15 及以上版本可以离线录音、回听和写笔记。转写、翻译、纪要与问答需要各自的服务配置和授权。豆包文件直传仍待已授权账号完成实测，暂可选流式补转。

## 第一次上手

1. 打开应用，在「准备第一场会议」选择线下面谈、线上会议或已有录音。已有会议的用户可在「全部会议」右上角打开「会前检查」。
2. 查看本机权限、剩余空间与音色模型状态。需要时点「系统设置」，返回应用后重新检查。检查不会打开麦克风或访问模型服务。双音源请在获得同意后试录并分别回听。
3. 需要禁用外部转写和 AI 时，勾选「敏感会议」。点「填写会议信息」并创建会议，确认音源后再开始录音。已有录音可选「仅保存到本机」。
4. 智能服务可选。点击「配置与测试服务」填写密钥，保存后返回会前检查。已存密钥只表示本机有配置，服务是否可用请单独测试。

### 逐字稿阅读

打开会议、切回「实时逐字稿」或切换音源时，自动定位到最新发言。上翻时暂停跟随，按钮显示新增的定稿数量。点「回到最新」或滚动到底部恢复跟随。时间戳用于回听，铅笔用于修改发言人和文字，星标用于标记重要发言。

## 资料与会前准备

1. 在「本地资料库」选择要授权的目录。后台支持 TXT、MD、CSV、DOCX、带文字层的 PDF、XLSX、PPTX、PNG 和 JPEG，展示文件级解析结果。可添加排除规则、重新索引或撤销目录授权。导入的会议材料不需要长期授权任何目录。
2. 创建会议后，打开「会议材料」。可选择文件、拖放、粘贴文字和图片，或复制历史会议的材料。可确认推荐的历史项目、选择资料来源和授权目录，再锁定范围。
3. 检索议题、勾选要发送的片段，再审阅原文和模型目标。简报区分材料披露、模型推断和待问问题，点击引用查看当时保存的原文。实时分析也可在启用时独立授权使用资料；改变材料版本、排除规则或范围后，旧授权停止用于新请求。
4. 在「设置」修改全局分析选项，也可设项目覆盖。从单场的「更多」打开「本场分析设置」进行覆盖。设置和反馈保存在本机。选择「仅手动」时可在摘要页点「立即分析」。自动触发分析前需要在该场明确同意模型调用。
5. 「结构化数据」显示关键数据和议题，「待核实事项」显示有原文支持的矛盾和缺口。「尽调问题」可手动标记已回答或不再建议；逐字稿校正框可指定发言人。
6. 在「截图记录」明确选择要截取的窗口或屏幕。原图和 Apple Vision OCR 保存在此 Mac。开启截图模型分析后，可以指定支持图片输入的任务模型。若默认 AI 已配置为官方 DeepSeek Flash，截图可沿用该模型和已保存的密钥。每张图发送前会显示原图和目标，并由你确认。

## 任务模型与飞书

「任务模型」支持为实时分析、会前简报、翻译、纪要、问答和截图选择不同的 OpenAI 兼容服务。允许配置 `http://127.0.0.1`、`localhost` 或 IPv6 回环地址上的本机模型。API Key 使用固定版的钥匙串加密，任务路由可设请求超时、输出长度和单场调用次数上限。普通录音和笔记可离线使用。

飞书默认停用。启用时，在飞书开放平台准备企业自建应用，授予新建和编辑新版文档、读取目标目录所需的权限，并让应用有权在指定目录创建文档。目录 Token 可以从飞书云空间文件夹地址的 `/drive/folder/` 后取得。在 Meeting Copilot 的「设置 → 飞书」填写 App ID、App Secret 和目录 Token，点击「保存设置」后再测试目录读取。App Secret 只保存在本机加密配置中。[飞书云文档概述](https://open.feishu.cn/document/server-docs/docs/docs-overview?lang=zh-CN)

从「完整纪要」审阅并确认发送后，应用在目标目录新建文档。飞书返回文档 ID 后，应用会读回正文并核对已审阅的文本，再保存同步成功回执。同一个本地纪要版本只创建一份文档。已取得文档 ID 的失败记录可用「回读核验」检查现有文档。创建结果未知时，先在飞书目录检查是否已有该文档。

### 真实服务验收

- `node scripts/verify-integrations.mjs --send-synthetic-image-to-deepseek` 打开隔离的固定版和独立测试窗口，将通过本机 OCR 校验的合成图发送到官方 DeepSeek Flash，再验证保存和显示。运行前需有已保存的 DeepSeek Key 和 macOS 录屏权限。[DeepSeek 图片理解](https://api-docs.deepseek.com/guides/vision/)
- `node scripts/verify-integrations.mjs --check-feishu-configuration` 只检查固定版是否已启用并保存应用和目标目录，输出布尔值，不调用云端。
- `node scripts/verify-integrations.mjs --publish-synthetic-minutes-to-configured-feishu-test-folder` 会在当前已配置的目标目录新建一份虚构纪要。只在确认该目录为专用测试目录后运行。验收依次检查真实目录读取、正文写入与回读、回执读取及同版本重复操作返回相同文档 ID。

可用 `node scripts/replay-meeting.mjs --send-synthetic-test-to-default-model` 在隔离资料库重放仓库的虚构会议和测试材料。它使用固定版的默认模型，报告每轮耗时、建议状态、去重和证据校验指标。

## 本机网页版

网页版可用 Chrome 或 Edge 打开，通过本机启动器运行。网页与桌面版使用独立资料库，支持从桌面复制旧会议。安装、浏览器录音权限和备份见 [网页版使用说明](WEB.md)。

## 安装与启动

### 已打包应用

1. 查看苹果菜单中的「关于本机」，下载对应的 [Apple 芯片版](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.3.1/Meeting-Copilot-1.3.1-macOS-arm64.dmg) 或 [Intel 版](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.3.1/Meeting-Copilot-1.3.1-macOS-x64.dmg)。打开 DMG，将 Meeting Copilot 拖入「应用程序」。系统里显示的应用名是 Meeting Copilot。已经使用本机固定启动器的用户可以继续原有更新方式，避免同时开启两个版本。
2. 弹出磁盘镜像，从「应用程序」打开 Meeting Copilot。升级前请备份会议并退出旧版。
3. 公开安装包使用临时签名，尚未通过 Apple 公证。首次启动可能显示安全提示。请核对官方来源和 [校验值](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.3.1/SHA256SUMS.txt)，参阅 [Apple 的应用安全说明](https://support.apple.com/zh-cn/102445)，遵循设备管理策略。遇到受损或恶意软件警告请停止安装。

需要 macOS 15 或更新版本。已在 Apple Silicon 和 macOS 26.6.2 上构建。首次打开不需要账号或 API Key。

### 校验下载

在下载文件夹中，Mac 使用 `shasum -a 256 文件名.dmg`，Windows PowerShell 使用 `Get-FileHash .\文件名.exe`。将文件名替换成实际下载的文件，对比校验清单中同名文件的完整 SHA-256。若结果不同请勿安装。

公开安装版使用语音服务的发言人标签，本机音色模型为源码构建选项。

### 本机固定启动器

需要 Node.js 24、npm 和 Xcode Command Line Tools。若未安装 Command Line Tools，运行 `xcode-select --install`。

```bash
npm run doctor
npm ci
npm run setup:electron
npm run doctor -- --desktop
npm start
```

可选的本机音色识别需运行 `npm run setup:speakers`，然后重新构建。首次安装也可在启动前下载。仅使用转写服务标签可以跳过此步骤。

第一次运行 `npm start` 会安装并打开 `~/Applications/Meeting Copilot.app`。之后日常使用时，可以直接双击这个应用或把它固定到 Dock。要应用代码更新，先用 `⌘Q` 退出 Meeting Copilot，再在项目根目录运行 `npm start`。它会构建项目里的最新代码并打开原来的启动器，继续使用同一个应用签名、会议资料库和加密 API 配置。

首次从旧安装包切换时，如 macOS 询问能否访问「Meeting Copilot Safe Storage」，可输入此 Mac 的「登录」钥匙串密码并选择「始终允许」。如果设置页显示钥匙串暂不可用，可点「重试读取」。成功读取后，原来保存的豆包和 DeepSeek Key 会再次显示为「已保存」。首次切换也可能需要确认 macOS 的录音权限。

固定启动器只用于在自己的 Mac 上运行这个可信项目，启动时会读取本项目构建的 `dist/`。日常界面和业务逻辑更新只重建 `dist/`。如果移动项目，或确实需要升级 Electron、原生音频助手，先退出应用并将旧启动器改名，再运行 `npm start` 创建新的启动器。新启动器可能需要 macOS 再次授权。

运行 `npm run package:mac` 可在 `outputs/` 生成独立的本机架构应用及 ZIP。Electron 45 通过单独命令下载运行时。如果 GitHub 下载超时，可重试，或为安装命令配置可达的 `ELECTRON_MIRROR`，安装器会按 Electron 软件包自带的校验值验证下载。

## 第一次会议

1. 点「新建会议」，填写标题、公司、访谈对象等信息。填写「关联项目」可按项目归档多场会议。
2. 点「开始录音」。会前检查按场景预选音源。直接新建时，桌面版首次预选「双音源」，之后记住最近一次成功使用的音源。外放开会时保留「消除外放回声」，远端走系统音轨，你的发言走处理后的麦克风音轨。只想记录远端时选「仅系统音频」，线下面谈选「仅麦克风」。
3. 录音时可以切换历史会议或最小化窗口。菜单栏、Dock 和底部录音栏显示录音状态。左上方按钮或 `⌘\\` 可收放侧栏。
4. 桌面版打开「会议笔记」。上部切换核心摘要和待核实事项，下部编辑笔记、粘贴 PPT 或幻灯片图片，以及查看截图。拖动会议助手左侧和笔记中间的分隔线调整宽高。也可聚焦分隔线后按方向键。点笔记工具栏的时钟插入可回听的时间锚点。
5. 停止后，可以选择音轨和倍速回听。点击逐字稿、纪要或笔记中的时间戳可定位。校正逐字稿会另存人工文本，原始识别结果仍保留。
6. 从会议右上角点「导入录音」。授权后点「选择录音并用豆包转写」，导入成功后就会启动转写。也可选「仅保存到本机」，以后再勾选授权并点「转写已导入的录音」。补转会处理本场所有导入音轨中未完成的部分，跳过已完成的片段，无需重复导入。在「会后转写方式」中选择豆包文件服务或原有流式补转。长录音可关闭弹窗并保持应用运行，重新打开弹窗可看进度。音轨导出会生成按统一时间轴对齐的 WAV，导入的源文件会一并复制到导出目录。
7. 从「导出」选择 Markdown、DOCX、TXT、JSON 或音轨。纪要编辑保存为新版本。

## 实时摘要、发言人、翻译和尽调问题

- 在「会议笔记」的「核心摘要」启用实时分析并确认发送范围。每个两分钟录音区间保存一个摘要版本，正文最多显示五条带录音依据的核心观点和事实。尾段、迟到定稿和人工校正会增补或更新对应窗口。
- PPTX、幻灯片图像和可识别的 PowerPoint 剪贴板内容在本机解析。启用实时分析时可勾选同时授权材料。中途添加或替换资料后，用「使用会议材料」重新确认当前范围，Copilot 可引用幻灯片或 OCR 文字生成追问。
- 「尽调问题」优先关注团队、动机、技术与关键假设。与待核实事项相似的追问会从待追问列表筛除，已回答或撤下的问题仍在历史中可查。
- 开始录音前可勾选「实时英译中」，也可在「实时逐字稿」单独开启。长段英文按定稿片段保留原文和中文译文，相邻同一发言人的英文用于保持语意连续。校正原文后，开启翻译时会重新译该片段。
- 桌面版收到定稿后，按单场、单音轨对比音色，自动显示「发言人 1」「发言人 2」等。转写服务的编号仅作辅助，音色不足时显示「待确认」。可回听或手动修改姓名。不同音轨独立识别，同一句里的多人叠声无法拆开。
- 历史会议在「实时逐字稿」点「按音色重新区分发言人」。使用本机录音和已有分句，不调用转写接口，保留人工姓名和文字。核心摘要按引用更新显示标签，已生成的纪要正文不会被改写。
- 源码构建时可选用 `npm run setup:speakers` 下载并校验 [3D-Speaker 中英双语 CAM++ 模型](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models)（约 27 MiB）。重新构建后由 sherpa-onnx 在本机运行。跳过此步骤时沿用服务标签。模型、样本均不收入源码审阅包，分发安装包前请核对模型与运行库的许可。运行 `npm run test:speakers` 可下载同一发布页的 14 个公开样本，在隔离的桌面窗口验证编号。
- 若 DeepSeek 返回 HTTP 402，实时分析会暂停。恢复账户额度后，在核心摘要中点「重试」继续处理。[DeepSeek 错误码](https://api-docs.deepseek.com/zh-cn/quick_start/error_codes/)

## Word 纪要模板

在「纪要模板」新建或编辑模板，上传参考 DOCX，并输入或载入 TXT、Markdown 或 DOCX 指令文件。支持从参考文档提取页型、页边距、标题和正文样式，以及可识别的中英文字体和字号。模板的正文素材留在原文件中，应用保存提取后的样式。生成时可附加至多 72,000 字符的本次指令，并勾选「生成后保存为 Word」，或在已保存纪要的版本栏点击「Word」。样式随纪要版本保存，可复现同一版式。模板中的图片、页眉页脚与复杂域需要在 Word 中补充。

## macOS 权限

| 模式 | 所用 API | 所需权限 |
| --- | --- | --- |
| 麦克风 | Electron Chromium Web Audio | 麦克风 |
| 系统音频 | Swift ScreenCaptureKit | 屏幕与系统音频录制 |
| 双音源 | 同一原生流的系统音频和麦克风输出 | 两项权限 |

从应用「设置 → macOS 录音权限」进入系统设置。首次授权后，完全退出应用再重新打开。系统音频和双轨使用 ScreenCaptureKit 的系统麦和本机麦音频回调，只保存音频。设备列表使用系统默认输入，可变更为已连接的麦克风。线上会议需要有可用显示会话，并且会议应用实际输出了声音。

双音源的「消除外放回声」在桌面主进程使用 WebRTC AEC3。系统轨用作参考并保留原声，麦克风轨的回声消除结果用于回听、音轨导出和实时转写。处理在本机进行，可在录音前关闭。回声很强、麦克风过载或参考短暂无数据时，可以残留回声。组件故障时继续保存麦克风原声，并在会议里提示。

## 一小时会议预算和选型

在「设置」或会前的「配置智能服务」顶部展开「推荐组合」。可选日常例会、投资尽调、英文访谈、长文研读。点击组合会同时填入转写、实时问答和完整纪要模型。核对两项服务的密钥并保存后生效。单独配置的任务模型优先，估算也会优先使用它们。选组合不会启动转写、开通服务或发送数据。

「价格与选型」列出每款预设的优点、限制、适用场景和官方价目链接。「调整用量」只影响本页的预算。默认单路 60 分钟、实时分析 180 次、问答 3 次、完整纪要 1 份。每次输入和输出分别假设为 2,000 / 250、4,000 / 500 和 18,000 / 2,000 Token。计算时将调用次数乘以各模型输入输出费用，加上音频时长费用，按示例汇率 1 美元折合 7 元人民币换算，最后四舍五入。假设持续发言、缓存未命中，未覆盖额外推理、材料长度差异、翻译、视觉、重试或折扣。实际以账单为准。包月、自定义和未知价格显示「待核价」。

参考价快照为 2026-12-19，更新时请复核 [DeepSeek 分时价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)、[千问北京地域](https://help.aliyun.com/zh/model-studio/model-pricing)、[Kimi](https://platform.kimi.com/docs/pricing/chat)、[OpenAI](https://developers.openai.com/api/docs/pricing/) 和 [豆包语音](https://docs.volcengine.com/docs/doubao-voice/billing-instructions?lang=zh)。默认按 DeepSeek 高峰、千问首档非思考和豆包后付费计算。单独的会后文件识别不计入实时预算。

### AA 榜单和自动更新

在「设置 → AA 榜单」直接看公开百分位、搜索厂商或模型，搜索后保留原名次。首次离线也可用，无需账号、密钥和定时任务配置。

数据来自 [ArtificialWatch Bench Index](https://artificialwatch.com/benchmarks)，ArtificialWatch，内置快照生成于 2026-12-18。按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 选取 [公开数据](https://artificialwatch.com/data) 中的 AA 百分位，过滤未覆盖模型并排序。百分位反映模型最佳评测版本在该样本内的相对位置。100 表示组内领先。AA 智能指数原分与百分位分开展示，不能据此判断语音识别能力。

打开公开榜单后先显示本地数据，再从固定地址检查新版本。应用或本机网页服务在本次运行期间每小时检查一次到期状态，距离成功检查满 24 小时才请求新数据。录音或模型任务繁忙时延后。网络失败、授权变化或数据异常时继续显示可用版本，一小时后可自动重试，也可点击「检查更新」。关闭应用后无后台进程，下次打开榜单会补查。桌面版和网页版分别将百分位、名称、厂商和时间缓存在各自资料目录下的 aw-percentiles.json，位于会议库之外。不上传会议、密钥和搜索词。

有私人 work/aa-reading.json 的开发版默认显示本地选摘，可切换到「公开百分位」。选摘和私人更新任务均不随包分发。也可在本机临时导入同版完整 API 响应页。点击「AA 完整榜单」才打开 [AA 官网](https://artificialanalysis.ai/leaderboards/models)，浏览器限制嵌入时可选「浏览器打开」。另见 [AA 数据授权](https://artificialanalysis.ai/data-api)。

## 配置 ASR 和 LLM

在会前检查的「选择 AI 服务商」选平台，或进入「设置」分别选择「纪要与问答」和「语音转写」。文字和语音可使用不同账号。预设只填入服务地址和模型，用户自行选择是否付费，Meeting Copilot 不代收款或提供共享密钥。

| 服务商 | 官方账单或充值 | 密钥与配置 |
| --- | --- | --- |
| DeepSeek | [充值](https://platform.deepseek.com/top_up) | [API Keys](https://platform.deepseek.com/api_keys) |
| 通义千问 | [阿里云充值](https://usercenter2.aliyun.com/finance/fund-management/recharge) | [百炼北京地域](https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key) |
| Kimi | [充值](https://platform.kimi.com/console/recharge) | [API Keys](https://platform.kimi.com/console/api-keys) |
| OpenAI 文字与语音 | [API 账单](https://platform.openai.com/settings/organization/billing/overview) | [API Keys](https://platform.openai.com/api-keys) |
| 豆包语音 | [火山引擎充值](https://console.volcengine.com/finance/fund/recharge) | [语音控制台](https://console.volcengine.com/speech/new/setting/apikeys?projectName=default) |
| Ollama | 本机模型无需充值 | [启动本机服务](https://docs.ollama.com/api/openai-compatibility)后填写已安装的模型 ID |

点击「充值与账单」或「创建 API Key」会在浏览器打开官方页面。请核对账号、地域、模型权限和费用。已有权限可直接填写密钥。测试只使用当前草稿，点「保存设置」或「保存并返回会前检查」才会生效。不同用途和服务地址的密钥各自保留。在已配置的平台上勾选清除并保存可移除对应密钥。手动指定的任务模型优先于默认选择。以下是初始配置。

| 设置 | 默认地址 | 默认模型或资源 |
| --- | --- | --- |
| ASR | `wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async` | 豆包 2.0 小时版 `volc.seedasr.sauc.duration` |
| 纪要 | `https://api.deepseek.com` | `deepseek-v4-pro` |
| 会中问答 | 同一 DeepSeek 端点 | `deepseek-flash` |

1. 在火山引擎的**豆包语音**控制台开通「豆包流式语音识别模型 2.0」，从 API Key 管理获取新控制台的 Key。根据开通的资源选择小时版或并发版。此处使用豆包语音的 Key。
2. 在 DeepSeek API 平台创建 API Key，并在纪要与问答的设置卡片填写。
3. 可分别测试纪要和问答模型，每次发送一条短消息。豆包实时转写测试仅握手鉴权。其他兼容语音服务会收到一秒合成音。测试可能计费，不读取会议资料。测试后记得保存。
4. 开始录音时勾选「实时转写」。可以选录几十秒普通话、英文术语和数字，验证临时字幕、定稿，以及点击时间戳回听。

- 豆包按音源建立独立 WebSocket，将大约 200 毫秒的 PCM 分包持续发送，接收临时字幕和二遍定稿。句时间戳映射到同一会议时间轴；定稿等对应录音落盘后保存。每次暂停结束当前流，恢复时新开流。断线时继续本地录音，网络恢复后会继续发送；停止录音后用本次已保存的缺口片段补转。
- 会后「重新转写」可以修补未完成片段，也可以重跑未校正的片段。豆包会后转写方式与「导入录音」共用本机偏好，每次发送仍需确认。
- 词库可设置全局和项目条目。启用相应操作时随请求发送热词。人工校正参考单独保存。
- 纪要生成使用当前逐字稿、人工笔记和会议信息。长会议先逐段提取，再聚合与全局复核。有效原文引用可以点击回听。
- 「自定义」允许填写兼容 OpenAI 的 HTTPS 地址或本机 HTTP 地址。文字使用 Chat Completions，语音使用 Audio Transcriptions。自定义平台没有内置充值入口。
- 转写、纪要和问答均由用户授权发送相应内容。敏感会议关闭模型调用，仍可录音、写笔记、回听和导出。

### 豆包会后文件识别

1. 在[豆包语音控制台](https://console.volcengine.com/speech/new/setting/apikeys?projectName=default)核对当前项目和 API Key 是否有「录音文件识别 2.0 标准版」权限（`volc.seedasr.auc`）。文件服务单独计费。保留原来的实时 ASR 地址、资源 ID 和实时转写密钥。在「设置 → 语音转写」的「录音文件 API Key」填入单独的文件服务密钥。若未显示此输入框，先选「豆包语音」。
2. 可先点「测试文件标准版」，再保存设置。单独配置文件密钥即可做会后识别，实时和流式补转仍使用实时转写密钥。文件密钥留空保留已保存的值，明确清除后恢复使用实时转写密钥。测试会向豆包发送 1 秒合成音，可能计费，不读取会议录音或专业词库。「测试语音转写」只验证实时语音。遇到 HTTP 403 请核对文件服务授权和账户状态。
3. 在「导入录音」或逐字稿的「重新转写」中选择「录音文件识别 2.0 标准版」。没有已保存的偏好时，已配置独立密钥的用户默认选中标准版，否则选用流式补转。应用会记住之后的选择。若已获得极速版权限，还可选择 `volc.bigasr.auc_turbo`。应用不会在两种服务间自动重发音频。
4. 文件模式把本机录音转为单声道 16 kHz WAV，新任务每批最多 5 分钟。每次将音频和热词直传豆包，不创建公网下载链接。标准版提交成功后保存任务编号，重启后按原方式补转会继续查询已受理的任务。进度按已完成的音频时长计算。已受理的云端任务可能在退出应用后继续处理和计费。
5. [标准版提交文档](https://docs.volcengine.com/docs/doubao-voice/task-submission-http-1?lang=zh)列出音频 URL，应用采用的 `audio.data` 直传方式仍需实际账号验证。如果服务拒绝直传，请改选「流式补转」。该方式接近录音原时长，无需重新导入原始文件。[结果查询](https://docs.volcengine.com/docs/doubao-voice/result-query-http-1?lang=zh)和[文件版本说明](https://docs.volcengine.com/docs/doubao-voice/access-must-read-1?lang=zh)可用于核对服务状态。

[豆包双向流式 API 文档](https://docs.volcengine.com/docs/doubao-voice/bidirectional-streaming-automatic-speech-recognition-websocket?lang=zh) · [DeepSeek API 文档](https://api-docs.deepseek.com/)

## 本地数据、备份与恢复

- SQLite 数据库和音轨在 `~/Library/Application Support/Meeting Copilot/library/`。应用不会创建云同步、账号或远程数据库。
- 录音按音源约每两秒提交一个可独立打开的单声道 16 kHz PCM WAV。音频文件先写入临时文件，再同步到磁盘并原子改名，随后更新 SQLite 索引。进程异常中止后，启动会重新识别已写完的分段；最后尚未提交的少量内容可能丢失。
- Markdown 约在停止输入 400 ms 后保存。切换工作区会刷新待保存内容，数据库写入前的短暂草稿也保存在本应用的本地存储中。
- API Key 使用 Electron safeStorage 的 macOS 钥匙串加密能力保护。媒体、笔记及导出文件由本机文件权限保护；有磁盘加密要求时可启用 FileVault。
- 在设置中创建备份会导出数据库快照和音频目录。恢复会校验备份并重启；此前资料仍可在应用支持目录的 `library-before-restore-…` 中找到。备份不包含 API Key。
- 删除会议需要确认，并删除对应文档、搜索索引和音频文件。已另行保存的备份要在备份位置管理。

## 故障排查

| 现象 | 处理 |
| --- | --- |
| 系统音频或双轨无法启动 | 在「系统设置 → 隐私与安全性 → 屏幕与系统音频录制」检查对应应用，授权后退出再开。点击录音前先播放远端声音测电平。 |
| 从旧安装包切换后，显示已开启录屏权限但仍提示授权 | 录屏授权跟随应用签名。移除列表里的旧条目后，添加并开启 `~/Applications/Meeting Copilot.app`。也可在终端运行 `/usr/bin/tccutil reset ScreenCapture app.meetingcopilot.desktop` 清除该应用的录屏授权，再为固定版重新授权。完成后用 `⌘Q` 退出并重开。 |
| 麦克风无波形或中途失去设备 | 检查系统输入设备、静音和应用权限，连接耳机后重新选择麦克风。不同应用占用独占音频设备时先释放该设备。 |
| 录到两个轨道却只有一个有人声 | 分别回听麦克风和系统音频。暂停扬声器外放，使用耳机，并请本人与远端分别发言确认。 |
| 转写失败、限流或没有结果 | 检查 Base URL、模型和 API Key；确认供应商支持文件转写格式和流式参数。失败片段可重新转写。 |
| 钥匙串暂不可用 | 在「设置」点「重试读取」，按 macOS 提示解锁或授权。使用固定启动器可以让日常代码更新沿用同一个签名。 |
| 按时间戳定位后没有声音 | 片段可能对应另一个音源，或该时间点处于音源间隙。切换回听音源检查。 |
| 导入失败 | 确认文件能在本机播放并有足够空间，使用普通未加密的 WAV、MP3 或 M4A 文件。 |
| 可用空间不足 | 为本机释放空间后继续；已提交的录音分段仍可回听。 |

## 验证与实现

```bash
npm run probe:audio
npm run probe:audio -- --auto
npm run probe:audio -- --native
npm run typecheck
npm test
npm run package:mac
```

音频探针把 WAV 和信号报告保存到 `work/audio-probe-results/`。普通模式可逐项测试麦克风、系统和双轨。原生自动模式请求权限后播放短控制音测试系统和双轨。做耳机兼容性验收时，先将会议声音路由到耳机，分别确认远端、本地两轨，再重复暂停、恢复、回听及异常退出的测试。真实 ASR/LLM 和应用兼容性需要用自己的模型账号及会议客户端验收。

主进程模块位于 `src/main`，受限 IPC 在 `src/preload`，界面在 `src/ui`，Swift 音频进程在 `native`。模型接口在 `src/main/providers.ts`。React 无法直接读写数据库、磁盘或 API Key；音轨回听走只支持会议 ID 与合法音源的本地范围请求协议。
