# 剧光商店登录、会员与积分接入

更新：2026-12-17。iOS Bundle ID / Android applicationId：`com.juguang.drama.app`。

## 已实现的业务规则

- iOS：Sign in with Apple（原生官方按钮）；Android：Google 登录。后端验证身份 JWT 的签名、issuer、audience、有效期；Apple 使用一次性 nonce。身份以提供方的稳定 subject 绑定，绝不按邮箱自动合并账号。
- 首次注册登录：一次性赠送 100 积分；旧账号不补发。唯一账本流水与钱包行锁避免并发重复赠送。
- 月度自动续费会员：目标参考价 USD 9.90，按商店确认的真实有效期畅看收费集；取消续费不提前收回已付周期，退款、撤销、过期按服务端核验更新。
- 消耗型商品：目标 USD 1.00 / 100 积分；单次数量为 1，可重复购买。价格由系统商店读取，管理后台的美元价格只是参考，不会远程修改商店定价。
- 新增剧集第一集默认免费，后续默认收费 10 积分，编辑时可修改。新建修订会保留免费/积分配置。迁移将已有剧集按同一默认规则初始化。
- 积分解锁以“账号 + 作品 + 集序”为唯一键，解锁后可重复观看，跨修订保留。会员或免费集无需扣分；余额不足不写入解锁记录。退款扣回相应购买积分，已花费时可成为负余额，补足后才能继续消费；此前解锁记录仍保留。
- 支付接口不接受客户端价格、积分金额、到期日或成功标记。只有商店验证结果可以发放权益。
- App Store transactionId / Play purchaseToken 的哈希设唯一索引；Apple appAccountToken / Google obfuscatedAccountId 均绑定当前剧光钱包 UUID，拒绝跨账号领取或恢复。
- Apple V2 通知验签；Google RTDN 使用 Google 签名 OIDC、指定 audience 与服务账号邮箱。通知可重复提交，交易和账本仍只执行一次。通知处理成功后才记录消息 ID。
- 续订的先后按商店签名/返回的购买时间判断，旧宽限期交易不能覆盖较新的退款交易。每分钟扫描最多 30 条到期核对任务：订阅通常每 10 分钟核对，积分每 6 小时核对；Google 确认/消耗失败自动重试，Apple 同步最新续订交易，涵盖漏通知。商店不可达时保留已核验的当前有效期，不凭客户端延长会员。

## 商店产品

迁移预置下表，默认关闭。V12 只替换从未启用、没有交易且仍使用原始占位 ID 的商品。自定义映射和已占用的产品 ID 会保留。完成商店配置、测试后，在后台「订阅与商品」启用。

| 后台编号 | 类型 | Apple Product ID | Google Product ID | Google Base Plan |
| --- | --- | --- | --- | --- |
| vip_monthly | 自动续费月会员 | id1 | id1 | monthly |
| credits_100 | 消耗型 100 积分 | id2 | id2 | 不填 |
| credits_300 | 消耗型 300 积分 | id3 | id3 | 不填 |
| credits_500 | 消耗型 500 积分 | id4 | id4 | 不填 |
| credits_1000 | 消耗型 1,000 积分 | id5 | id5 | 不填 |

V13 新增三档积分，美元参考价分别为 3、5、10。V14 将未启用且未锁定的预置商品映射为上表中的双端 ID，跳过已有交易、占用冲突及自定义映射。后台的 Google Play 一栏将订阅显示为 `id1（monthly）`。括号内为基础方案，实际传给商店的产品 ID 仍是 `id1`。积分商品不带订阅方案。

两家商店仍须分别创建对应商品并核对实际 ID。首次启用后映射锁定，计划双端出售时请先核对两个平台的 ID。

App 按积分从少到多展示。滑动浏览时中间卡片放大，两侧卡片缩小。点选卡片或使用前后按钮切换档位，选中项在可滚动范围内尽量居中，首尾两档对齐页面边距。所有档位都能放下时，整行平铺，不额外滚动。只有点击独立购买按钮才请求系统商店确认。正式目录只显示启用且关联当前平台的商品。仅当服务端开启 DRAMA_LOCAL_MODE 且请求带 previewCredits=true 时，会额外展示从未启用的预置积分草稿。这些卡片标注预览，返回空商店 ID 且禁止付款，已下架的商品不会重新出现。

App Store 内创建同一订阅组中的按月自动续费订阅和消耗型商品，禁用家庭共享（当前按单一剧光账号绑定）；Google Play 创建按月自动续费基础方案及一次性消耗型商品。两边均将默认基准货币定为美元，再设置当地价格；如商店不允许指定的精确价点，需要在商店选择可用价格，App 展示商店实际价格。

editor 可以创建/编辑、启停商品，reviewer/operator 只读。曾启用或已有交易的商品不可更改类型、到账积分及商店映射，避免在途和历史交易错账；变更请创建新商品。商品列表、购买列表、积分流水默认每页 10 条。

## 本地商店配置

复制 `config/commerce.example.json` 为 `.local/commerce.json`，填写已有的配置；不需要的空值可以保留。该文件只在本机读取，不进入 Git。`python3 scripts/dev.py restart` 会加载它；部署时也可直接使用同名环境变量。私钥文件放在受保护的目录，不要放在 App 或公共静态目录。

| 配置项 | 用途 |
| --- | --- |
| DRAMA_APP_BUNDLE_ID | 默认 com.juguang.drama.app |
| DRAMA_ANDROID_PACKAGE | 默认 com.juguang.drama.app |
| DRAMA_APPLE_ENVIRONMENT | Sandbox 或 Production；默认 Sandbox。正式环境必须明确设置 Production；建议沙盒/TestFlight 与正式支付采用独立环境 |
| DRAMA_APPLE_APP_ID | App Store Connect 中数字 App ID；Production 验签必填 |
| DRAMA_APPLE_KEY_PATH | App Store Connect「用户和访问 → 集成 → App 内购买」生成的 .p8 路径 |
| DRAMA_APPLE_KEY_ID | 上述 In-App Purchase Key ID |
| DRAMA_APPLE_ISSUER_ID | 上述 Issuer ID |
| DRAMA_APPLE_ROOT_CA_PATHS | 可选，以逗号分隔的 Apple 官方根证书路径；未填使用随包 G2/G3 官方公开根证书 |
| DRAMA_GOOGLE_WEB_CLIENT_ID | Google OAuth Web 客户端 ID，用作 Android 登录服务端 audience；这是公开 ID，不是 client secret |
| DRAMA_GOOGLE_SERVICE_ACCOUNT_PATH | 已获得 Google Play Android Publisher 权限的服务账号 JSON 文件路径 |
| DRAMA_GOOGLE_RTDN_AUDIENCE | Pub/Sub 推送 OIDC 的准确 audience，建议为正式 HTTPS 通知 URL |
| DRAMA_GOOGLE_RTDN_EMAIL | Pub/Sub 推送配置中选用的服务账号邮箱 |

密钥不完整时 App 禁止发起对应商店购买，接口明确报告配置缺失。Apple 登录不依赖 IAP 私钥，但必须在 Developer Portal 为该 App ID 启用 Sign in with Apple，并重新生成支持该能力的描述文件。项目既有的 Release 手动签名团队、证书与描述文件配置保留；不能用源码修改替代门户中的能力授权。

Google 登录须在 Google Cloud Console 创建 Android OAuth 客户端（应用 ID + 签名 SHA-1），同时创建 Web OAuth 客户端，将 Web ID 配置给后端。Debug、上传证书、Play App Signing 分发证书可能不同，分别登记实际测试/分发签名。Google Play Console 开启 Android Publisher API，授权服务账号访问应用、订单与订阅，并配置实时开发者通知 Topic。Pub/Sub 推送要启用身份认证；不能把通知 URL 当作匿名可信入口。

通知 URL：

- `POST https://正式域名/api/v1/store/notifications/apple`：App Store Server Notifications V2，Body 为 signedPayload。
- `POST https://正式域名/api/v1/store/notifications/google`：Google Pub/Sub push，带 Google 签名 Authorization。

当前 `127.0.0.1` 地址仍为用户指定的本地调试配置。商店无法向本机回调；真正联调续费/退款通知需要可访问的 HTTPS 后端。不要将私钥上传到管理后台或打进 RN 更新包。

## 安卓 Release 上传签名

执行 `python3 scripts/android_signing.py`，首次生成独立 RSA-4096 PKCS12 上传密钥，重复执行只校验并导出公开证书，绝不更换密钥。

- 私钥：`.local/android-signing/juguang-upload.p12`
- 密码与别名：`.local/android-signing.properties`（权限 600；禁止提交）
- 公开证书：`.local/android-signing/juguang-upload.pem`
- SHA-1 / SHA-256：`.local/android-signing/fingerprints.txt`

Gradle Release 只使用此签名配置；未配置时构建失败，不会回退 Debug 证书。请离线备份 **p12 与 properties 两个文件**。Play App Signing 开启后，Google 保存的应用分发签名与此上传密钥不同，Google 登录正式客户端需要登记分发证书指纹。

构建命令（配置 Java 21 / ANDROID_HOME 后，在 `apps/mobile/android`）：

```sh
./gradlew :app:signingReport
./gradlew :app:bundleRelease
```

## App 与后端接口

| 方法 / 路径（前缀 /api/v1） | 鉴权 | 用途 |
| --- | --- | --- |
| GET /auth/providers | 匿名 | 公开登录配置 |
| POST /auth/apple/challenge | 匿名、限流 | Apple 一次性 nonce |
| POST /auth/social | 匿名、限流 | identityToken → access/refresh tokens |
| GET /store/products?platform=APPLE或GOOGLE | 匿名 | 启用商品、平台映射与可购买状态 |
| GET /me/wallet | 登录 | 积分、会员到期日、商店账号绑定 UUID |
| GET /me/credits?page=1&pageSize=10 | 登录 | 分页积分流水 |
| GET /episodes/{id}/access | 可匿名 | 免费/会员/已解锁、积分价格 |
| POST /episodes/{id}/unlock | 登录 | 原子扣分并永久解锁该作品集序 |
| POST /store/purchases/verify | 登录、限流 | 验证商店凭证，提交到账后确认/消耗 |

`/play-sessions` 创建、续期和签名媒体分片访问都会再次检查观看权限，修改客户端界面无法绕过付费限制。accessToken 过期沿用现有单飞刷新机制，刷新后重发原请求；刷新 401 才退出登录。

会员中心提供恢复购买、管理/取消订阅、刷新权益、协议与隐私入口。客户端先注册购买监听，再打开商店连接；未完成交易在重新启动/前台恢复后继续核验，Apple 仅在后端到账后 finish，Google 由后端 acknowledge/consume。会员有效期间禁用重复订阅按钮。

## 原生兼容与联调

新增了 AppleAuthentication、Google Sign-In、expo-iap 原生模块，**双端都需要重新编译安装**。商店功能引入时，原生运行时从 `juguang-native-1` 升为 `juguang-native-2`，防止旧 App 下载缺少原生模块的 RN 包。播放保护使用 `juguang-native-3`，横屏播放使用 [juguang-native-4](COMMUNITY_AND_TV.md)，当前原生分享使用 [juguang-native-5](SHARING.md)。版本号与 build 仍按既有脚本同步，不为本次验证擅自递增。

```sh
node scripts/sync_mobile_native.cjs
# iOS，使用 Xcode 26；精简拉取并核对 OpenIAP 官方固定 revision 后安装 Pods
python3 scripts/install_ios_dependencies.py
# 用 Xcode 26 打开 app.xcworkspace，选择真机运行
```

expo-iap 6.7.3 / OpenIAP 4.4.1、expo-apple-authentication 58.0.3、Google Sign-In 17.0.0 已固定于锁文件。SDK 验证基线为 Expo 58 / RN 0.88。Expo Go 无法运行商店原生购买。

`python3 scripts/test_commerce.py` 在独立临时 MySQL schema 中测试并发赠分/解锁、订单重放、跨账号拒绝、退款、会员过期、商品锁定和剧集默认值，结束清理临时库。真实商店支付必须在创建产品和密钥后用 Apple Sandbox 与 Google Play license tester / 内部测试轨道进一步验收：首次购买、续费、取消、退款、断网重试、杀进程恢复、切换账号、token 过期。

目前没有商店账号资料，因此未执行真实 Apple/Google 授权或扣款，也未代建或上架商店商品。现有后端仍保留原项目的本地运行限制与后台 MFA 未接入限制，配置 Bundle ID 和 Release 签名不表示整个服务已达到生产部署要求。

## 官方依据

- [Apple 服务端交易核验与官方 Java 库](https://github.com/apple/app-store-server-library-java)
- [Apple PKI 官方根证书](https://www.apple.com/certificateauthority/)
- [Google Play 购买安全与服务端核验](https://developer.android.com/google/play/billing/security)
- [Google ProductPurchaseV2 API](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.productsv2)
- [OpenIAP Expo 安装与购买生命周期](https://www.openiap.dev/docs/setup/expo)
- [Google Sign-In Expo 配置](https://react-native-google-signin.github.io/docs/setting-up/expo)

本机已通过 Xcode 26 的 generic iOS Debug 编译（不签名、不运行模拟器）、安卓 Kotlin 编译、最终资源合并与 Release 签名校验。iOS Swift 包为官方 4.4.1 tag，revision `efa43cad20ee7534d21d28cc453a35effe1274c5`；安装脚本只精简拉取必需目录，避免完整镜像下载等待。私有 `.local/vendor` 可由脚本重建，不属于业务源码。

## 本次验证结果

- Java：38 项单元测试通过；10 项真实 MySQL 用例通过（单独测试脚本执行，普通构建中跳过隔离库用例）。
- 真实 HTTP：匿名目录、editor / reviewer 权限、分页、新注册赠分、收费播放拦截、重复解锁只扣一次、解锁后播放、伪造凭证拒绝、账本均通过。
- RN：38 项启动/更新/网络回归通过；令牌与日志脱敏 12 项通过。
- 后台：类型检查、生产构建通过；商品分页、紧凑弹框与 reviewer 只读 2 项浏览器用例通过。
- 原生：Xcode 26 generic iOS Debug 构建成功（未签名、未启动模拟器）；Android Kotlin 编译、资源合并与 Release 签名校验成功，签名指纹与新生成上传证书一致。
- 最终 iOS / Android / Web 三端 RN 导出成功，未递增版本或上传更新包。
- 本地数据库迁移前已备份至私有 `.local/backups`；V10 / V11 已应用，本地 API 已重启。Google Play 作为唯一安卓支付商店固定配置，避免构建时跟随连接设备切换商店。

以上验证不包含真实商店授权与扣款。商店资料尚未创建，需完成本文的账号/产品/密钥配置后，在对应商店沙盒完成最后验收。

## 已兑换剧集重看

积分兑换按账号、作品 ID 和集号保存。更换设备或重新登录同一个账号后，可反复播放在架的已兑换剧集。只要作品和集号未变，重新发布、调价、会员到期、清空历史或积分余额为零都不会取消兑换。运营重新编排集号时请注意，权益跟随集号。仅凭会员权益观看不产生积分兑换记录。

解锁接口返回 `chargedCredits` 表示本次实际扣分。首次兑换成功时返回价格，重复请求、会员观看及免费剧集均为 0。播放器在网络中断导致兑换结果不明时先查询观看权限，不会自动重发扣款请求。未解锁页回到前台时会重新查询账号权益。

## 2026-12-17 会员与积分页面更新

- 页面分为「会员订阅」和「积分购买」，从 `/api/v1/store/products?platform=APPLE/GOOGLE` 读取后台已启用且关联当前平台的商品，商品名称、积分数量与映射 ID 不写死在 UI。
- 商品目录独立于登录和原生商店初始化加载。未登录、网页预览或商店断连时仍能浏览已上架商品；有加载、空列表、请求失败和手动刷新状态。禁用商品不会出现在公开列表中。
- 实际购买使用原生商店本地化价格及计费周期。后台美元参考价仅在真实价格未获取时明确标注为「参考价格 · 非商店结算价」，此时不能付款；网页不发起原生交易。
- 页面与购买请求共用 `product-presentation.ts`，确保选择完全相同的 Google offerToken / Apple billingPlanType。Google 当前使用无试用、多阶段优惠或分期承诺的标准续费方案；无法完整披露的方案禁用购买。
- Apple 首购优惠仅在能完整展示资格条件、优惠期与后续正常续费价格时开放；不会用试用价替代最醒目的正常续费总价。承诺分期方案不会被当成普通按月可取消方案展示。
- 每个订阅卡片在购买按钮前显示真实收费周期、自动续费和取消路径，并提供服务条款与隐私政策入口。恢复购买、管理/取消订阅前置；免费内容的继续浏览入口保留。积分商品明确为一次性消耗型购买、不自动续费、不附带会员权益。
- 核对依据：[Apple 订阅展示规范](https://developer.apple.com/app-store/subscriptions/#clearly-describing-subscriptions)、[Google Play 订阅政策](https://support.google.com/googleplay/android-developer/answer/9900533?hl=en)。核对的是当日有效规则，未采用 2027-01-27 才生效的政策预览。
- 验证：`npm run test:billing` 10 项通过；手机宽度 390/320 的 3 项浏览器用例通过，覆盖游客商品浏览、分类、失败重试、新商品刷新、会员余额与到期展示、协议入口、无横向溢出及无 RN 空文本渲染警告；移动端类型检查通过。

预览截图使用测试商品，不代表已新增或启用正式商品。真实 Apple / Google 授权和支付仍需商店商品、密钥和沙盒账号配置。
