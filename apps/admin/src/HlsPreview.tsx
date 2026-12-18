import React, { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { X } from "lucide-react";
import { adminFetch } from "./api";
class AuthLoader {
  context: any;
  controller = new AbortController();
  stats: any = {
    aborted: false,
    loaded: 0,
    total: 0,
    retry: 0,
    chunkCount: 0,
    bwEstimate: 0,
    loading: { start: 0, first: 0, end: 0 },
    parsing: { start: 0, end: 0 },
    buffering: { start: 0, first: 0, end: 0 },
  };
  load(context: any, _config: any, callbacks: any) {
    this.context = context;
    this.stats.loading.start = performance.now();
    const headers = new Headers();
    if (context.rangeEnd)
      headers.set(
        "Range",
        `bytes=${context.rangeStart}-${context.rangeEnd - 1}`,
      );
    adminFetch(context.url, { signal: this.controller.signal, headers })
      .then(async (response) => {
        if (!response.ok) throw new Error(`预览请求失败 (${response.status})`);
        this.stats.loading.first = performance.now();
        const data =
          context.responseType === "arraybuffer"
            ? await response.arrayBuffer()
            : await response.text();
        this.stats.loaded = this.stats.total =
          typeof data === "string" ? data.length : data.byteLength;
        this.stats.loading.end = performance.now();
        if (!this.stats.aborted)
          callbacks.onSuccess(
            { url: response.url, data },
            this.stats,
            context,
            response,
          );
      })
      .catch((error) => {
        if (!this.stats.aborted)
          callbacks.onError(
            { code: 0, text: error.message },
            context,
            null,
            this.stats,
          );
      });
  }
  getCacheAge() {
    return null;
  }
  getResponseHeader(_name: string) {
    return null;
  }
  abort() {
    this.stats.aborted = true;
    this.controller.abort();
  }
  destroy() {
    this.abort();
  }
}
export default function HlsPreview({
  assetId,
  name,
  onClose,
}: {
  assetId: string;
  name?: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const video = ref.current!;
    const hls = new Hls({ loader: AuthLoader as any });
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) setError("视频预览失败，请重新打开");
    });
    hls.loadSource(
      location.origin + `/admin/v1/media-assets/${assetId}/preview/index.m3u8`,
    );
    hls.attachMedia(video);
    return () => {
      hls.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [assetId]);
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
            {name || "视频素材"} #{assetId} · 审核预览
          </h3>
          <button className="icon-button" aria-label="关闭" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="asset-preview-body">
          <video ref={ref} controls autoPlay playsInline />
          {error && <p role="alert">{error}</p>}
          <p>此素材仅对具有素材读取权限的后台账号开放。</p>
        </div>
        <div className="package-form-footer asset-preview-footer">
          <button className="button subtle" onClick={onClose}>
            关闭预览
          </button>
        </div>
      </div>
    </div>
  );
}
