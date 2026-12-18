# React Native 请求与原生控制台日志

Debug 模式会保留 React Native DevTools 的 console 输出，并通过本地 Expo 模块复制到原生控制台。统一标签为 `JuguangRN`，请求日志含 `[API #编号]`。Release 的 JS 与 Swift/Kotlin 两侧均关闭此输出。

## 首次启用

本轮新增了原生模块 `apps/mobile/modules/juguang-debug-log`，仅刷新 JS 不能把它装进旧 App。首次需重新构建并运行 Debug App：

- iOS：依赖已经安装。打开 `apps/mobile/ios/app.xcworkspace`，选择 app scheme、Debug 配置，再执行 Run。
- Android：Android Studio 执行 Gradle Sync 后运行 app 的 debug 变体。
- Metro 使用 `npm run mobile`，端口 8082。没有其他 Metro 正在占用该端口时再启动。

JS 启动成功时会打印 `[Juguang] native logging ready`。若提示 `native log module unavailable`，说明运行的仍是旧安装包，需重新 Build/Run。Web 端日志继续进入浏览器 DevTools，不需要原生日志模块。

## 在哪里看

Xcode：显示 Debug Area（⌘⇧Y），控制台选择 All Output，搜索 `JuguangRN`。选择应用进程，使用 Debug 配置并由 Xcode 启动/附加到该进程；清除旧的搜索词，避免把响应体过滤掉。iOS 模块直接写进程 stderr，可在 Xcode 的调试控制台看到。

Android Studio：打开 Logcat，选择运行的设备和 `com.juguang.drama.dev` 进程，查询：

```text
package:com.juguang.drama.dev tag:JuguangRN
```

也可执行：

```sh
adb logcat -s JuguangRN:V
```

DevTools（开发菜单或 Metro 中按 j）仍可用于断点、console 与 Network。新代码没有替换原来的错误处理、LogBox 或 DevTools 功能。

## 请求与返回数据

示例（仅为格式示意）：

```text
[JuguangRN][info] [API #1] → GET http://127.0.0.1:8080/api/v1/feed
[JuguangRN][info] [API #1] ← GET http://127.0.0.1:8080/api/v1/feed 200 24ms
[JuguangRN][info] [API #1] body: {"code":"OK","data":{"items":[...]}}
```

公共 TokenClient 覆盖普通请求、匿名请求、401、刷新和重试；各次网络尝试使用不同编号，URL、方法和先后顺序可关联刷新链路。App 注入开发日志输出器；后台 Web 的 TokenClient 默认不启用原生日志输出。

JSON 响应使用 Response.clone 读取，不消耗业务代码的响应体，也不等待打印完才继续处理接口。输出保留业务 code、message、data 等结构；accessToken、refreshToken、密码、验证码、手机号、联系方式等字段脱敏。请求不打印认证头或请求体，URL 不打印查询参数。二进制只输出 MIME 类型和 Content-Length，不打印图片、视频或文件内容。

JSON 超过 256KiB 不打印返回体；单条日志最多约 8KiB，数组最多展示前 20 项，嵌套深度和长字符串有限制。Android 会分片写入 Logcat，避免系统截断整条返回。日志打印错误不会改变网络结果；网络错误仍由业务代码正常处理。

## 源码与验证

- `apps/mobile/src/nativeLogger.ts`：开发期 console 转发与网络日志格式。
- `packages/contracts/src/token-client.ts`：请求、刷新、重试及响应日志。
- `packages/contracts/src/debug-logs.ts`：脱敏与输出限制。
- `apps/mobile/modules/juguang-debug-log`：Swift stderr / Kotlin Logcat 日志桥。
- `npm run check`、`npm run test:logging`：类型、刷新流程与日志脱敏/不干扰响应回归。

原生工程编译与实际设备控制台显示属于不同验证范围；本轮不启动模拟器，运行后按上述标签检查。


## Xcode 日志中的提示

如果同时看到 RN 原始输出和 JuguangRN 输出，是保留 DevTools/原始 console 并复制到原生控制台的结果，不代表重复发起请求；只筛选 JuguangRN 即可查看一份桥接日志。

本次用户提供的 iOS 日志已确认原生模块注册、native logging ready、feed / operations 200 和 JSON 返回体。发现的 contracts/index → token-client → index 循环依赖已通过将 ApiError 提取到 errors.ts 消除，更新后 Reload JS 即可，无需重编译原生模块。

empty dSYM 在本机对应 Debug 启动壳；实际 app.debug.dylib 的 UUID 与其 dSYM 匹配，且包含 DWARF 调试信息。无需为隐藏该提示关闭 ENABLE_DEBUG_DYLIB。Apple 的构建布局说明：https://developer.apple.com/documentation/xcode/understanding-build-product-layout-changes
