#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)'; then
  printf '%s\n' 'Meeting Copilot 网页版需要 Node.js 24 或更新版本。'
  exit 1
fi
if [[ -f server.cjs ]]; then
  exec node server.cjs --open "$@"
fi
printf '%s\n' '请先构建 Meeting Copilot 网页版。'
exit 1
