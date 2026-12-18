# App 包管理与一键打包上传

这里管理的是 **RN 热更新包**：iOS / Android 的 JS/Hermes 代码与图片、字体等资源，配合现有 `expo-updates` 使用。APK / IPA、原生依赖、启动图及原生更新服务地址的变更仍需 Android Studio / Xcode 重新生成安装包。本脚本不会签名或上传 APK / IPA。

修改 App 代码后，交付时同步生成新版本包、上传并提交审核；仅提交源码或提示重新编译不算发包完成。审核上架按授权流程执行，上架后校验双端分发。纯 RN 业务改动生成兼容运行时的 RN 更新包，涉及原生依赖或能力变更时重新生成 APK / IPA。版本及相关配置在发包完成后提交代码。

## 一键打包上传

在项目根目录执行：

```sh
python3 scripts/dev.py start
npm run app:publish -- --notes "优化剧场分类和首页展示"
```

默认同时导出 iOS、Android，生成 ZIP 并上传为草稿。统一版本文件为 `apps/mobile/config/version.json`，初始版本 **1.0.1(1)**。首次成功打包使用该版本，下一次默认 **1.0.2(2)**，然后 **1.0.3(3)**：versionName 最后一段和 formatVersion（build 号）一起 +1。两端共用同一次版本预留，只递增一次。

首包输出 `.local/app-packages/1.0.1-build1.zip`。需要上传后立即提交审核：

```sh
npm run app:publish -- --notes "修复播放页面" --submit
```

这条命令只提交审核，**reviewer 在后台审核通过后才会上架**。没有自动批准参数。打包失败会恢复版本文件、RN app.json、iOS 和 Android 的原配置；ZIP 完整生成后消耗该版本，即使后续上传失败也不会重复使用。已有归档可使用 `--archive` 重试上传，不再次递增。

| 需求 | 命令 / 参数 |
| --- | --- |
| 只打包，稍后从后台上传 | `npm run app:package -- --notes "说明"` |
| 指定发布版本和 build | `npm run app:publish -- --version 1.1.0 --build 10` |
| 只导出一个平台 | `--platform ios` / `--platform android`（默认双端） |
| 重新归档既有导出目录 | `--export-dir .local/app-packages/exports/1.0.1-build1`，必须含 `app-version.json`，保留原版本，不递增，也不能给旧 RN 代码指定新版本 |
| 上传现成 ZIP | `npm run app:publish -- --archive .local/app-packages/1.0.1-build1.zip --submit` |
| 指定后端 | `--server https://api.example.com`（默认 runtime.json 的 apiOrigin） |
| 指定上传账号 | `--username editor` |
| 指定 ZIP 输出路径 | `--output .local/app-packages/custom.zip` |
| 仅同步当前工程版本 | `npm run app:version`，不打包、不递增 |

`--version` / `--build` 是显式覆盖参数；新 build 必须大于上一次成功打包，versionName 不可降低。首次打包前未传覆盖参数时使用 1.0.1(1)。打包锁会阻止两个并发命令占用同一版本。

本机默认 `http://127.0.0.1:8080` 且使用 `editor` 时，脚本读取私有 `.local/development.json` 的 editor 密码。其他服务通过交互输入密码，或在运行环境中设置 `DRAMA_PUBLISH_USER`、`DRAMA_PUBLISH_PASSWORD`；也可注入 `DRAMA_PUBLISH_ACCESS_TOKEN` 和 `DRAMA_PUBLISH_REFRESH_TOKEN`。不把密码放命令参数、包文件或版本库。脚本遇到 401 会刷新 Token 并以原幂等键重试上传；刷新仍返回 401 时停止并要求重新登录。脚本禁止 HTTP 重定向转发凭据。

旧入口 `python3 scripts/publish_mobile_update.py ...` 已转入相同上传审核流程；它不再直接写入已发布清单。

## RN 与双端原生版本一致

`apps/mobile/config/version.json` 是统一来源，脚本在导出前同步以下实际配置：

| 平台 | versionName | formatVersion（build 号） |
| --- | --- | --- |
| RN / Expo | app.config.js、app.json 的 version；“我的”页面从统一配置显示 | ios.buildNumber、android.versionCode 与统一 build 一致 |
| Android | android/app/build.gradle 的 versionName | versionCode |
| iOS | Info.plist 的 CFBundleShortVersionString、Xcode Debug/Release 的 MARKETING_VERSION | CFBundleVersion、CURRENT_PROJECT_VERSION |

后台列表、详情和删除确认框均显示 `1.0.1(1)` 形式；详情只展示合并后的版本号，校验信息与资源清单默认折叠。后端校验归档内 Expo 配置与这两个字段一致，避免双端配置不同的包进入审核。

导出产物保存 `app-version.json` 版本快照。重新归档或上传不会重命名已生成代码的版本。修改原生依赖时，仍需递增 nativeRuntimeVersion；业务版本递增不自动改变原生运行时。

这些同步更新的是工程配置和后续安装包。**已经安装在设备上的原生版本号，需要重新编译安装 APK / IPA 才会变化；RN 热更新不会改写系统的原生安装包版本。** 原生版本字段映射见 [Expo 配置说明](https://docs.expo.dev/versions/latest/config/app/#version)，Android build 上限见 [Android 版本说明](https://developer.android.com/studio/publish/versioning)。

“我的 → 设置”页面底部同时显示安装包与当前 RN 版本，例如 `剧光 1.0.1(1) · 本地开发版（RN 1.0.2.2）`。RN 使用 `versionName.formatVersion` 格式，版本数据随 JS 包固化；只有热更新真正加载后才变化，上传、审核或下载完成均不会提前更改。原生版本从已有 Expo Constants 模块的随包配置读取，不跟随 OTA 清单变化；网页预览回退到当前代码版本，原生元数据不可用时显示 `—`。此展示修改无需新增原生模块，可通过同运行时 RN 更新包发布。

## 后台权限与操作

后台左侧入口为 **App包管理**。已有账号重新登录或刷新页面后会看到新菜单。

| 角色 | 权限 |
| --- | --- |
| editor | 查看、上传；修改草稿/驳回包并提交审核；删除所有未上架包（草稿、待审核、已驳回、已下架） |
| reviewer | 查看详情、资源清单及原始 ZIP；审核通过并上架、驳回、下架 |
| operator | 查看详情与原始 ZIP，查询操作日志 |

即使自定义角色兼有编辑和审核权限，也不能审核自己上传或提交的包。

状态流转：

```text
草稿 ─提交─→ 待审核 ─通过─→ 已上架 ─下架─→ 已下架
                │
                └─驳回─→ 已驳回 ─修改后提交─→ 待审核
```

审核通过立即上架，reviewer 可下架已上架包。已下架记录保留用于审计，需要重新发布时上传新版本。已提交和已上架包锁定资料；草稿和已驳回包可修改更新说明。versionName 和 formatVersion 从 RN 包中解析，只读展示；更换版本或二进制资源需要重新打包上传。editor 可删除所有当前未上架的包（草稿、待审核、已驳回、已下架），已上架包需先由 reviewer 下架再删除。删除为逻辑删除，原始归档与审计保留；待审核包删除后不能继续审核，上架与删除通过行锁和版本校验互斥。

列表支持状态筛选和服务端分页，默认每页 10 条，可切换为 20、50、100 条，并展示总数、页码和跳转入口。详情显示平台、原生运行时、更新说明、压缩/解压大小、SHA-256、资源清单及审核意见，支持鉴权下载原始 ZIP。操作携带 `expectedVersion`，发生并发修改返回 409，刷新后重试。

## App 分发规则

`GET /api/v1/mobile-updates` 匿名访问，根据 `expo-platform` 和 `expo-runtime-version` 查询已上架记录，以 **上架时间倒序、ID 倒序**选取最新 **1 个**兼容版本。返回标准 Expo manifest，不包业务接口外壳；无兼容上架包或当前 UUID 已是最新版时返回 204。

双端包一次审核上架，两端各有独立 update UUID。iOS 单端包不会覆盖 Android 的最新版本；不同原生运行时互不覆盖。更改原生模块或原生能力时，必须递增 `apps/mobile/config/runtime.json` 的 `nativeRuntimeVersion` 并重新分发原生安装包。打包脚本使用该值，已有导出目录也需确认来自相同原生环境。

资源接口 `/api/v1/mobile-update-assets/{sha256}` 只提供被已上架包引用的资源。即使文件已存在磁盘，草稿、驳回、下架包独有的资源也返回 404；多个上架版本共享的同一内容仍可使用。响应使用 `no-store`，App 的原生更新 SDK 独立管理下载完整性及磁盘缓存。

下架最新版本后，接口返回此前仍上架的兼容版本；全部下架时返回 204。**下架不强制删除设备缓存或降级已经安装的版本**。需要向这些用户回滚时，将修复后的代码以新版本再次审核上架；新上架时间让 App 正常获取。现有异步下载和主页面安全刷新逻辑保持适用。

## 上传格式与服务配置

- ZIP 中只有 `package.json` 和 `files/<SHA-256 十六进制>`；前者保存 `schemaVersion`（包结构版本，当前为 1）、`versionName`（三段版本号）、`formatVersion`（build 号）、运行时、更新说明及平台清单。可选 `files/` 目录项不参与提取。
- 每个资源同时记录 SHA-256 和 MD5 key。后端重新计算并核对，拒绝路径穿越、重复条目、不匹配清单、缺失文件及超限归档。最大压缩包 100 MiB、单资源 64 MiB、总资源 300 MiB，最多 2000 个资源文件。
- 通过原始 `application/zip` 请求上传，后端先鉴权再流式读取，不依赖普通素材的 multipart 限额；上传原始包 SHA-256 和幂等键必填。
- 文件保存在后端 `DRAMA_MEDIA_ROOT` 下的 `app-package-archives/`、`mobile-update-assets/`；发布状态、平台清单和审计在本地 MySQL，由 Flyway V6 建表、V7 增补角色权限、V9 增加构建号字段与版本组合唯一约束。旧包保留原版本名、build 号按 1 展示，兼容没有 schemaVersion 的旧归档。
- 默认使用 App 请求到的服务源构建资源 URL，不采用上传包提供的 URL。经过反向代理或正式部署时可设置 `DRAMA_UPDATES_PUBLIC_URL=https://api.example.com` 固定对外源地址，并让代理正确转发更新接口与资源接口。客户端仍使用随原生安装包配置的更新地址。

原生更新协议参考 [Expo Updates v1](https://docs.expo.dev/technical-specs/expo-updates-1/)。当前项目为本地调试配置，正式部署时使用 HTTPS，并按项目部署要求配置更新签名。

## 接口

| 方法与路径（前缀 `/admin/v1/app-packages`） | 权限 / 用途 |
| --- | --- |
| `GET /`、`GET /{id}` | `app-package:read`，列表 / 详情 |
| `GET /{id}/archive` | `app-package:read`，下载原始 ZIP |
| `POST /` | `app-package:write`，上传 ZIP，头 `X-Package-SHA256`、`Idempotency-Key` |
| `PATCH /{id}` | `app-package:write`，草稿/驳回包，body 含 `expectedVersion`、原 `versionName`（只读校验）、`notes` |
| `DELETE /{id}` | `app-package:write`，删除所有未上架包，body 含 `expectedVersion`；已上架返回 409 |
| `POST /{id}/submit` | `app-package:write`，body 含 `expectedVersion` |
| `POST /{id}/approve`、`POST /{id}/reject` | `app-package:review`，body 含 `expectedVersion`、`note`（驳回必填） |
| `POST /{id}/offline` | `app-package:offline`，body 含 `expectedVersion`、`note`（必填） |

## 验证

```sh
npm run check
npm run build:admin
python3 tests/test_mobile_update_publish.py
python3 tests/test_mobile_versions.py
python3 scripts/dev.py build
# 启动本地 API 后：
python3 scripts/test_app_packages.py
# API 与管理后台运行后：
npx playwright test tests/e2e/app-packages.spec.ts --workers=1
```

集成测试使用唯一 `test-*` 运行时；测试通过并下架后保留审核轨迹，普通 App 不能匹配这些包。
