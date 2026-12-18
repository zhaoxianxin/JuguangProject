# Android Studio 调试

当前 Debug / Release 均内置完整 RN 页面及资源；已移除开发客户端和服务器发现/地址输入页。安装后直接使用内置或兼容缓存版本，不需要 Metro 提供首屏。

## 打开工程

在 Android Studio 打开 `apps/mobile/android`，完整路径：

```text
/Users/apple/Documents/ChatGPT/JuguangProject/apps/mobile/android
```

执行 Sync Project with Gradle Files，选择 `app` / `debug` 后运行。Gradle JDK 使用 Java 21；本机路径为 `/Users/apple/Library/Java/JavaVirtualMachines/jbr-21.0.11/Contents/Home`，Android SDK 为 `/Users/apple/Library/Android/sdk`。

若从 Finder 打开 IDE 后提示找不到 Node，可关闭 Android Studio 后使用项目根目录的 `scripts/open_android_studio.command` 打开，它只为本次进程补齐 Node/JDK 环境。

## 本地接口

统一配置：`apps/mobile/config/runtime.json`，当前 `apiOrigin` 是 `http://127.0.0.1:8080`。模拟器及 USB 真机调试时执行：

```sh
adb -s YOUR_DEVICE_ID reverse tcp:8080 tcp:8080
```

127.0.0.1 指运行 App 的设备自身，需借此把接口请求转发到 Mac。只转发 8080，不需要 Metro 端口。后端及本地 MySQL 可按需启动：

```sh
python3 scripts/dev.py start
```

网络不可用时仍能显示随包协议、引导及页面；公开作品目录和封面缓存优先展示。首次没有缓存时会提示重试，登录和视频播放仍需接口。正式部署后只修改统一服务源、同步原生配置并重新出包。

## 更新和构建

修改 Expo 配置或插件时执行 `node scripts/sync_mobile_native.cjs` 再 Sync。当前 `useDevSupport=false`，Debug 也包含 `index.android.bundle` 与更新清单；RN 代码修改需要重新打包，或通过同一运行时的后台更新发布。旧开发包需要重新安装，刷新 Metro 不能替换原生入口。

完整说明见 [移动端架构](MOBILE_ARCHITECTURE.md)；`npm run mobile` 仅用于浏览器预览。

## 验证范围

2026-12-11：arm64 Debug APK 编译通过，确认包含内置 JS、清单和静态资源。未启动 Android 模拟器，未安装或执行设备运行验证。调试 APK 位于 `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`，发行签名仍需单独配置。
