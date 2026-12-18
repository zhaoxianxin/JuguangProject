# App 内置启动、缓存与异步更新

当前 App 使用随包 RN 页面启动。新安装具备完整的 JS、字体、启动图、协议及引导图片，无需查找开发服务器、扫码或填写 IP。网络不可用时仍能进入协议、引导与业务页面；没有缓存的作品列表会提示重试，不伪造作品数据。视频播放、登录及首次获取作品仍需要后端。

## 服务地址只改一处

配置文件：`apps/mobile/config/runtime.json`。

```json
{
  "apiOrigin": "http://127.0.0.1:8080",
  "nativeRuntimeVersion": "juguang-native-1",
  "updatesPath": "/api/v1/mobile-updates",
  "cacheVersion": 1
}
```

`apiOrigin` 是接口与 RN 更新服务共同使用的源地址，包含协议及可选端口，不以 `/` 结尾。部署后改为真实 HTTPS 域名或 IP，执行原生同步并重新构建。无需修改各业务页面。原生更新入口也固化在安装包中，因此切换更新域名需要发一个新安装包。

127.0.0.1 指运行 App 的设备自身。iOS 模拟器可直接连接 Mac；Android 模拟器和 USB 真机可通过 `adb reverse tcp:8080 tcp:8080` 转发到 Mac。不需要转发 Metro 端口。iOS 真机上的该地址不能直接访问 Mac：在保持此配置的前提下可先调试随包/离线页面，接口联调要具备对应网络转发，或后续将统一地址改为设备可达地址。

## iOS 模拟器签名与登录续期

在仓库根目录运行 `bash scripts/build_ios_simulator.sh`，使用 Xcode 模拟器签名构建并校验应用标识、签名和版本。若 Xcode 未设为默认工具链，先将 `DEVELOPER_DIR` 指向对应的 `Xcode.app/Contents/Developer`。不要关闭模拟器签名，缺少应用标识会让钥匙串返回 `errSecMissingEntitlement`（-34018），即使 App 可以启动也无法安全保存登录信息。

需要检查已启动的模拟器时，执行以下命令。启动命令会重启剧光，保留应用数据。调试版自检只操作独立、随机命名的临时记录，不访问登录凭据。启动后等待首页加载，再查看本次进程的日志。

```sh
xcrun simctl install booted .local/ios-derived/Build/Products/Debug-iphonesimulator/app.app
xcrun simctl launch --terminate-running-process booted com.juguang.drama.app --check-juguang-keychain
xcrun simctl spawn booted log show --last 1m --style compact --predicate 'eventMessage CONTAINS "JuguangKeychain"'
```

成功时会看到 `add=0 update=0 read=0 delete=0 matched=1`。本地服务的访问令牌默认有效期为 60 秒。续期成功后，App 使用新令牌重试原请求，安全存储暂时不可写时会在 2 秒后重试保存一次。若仍未保存，重启后可能需要重新登录。新登录需要先安全保存凭据，服务端拒绝续期仍会清除当前登录状态。运行 `npm run test:tokens` 可验证续期、并发播放和弹幕、退出及存储故障场景。

## 启动和两层缓存

1. 原生 `expo-updates` 选择已完整下载且兼容的缓存包，没有缓存就使用内置包。`checkAutomatically: NEVER`、`fallbackToCacheTimeout: 0`，原生入口仍不等待远端检查。
2. RN 先读取本地协议状态与一次性更新交接记录。首次安装先展示随包协议，同意前不挂载业务路由或请求更新；读取本地状态超时显示品牌与重试入口。
3. 已同意当前协议后，由品牌加载页执行一次冷启动更新决策，尚不挂载版本引导、首页及广告。检查和下载等待最多 5 秒；完整新包就绪时，在展示这些内容之前重载，原生重载另设 3 秒看门狗。新 JS 消费交接记录后不再检查一次，继续按新包中的协议/引导版本展示；若新协议版本变化则先确认新版。没有更新、离线、超时或失败则使用当前本地包。
4. 引导完成后，业务页面先读缓存，再并行请求新数据。网络失败保留现有内容，缓存读取或写入失败不影响成功的接口响应。页面渲染异常使用品牌错误页及重试入口。
5. 首页、分类、首页精选、排行以及无搜索词的分类列表可持久缓存。按完整查询路径、服务源和缓存版本隔离，最多保留 30 条记录、约 1M 字符，过期时间 24 小时。搜索关键词、个人资料、令牌、追剧、历史和播放授权不进入此公开缓存。账号切换时个人数据按用户隔离，不能串用旧结果。
6. 封面使用 `expo-image` 磁盘缓存；签名播放地址和视频分片不在这层离线缓存中。广告继续实时校验排期，不使用过期广告配置。

关键实现：`src/data/cache-core.ts`、`src/data/catalog-cache.ts`、`src/data/useApi.ts`。`src/api.ts` 保留自动刷新 Token 的已有机制。

## 更新任务

`src/updates/runtime.ts` 使用同一个协调器处理冷启动准备和前台恢复，`launch-core.ts` 负责限时启动决策及一次性交接数据校验。启动检查在 `StartupGate` 内、引导和业务页面之前执行，`BackgroundUpdates` 不再在首页挂载后延时 600ms 再检查，避免旧包广告先显示、新包重载后又显示。

检查超时后未完成的下载可继续缓存，但不会在本次启动流程中主动重载；初次业务路由挂载或标签切换也不会应用这个迟到的包。下次真正从后台回到前台，或下次冷启动时再应用。前台恢复绕过普通 5 分钟节流，已有检查/下载任务复用，避免重复下载。iOS 的 background → inactive → active 只触发一次，单纯系统弹窗引起的 inactive → active 不触发。

前台下载完成后，仅在首页、剧场、追剧、我的等安全主页面重载；播放、登录、详情、反馈页面延迟到返回主页面。失败或取消的重载保留已验证缓存，允许稍后重试。

重载前将目标 updateId、运行时和当前已展示的广告键保存到 AsyncStorage `juguang.update.handoff.v1`。新 JS 在展示任何启动内容之前读取并消费一次；只接受目标 ID/运行时匹配且 2 分钟内的记录。它用于传递本次启动的 SESSION 广告状态，不是跨安装/跨冷启动永久禁止广告。真正下次冷启动会重新检查，并按原有频次决定是否展示。DAILY / ONCE 仍用原有持久化广告记录。若交接无法写入，则暂不重载，避免清空去重状态后重复广告。

全部变更是 RN 逻辑，不新增原生模块或修改原生更新地址，可随相同 nativeRuntimeVersion 的 RN 包发布。旧版本无法提前执行新启动协调逻辑，因此升级到本次修复包后，应再进行冷启动和前台恢复验收。离线使用的是本地可用资源；不承诺离线取得服务器最新协议、引导或代码。

当前使用 Expo Updates v1 本地更新接口：

| 接口 | 行为 |
| --- | --- |
| GET `/api/v1/mobile-updates` | 根据 `expo-platform` 和 `expo-runtime-version` 返回最新兼容 manifest；没有版本或已经是当前版本时返回 204 |
| GET `/api/v1/mobile-update-assets/{sha256}` | 提供按内容哈希索引的 JS 和静态资源 |

以上接口匿名访问，不附带账号 Token。清单严格按 iOS/Android 和原生运行时分开，资源的 SHA-256 由客户端校验。未发布更新时不影响内置版本运行。更改原生依赖或原生能力时必须递增 `nativeRuntimeVersion` 并重新出安装包，不能靠 RN 更新增加原生模块。

一键打包上传并提交审核：

```sh
npm run app:publish -- --notes "优化页面" --submit
```

省略 `--submit` 则保存草稿。editor 管理和提交，reviewer 审核通过后上架；App 只取最新的已上架兼容版本。旧的本机直接发布清单方式已停用。后台入口、脚本选项、匿名分发规则、下架与缓存说明见 [App 包管理与一键打包上传](APP_PACKAGES.md)。

## 更新诊断日志

`[Updates] App returned to foreground` 只表示收到前台事件，不代表更新成功。协调器现在分别记录未启用、复用任务、普通检查节流、检查完成（没有新包/同版本/有新包）、下载完成、准备或暂缓重载、重载请求及失败阶段。检查开始会打印配置的更新地址、当前实际运行 RN、runtimeVersion、updateId、路由和 AppState；远端包只打印版本 metadata 和 ID，不输出整个资源清单。原生检查、下载、重载超过 10 秒仍未返回时打印 waiting，并继续等真正结果；网络重试也单独记录。

原生 reloadAsync 返回只记作“重载请求已提交”。新 JS 启动并验证一次性交接记录后，才输出“更新确认：目标更新包的 RN 已加载”。检查异常保留原错误 code/message，经过日志脱敏后输出，继续运行当前包。日志观察器失败不会改变更新行为。

本项目更新接口在 runtime.json 指定的 8080；RN Debug 的 packager/inspector 默认可能探测 localhost:8081。仅看到 8081 拒绝连接，不能判断 8080 更新检查结果。Xcode 中原生 console 和 JuguangRN 转发可能各输出一行同样日志，这是同一次 console 调用的两条输出通道。

Expo 的 `setUpdateRequestHeadersOverride` 只允许覆盖原生构建时已声明在 `updates.requestHeaders` 中的键。本项目 app.config.js 现在声明两个版本键，并同步到 iOS `EXUpdatesRequestHeaders` 和 Android 更新配置 metadata。原生声明需要重新构建安装；旧安装包未声明时，RN 捕获该可选设置失败，输出 `manifest-only` 模式并继续标准更新检查，再用 manifest 的版本号/build 判断是否下载，不让请求头优化阻断更新。无需关闭原生防损坏保护。启动决策日志中的 `ready` 仅表示允许继续进入当前 RN 页面；应结合检查结果及“RN 已加载”确认更新状态。

## 相同 RN 版本与首次联网恢复

每次检查由运行中的 JS 包发送 `X-Juguang-RN-Version` 和 `X-Juguang-RN-Build`，后端最新已上架包的 versionName/build 都匹配时返回 204，即使原生内置包与上传包的 Expo updateId 不同也不重复更新。RN 同时校验远端 manifest 的 metadata（旧包回退 expoClient 配置），相同版本跳过下载与重载。只比较 versionName 不够：同名版本的 build 增加仍视为不同 RN 版本。旧客户端未带新请求头时保留原 updateId 行为。

首次网络请求可能在用户回应系统网络/局域网提示前失败。移动端仅对 GET/HEAD 的连接错误执行有限退避重试，可由 AbortSignal 取消，单次读取有 30 秒总预算；HTTP 401/403、业务校验错误、写接口和刷新 Token 的 POST 不进入该重试。页面原有 15 秒超时仍有效，网络错误/超时最多再自动重试两轮；从系统提示或设置返回 active 后重置恢复预算，缓存始终可展示。更新检查也有限重试，仍受冷启动 5 秒显示预算约束，不因授权迟到而再次播放启动广告。

权限用途集中在 `config/permissions.json`，RN 的 `src/permissions.ts` 导出同一文案；Expo 配置和 `with-native-entry.js` 将文案同步到真实原生工程：

| 用途 | iOS | Android |
| --- | --- | --- |
| 联网 | 系统控制普通联网提示；局域网使用 NSLocalNetworkUsageDescription | INTERNET、ACCESS_NETWORK_STATE 为安装时普通权限 |
| 使用期间定位 | NSLocationWhenInUseUsageDescription | ACCESS_COARSE_LOCATION、ACCESS_FINE_LOCATION，未来业务使用时成对按需申请 |
| 选择图片 | NSPhotoLibraryUsageDescription；优先系统选择器 | 优先 Photo Picker，不声明整个媒体库/旧外部存储读取权限 |
| 保存图片 | NSPhotoLibraryAddUsageDescription（文案预留） | 后续按系统媒体存储接口接入 |
| 摄像头拍照 | NSCameraUsageDescription | CAMERA，未来业务使用时申请；相机/定位硬件均非安装必需 |

文案预留不代表已经接入定位/拍照/选图 SDK，也不会启动时申请这些权限。Android 的系统权限弹框正文及 iOS 普通联网提示不能由此文件任意改写；自定义文案用于系统支持的用途说明和未来业务的申请前解释。更新 Info.plist/Manifest 后需重新编译安装原生 App，只有 RN 逻辑修改才可单独热更新。

依据：[Apple 本地网络隐私与重试说明](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)、[Android 联网权限](https://developer.android.com/develop/connectivity/network-ops/connecting)、[Android 系统照片选择器](https://developer.android.com/training/data-storage/shared/photo-picker)。

## 原生与调试

- `expo-dev-client` 已移除；不再依赖 Expo Development Launcher 的发现或地址输入界面。
- `app.config.js` 将统一地址、运行时及更新设置传给两端。
- `plugins/with-native-entry.js` 维护离线入口、iOS Debug 强制打包、Android Debug 打包和关闭开发服务支持。
- iOS 使用 Swift/UIKit + Expo Updates 原生入口；默认 bundleURL 只指向本地 `main.jsbundle`。
- Android `useDevSupport=false`，Debug 也内置 `index.android.bundle` 及资源。
- 本地 `updates.useNativeDebug=true` 让 IDE 的 Debug 构建验证相同的更新机制。正式发行前将它设为 false；Release 仍然支持内置包与后台更新。此选项含义见 [Expo 官方配置](https://docs.expo.dev/versions/latest/config/app/#usenativedebug)。
- Native Debug 二进制通过日志模块标识保留 Xcode/Logcat 接口诊断，即便 JS 是打包模式；Release 不转发这些诊断日志。

同步及构建：

```sh
node scripts/sync_mobile_native.cjs
cd apps/mobile/ios
DEVELOPER_DIR=/Users/apple/Downloads/Xcode.app/Contents/Developer pod install --no-repo-update
```

然后打开 Xcode 26 的 `apps/mobile/ios/app.xcworkspace`，或 Android Studio 的 `apps/mobile/android`，重新编译安装。只刷新旧 App 无法移除旧的开发客户端。以后在 IDE 中改 RN 代码需重新打包，或按上面的命令发布同一运行时的 RN 更新。

`npm run mobile` 现在仅用于浏览器预览，不是原生 App 启动的必需服务。后端与 MySQL 按需使用 `python3 scripts/dev.py start` 启动。

## 验证

```sh
npm run check
npm run test:logging
npm run test:mobile-core
python3 tests/test_mobile_update_publish.py
python3 scripts/dev.py build
```

浏览器用例 `tests/e2e/mobile-offline.spec.ts` 覆盖无 API 的首次进入协议/引导/首页、先展示缓存、后台刷新完成后替换内容及离线保留列表。更新协调器和冷启动测试覆盖下载未完成不刷新、播放/表单期间延迟、失败和并发节流、前台强制检查、超时后不重载、跨 RN 重载广告交接，以及真实新冷启动恢复 SESSION 资格。原生包还需验证含内置 bundle、内置更新清单和全部协议/引导资源。
