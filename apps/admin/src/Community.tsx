import { useState } from "react";
import { adminApi } from "./api";
import Pagination from "./Pagination";
import { useAdminPage } from "./usePagination";

type Item = {
  id: string;
  title: string;
  episodeNo: number;
  kind: string;
  spoiler: boolean;
  featured: boolean;
  name: string;
  body: string;
  positionMs: number | null;
  likes: number;
  flags: number;
  status: string;
  version: number;
  createdAt: string;
};
const stages = [
  ["PENDING", "待审核"],
  ["FLAGGED", "收到举报"],
  ["VISIBLE", "已发布"],
  ["HIDDEN", "已隐藏"],
];
function time(ms: number) {
  return (
    Math.floor(ms / 60000) +
    ":" +
    String(Math.floor(ms / 1000) % 60).padStart(2, "0")
  );
}
export default function Community({
  version,
  refresh,
  notify,
}: {
  version: number;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [status, filter] = useState("PENDING"),
    [kind, choose] = useState(""),
    [busy, lock] = useState(false);
  const paging = useAdminPage<Item>("/community", version, { status, kind });
  async function decide(item: Item, action: string) {
    if (busy) return;
    lock(true);
    try {
      await adminApi("/community/" + item.id, {
        method: "PATCH",
        body: JSON.stringify({ action, version: item.version }),
      });
      notify(
        (
          {
            APPROVE: "内容已发布",
            HIDE: "已隐藏，观众不可见",
            DISMISS: "举报已处理，保留原文",
            FEATURE: "已设为精选",
            UNFEATURE: "已取消精选",
          } as Record<string, string>
        )[action],
      );
      refresh();
    } catch (e) {
      notify((e as Error).message);
      refresh();
    } finally {
      lock(false);
    }
  }
  return (
    <section className="panel">
      <div className="section-title">
        <div className="tabs">
          {stages.map(([value, label]) => (
            <button
              key={value}
              className={status === value ? "selected" : ""}
              onClick={() => filter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          aria-label="互动类型"
          value={kind}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">全部互动</option>
          <option value="COMMENT">文字评论</option>
          <option value="DANMAKU">弹幕</option>
        </select>
      </div>
      {paging.error && (
        <p role="alert" className="error-box">
          {paging.error}
        </p>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>作品与位置</th>
              <th>内容</th>
              <th>作者及时间</th>
              <th>互动</th>
              <th>处理</th>
            </tr>
          </thead>
          <tbody>
            {paging.data?.map((item) => (
              <tr key={item.id}>
                <td className="viewer-cell">
                  {item.title}
                  <small>
                    第 {item.episodeNo} 集{" "}
                    {item.positionMs != null
                      ? " · " + time(item.positionMs)
                      : ""}
                  </small>
                </td>
                <td
                  className="viewer-cell"
                  style={{ minWidth: 210, whiteSpace: "pre-wrap" }}
                >
                  <small>
                    {item.kind === "DANMAKU" ? "弹幕" : "评论"}
                    {item.featured ? " · 精选" : ""}
                    {item.spoiler ? " · 含剧透" : ""} · #{item.id}
                  </small>
                  {item.body}
                </td>
                <td className="viewer-cell">
                  {item.name}
                  <small>{new Date(item.createdAt).toLocaleString()}</small>
                </td>
                <td>
                  {item.likes} 赞
                  {item.flags > 0 && (
                    <div style={{ color: "#C0334C" }}>{item.flags} 次举报</div>
                  )}
                </td>
                <td>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                    {item.status !== "VISIBLE" && (
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => decide(item, "APPROVE")}
                      >
                        {item.status === "PENDING" ? "通过发布" : "恢复发布"}
                      </button>
                    )}
                    {status === "FLAGGED" && (
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => decide(item, "DISMISS")}
                      >
                        保留原文
                      </button>
                    )}
                    {status === "VISIBLE" && item.kind === "COMMENT" && (
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() =>
                          decide(item, item.featured ? "UNFEATURE" : "FEATURE")
                        }
                      >
                        {item.featured ? "取消精选" : "设为精选"}
                      </button>
                    )}
                    {item.status !== "HIDDEN" && (
                      <button
                        className="text-button"
                        disabled={busy}
                        style={{ color: "#C0334C" }}
                        onClick={() => decide(item, "HIDE")}
                      >
                        {item.status === "PENDING" ? "不通过" : "隐藏"}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paging.data?.length === 0 && (
        <div className="empty">当前没有符合条件的互动</div>
      )}
      <Pagination paging={paging} label="互动审核" />
    </section>
  );
}
