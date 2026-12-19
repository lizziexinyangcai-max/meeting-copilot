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

| 你遇到的瞬间 | 它能帮上什么忙 |
| --- | --- |
| 会前 3 分钟，刚收到第七版 BP | 选中本次材料，检索原文，比对项目背景。也可以完全不授权文件夹。 |
| 会中 23 分钟，对方说「刚才那个数字」 | 逐字稿跟随最新发言，点击时间戳回听。实时分析每两分钟留一版摘要，追问可标记已回答或撤下。 |
| 会后 2 小时，合伙人问「这谁说的」 | 从纪要回查引用、校正发言人、导出 Word。飞书同步可选，需要单独授权。 |

还能做中英双语记录、双音源分轨、外放回声消除和会后录音导入。音色识别是可选项，短句和多人同时讲话时请回听确认。

## 下载安装

**v1.3.1 · 无需编译，也无需安装 Node.js。** 请先退出旧版，升级前在设置中备份会议。已在用源码版的用户可以继续沿用固定启动器。

| 系统 | 下载 | 如何打开 |
| --- | --- | --- |
| macOS 15+ · Apple 芯片 | [下载 DMG](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.3.1/Meeting-Copilot-1.3.1-macOS-arm64.dmg) | 打开磁盘镜像，拖入「应用程序」 |
| macOS 15+ · Intel | [下载 DMG](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.3.1/Meeting-Copilot-1.3.1-macOS-x64.dmg) | 若不确定芯片，请查看苹果菜单中的「关于本机」 |
| Windows 10 / 11 x64 预览版 | [下载安装程序](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.3.1/Meeting-Copilot-1.3.1-Windows-x64-Setup.exe) · [便携版 ZIP](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.3.1/Meeting-Copilot-1.3.1-Windows-x64.zip) | 双击 Setup.exe，或全部解压便携版后运行 Meeting Copilot.exe |

Mac 版采用临时签名，未经 Apple 公证。Windows 版没有发布者签名。首次打开可能出现安全提示，请核对下载来源及 [SHA-256 校验清单](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.3.1/SHA256SUMS.txt)，遵循设备安全策略。Windows 实机双轨录音待验证。[安装与权限](GUIDE.md#安装与启动) · [Windows 指南](WINDOWS.md)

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
