import React, { useEffect, useRef, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Coins,
  Crown,
  LogOut,
  ScrollText,
  Search,
  Trash2,
  UserRoundPen,
  X,
} from "lucide-react";
import { adminApi } from "./api";
import { useAdminPage } from "./usePagination";
import Pagination from "./Pagination";
import { creditReasons } from "./creditReasons";
import "./accounts.css";

type Account = {
  id: string;
  nickname: string;
  status: "ACTIVE" | "BANNED" | "DELETION_PENDING" | "DELETED";
  version: number;
  admin_note: string | null;
  identity_type: string;
  invite_code: string | null;
  created_at: string;
  last_login: string | null;
  sessions: number;
  balance: number;
  manual_until: string | null;
  store_until: string | null;
};
const statuses = {
  ACTIVE: "正常",
  BANNED: "已禁用",
  DELETION_PENDING: "注销中",
  DELETED: "已删除",
};
const actions = {
  PROFILE: ["编辑资料", UserRoundPen, "保存资料"],
  CREDIT: ["调整积分", Coins, "确认调整"],
  MEMBERSHIP: ["修改会员", Crown, "保存会员"],
  LEDGER: ["积分流水", ScrollText, "关闭"],
  DISABLE: ["禁用账户", Ban, "确认禁用"],
  ENABLE: ["启用账户", CheckCircle2, "确认启用"],
  DELETE: ["删除账户", Trash2, "确认删除"],
  LOGOUT: ["退出所有设备", LogOut, "确认退出"],
} as const;
type Action = keyof typeof actions;
const warnings: Partial<Record<Action, string>> = {
  DISABLE:
    "该账户将立即退出所有设备，无法再登录或播放。积分、历史和会员有效期保留。",
  ENABLE: "用户将可以重新登录。之前的登录和播放会话不会恢复。",
  DELETE:
    "将永久清除个人资料、分享码、收藏、观看进度及互动内容，无法恢复。保留交易、积分和审计记录。此操作不会取消商店自动续费。",
  LOGOUT: "将撤销所有设备上的登录、播放和投屏会话。用户可重新登录。",
};
type Props = {
  version: number;
  onDone: () => void;
  notify: (text: string) => void;
};
const date = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "—";
function localTime(d: Date) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function until(row: Account) {
  return [row.manual_until, row.store_until]
    .filter((v): v is string => !!v)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}
function Ledger({ row, version }: { row: Account; version: number }) {
  const paging = useAdminPage<{
    id: string;
    reason: string;
    delta: number;
    balance_after: number;
    created_at: string;
    adjustment_note: string | null;
    operator_name: string | null;
  }>("/accounts/" + row.id + "/credits", version);
  return (
    <>
      <div className="account-table">
        <table>
          <thead>
            <tr>
              <th>发生时间</th>
              <th>类型 / 经办人</th>
              <th>变动</th>
              <th>余额</th>
              <th>操作原因</th>
            </tr>
          </thead>
          <tbody>
            {paging.data?.map((entry) => (
              <tr key={entry.id}>
                <td>{date(entry.created_at)}</td>
                <td>
                  {creditReasons[entry.reason] ?? entry.reason}
                  <small>{entry.operator_name}</small>
                </td>
                <td
                  className={entry.delta > 0 ? "account-plus" : "account-minus"}
                >
                  {entry.delta > 0 ? "+" : ""}
                  {entry.delta}
                </td>
                <td>{entry.balance_after}</td>
                <td className="account-wrap">{entry.adjustment_note || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paging.error ? (
        <p role="alert" className="error-box">
          {paging.error}
        </p>
      ) : (
        !paging.data?.length && (
          <p className="empty">{paging.data ? "暂无积分流水" : "正在加载…"}</p>
        )
      )}
      <Pagination paging={paging} label="账户积分流水" />
    </>
  );
}

function AccountDialog({
  row,
  action,
  close,
  version,
  notify,
  onDone,
}: Props & { row: Account; action: Action; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [name, setName] = useState(row.nickname),
    [note, setNote] = useState(row.admin_note ?? ""),
    [reason, setReason] = useState("");
  const [direction, setDirection] = useState(1),
    [amount, setAmount] = useState("");
  const [vip, setVip] = useState(!!row.manual_until),
    [expiry, setExpiry] = useState(
      row.manual_until ? localTime(new Date(row.manual_until)) : "",
    );
  const [title, Icon, submit] = actions[action];
  const warning = warnings[action];
  const danger =
    action === "DELETE" ||
    action === "DISABLE" ||
    action === "LOGOUT" ||
    (action === "CREDIT" && direction < 0);
  const delta = direction * Number(amount);
  const invalidBalance = delta < 0 && row.balance + delta < 0;
  const retry = useRef({ body: "", key: "" });
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  function extend(days: number) {
    const base = Math.max(
      Date.now(),
      row.manual_until ? Date.parse(row.manual_until) : 0,
      row.store_until ? Date.parse(row.store_until) : 0,
    );
    setExpiry(localTime(new Date(base + days * 86400000)));
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || action === "LEDGER") return;
    if (
      action === "CREDIT" &&
      (invalidBalance || !Number.isSafeInteger(delta) || !delta)
    )
      return setError("请核对调整数量与余额");
    if (action === "MEMBERSHIP" && vip && !(Date.parse(expiry) > Date.now()))
      return setError("请选择未来的到期时间");
    if (action === "PROFILE" && !name.trim()) return setError("请输入昵称");
    if (action !== "PROFILE" && !reason.trim())
      return setError("请填写操作原因");
    setBusy(true);
    setError("");
    try {
      const body = JSON.stringify({
        action,
        expectedVersion: row.version,
        reason: reason.trim(),
        ...(warning ? { confirmed: true } : {}),
        ...(action === "PROFILE"
          ? { nickname: name.trim(), note: note.trim() }
          : {}),
        ...(action === "CREDIT" ? { delta, expectedBalance: row.balance } : {}),
        ...(action === "MEMBERSHIP"
          ? {
              membership: vip ? "VIP" : "NORMAL",
              expiresAt: vip ? new Date(expiry).toISOString() : null,
            }
          : {}),
      });
      if (retry.current.body !== body)
        retry.current = { body, key: crypto.randomUUID() };
      await adminApi("/accounts/" + row.id + "/actions", {
        method: "POST",
        headers: { "Idempotency-Key": retry.current.key },
        body,
      });
      onDone();
      close();
      notify(
        action === "CREDIT"
          ? "积分调整成功，余额 " + (row.balance + delta)
          : title + "成功",
      );
    } catch (ex) {
      setError((ex as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className={
        "account-dialog " + (action === "LEDGER" ? "account-wide" : "")
      }
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <button
        type="button"
        className="icon-button account-close"
        aria-label="关闭"
        disabled={busy}
        onClick={close}
      >
        <X size={19} />
      </button>
      <header className="package-delete-heading">
        <span
          className={"package-delete-icon " + (danger ? "" : "account-icon")}
        >
          <Icon size={22} />
        </span>
        <div>
          <h3>{title}</h3>
          <p>
            {row.nickname} · ID {row.id}
          </p>
        </div>
      </header>
      {action === "LEDGER" ? (
        <Ledger row={row} version={version} />
      ) : (
        <form onSubmit={save}>
          <fieldset disabled={busy} className="account-fields">
            {warning && (
              <div
                className={danger ? "package-delete-notice" : "account-info"}
              >
                <p>{warning}</p>
              </div>
            )}
            {action === "PROFILE" && (
              <>
                <label>
                  昵称
                  <input
                    required
                    maxLength={64}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label>
                  内部备注
                  <textarea
                    placeholder="仅账户管理人员可见，最多 300 字"
                    maxLength={300}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
                <div className="account-info">
                  注册时间　{date(row.created_at)}
                  <br />
                  最近登录　{date(row.last_login)} · {row.sessions} 个有效会话
                  <br />
                  分享码　{row.invite_code || "尚未生成"}
                </div>
              </>
            )}
            {action === "CREDIT" && (
              <>
                <div className="account-switch">
                  {[1, -1].map((n) => (
                    <button
                      key={n}
                      aria-pressed={direction === n}
                      type="button"
                      onClick={() => setDirection(n)}
                    >
                      {n === 1 ? "增加积分" : "扣除积分"}
                    </button>
                  ))}
                </div>
                <label>
                  调整数量
                  <input
                    required
                    type="number"
                    min="1"
                    max="1000000"
                    step="1"
                    placeholder="输入正整数"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <div className="account-balance">
                  <div>
                    当前余额<strong>{row.balance}</strong>
                  </div>
                  <span>→</span>
                  <div>
                    调整后余额
                    <strong
                      className={danger ? "account-minus" : "account-plus"}
                    >
                      {row.balance + delta}
                    </strong>
                  </div>
                </div>
                {invalidBalance && (
                  <div role="alert" className="account-minus">
                    扣除积分不能超过当前可用余额
                  </div>
                )}
              </>
            )}
            {action === "MEMBERSHIP" && (
              <>
                <div className="account-info">
                  商店订阅　
                  {row.store_until
                    ? "有效至 " + date(row.store_until)
                    : "暂无有效订阅"}
                  <br />
                  后台赠送　
                  {row.manual_until ? "有效至 " + date(row.manual_until) : "无"}
                </div>
                <label>
                  会员类型
                  <select
                    value={vip ? "VIP" : "NORMAL"}
                    onChange={(e) => {
                      const grant = e.target.value === "VIP";
                      setVip(grant);
                      if (grant && !expiry) extend(30);
                    }}
                  >
                    <option value="NORMAL">
                      {row.store_until ? "仅保留商店订阅" : "普通用户"}
                    </option>
                    <option value="VIP">赠送 VIP 会员</option>
                  </select>
                </label>
                {vip && (
                  <>
                    <label>
                      赠送到期时间
                      <input
                        type="datetime-local"
                        required
                        value={expiry}
                        onChange={(e) => setExpiry(e.target.value)}
                      />
                    </label>
                    <div className="account-presets">
                      {[30, 90, 365].map((d) => (
                        <button
                          key={d}
                          type="button"
                          className="button subtle"
                          onClick={() => extend(d)}
                        >
                          +{d} 天
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <small>
                  快捷天数从当前有效期结束时算起。商店订阅和赠送权益取较晚到期时间，撤回赠送不影响付费订阅。
                </small>
              </>
            )}
            {action !== "PROFILE" && (
              <label>
                操作原因
                <textarea
                  required
                  maxLength={300}
                  placeholder="仅用于后台核查，最多 300 字"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            )}
          </fieldset>
          {error && (
            <div role="alert" className="error-box">
              {error}
            </div>
          )}
          <div className="package-form-footer">
            <button
              type="button"
              className="button subtle"
              disabled={busy}
              onClick={close}
            >
              取消
            </button>
            <button
              type="submit"
              className={
                "button " + (danger ? "package-delete-button" : "primary")
              }
              disabled={
                busy ||
                invalidBalance ||
                (action === "MEMBERSHIP" && !vip && !row.manual_until)
              }
            >
              {busy ? "提交中…" : submit}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

export default function Accounts(props: Props) {
  const [text, setText] = useState(""),
    [keyword, setKeyword] = useState(""),
    [status, setStatus] = useState(""),
    [membership, setMembership] = useState("");
  const [active, setActive] = useState<{ row: Account; action: Action } | null>(
    null,
  );
  const paging = useAdminPage<Account>("/accounts", props.version, {
    keyword,
    status,
    membership,
  });
  function open(row: Account, action: Action) {
    setActive({ row, action });
  }
  return (
    <section className="accounts">
      <div className="account-panel">
        <form
          className="account-filters"
          onSubmit={(e) => {
            e.preventDefault();
            if (keyword === text.trim()) props.onDone();
            setKeyword(text.trim());
          }}
        >
          <input
            aria-label="搜索账户"
            type="search"
            placeholder="用户 ID、昵称或分享码"
            maxLength={64}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (!e.target.value) setKeyword("");
            }}
          />
          <select
            aria-label="账户状态"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">未删除账户</option>
            {Object.entries(statuses).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            aria-label="筛选会员"
            value={membership}
            onChange={(e) => setMembership(e.target.value)}
          >
            <option value="">全部会员类型</option>
            <option value="NORMAL">普通用户</option>
            <option value="VIP">全部 VIP</option>
            <option value="MANUAL">后台赠送</option>
            <option value="STORE">商店订阅</option>
          </select>
          <button className="button dark">
            <Search size={14} />
            查询
          </button>
          <button
            className="button subtle"
            type="button"
            onClick={() => {
              setKeyword("");
              setText("");
              setStatus("");
              setMembership("");
              paging.setPage(1);
            }}
          >
            重置
          </button>
        </form>
        {paging.error ? (
          <p className="error-box" role="alert">
            {paging.error}
          </p>
        ) : (
          <div className="account-table">
            <table>
              <thead>
                <tr>
                  {[
                    "用户 / ID",
                    "状态",
                    "会员权益",
                    "积分余额",
                    "最近登录",
                    "操作",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paging.data?.map((row) => {
                  const mutable =
                    row.status === "ACTIVE" || row.status === "BANNED";
                  const end = until(row);
                  return (
                    <tr key={row.id}>
                      <td>
                        <div className="account-who">
                          <span className="avatar">
                            {Array.from(row.nickname)[0]}
                          </span>
                          <div>
                            <b title={row.nickname}>{row.nickname}</b>
                            <small>
                              #{row.id}{" "}
                              {row.identity_type && " · " + row.identity_type}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span
                          className={
                            "badge " +
                            (row.status === "ACTIVE"
                              ? "published"
                              : row.status === "BANNED"
                                ? "rejected"
                                : "")
                          }
                        >
                          <i />
                          {statuses[row.status]}
                        </span>
                      </td>
                      <td>
                        {end && row.status !== "DELETED" ? (
                          <>
                            <span className="account-vip">
                              <Crown size={13} />
                              VIP ·{" "}
                              {row.store_until
                                ? row.manual_until
                                  ? "订阅 + 赠送"
                                  : "商店订阅"
                                : "后台赠送"}
                            </span>
                            <small>至 {date(end)}</small>
                          </>
                        ) : row.status === "DELETED" ? (
                          "—"
                        ) : (
                          "普通用户"
                        )}
                      </td>
                      <td>
                        <button
                          className="text-button account-money"
                          title="查看积分流水"
                          aria-label={"积分流水 " + row.nickname}
                          onClick={() => open(row, "LEDGER")}
                        >
                          {row.balance.toLocaleString()}
                          <ScrollText size={13} />
                        </button>
                      </td>
                      <td>
                        {date(row.last_login)}
                        <small>
                          {row.sessions
                            ? row.sessions + " 个有效会话"
                            : "未登录"}
                        </small>
                      </td>
                      <td>
                        {mutable ? (
                          <div className="account-actions">
                            <button
                              className="text-button"
                              onClick={() => open(row, "PROFILE")}
                            >
                              编辑
                            </button>
                            <button
                              className="text-button"
                              onClick={() => open(row, "CREDIT")}
                            >
                              调整积分
                            </button>
                            <button
                              className="text-button"
                              onClick={() => open(row, "MEMBERSHIP")}
                            >
                              会员
                            </button>
                            {row.status === "ACTIVE" ? (
                              <button
                                className="text-button danger"
                                onClick={() => open(row, "DISABLE")}
                              >
                                禁用
                              </button>
                            ) : (
                              <button
                                className="text-button account-plus"
                                onClick={() => open(row, "ENABLE")}
                              >
                                启用
                              </button>
                            )}
                            <button
                              className="text-button danger"
                              onClick={() => open(row, "DELETE")}
                            >
                              删除
                            </button>
                          </div>
                        ) : (
                          <small>
                            {row.status === "DELETED"
                              ? "仅保留账务记录"
                              : "等待注销处理"}
                          </small>
                        )}
                        {mutable && row.sessions > 0 && (
                          <button
                            className="text-button account-logout"
                            onClick={() => open(row, "LOGOUT")}
                          >
                            退出所有设备
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!paging.data?.length && (
              <p className="empty">
                {paging.data ? "没有符合条件的账户" : "正在加载账户…"}
              </p>
            )}
          </div>
        )}
        <Pagination paging={paging} label="账户管理" />
      </div>
      {active && (
        <AccountDialog {...props} {...active} close={() => setActive(null)} />
      )}
    </section>
  );
}
