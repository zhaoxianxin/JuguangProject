# Java 后端开发设计

## 1 工程与依赖

```text
backend/
  pom.xml
  src/main/java/com/example/drama/
    DramaApplication.java
    identity/{api,application,domain,infrastructure}/
    catalog/{api,application,domain,infrastructure}/
    media/{api,application,domain,infrastructure}/
    engagement/ discovery/ moderation/ admin/ analytics/ shared/
  src/main/resources/
    application.yml
    application-local.yml
    db/migration/V1__init.sql
  src/test/
```

依赖使用 Spring Boot Web MVC、Security、Data JPA、Validation、Actuator、MySQL Connector/J、Flyway core 与 MySQL 支持模块；任务与媒体签名优先使用 JDK 和 Spring 组件。Maven 使用 Boot BOM 管理版本；开放接口 JSON 静态维护，若引入 springdoc，须先验证其 Boot 4.2 兼容性。

Controller 校验 DTO 和鉴权；Application Service 组织事务；Domain 定义状态和规则；Repository 实现读写。禁止直接返回 JPA Entity；懒加载只在事务内显式转换 DTO。列表查询消除 N+1 并限制 page size。数据库异常转为可预测错误码。

## 2 认证与安全

App：验证码校验后签发 15 分钟 Access JWT 和 30 天不透明 Refresh Token；Refresh 仅保存哈希，按设备、token family 和 audience 隔离。JWT 使用非对称签名并有 kid；密钥不进入仓库。刷新时事务锁定旧 token，设置 used_at，创建同 family 新 token；旧 token 再次使用撤销整个 family。客户端 single-flight 防误触轮换保护。退出撤销会话；API 检查 session 撤销/用户禁用状态，P0 使用 MySQL，缓存最长 30 秒。

验证码按手机号哈希+IP+设备限流：每手机号 60 秒一次、每日 10 次；验证码 5 分钟有效、最多 5 次错误、消费后失效。IP 限额为配置项并考虑共享网络。local 测试手机号走固定桩，不发真实短信、不在生产启用、不返回真实验证码。手机号使用随机加密密文 + 带服务端密钥 HMAC 检索列，普通散列不足以抵抗手机号穷举。

后台与 App 用户权限分开；管理员 Cookie 会话保存哈希、CSRF token 哈希及有效期。每次敏感操作重新查有效角色和权限，禁用角色立即撤销相关会话。所有 CORS 采用白名单；实体 ID 猜测不可代替对象归属校验。

## 3 内容修订与发布事务

`drama` 保存稳定身份、线上 revision 和传播状态；`content_revision` 保存不可变审阅快照；集属于修订。同一集替换文件会创建新修订中的新 episode ID，历史按稳定集序做受控迁移。审核绑定 revision，不能审核通过后直接改字段。

发布事务：锁剧行 → 比较 expectedVersion → 确认审核通过且非自审 → 校验版权期限、地区、至少一集 READY、AI 标识材料 → 更新 liveRevisionId 和发布集 → 增加 deliveryVersion → 写审核/审计记录与失效 outbox → 提交。直播期修改创建新修订，不就地修改线上快照。定时任务复用同一应用服务。

下架事务：置 OFFLINE、deliveryVersion++、写审计和媒体撤销 outbox。新播放授权立即拒绝；媒体网关消费撤销事件或短轮询版本，紧急下架传播目标 ≤30 秒。若网关无法同步且撤销信息陈旧超 30 秒，对受保护资源失败关闭。

## 4 媒体处理

上传状态 `UPLOADING → VERIFYING → ACCEPTED / REJECTED / EXPIRED`。分片编号、长度、哈希服务端校验，重复分片同哈希幂等，异哈希 409。客户端指定相对文件名不能影响磁盘路径；服务端 UUID 生成隔离路径，禁止符号链接与路径穿越。完成上传在事务中只创建一次源资产与任务。

任务 `PENDING → RUNNING → SUCCEEDED / RETRY_WAIT / DEAD / CANCELED`。Worker 用 `FOR UPDATE SKIP LOCKED` 领取，写 lockOwner、leaseUntil、attempt；心跳续租。失租可重领，每次输出独立 attempt 临时目录；提交成功时比较 lockOwner 与 leaseVersion，旧 Worker 不得覆盖结果。指数重试 1/5/15 分钟，最多 3 次，永久格式错误直接 DEAD。

ffprobe 校验视频轨、时长、分辨率；FFmpeg 通过参数数组启动，不经 shell 拼接，不允许任意网络输入。源片大小上限 2 GiB、时长上限 20 分钟、分辨率上限 4K，可配置。转码 H.264/AAC，输出 480p/720p/1080p（不放大源片），HLS 分片建议 4 秒并对齐关键帧，字幕生成 VTT；可另产 MP4 供兼容回退。按素材状态保存转码前后 AI 标识核验结果；输出原子重命名后才能标记 READY。转码失败不影响旧线上版本。

## 5 播放授权

创建 playSession 时验证剧/修订/集发布状态、版权时段、地区（生产由可信请求侧确定，不能直接信客户端）、资产就绪。P0 免费，但仍过鉴权。playSession 最长 24 小时有效，与媒体 URL 令牌有效期分开；续签只延长媒体授权，过了会话期限必须新建。返回短期 manifest URL、5 分钟过期时间、sessionOrder、historyEpoch、deliveryVersion 和 AI 提示。

本地媒体网关验证签名时须覆盖资源路径、集、传播版本、expires、playSession；HLS master、variant、分片、字幕、封面私有资源分别处理。清单内部 URI 全部改写为受保护链接，不能只签 m3u8 首页。严格规范化路径，比较签名使用常数时间算法；有效期前刷新新清单授权。CDN 替换时需验证等价的子资源鉴权和撤销机制。

## 6 进度事务、推荐与统计

进度事务锁 user、playSession 与进度行，校验 epoch、所有权、过期、seq；跨会话较小 sessionOrder 不覆盖较新会话。同会话较小 seq 作为重复确认返回。positionMs 限制在媒体时长内，最高观察位置用 GREATEST，但不视为真实有效观看时长。clear history 在锁 user 后递增 historyEpoch 并删除进度；登录会话仍有效，旧 playSession 返回 HISTORY_EPOCH_MISMATCH，客户端新建会话。锁顺序固定为 user → session → progress，避免死锁。

P0 推荐：过滤有效发布与地区 → 编辑精选 → 平滑热度 → 新内容探索 → 去重 → 固化 feedSession 候选序列再分页。热度用去重有效播放和追剧计数，抑制异常重复，不用裸点击量。P1 再加入标签偏好；关闭个性化时不读取历史特征。feed cursor 签名绑定筛选、会话、偏移和过期时间，防翻页重复漂移。

eventId 唯一去重后落事件表，任务日汇总。客户端事件用于体验观察，不能单独决定付费权益、广告奖励或分账。首期无这些资金流程。事务 outbox 用唯一业务键和消费去重保证至少一次投递下的效果幂等，不宣称消息恰好一次。
