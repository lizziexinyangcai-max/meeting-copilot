# 懂王 · Meeting Copilot

**The meeting expert simulator.** When someone says “95% retention”, ask about the denominator. Then ask how much revenue the missing customer took with them.

[Try the interactive examples](https://lizziexinyangcai-max.github.io/meeting-copilot/#try) · [Releases](https://github.com/lizziexinyangcai-max/meeting-copilot/releases) · [简体中文](README.md) · [Privacy and security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

A local-first desktop workspace for investment interviews and due diligence. Record the microphone and system output on separate tracks, write notes, review a transcript, and follow evidence back to the audio. Optional services provide transcription, translation, two-minute summaries and follow-up questions. The desktop interface is currently in Simplified Chinese.

## Inside the desktop app

The screenshots show the macOS app with a fictional pitch, notes and sample AI responses. [View all three screenshots](https://lizziexinyangcai-max.github.io/meeting-copilot/#screens).

![Bilingual transcript, two-minute summaries and notes in the macOS app](docs/images/workspace.png)

<details>
<summary>Due diligence questions and their sources</summary>

![Key metrics and follow-up questions with timestamps](docs/images/diligence.png)

</details>

<details>
<summary>Meeting minutes and follow-up Q&A</summary>

![Minutes and a conversation about customer retention with links to the transcript](docs/images/minutes.png)

</details>

## Download the desktop app

In v1.8.0, drop several recordings into one meeting, reorder them and save them locally. Confirm transcription to get one continuous transcript. Append more files later or retry unfinished segments. Settings adds 12 cloud model presets, local LM Studio and four transcription options including Deepgram and Mistral.

Type `/` in your notes to insert a list or table. Use Tab to nest items, drag to resize screenshots and jump back to the recording from a paragraph. Markdown is still available.

Meeting Copilot selects transcription hints locally from 28 industry packs using the meeting topic, included materials and recent transcript. Preview the selection before recording or disable it in transcription settings.

On v1.5.x through v1.7.0, check for updates in Settings. The default Windows installation can update and restart after confirmation. Mac and portable builds require manual replacement. Earlier versions need a manual download. Pause and resume are available from v1.6.0.

**v1.8.0** · No compiler or Node.js required. In-place upgrades under the same OS account normally retain settings and encrypted keys. Leave saved key fields blank. On macOS 15 or newer, select [Apple silicon](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-macOS-arm64.dmg) or [Intel](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-macOS-x64.dmg) and drag the app into Applications. On Windows 10/11 x64, use the [per-user installer](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-Windows-x64-Setup.exe) or [portable ZIP](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/Meeting-Copilot-1.8.0-Windows-x64.zip).

The Mac app is ad hoc signed and not notarized. The Windows build has no publisher signature. Check the origin and [SHA-256 hashes](https://github.com/lizziexinyangcai-max/meeting-copilot/releases/download/v1.8.0/SHA256SUMS.txt) before installing. Public builds use transcription-provider speaker labels. The local speaker model remains optional for source builds.

## Windows 10/11 x64 preview

For the portable version, extract the entire ZIP, then launch `Meeting Copilot.exe`. This unsigned preview still needs Windows hardware validation. From source use Node.js 24 x64, `npm ci`, `npm run setup:electron`, optional `npm run setup:speakers`, then `npm run start:win`. Build a portable archive with `npm run package:win`. The library stays in `%LOCALAPPDATA%\Meeting Copilot`. [Windows guide](WINDOWS.md).

## Install from source on macOS

Use macOS 15 or later, Node.js 24 with npm, and Xcode Command Line Tools. Keep the project in a trusted, stable directory. The fixed launcher loads the desktop build from this checkout.

```sh
npm run doctor
npm ci
npm run setup:electron
npm run doctor -- --desktop
npm start
```

The desktop launcher is installed in `~/Applications`. Quit the app before rebuilding with `npm start`. Keep your original checkout in place. The installer checks for an existing launcher and refuses to redirect it to another directory.

Optional speaker matching uses a separate download. Run `npm run setup:speakers` and rebuild. The downloader verifies the model checksum. Embeddings are compared in memory within a meeting and track. Short, noisy or overlapping turns can be marked uncertain. Without the model the app can use provider labels.

## First meeting

1. In **会前检查** choose **线下面谈** for the microphone, **线上会议** for dual tracks or **已有录音** to import a recording. Existing users can open the same check from **全部会议**.
2. Select **敏感会议** to disable external transcription and AI. Click **填写会议信息**, enter a title and choose **创建会议**. Creating a meeting opens the next dialog without starting a recording.
3. Get consent before recording. Click **开始录音** or **仅保存到本机** for a local import. Grant only the permissions needed for your capture mode. For dual tracks, check both microphone and screen/system audio permissions and play back a short test.
4. To enable transcription and AI, open **设置**. Configure your own credentials under **语音转写** and **纪要与问答**. The default services are Doubao Speech and DeepSeek. Recorded-file recognition has a separate optional key and may require separate access. The dedicated file test sends one second of synthetic sound and may incur charges. Full recorded-file acceptance with a newly authorized account is still pending.

## Choose your provider

Select DeepSeek, Qwen (Beijing), Kimi, OpenAI, local Ollama or a compatible endpoint. Speech uses its own setting for Doubao, OpenAI or compatible transcription servers. **充值与账单** opens the provider's billing page and **创建 API Key** opens its key console. Use your own account. The app never takes payment. Testing a draft can incur API fees and never saves it automatically. Save to apply changes. Credentials are kept separately by purpose and endpoint. Explicit per-task routes take precedence.

**推荐组合** fills in speech, live analysis and minutes models together. Review the draft and save to apply. **价格与选型** compares prices and tradeoffs. **调整用量** changes the illustrative one-hour budget only. Default assumptions are one audio track, 180 analysis calls, three questions and one final report, with an editable example exchange rate. Rates are a snapshot, and actual charges vary.

**AA 榜单** displays searchable percentiles offline, without an account or API key. The embedded data is filtered and sorted from the AA percentile column of [ArtificialWatch Bench Index](https://artificialwatch.com/benchmarks), 2026-12-18, ArtificialWatch, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Ranks compare the best variant of each model within the covered sample. No raw benchmark scores are bundled.

After the public list opens, the app checks the [public feed](https://artificialwatch.com/data) when due every 24 hours while running. Updates wait for recording and other busy tasks. Failures retain the previous snapshot and retry after an hour. Reopen the list to catch up after quitting. Requests exclude search terms, meeting content and credentials. Private selections and local import previews remain separate. Opening the original [AA site](https://artificialanalysis.ai/leaderboards/models) is optional.

## Data boundaries

- Recording and note-taking work without an API key. Desktop API credentials are protected with macOS Keychain-backed storage. The local meeting library and exported files do not have application-level encryption.
- Transcription sends selected audio and vocabulary to the configured endpoint. AI features can send transcript excerpts, notes, questions and approved context. Review each destination before enabling it. Vision analysis and Feishu publishing require explicit action.
- The local web edition uses separate storage. Keep its server on loopback and keep the access link private. See [web setup](WEB.md).
- For support, expand **查看诊断信息** and review the short report before sharing it. Avoid posting full logs, personal paths, meeting materials or credentials.

## Development and review

`npm run check` runs file checks, type checking, tests, macOS builds and loopback web regression tests. `npm run test:setup` exercises the three guided creation paths in an isolated Electron window without recording. `npm run test:transcript` verifies live scrolling with synthetic segments.

`npm run source:verify` creates a review archive, verifies each file, installs dependencies in a temporary directory and runs the checks there. It requires npm registry access or a populated cache. The archive omits the model and private workspace files. Review the generated dependency list and source manually before distribution. Project code and original artwork use [Apache-2.0](LICENSE). See [NOTICE](NOTICE) for third-party data.
