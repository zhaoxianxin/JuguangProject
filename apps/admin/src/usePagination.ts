import { useEffect, useState } from "react";
import { adminApi } from "./api";

export type PageResult<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};
export type PageControls = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  loading: boolean;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
};
type Filters = Record<string, string | number | null | undefined>;
const entries = (filters: Filters) =>
  Object.entries(filters)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .sort(([a], [b]) => a.localeCompare(b));
export function pagePath(
  endpoint: string,
  page: number,
  pageSize: number,
  filters: Filters = {},
) {
  const [path, query = ""] = endpoint.split("?");
  const params = new URLSearchParams(query);
  for (const [key, value] of entries(filters)) params.set(key, String(value));
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  return path + "?" + params.toString();
}
export function useAdminPage<T = any>(
  endpoint: string,
  version: number,
  filters: Filters = {},
) {
  const scope = endpoint + JSON.stringify(entries(filters));
  const [position, setPosition] = useState({ scope, page: 1 }),
    [pageSize, setSize] = useState(10);
  const page = position.scope === scope ? position.page : 1;
  const key = scope + "|" + pageSize + "|" + page;
  const path = pagePath(endpoint, page, pageSize, filters);
  const [result, setResult] = useState<{
    key: string;
    scope: string;
    value: PageResult<T>;
  } | null>(null);
  const [failure, setFailure] = useState({ key: "", message: "" });
  const [pending, setPending] = useState("");
  useEffect(() => {
    setPosition((previous) =>
      previous.scope === scope ? previous : { scope, page: 1 },
    );
  }, [scope]);
  useEffect(() => {
    let alive = true;
    setPending(key);
    setFailure({ key, message: "" });
    adminApi<PageResult<T>>(path)
      .then((value) => {
        if (
          !Array.isArray(value.items) ||
          !Number.isInteger(value.page) ||
          !Number.isFinite(value.total)
        )
          throw new Error("列表数据格式不正确，请刷新后重试");
        if (!alive) return;
        setResult({
          key: scope + "|" + pageSize + "|" + value.page,
          scope,
          value,
        });
        if (value.page !== page)
          setPosition((previous) =>
            previous.scope === scope && previous.page === page
              ? { scope, page: value.page }
              : previous,
          );
      })
      .catch((error) => {
        if (alive) setFailure({ key, message: error.message });
      })
      .finally(() => {
        if (alive) setPending("");
      });
    return () => {
      alive = false;
    };
  }, [key, path, version]);
  const value = result?.scope === scope ? result.value : null;
  const data = result?.key === key ? result.value.items : null;
  const total = value?.total ?? 0,
    totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    data,
    error: failure.key === key ? failure.message : "",
    page,
    pageSize,
    total,
    totalPages,
    loading: pending === key && data === null,
    setPage: (next: number) =>
      setPosition({
        scope,
        page: Math.max(1, Math.min(totalPages, Math.trunc(next) || 1)),
      }),
    setPageSize: (size: number) => {
      setSize(size);
      setPosition({ scope, page: 1 });
    },
  };
}
export function useLocalPage<T>(rows: T[], scope: string | number) {
  const key = String(scope),
    [position, setPosition] = useState({ key, page: 1 }),
    [pageSize, setSize] = useState(10);
  const total = rows.length,
    totalPages = Math.max(1, Math.ceil(total / pageSize));
  const requested = position.key === key ? position.page : 1,
    page = Math.min(requested, totalPages);
  useEffect(() => {
    if (position.key !== key || position.page > totalPages)
      setPosition({ key, page: position.key === key ? totalPages : 1 });
  }, [key, totalPages, position]);
  return {
    data: rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total,
    totalPages,
    loading: false,
    setPage: (next: number) =>
      setPosition({
        key,
        page: Math.max(1, Math.min(totalPages, Math.trunc(next) || 1)),
      }),
    setPageSize: (size: number) => {
      setSize(size);
      setPosition({ key, page: 1 });
    },
  };
}
/** Select controls need every option, independent of the table's current page. */
export async function adminOptions<T = any>(endpoint: string): Promise<T[]> {
  const items: T[] = [];
  const seen = new Set<unknown>();
  let page = 1;
  for (;;) {
    const result = await adminApi<PageResult<T>>(pagePath(endpoint, page, 100));
    for (const item of result.items) {
      const id =
        item && typeof item === "object"
          ? (item as { id?: unknown }).id
          : undefined;
      if (id === undefined || !seen.has(id)) {
        items.push(item);
        if (id !== undefined) seen.add(id);
      }
    }
    if (result.page >= result.totalPages || result.page < page) break;
    page = result.page + 1;
  }
  return items;
}
