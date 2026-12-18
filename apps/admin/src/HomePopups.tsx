import React, { useEffect, useState } from "react";
import { useAssetUrl } from "./useAssetUrl";
import Pagination from "./Pagination";
import { useAdminPage, adminOptions } from "./usePagination";
type Props = {
  api: (p: string, o?: RequestInit) => Promise<any>;
  post: (p: string, b?: unknown) => Promise<any>;
  version: number;
  notify: (s: string) => void;
  onDone: () => void;
};
const localTime = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
const blank = () => ({
  title: "",
  imageAssetId: "",
  dramaId: "",
  status: "DRAFT",
  frequency: "DAILY",
  sortOrder: 0,
  startsAt: localTime(new Date().toISOString()),
  endsAt: localTime(new Date(Date.now() + 30 * 86400000).toISOString()),
  expectedVersion: 0,
});
export default function HomePopups({
  api,
  post,
  version,
  notify,
  onDone,
}: Props) {
  const rowsPage = useAdminPage("/home-popups", version);
  const rows = rowsPage.data ?? [];
  const [assets, setAssets] = useState<any[]>([]),
    [dramas, setDramas] = useState<any[]>([]);
  const [form, setForm] = useState(blank),
    [editing, setEditing] = useState<any | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const image = useAssetUrl(form.imageAssetId || null);
  const field = (name: string, value: any) =>
    setForm((x) => ({ ...x, [name]: value }));
  useEffect(() => {
    let active = true;
    Promise.all([adminOptions("/media-assets"), adminOptions("/dramas")])
      .then(([a, d]) => {
        if (active) {
          setAssets(
            a.filter((x: any) => x.kind === "AD_IMAGE" && x.status === "READY"),
          );
          setDramas(d.filter((x: any) => x.status === "PUBLISHED"));
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [version]);
  function edit(row: any) {
    setEditing(row);
    setForm({
      ...row,
      dramaId: row.dramaId ?? "",
      startsAt: localTime(row.startsAt),
      endsAt: localTime(row.endsAt),
      expectedVersion: row.version,
    });
    setError("");
  }
  function reset() {
    setEditing(null);
    setForm(blank());
    setError("");
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body = {
        ...form,
        imageAssetId: form.imageAssetId,
        dramaId: form.dramaId || null,
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
      };
      if (new Date(body.endsAt) <= new Date(body.startsAt))
        throw new Error("结束时间须晚于开始时间");
      if (editing)
        await api("/home-popups/" + editing.id, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
      else await post("/home-popups", body);
      reset();
      onDone();
      notify("首页广告已保存");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(row: any) {
    if (
      busy ||
      !window.confirm(`删除广告“${row.title}”？删除后会解除其素材关联。`)
    )
      return;
    setBusy(true);
    try {
      await api("/home-popups/" + row.id, {
        method: "DELETE",
        body: JSON.stringify({ expectedVersion: row.version }),
      });
      if (editing?.id === row.id) reset();
      onDone();
      notify("广告已删除，素材关联已移除");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h3>首页弹框广告</h3>
          <p>
            先在素材库上传“广告图”，支持 GIF 动图、PNG、JPEG（≤10
            MiB）。仅在协议与引导完成后展示，可随时关闭。
          </p>
        </div>
      </div>
      <form className="form-grid" onSubmit={save}>
        <label>
          广告标题
          <input
            required
            maxLength={100}
            value={form.title}
            onChange={(e) => field("title", e.target.value)}
          />
        </label>
        <label>
          广告素材
          <select
            aria-label="广告素材"
            required
            value={form.imageAssetId}
            onChange={(e) => field("imageAssetId", e.target.value)}
          >
            <option value="">选择广告图</option>
            {editing && !assets.some((x) => x.id === form.imageAssetId) ? (
              <option value={editing.imageAssetId}>{editing.imageName}</option>
            ) : null}
            {assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · #{a.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          点击跳转
          <select
            aria-label="点击跳转"
            value={form.dramaId}
            onChange={(e) => field("dramaId", e.target.value)}
          >
            <option value="">仅展示图片</option>
            {dramas.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          展示频次
          <select
            aria-label="展示频次"
            value={form.frequency}
            onChange={(e) => field("frequency", e.target.value)}
          >
            <option value="SESSION">每次冷启动一次</option>
            <option value="DAILY">每天一次</option>
            <option value="ONCE">当前配置每台设备一次</option>
          </select>
        </label>
        <label>
          开始时间
          <input
            required
            type="datetime-local"
            value={form.startsAt}
            onChange={(e) => field("startsAt", e.target.value)}
          />
        </label>
        <label>
          结束时间
          <input
            required
            type="datetime-local"
            value={form.endsAt}
            onChange={(e) => field("endsAt", e.target.value)}
          />
        </label>
        <label>
          状态
          <select
            aria-label="状态"
            value={form.status}
            onChange={(e) => field("status", e.target.value)}
          >
            <option value="DRAFT">草稿</option>
            <option value="PUBLISHED">发布</option>
            <option value="OFFLINE">下线</option>
          </select>
        </label>
        <label>
          排序（数字小优先）
          <input
            type="number"
            min={-2147483648}
            max={2147483647}
            value={form.sortOrder}
            onChange={(e) => field("sortOrder", Number(e.target.value))}
          />
        </label>
        <div style={{ display: "flex", gap: 12 }}>
          <button className="button primary" disabled={busy}>
            {editing ? "保存广告" : "创建广告"}
          </button>
          {editing ? (
            <button type="button" className="button subtle" onClick={reset}>
              取消编辑
            </button>
          ) : null}
        </div>
      </form>
      {form.imageAssetId ? (
        <div style={{ marginTop: 20 }}>
          <p>素材预览（动图自动播放）</p>
          {image.url ? (
            <img
              src={image.url}
              alt="广告素材预览"
              style={{
                maxWidth: 260,
                maxHeight: 320,
                objectFit: "contain",
                borderRadius: 12,
              }}
            />
          ) : (
            <p>{image.error || "加载中…"}</p>
          )}
        </div>
      ) : null}
      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}
      <p className="hint">
        多条广告同时生效时，只展示排序最前的一条。修改后版本递增，展示频次重新计算。下线或到期后自动停止投放。
      </p>
      <table style={{ marginTop: 20 }}>
        <thead>
          <tr>
            <th>广告 / 素材</th>
            <th>展示频次</th>
            <th>投放时间</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                {row.title}
                <br />
                <small>{row.imageName}</small>
              </td>
              <td>
                {
                  {
                    SESSION: "每次冷启动",
                    DAILY: "每天一次",
                    ONCE: "每台设备一次",
                  }[row.frequency as string]
                }
              </td>
              <td>
                {new Date(row.startsAt).toLocaleString("zh-CN")}
                <br />
                {new Date(row.endsAt).toLocaleString("zh-CN")}
              </td>
              <td>
                {
                  { DRAFT: "草稿", PUBLISHED: "已发布", OFFLINE: "已下线" }[
                    row.status as string
                  ]
                }
              </td>
              <td>
                <button className="text-button" onClick={() => edit(row)}>
                  编辑
                </button>{" "}
                <button
                  className="text-button danger"
                  disabled={busy}
                  onClick={() => remove(row)}
                >
                  删除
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
      <Pagination paging={rowsPage} label="首页广告" />
      {!rows.length ? <p className="hint">尚未配置首页广告。</p> : null}
    </section>
  );
}
