import { AssetThumbnail } from "./useAssetUrl";
import { adminApi as api, authClient } from "./api";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ResolveDialog, topics } from "./ViewerTools";
import Governance from "./Governance";
import Community from "./Community";
import Operations from "./Operations";
import Commerce from "./Commerce";
import Accounts from "./Accounts";
import Tasks from "./Tasks";
import AppPackages from "./AppPackages";
import ContentDeleteDialog from "./ContentDeleteDialog";
import AssetPreview from "./AssetPreview";
import AssetDeleteDialog from "./AssetDeleteDialog";
import Pagination from "./Pagination";
import { useAdminPage, useLocalPage, adminOptions } from "./usePagination";

import React, { useState, useEffect, useCallback, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Film,
  UploadCloud,
  CalendarCheck,
  ShieldCheck,
  MessageSquare,
  ScrollText,
  Settings,
  Search,
  Plus,
  ArrowUpRight,
  LogOut,
  X,
  ChevronRight,
  Play,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Sparkles,
  Users,
  Eye,
  Clock,
  Heart,
  Menu,
  Trash2,
} from "lucide-react";
import "./style.css";
const HlsPreview = lazy(() => import("./HlsPreview"));

type Row = Record<string, any>;
const post = (path: string, body: unknown = {}) =>
  api(path, { method: "POST", body: JSON.stringify(body) });
const labels: Row = {
  DRAFT: "草稿",
  SUBMITTED: "待审核",
  APPROVED: "已通过",
  REJECTED: "已驳回",
  PUBLISHED: "已上线",
  OFFLINE: "已下架",
  SCHEDULED: "待上线",
  ARCHIVED: "已归档",
  READY: "已就绪",
  PROCESSING: "转码中",
  PENDING: "等待处理",
  SUCCEEDED: "已完成",
  DEAD: "失败",
  RETRY_WAIT: "等待重试",
  RUNNING: "处理中",
  OPEN: "待处理",
  RESOLVED: "已处理",
};
function Badge({ value }: { value: string }) {
  return (
    <span className={"badge " + value?.toLowerCase()}>
      <i />
      {labels[value] || value}
    </span>
  );
}
const navigation = [
  ["overview", "工作台", LayoutDashboard],
  ["content", "内容库", Film],
  ["media", "素材与任务", UploadCloud],
  ["appPackages", "App包管理", UploadCloud],
  ["tasks", "用户任务", CalendarCheck],
  ["commerce", "订阅与商品", Sparkles],
  ["accounts", "账户管理", Users],
  ["review", "审核中心", ShieldCheck],
  ["community", "互动审核", Heart],
  ["support", "举报与反馈", MessageSquare],
  ["operations", "运营配置", Sparkles],
  ["audit", "操作日志", ScrollText],
  ["system", "账号与权限", Settings],
] as const;
function App() {
  const [user, setUser] = useState<Row | null>(null),
    [ready, setReady] = useState(false),
    [page, setPage] = useState("overview"),
    [toast, setToast] = useState(""),
    [drawer, setDrawer] = useState<Row | null>(null),
    [deletingContent, setDeletingContent] = useState<Row | null>(null),
    [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    const changed = (event: Event) => {
      setUser(null);
      setDrawer(null);
      setDeletingContent(null);
      setPage("overview");
      setVersion((value) => value + 1);
    };
    window.addEventListener("juguang:logged-out", changed);
    api("/me")
      .then((session) => {
        if (active) {
          setUser(session);
        }
      })
      .catch(() => {
        if (active) setUser(authClient.session?.user ?? null);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
      window.removeEventListener("juguang:logged-out", changed);
    };
  }, []);
  const notify = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => setToast(""), 4500);
  }, []);
  function refresh() {
    setVersion((x) => x + 1);
  }
  async function action(task: () => Promise<any>, message = "操作成功") {
    try {
      await task();
      notify(message);
      refresh();
    } catch (e) {
      notify((e as Error).message);
    }
  }
  if (!ready)
    return (
      <div className="initial">
        <Loader2 className="spin" /> 正在连接内容中心
      </div>
    );
  if (!user)
    return (
      <Login
        onLogin={(u) => {
          setUser(u);
          refresh();
        }}
      />
    );
  const permitted = (key: string) => user.permissions.includes(key);
  const allowed: Row = {
    overview: "analytics:read",
    operations: "campaign:write",
    content: "catalog:read",
    media: "media:read",
    appPackages: "app-package:read",
    tasks: "task:read",
    commerce: "commerce:read",
    accounts: "account:manage",
    review: "moderation:review",
    community: "moderation:review",
    support: "support:handle",
    audit: "system:audit",
    system: "system:rbac",
  };
  const available = navigation.filter(([key]) => permitted(allowed[key]));
  const current = available.find((x) => x[0] === page) || available[0];
  const currentPage = current?.[0] || "content";
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <Play size={19} fill="currentColor" />
          </span>
          <b>
            剧光<span>STUDIO</span>
          </b>
        </div>
        <div className="workspace">
          <span className="workspace-icon">剧</span>
          <div>
            内容管理中心<small>本地开发工作空间</small>
          </div>
          <ChevronRight size={14} />
        </div>
        <div className="nav-label">工作空间</div>
        <nav>
          {available.map(([key, title, Icon]) => (
            <button
              className={key === currentPage ? "active" : ""}
              onClick={() => setPage(key)}
              key={key}
            >
              <Icon size={18} />
              {title}
              {key === "review" && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span className="online-dot" />
          本地环境 · 数据独立存储<small>JUGUANG CONSOLE / V0.1</small>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <div className="breadcrumb">
            工作空间 <ChevronRight size={13} /> <strong>{current?.[1]}</strong>
          </div>
          <div className="top-right">
            <span className="local-badge">LOCAL</span>
            <span className="avatar">
              {user.username.slice(0, 1).toUpperCase()}
            </span>
            <span>{user.username}</span>
            <button
              className="icon-button"
              title="退出登录"
              onClick={() =>
                action(async () => {
                  await api("/session", { method: "DELETE" });
                  await authClient.set(null);
                  setUser(null);
                }, "已退出")
              }
            >
              <LogOut size={16} />
            </button>
          </div>
        </header>
        <div className="content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">CONTENT WORKSPACE</div>
              <h1>
                {currentPage === "overview"
                  ? "每一个好故事，都值得被看见。"
                  : current?.[1]}
              </h1>
              <p>
                {
                  (
                    {
                      overview: "从这里掌握内容进展，让创作与观众相遇。",
                      content: "管理短剧与漫剧，从第一集开始连接观众。",
                      media: "上传素材，关注每一次处理的进度。",
                      tasks: "配置签到和看剧奖励，审核通过后按计划开放。",
                      appPackages: "管理双端 RN 更新包，审核通过后分发给观众。",
                      accounts: "管理 App 用户资料与会员权益，点击积分余额查看流水。",
                      review: "让每一部作品在发布前完成审阅。",
                      community: "审核每集评论和弹幕，处理举报并标记精选。",
                      support: "倾听观众的声音，持续改善观看体验。",
                      audit: "每一次内容变更，都有迹可循。",
                      system: "明确角色分工，让团队有序协作。",
                      operations: "把值得被看见的作品，带到观众眼前。",
                    } as Row
                  )[currentPage]
                }
              </p>
            </div>
            <button className="button subtle" onClick={refresh}>
              <RefreshCw size={15} />
              刷新数据
            </button>
          </div>
          {currentPage === "overview" && (
            <Overview version={version} onNavigate={setPage} />
          )}
          {(currentPage === "content" || currentPage === "review") && (
            <ContentTable
              key={currentPage}
              version={version}
              review={currentPage === "review"}
              canWrite={permitted("catalog:write")}
              onOpen={setDrawer}
              onDelete={setDeletingContent}
              onCreate={() => setDrawer({ create: true })}
            />
          )}
          {currentPage === "media" && (
            <MediaPage
              version={version}
              canUpload={permitted("media:upload")}
              canManage={permitted("media:write")}
              canDelete={permitted("media:delete")}
              canVerify={permitted("moderation:review")}
              onDone={refresh}
              notify={notify}
            />
          )}
          {currentPage === "accounts" && (
            <Accounts version={version} onDone={refresh} notify={notify} />
          )}
          {currentPage === "tasks" && (
            <Tasks
              version={version}
              permissions={user.permissions}
              onDone={refresh}
              notify={notify}
            />
          )}
          {currentPage === "commerce" && (
            <Commerce
              version={version}
              permissions={user.permissions}
              onDone={refresh}
              notify={notify}
            />
          )}
          {currentPage === "appPackages" && (
            <AppPackages
              version={version}
              actorId={user.id}
              permissions={user.permissions}
              onDone={refresh}
              notify={notify}
            />
          )}
          {currentPage === "community" && (
            <Community version={version} refresh={refresh} notify={notify} />
          )}
          {currentPage === "support" && (
            <Support
              version={version}
              action={action}
              onResolved={() => {
                notify("处理结果已保存");
                refresh();
              }}
            />
          )}
          {currentPage === "audit" && (
            <DataTable
              endpoint="/audit-logs"
              version={version}
              columns={[
                ["created_at", "操作时间"],
                ["actor_id", "操作人"],
                ["action", "操作"],
                ["target_type", "对象类型"],
                ["target_id", "对象编号"],
                ["result", "结果"],
              ]}
            />
          )}
          {currentPage === "system" && (
            <Governance
              api={api}
              post={post}
              version={version}
              notify={notify}
              onDone={refresh}
              actorId={user.id}
            />
          )}
          {currentPage === "operations" && (
            <Operations
              api={api}
              post={post}
              version={version}
              notify={notify}
              onDone={refresh}
            />
          )}
          <footer>
            剧光内容管理中心 <span>让好故事持续发生</span>
          </footer>
        </div>
      </main>
      {drawer && (
        <ContentDrawer
          data={drawer}
          user={user}
          onClose={() => setDrawer(null)}
          onDone={() => {
            refresh();
          }}
          notify={notify}
        />
      )}
      {deletingContent && (
        <ContentDeleteDialog
          item={deletingContent}
          onClose={() => setDeletingContent(null)}
          onDeleted={() => {
            refresh();
            if (drawer?.id === deletingContent.id) setDrawer(null);
          }}
          notify={notify}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <AlertCircle size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}
function Login({ onLogin }: { onLogin: (u: Row) => void }) {
  const [username, setUsername] = useState("operator"),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const u = await post("/session", { username, password });
      await authClient.set(u);
      onLogin(u.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-screen">
      <div className="login-art">
        <div className="brand">
          <span className="brand-mark">
            <Play size={19} fill="currentColor" />
          </span>
          <b>
            剧光<span>STUDIO</span>
          </b>
        </div>
        <div className="art-orbit orbit-one" />
        <div className="art-orbit orbit-two" />
        <div className="login-copy">
          <span>CREATE. CURATE. CONNECT.</span>
          <h1>
            好故事，
            <br />
            从这里发光。
          </h1>
          <p>让灵感成为内容，让内容遇见观众。</p>
        </div>
        <small>JUGUANG CONTENT WORKSPACE</small>
      </div>
      <div className="login-form">
        <div className="eyebrow">欢迎回来</div>
        <h2>登录内容管理中心</h2>
        <p>使用团队账号进入你的工作空间</p>
        <form onSubmit={submit}>
          <label>
            账号
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              list="team-accounts"
              autoComplete="username"
              required
            />
            <datalist id="team-accounts">
              <option value="operator" />
              <option value="editor" />
              <option value="reviewer" />
            </datalist>
          </label>
          <label>
            密码
            <input
              type="password"
              required
              value={password}
              autoComplete="current-password"
              onChange={(e) => setPassword(e.target.value)}
              placeholder="输入本地生成的独立密码"
            />
          </label>
          {error && <div className="error-box">{error}</div>}
          <button className="button primary full" disabled={busy}>
            {busy ? (
              <Loader2 className="spin" size={17} />
            ) : (
              <>
                进入工作空间
                <ArrowUpRight size={17} />
              </>
            )}
          </button>
        </form>
        <div className="local-note">
          <span className="online-dot" />
          本地开发环境
          <p>
            账号密码保存在项目的 .local/development.json
            文件中。生产登录将在正式部署前接入强认证。
          </p>
        </div>
      </div>
    </div>
  );
}
function useData(endpoint: string, version: number) {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    api(endpoint)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [endpoint, version]);
  return { data, error };
}
function ErrorOrEmpty({ error, empty }: { error: string; empty?: boolean }) {
  return error ? (
    <div className="empty error-box">
      <AlertCircle size={22} />
      {error}
    </div>
  ) : empty ? (
    <div className="empty">
      <Film size={30} />
      <h4>这里还没有内容</h4>
      <p>完成上传与发布后，内容会出现在这里。</p>
    </div>
  ) : (
    <div className="empty">
      <Loader2 className="spin" />
      正在获取数据
    </div>
  );
}
function Overview({
  version,
  onNavigate,
}: {
  version: number;
  onNavigate: (x: string) => void;
}) {
  const { data, error } = useData("/metrics", version),
    { data: dramas } = useData("/dramas", version);
  const metrics = [
    ["已上线作品", "publishedDramas", Film, "部"],
    ["播放会话", "playSessions", Eye, "次"],
    ["注册观众", "users", Users, "人"],
    ["累计追剧", "favorites", Heart, "次"],
  ] as const;
  return (
    <>
      <div className="metric-grid">
        {metrics.map(([title, key, Icon, unit], i) => (
          <section className="metric" key={key}>
            <div>
              <span>{title}</span>
              <Icon size={18} />
            </div>
            <h2>
              {data ? data[key] : "—"}
              <small>{unit}</small>
            </h2>
            <p>
              <span className={"metric-dot dot-" + i} />
              来自当前数据库的实时累计
            </p>
          </section>
        ))}
      </div>
      {data?.quality && (
        <p style={{ marginTop: -9, marginBottom: 22, fontSize: 10 }}>
          最近 24 小时播放质量 · {data.quality.samples} 个首帧样本 ·
          平均资源首帧 {data.quality.averageFirstFrameMs ?? "—"} ms ·{" "}
          {data.quality.playErrors} 次播放错误
        </p>
      )}
      {error && <div className="error-box">{error}</div>}
      <div className="overview-grid">
        <section className="feature-banner">
          <span className="banner-label">
            <Sparkles size={15} />
            内容运营
          </span>
          <h2>
            把灵感，
            <br />
            变成下一部好作品。
          </h2>
          <p>
            管理每一次更新，照顾每一份期待。
            <br />
            从内容库开始，为观众带来新的故事。
          </p>
          <button className="button dark" onClick={() => onNavigate("content")}>
            进入内容库
            <ArrowUpRight size={16} />
          </button>
          <div className="banner-sculpture">
            <div />
            <div />
            <div />
          </div>
        </section>
        <section className="panel checklist">
          <div className="section-title">
            <h3>待办事项</h3>
            <span className="micro">实时</span>
          </div>
          {[
            ["待审核作品", "pendingReviews", "review", "等待独立审核"],
            ["失败转码任务", "failedTasks", "media", "检查素材与任务日志"],
            ["待处理举报", "openReports", "support", "及时响应观众反馈"],
          ].map(([title, key, page, sub]) => (
            <button className="todo" key={key} onClick={() => onNavigate(page)}>
              <span className="todo-icon">
                {key === "failedTasks" ? (
                  <UploadCloud size={19} />
                ) : key === "openReports" ? (
                  <MessageSquare size={19} />
                ) : (
                  <ShieldCheck size={19} />
                )}
              </span>
              <div>
                <b>{title}</b>
                <small>{sub}</small>
              </div>
              <strong>{data?.[key] ?? "—"}</strong>
              <ChevronRight size={16} />
            </button>
          ))}
        </section>
      </div>
      <section className="panel">
        <div className="section-title">
          <div>
            <h3>最近的作品</h3>
            <p>关注创作进展，让每个故事准备就绪。</p>
          </div>
          <button className="text-button" onClick={() => onNavigate("content")}>
            查看全部 <ArrowUpRight size={15} />
          </button>
        </div>
        {dramas ? (
          <div className="recent-grid">
            {dramas.slice(0, 3).map((d: Row, i: number) => (
              <button
                key={d.id}
                className="recent-card"
                onClick={() => onNavigate("content")}
              >
                <div className={"cover-art cover-" + i}>
                  <span>JUGUANG ORIGINAL</span>
                  <Film size={38} />
                  <b>{d.title}</b>
                </div>
                <div>
                  <h4>{d.title}</h4>
                  <p>
                    {d.episodeCount} 集 ·{" "}
                    {d.contentType === "AI_ANIMATION" ? "动画漫剧" : "多元短剧"}
                  </p>
                  <Badge value={d.status} />
                </div>
              </button>
            ))}
            {dramas.length === 0 && <ErrorOrEmpty error="" empty />}
          </div>
        ) : (
          <ErrorOrEmpty error="" />
        )}
      </section>
    </>
  );
}
function ContentTable({
  version,
  review,
  canWrite,
  onOpen,
  onCreate,
  onDelete,
}: {
  version: number;
  review: boolean;
  canWrite: boolean;
  onOpen: (r: Row) => void;
  onDelete: (r: Row) => void;
  onCreate: () => void;
}) {
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("ALL");
  const paging = useAdminPage<Row>("/dramas", version, {
    q: search.trim(),
    status: filter === "ALL" ? undefined : filter,
    reviewStatus: review ? "SUBMITTED" : undefined,
  });
  const { data, error, total } = paging;
  const rows = data ?? [];
  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h3>
            {review ? "待审内容" : "全部作品"}{" "}
            <span className="count">{total}</span>
          </h3>
          <p>
            {review
              ? "审核基于不可变修订，不能审核自己创建的内容。"
              : "每部作品的内容、剧集与发布状态。"}
          </p>
        </div>
        {canWrite && (
          <button className="button primary" onClick={onCreate}>
            <Plus size={16} />
            创建作品
          </button>
        )}
      </div>
      <div className="table-toolbar">
        <div className="search-box">
          <Search size={17} />
          <input
            placeholder="搜索作品名称"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="ALL">全部发布状态</option>
          <option value="PUBLISHED">已上线</option>
          <option value="DRAFT">草稿</option>
          <option value="SCHEDULED">待上线</option>
          <option value="ARCHIVED">已归档</option>
          <option value="OFFLINE">已下架</option>
        </select>
        <span className="micro">共 {total} 部作品</span>
      </div>
      {data ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>作品</th>
                <th>集数</th>
                <th>修订审核</th>
                <th>发布状态</th>
                <th>内容版本</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d: Row, i: number) => (
                <tr key={d.id} data-testid={"content-" + d.id}>
                  <td>
                    <div className="title-cell">
                      <div className={"mini-cover cover-" + (i % 3)}>
                        <Play size={15} fill="currentColor" />
                      </div>
                      <div>
                        <b>{d.title}</b>
                        <small>
                          作品 {d.id} ·{" "}
                          {d.contentType === "AI_ANIMATION"
                            ? "动画漫剧"
                            : "多元短剧"}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>{d.episodeCount} 集</td>
                  <td>
                    <Badge value={d.reviewStatus} />
                  </td>
                  <td>
                    <Badge value={d.status} />
                  </td>
                  <td className="mono">
                    V{d.version} / R{d.revisionId}
                  </td>
                  <td>
                    <div className="asset-actions">
                      <button className="text-button" onClick={() => onOpen(d)}>
                        管理
                        <ChevronRight size={14} />
                      </button>
                      {canWrite && !review && d.status !== "PUBLISHED" && (
                        <button
                          className="text-button danger"
                          onClick={() => onDelete(d)}
                        >
                          <Trash2 size={14} />
                          删除
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <ErrorOrEmpty error="" empty />}
        </div>
      ) : (
        <ErrorOrEmpty error={error} />
      )}
      <Pagination paging={paging} label={review ? "审核中心" : "内容库"} />
    </section>
  );
}
function ContentDrawer({
  data: initialData,
  user,
  onClose,
  onDone,
  notify,
}: {
  data: Row;
  user: Row;
  onClose: () => void;
  onDone: () => void;
  notify: (s: string) => void;
}) {
  const [data, setData] = useState(initialData);
  const [editingEpisode, setEditingEpisode] = useState<string | null>(null);
  const [assetsLoaded, setAssetsLoaded] = useState(false);
  const [rev, setRev] = useState<Row | null>(null),
    [busy, setBusy] = useState(false),
    [assets, setAssets] = useState<Row[]>([]),
    [episodeNo, setEpisodeNo] = useState(1),
    [episodeTitle, setEpisodeTitle] = useState(""),
    [episodeFree, setEpisodeFree] = useState<boolean | null>(null),
    [episodeCost, setEpisodeCost] = useState(10),
    [assetId, setAssetId] = useState(""),
    [previewAsset, setPreviewAsset] = useState<string | null>(null);
  const [form, setForm] = useState<Row>({
    title: "",
    description: "",
    contentType: "AI_ANIMATION",
    categoryId: "",
    coverAssetId: "",
    licenseAssetId: "",
    licenseStart: new Date().toISOString().slice(0, 10),
    licenseEnd: "2027-12-31",
    aiStatus: "DECLARED",
    aiDisclosureText: "本内容可能由人工智能生成或合成",
    serialStatus: "ONGOING",
  });
  const episodesPage = useLocalPage<Row>(rev?.episodes ?? [], rev?.id ?? "new");
  const [categories, setCategories] = useState<Row[]>([]);
  useEffect(() => {
    fetch("/api/v1/categories")
      .then((r) => r.json())
      .then((r) => setCategories(r.data))
      .catch(() => {});
  }, []);
  const can = (p: string) => user.permissions.includes(p);
  const load = useCallback(async () => {
    setAssetsLoaded(false);
    if (!data.create) {
      const r = await api("/revisions/" + data.revisionId);
      setRev(r);
      setEpisodeNo(Math.max(0, ...r.episodes.map((e: Row) => e.episodeNo)) + 1);
      setEditingEpisode(null);
      setEpisodeFree(null);
      setEpisodeCost(10);
      setEpisodeTitle("");
      setAssetId("");
      setForm({
        title: r.title,
        description: r.description,
        contentType: r.content_type,
        categoryId: JSON.parse(r.category_ids || "[]")[0]?.toString() ?? "",
        coverAssetId: r.cover_asset_id ?? "",
        licenseAssetId: r.license_asset_id ?? "",
        licenseStart: r.license_start.slice(0, 10),
        licenseEnd: r.license_end.slice(0, 10),
        aiStatus: r.ai_status,
        aiDisclosureText: r.ai_disclosure_text,
        serialStatus: r.serial_status,
      });
    }
    if (can("media:read")) setAssets(await adminOptions("/media-assets"));
    setAssetsLoaded(true);
  }, [data]);
  useEffect(() => {
    load().catch((e) => notify(e.message));
  }, [load]);
  async function execute(
    fn: () => Promise<any>,
    message: string,
    close = false,
    reload = true,
  ) {
    setBusy(true);
    try {
      await fn();
      notify(message);
      onDone();
      if (close) onClose();
      else if (reload) await load();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function content() {
    return {
      ...form,
      categoryIds: form.categoryId ? [form.categoryId] : [],
      coverAssetId: form.coverAssetId || null,
      licenseAssetId: form.licenseAssetId || null,
      licenseStart: new Date(form.licenseStart).toISOString(),
      licenseEnd: new Date(form.licenseEnd).toISOString(),
    };
  }
  const editable =
    data.create ||
    (rev?.review_status === "DRAFT" &&
      String(rev.created_by) === String(user.id));
  const submissionIssues: string[] = [];
  if (rev && assetsLoaded) {
    for (const [field, kind, label] of [
      ["cover_asset_id", "COVER", "封面"],
      ["license_asset_id", "LICENSE", "版权材料"],
    ]) {
      if (!rev[field])
        submissionIssues.push(`尚未保存${label}，请补充后保存草稿。`);
      else if (
        !assets.some(
          (a) =>
            a.id === String(rev[field]) &&
            a.kind === kind &&
            a.status === "READY",
        )
      )
        submissionIssues.push(`${label}不可用，请在“素材与任务”检查处理状态。`);
    }
    if (!rev.episodes.length) submissionIssues.push("请先添加至少一集。");
    rev.episodes.forEach((episode: Row, index: number) => {
      if (episode.episodeNo !== index + 1)
        submissionIssues.push(
          `集序不连续：第 ${index + 1} 个位置应为第 ${index + 1} 集，请编辑集序。`,
        );
      if (
        !assets.some(
          (a) =>
            a.id === String(episode.assetId) &&
            a.kind === "VIDEO" &&
            a.status === "READY",
        )
      )
        submissionIssues.push(
          `第 ${episode.episodeNo} 集的视频素材 #${episode.assetId} 尚未就绪。`,
        );
      if (
        rev.ai_status !== "NON_AI" &&
        episode.aiVerified !== true &&
        episode.aiVerified !== 1
      )
        submissionIssues.push(
          `第 ${episode.episodeNo} 集的视频素材 #${episode.assetId} 尚未完成 AI 标识复核。请 reviewer 在“素材与任务”中登记复核证据，完成后点击“重新检查”。`,
        );
    });
  }
  const field = (key: string, title: string, type = "text") => (
    <label key={key}>
      {title}
      <input
        disabled={!editable}
        required
        value={form[key]}
        type={type}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </label>
  );
  const choose = (key: string, title: string, options: [string, string][]) => (
    <label>
      {title}
      <select
        value={form[key]}
        disabled={!editable}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      >
        <option value="">请选择</option>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="drawer">
        <header>
          <div>
            <span className="eyebrow">CONTENT DETAIL</span>
            <h2>{data.create ? "创建作品" : form.title}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="关闭">
            <X />
          </button>
        </header>
        <div className="drawer-body">
          {previewAsset && (
            <Suspense fallback={<div className="notice">加载预览…</div>}>
              <HlsPreview
                assetId={previewAsset}
                onClose={() => setPreviewAsset(null)}
              />
            </Suspense>
          )}
          <div className="notice">
            <ShieldCheck size={17} />
            编辑、审核与发布由不同角色完成；上线内容使用审核通过的修订。
          </div>
          {rev && !editable && can("catalog:write") && (
            <div className="notice">
              {rev.review_status === "DRAFT"
                ? "当前草稿由其他编辑创建，请由创建者维护。"
                : "当前版本已提交或完成审核。点击底部“创建新修订”，即可在保留原剧集的基础上编辑或追加剧集；修改后需重新审核发布。"}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              execute(
                () =>
                  data.create
                    ? post("/dramas", content()).then((created) => {
                        setRev(null);
                        setData({ ...created, create: false, status: "DRAFT" });
                      })
                    : api("/revisions/" + data.revisionId, {
                        method: "PATCH",
                        body: JSON.stringify({
                          expectedVersion: rev?.version,
                          content: content(),
                        }),
                      }),
                data.create ? "作品草稿已创建，请继续添加剧集" : "草稿已保存",
                false,
                !data.create,
              );
            }}
          >
            <div className="form-grid">
              {field("title", "作品名称")}
              {choose("contentType", "内容类型", [
                ["AI_ANIMATION", "动画漫剧"],
                ["AI_LIVE_ACTION", "AI 真人风格"],
                ["HYBRID", "混合制作"],
              ])}
              {choose(
                "categoryId",
                "作品分类",
                categories.map((c) => [c.id, c.name]),
              )}
              <label className="span-two">
                作品简介
                <textarea
                  disabled={!editable}
                  required
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                />
              </label>
              {choose(
                "coverAssetId",
                "封面素材",
                assets
                  .filter((a) => a.kind === "COVER" && a.status === "READY")
                  .map((a) => [a.id, (a.name || "封面") + " #" + a.id]),
              )}
              {choose(
                "licenseAssetId",
                "版权材料",
                assets
                  .filter((a) => a.kind === "LICENSE" && a.status === "READY")
                  .map((a) => [a.id, (a.name || "授权材料") + " #" + a.id]),
              )}
              {field("licenseStart", "授权开始", "date")}
              {field("licenseEnd", "授权结束", "date")}
              {choose("aiStatus", "AI 标识状态", [
                ["CONFIRMED", "已确认 AI 内容"],
                ["DECLARED", "声明为 AI 内容"],
                ["SUSPECTED", "疑似 AI 内容"],
                ["NON_AI", "非 AI 内容"],
              ])}
              {choose("serialStatus", "更新状态", [
                ["ONGOING", "连载中"],
                ["COMPLETED", "已完结"],
              ])}
              {field("aiDisclosureText", "展示提示")}
            </div>
            {editable && can("catalog:write") && (
              <button className="button primary" disabled={busy}>
                保存{data.create ? "并创建草稿" : "草稿"}
              </button>
            )}
          </form>
          {rev && (
            <>
              <div className="section-title top-space">
                <h3>
                  剧集 <span className="count">{rev.episodes.length}</span>
                </h3>
                <Badge value={rev.review_status} />
              </div>
              {episodesPage.data.map((e: Row) => (
                <div key={e.id} className="episode-row">
                  <span className="episode-number">
                    {String(e.episodeNo).padStart(2, "0")}
                  </span>
                  <div>
                    <b>{e.title}</b>
                    <small>
                      素材 #{e.assetId} · {(e.durationMs / 1000).toFixed(0)} 秒
                      · {e.isFree ? "免费" : `${e.creditCost} 积分 / 会员免费`}
                    </small>
                  </div>
                  <Badge value={e.status} />
                  {editable && can("catalog:write") && (
                    <>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => {
                          setEditingEpisode(e.id);
                          setEpisodeNo(e.episodeNo);
                          setEpisodeTitle(e.title);
                          setAssetId(e.assetId);
                          setEpisodeFree(e.isFree);
                          setEpisodeCost(e.creditCost || 10);
                        }}
                      >
                        编辑
                      </button>
                      <button
                        className="text-button danger"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              `确认从当前草稿删除第 ${e.episodeNo} 集？素材文件会保留。`,
                            )
                          )
                            execute(
                              () =>
                                api(`/revisions/${rev.id}/episodes/${e.id}`, {
                                  method: "DELETE",
                                  body: JSON.stringify({
                                    expectedVersion: rev.version,
                                  }),
                                }),
                              "剧集已删除，请确保提交审核前集序连续",
                            );
                        }}
                      >
                        删除
                      </button>
                    </>
                  )}
                  <button
                    className="text-button"
                    onClick={() => setPreviewAsset(e.assetId)}
                  >
                    预览
                  </button>
                </div>
              ))}
              <Pagination paging={episodesPage} label="剧集列表" />
              {editable && can("catalog:write") && (
                <div className="add-episode">
                  <h4>{editingEpisode ? "编辑剧集" : "添加剧集"}</h4>
                  <div className="form-grid">
                    <label>
                      集序
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={episodeNo}
                        onChange={(e) => setEpisodeNo(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      剧集名称
                      <input
                        maxLength={100}
                        value={episodeTitle}
                        onChange={(e) => setEpisodeTitle(e.target.value)}
                      />
                    </label>
                    <label>
                      观看方式
                      <select
                        value={String(episodeFree ?? episodeNo === 1)}
                        onChange={(e) =>
                          setEpisodeFree(e.target.value === "true")
                        }
                      >
                        <option value="true">免费</option>
                        <option value="false">积分解锁 / 会员免费</option>
                      </select>
                    </label>
                    {!(episodeFree ?? episodeNo === 1) && (
                      <label>
                        解锁积分
                        <input
                          type="number"
                          min="1"
                          max="1000000"
                          step="1"
                          value={episodeCost}
                          onChange={(e) =>
                            setEpisodeCost(Number(e.target.value))
                          }
                        />
                      </label>
                    )}
                    <label className="span-two">
                      视频素材
                      <select
                        value={assetId}
                        onChange={(e) => setAssetId(e.target.value)}
                      >
                        <option value="">选择已完成转码的视频</option>
                        {assets
                          .filter(
                            (a) => a.kind === "VIDEO" && a.status === "READY",
                          )
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name || "视频"} #{a.id} ·{" "}
                              {(a.durationMs / 1000).toFixed(0)} 秒
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>
                  <button
                    disabled={
                      busy ||
                      !assetId ||
                      !episodeTitle.trim() ||
                      !Number.isInteger(episodeNo) ||
                      episodeNo < 1
                    }
                    className="button subtle"
                    onClick={() =>
                      execute(
                        () =>
                          editingEpisode
                            ? api(
                                `/revisions/${rev.id}/episodes/${editingEpisode}`,
                                {
                                  method: "PATCH",
                                  body: JSON.stringify({
                                    expectedVersion: rev.version,
                                    episodeNo,
                                    isFree: episodeFree ?? episodeNo === 1,
                                    creditCost: episodeCost,
                                    title: episodeTitle,
                                    assetId,
                                  }),
                                },
                              )
                            : post("/revisions/" + rev.id + "/episodes", {
                                episodeNo,
                                isFree: episodeFree ?? episodeNo === 1,
                                creditCost: episodeCost,
                                title: episodeTitle,
                                assetId,
                              }),
                        editingEpisode ? "剧集已保存" : "剧集已添加",
                      )
                    }
                  >
                    <Plus size={15} />
                    {editingEpisode ? "保存剧集" : "添加剧集"}
                  </button>
                  {editingEpisode && (
                    <button
                      className="button subtle"
                      disabled={busy}
                      onClick={() => {
                        setEditingEpisode(null);
                        setEpisodeFree(null);
                        setEpisodeCost(10);
                        setEpisodeTitle("");
                        setAssetId("");
                        setEpisodeNo(
                          Math.max(
                            0,
                            ...rev.episodes.map((e: Row) => e.episodeNo),
                          ) + 1,
                        );
                      }}
                    >
                      取消编辑
                    </button>
                  )}
                  <p>
                    仅可编辑自己的草稿。集序需保持连续；没有可选视频时，请先到“素材与任务”上传并等待转码完成。
                  </p>
                </div>
              )}
              {editable && can("catalog:write") && (
                <div
                  className="submission-check"
                  role="region"
                  aria-label="提交审核前检查"
                >
                  <h4>提交审核前检查</h4>
                  <p>按已保存草稿检查；修改作品资料后请先保存草稿。</p>
                  {!assetsLoaded ? (
                    <p>正在检查素材状态…</p>
                  ) : submissionIssues.length ? (
                    <ul>
                      {submissionIssues.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>检查通过，可以提交审核。</p>
                  )}
                  <button
                    className="button subtle"
                    disabled={busy}
                    title="重新载入已保存草稿并检查审核条件"
                    onClick={() => load().catch((e) => notify(e.message))}
                  >
                    重新检查
                  </button>
                </div>
              )}
              <div className="drawer-actions">
                {can("catalog:write") &&
                  editable &&
                  rev.review_status === "DRAFT" && (
                    <button
                      disabled={
                        busy || !assetsLoaded || submissionIssues.length > 0
                      }
                      className="button primary"
                      onClick={() =>
                        execute(
                          () =>
                            post("/revisions/" + rev.id + "/submit", {
                              expectedVersion: rev.version,
                            }),
                          "已提交审核",
                          true,
                        )
                      }
                    >
                      提交审核
                      <ArrowUpRight size={15} />
                    </button>
                  )}
                {can("moderation:review") &&
                  rev.review_status === "SUBMITTED" && (
                    <>
                      <button
                        disabled={busy}
                        className="button primary"
                        onClick={() => {
                          const comment = prompt("填写通过意见");
                          if (comment)
                            execute(
                              () =>
                                post("/revisions/" + rev.id + "/review", {
                                  expectedVersion: rev.version,
                                  decision: "APPROVE",
                                  comment,
                                }),
                              "审核已通过",
                              true,
                            );
                        }}
                      >
                        审核通过
                      </button>
                      <button
                        disabled={busy}
                        className="button subtle"
                        onClick={() => {
                          const comment = prompt("填写驳回原因");
                          if (comment)
                            execute(
                              () =>
                                post("/revisions/" + rev.id + "/review", {
                                  expectedVersion: rev.version,
                                  decision: "REJECT",
                                  comment,
                                }),
                              "已驳回",
                              true,
                            );
                        }}
                      >
                        驳回
                      </button>
                    </>
                  )}
                {can("catalog:publish") && rev.review_status === "APPROVED" && (
                  <button
                    className="button primary"
                    disabled={busy}
                    onClick={() => {
                      if (confirm("确认将这个审核版本发布给观众？"))
                        execute(
                          () =>
                            post("/dramas/" + data.id + "/publish", {
                              revisionId: rev.id,
                              expectedVersion: data.version,
                              publishAt: null,
                            }),
                          "作品已发布",
                          true,
                        );
                    }}
                  >
                    发布作品
                    <Play size={15} />
                  </button>
                )}
                {can("catalog:offline") && data.status === "PUBLISHED" && (
                  <button
                    className="button danger"
                    disabled={busy}
                    onClick={() => {
                      const reason =
                        prompt("填写下架原因，下架后立即阻止媒体访问");
                      if (reason)
                        execute(
                          () =>
                            post("/dramas/" + data.id + "/offline", {
                              expectedVersion: data.version,
                              reason,
                            }),
                          "作品已下架",
                          true,
                        );
                    }}
                  >
                    下架作品
                  </button>
                )}
                {can("catalog:write") && rev.review_status !== "DRAFT" && (
                  <button
                    className="button subtle"
                    onClick={() =>
                      execute(
                        () =>
                          post("/dramas/" + data.id + "/revisions").then(
                            (created) => {
                              setRev(null);
                              setData({ ...data, revisionId: created.id });
                            },
                          ),
                        "新修订草稿已创建",
                        false,
                        false,
                      )
                    }
                  >
                    创建新修订
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
async function digest(data: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
function MediaPage({
  version,
  canUpload,
  canManage,
  canDelete,
  canVerify,
  onDone,
  notify,
}: {
  version: number;
  canUpload: boolean;
  canManage: boolean;
  canDelete: boolean;
  canVerify: boolean;
  onDone: () => void;
  notify: (s: string) => void;
}) {
  const [preview, setPreview] = useState<Row | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [assetError, setAssetError] = useState("");
  const [purpose, setPurpose] = useState("VIDEO"),
    [progress, setProgress] = useState<number | null>(null),
    [tick, setTick] = useState(0);
  const assetsPage = useAdminPage<Row>("/media-assets", version + tick),
    tasksPage = useAdminPage<Row>("/media-tasks", version + tick);
  const { data: assets, error } = assetsPage,
    { data: tasks } = tasksPage;
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 5000);
    return () => clearInterval(t);
  }, []);
  async function upload(file: File) {
    if (file.size > 2147483648) {
      notify("文件不可超过 2GB");
      return;
    }
    setProgress(0);
    try {
      const hasher = sha256.create();
      for (let offset = 0; offset < file.size; offset += 4194304) {
        hasher.update(
          new Uint8Array(
            await file.slice(offset, offset + 4194304).arrayBuffer(),
          ),
        );
        setProgress(
          Math.floor(Math.min(20, ((offset + 4194304) / file.size) * 20)),
        );
      }
      const hash = bytesToHex(hasher.digest());
      const u = await post("/uploads", {
        filename: file.name,
        sizeBytes: file.size,
        sha256: hash,
        purpose,
      });
      for (let i = 0; i < u.totalParts; i++) {
        const part = await file
          .slice(i * u.chunkBytes, Math.min(file.size, (i + 1) * u.chunkBytes))
          .arrayBuffer();
        await api("/uploads/" + u.uploadId + "/parts/" + (i + 1), {
          method: "PUT",
          headers: {
            "Content-Type": "application/octet-stream",
            "X-Part-SHA256": await digest(part),
          },
          body: part,
          signal: AbortSignal.timeout(120000),
        });
        setProgress(20 + Math.round(((i + 1) / u.totalParts) * 80));
      }
      await post("/uploads/" + u.uploadId + "/complete");
      notify("文件已接收，视频将在后台转码");
      onDone();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setProgress(null);
    }
  }
  return (
    <>
      {preview && (
        <AssetPreview asset={preview as any} onClose={() => setPreview(null)} />
      )}
      {deleting && (
        <AssetDeleteDialog
          asset={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={onDone}
          notify={notify}
        />
      )}
      {editing && (
        <div className="preview-overlay">
          <form
            className="preview-player asset-editor"
            role="dialog"
            aria-label="修改素材"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              setAssetError("");
              try {
                await api(`/media-assets/${editing.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    name,
                    expectedVersion: editing.version,
                  }),
                });
                setEditing(null);
                notify("素材名称已保存");
                onDone();
              } catch (e) {
                setAssetError((e as Error).message);
              } finally {
                setSaving(false);
              }
            }}
          >
            <h3>修改素材</h3>
            <p>原文件：{editing.originalFilename}</p>
            <label>
              素材名称
              <input
                required
                maxLength={255}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {assetError && <p role="alert">{assetError}</p>}
            <div className="package-form-footer">
              <button
                type="button"
                className="button subtle"
                disabled={saving}
                onClick={() => {
                  setEditing(null);
                  setAssetError("");
                }}
              >
                取消
              </button>
              <button
                className="button primary"
                disabled={saving || !name.trim()}
              >
                保存名称
              </button>
            </div>
          </form>
        </div>
      )}
      {canUpload && (
        <section className="panel upload-panel">
          <div className="upload-icon">
            <UploadCloud size={30} />
          </div>
          <h3>把新故事带到这里</h3>
          <p>视频、封面与版权材料分别上传，文件接收后自动校验。</p>
          <div className="upload-controls">
            <select
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            >
              <option value="VIDEO">视频素材</option>
              <option value="COVER">封面 PNG / JPEG</option>
              <option value="AD_IMAGE">广告图 GIF / PNG / JPEG</option>
              <option value="LICENSE">版权证明</option>
            </select>
            <label className="button primary">
              {progress !== null ? "上传中 " + progress + "%" : "选择文件上传"}
              <input
                hidden
                type="file"
                disabled={progress !== null}
                accept={
                  purpose === "VIDEO"
                    ? "video/*"
                    : purpose === "COVER"
                      ? "image/png,image/jpeg"
                      : purpose === "AD_IMAGE"
                        ? "image/gif,image/png,image/jpeg"
                        : ".pdf,.txt,.png,.jpg"
                }
                onChange={(e) => {
                  if (e.target.files?.[0]) upload(e.target.files[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          {progress !== null && <progress value={progress} max={100} />}
        </section>
      )}
      <section className="panel">
        <div className="section-title">
          <h3>素材库</h3>
          <span className="micro">每 5 秒自动刷新</span>
        </div>
        {assetError && !editing && (
          <div className="notice" role="alert">
            {assetError}
          </div>
        )}
        {assets ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>素材</th>
                  <th>类型</th>
                  <th>状态</th>
                  <th>体积</th>
                  <th>时长</th>
                  <th>关联</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {assets.map((a: Row) => (
                  <tr key={a.id}>
                    <td>
                      <div className="asset-cell">
                        {a.mimeType?.startsWith("image/") &&
                          a.status === "READY" && <AssetThumbnail id={a.id} />}
                        <div>
                          <b>{a.name || `素材 #${a.id}`}</b>
                          <small>
                            #{a.id} · {a.originalFilename}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>
                      {a.kind}
                      {canVerify &&
                        a.kind === "VIDEO" &&
                        a.status === "READY" && (
                          <button
                            className="text-button"
                            style={{ marginLeft: 12 }}
                            onClick={async () => {
                              const evidence = prompt(
                                "请填写对转码成品显式提示及文件元数据标识的复核证据（至少 10 字）",
                              );
                              if (evidence)
                                try {
                                  await post(
                                    "/media-assets/" + a.id + "/verify-ai",
                                    { evidence },
                                  );
                                  notify("标识复核已记录");
                                  onDone();
                                } catch (e) {
                                  notify((e as Error).message);
                                }
                            }}
                          >
                            {a.aiVerified ? "已核验" : "核验 AI 标识"}
                          </button>
                        )}
                    </td>
                    <td>
                      <Badge value={a.status} />
                    </td>
                    <td>{(a.sizeBytes / 1024 / 1024).toFixed(2)} MB</td>
                    <td>
                      {a.durationMs
                        ? (a.durationMs / 1000).toFixed(0) + " 秒"
                        : "—"}
                    </td>
                    <td>{a.referenceCount || 0} 处引用</td>
                    <td>
                      <div className="asset-actions">
                        <button
                          className="text-button"
                          disabled={a.status !== "READY"}
                          onClick={() => setPreview(a)}
                        >
                          预览
                        </button>
                        {canManage && (
                          <button
                            className="text-button"
                            disabled={saving}
                            onClick={() => {
                              setEditing(a);
                              setName(a.name);
                              setAssetError("");
                            }}
                          >
                            修改
                          </button>
                        )}
                        {canDelete && (
                          <button
                            className="text-button danger"
                            disabled={saving}
                            onClick={() => {
                              setAssetError("");
                              setDeleting(a);
                            }}
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ErrorOrEmpty error={error} />
        )}
        <Pagination paging={assetsPage} label="素材库" />
      </section>
      <section className="panel">
        <div className="section-title">
          <h3>处理任务</h3>
        </div>
        {tasks?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>任务</th>
                  <th>素材</th>
                  <th>状态</th>
                  <th>执行次数</th>
                  <th>提示</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t: Row) => (
                  <tr key={t.id}>
                    <td>#{t.id}</td>
                    <td>#{t.assetId}</td>
                    <td>
                      <Badge value={t.status} />
                    </td>
                    <td>{t.attempt}</td>
                    <td>{t.error || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ErrorOrEmpty error={tasksPage.error} empty={tasks !== null} />
        )}
        <Pagination paging={tasksPage} label="处理任务" />
      </section>
    </>
  );
}
function DataTable({
  endpoint,
  version,
  columns,
}: {
  endpoint: string;
  version: number;
  columns: [string, string][];
}) {
  const paging = useAdminPage<Row>(endpoint, version);
  const { data, error } = paging;
  return data ? (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map(([k, t]) => (
              <th key={k}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((x: Row) => (
            <tr key={x.id}>
              {columns.map(([k]) => (
                <td key={k}>{x[k] ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!data.length && <ErrorOrEmpty error="" empty />}
      <Pagination paging={paging} label="操作日志" />
    </div>
  ) : (
    <ErrorOrEmpty error={error} />
  );
}
function Support({
  version,
  action,
  onResolved,
}: {
  onResolved: () => void;
  version: number;
  action: (f: () => Promise<any>, s?: string) => void;
}) {
  const [kind, setKind] = useState("reports");
  const [status, setStatus] = useState("");
  const [editing, edit] = useState<Row | null>(null);
  const paging = useAdminPage<Row>(
    "/" + kind,
    version,
    kind === "feedback" ? { status } : {},
  );
  const { data, error } = paging;
  return (
    <section className="panel">
      <div className="section-title">
        <div className="tabs">
          {[
            ["reports", "内容举报"],
            ["feedback", "用户反馈"],
            ["deletion-requests", "注销申请"],
          ].map(([k, t]) => (
            <button
              key={k}
              className={kind === k ? "selected" : ""}
              onClick={() => setKind(k)}
            >
              {t}
            </button>
          ))}
        </div>
        {kind === "feedback" && (
          <select
            aria-label="反馈状态"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">全部状态</option>
            <option value="OPEN">待处理</option>
            <option value="RESOLVED">已处理</option>
          </select>
        )}
      </div>
      {editing && (
        <ResolveDialog
          item={editing}
          kind={kind}
          close={() => edit(null)}
          done={() => {
            edit(null);
            onResolved();
          }}
        />
      )}
      {data ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>编号</th>
                <th>内容 / 提交时间</th>
                <th>状态</th>
                <th>处理结果</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {data.map((x: Row) => (
                <tr key={x.id}>
                  <td>#{x.id}</td>
                  <td className="viewer-cell">
                    {kind === "feedback" && (
                      <small>
                        {topics[x.type] || x.type} ·{" "}
                        {Number(x.can_reply) ? "可回复" : "匿名"}
                      </small>
                    )}
                    {kind === "reports" && x.drama_id && (
                      <small>
                        作品 #{x.drama_id} · {x.reason}
                      </small>
                    )}
                    {x.description || x.reason || "注销申请"}
                    {x.created_at && (
                      <small>{new Date(x.created_at).toLocaleString()}</small>
                    )}
                  </td>
                  <td>
                    <Badge value={x.status} />
                  </td>
                  <td className="viewer-cell">
                    {kind === "feedback" && x.resolution && (
                      <small>
                        {x.user_reply ? "已回复用户" : "仅内部记录"}
                      </small>
                    )}
                    {x.resolution || "—"}
                  </td>
                  <td>
                    {!["RESOLVED", "COMPLETED"].includes(x.status) && (
                      <button
                        className="text-button"
                        onClick={() => {
                          if (kind === "deletion-requests") {
                            if (
                              confirm(
                                "确认清理该用户的个人资料、追剧与历史？此操作不能撤回。",
                              )
                            )
                              action(
                                () =>
                                  api("/" + kind + "/" + x.id, {
                                    method: "PATCH",
                                    body: "{}",
                                  }),
                                "注销处理完成",
                              );
                          } else {
                            edit(x);
                          }
                        }}
                      >
                        处理
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.length && <ErrorOrEmpty error="" empty />}
        </div>
      ) : (
        <ErrorOrEmpty error={error} />
      )}
      <Pagination
        paging={paging}
        label={
          (
            {
              reports: "内容举报",
              feedback: "用户反馈",
              "deletion-requests": "注销申请",
            } as Row
          )[kind]
        }
      />
    </section>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
