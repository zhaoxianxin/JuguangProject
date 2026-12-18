import React, { useEffect, useState } from "react";
import { Hotwords } from "./ViewerTools";
import HomePopups from "./HomePopups";
import Pagination from "./Pagination";
import { useAdminPage, adminOptions } from "./usePagination";
type Props = {
  api: (p: string, o?: RequestInit) => Promise<any>;
  post: (p: string, b?: unknown) => Promise<any>;
  version: number;
  notify: (s: string) => void;
  onDone: () => void;
};
export default function Operations({
  api,
  post,
  version,
  notify,
  onDone,
}: Props) {
  const rowsPage = useAdminPage("/operation-slots", version);
  const rows = rowsPage.data ?? [];
  const [dramas, setDramas] = useState<any[]>([]),
    [title, setTitle] = useState(""),
    [dramaId, setDramaId] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    setError("");
    adminOptions("/dramas")
      .then((d) => {
        if (alive) {
          setDramas(d.filter((x: any) => x.status === "PUBLISHED"));
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [version]);
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await post("/operation-slots", {
        title,
        slotType: "FEATURED",
        dramaId,
        sortOrder: 0,
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 30 * 86400000).toISOString(),
        status: "PUBLISHED",
        expectedVersion: 0,
      });
      setTitle("");
      onDone();
      notify("精选推荐已生效");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <HomePopups
        api={api}
        post={post}
        version={version}
        notify={notify}
        onDone={onDone}
      />
      <section className="panel">
        <div className="section-title">
          <div>
            <h3>首页精选</h3>
            <p>生效中的推荐作品会展示在 App 首页，已下架作品自动过滤。</p>
          </div>
        </div>
        <form className="form-grid" onSubmit={create}>
          <label>
            推荐标题
            <input
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            已上线作品
            <select
              required
              value={dramaId}
              onChange={(e) => setDramaId(e.target.value)}
            >
              <option value="">选择作品</option>
              {dramas.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </label>
          <div>
            <button className="button primary" disabled={busy}>
              发布 30 天精选
            </button>
          </div>
        </form>
        {error && <div className="error-box">{error}</div>}
      </section>
      <section className="panel">
        <h3>运营位</h3>
        <table style={{ marginTop: 20 }}>
          <thead>
            <tr>
              <th>标题</th>
              <th>作品编号</th>
              <th>结束时间</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.title}</td>
                <td>#{row.dramaId}</td>
                <td>{new Date(row.endsAt).toLocaleString("zh-CN")}</td>
                <td>{row.status === "PUBLISHED" ? "生效" : "已撤回"}</td>
                <td>
                  <button
                    className="text-button"
                    onClick={async () => {
                      try {
                        await api("/operation-slots/" + row.id, {
                          method: "PATCH",
                          body: JSON.stringify({
                            ...row,
                            expectedVersion: row.version,
                            status:
                              row.status === "PUBLISHED"
                                ? "OFFLINE"
                                : "PUBLISHED",
                          }),
                        });
                        onDone();
                        notify("运营位已更新");
                      } catch (e) {
                        notify((e as Error).message);
                      }
                    }}
                  >
                    {row.status === "PUBLISHED" ? "撤回" : "恢复"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rowsPage.error && (
          <p className="error-box" role="alert">
            {rowsPage.error}
          </p>
        )}
        <Pagination paging={rowsPage} label="运营位" />
        {!rows.length && (
          <p className="hint">暂未配置精选，首页将使用最新上线作品。</p>
        )}
      </section>
      <Hotwords version={version} onDone={onDone} notify={notify} />
    </>
  );
}
