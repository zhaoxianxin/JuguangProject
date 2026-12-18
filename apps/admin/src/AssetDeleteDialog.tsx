import React, { useState } from "react";
import { AlertTriangle, File, Loader2, Trash2, X } from "lucide-react";
import { adminApi as api } from "./api";

type Props = {
  asset: Record<string, any>;
  onClose: () => void;
  onDeleted: () => void;
  notify: (message: string) => void;
};
const kinds: Record<string, string> = {
  VIDEO: "视频素材",
  COVER: "封面图片",
  AD_IMAGE: "广告图片",
  LICENSE: "版权材料",
  SUBTITLE: "字幕文件",
  FEEDBACK: "反馈附件",
};
const states: Record<string, string> = {
  READY: "已就绪",
  PENDING: "待处理",
  PROCESSING: "处理中",
  FAILED: "处理失败",
  QUARANTINED: "已隔离",
};

export default function AssetDeleteDialog({
  asset,
  onClose,
  onDeleted,
  notify,
}: Props) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const name = asset.name || asset.originalFilename || `素材 #${asset.id}`;
  async function remove(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/media-assets/${asset.id}`, {
        method: "DELETE",
        body: JSON.stringify({ expectedVersion: asset.version }),
      });
      onDeleted();
      notify("素材已删除");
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
        aria-label="删除素材"
        aria-describedby="asset-delete-description"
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
            <h3>删除素材</h3>
            <p>请确认要删除的素材</p>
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
              <File size={21} aria-hidden="true" />
              <div>
                <strong>{name}</strong>
                <small>
                  {kinds[asset.kind] || asset.kind} ·{" "}
                  {(Number(asset.sizeBytes || 0) / 1024 / 1024).toFixed(2)} MB
                </small>
                {asset.originalFilename && asset.originalFilename !== name && (
                  <small className="asset-delete-filename">
                    原文件：{asset.originalFilename}
                  </small>
                )}
              </div>
              <span className={"badge " + String(asset.status).toLowerCase()}>
                {states[asset.status] || asset.status}
              </span>
            </div>
            <div
              className="package-delete-notice"
              id="asset-delete-description"
            >
              <AlertTriangle size={17} aria-hidden="true" />
              <div>
                <p>删除后，素材将从素材库中移除，无法恢复。</p>
                <p>
                  {asset.referenceCount > 0
                    ? `当前素材有 ${asset.referenceCount} 处引用，请先移除关联后再删除。`
                    : "已关联剧集、封面或广告的素材，需先移除关联后再删除。"}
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
                  删除素材
                </>
              )}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
