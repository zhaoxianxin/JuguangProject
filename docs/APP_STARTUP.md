# App 启动、协议、引导与首页广告

2026-12-11：原生启动方式已改为内置包与缓存优先，开发客户端已移除，当前配置与异步更新见 [移动端架构](MOBILE_ARCHITECTURE.md)。下方此前验证记录中的 Metro/Development Client 说明属于旧版调试方式。

启动顺序为：原生静态启动图 → 本地状态与更新交接读取 → 必要的协议确认 → RN 冷启动更新决策 → 按选定包版本确认协议/展示四页引导 → RN 首页与首页广告。检查期间显示品牌加载页，离线或超时使用当前可用包。iOS 继续使用 Swift/UIKit 入口，全部业务页面由 RN 提供。

## App 桌面图标

双端沿用启动图中的紫色播放标识。源文件和 1024px PNG 位于 `apps/mobile/assets/icons/`，Expo 配置在 `apps/mobile/app.json`：

- iOS：`AppIcon.appiconset` 包含普通、深色、着色三种外观，普通与着色图为无透明通道的完整方图，由系统裁切。
- Android：各密度普通/圆形图标、自适应前景与背景，以及供系统主题着色使用的 monochrome 图层；播放标识保留在自适应安全区域内。
- 根目录执行 `npm run app:icons` 从 `assets/startup/splash-logo.svg` 生成图稿，并同步现有 iOS/Android 工程。仅同步已有 PNG 可执行 `node scripts/sync_native_icons.cjs`。公共 `sync_mobile_native.cjs` 也会应用图标配置，不改变版本号或打包计数。
- 更换桌面图标后须在 Xcode / Android Studio 重新编译并安装原生 App；RN 热更新无法替换已安装应用的桌面图标。系统桌面若仍缓存旧图标，可在保留必要数据后卸载重装。

## 原生启动图

- 配置：`apps/mobile/app.json` 中的 `expo-splash-screen`，深色背景 `#101115`，中心标志 `assets/startup/splash-logo.png`。
- iOS：`SplashScreen.storyboard` 与 `Images.xcassets/SplashScreenLogo.imageset`；Android：SplashScreen 主题、各密度 drawable 和 `MainActivity` 中的 SplashScreenManager。
- `node scripts/sync_native_splash.cjs` 只同步启动图配置到现有工程，不删除或重新创建原生目录。原始几何图稿及 PNG 位于 `apps/mobile/assets/startup`，可用 `node scripts/generate_startup_assets.mjs` 重新生成（需要 Playwright Chromium）。
- 本地状态读取完后隐藏原生启动图，再展示协议或引导。读取失败显示重试，不停留在无法操作的启动图上。
- Android 12 及之后受系统启动屏的中心图标尺寸和裁切规则约束。Expo 开发客户端可能显示自己的启动过程，原生启动图最终效果须以发行构建冷启动为准：[Expo 官方说明](https://docs.expo.dev/versions/latest/sdk/splash-screen/)。

## 用户协议与隐私政策

两个独立 HTML：

- [用户协议](legal/user-agreement.html)，公开地址 `/legal/user-agreement.html`。
- [隐私政策](legal/privacy-policy.html)，公开地址 `/legal/privacy-policy.html`。

当前后端地址为 `http://127.0.0.1:8080`，例如 `http://127.0.0.1:8080/legal/privacy-policy.html`。管理后台 Vite 也代理 `/legal`。HTML 不依赖 JavaScript 或外部 CDN，支持手机阅读，两个文档可以互相跳转。

唯一文案源是 `apps/mobile/assets/legal/documents.json`。修改后执行 `node scripts/generate_legal.mjs`，会同步生成 `docs/legal` 和后端 `static/legal` 下的两份 HTML；后端需要重新构建并重启才能更新打包资源。RN 使用同一文案源在离线阅读弹层中展示文档，协议确认前无需网络。App“我的 → 设置”也可以重新查看两份文档。

首次使用显示协议确认卡片。“不同意”会再次弹框提示，可返回重读或暂不使用；暂不使用保留在协议入口。只有用户点击“同意并继续”，才保存版本及时间并继续。接受协议不代替系统权限或广告追踪的单独授权。`SessionProvider`、业务路由与首页广告在此之前均未挂载，不恢复登录或请求业务接口。开发客户端/操作系统本身的网络请求不属于这一业务门禁。

协议状态保存在 AsyncStorage 的 `juguang.startup.v1`，与账号无关。更改文案源 `version` 会请求重新同意；拒绝不保存同意状态。读写存储失败提示重试。新安装/清除应用数据后重走流程；iOS 卸载不保证清除 Keychain 中的令牌，但本地协议门禁不使用 Keychain。

文档已按当前功能起草，运营主体与隐私联系方式用“待填写”明确标注，具体保留期限、最终服务提供商和正式部署信息也需运营方确认。正式发布时须使文案与实际处理一致；[个人信息保护法第十七条](https://www.samr.gov.cn/zw/zfxxgk/fdzdgknr/bgt/art/2023/art_f374e8245320413181742e6d1baf4366.html)包括处理者名称、联系方式、处理用途与保存期限等告知事项。生成文案和门禁功能不代表已通过商店审核。

## 四页随包引导

配置入口 `apps/mobile/src/startup/config.ts`：

- `guides` 固定引用四张本地 `guide-1.png`—`guide-4.png`，可替换为相同路径的正式设计图。标题与副标题也在该数组配置。
- `GUIDE_VERSION` 控制本次引导版本，只有变更该值才会让已看过的设备重新展示。协议版本与引导版本互相独立。
- 支持横向滑动、页码圆点、下一页、跳过和开始体验。跳过或完成后保存版本；中途强制关闭会在下次重新展示当前版本引导。

## 后台动图广告

1. 用 editor 在“素材与任务”选择“广告图 GIF / PNG / JPEG”上传素材。默认名称带入文件名，支持改名与预览。
2. 用 operator 在“运营配置 → 首页弹框广告”选素材，填写标题、开始/结束时间、状态和排序；可选点击跳转到已上线作品。
3. 保存为“发布”后，且在有效时间内，App 首页匿名获取优先级最高的一条。未上线/授权过期的目标作品会导致对应广告被过滤。图片失败或配置请求失败不阻塞首页。
4. 修改广告可替换图片、调整频次、时间或下线。删除广告解除素材关联；草稿及下线广告仍保留关联，需先删除广告或替换图片，才能从素材库删除旧图。

广告图 ≤10 MiB，格式根据实际文件内容判断，限制为 GIF/PNG/JPEG，边长 ≤4096，GIF ≤300 帧、总帧像素 ≤8000 万。SVG、伪造扩展名和损坏图片被拒绝。GIF 通过 `expo-image` 自动播放，后台通过鉴权 Blob 预览，公开图片接口仅提供有效广告引用的素材。

频次：`SESSION` 每次 App 冷启动一次、切换标签不重复；更新引起的 JS 重载通过一次性交接恢复已展示记录，不视为新的广告会话；`DAILY` 设备本地自然日一次；`ONCE` 当前广告版本每台设备一次。广告保存修改后版本递增，重新计算频次；清除应用本地数据也会重置。始终提供立即关闭按钮与“广告”标识，无自动倒计时或第三方广告追踪 SDK。

## 接口与数据库

| 接口 | 鉴权 / 用途 |
| --- | --- |
| GET `/admin/v1/home-popups` | `campaign:write`，管理列表 |
| POST `/admin/v1/home-popups` | `campaign:write`，创建 |
| PATCH `/admin/v1/home-popups/{id}` | `campaign:write`，编辑；`expectedVersion` 乐观锁 |
| DELETE `/admin/v1/home-popups/{id}` | `campaign:write`，删除；请求体 `expectedVersion` |
| GET `/api/v1/home-popup` | 匿名，当前最高优先级广告或 `data:null` |
| GET `/api/v1/home-popup/{id}/image` | 匿名，实时检查状态、时间与素材可用性，`no-store` |
| GET `/legal/user-agreement.html`、`/legal/privacy-policy.html` | 匿名 HTML |

广告写入结构：`{title,imageAssetId,dramaId:null|ID,status,frequency,sortOrder,startsAt,endsAt,expectedVersion}`。时间为 ISO 8601，服务端按 UTC 保存；后台输入和展示使用浏览器本地时间。多条同时生效只返回排序最前一条，`sortOrder` 小优先，相同时 ID 大优先。素材上传复用分片协议，`purpose:"AD_IMAGE"`。

Flyway `V5__startup_popup.sql` 新增 `home_popup`，扩展素材类型；启动时自动迁移，无需删库。后台操作写入审计日志，素材引用计数和删除检查包含首页广告。

## 编译与验证

此次新增原生模块，Android Studio / Xcode **需要重新编译原生 App**；只刷新 Metro 不能给旧二进制补模块。iOS Pods 已同步，打开 `apps/mobile/ios/app.xcworkspace` 运行；Android Studio 同步 Gradle 后运行。Metro 继续使用 8082。今后仅改 RN 文案、交互可刷新调试；替换随包资源的发行包仍需重新打包。

验证命令：

```sh
npm run check
npm run build:admin
python3 scripts/dev.py build
python3 scripts/test_startup.py
npx playwright test tests/e2e/startup.spec.ts tests/e2e/home-popup-admin.spec.ts --workers=1
```

真实 API 测试临时上传 GIF、创建广告，验证权限、匿名接口、排期、下线、素材删除保护、并发版本冲突及两个 HTML，然后删除其测试数据。浏览器测试覆盖同意前零业务请求、拒绝、文档阅读、引导完成/跳过/版本变化、广告关闭与每天一次。未使用 Android 模拟器；原生真机冷启动及发行构建视觉效果需要在 IDE 调试/提审前复核。

2026-12-08 验证结果：TypeScript 检查、后台生产构建、后端构建及 3 项图片校验单元测试、真实 MySQL/API 集成测试、5 项浏览器用例均通过。引导横向滚动与连续点击会按实际滚动位置同步页码。iOS/Android Hermes 包导出、Android `processDebugResources` / `compileDebugKotlin`、iOS SDK 27.2 的 `ExpoSplashScreen` 模块与启动 Storyboard 编译均通过；这不等同于完整发行包或真机冷启动验收。

2026-12-11 冷启动更新修复：更新检查前移到引导和首页挂载之前，等待预算为 5 秒，重载另有 3 秒看门狗。超时的迟到下载不打断当前启动流程，前台恢复仍检查更新并在安全页面应用。跨 JS 重载的一次性交接在协议页面显示前读取，避免阅读新版协议耗时导致广告状态交接过期。详见移动端架构的更新任务说明。
