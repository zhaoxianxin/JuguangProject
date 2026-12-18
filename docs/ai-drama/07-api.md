# 接口与联调规范

## 1 协议

前缀 `/api/v1`，管理端 `/admin/v1`，HTTPS；本地使用 HTTP。UTF-8 JSON。成功：`{code:"OK",message:"success",data:...,requestId:"..."}`；失败：`{code:"...",message:"用户可理解的信息",data:null,requestId:"..."}`。列表 data 使用 items、nextCursor、hasMore，游标不透明。ID 字符串，时长毫秒，时间 RFC3339 UTC。HTTP 204 不返回 envelope；除上传分片外变更默认使用 JSON。

HTTP 400 参数错误，401 登录失效，403 权限不足，404 不可见资源，409 版本/幂等冲突，410 内容或会话过期，413 文件过大，422 媒体或业务条件无效，429 限流并带 Retry-After，503 依赖暂不可用。生产不返回 SQL、堆栈和文件路径。

| 业务码 | 客户端处理 |
| --- | --- |
| AUTH_EXPIRED | single-flight 刷新一次 |
| PERMISSION_DENIED | 提示无权操作 |
| CONTENT_UNAVAILABLE | 结束当前播放并刷新目录 |
| REVISION_CONFLICT | 拉取最新版本后人工处理，不盲重试 |
| HISTORY_EPOCH_MISMATCH | 清旧队列，新建 playSession |
| IDEMPOTENCY_CONFLICT | 同 key 请求体不同，停止重试 |
| MEDIA_NOT_READY | 显示处理中，禁止发布 |
| RATE_LIMITED | 按 Retry-After 冷却 |

幂等：追剧 PUT/DELETE 自然幂等；上传分片以 `(uploadId,partNo)` 和哈希去重；播放进度以 playSession+seq 去重；埋点 eventId 唯一。创建上传、完成上传、发布和创建 playSession 使用 Idempotency-Key，由 MySQL api_idempotency 表持久化 `(actorScope,route,key)`、请求 hash、状态和响应，24 小时有效。并发相同 key 锁记录，已完成返回相同响应，执行中返回 409 REQUEST_IN_PROGRESS 并可重试；不同 body 返回冲突。写业务与幂等结果同事务，文件操作使用暂存与补偿。

## 2 App API 清单

`游客` 表示允许无 App 会话；若带认证则按其真实账号校验。以下全部 P0，除特别标 P1/P2。

| 方法 | 路径 | 权限 | 核心请求 / 返回 |
| --- | --- | --- | --- |
| POST | /api/v1/auth/sms/challenges | 游客 | phone、purpose、deviceId；challengeId、retryAfterSeconds |
| POST | /api/v1/auth/sms/login | 游客 | challengeId、phone、code、deviceId；accessToken、refreshToken、expiresIn、user |
| POST | /api/v1/auth/refresh | refresh | refreshToken；新令牌对 |
| POST | /api/v1/auth/logout | 登录 | 撤销当前 session，204 |
| GET/PATCH | /api/v1/me | 登录 | 脱敏资料 / nickname、预置头像 avatarAssetId（P0 不开放用户头像上传） |
| POST | /api/v1/me/deletion-requests | 登录 | reason；申请 ID 与状态 |
| GET/PATCH | /api/v1/me/preferences | 登录 | personalizedRecommendations、optionalAnalytics |
| GET | /api/v1/feed | 游客 | cursor、limit、categoryId；剧卡片 |
| GET | /api/v1/categories | 游客 | 分类与标签 |
| GET | /api/v1/rankings | 游客 | period、categoryId；排行榜 |
| GET | /api/v1/search/hotwords | 游客 | 当前生效热词 |
| GET | /api/v1/search | 游客 | q、categoryId、sort、cursor；匹配剧 |
| GET | /api/v1/dramas/{dramaId} | 游客 | 剧详情、AI 状态、版权允许展示信息 |
| GET | /api/v1/dramas/{dramaId}/episodes | 游客 | 已发布集列表、episodeNo、durationMs |
| POST | /api/v1/episodes/{episodeId}/play-sessions | 游客 | deviceId；授权、playSession、历史代次 |
| POST | /api/v1/play-sessions/{sessionId}/renew | 会话持有者 | 续授权；重新验证内容、版权与传播状态 |
| PUT | /api/v1/play-sessions/{sessionId}/progress | 登录且拥有会话 | epoch、seq、positionMs；accepted、当前位置 |
| PUT/DELETE | /api/v1/me/favorites/{dramaId} | 登录 | 幂等追剧/取消；204 |
| GET | /api/v1/me/favorites | 登录 | 追剧列表、更新状态 |
| GET/DELETE | /api/v1/me/history | 登录 | 历史列表 / 清空并返回新 historyEpoch |
| POST | /api/v1/reports | 登录 | dramaId、episodeId?、reason、description |
| POST | /api/v1/feedback | 游客 | type、description、contact?、附件受限引用 |
| POST | /api/v1/events/batch | 游客或登录 | ≤50 个事件，逐项 accepted/duplicate/rejected |

playSession 游客续签使用返回的独立随机 sessionToken，仅存哈希，不接受可猜测 ID 作为凭证；登录用户按 JWT 所属关系校验。游客不持久化服务端历史。

## 3 后台 API 清单

后台统一 Authorization: Bearer accessToken，默认有效期 60 秒；POST /admin/v1/session/refresh 使用 refreshToken（默认 1 天）续期。登录和刷新匿名，其他后台接口需令牌与角色权限。不再使用 Cookie/CSRF。完整三端约定见 [Token 鉴权契约](../TOKEN_AUTH.md)。分页列表默认20最大50。

| 方法 | 路径 | 权限及语义 |
| --- | --- | --- |
| POST/DELETE | /admin/v1/session | 登录 / 退出；登录校验口令+MFA（生产） |
| GET | /admin/v1/me | 当前会话、角色与权限 |
| GET/POST | /admin/v1/dramas | catalog:read / catalog:write，列表和新建 |
| POST | /admin/v1/dramas/{dramaId}/revisions | catalog:write，从当前版本创建草稿 |
| GET/PATCH | /admin/v1/revisions/{revisionId} | catalog:read / write，expectedVersion，草稿可修改 |
| POST | /admin/v1/revisions/{revisionId}/episodes | catalog:write，新增自己的草稿剧集：episodeNo、title、assetId |
| PATCH | /admin/v1/revisions/{revisionId}/episodes/{episodeId} | catalog:write，修改自己的草稿剧集：expectedVersion（修订版本）、episodeNo、title、assetId；返回完整修订 |
| DELETE | /admin/v1/revisions/{revisionId}/episodes/{episodeId} | catalog:write，请求体 expectedVersion（修订版本），删除自己的草稿剧集，保留素材文件；返回完整修订 |
| POST | /admin/v1/uploads | media:upload，文件名、sizeBytes、sha256、用途 |
| PUT | /admin/v1/uploads/{uploadId}/parts/{partNo} | media:upload，二进制和 X-Part-SHA256 |
| GET | /admin/v1/uploads/{uploadId} | media:upload，已收分片、缺片和状态 |
| POST | /admin/v1/uploads/{uploadId}/complete | media:upload，校验并创建资产/任务，202 |
| GET | /admin/v1/media-tasks | media:read，任务状态 |
| GET | /admin/v1/media-assets | media:read，返回 name、originalFilename、mimeType、version、referenceCount 等；不返回已删除素材 |
| PATCH | /admin/v1/media-assets/{assetId} | media:write，name + expectedVersion；仅修改名称，保留原文件名 |
| DELETE | /admin/v1/media-assets/{assetId} | media:delete，expectedVersion；未关联且未处理中的素材可删除，成功 204；关联返回 ASSET_IN_USE 409 |
| GET | /admin/v1/media-assets/{assetId}/preview | media:read，图片、PDF、文本在线预览；视频使用 /preview/index.m3u8 及对应分片 |
| GET | /admin/v1/media-assets/{assetId}/file | media:read，下载原文件；已删除素材返回 404 |
| POST | /admin/v1/media-tasks/{taskId}/retry | media:retry，受限人工重试 |
| POST | /admin/v1/revisions/{revisionId}/submit | catalog:write，提交不可变快照 |
| POST | /admin/v1/revisions/{revisionId}/review | moderation:review，APPROVE/REJECT、意见、版本 |
| POST | /admin/v1/dramas/{dramaId}/publish | catalog:publish，revisionId、expectedVersion、publishAt? |
| POST | /admin/v1/dramas/{dramaId}/offline | catalog:offline，reason、expectedVersion |
| GET/POST/PATCH | /admin/v1/operation-slots[/{slotId}] | campaign:write，运营位增改查；拆为独立路由 |
| GET/PATCH | /admin/v1/reports[/{reportId}] | support:handle，举报分配与处理 |
| GET/PATCH | /admin/v1/feedback[/{feedbackId}] | support:handle，反馈处理 |
| GET/PATCH | /admin/v1/deletion-requests[/{requestId}] | support:handle，注销工单流程 |
| GET/PATCH | /admin/v1/users[/{userId}] | support:handle，必要字段、封禁和解禁 |
| GET | /admin/v1/metrics | analytics:read，日期、剧、平台 |
| GET/POST/PATCH | /admin/v1/roles[/{roleId}] | system:rbac，角色和权限分配 |
| GET/POST/PATCH | /admin/v1/admin-users[/{adminId}] | system:rbac，管理员与角色 |
| GET | /admin/v1/audit-logs | system:audit，脱敏只读 |

剧集修改、删除均锁定修订并检查草稿创建者与修订版本；版本不符返回 409，非本人草稿或已提交/审核版本返回 403，剧集不属于目标修订或视频素材不可用返回 404。修改需使用未占用的正整数集序，重复集序返回 409；删除后如有序号缺口，需要编辑补齐，提交审核前服务端检查集序连续。审核版本通过创建新修订后继续编辑，原版本保持不变。

## 4 核心示例

```json
{
  "code": "OK", "message": "success", "requestId": "req-demo-001",
  "data": {
    "playSessionId": "51001", "sessionToken": null,
    "sessionOrder": "51001", "historyEpoch": "3",
    "manifestUrl": "http://localhost:8081/protected/51001/master.m3u8?token=REDACTED",
    "expiresAt": "2026-12-06T12:05:00Z", "deliveryVersion": "7",
    "resumePositionMs": 25000,
    "aiDisclosure": {"status":"CONFIRMED","text":"本内容由人工智能生成或合成"}
  }
}
```

上例为登录用户，游客 sessionToken 为不透明随机字符串且不得写日志。manifestUrl 是示意，真实设备需可达主机地址。进度请求示例：`{"historyEpoch":"3","seq":8,"positionMs":35000}`；成功返回 `{"accepted":true,"resumePositionMs":35000}` 放在统一 data 内。

playSession 的 `expiresAt` 在本契约中表示媒体授权到期时间，会话最长 24 小时；会话过期续签返回 410，客户端重新创建。

发布请求示例：`{"revisionId":"101","expectedVersion":4,"publishAt":null}`。审核与资产不满足返回 422；版本不匹配 409；成功返回 status、liveRevisionId、deliveryVersion、version。定时发布返回 SCHEDULED 与计划时间，不伪装已上线。

## 5 契约覆盖与扩展

[OpenAPI JSON](api/openapi.json) 只定义可供首轮联调的核心接口：验证码登录、刷新、feed、剧详情/选集、播放会话/续签/进度、追剧、历史和后台上传/送审/审核/发布/下架。其余 P0 接口需在对应迭代实现前从本清单细化 schema，并通过契约检查；不得把矩阵清单当作完整机器契约。

P1 评论/弹幕创建须登录、限流、待审核后展示；分页按集与时间窗口加载。P2 交易接口与渠道回调独立 namespace 与凭证校验，不能复用“客户端声称支付成功”的布尔值。
