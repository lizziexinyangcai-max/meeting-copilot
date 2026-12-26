# 懂王 · Meeting Copilot · Windows 预览版

面向 Windows 10 / 11 x64（Intel 或 AMD 64 位）。此包尚未进行 Windows 实机录音验收，也没有项目发布者的代码签名。首次试用请用非敏感内容并保留备用录音。请从可信来源获取完整压缩包，遵循设备安全策略，无需管理员权限。

## 下载 v1.8.0

[安装版 EXE](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-Windows-x64-Setup.exe) · [便携版 ZIP](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-Windows-x64.zip) · [校验文件](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/SHA256SUMS.txt)

已装 v1.5.x 至 v1.7.0 的用户可以在「设置 → 应用更新」检查新版。默认路径安装版确认后会自动安装并重启。若下载超时，请使用上方官方链接。v1.6.0 起支持暂停与续传。

首次安装推荐安装版。手动升级时请先退出旧版。双击安装文件，安装到当前用户的本机程序目录。完成后从开始菜单启动。卸载时在「设置 → 应用」中选择 Meeting Copilot，会议资料和凭据仍保留在当前 Windows 账户中。无需编译。便携版请按下方第一步启动。

## 首次启动

1. 仅便携版需要此步骤。选择「全部解压」，把整个 Meeting Copilot 文件夹放在本机可写、可信的位置。双击里面的 `Meeting Copilot.exe`，保留旁边的 DLL、locales 和 resources。无需安装 Node.js。更新前退出应用，将新版完整解压至新文件夹。
2. 打开「会前检查」。线下面谈选「仅麦克风」，只听远端选「仅系统音频」。自己也要发言时选「双音源」。打开 Windows 设置，搜索「麦克风隐私」，允许桌面应用访问麦克风。
3. 让会议软件使用系统默认播放设备。系统音频使用 [Electron 回环](https://www.electronjs.org/docs/latest/api/session#sessetdisplaymediarequesthandlerhandler-opts)，会包含通知、音乐和其他应用的声音。连接时会短暂请求屏幕共享，随后停止视频轨，录音不保存画面。另行点击截图才保存截图。录音前请取得参会者同意。
4. 首次试录建议先不开转写。播放一段语音，自己同时说话，暂停后继续，结束并分别回听两轨。外放时开启回声消除，重复收音严重时可改用耳机。换耳机或扬声器后请重新试录。录音时关闭窗口会最小化，结束录音后可退出。请勿让电脑进入睡眠。
5. 在「设置」里选择语音和文字服务，配置自己的密钥。豆包实时和文件识别分别配置，DeepSeek 等文字模型独立选择。开启相应功能前检查发送目的地。录音和笔记可以离线使用，在线转写及模型服务可能计费。公开榜单首次使用后会在应用运行期间定期检查公开数据更新。

## 数据与故障排查

- 数据通常在 `%LOCALAPPDATA%\Meeting Copilot\library`，不会随程序文件夹移动。旧电脑上用「设置 → 备份与恢复」导出后再在新电脑恢复。恢复前先备份目标电脑的资料，恢复会替换当前资料库，重新选择授权目录并配置密钥。不要把已含个人数据的目录发给其他人。
- 密钥文件由 [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) 使用 Windows 账户加密，无法直接从 Mac 复制。会议库和备份没有整体加密，请保护电脑账户和磁盘。
- 无系统声音时，确认系统默认输出正在播放、没有静音，会议软件也使用相同输出。远程桌面、虚拟设备和受保护媒体可能无法录制。无麦克风时检查隐私开关、输入设备和占用情况。
- 16 kHz 单声道 16 位 PCM WAV 可以直接导入。其他录音通过本机 Windows 媒体组件转换，可用格式取决于已安装的解码器。1.4.0 使用 PDFium 离线提取文字层，最多 500 页、50 万字。混合 PDF 只提取有文字的页面。整份无文字层的 PDF 才会调用 Windows OCR，每份最多 30 页。遇到语言包或超时错误可先导出可搜索 PDF，再导入。转换和识别需要系统 Windows PowerShell 5.1 及对应的 Windows 组件，组织策略可能限制使用。请勿关闭安全策略。可改用标准 WAV、TXT 或 DOCX。
- 公开安装版和便携版未内置可选音色模型，使用语音服务的发言人标签，可手动更正姓名。反馈时用会前检查中的诊断报告，不要附会议资料或密钥。

## 从源码运行

在项目根目录使用 Node.js 24 x64 和 npm，先执行 `npm ci` 与 `npm run setup:electron`。需要本机音色识别时执行 `npm run setup:speakers`。运行 `npm run doctor -- --desktop` 检查环境，再执行 `npm run start:win`。

使用 `npm run package:win` 生成 outputs 下的 ZIP 和 SHA-256 文件。可在 Mac 上交叉构建。运行时与可选音色组件按锁定版本校验。使用 Windows 自带 tar.exe 或 Mac 自带 unzip、zip 和 tar。下载受限时可预先把官方对应版本的 electron-v版本号-win32-x64.zip 放入 work，校验失败会中止。Windows 可用 `Get-FileHash .\outputs\*-Windows-x64.zip` 对照可信来源提供的校验值。

## 发布前验收

Windows 工作流在隔离的临时资料库里启动解压后的应用，检查首次使用、设置、录音文件转换和双轨分段。另用正式安装程序验证从 v1.7.0 升级到 v1.8.0、自动重启、图文笔记、多段录音的排序、追加、去重和卸载时保留额外文件。自动测试中的合成音频仅用于核对采样、分轨和时间戳。另需在 Windows 10 和 11 上实测麦克风、回环、外放双讲、暂停续录、拔出设备、异常退出恢复、密钥重启读取、截图及 OCR、音色识别、真实授权转写和 AI 纪要。

同一电脑、同一系统账户覆盖升级，通常会沿用模型、API Key 和偏好设置。不要清理应用数据。密钥框显示「已保存」时请留空。如有异常，请先核对服务商和地址，再到设置重试读取。[反馈升级问题](https://github.com/lizziexinyangcai-max/meeting-copilot/issues/new?title=%5B%E5%8D%87%E7%BA%A7%E5%8F%8D%E9%A6%88%5D+%E9%85%8D%E7%BD%AE%E6%B2%BF%E7%94%A8&body=%E5%85%AC%E5%BC%80%E5%8F%8D%E9%A6%88%EF%BC%8C%E8%AF%B7%E5%8B%BF%E6%8F%90%E4%BA%A4%E5%AF%86%E9%92%A5%E3%80%81%E6%9C%8D%E5%8A%A1%E5%9C%B0%E5%9D%80%E3%80%81%E4%BC%9A%E8%AE%AE%E5%86%85%E5%AE%B9%E6%88%96%E6%9C%AA%E8%84%B1%E6%95%8F%E6%88%AA%E5%9B%BE%E3%80%82%0A%E7%B3%BB%E7%BB%9F%E4%B8%8E%E7%89%88%E6%9C%AC%EF%BC%9A%0A%E6%97%A7%E7%89%88+%E2%86%92+%E6%96%B0%E7%89%88%EF%BC%9A%0A%E5%AE%89%E8%A3%85%E6%96%B9%E5%BC%8F%EF%BC%9A%0A%E6%98%AF%E5%90%A6%E5%90%8C%E4%B8%80%E7%B3%BB%E7%BB%9F%E8%B4%A6%E6%88%B7%EF%BC%9A%0A%E4%BC%9A%E8%AE%AE%E5%88%97%E8%A1%A8%E6%98%AF%E5%90%A6%E4%BB%8D%E5%9C%A8%EF%BC%9A%0A%E8%AE%BE%E7%BD%AE%E9%87%8C%E6%98%BE%E7%A4%BA%E5%B7%B2%E4%BF%9D%E5%AD%98%E3%80%81%E6%9C%AA%E9%85%8D%E7%BD%AE%E6%88%96%E6%8E%88%E6%9D%83%E5%A4%B1%E8%B4%A5%EF%BC%9A%0A%E9%87%8D%E8%AF%95%E5%90%8E%E7%9A%84%E7%BB%93%E6%9E%9C%EF%BC%9A)（公开页面，请勿提交密钥或会议资料）。

### 开始录音后听不到对方

自 v1.5.1 起，录制系统音频时明确请求保留本机播放，录音处理使用无声输出。若系统明确报告将抑制本机播放，应用会停止本次连接并提示。录音选择窗口可展开「录音时听不到会议声音？」。

先用无敏感信息的测试通话试录。确认会议软件与 Windows 使用同一默认扬声器，在音量混合器查看会议软件的音量。若仍遇到静音，请反馈系统版本、会议软件、音源选择、其他应用是否仍有声音以及停止后是否恢复。无需提交会议录音或密钥。
