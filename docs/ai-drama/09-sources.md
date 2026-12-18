# 资料来源与技术决策

核验日期：2026-12-06。版本和产品介绍以后续官方维护信息为准，实施时锁定已验证的具体版本。

| 编号 | 一手来源 | 支持的判断 |
| --- | --- | --- |
| S01 | [红果漫剧 App Store](https://apps.apple.com/cn/app/id6745890963) | 免费漫剧、AI 制作描述、倍速、追剧、评论弹幕 |
| S02 | [红果短剧 App Store](https://apps.apple.com/cn/app/id6451407032) | 沉浸推荐、剧场、选集、预约、小窗和倍速 |
| S03 | [ReelShort App Store](https://apps.apple.com/us/app/id1636235979) | 竖屏短剧、持续内容更新、订阅权益 |
| S04 | [React Native 发布表](https://reactnative.dev/releases/overview) | 0.88.x 为 Active；0.89 在设计日列为 Future |
| S05 | [Expo SDK 58 官方页](https://expo.dev/sdk/58) | 2026-10-15 发布，配套 React Native 0.88 |
| S06 | [Expo SDK 升级指南](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/) | 依赖按 SDK 兼容安装，升级检查 |
| S07 | [expo-video 官方文档](https://docs.expo.dev/versions/latest/sdk/video/) | 播放 API、预加载及平台差异核对入口 |
| S08 | [Spring Boot 系统要求](https://docs.spring.io/spring-boot/system-requirements.html) | 当前文档 4.2.0，Java ≥17，Spring Framework ≥7.1 |
| S09 | [MySQL LTS 发布规则](https://dev.mysql.com/doc/refman/8.4/en/mysql-releases.html) | 8.4 LTS 作为本地数据库基线 |
| S10 | [人工智能生成合成内容标识办法](https://www.cac.gov.cn/2025-03/14/c_1743654684782215.htm) | 2025-09-01 起施行；标识与传播相关要求 |

## 技术决策记录

- ADR01：模块化单体。首期团队与本地部署成本优先，接口和任务边界为后续拆分保留空间；没有已有流量证据时不引入微服务集群。
- ADR02：使用 Expo 配套 RN。满足主流最新稳定组合，避免分别安装最新版 RN、React、Expo 造成原生依赖错配。
- ADR03：JPA 由 Boot 管理。降低第三方持久层适配 Boot 4 的不确定性；复杂列表与任务锁定可写受控 SQL。
- ADR04：本地 MySQL + 本地文件目录。数据库存业务和媒体元数据，媒体网关抽象为生产对象存储/CDN 接口。
- ADR05：免费 P0、商业化 P2。先验证内容供给和播放质量，不在首期引入支付资金闭环或依赖未开通广告平台。
- ADR06：修订审核发布。审核结果绑定不可变内容和媒体版本，防止审核后替换素材绕过审阅。
- ADR07：AI 视频生成不在首期。平台播放 AI 内容，生成模型、版权溯源深度集成和算力调度另列项目。
- ADR08：不复制竞品品牌和素材。参考公开交互范式，视觉和业务实现独立设计。

## 实施时需要落实的外部条件

项目品牌、正式包名与域名；正式短信供应商；版权授权材料与投放地区；运维环境；App 分发账号；隐私主体和客服渠道。均不阻塞本地文档与首期样机开发，但对应真实服务启用前必须填入，不使用虚构凭据代替。
