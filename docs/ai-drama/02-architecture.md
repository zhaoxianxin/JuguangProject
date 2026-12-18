# 总体架构与技术选型

## 1 技术基线

| 层次 | 选择 | 锁版本与理由 |
| --- | --- | --- |
| 移动端 | Expo SDK 58 + React Native 0.88 + TypeScript | 官方已发布配套组合；React 使用 SDK 模板指定版本，避免单独追最新 |
| 路由与播放器 | Expo Router、expo-video | 通过 `expo install` 安装兼容版本；使用 Development Build 验证原生能力 |
| 前端数据 | TanStack Query、Zustand、Zod | 查询缓存、少量本地状态、边界校验；精确版本在初始化时验证并锁定 |
| 管理后台 | React + TypeScript + Vite + Ant Design | 浏览器管理系统；React Native 用于移动端，后台使用 Web 组件体系 |
| Java | Java 21 LTS、Spring Boot 4.2.x | 4.2.0 官方要求 Java ≥17；先锁 4.2.0，再按维护更新升级 |
| 后端组件 | Spring MVC、Spring Security、Spring Data JPA、Validation、Actuator | 版本由 Boot BOM 管理，不手动混入不兼容 Spring 大版本 |
| 数据与迁移 | MySQL 8.4 LTS、Hibernate、Flyway | Connector/J 和 Flyway MySQL 模块按 Boot 兼容矩阵验证 |
| 构建与契约 | Maven 3.9.x、OpenAPI 3.1 | 后端 Maven Wrapper；API 契约先行，不以 Swagger 插件作为运行前提 |
| 媒体 | FFmpeg / ffprobe、HLS + 可选 MP4 | 外部进程隔离；生产媒体分发走对象存储和 CDN |
| 本地缓存与任务 | Caffeine、MySQL 持久化任务 | 本地不依赖 Redis；多副本扩容再迁移分布式设施 |

版本核验来自 [Expo SDK 58](https://expo.dev/sdk/58)、[React Native 发布表](https://reactnative.dev/releases/overview)、[Spring Boot 系统要求](https://docs.spring.io/spring-boot/system-requirements.html)、[MySQL LTS 规则](https://dev.mysql.com/doc/refman/8.4/en/mysql-releases.html)。截至设计日 RN 0.89 在官方表中尚未发布，不使用预发行版本。

## 2 逻辑架构

```mermaid
flowchart TB
  APP[React Native App] --> API[Java API 8080]
  ADMIN[React Web 后台] --> API
  API --> DB[(本地 MySQL 8.4)]
  API --> TASK[MySQL 任务表]
  WORKER[Java Worker 同代码独立进程] --> TASK
  WORKER --> FF[FFmpeg 隔离进程]
  FF --> DISK[本地媒体目录]
  APP --> MEDIA[媒体网关 8081]
  MEDIA --> DISK
  MEDIA --> API
```

媒体网关须验证签名、过期时间与撤销版本；可用 Java 独立媒体进程实现本地版本，生产替换为支持等价鉴权的 CDN。图中网关不是无需鉴权的静态文件目录。上传与文件解析只在后台受限网络暴露。

## 3 后端模块与存储边界

`identity` 用户、验证码、会话；`catalog` 剧、集、标签、修订；`media` 上传、任务、资产、鉴权；`engagement` 追剧历史；`discovery` 搜索推荐运营位；`moderation` 审核举报；`admin` RBAC；`analytics` 质量与汇总；`shared` 错误、事务外事件、时钟。

按领域分包，同进程部署。禁止跨模块直接修改对方数据库实体，通过应用服务调用；查询聚合可使用只读 DTO。MySQL 保存业务数据与元信息，视频、封面、字幕存文件目录。大文件不写 BLOB；日志不记录手机号、验证码、Token 和完整签名 URL。

## 4 关键边界

- API 负责目录和短期播放授权；媒体流量不穿过业务 JSON Controller。列表只返回封面访问链接和集元信息，不暴露媒体磁盘路径。
- 大视频上传先创建会话，再分片写入隔离暂存区；完成后校验长度、SHA-256 与媒体签名，创建转码任务。不能仅相信客户端 MIME。
- Worker 采用独立进程配置，避免 FFmpeg 阻塞 API 线程；单机并发转码 1—2 个，CPU、磁盘、水位限制均可配置。
- P0 定时扫描到期版权并下架，接口与媒体层仍逐次校验，不依赖扫描作为唯一保护。
- 搜索 P0 使用规范化标题、别名表和标签筛选；数据增大且实测需分词后再引入搜索引擎。

## 5 演进条件

单机 API CPU 持续高于 70% 或排队延迟超目标后扩副本；扩容前将会话、限流、缓存失效统一处理，禁止使用进程内计数作跨节点安全限流。任务积压超转码 SLA 后独立扩 Worker。媒体出口带宽先评估对象存储/CDN，业务数据库扩容不能解决视频分发瓶颈。

容量示例：平均 2 分钟、平均成品 1.5 Mbps，则每集约 22.5 MB，30,000 集单码率约 675 GB；多码率、源片和备份另计。100 个并发观众以 1.5 Mbps 播放约需 150 Mbps 出口，未含协议开销。这是容量估算，不是压测结论。
