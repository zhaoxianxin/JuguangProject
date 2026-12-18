import React, { useEffect, useRef, useState } from "react";
import { X, Plus } from "lucide-react";
import { adminApi } from "./api";
import { useAdminPage } from "./usePagination";
import Pagination from "./Pagination";

type Word = {
  id?: string;
  word: string;
  sortOrder: number;
  enabled: boolean;
  startsAt: string;
  endsAt: string;
  version: number;
};
const localDate = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
const fresh = (): Word => ({
  word: "",
  sortOrder: 0,
  enabled: true,
  version: 0,
  startsAt: localDate(new Date()),
  endsAt: localDate(new Date(Date.now() + 30 * 86400000)),
});
function Dialog({
  title,
  close,
  children,
  busy,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  busy: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="viewer-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="section-title">
        <h3>{title}</h3>
        <button
          type="button"
          className="icon-button"
          aria-label="关闭"
          disabled={busy}
          onClick={close}
        >
          <X size={17} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Hotwords({
  version,
  onDone,
  notify,
}: {
  version: number;
  onDone: () => void;
  notify: (s: string) => void;
}) {
  const paging = useAdminPage<Word>("/search-hotwords", version);
  const [form, set] = useState<Word | null>(null),
    [busy, working] = useState(false),
    [error, fail] = useState(""),
    [remove, deleting] = useState(false);
  function open(w?: Word, del = false) {
    fail("");
    deleting(del);
    set(
      w
        ? {
            ...w,
            startsAt: localDate(new Date(w.startsAt)),
            endsAt: localDate(new Date(w.endsAt)),
          }
        : fresh(),
    );
  }
  async function save(w: Word, del = false) {
    if (busy) return;
    working(true);
    fail("");
    try {
      if (
        !del &&
        (!w.word.trim() || new Date(w.endsAt) <= new Date(w.startsAt))
      )
        throw Error("请填写热词，结束时间须晚于开始时间");
      const path = "/search-hotwords" + (w.id ? "/" + w.id : "");
      await adminApi(
        path + (del ? "?version=" + w.version : ""),
        del
          ? { method: "DELETE" }
          : {
              method: w.id ? "PATCH" : "POST",
              body: JSON.stringify({
                word: w.word.trim(),
                enabled: w.enabled,
                sortOrder: w.sortOrder,
                startsAt: new Date(w.startsAt).toISOString(),
                endsAt: new Date(w.endsAt).toISOString(),
                version: w.version,
              }),
            },
      );
      set(null);
      onDone();
      notify(del ? "热词已删除" : "搜索热词已保存");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h3>搜索热词</h3>
          <p>剧场搜索框下展示生效中的前 10 个关键词，排序值小的优先。</p>
        </div>
        <button className="button primary" onClick={() => open()}>
          <Plus size={15} />
          新增热词
        </button>
      </div>
      {!form && (error || paging.error) && (
        <p role="alert" className="error-box">
          {error || paging.error}
        </p>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>热词</th>
              <th>排序</th>
              <th>展示时间（本地）</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {paging.data?.map((w) => (
              <tr key={w.id}>
                <td>{w.word}</td>
                <td>{w.sortOrder}</td>
                <td>
                  {new Date(w.startsAt).toLocaleString()} —{" "}
                  {new Date(w.endsAt).toLocaleString()}
                </td>
                <td>
                  {!w.enabled
                    ? "已停用"
                    : Date.parse(w.startsAt) > Date.now()
                      ? "待生效"
                      : Date.parse(w.endsAt) <= Date.now()
                        ? "已结束"
                        : "展示中"}
                </td>
                <td>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => open(w)}
                  >
                    编辑
                  </button>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => save({ ...w, enabled: !w.enabled })}
                  >
                    {w.enabled ? "停用" : "启用"}
                  </button>
                  {!w.enabled && (
                    <button
                      className="text-button"
                      style={{ color: "#bd3449" }}
                      disabled={busy}
                      onClick={() => open(w, true)}
                    >
                      删除
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paging.data?.length === 0 && (
        <div className="empty">暂未配置搜索热词</div>
      )}
      <Pagination paging={paging} label="搜索热词" />
      {form && (
        <Dialog
          title={remove ? "删除热词" : form.id ? "编辑热词" : "新增热词"}
          busy={busy}
          close={() => set(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save(form, remove);
            }}
          >
            {remove ? (
              <p>确定删除「{form.word}」？删除后无法恢复。</p>
            ) : (
              <>
                <label>
                  热词
                  <input
                    required
                    maxLength={64}
                    value={form.word}
                    placeholder="输入可搜索到的作品关键词"
                    onChange={(e) => set({ ...form, word: e.target.value })}
                  />
                </label>
                <div className="viewer-pair">
                  <label>
                    排序
                    <input
                      type="number"
                      required
                      min={0}
                      max={999999}
                      value={form.sortOrder}
                      onChange={(e) =>
                        set({ ...form, sortOrder: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label>
                    展示状态
                    <select
                      value={String(form.enabled)}
                      onChange={(e) =>
                        set({ ...form, enabled: e.target.value === "true" })
                      }
                    >
                      <option value="true">启用</option>
                      <option value="false">停用</option>
                    </select>
                  </label>
                </div>
                <div className="viewer-pair">
                  {(["startsAt", "endsAt"] as const).map((key) => (
                    <label key={key}>
                      {key === "startsAt" ? "开始时间" : "结束时间"}
                      <input
                        type="datetime-local"
                        required
                        value={form[key]}
                        onChange={(e) =>
                          set({ ...form, [key]: e.target.value })
                        }
                      />
                    </label>
                  ))}
                </div>
              </>
            )}
            {error && (
              <div className="error-box" role="alert">
                {error}
              </div>
            )}
            <footer>
              <button
                type="button"
                className="button subtle"
                disabled={busy}
                onClick={() => set(null)}
              >
                取消
              </button>
              <button
                className="button primary"
                style={
                  remove ? { background: "#bd3449", color: "white" } : undefined
                }
                disabled={busy}
              >
                {remove ? "确认删除" : "保存热词"}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </section>
  );
}

export const topics: Record<string, string> = {
  PRODUCT: "产品建议",
  PLAYBACK: "播放问题",
  ACCOUNT: "账号问题",
  BILLING: "会员与积分",
  OTHER: "其他",
};
export function ResolveDialog({
  item,
  kind,
  close,
  done,
}: {
  item: Record<string, any>;
  kind: string;
  close: () => void;
  done: () => void;
}) {
  const [note, setNote] = useState(""),
    [response, setResponse] = useState(""),
    [reply, setReply] = useState(false),
    [error, fail] = useState(""),
    [busy, working] = useState(false);
  const text = reply ? response : note;
  const feedback = kind === "feedback",
    canReply = feedback && !!Number(item.can_reply);
  return (
    <Dialog
      title={(feedback ? "处理反馈" : "处理举报") + " #" + item.id}
      close={close}
      busy={busy}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim() || busy) return;
          working(true);
          fail("");
          try {
            await adminApi("/" + kind + "/" + item.id, {
              method: "PATCH",
              body: JSON.stringify({
                resolution: text.trim(),
                replyToUser: reply && canReply,
              }),
            });
            done();
          } catch (e) {
            fail((e as Error).message);
            working(false);
          }
        }}
      >
        <div className="viewer-question">{item.description}</div>
        {canReply ? (
          <label>
            处理方式
            <select
              disabled={busy}
              value={reply ? "public" : "private"}
              onChange={(e) => setReply(e.target.value === "public")}
            >
              <option value="private">仅内部记录</option>
              <option value="public">回复提交者并完成处理</option>
            </select>
          </label>
        ) : (
          <p>
            {feedback
              ? "匿名反馈无关联账号，仅限内部记录。"
              : "举报处理结果仅供内部复核。"}
          </p>
        )}
        <label>
          {reply ? "用户可见的回复" : "内部处理记录"}
          <textarea
            required
            rows={5}
            maxLength={2000}
            value={text}
            disabled={busy}
            onChange={(e) => (reply ? setResponse : setNote)(e.target.value)}
            placeholder={
              reply
                ? "回复将显示在对方的「我的反馈」，请勿输入内部备注"
                : "描述排查与处理结果"
            }
          />
        </label>
        {error && (
          <div role="alert" className="error-box">
            {error}
          </div>
        )}
        <footer>
          <button
            type="button"
            disabled={busy}
            className="button subtle"
            onClick={close}
          >
            取消
          </button>
          <button className="button primary" disabled={busy || !text.trim()}>
            {reply ? "发送回复并完成" : "记录并完成"}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
