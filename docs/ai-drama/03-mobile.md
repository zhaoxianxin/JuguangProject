# React Native 移动端开发设计

## 1 工程组织

```text
apps/mobile/
  app/                  # Expo Router 路由，保持薄层
    (tabs)/             # index / theater / following / me
    drama/[id].tsx
    player/[episodeId].tsx
    auth/phone.tsx
    settings/index.tsx
  src/features/         # discovery / player / auth / library / account
  src/components/       # CoverCard / EmptyState / ErrorState / Sheet
  src/services/         # API 客户端、契约类型、Token 刷新
  src/stores/           # 会话、播放协调器、设置
  src/theme/            # 色彩、字号、间距
  src/telemetry/        # 播放质量与可选分析
```

首期以 Expo Development Build 为主，Expo Go 仅用于可支持功能的快速预览。依赖精确版本由 SDK 兼容安装与 lockfile 固定，升级同时检查 `expo-doctor`、双端构建、视频 SDK 和广告/支付原生模块的兼容性。

## 2 页面规格

| 页面 | 内容和行为 | 状态与异常 |
| --- | --- | --- |
| 首次启动 | 品牌、协议、隐私说明；允许必要功能游客使用 | 拒绝可选分析后不初始化相应 SDK；协议不预勾选 |
| 推荐 | 精选封面、题材标签、简介、“立即看”、搜索 | 骨架屏、空内容、离线重试；分页使用不透明 cursor |
| 剧场 | 分类、题材、连载/完结、最新/热门 | 切筛选重置 cursor；保留返回时的滚动位置 |
| 搜索 | 热词、本机历史、联想、结果 | 输入防抖 300 ms，取消过期请求，空查询不发请求 |
| 剧详情 | 封面、AI 提示、简介、更新状态、追剧、选集 | 下架提示并返回；不保留失效播放按钮 |
| 播放器 | 9:16 视频、标题、AI 提示、追剧、选集、倍速、举报 | 首帧占位、缓冲、失败重试、鉴权过期、末集引导 |
| 追剧 | 已追剧、更新角标、继续看 | 未登录引导；取消追剧可撤回 |
| 我的 | 个人资料、会员与积分、积分明细、分享、观看历史 | 清空历史、右上角进入设置 |
| 设置 | 个性化推荐、意见反馈、协议与隐私政策 | 退出登录、申请注销、查看 App 和 RN 版本 |

原创视觉基线：内容区以深色为主，背景 `#101014`、浮层 `#1C1C24`、主文字 `#F5F5F7`、次文字 `#A9A9B8`、强调色 `#FF694A`。封面比例 3:4，播放器使用原始纵横比并居中；栅格间距 8/12/16/24，点击区域至少 44 pt。AI 提示在播放周边持续可见，不被倍速、选集抽屉遮蔽到无法识别。字体缩放、读屏标签、字幕和对比度需双端检查。

## 3 播放器状态与生命周期

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Authorizing: 进入集
  Authorizing --> Loading: 获得授权
  Authorizing --> Unavailable: 下架或无权限
  Loading --> Playing: 首帧与开始播放
  Loading --> Error: 超时或解码错误
  Playing --> Buffering: 缓冲
  Buffering --> Playing: 恢复
  Playing --> Paused: 用户或生命周期暂停
  Paused --> Playing: 用户恢复
  Playing --> Ended: 播放结束
  Ended --> Authorizing: 下一集
  Error --> Authorizing: 有限重试
```

使用 `expo-video`；单例播放协调器决定 activeEpisodeId。最多保留当前 player 和下一个已授权 player；低内存、蜂窝低流量或后台状态关闭预加载。预加载只限相同免费已发布剧的下一集，不能绕过集级鉴权。Expo 官方说明播放器支持预加载，但跨平台缓存与 HLS 行为不能假设一致，按 [expo-video 文档](https://docs.expo.dev/versions/latest/sdk/video/) 做双端验证。

一次切集操作递增 generation；异步鉴权/加载返回时比较 generation，过期结果立即丢弃并释放 player。列表 viewability 只选一个 active item，暂停其他所有音轨；滑动稳定后再提交集切换，避免快速滑动创建大量解码器。退出播放器、切后台、失去音频焦点均暂停并尽力上报进度。P0 回前台保持暂停，用户点击再恢复。

倍速选择 0.75/1/1.25/1.5/2，按设备解码能力降级。可见时保持屏幕常亮，退出恢复；屏幕方向首期锁竖屏。播放失败指数退避 0.5/1/2 秒最多三次，401 先刷新会话一次，令牌失效重新鉴权一次，403/404/410 不循环重试。HLS 清单及全部分片受保护，客户端不自行拼接 URL。

## 4 状态、进度与弱网

TanStack Query 保存服务端查询缓存；Zustand 只保存会话摘要、播放协调状态、界面偏好；Token 放 SecureStore，不放普通持久化状态。登出清空用户私有 query cache、离线队列和本机账号进度。页面缓存 key 必须含用户作用域，避免切账号串数据。

服务端创建 playSession 并返回 `historyEpoch` 和全局递增的 `sessionOrder`。每 10 秒以及暂停/切集/退出时发送 positionMs、递增 seq 和当前 epoch；同 playSession 只接受更大的 seq，跨会话以服务端 sessionOrder 处理覆盖。每集维护当前续播位置与最高观察位置，回看可更新当前位置。

离线队列按会话和集压缩，仅保留最高 seq，最多 100 项 / 24 小时；清空历史会递增 epoch 并清掉队列。服务端拒绝旧 epoch，所以晚到离线包不能恢复已删除历史。网络恢复先确认登录和 epoch，再重放。游客本机历史同样有代次隔离。

## 5 客户端请求与埋点

API 客户端集中加入 Authorization、X-Request-Id、X-App-Version，设置 10 秒普通请求超时；上传另设长超时并支持取消。刷新令牌 single-flight，多个 401 共用一个刷新请求；刷新失败清会话并保留当前可公开的浏览页面。变更请求按 07 的幂等规范发送。

必要质量事件：play_request、first_frame、buffer_start/end、play_error、play_end；可选推荐分析：impression、click、favorite。eventId 去重，包含内容 ID、平台、版本、网络种类、单调时间差与 requestId，不含手机号或完整 Token。曝光定义为卡片可见 ≥50% 且持续 ≥1 秒；首帧耗时从用户发起播放起算，预加载命中单独标记。

## 6 终端权限

基础看剧不申请通讯录、定位、相机或麦克风。通知在用户主动订阅追更后解释并申请；拒绝仍可在 App 内查看更新。反馈附件通过系统照片选择器按需选择。产品权限和协议遵循真实用户选择，开发授权不能写成自动允许终端权限的产品逻辑。
