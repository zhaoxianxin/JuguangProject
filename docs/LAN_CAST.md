# 附近电视投屏（DLNA）

播放器的「投屏」面板保留原来的浏览器配对模块，下方单独显示「附近电视」。打开面板后自动搜索同网电视，点击发现的设备即可发送当前视频，不需要在电视打开网页或输入配对码。发现只接受提供 UPnP AVTransport 服务的 DLNA 接收器；电视需在线、与 App 位于可互通的局域网，并已具备可用的内置投屏服务。仅提供 AirPlay、Google Cast 或厂商私有协议的设备不在本轮支持范围内，不能保证所有小米电视型号都支持 DLNA。

## 使用与行为

- 与原有投屏一致，需要有效会员及当前剧集观看权限。App 初次搜索时需要允许本地网络访问，不请求定位来扫描电视。
- 支持连接、暂停、继续、前后跳转 10 秒、断开及重播；电视拒绝不支持的遥控操作时保留会话并显示原因；不支持初始进度跳转的接收器会从头播放。
- 保留「自动播放下一集」设置。当前 App 在前台控制电视时，本集结束后由服务端检查下一集，免费、已解锁或会员可看的剧集自动接播，不会自动扣积分；下集不可用或末集结束时停播。App 进入后台后不承诺持续发遥控命令或自动切集，电视仍可在授权有效期内播放当前视频。
- 两种投屏不同时播放；连接附近电视时结束旧的浏览器会话，切回浏览器方式时先停止附近电视。原浏览器配对接口、接收页、配对码与使用步骤不变。
- 关闭面板会停止电视并撤销媒体授权，回到电视最近同步的剧集和进度。如果用户在电视上手动切换了其他内容，App 只撤销自己的授权，不发送停止命令去打断新内容。

## 原生安装包

本功能新增 `JuguangLanCast` 原生模块，运行时为 **juguang-native-6**。旧 native-5 安装包无法通过 RN 热更新获得 UDP 搜索能力，必须安装新原生包。网页预览会显示使用 App 的说明，不伪造设备列表。

Android 声明 `ACCESS_WIFI_STATE`、`CHANGE_WIFI_MULTICAST_STATE`，搜索期间持有 Wi-Fi MulticastLock。Android 17/API 37 及以上主动使用时申请 `ACCESS_LOCAL_NETWORK`。模块仅向私有 IPv4 的 SSDP 响应者读取描述和发送 SOAP，不改变 App 全局 cleartext 策略。

iOS 使用 `NSLocalNetworkUsageDescription` 和 `com.apple.developer.networking.multicast` entitlement。**真机签名的 provisioning profile 必须获得 Apple 的 Multicast Networking 授权**；仅在工程中增加 entitlement 不等于团队已获准。当前本机 `jugging_release` 描述文件不包含该授权，需团队获准并重新生成描述文件后才能签名分发该能力。模拟器不验证真机本地网络隐私，必须另用真机验证授权弹窗与 Wi-Fi 搜索。

Apple 官方说明：[TN3179 本地网络隐私](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)、[Multicast entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.networking.multicast)。Android 规则：[本地网络权限](https://developer.android.com/privacy-and-security/local-network-permission)。

## 服务与本地媒体桥接

新接口与 `lan_cast` 表独立于旧 `tv_cast`：

| 接口 | 用途 |
| --- | --- |
| `POST /api/v1/play-sessions/{sid}/lan-cast` | 使用当前用户会话创建专用播放授权，传 `positionMs`、`autoNext` |
| `GET /api/v1/lan-casts/{id}` | 查询本人授权和当前剧集 |
| `POST /api/v1/lan-casts/{id}/pulse` | 同步电视进度，传 `episodeId`、`positionMs` |
| `POST /api/v1/lan-casts/{id}/next` | 按当前 `episodeId` 尝试接播，重复调用不多跳一集 |
| `POST /api/v1/lan-casts/{id}/replay` | 重播当前集 |
| `DELETE /api/v1/lan-casts/{id}` | 撤销授权，即使会员过期仍可断开 |
| `GET/HEAD /lan-media/{id}/{signature}/{episodeId}/video.mp4` | 电视读取带两小时授权的 MP4，支持 HTTP Range，不需要 App token 或 Cookie |

电视媒体端逐请求检查账号、登录、会员、内容版本和当前剧集，撤销后链接失效。MP4 为现有 HLS 的独立缓存衍生文件，首次准备时用 FFmpeg 无重新编码封装；不会修改原 HLS 输出或旧播放链接。

生产服务设置 `DRAMA_LAN_MEDIA_ORIGIN` 为电视可访问的媒体源地址，未设置时使用 `DRAMA_PUBLIC_URL`。不能给电视发送 `127.0.0.1` 或 `localhost`。

本机 `scripts/dev.py start/restart` 在可用私有网卡上自动启动 8092 媒体桥接，并将其源地址传给 Java。该端口仅接受私网客户端的授权 `/lan-media/.../video.mp4` GET/HEAD，支持 Range；不转发后台、登录、App API、Cookie 或 Authorization，访问日志不记录媒体签名。Java 仍监听原来的回环地址。默认 App API 的 `127.0.0.1:8080` 适用于本机 iOS 模拟器；Android USB 调试可配置 `adb reverse tcp:8080 tcp:8080`。独立真机使用前需将统一 `runtime.json` 的 `apiOrigin` 改为真机可访问的服务地址并重新生成原生包，8092 媒体桥接不会代替业务 API。`stop` 同时停止桥接；切换 Wi-Fi 后需 restart 以刷新地址。

## 验证

```sh
npm run check
python3 scripts/dev.py build
python3 scripts/test_lan_cast.py
node_modules/.bin/tsc apps/mobile/src/casting/lan-session.ts --outDir .local/lan-cast-tests --module commonjs --target ES2022 --skipLibCheck
node --test tests/lan-cast.cjs
```

`test_lan_cast.py` 仅使用临时数据库和生成媒体。模拟 DLNA 电视通过真实 SSDP 广播响应，由同一份 Swift 协议核心发现，执行 SOAP 连接与遥控；模拟电视无登录凭据读取真实授权 MP4 的 206 分片。还校验伪造链接、越权、切集、旧集失效、撤销、会员失效、不扣积分，以及新授权不会删除旧浏览器配对。

这些测试不是实体小米电视兼容性认证。发版前仍需在目标电视和 iPhone/Android 真机验证电视默认接收状态、权限拒绝后恢复、不同路由器的客户端隔离、断网、切后台、暂停/拖动能力和视频兼容性。
