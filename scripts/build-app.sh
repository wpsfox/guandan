#!/bin/zsh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/build"
DIST="$ROOT/dist"
APP="$DIST/掼蛋.app"
ICONSET="$BUILD/AppIcon.iconset"
SOURCE_ICON="$ROOT/assets/icon-1024.png"
SDK="$(xcrun --show-sdk-path)"

command -v swiftc >/dev/null || { echo "需要安装 Xcode Command Line Tools"; exit 1; }
command -v iconutil >/dev/null || { echo "找不到 iconutil"; exit 1; }

rm -rf "$BUILD" "$APP"
mkdir -p "$BUILD" "$DIST" \
  "$APP/Contents/MacOS" "$APP/Contents/Resources/web" "$ICONSET"

echo "› 编译通用二进制（Apple Silicon + Intel）"
# main.swift 是窗口和手柄；Server.swift 是内置的联机房间（要用 Network 和 JavaScriptCore）
SOURCES=("$ROOT/src/mac/main.swift" "$ROOT/src/mac/Server.swift")
FRAMEWORKS=(-framework AppKit -framework WebKit -framework GameController -framework Network -framework JavaScriptCore)
swiftc -swift-version 5 -O -target arm64-apple-macos13.0 -sdk "$SDK" \
  "${SOURCES[@]}" -o "$BUILD/Guandan-arm64" "${FRAMEWORKS[@]}"
swiftc -swift-version 5 -O -target x86_64-apple-macos13.0 -sdk "$SDK" \
  "${SOURCES[@]}" -o "$BUILD/Guandan-x86_64" "${FRAMEWORKS[@]}"
lipo -create "$BUILD/Guandan-arm64" "$BUILD/Guandan-x86_64" -output "$APP/Contents/MacOS/Guandan"
chmod +x "$APP/Contents/MacOS/Guandan"

echo "› 生成应用图标"
sips -z 16 16     "$SOURCE_ICON" --out "$ICONSET/icon_16x16.png"      >/dev/null
sips -z 32 32     "$SOURCE_ICON" --out "$ICONSET/icon_16x16@2x.png"   >/dev/null
sips -z 32 32     "$SOURCE_ICON" --out "$ICONSET/icon_32x32.png"      >/dev/null
sips -z 64 64     "$SOURCE_ICON" --out "$ICONSET/icon_32x32@2x.png"   >/dev/null
sips -z 128 128   "$SOURCE_ICON" --out "$ICONSET/icon_128x128.png"    >/dev/null
sips -z 256 256   "$SOURCE_ICON" --out "$ICONSET/icon_128x128@2x.png" >/dev/null
sips -z 256 256   "$SOURCE_ICON" --out "$ICONSET/icon_256x256.png"    >/dev/null
sips -z 512 512   "$SOURCE_ICON" --out "$ICONSET/icon_256x256@2x.png" >/dev/null
sips -z 512 512   "$SOURCE_ICON" --out "$ICONSET/icon_512x512.png"    >/dev/null
cp "$SOURCE_ICON" "$ICONSET/icon_512x512@2x.png"
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

echo "› 打包网页资源"
ditto "$ROOT/src/web" "$APP/Contents/Resources/web"
cp "$ROOT/src/mac/Info.plist" "$APP/Contents/Info.plist"

echo "› 校验与临时签名"
plutil -lint "$APP/Contents/Info.plist" >/dev/null
codesign --force --deep --sign - "$APP" >/dev/null
codesign --verify --deep --strict "$APP"
touch "$APP"

echo "› 生成交付压缩包"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$DIST/掼蛋-macOS.zip"

echo ""
echo "完成：$APP"
echo "压缩包：$DIST/掼蛋-macOS.zip"
du -sh "$APP" "$DIST/掼蛋-macOS.zip"
