import { adminFetch } from "./api";
import { useAssetUrl } from "./useAssetUrl";
import React, { lazy, Suspense, useEffect, useState } from "react";
import { Download, Loader2, X } from "lucide-react";
const HlsPreview = lazy(() => import("./HlsPreview"));
type Asset = {
  id: string;
  name: string;
  kind: string;
  mimeType: string;
  sizeBytes: number;
};
export default function AssetPreview({
  asset,
  onClose,
}: {
  asset: Asset;
  onClose: () => void;
}) {
  const [text, setText] = useState<string | null>(null),
    [error, setError] = useState(""),
    [downloading, setDownloading] = useState(false);
  const preview = useAssetUrl(
    asset.kind !== "VIDEO" &&
      asset.mimeType !== "text/plain" &&
      asset.mimeType !== "application/octet-stream"
      ? asset.id
      : null,
  );
  const source = `/admin/v1/media-assets/${asset.id}/preview`;
  useEffect(() => {
    let active = true;
    if (asset.mimeType === "text/plain" && asset.sizeBytes <= 1048576) {
      adminFetch(source, { signal: AbortSignal.timeout(15000) })
        .then(async (r) => {
          if (!r.ok) throw new Error("预览加载失败，请重新打开或下载查看");
          return r.text();
        })
        .then((value) => {
          if (active) setText(value);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }
    return () => {
      active = false;
    };
  }, [source, asset.mimeType, asset.sizeBytes]);
  if (asset.kind === "VIDEO")
    return (
      <Suspense fallback={<p>正在加载预览…</p>}>
        <HlsPreview assetId={asset.id} name={asset.name} onClose={onClose} />
      </Suspense>
    );
  return (
    <div className="preview-overlay">
      <div
        className="preview-player asset-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="素材预览"
      >
        <div className="asset-preview-heading">
          <h3>
            {asset.name} · #{asset.id}
          </h3>
          <button className="icon-button" aria-label="关闭" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="asset-preview-body">
          {error || preview.error ? (
            <p role="alert">{error || preview.error}</p>
          ) : asset.mimeType.startsWith("image/") ? (
            <img
              className="asset-image"
              src={preview.url || undefined}
              alt={asset.name}
              onError={() => setError("图片加载失败，请重新打开或下载查看")}
            />
          ) : asset.mimeType === "application/pdf" ? (
            <iframe
              className="asset-document"
              src={preview.url || undefined}
              title={asset.name}
            />
          ) : asset.mimeType === "text/plain" && asset.sizeBytes <= 1048576 ? (
            <pre className="asset-text">{text ?? "正在加载文本…"}</pre>
          ) : (
            <p>此格式或大小暂不支持在线预览，请下载查看。</p>
          )}
        </div>
        <div className="package-form-footer asset-preview-footer">
          <button className="button subtle" onClick={onClose}>
            关闭预览
          </button>
          <button
            className="button primary"
            disabled={downloading}
            onClick={async () => {
              setDownloading(true);
              try {
                const response = await adminFetch(
                  `/admin/v1/media-assets/${asset.id}/file`,
                );
                if (!response.ok) throw new Error("下载失败");
                const url = URL.createObjectURL(await response.blob());
                const link = document.createElement("a");
                link.href = url;
                link.download = asset.name;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 60000);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setDownloading(false);
              }
            }}
          >
            {downloading ? (
              <>
                <Loader2 size={15} className="spin" />
                正在下载…
              </>
            ) : (
              <>
                <Download size={15} />
                下载原文件
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
