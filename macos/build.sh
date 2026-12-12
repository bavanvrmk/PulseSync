#!/bin/bash
set -euxo pipefail
cd "$(dirname "$0")"
arch=$(node -p 'process.arch')
dist="../build/mac-$arch"
mkdir -p "$dist"
app="$dist/Reeved.app"
npm ci --ignore-scripts --no-audit
node node_modules/electron/install.js
ditto node_modules/electron/dist/Electron.app "$app"
contents="$app/Contents"
resources="$contents/Resources"
mkdir -p "$resources/app"
cp main.cjs preload.cjs package.json "$resources/app/"
cp -R ../ui "$resources/app/"
dotnet publish core -c Release -r "osx-$arch" --self-contained true -o "$resources/core"
node test.cjs "$resources/core/ReevedCore"
plist="$contents/Info.plist"
plutil -replace CFBundleIdentifier -string app.pulsesync.studio "$plist"
plutil -replace CFBundleName -string Reeved "$plist"
plutil -replace CFBundleDisplayName -string Reeved "$plist"
plutil -replace CFBundleShortVersionString -string "$(node -p 'require("./package.json").version')" "$plist"
plutil -replace NSAppleEventsUsageDescription -string "Reeved sends play and pause to Music and Spotify when you sync playback." "$plist"
plutil -replace NSLocalNetworkUsageDescription -string "Find nearby reeves and sync playback over your local network." "$plist"
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
python3 -c 'import subprocess,sys; subprocess.run([sys.argv[1],"--smoke"], timeout=70,check=True)' "$contents/MacOS/Electron"
ditto -c -k --keepParent "$app" "$dist/Reeved-$arch.zip"
