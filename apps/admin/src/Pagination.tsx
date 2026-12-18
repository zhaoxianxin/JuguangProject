import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PageControls } from "./usePagination";

export default function Pagination({
  paging,
  label,
}: {
  paging: PageControls;
  label: string;
}) {
  const { page, pageSize, total, totalPages, loading, setPage, setPageSize } =
    paging;
  const pages = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter((n) => n >= 1 && n <= totalPages)
    .sort((a, b) => a - b);
  return (
    <nav className="pagination" aria-label={label + "分页"} aria-busy={loading}>
      <span className="pagination-summary">
        共 <strong>{total}</strong> 条
        <span>
          {" "}
          · {total === 0 ? 0 : (page - 1) * pageSize + 1}–
          {Math.min(page * pageSize, total)} 条
        </span>
      </span>
      <div className="pagination-controls">
        <label className="pagination-size">
          每页
          <select
            aria-label={label + "每页条数"}
            value={pageSize}
            disabled={loading}
            onChange={(event) => setPageSize(Number(event.target.value))}
          >
            {[10, 20, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size} 条
              </option>
            ))}
          </select>
        </label>
        <div className="pagination-pages">
          <button
            type="button"
            aria-label="上一页"
            disabled={loading || page <= 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={15} />
          </button>
          {pages.map((number, index) => (
            <React.Fragment key={number}>
              {index > 0 && number - pages[index - 1] > 1 && (
                <span className="pagination-ellipsis">…</span>
              )}
              <button
                type="button"
                className={page === number ? "selected" : ""}
                aria-label={"第 " + number + " 页"}
                aria-current={page === number ? "page" : undefined}
                disabled={loading}
                onClick={() => setPage(number)}
              >
                {number}
              </button>
            </React.Fragment>
          ))}
          <button
            type="button"
            aria-label="下一页"
            disabled={loading || page >= totalPages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
        <form
          className="pagination-jump"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(Number(new FormData(event.currentTarget).get("page")));
          }}
        >
          <span>
            第 {page} / {totalPages} 页
          </span>
          <input
            key={page + "/" + totalPages}
            name="page"
            aria-label={label + "跳转页码"}
            type="number"
            min={1}
            max={totalPages}
            step={1}
            defaultValue={page}
            required
            disabled={loading || totalPages === 1}
          />
          <button type="submit" disabled={loading || totalPages === 1}>
            跳转
          </button>
        </form>
      </div>
    </nav>
  );
}
