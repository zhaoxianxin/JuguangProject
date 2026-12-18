import React, { useState } from "react";
import { AlertTriangle, Film, Loader2, Trash2, X } from "lucide-react";
import { adminApi as api } from "./api";

type Props = {
  item: Record<string, any>;
  onClose: () => void;
  onDeleted: () => void;
  notify: (message: string) => void;
};
const labels: Record<string, string> = {
  DRAFT: "草稿",
  SUBMITTED: "待审核",
  APPROVED: "已通过",
  REJECTED: "已驳回",
  SCHEDULED: "待上线",
  OFFLINE: "已下架",
  ARCHIVED: "已归档",
};

export default function ContentDeleteDialog({
  item,
  onClose,
  onDeleted,
  notify,
}: Props) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const state = item.status === "DRAFT" ? item.reviewStatus : item.status;
  async function remove(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/dramas/" + item.id, {
        method: "DELETE",
        body: JSON.stringify({ expectedVersion: item.version }),
      });
      onDeleted();
      notify("作品已删除");
      onClose();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="preview-overlay">
      <section
        className="preview-player package-dialog package-dialog--delete"
        role="dialog"
        aria-modal="true"
        aria-label="删除作品"
        aria-describedby="content-delete-description"
      >
        <button
          className="icon-button package-close"
          aria-label="关闭"
          disabled={busy}
          onClick={onClose}
        >
          <X size={20} />
        </button>
        <header className="package-delete-heading">
          <span className="package-delete-icon">
            <Trash2 size={22} aria-hidden="true" />
          </span>
          <div>
            <h3>删除作品</h3>
            <p>请确认要删除的作品</p>
          </div>
        </header>
        {error && (
          <div className="error-box" role="alert">
            {error}
          </div>
        )}
        <form className="package-form" onSubmit={remove}>
          <div className="package-delete-content">
            <div className="package-delete-version">
              <Film size={21} aria-hidden="true" />
              <div>
                <strong>{item.title}</strong>
                <small>
                  {item.contentType === "AI_ANIMATION"
                    ? "动画漫剧"
                    : "多元短剧"}{" "}
                  · {item.episodeCount} 集
                </small>
              </div>
              <span className={"badge " + String(state).toLowerCase()}>
                {labels[state] || state}
              </span>
            </div>
            <div
              className="package-delete-notice"
              id="content-delete-description"
            >
              <AlertTriangle size={17} aria-hidden="true" />
              <div>
                <p>删除后，作品将从内容库中移除，无法恢复。</p>
                <p>
                  素材文件及审核记录仍会保留。
                  {item.status === "SCHEDULED" && "定时上线任务将同步取消。"}
                </p>
              </div>
            </div>
          </div>
          <div className="package-form-footer">
            <button
              className="button subtle"
              type="button"
              autoFocus
              disabled={busy}
              onClick={onClose}
            >
              取消
            </button>
            <button className="button package-delete-button" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 size={15} className="spin" />
                  正在删除…
                </>
              ) : (
                <>
                  <Trash2 size={15} />
                  删除作品
                </>
              )}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
