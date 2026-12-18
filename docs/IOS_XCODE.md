# iOS 原生入口与 Xcode 26 调试

当前使用 Swift/UIKit 宿主承载 RN 业务，Debug / Release 均内置完整 JS 与资源。App 直接启动内置或已缓存的兼容版本，无开发服务器发现、地址配置或 Expo Development Client 页面。

## 打开与运行

1. 使用 `/Users/apple/Downloads/Xcode.app`（Xcode 26），打开 `apps/mobile/ios/app.xcworkspace`，选择 `app` scheme。
2. 同步原生配置或依赖时，在项目根目录执行：

   ```sh
   node scripts/sync_mobile_native.cjs
   cd apps/mobile/ios
   DEVELOPER_DIR=/Users/apple/Downloads/Xcode.app/Contents/Developer pod install --no-repo-update
   ```

3. 在 Xcode 选择调试设备，配置自己的签名团队并 Run。无需启动 Metro、设置 `JUGUANG_METRO_HOST` 或输入服务地址。首次改用此架构必须重新安装原生包。

接口地址集中在 `apps/mobile/config/runtime.json`，目前为 `http://127.0.0.1:8080`。iOS 模拟器可直接访问 Mac 上的该地址；真机的 127.0.0.1 指向手机自身，不能直接连接 Mac。没有接口时协议、引导和页面壳仍可显示，已有的公开目录缓存继续可读。后续修改真实域名/IP、同步原生配置并重新出包。

## 核心文件

| 文件 | 职责 |
| --- | --- |
| `ios/app/AppDelegate.swift` | Expo/RN 工厂；默认加载本地 `main.jsbundle` |
| `ios/app/SceneDelegate.swift` | UIKit Scene 生命周期挂载 RN |
| `ios/app/Supporting/Expo.plist` | 内置/缓存更新选择；禁用启动时联网检查 |
| `plugins/with-native-entry.js` | 可重复生成入口、Debug 打包、Node 环境与网络配置 |
| `app.config.js` | 从统一配置读取服务源及原生运行时 |

`expo-updates` 在业务页面渲染后异步检查和下载更新，完成后在主页面应用，播放/表单页面延迟刷新。Node 由 `.xcode.env` 定位，Debug 也强制打包，不通过网络拉首屏。

修改 RN 代码后需重新 Build/Run，或发布同一原生运行时的更新包。`npm run mobile` 仅用于浏览器预览。完整缓存、更新发布和地址配置见 [移动端架构](MOBILE_ARCHITECTURE.md)，两端日志见 [RN 日志](RN_LOGGING.md)。

## 验证范围

2026-12-11：使用指定 Xcode 26 完成 arm64 Simulator SDK 的无签名 Debug 编译，确认安装包包含 `main.jsbundle` 和 `EXUpdates.bundle/app.manifest`，未安装或启动模拟器。真机签名、安装与运行应在 Xcode 中复核。
