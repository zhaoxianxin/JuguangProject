# 剧光 AI 短剧播放平台

React Native 移动端、React 内容管理后台、Spring Boot Java API 和独立本地 MySQL。当前版本面向本地开发与联调，首条完整链路已经实现：上传素材 → 转码 → 创建修订与剧集 → 独立审核 → 发布 → 观看 → 追剧与续播。

## 快速入口

| 内容 | 路径或地址 |
| --- | --- |
| 管理后台 | http://127.0.0.1:5173 |
| 移动端 Web 预览 | http://127.0.0.1:8082 |
| API 健康检查 | http://127.0.0.1:8080/actuator/health |
| Android Studio 工程 | `apps/mobile/android` |
| Xcode 工程 | `apps/mobile/ios/app.xcworkspace` |
| 续播、热词、积分流水与客服回复 | [观看体验与运营说明](docs/VIEWER_EXPERIENCE.md) |
| 每日签到、视频任务和排名奖励 | [后台配置与验收](docs/ENGAGEMENT_TASKS.md) |
| 附近电视发现与 DLNA 直接投屏 | [原生包、权限与验证说明](docs/LAN_CAST.md) |
| 评论、弹幕、VIP 电视投屏与播放保护 | [配置和验收步骤](docs/COMMUNITY_AND_TV.md) |
| 产品及开发设计 | [文档目录](docs/ai-drama/README.md) |
| Android Studio 调试步骤 | [调试说明](docs/ANDROID_STUDIO.md) |
| Swift / UIKit 入口与 RN 接入 | [iOS 调试说明](docs/IOS_XCODE.md) |
| 内置启动、缓存和后台更新 | [移动端架构说明](docs/MOBILE_ARCHITECTURE.md) |
| App 更新包、审核与一键上传 | [App 包管理](docs/APP_PACKAGES.md) |
| 启动图、协议、引导与首页广告 | [配置与联调说明](docs/APP_STARTUP.md) |
| 用户协议 / 隐私政策 HTML | [用户协议](docs/legal/user-agreement.html) · [隐私政策](docs/legal/privacy-policy.html) |
| RN 接口与返回数据日志 | [两端控制台说明](docs/RN_LOGGING.md) |
| 实现范围与验证记录 | [当前实现](docs/ai-drama/10-implementation.md) |

## 启动本地环境

需要 Node 24、Java 21、Maven 3.9、MySQL 8.4 和 FFmpeg。本机工具路径会自动检测；其他机器可以设置 `JAVA_HOME`、`MAVEN`（mvn 可执行文件）、`MYSQL_HOME`（MySQL 安装目录）、`DRAMA_FFMPEG`。

在项目根目录执行：

```sh
npm ci
python3 scripts/dev.py build
python3 scripts/dev.py start
python3 scripts/seed_demo.py
```

随后分别在两个终端执行：

```sh
npm run admin
```

```sh
npm run mobile
```

`npm run mobile` 仅启动端口 8082 的浏览器预览。原生 App 已移除开发客户端，Debug / Release 都包含 RN 页面及资源，不需要启动 Metro 或配置服务器地址；先按 [移动端架构说明](docs/MOBILE_ARCHITECTURE.md) 重新编译安装。

启动脚本创建项目专用 MySQL：127.0.0.1:3307，库名 `ai_drama`，数据保存在 `.local/mysql-data`。不连接其他项目的 3306 数据库。数据库与账号密钥随机生成，保存在权限为 600 的 `.local/development.json`，不进入版本控制。Flyway 启动时自动执行尚未应用的迁移，当前包含 V18 App 用户账户管理、V19 投屏连播配置、V20 附近电视授权和 V21 用户任务。

后台账号：`editor`（编辑）、`reviewer`（审核与 App 用户账户管理）、`operator`（发布运营与后台团队账号管理），各账号密码不同，请在 `.local/development.json` 中查看对应 `DRAMA_*_PASSWORD`。也可由 operator 创建其他团队账号。

### App 用户账户管理

使用 reviewer 打开「账户管理」，按用户 ID、昵称、分享码、状态或会员类型查询。点击余额查看分页流水、经办人及后台调整原因。昵称和内部备注可修改，联系方式、第三方身份与用户隐私授权不开放代改。

- 增减积分时预览调整后余额，单次 1 至 1,000,000 分，不得超扣。每次操作记录经办人与原因。App 展示变动类型和余额，不展示内部备注。App「我的」支持下拉刷新。
- 赠送 VIP 可选到期时间，快捷按钮从当前有效期和当前时间中较晚者算起。商店订阅和赠送会员同时有效时取较晚到期时间。撤回赠送不会取消订阅。
- 禁用、启用、删除及退出所有设备均要求确认和填写原因。禁用不暂停会员计时。删除时注销账户，清理身份绑定与个人资料，保留交易、流水和审计记录，不会代用户取消商店自动续费。已删除账户需通过状态筛选查看，不能恢复。用户主动申请注销仍由运营在「举报与反馈」处理。
- 接口使用 `account:manage` 权限。列表为 `GET /admin/v1/accounts`，个人流水为 `GET /admin/v1/accounts/{id}/credits`。变更使用 `POST /admin/v1/accounts/{id}/actions`，携带 `Idempotency-Key` 和账户版本号，调整积分时同时校验余额。运行 `python3 scripts/test_viewer_experience.py` 可在临时库验证账户操作。

后台已改为每个标签页独立保存的 accessToken / refreshToken，同一个浏览器可同时登录不同角色。默认访问令牌 60 秒，刷新令牌 1 天；401 时自动续期并重试，刷新返回 401 则退出。旧 Cookie 会话已撤销，升级后请重新登录。匿名接口和完整协议见 [Token 鉴权契约](docs/TOKEN_AUTH.md)。

App 测试号码仅允许 `1990000` 开头的 11 位号码，例如 `19900000001`；本地验证码 `123456`，不发送短信。登录说明默认不勾选。首批演示作品使用原创程序化素材，标注为非 AI、非真实剧情。

```sh
python3 scripts/dev.py status
python3 scripts/dev.py restart
python3 scripts/dev.py stop
```

`restart` 重启本项目 API；`stop` 停止脚本管理的 API 和 MySQL。前端开发服务在相应终端按 Ctrl+C 退出。启动后的 Java 服务使用独立运行副本，后续 Maven 构建不会覆盖运行中的 JAR。

## 工程结构

```text
apps/admin/         React + TypeScript + Vite 管理后台
apps/mobile/        Expo Router + React Native + expo-video
  android/          可直接用 Android Studio 打开的原生工程
  ios/              Swift + UIKit 入口，加载同一套 RN 业务
backend/            Spring Boot Java API、任务与本地媒体分发
packages/contracts/ 共享 TypeScript 类型
scripts/            本地启动、原创素材准备、真实 API 集成测试
tests/e2e/          浏览器端到端测试
docs/               产品设计、接口、SQL、调试与验收说明
```

技术版本：Expo 58.1.1、React Native 0.88.1、配套 React 19.3.0、Spring Boot 4.2.0、Java 21、MySQL 8.4。具体 JS 版本由 `package-lock.json` 锁定，Java 依赖由 Boot BOM 管理。

## 开发验证

先启动 API 并准备演示素材，再执行：

```sh
npm run check
npm run build:admin
python3 scripts/smoke_test.py
python3 scripts/extended_test.py
npx playwright test
```

首次执行浏览器测试需 `npx playwright install chromium`，并确保后台和移动端 Web 服务都已启动。API 测试会创建内部测试账号、审计记录，并对演示作品做可逆的上下架和定时发布校验；请只在项目本地数据库执行。Java 编译使用 `python3 scripts/dev.py build`，端到端业务断言由上述 HTTP/MySQL 测试执行。

## 当前边界

这是一套可以本地运行和继续调试的开发版本。后台登录、短信和媒体分发以本地模式实现，应用启动明确要求 `DRAMA_LOCAL_MODE=true`，防止被误当作生产服务运行。正式短信、管理员 MFA、云对象存储/CDN、支付广告、商店发布及完整的生产监控需使用真实服务信息配置；具体实现与待接入项见 [当前实现](docs/ai-drama/10-implementation.md)。

按用户安排，本轮不执行 Android 模拟器上的安装、点击和播放测试；原生运行验证由后续 Android Studio 调试完成。

会员订阅、积分购买、双端登录及商店/证书配置见 [商店接入文档](docs/STORE_COMMERCE.md)。系统分享、邀请注册链接和积分发放见 [分享联调说明](docs/SHARING.md)。
