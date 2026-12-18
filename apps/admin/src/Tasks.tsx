import React, { useState } from "react";
import { Plus, CalendarCheck, Clapperboard } from "lucide-react";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { TaskRules, TaskSpec } from "@juguang/contracts";
import { adminApi as api } from "./api";
import { useAdminPage } from "./usePagination";
import Pagination from "./Pagination";
import { AssetThumbnail } from "./useAssetUrl";
import "./tasks.css";
type Row = TaskSpec & {
  status: string;
  version: number;
  iconId: string | null;
  note: string;
  participants: number;
};
type Draft = {
  title: string;
  type: TaskSpec["type"];
  startsAt: string;
  endsAt: string;
  rules: TaskRules;
  iconId: string | null;
};
const bj = (date: Date) =>
  new Date(date.getTime() + 28800000).toISOString().slice(0, 16);
const stamp = (s: string) => bj(new Date(s)).replace("T", " ");
function blank(): Draft {
  const start = bj(new Date());
  const end = new Date(start + "Z"),
    day = end.getUTCDate();
  end.setUTCMonth(end.getUTCMonth() + 1, 1);
  end.setUTCDate(
    Math.min(
      day,
      new Date(
        Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0),
      ).getUTCDate(),
    ),
  );
  return {
    title: "",
    type: "CHECKIN",
    iconId: null,
    startsAt: start,
    endsAt: end.toISOString().slice(0, 16),
    rules: {
      days: 7,
      dailyPoints: 1,
      completionPoints: 10,
      consecutive: false,
      categoryGoal: 2,
      episodeGoal: 5,
      secondsGoal: 600,
      minPercent: 100,
      participationPoints: 0,
      tiers: [
        { through: 1, points: 100 },
        { through: 3, points: 50 },
        { through: 10, points: 20 },
      ],
    },
  };
}
const post = (path: string, body: unknown) =>
  api(path, { method: "POST", body: JSON.stringify(body) });
async function upload(file: File) {
  if (!file.size || file.size > 10 * 1024 * 1024)
    throw Error("图标大小须在 10 MiB 以内");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const u = await post("/uploads", {
    filename: file.name,
    purpose: "AD_IMAGE",
    sizeBytes: file.size,
    sha256: bytesToHex(sha256(bytes)),
  });
  for (let i = 0; i < u.totalParts; i++) {
    const part = bytes.slice(i * u.chunkBytes, (i + 1) * u.chunkBytes);
    await api("/uploads/" + u.uploadId + "/parts/" + (i + 1), {
      method: "PUT",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Part-SHA256": bytesToHex(sha256(part)),
      },
      body: part,
    });
  }
  return (await post("/uploads/" + u.uploadId + "/complete", {}))
    .assetId as string;
}
const states: Record<string, string> = {
  DRAFT: "草稿",
  SUBMITTED: "待审核",
  REJECTED: "已驳回",
  OFFLINE: "已下架",
};
function status(t: Row) {
  if (t.status !== "PUBLISHED") return states[t.status];
  if (t.active) return "进行中";
  if (Date.parse(t.startsAt) > Date.now()) return "待开始";
  return t.type === "VIDEO" ? (t.settled ? "已结算" : "结算中") : "已结束";
}
function Description({ task: t }: { task: Row }) {
  const r = t.rules;
  if (t.type === "CHECKIN")
    return (
      <>
        {r.consecutive ? "连续" : "累计"}签到 {r.days} 天，每日 +{r.dailyPoints}
        ，完成 +{r.completionPoints} 积分
      </>
    );
  return (
    <>
      {[
        r.categoryGoal && r.categoryGoal + " 类",
        r.episodeGoal && r.episodeGoal + " 集",
        r.secondsGoal && r.secondsGoal + " 秒",
      ]
        .filter(Boolean)
        .join(" · ")}
      ，排名门槛 {r.minPercent}%<br />
      {r.tiers.map((x, i) => {
        const from = i ? r.tiers[i - 1].through + 1 : 1;
        return (
          <span key={i}>
            第 {from === x.through ? from : from + "–" + x.through} 名 +
            {x.points} 积分{" · "}
          </span>
        );
      })}
      参与奖 {r.participationPoints} 积分
    </>
  );
}
type Props = {
  version: number;
  permissions: string[];
  onDone: () => void;
  notify: (s: string) => void;
};
export default function Tasks({ version, permissions, onDone, notify }: Props) {
  const page = useAdminPage<Row>("/tasks", version);
  const write = permissions.includes("task:write"),
    review = permissions.includes("task:review");
  const [draft, set] = useState<Draft | null>(null),
    [editing, edit] = useState<Row | null>(null);
  const [busy, lock] = useState(false),
    [error, fail] = useState("");
  const r = draft?.rules;
  function open(t?: Row) {
    fail("");
    edit(t ?? null);
    set(
      t
        ? {
            title: t.title,
            type: t.type,
            iconId: t.iconId,
            rules: t.rules,
            startsAt: bj(new Date(t.startsAt)),
            endsAt: bj(new Date(t.endsAt)),
          }
        : blank(),
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function patch(p: Partial<Draft>) {
    set((old) => old && { ...old, ...p });
  }
  function rule(p: Partial<TaskRules>) {
    set((old) => old && { ...old, rules: { ...old.rules, ...p } });
  }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      await work();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    void run(async () => {
      const body = {
        ...draft,
        startsAt: new Date(draft.startsAt + ":00+08:00").toISOString(),
        endsAt: new Date(draft.endsAt + ":00+08:00").toISOString(),
        expectedVersion: editing?.version ?? 0,
      };
      if (body.startsAt >= body.endsAt) throw Error("结束时间须晚于开始时间");
      await api(editing ? "/tasks/" + editing.id : "/tasks", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      set(null);
      edit(null);
      onDone();
      notify("草稿已保存，请在任务列表提交审核");
    });
  }
  function decide(row: Row, action: string, label: string) {
    let note = "";
    if (action === "reject") {
      const text = window.prompt("请填写驳回原因");
      if (text === null) return;
      note = text.trim();
      if (!note) {
        fail("请填写驳回原因");
        return;
      }
    } else if (
      action !== "submit" &&
      !window.confirm(
        "确认" +
          label +
          "「" +
          row.title +
          "」？" +
          (action === "offline"
            ? "下架后停止参与，视频任务将提前结算。"
            : "上架后奖励规则不可修改。"),
      )
    )
      return;
    void run(async () => {
      await post("/tasks/" + row.id + "/" + action, {
        expectedVersion: row.version,
        note,
      });
      onDone();
      notify("任务已" + label);
    });
  }
  function number(key: keyof TaskRules, label: string, min = 0, max = 1000000) {
    return (
      <label>
        {label}
        <input
          type="number"
          required
          min={min}
          max={max}
          step="1"
          value={r![key] as number}
          onChange={(e) => rule({ [key]: Number(e.target.value) })}
        />
      </label>
    );
  }
  return (
    <div className="task-admin">
      {draft && r && (
        <section className="panel">
          <div className="section-title">
            <div>
              <h3>{editing ? "编辑任务" : "新建任务"}</h3>
              <p>
                有效期按北京时间计算，结束时刻不计入。每人每个任务只能完成一次。
              </p>
            </div>
            <button
              className="button subtle"
              disabled={busy}
              onClick={() => {
                set(null);
                fail("");
              }}
            >
              取消
            </button>
          </div>
          <form onSubmit={save}>
            <fieldset disabled={busy}>
              <div className="form-grid">
                <label>
                  任务名称
                  <input
                    required
                    maxLength={80}
                    placeholder="例如，七日追剧签到"
                    value={draft.title}
                    onChange={(e) => patch({ title: e.target.value })}
                  />
                </label>
                <label>
                  任务类型
                  <select
                    value={draft.type}
                    onChange={(e) =>
                      patch({ type: e.target.value as Draft["type"] })
                    }
                  >
                    <option value="CHECKIN">签到</option>
                    <option value="VIDEO">视频任务</option>
                  </select>
                </label>
                <label>
                  开始时间
                  <input
                    type="datetime-local"
                    required
                    value={draft.startsAt}
                    onChange={(e) => patch({ startsAt: e.target.value })}
                  />
                </label>
                <label>
                  结束时间
                  <input
                    type="datetime-local"
                    required
                    value={draft.endsAt}
                    onChange={(e) => patch({ endsAt: e.target.value })}
                  />
                </label>
              </div>
              <div className="task-upload">
                <div className="task-thumb">
                  {draft.iconId ? (
                    <AssetThumbnail id={draft.iconId} />
                  ) : draft.type === "CHECKIN" ? (
                    <CalendarCheck />
                  ) : (
                    <Clapperboard />
                  )}
                </div>
                <label>
                  任务图标 · GIF / PNG / JPEG，最大 10 MiB
                  <input
                    aria-label="上传任务图标"
                    type="file"
                    accept="image/gif,image/png,image/jpeg"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file)
                        void run(async () => {
                          patch({ iconId: await upload(file) });
                          notify("任务图标已上传");
                        });
                    }}
                  />
                </label>
                {draft.iconId && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => patch({ iconId: null })}
                  >
                    恢复默认图标
                  </button>
                )}
              </div>
              {draft.type === "CHECKIN" ? (
                <>
                  <h4>签到与积分</h4>
                  <div className="form-grid">
                    {number("days", "签到次数（天）", 1, 3660)}
                    {number("dailyPoints", "每次奖励（积分）", 1)}
                    {number("completionPoints", "任务完成奖励（积分）", 1)}
                    <label>
                      是否要求连续
                      <select
                        value={r.consecutive ? "yes" : "no"}
                        onChange={(e) =>
                          rule({ consecutive: e.target.value === "yes" })
                        }
                      >
                        <option value="no">否，累计签到</option>
                        <option value="yes">是，断签后重新累计</option>
                      </select>
                    </label>
                  </div>
                </>
              ) : (
                <>
                  <h4>观看目标</h4>
                  <p>
                    填 0
                    可停用单项目标，至少启用一项。各项完成比例等权计算，单项上限
                    100%。同分时先达到者优先。
                  </p>
                  <div className="form-grid">
                    {number("categoryGoal", "作品分类数", 0, 10000)}
                    {number("episodeGoal", "不同剧集数")}
                    {number("secondsGoal", "累计时长（秒）", 0, 31536000)}
                    {number("minPercent", "排名奖最低完成度（%）", 0, 100)}
                    {number(
                      "participationPoints",
                      "参与奖（积分，0 表示关闭）",
                    )}
                  </div>
                  <h4>排名奖励</h4>
                  <p>
                    按名次从高到低设置，结束后自动发放。未获排名奖的参与者可得参与奖。
                  </p>
                  {r.tiers.map((tier, i) => (
                    <div className="task-tier" key={i}>
                      <span>第 {i ? r.tiers[i - 1].through + 1 : 1} 名至</span>
                      {(["through", "points"] as const).map((k) => (
                        <label key={k}>
                          {k === "through" ? "截止名次" : "奖励积分"}
                          <input
                            type="number"
                            required
                            min={
                              k === "through" && i
                                ? r.tiers[i - 1].through + 1
                                : 1
                            }
                            max={1000000}
                            value={tier[k]}
                            onChange={(e) =>
                              rule({
                                tiers: r.tiers.map((x, j) =>
                                  i === j
                                    ? { ...x, [k]: Number(e.target.value) }
                                    : x,
                                ),
                              })
                            }
                          />
                        </label>
                      ))}
                      <button
                        type="button"
                        className="text-button"
                        disabled={r.tiers.length === 1}
                        onClick={() =>
                          rule({ tiers: r.tiers.filter((_, j) => i !== j) })
                        }
                      >
                        移除
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="button subtle"
                    disabled={r.tiers.length >= 50}
                    onClick={() =>
                      rule({
                        tiers: [
                          ...r.tiers,
                          {
                            through: (r.tiers.at(-1)?.through ?? 0) + 1,
                            points: 1,
                          },
                        ],
                      })
                    }
                  >
                    ＋ 添加奖励档
                  </button>
                </>
              )}
              <div className="task-save">
                <button className="button primary" disabled={busy}>
                  {busy ? "处理中…" : "保存草稿"}
                </button>
              </div>
            </fieldset>
          </form>
        </section>
      )}
      {error && (
        <p role="alert" className="task-error">
          {error}
        </p>
      )}
      <section className="panel">
        <div className="section-title">
          <div>
            <h3>任务列表</h3>
            <p>审核通过后按有效期开放。同类型任务的上架时段不能重叠。</p>
          </div>
          {write && !draft && (
            <button className="button primary" onClick={() => open()}>
              <Plus size={15} /> 新建任务
            </button>
          )}
        </div>
        {page.error && <p role="alert">{page.error}</p>}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>任务 / 类型</th>
                <th>规则与积分</th>
                <th>有效期 · 北京时间</th>
                <th>参与人数</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {page.data?.map((t) => (
                <tr key={t.id}>
                  <td>
                    <div className="title-cell">
                      <div className="task-thumb">
                        {t.iconId ? (
                          <AssetThumbnail id={t.iconId} />
                        ) : t.type === "CHECKIN" ? (
                          <CalendarCheck />
                        ) : (
                          <Clapperboard />
                        )}
                      </div>
                      <div className="task-name">
                        <b>{t.title}</b>
                        <small>
                          #{t.id}　{t.type === "CHECKIN" ? "签到" : "视频任务"}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td className="task-rules">
                    <Description task={t} />
                    {t.note && (
                      <div className="task-rejection">审核意见：{t.note}</div>
                    )}
                  </td>
                  <td>
                    {stamp(t.startsAt)}
                    <br />
                    {stamp(t.endsAt)}
                  </td>
                  <td>{t.participants}</td>
                  <td>
                    <span className={"badge " + t.status.toLowerCase()}>
                      <i />
                      {status(t)}
                    </span>
                  </td>
                  <td>
                    <div className="task-actions">
                      {write && ["DRAFT", "REJECTED"].includes(t.status) && (
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => open(t)}
                        >
                          编辑
                        </button>
                      )}
                      {write && t.status === "DRAFT" && (
                        <button
                          className="button subtle"
                          disabled={busy}
                          onClick={() => decide(t, "submit", "提交审核")}
                        >
                          提交审核
                        </button>
                      )}
                      {review && t.status === "SUBMITTED" && (
                        <>
                          <button
                            className="button primary"
                            disabled={busy}
                            onClick={() => decide(t, "approve", "审核并上架")}
                          >
                            审核并上架
                          </button>
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() => decide(t, "reject", "驳回")}
                          >
                            驳回
                          </button>
                        </>
                      )}
                      {review &&
                        t.status === "PUBLISHED" &&
                        Date.parse(t.endsAt) > Date.now() && (
                          <button
                            className="button danger"
                            disabled={busy}
                            onClick={() => decide(t, "offline", "下架")}
                          >
                            下架
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {page.data?.length === 0 && (
          <p className="task-empty">
            暂无任务{write ? "，点击「新建任务」开始配置。" : "。"}
          </p>
        )}
        <Pagination paging={page} label="用户任务" />
      </section>
    </div>
  );
}
