# 三端 Token 鉴权契约

2026-12-07 起，管理后台、Android RN 与 iOS RN 统一使用 Bearer Token；Swift/UIKit 和 Android 原生入口承载相同 RN 请求层。Cookie 不再作为后台鉴权凭据，不再要求 X-CSRF-Token。V4 迁移撤销旧会话，需要重新登录一次。

## 登录与刷新

| 客户端 | 登录 | 刷新 | 退出 |
| --- | --- | --- | --- |
| 管理后台 | POST /admin/v1/session | POST /admin/v1/session/refresh | DELETE /admin/v1/session |
| Android / iOS / 移动 Web | POST /api/v1/auth/sms/login | POST /api/v1/auth/refresh | POST /api/v1/auth/logout |

登录、刷新响应的 data：`{accessToken, refreshToken, expiresIn, refreshExpiresIn, refreshExpiresAt, tokenType:"Bearer", user}`。后台权限在 user.permissions，App 用户信息在 user。刷新请求为 `{refreshToken}`，登录和刷新不需要 accessToken。受保护请求发送 `Authorization: Bearer <accessToken>`，退出撤销当前会话，其他会话保持有效。

默认 accessToken 60 秒，无额外过期宽限；refreshToken 1 天。可通过 DRAMA_ACCESS_TOKEN_SECONDS 和 DRAMA_REFRESH_TOKEN_SECONDS 配置。刷新会轮换 refreshToken；成功刷新后，新 refreshToken 与当前会话的有效期重新计算为 1 天；若 1 天未续期则需重新登录，实际时间由 refreshExpiresIn / refreshExpiresAt 返回。令牌仅以哈希保存在刷新表，JWT 校验 audience、issuer、类型及数据库中的有效会话，后台与 App 令牌不可互换。管理员禁用、角色变更、用户禁用和退出后的会话不能刷新；已消费 refreshToken 重放会撤销该会话。

## 客户端统一处理

共用实现：packages/contracts/src/token-client.ts。

1. 业务请求 401，且存在刷新令牌时，合并当前会话所有并发刷新；延迟返回的旧 401 使用已刷新的 Token，不重复消费旧 refreshToken。
2. 刷新成功，先持久化新令牌，再用同一 URL、方法、请求体、幂等键重试原请求一次。
3. 刷新接口 401，清除该端/该标签页会话并显示登录；403 权限错误不刷新。刷新超时、网络失败或 5xx 保留会话并报告可重试错误，不能把网络中断当作登录失效。
4. 原请求取消后不刷新。刷新期间主动退出不会被迟到响应重新登录；账号已变更时不自动用另一个账号重放旧写入。

后台 Token 存 sessionStorage，每个普通标签页/窗口独立，可同时登录 editor / reviewer / operator。新开空白标签页需登录，刷新当前页面保留该标签页会话；复制标签页可能复制初始 sessionStorage，重新登录后各自独立。App 使用 Expo SecureStore；移动 Web 使用 sessionStorage。不将刷新令牌放共享 Cookie 或 localStorage。

管理后台图片、文本、PDF、下载和 HLS 请求均通过同一自动刷新客户端携带 Bearer，图片/PDF 使用鉴权获取的 Blob URL，HLS 每个清单和分片独立带 Token；不把 Token 放入 URL。

## 匿名与可选登录接口

| 规则 | 接口 |
| --- | --- |
| 匿名 | 后台登录/刷新；App 短信挑战、短信登录、刷新；GET /api/v1/feed、search、search/hotwords、rankings、categories、dramas/{id}/episodes；GET /api/v1/covers/{id}、operations、home-popup、home-popup/{id}/image；GET /api/v1/mobile-updates、mobile-update-assets/{hash}；GET /legal/user-agreement.html、/legal/privacy-policy.html；健康检查 |
| 可选登录 | GET /api/v1/dramas/{id}（登录时返回追剧状态）；POST /api/v1/episodes/{id}/play-sessions、play-sessions/{id}/renew、feedback、events/batch |
| 必须登录 | 个人信息、偏好、追剧、历史、进度、举报、注销；后台除登录/刷新以外的全部接口，另校验权限 |
| 独立媒体凭据 | 游客播放会话使用 sessionToken；媒体清单/分片继续校验签名和资源状态，不因匿名访问跳过媒体授权 |

可选登录接口不带 Token 可按游客使用；主动携带无效 Token 返回 401，由客户端续期，不静默混用身份。匿名浏览接口无需登录，也不会因为公开接口返回 401 而盲目刷新。网页 API 和 App 使用相同规则；iOS/Android 不各自维护另一份鉴权实现。

## 验证

- `npm run test:tokens`：共用客户端并发/延迟401、幂等重试、刷新401/5xx/网络失败、匿名和退出竞态。
- `python3 scripts/test_tokens.py`：真实等待 60 秒过期、两端刷新、匿名访问、audience 隔离、重放与退出撤销。
- `npx playwright test tests/e2e/admin-session.spec.ts tests/e2e/media-library.spec.ts`：同浏览器三标签页账号隔离、并发刷新和鉴权素材预览。

原生模拟器/真机运行不属于本轮验证；Token 改造使用两平台共用 RN 请求层，并执行类型检查与原生 JavaScript 打包。
