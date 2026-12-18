# 剧光分享与邀请积分

## 用户操作

1. 登录后，在「我的」查看自己的 8 位分享码、邀请人数和累计分享奖励。点击累计积分可查看明细。在「我的」选择「邀请好友」，或在作品详情页选择「分享作品」，通过手机系统分享面板发送。
2. 好友打开链接，在落地页点「打开剧光 App」。普通邀请进入注册登录页，作品邀请先打开作品。未登录时暂存分享码，首次登录前可更换或清空。未安装时，请先长按复制分享码，安装后在首次登录时填写。当前未接入跨应用商店的安装归因。
3. 新账号通过短信、Apple 或 Google 首次注册时可使用分享码。已有账号登录不补绑。无效码可改正或清空后重试。

| 触发条件 | 收益人 | 积分 | 账本原因 |
| --- | --- | ---: | --- |
| 系统返回有效分享回调 | 分享人 | +1 | SHARE |
| 好友首次注册并使用有效分享码 | 分享人 | +10 | REFERRAL |
| 新用户首次注册 | 新用户 | +100 | WELCOME |

链接和手填共用一个邀请关系。以注册时最终提交的分享码为准，每个新账号只发一次邀请奖励。新用户欢迎积分、邀请关系和邀请奖励在同一事务提交。

## 原生回调和重试

- iOS 使用 [React Native Share](https://reactnative.dev/docs/share) 返回的完成动作和活动类型，排除常见的本地复制、保存和打印操作。Android 使用 [系统 Sharesheet](https://developer.android.com/training/sharing/send) 的选中目标回调，过滤本应用和无目标的结果。取消面板或仅在网页复制链接不发积分。
- Android 选择外部应用后，在该应用内取消发送仍可能获奖。系统回调无法证明消息送达，服务器也无法独立核验客户端上报的分享行为。公开推广前宜结合异常频率、设备和账本记录评估刷分风险。
- 分享前向服务器申请一次性凭证，每个账号每 60 秒最多申请 12 次。回调后立即申请入账。若网络中断，App 按账号保存待确认凭证，在启动或回到前台时重试。未领取凭证 24 小时后失效。重复提交已入账的凭证不会重复加分。

## 配置与验证

- 后端启动时执行 Flyway V17。设置服务端环境变量 `DRAMA_SHARE_URL`，例如 `https://share.example.com`，只填可访问的站点根地址。缺省时沿用 `DRAMA_PUBLIC_URL`，两者均未设置时使用 `http://127.0.0.1:8080`。真机联调需使用手机可访问的局域网地址。对外发布需配置可公网访问的 HTTPS 域名，并将 `/s/` 转发至后端。修改环境变量后重启后端。
- 邀请页为 `GET /s/{inviteCode}`，可附加 `?dramaId=作品ID`，匿名可访问。页面按钮使用 `juguang:///invite?code=分享码&dramaId=作品ID`。未指定作品时省略作品参数。
- 登录后调用 `GET /api/v1/me/sharing` 查询分享码与统计，`POST /api/v1/me/shares` 创建分享凭证，`POST /api/v1/me/shares/complete` 确认发奖。注册登录参数 `inviteCode` 可选。分享链接不携带发奖凭证和登录令牌。
- 原生运行时为 `juguang-native-5`。通过 [Xcode](IOS_XCODE.md) 和 [Android Studio](ANDROID_STUDIO.md) 重新编译安装，旧运行时无法通过 RN 更新获得 Android 原生回调。
- 自动化验证使用 `npm run test:mobile-core`、`python3 scripts/test_viewer_experience.py`、`python3 scripts/test_commerce.py`。Web 预览启动后运行 `npx playwright test tests/e2e/sharing.spec.ts`。真机验收时用两个测试账号分别核对取消分享、完成分享、首次注册和再次登录后的积分流水。
