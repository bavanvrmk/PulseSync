#!/bin/bash
set -euo pipefail
dist="$1"
lib="$dist/libASPL"
root="$dist/root/Library"
driver="$root/Audio/Plug-Ins/HAL/ReevedSurround.driver"
support="$root/Application Support/Reeved"
mkdir -p "$driver/Contents/MacOS" "$driver/Contents/Resources" "$support" "$root/LaunchAgents"
revision=633e0f70203edd87d320fc5a3cae901e1363aac5
if [[ ! -d "$lib" ]]; then
  git clone -q https://github.com/gavv/libASPL.git "$lib"
fi
git -C "$lib" checkout -q --detach "$revision"
test "$(git -C "$lib" rev-parse HEAD)" = "$revision"
cp "$lib"/LICENSE* "$driver/Contents/Resources/"
cp audio/Info.plist "$driver/Contents/"
cp audio/app.reeved.output.plist "$root/LaunchAgents/"
plutil -lint "$driver/Contents/Info.plist" "$root/LaunchAgents/app.reeved.output.plist"
cmake -S "$lib" -B "$dist/aspl-build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_POLICY_VERSION_MINIMUM=3.5
cmake --build "$dist/aspl-build" --target libASPL -j 3
flags=(-std=c++17 -O2 -framework CoreFoundation -framework CoreAudio -framework AudioToolbox)
aspl=(-I"$lib/include" "$dist/aspl-build/libASPL.a")
clang++ "${flags[@]}" audio/Driver.cpp "${aspl[@]}" -bundle -o "$driver/Contents/MacOS/ReevedSurround"
clang++ "${flags[@]}" audio/Driver.cpp "${aspl[@]}" -DTEST_LOOPBACK -o "$dist/test-driver"
"$dist/test-driver"
clang++ "${flags[@]}" audio/Audio.cpp -DTEST_CAPTURE -o "$dist/test-capture"
"$dist/test-capture"
clang++ "${flags[@]}" audio/Audio.cpp -dynamiclib -o "$dist/libReevedAudio.dylib"
clang++ "${flags[@]}" -fobjc-arc -framework AppKit audio/Watch.mm -o "$support/OutputWatch"
for item in "$driver" "$support/OutputWatch" "$dist/libReevedAudio.dylib"; do
  codesign -fs - "$item"
  codesign --verify --strict "$item"
done
