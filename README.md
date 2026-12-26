![懂王 · Meeting Copilot · 开会时的专家模拟器。你负责听懂业务，它负责记住分母。猫头鹰穿着深蓝西装，红领带垂过了桌沿。](docs/cover.svg)

# 懂王 · Meeting Copilot

**给投资人、研究员，以及所有在会上点完头才发现有问题的人。**

[界面截图](#界面截图) · [产品功能](https://lizziexinyangcai-max.github.io/meeting-copilot/#features) · [🦉 来模拟一轮](https://lizziexinyangcai-max.github.io/meeting-copilot/#try) · [下载应用](#下载安装) · [第一次开会](#五分钟开场) · [完整手册](GUIDE.md) · [Windows 预览版](WINDOWS.md) · [更新日志](CHANGELOG.md) · [English](README.en.md)

> **创始人**　我们的客户续约率有 95%。
>
> **你**　方便问一下，这个 95% 是按客户数算，还是按合同金额算？
>
> **创始人**　按客户数，20 家里续了 19 家。
>
> **你**　那没续的那一家，占去年收入的多少？

这是一个虚构的尽调片段。第一问能写在提纲里，**第二问得先听完回答**。

懂王把逐字稿、笔记和你选中的材料放在同一个本地工作台里。开启实时分析后，它会根据对话更新追问，标出信息缺口，并把引用留给你回查。问不问、怎么问，麦克风在你手里。

## 界面截图

下图截自 macOS 桌面版。会议、笔记和 AI 分析内容均为虚构示例。[在官网切换查看三张原图](https://lizziexinyangcai-max.github.io/meeting-copilot/#screens)

**会议工作台**　右侧看发言和译文，中间对照两分钟摘要，随手记下周五要追的合同明细。

![会议工作台里，双语逐字稿、分段摘要和个人笔记并排显示](docs/images/workspace.png)

<details>
<summary><strong>尽调追问</strong>　20 家续了 19 家，没续的那一家占多少收入？</summary>

![结构化数据列出续约口径，右侧列出待追问的问题和原话时间](docs/images/diligence.png)

</details>

<details>
<summary><strong>纪要与问答</strong>　会后再核对，95% 能不能写成收入留存率？</summary>

![会议纪要与问答同时显示，可从时间标记回查原话](docs/images/minutes.png)

</details>

## 一场会，三次救场

[懂王小剧场 · 六话漫画](https://lizziexinyangcai-max.github.io/meeting-copilot/#comics)　上午抓鸡蛋，下午造火箭。刚才点头的那位，听懂了吗？

| 你遇到的瞬间 | 它能帮上什么忙 |
| --- | --- |
| 上午聊芯片，下午聊游戏 | 本机按主题、材料和近期定稿从 28 个行业词包中选词。录音前可预览，豆包每次新建转写连接时更新。 |
| 会前 3 分钟，刚收到第七版 BP | 选中本次材料，检索原文，比对项目背景。也可以完全不授权文件夹。 |
| 会中 23 分钟，对方说「刚才那个数字」 | 逐字稿跟随最新发言，点击时间戳回听。实时分析每两分钟留一版摘要，追问可标记已回答或撤下。 |
| 会后 2 小时，合伙人问「这谁说的」 | 从纪要回查引用、校正发言人、导出 Word。飞书同步可选，需要单独授权。 |

还能做中英双语记录、双音源分轨、外放回声消除和会后录音导入。音色识别是可选项，短句和多人同时讲话时请回听确认。

## 下载安装

手机录了上半场，电脑录了下半场？把两段录音一起拖进「导入录音」，排好顺序、保存到本机，确认转写后就能看同一份逐字稿。已有会议也能追加，转写中断可以继续。

设置里新增 12 个云端大模型服务预设和本地 LM Studio。语音转写新增 Groq、硅基流动、Mistral 和 Deepgram。原来的配置可以保留。

笔记可以直接排版。输入 `/` 插入列表或表格，用 Tab 分层，拖动截图边角调整大小。录音时，段落自动标记时间，复盘时点一下就能听原话。仍可从「全部会议」直接导入录音。

**v1.8.0 · 无需编译，也无需安装 Node.js。** 升级前请结束录音，在设置中备份会议。已在用源码版的用户可以继续沿用固定启动器。

v1.5.x 至 v1.7.0 用户可在「设置 → 应用更新」检查新版。Windows 默认路径安装版确认后自动安装并重启。Mac 需要手动替换应用，Windows 便携版需要解压 ZIP。v1.4.0 及更早版本请手动安装。v1.6.0 起支持暂停与断点续传。

同一电脑、同一系统账户覆盖升级，通常会沿用模型、API Key 和偏好设置。不要清理应用数据。密钥框显示「已保存」时请留空。 如有异常，请先核对服务商和地址，再到设置重试读取。[反馈升级问题](https://github.com/lizziexinyangcai-max/meeting-copilot/issues/new?title=%5B%E5%8D%87%E7%BA%A7%E5%8F%8D%E9%A6%88%5D+%E9%85%8D%E7%BD%AE%E6%B2%BF%E7%94%A8&body=%E5%85%AC%E5%BC%80%E5%8F%8D%E9%A6%88%EF%BC%8C%E8%AF%B7%E5%8B%BF%E6%8F%90%E4%BA%A4%E5%AF%86%E9%92%A5%E3%80%81%E6%9C%8D%E5%8A%A1%E5%9C%B0%E5%9D%80%E3%80%81%E4%BC%9A%E8%AE%AE%E5%86%85%E5%AE%B9%E6%88%96%E6%9C%AA%E8%84%B1%E6%95%8F%E6%88%AA%E5%9B%BE%E3%80%82%0A%E7%B3%BB%E7%BB%9F%E4%B8%8E%E7%89%88%E6%9C%AC%EF%BC%9A%0A%E6%97%A7%E7%89%88+%E2%86%92+%E6%96%B0%E7%89%88%EF%BC%9A%0A%E5%AE%89%E8%A3%85%E6%96%B9%E5%BC%8F%EF%BC%9A%0A%E6%98%AF%E5%90%A6%E5%90%8C%E4%B8%80%E7%B3%BB%E7%BB%9F%E8%B4%A6%E6%88%B7%EF%BC%9A%0A%E4%BC%9A%E8%AE%AE%E5%88%97%E8%A1%A8%E6%98%AF%E5%90%A6%E4%BB%8D%E5%9C%A8%EF%BC%9A%0A%E8%AE%BE%E7%BD%AE%E9%87%8C%E6%98%BE%E7%A4%BA%E5%B7%B2%E4%BF%9D%E5%AD%98%E3%80%81%E6%9C%AA%E9%85%8D%E7%BD%AE%E6%88%96%E6%8E%88%E6%9D%83%E5%A4%B1%E8%B4%A5%EF%BC%9A%0A%E9%87%8D%E8%AF%95%E5%90%8E%E7%9A%84%E7%BB%93%E6%9E%9C%EF%BC%9A)（公开页面，请勿提交密钥或会议资料）。

| 系统 | 下载 | 如何打开 |
| --- | --- | --- |
| macOS 15+ · Apple 芯片 | [下载 DMG](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-macOS-arm64.dmg) | 打开磁盘镜像，拖入「应用程序」 |
| macOS 15+ · Intel | [下载 DMG](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-macOS-x64.dmg) | 若不确定芯片，请查看苹果菜单中的「关于本机」 |
| Windows 10 / 11 x64 预览版 | [下载安装程序](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-Windows-x64-Setup.exe) · [便携版 ZIP](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-Windows-x64.zip) | 双击 Setup.exe，或全部解压便携版后运行 Meeting Copilot.exe |

Mac 版采用临时签名，未经 Apple 公证。Windows 版没有发布者签名。首次打开可能出现安全提示，请核对下载来源及 [SHA-256 校验清单](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/SHA256SUMS.txt)，遵循设备安全策略。Windows 实机双轨录音待验证。[安装与权限](GUIDE.md#安装与启动) · [Windows 指南](WINDOWS.md)

## 五分钟开场

<details>
<summary>开发者从源码构建（已下载安装包可跳过）</summary>


[首个公开版本](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/tag/v1.3.0) 提供源码。准备 **Node.js 24** 和 npm，从 [Releases](https://github.com/lizziexinyangcai-max/meeting-copilot/releases) 下载 Source code (zip) 并解压，在项目根目录运行下列命令。

| 电脑 | 启动前 |
| --- | --- |
| macOS 15+ | 安装 Xcode Command Line Tools。启动器固定在首次构建的目录，请保留项目文件夹。[权限说明](GUIDE.md#macos-权限) |
| Windows 10 / 11 x64 | 使用 x64 版 Node.js。处于预览阶段，实机双轨录音待验证。[Windows 指南](WINDOWS.md) |

```sh
npm ci
npm run setup:electron
npm start
```

</details>

1. 先选「线下面谈」，新建一场敏感会议。征得同意后试录 30 秒，结束并回听。**本地录音和笔记无需 API Key。**
2. 想要实时追问，在「设置」配置语音转写和文字模型，比如豆包语音和 DeepSeek。新建非敏感会议，勾选实时转写，在「核心摘要」确认分析范围。
3. 线上会议选「双音源」。公开安装包使用转写服务的发言人标签，可在逐字稿中手动改名。本机音色模型为[源码版可选组件](GUIDE.md#实时摘要发言人翻译和尽调问题)。

**已经有录音？** 选择「已有录音」，可以先保存到本机。豆包文件识别与实时转写的服务权限可不同，直传仍待已授权账户完整验证。[文件转写说明](GUIDE.md#豆包会后文件识别)

## 开会一小时，谁买单？

你直接向所选服务商付费。设置里可以比较模型组合、查看一小时预算估算和 AA 百分位。转写时长、音轨数、分析频率都会影响费用。也可选本机 Ollama 处理文字任务，语音转写需另配。[选型与预算](GUIDE.md#一小时会议预算和选型)

## 这场会，有些话得留在屋里

- 录音、笔记和索引默认保存在本机。敏感会议关闭外部转写与 AI。资料库和备份没有整体加密，请保护电脑账户和备份。
- 使用云端转写、模型或飞书时，相应内容会发往你选定的服务。请先征得参会者同意，确认材料范围。[数据边界](SECURITY.md)
- 公开榜单首次打开后会定期联网检查更新，无需个人榜单密钥。百分位取自 [ArtificialWatch Bench Index](https://artificialwatch.com/benchmarks)，已筛选并排序，遵循 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。[数据说明](GUIDE.md#aa-榜单和自动更新)

## 一起把问题问得更好

欢迎提交一个「当时就该这么问」的**虚构案例**。请勿上传真实会议、BP、截图或密钥。模型会犯错，投资判断和事实核对仍由你负责。

[贡献指南](CONTRIBUTING.md) · [本机网页版](WEB.md) · [版本与回退](CONTRIBUTING.md#版本与回退) · [Apache-2.0](LICENSE) · [第三方声明](NOTICE)
