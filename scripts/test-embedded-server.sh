#!/bin/zsh
# 测 App 里内置的联机服务器（src/mac/Server.swift）：
# 先把它和一个命令行外壳一起编译，跑在系统随便挑的端口上，再用 tests/embedded.js 从外面访问。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/build"
OUT="$BUILD/gd-server-cli.out"
ERR="$BUILD/gd-server-cli.err"

mkdir -p "$BUILD"
echo "› 编译内置服务器（Swift）"
swiftc -swift-version 5 -O -sdk "$(xcrun --show-sdk-path)" \
  "$ROOT/src/mac/Server.swift" "$ROOT/scripts/server-cli/main.swift" \
  -o "$BUILD/gd-server-cli" \
  -framework Network -framework JavaScriptCore

echo "› 启动（端口 0：让系统随便挑一个）"
# 先删掉上次留下的输出。后台任务的重定向是在子进程里才生效的，
# 不删的话下面“输出文件非空了吗”的检查会偶尔读到上一次的旧文件。
rm -f "$OUT" "$ERR"
"$BUILD/gd-server-cli" "$ROOT/src/web" 0 > "$OUT" 2> "$ERR" &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in {1..300}; do
  [ -s "$OUT" ] && break
  if ! kill -0 $SERVER 2>/dev/null; then break; fi
  sleep 0.1
done
if [ ! -s "$OUT" ]; then
  echo "内置服务器没有启动："; cat "$ERR"; exit 1
fi
PORT="$(node -e '
  try {
    process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).port));
  } catch (error) {
    console.error("内置服务器的启动信息看不懂：" + require("fs").readFileSync(process.argv[1], "utf8"));
    process.exit(1);
  }
' "$OUT")"
echo "  端口 $PORT"

echo "› 用 HTTP 访问它"
node "$ROOT/tests/embedded.js" "http://127.0.0.1:$PORT"
