import { useEffect, useState } from "react";
import { adminFetch } from "./api";
export function useAssetUrl(id: string | null, download = false) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true,
      objectUrl = "";
    setUrl("");
    setError("");
    if (id)
      adminFetch(
        `/admin/v1/media-assets/${id}/${download ? "file" : "preview"}`,
      )
        .then(async (response) => {
          if (!response.ok) throw new Error("素材加载失败，请重新打开");
          return response.blob();
        })
        .then((blob) => {
          if (active) {
            objectUrl = URL.createObjectURL(blob);
            setUrl(objectUrl);
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, download]);
  return { url, error };
}
export function AssetThumbnail({ id }: { id: string }) {
  const { url } = useAssetUrl(id);
  return url ? <img loading="lazy" src={url} alt="" /> : null;
}
