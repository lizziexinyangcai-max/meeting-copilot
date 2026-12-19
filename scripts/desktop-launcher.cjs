const { app, dialog } = require('electron')
const { entry } = require('./launcher.json')

try {
  require(entry)
} catch (error) {
  dialog.showErrorBox('Meeting Copilot 无法启动',
    '请在此项目目录重新运行 npm start，构建本地工作台。\n\n' + error.message)
  app.exit(1)
}
