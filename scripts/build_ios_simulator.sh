#!/bin/bash
# Build an installable simulator app. Linker-only signing breaks SecureStore.
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/sync_mobile_native.cjs
arch=$(uname -m)
xcodebuild -workspace apps/mobile/ios/app.xcworkspace -scheme app \
  -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath .local/ios-derived -jobs 4 ARCHS="$arch" ONLY_ACTIVE_ARCH=YES \
  CODE_SIGNING_ALLOWED=YES build
app=.local/ios-derived/Build/Products/Debug-iphonesimulator/app.app
codesign --verify --strict "$app"
test -f "$app/_CodeSignature/CodeResources"
xcent=.local/ios-derived/Build/Intermediates.noindex/app.build/Debug-iphonesimulator/app.build/app.app-Simulated.xcent
identifier=$(plutil -extract application-identifier raw "$xcent")
[[ "$identifier" == *."$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" ]]
version=$(plutil -extract CFBundleShortVersionString raw "$app/Info.plist")
test "$version" = "$(plutil -extract EXUpdatesRequestHeaders.X-Juguang-RN-Version raw "$app/Expo.plist")"
test "$(plutil -extract CFBundleVersion raw "$app/Info.plist")" = "$(plutil -extract EXUpdatesRequestHeaders.X-Juguang-RN-Build raw "$app/Expo.plist")"
mkdir -p .local/app-packages
output=".local/app-packages/juguang-$version-ios-simulator-$arch.zip"
ditto -c -k --sequesterRsrc --keepParent "$app" "$output"
echo "$output"
