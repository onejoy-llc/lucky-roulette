#!/bin/zsh
# ダブルクリックで管理画面を開きます。終わったらこの黒い画面を閉じてください。
cd "$(dirname "$0")"
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
URL="http://localhost:8842/admin/"
if curl -s -o /dev/null "http://localhost:8842/api/config"; then
  open "$URL"; exit 0
fi
(sleep 1; open "$URL") &
echo "管理画面を起動しました： $URL"
echo "使い終わったら、この画面を閉じてください。"
node server.js
