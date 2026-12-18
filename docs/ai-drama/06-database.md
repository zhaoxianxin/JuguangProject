# MySQL 数据库设计

## 1 通用约定

库名 `ai_drama`，MySQL 8.4 LTS，InnoDB，utf8mb4 / utf8mb4_0900_ai_ci。业务 ID 为 BIGINT UNSIGNED 自增，API 全部按字符串传输，防止 JavaScript 精度问题。时间用 UTC DATETIME(3)，接口 RFC 3339 UTC；管理后台显示 Asia/Shanghai。枚举使用 VARCHAR + CHECK，避免数据库 ENUM 升级成本。状态迁移还需领域服务校验。

`database/V1__init.sql` 是首期结构迁移草案，逐表字段类型和数据库约束以该文件为准。当前实现另执行 [V2 修订元数据迁移](database/V2__revision_discovery_metadata.sql)，保存修订内的内容类型和分类。仅创建表，不自动创建或覆盖用户本机已有库，不包含默认管理员密码、短信密钥和用户数据。Flyway 导入时应复制到后端 migration 路径，禁止同时用手动 SQL 和 Flyway 重复执行。

## 2 表清单

| 领域 | 表 | 关键用途与唯一约束 |
| --- | --- | --- |
| 用户 | app_user | 手机 HMAC 唯一、历史 epoch、禁用与注销状态 |
| 会话 | app_session / refresh_token / sms_challenge | 设备会话、轮换 token、一次验证码与限流元信息 |
| 后台 | admin_user / admin_role / admin_permission | 管理员、角色、细粒度权限 |
| 后台关联 | admin_user_role / admin_role_permission / admin_session | 角色绑定与 Cookie 会话 |
| 内容 | drama / content_revision / episode | 稳定剧、修订快照、修订内集序唯一 |
| 分类 | category / tag / drama_category / drama_tag / drama_alias | 分类标签、多对多和搜索别名 |
| 媒体 | media_asset / upload_session / upload_part / media_task | 资产、分片、校验、租约任务 |
| 审核 | review_record / audit_log / outbox_event | 修订审核、不可变审计和事务事件 |
| 观看 | play_session / watch_progress / favorite | 观看授权、进度与幂等追剧 |
| 运营 | operation_slot / search_hotword | Banner / 精选、时效与热词 |
| 支持 | report / feedback / deletion_request | 举报、反馈、注销工单 |
| 指标 | analytics_event / daily_drama_metric | 事件去重、日剧平台维度汇总 |
| 基础支撑 | rate_limit_bucket / api_idempotency / feed_session | 事务限流、幂等响应、短期推荐候选快照 |

## 3 关系与一致性

```mermaid
erDiagram
  drama ||--o{ content_revision : has
  content_revision ||--o{ episode : contains
  episode }o--|| media_asset : plays
  app_user ||--o{ favorite : follows
  drama ||--o{ favorite : followed
  app_user ||--o{ watch_progress : resumes
  app_user ||--o{ play_session : watches
  content_revision ||--o{ review_record : reviewed
  upload_session ||--o{ upload_part : chunks
  media_asset ||--o{ media_task : processed
```

diagram 为逻辑关系，匿名播放会话 userId 可空；集在草稿时 mediaAssetId 可空，发布必须非空 READY。drama.liveRevisionId 与 revision.coverAssetId 由应用验证目标归属，DDL 对循环依赖采用末尾添加外键。分类、标签和别名的修改写入修订 content_snapshot，发布事务再更新线上检索关系；草稿不得提前改变线上过滤结果。没有级联删除，避免误清历史、审计或版权材料。逻辑归档使用状态，关系表允许真实删除；收藏使用真实删除且 `(user_id, drama_id)` 唯一，实现可重复 PUT/DELETE。

watch_progress 唯一 `(user_id, drama_id)`，episodeNo 作为跨修订续播锚点，playSessionId 指向最后接受的会话；服务端用 sessionOrder 和 seq 比较并发。不把收藏数和播放量作为可随意手动修改的主数据；daily_drama_metric 可从事件按口径重建。

## 4 索引与查询

| 查询 | 索引或策略 |
| --- | --- |
| 推荐已发布 | drama(status, published_at, id)，关联线上 revision 并校验版权 |
| 单剧选集 | episode(revision_id, episode_no) 唯一，状态过滤 |
| 标题搜索 | title_norm 前缀匹配走索引，alias_norm 前缀匹配；模糊 contains 限制规模 |
| 追剧/历史 | favorite(user_id, created_at, id)、watch_progress(user_id, updated_at, id) |
| 领取任务 | media_task(status, next_run_at, id)，租约回收另索引 |
| 审计筛选 | audit_log(target_type, target_id, created_at)，actor 单独索引 |
| 事件去重 | analytics_event(event_id) 唯一；按 occurred_at 清理 |
| 注销工单 | deletion_request(user_id, status) 查询；服务层锁用户确保单一活动工单 |

LIMIT ≤50（推荐默认20、选集可100）；深分页使用 `(time,id)` 游标。不在大视频列表上返回 JSON 全量元数据。所有查询先 EXPLAIN，再用代表性数据验证扫描行数与排序，索引不是性能承诺。

## 5 数据生命周期与安全

草案保留策略：过期上传和临时分片 24 小时后清理；验证码 24 小时内清理；质量原始事件 30 天、汇总 180 天；客服工单默认 180 天；审计默认 180 天并在生产按适用要求调整。以上为产品建议值，生产需确认业务、合同和监管实际期限，不把所有记录机械设为同一期限。

注销：申请 → 撤销会话与冻结写入 → 核实必要事项 → 清理手机号映射、用户画像、追剧历史等非必要数据 → 匿名化必须保留的安全或工单记录 → 完成通知。已存在法律或争议保留义务的数据隔离保留并限制访问；物理删除任务可重试且有清单，不依赖外键级联。备份设置 14 天滚动窗口并记录擦除请求，灾难恢复后重放删除清单防止恢复已注销账号。

本地备份 `mysqldump --single-transaction` 到工作目录受控位置并加密；不要在命令行明文放密码。生产按 RPO/RTO 配置增量/binlog，恢复演练是上线门槛。敏感密钥放环境变量/密钥服务，数据库列仅保存密文、HMAC 或 token hash。

## 6 P1 / P2 扩展

P1 新增 comment、danmaku、notification、reservation、experiment_assignment，并单独 Flyway 迁移。P2 新增 sku、payment_order、provider_transaction、subscription、entitlement、ad_receipt、refund、settlement，不在首期创建未定义的资金表。资金以最小货币单位 BIGINT 保存，渠道回调验签、交易唯一键、订单状态机、退款撤权另写专项设计后实施。
