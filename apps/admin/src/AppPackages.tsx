import React, { useState } from "react";
import Pagination from "./Pagination";
import { useAdminPage } from "./usePagination";
import {
  UploadCloud,
  Download,
  X,
  Package,
  Loader2,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { adminApi as api, adminFetch } from "./api";
type Release = {
  id: string;
  versionName: string;
  formatVersion: number;
  schemaVersion: number;
  runtimeVersion: string;
  platforms: string[];
  notes: string;
  status: string;
  version: number;
  createdBy: string;
  submittedBy?: string;
  creator: string;
  reviewer?: string;
  reviewNote: string;
  archiveBytes: number;
  unpackedBytes: number;
  sha256: string;
  createdAt: string;
  publishedAt?: string;
  files?: any[];
};
const states: Record<string, string> = {
  DRAFT: "草稿",
  SUBMITTED: "待审核",
  REJECTED: "已驳回",
  PUBLISHED: "已上架",
  OFFLINE: "已下架",
};
const size = (n: number) => (n / 1024 / 1024).toFixed(2) + " MB";
const displayVersion = (release: Release) =>
  `${release.versionName}(${release.formatVersion ?? 1})`;
const time = (s?: string) => (s ? new Date(s).toLocaleString() : "—");
type Props = {
  version: number;
  actorId: string;
  permissions: string[];
  onDone: () => void;
  notify: (s: string) => void;
};
export default function AppPackages({
  version,
  actorId,
  permissions,
  onDone,
  notify,
}: Props) {
  const [status, setStatus] = useState("");
  const rowsPage = useAdminPage<Release>("/app-packages", version, { status });
  const rows = rowsPage.data ?? [];
  const [file, setFile] = useState<File | null>(null),
    [uploadKey, setUploadKey] = useState(0);
  const [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(""),
    [error, setError] = useState("");
  const [dialog, setDialog] = useState<{ row: Release; action: string } | null>(
    null,
  );
  const [notes, setNotes] = useState(""),
    [reason, setReason] = useState("");
  const can = (p: string) => permissions.includes("app-package:" + p);
  const editable = (r: Release) =>
    can("write") && ["DRAFT", "REJECTED"].includes(r.status);
  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError("");
    setBusy(true);
    setProgress("正在校验文件…");
    try {
      if (file.size > 100 * 1024 * 1024)
        throw new Error("更新包不可超过 100 MiB");
      const hash = sha256.create();
      for (let start = 0; start < file.size; start += 4 * 1024 * 1024) {
        hash.update(
          new Uint8Array(
            await file.slice(start, start + 4 * 1024 * 1024).arrayBuffer(),
          ),
        );
      }
      setProgress("正在上传并验证更新包…");
      const result = await api<{ id: string; duplicate: boolean }>(
        "/app-packages",
        {
          method: "POST",
          body: file,
          signal: AbortSignal.timeout(120000),
          headers: {
            "Content-Type": "application/zip",
            "X-Package-SHA256": bytesToHex(hash.digest()),
            "Idempotency-Key": crypto.randomUUID(),
          },
        },
      );
      setFile(null);
      setUploadKey((n) => n + 1);
      onDone();
      notify(
        result.duplicate
          ? "该更新包已上传，请在列表中查看"
          : "更新包已保存为草稿，请核验后提交审核",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setProgress("");
    }
  }
  async function open(row: Release, action: string) {
    setError("");
    try {
      const current = await api<Release>("/app-packages/" + row.id);
      setNotes(current.notes);
      setReason("");
      setDialog({ row: current, action });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function change(e: React.FormEvent) {
    e.preventDefault();
    if (!dialog) return;
    setBusy(true);
    setError("");
    const { row, action } = dialog;
    try {
      const method =
        action === "edit" ? "PATCH" : action === "delete" ? "DELETE" : "POST";
      await api(
        "/app-packages/" +
          row.id +
          (["edit", "delete"].includes(action) ? "" : "/" + action),
        {
          method,
          body: JSON.stringify({
            expectedVersion: row.version,
            ...(action === "edit"
              ? { versionName: row.versionName, notes }
              : { note: reason }),
          }),
        },
      );
      setDialog(null);
      onDone();
      notify(
        (
          {
            edit: "更新说明已保存",
            delete: "更新包已删除",
            submit: "已提交发布审核",
            approve: "审核通过并已上架",
            reject: "已驳回，editor 可修改后再次提交",
            offline: "已下架，App 将停止获取此包",
          } as Record<string, string>
        )[action],
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function download(row: Release) {
    setBusy(true);
    setError("");
    try {
      const response = await adminFetch(
        "/admin/v1/app-packages/" + row.id + "/archive",
      );
      if (!response.ok)
        throw new Error((await response.json()).message || "下载失败");
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "app-package-" + row.id + ".zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const actionTitle: Record<string, string> = {
    detail: "更新包详情",
    edit: "修改更新说明",
    delete: "删除更新包",
    submit: "提交发布审核",
    approve: "审核通过并上架",
    reject: "驳回更新包",
    offline: "下架更新包",
  };
  return (
    <>
      <section className="panel package-panel">
        <div className="section-title">
          <div>
            <h3>
              <Package size={18} /> App 更新包
            </h3>
            <p>
              按平台和原生运行时分发最新已上架版本；审核通过后 App 才能下载。
            </p>
          </div>
          <label>
            状态筛选
            <select
              aria-label="更新包状态"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">全部状态</option>
              {Object.entries(states).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {can("write") && (
          <form className="package-upload" onSubmit={upload}>
            <label>
              选择更新包 ZIP
              <input
                key={uploadKey}
                type="file"
                accept=".zip,application/zip"
                disabled={busy}
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                required
              />
            </label>
            <button className="button primary" disabled={busy || !file}>
              {busy ? (
                <Loader2 className="spin" size={16} />
              ) : (
                <UploadCloud size={16} />
              )}
              {progress || "上传为草稿"}
            </button>
            <p className="hint">
              使用 npm run app:publish 一键打包上传，也可在这里上传脚本生成的
              ZIP。最多 100 MiB，支持 iOS、Android。
            </p>
          </form>
        )}
        {error && (
          <div className="error-box" role="alert">
            {error}
          </div>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>版本号 / 运行时</th>
                <th>平台 / 大小</th>
                <th>状态</th>
                <th>上传与审核</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-testid={"package-" + r.id}>
                  <td>
                    <strong>{displayVersion(r)}</strong>
                    <small className="package-meta">{r.runtimeVersion}</small>
                    <small className="package-meta">
                      {r.notes.slice(0, 80)}
                    </small>
                  </td>
                  <td>
                    {r.platforms
                      .map((p) => (p === "ios" ? "iOS" : "Android"))
                      .join(" / ")}
                    <small className="package-meta">
                      {size(r.archiveBytes)}
                    </small>
                  </td>
                  <td>
                    <span className={"badge " + r.status.toLowerCase()}>
                      <i />
                      {states[r.status]}
                    </span>
                  </td>
                  <td>
                    {r.creator}
                    <small className="package-meta">{time(r.createdAt)}</small>
                    {r.reviewer && (
                      <small className="package-meta">审核：{r.reviewer}</small>
                    )}
                    {r.reviewNote && (
                      <small className="package-meta">{r.reviewNote}</small>
                    )}
                  </td>
                  <td>
                    <div className="package-actions">
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => open(r, "detail")}
                      >
                        详情
                      </button>
                      {editable(r) && (
                        <>
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() => open(r, "edit")}
                          >
                            修改
                          </button>
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() => open(r, "submit")}
                          >
                            提交审核
                          </button>
                        </>
                      )}
                      {can("write") && r.status !== "PUBLISHED" && (
                        <button
                          className="text-button danger"
                          disabled={busy}
                          onClick={() => open(r, "delete")}
                        >
                          删除
                        </button>
                      )}
                      {can("review") &&
                        r.status === "SUBMITTED" &&
                        String(r.createdBy) !== String(actorId) &&
                        String(r.submittedBy) !== String(actorId) && (
                          <>
                            <button
                              className="text-button"
                              disabled={busy}
                              onClick={() => open(r, "approve")}
                            >
                              审核通过并上架
                            </button>
                            <button
                              className="text-button"
                              disabled={busy}
                              onClick={() => open(r, "reject")}
                            >
                              驳回
                            </button>
                          </>
                        )}
                      {can("offline") && r.status === "PUBLISHED" && (
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => open(r, "offline")}
                        >
                          下架
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5}>暂无更新包</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {rowsPage.error && (
          <p className="error-box" role="alert">
            {rowsPage.error}
          </p>
        )}
        <Pagination paging={rowsPage} label="App更新包" />
        <p className="hint">下架会停止后续分发；已安装的版本仍可运行。</p>
      </section>
      {dialog && (
        <div className="preview-overlay">
          <section
            className={
              "preview-player package-dialog" +
              (dialog.action === "delete"
                ? " package-dialog--delete"
                : dialog.action === "detail"
                  ? " package-dialog--detail"
                  : dialog.action === "edit"
                    ? " package-dialog--edit"
                    : "")
            }
            role="dialog"
            aria-modal="true"
            aria-label={actionTitle[dialog.action]}
            aria-describedby={
              dialog.action === "delete"
                ? "package-delete-description"
                : undefined
            }
          >
            <button
              className="icon-button package-close"
              aria-label="关闭"
              disabled={busy}
              onClick={() => {
                setDialog(null);
                setError("");
              }}
            >
              <X size={20} />
            </button>
            {dialog.action === "detail" ? (
              <header className="package-detail-heading">
                <h3>更新包详情</h3>
                <div className="package-detail-summary">
                  <div>
                    <span>版本号</span>
                    <strong>{displayVersion(dialog.row)}</strong>
                    <small>
                      {dialog.row.platforms
                        .map((p) => (p === "ios" ? "iOS" : "Android"))
                        .join(" / ")}
                    </small>
                  </div>
                  <span className={"badge " + dialog.row.status.toLowerCase()}>
                    <i />
                    {states[dialog.row.status]}
                  </span>
                </div>
              </header>
            ) : dialog.action === "delete" ? (
              <header className="package-delete-heading">
                <span className="package-delete-icon">
                  <Trash2 size={22} aria-hidden="true" />
                </span>
                <div>
                  <h3>删除更新包</h3>
                  <p>请确认要删除的版本</p>
                </div>
              </header>
            ) : (
              <>
                <h3>{actionTitle[dialog.action]}</h3>
                <p>
                  {displayVersion(dialog.row)} ·{" "}
                  {dialog.row.platforms.join(" / ")}
                </p>
              </>
            )}
            {error && (
              <div className="error-box" role="alert">
                {error}
              </div>
            )}
            {dialog.action === "detail" ? (
              <>
                <div className="package-detail-body">
                  <dl className="package-detail-grid">
                    <div>
                      <dt>原生运行时</dt>
                      <dd>{dialog.row.runtimeVersion}</dd>
                    </div>
                    <div>
                      <dt>压缩 / 资源大小</dt>
                      <dd>
                        {size(dialog.row.archiveBytes)} /{" "}
                        {size(dialog.row.unpackedBytes)}
                      </dd>
                    </div>
                    <div>
                      <dt>上传时间</dt>
                      <dd>{time(dialog.row.createdAt)}</dd>
                    </div>
                    <div>
                      <dt>上架时间</dt>
                      <dd>{time(dialog.row.publishedAt)}</dd>
                    </div>
                  </dl>
                  <section className="package-detail-section">
                    <h4>更新说明</h4>
                    <p className="package-notes">{dialog.row.notes || "无"}</p>
                  </section>
                  {dialog.row.reviewNote && (
                    <section className="package-detail-section">
                      <h4>最近审核意见</h4>
                      <p className="package-notes">{dialog.row.reviewNote}</p>
                    </section>
                  )}
                  <details className="package-detail-technical">
                    <summary>校验信息与资源清单</summary>
                    <dl>
                      <dt>SHA-256</dt>
                      <dd className="package-hash">{dialog.row.sha256}</dd>
                    </dl>
                    <pre>{JSON.stringify(dialog.row.files ?? [], null, 2)}</pre>
                  </details>
                </div>
                <footer className="package-detail-footer">
                  <button
                    className="button subtle"
                    disabled={busy}
                    onClick={() => download(dialog.row)}
                  >
                    <Download size={16} />
                    下载原始更新包
                  </button>
                  <button
                    className="button primary"
                    disabled={busy}
                    onClick={() => {
                      setDialog(null);
                      setError("");
                    }}
                  >
                    完成
                  </button>
                </footer>
              </>
            ) : (
              <form className="package-form" onSubmit={change}>
                {dialog.action === "delete" ? (
                  <div className="package-delete-content">
                    <div className="package-delete-version">
                      <Package size={21} aria-hidden="true" />
                      <div>
                        <strong>{displayVersion(dialog.row)}</strong>
                        <small>
                          {dialog.row.platforms
                            .map((p) => (p === "ios" ? "iOS" : "Android"))
                            .join(" / ")}{" "}
                          · {size(dialog.row.archiveBytes)}
                        </small>
                      </div>
                      <span
                        className={"badge " + dialog.row.status.toLowerCase()}
                      >
                        {states[dialog.row.status]}
                      </span>
                    </div>
                    <div
                      className="package-delete-notice"
                      id="package-delete-description"
                    >
                      <AlertTriangle size={17} aria-hidden="true" />
                      <div>
                        <p>删除后，该版本将从列表中移除，无法恢复。</p>
                        <p>审核与操作记录仍会保留。</p>
                      </div>
                    </div>
                  </div>
                ) : dialog.action === "edit" ? (
                  <>
                    <label>
                      更新说明
                      <textarea
                        maxLength={4000}
                        rows={5}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                      <small className="hint">
                        编辑此版本的更新说明，最多 4000 字。
                      </small>
                    </label>
                  </>
                ) : (
                  <>
                    <p>
                      {
                        {
                          submit:
                            "提交后将锁定文件与资料，等待 reviewer 审核。",
                          approve:
                            "确认已核验文件与更新说明。通过后将立即成为对应平台和运行时的最新上架版本。",
                          reject:
                            "驳回后 editor 可修改资料并再次提交；替换文件需要上传新包。",
                          offline:
                            "下架后不再分发此版本，接口会选取上一条已上架兼容版本；不会强制降级已安装版本。",
                        }[dialog.action]
                      }
                    </p>
                    {["approve", "reject", "offline"].includes(
                      dialog.action,
                    ) && (
                      <label>
                        {dialog.action === "approve"
                          ? "审核意见（选填）"
                          : "原因"}
                        <textarea
                          rows={3}
                          required={dialog.action !== "approve"}
                          minLength={dialog.action === "approve" ? 0 : 2}
                          maxLength={1000}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </label>
                    )}
                  </>
                )}
                <div className="package-form-footer">
                  <button
                    className="button subtle"
                    type="button"
                    autoFocus={dialog.action === "delete"}
                    disabled={busy}
                    onClick={() => setDialog(null)}
                  >
                    取消
                  </button>
                  <button
                    className={
                      "button " +
                      (dialog.action === "delete"
                        ? "package-delete-button"
                        : "primary")
                    }
                    disabled={busy}
                  >
                    {busy ? (
                      <>
                        <Loader2 size={15} className="spin" />
                        正在处理…
                      </>
                    ) : dialog.action === "delete" ? (
                      <>
                        <Trash2 size={15} />
                        删除更新包
                      </>
                    ) : dialog.action === "edit" ? (
                      "保存说明"
                    ) : (
                      actionTitle[dialog.action]
                    )}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </>
  );
}
