# 参与开发

安装前运行 `npm run doctor` 检查基础环境。安装后可用 `npm run doctor -- --desktop` 确认 Electron 运行时及已下载的音色模型。以上检查只在本机运行。

在 macOS 15 或更新版本安装 Node.js 24 和 Xcode Command Line Tools。运行 `npm ci` 后执行 `npm run check`，检查源码清单、类型、单元测试、Swift 构建、桌面和本机网页构建及网页回归。测试仅使用临时目录和本机回环地址，无需提供模型密钥。

执行 `npm run test:setup` 以隔离的空资料库检查首次启动、敏感模式、服务设置往返和三种会议场景。它不会主动开始录音或复制诊断内容。需要验证逐字稿时，在有图形桌面的 Mac 上运行 `npm run setup:electron` 和 `npm run test:transcript`。该测试新建隔离资料库并模拟多音轨发言，结束后删除资料库。测试截图在 `work/`，不要提交。使用外部服务的测试单独执行，见 [使用手册](GUIDE.md)。

## 提交变更

- 描述用户场景、复现步骤、修改范围和测试结果。涉及录音时说明设备、系统版本和权限状态，涉及界面时检查窄窗口与深色模式。
- 只使用明确标记为合成的测试资料。不要附带真实会议名称、录音、截图、项目材料、访问链接或密钥。
- 保持录音路径独立于网络任务。新增模型调用须说明目标、触发条件、上传字段和取消方式。数据库变更应有迁移测试。
- 新文件经审阅后按路径字节顺序加入 `scripts/public-files.txt`，并确认导出脚本的文件类型规则允许。不要用整个开发目录创建公开仓库。

## 发布前

运行 `npm run source:verify` 自动生成审阅包，在临时目录核对每个文件的内容，执行独立依赖安装、构建和回归。此步骤需要 npm 网络访问或已有缓存，结束后自动清理临时目录。查看 `outputs/dependency-review.md` 中的依赖声明及待审阅事项。

公开百分位的离线快照可从 [ArtificialWatch 数据页](https://artificialwatch.com/data) 更新。先检查授权、署名与日期，将 bench-index.json 存在未纳入清单的 work 目录。执行 `node scripts/refresh-board.mjs work/bench-index.json`，核对 src/shared/aw-snapshot.ts 中的模型、日期和百分位，运行测试。只保留 AA 列的公开百分位，禁止把完整响应、AA 原始分数、私人选摘或缓存加入包内。更新机制与个人定时任务相互独立。用 `npm run source:verify -- --setup` 可从审阅包单独安装依赖并验证无私人选摘时的首次设置。

仅需导出时运行 `npm run source:review`，解压到空目录，核对清单、所有文本、测试材料和第三方声明。扫描只覆盖部分常见凭据和绝对路径，无法判定每一段文字是否含有商业秘密。核对新增内容的发布权，并在 LICENSE 与 NOTICE 中保留适用的授权与署名。重新导出后，从空目录执行安装、测试和桌面验收。公开分发应用前另行验证签名、公证及第三方许可、声明和资源打包。

## 版本与回退

1. 从最新的 main 创建短期分支。修复递增补丁版本，兼容的新功能递增次版本，不兼容变更递增主版本。发布时用 `npm version patch --no-git-tag-version`（或 minor、major）同步 package.json 和锁文件。
2. 将日期、变更、升级说明和已知限制写在 CHANGELOG.md 顶部。逐项暂存新增文件后执行 `npm run release:check`，比对 Git 跟踪文件与公开清单。再执行 `npm run source:verify` 并检查暂存差异。请勿从开发目录直接打包。
3. 合并后在干净的 main 上创建附注标签（如 `git tag -a v1.3.0 -m "Meeting Copilot 1.3.0"`），只推送该标签。GitHub Release 使用同一提交和对应日志。已发布标签不移动，修复另发补丁。
4. 回退前在设置里导出备份并退出应用。确认旧版能读取当前数据库版本后，在原项目目录切换到已知正常的发布标签，执行 `npm ci`、`npm run setup:electron` 和 `npm start`。数据库格式较新时请保留现库并使用匹配的备份，避免直接降级。恢复开发时切换回 main。

首页静态文件在 docs 下，在浏览器打开 docs/index.html 可预览。GitHub Pages 使用 main 的 /docs 目录。不得将私人计划、截图和资料加入发布清单。
