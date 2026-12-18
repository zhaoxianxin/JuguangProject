import React, { useState } from "react";
import { Plus, X } from "lucide-react";
import { adminApi } from "./api";
import { useAdminPage } from "./usePagination";
import Pagination from "./Pagination";
type Row = Record<string, any>;
const initial = {
  code: "",
  name: "",
  kind: "SUBSCRIPTION",
  priceUsd: "9.90",
  credits: 0,
  appleProductId: "",
  googleProductId: "",
  googleBasePlanId: "monthly",
  enabled: false,
  expectedVersion: 0,
};
import { creditReasons as reasons } from "./creditReasons";
export default function Commerce({
  version,
  permissions,
  onDone,
  notify,
}: {
  version: number;
  permissions: string[];
  onDone: () => void;
  notify: (s: string) => void;
}) {
  const [tab, setTab] = useState("products"),
    [editing, setEditing] = useState<Row | null>(null),
    [form, setForm] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const paging = useAdminPage<Row>("/store/" + tab, version),
    write = permissions.includes("commerce:write");
  function edit(row: Row | null) {
    setError("");
    setEditing(row ?? {});
    setForm(
      row
        ? {
            code: row.code,
            name: row.name,
            kind: row.kind,
            priceUsd: String(row.price_usd),
            credits: row.credits,
            appleProductId: row.apple_product_id ?? "",
            googleProductId: row.google_product_id ?? "",
            googleBasePlanId: row.google_base_plan_id ?? "",
            enabled: !!row.enabled,
            expectedVersion: row.version,
          }
        : initial,
    );
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await adminApi(
        "/store/products" + (editing?.id ? "/" + editing.id : ""),
        {
          method: editing?.id ? "PATCH" : "POST",
          body: JSON.stringify({
            ...form,
            priceUsd: Number(form.priceUsd),
            credits: Number(form.credits),
          }),
        },
      );
      setEditing(null);
      notify("商品已保存；商店价格与上架状态需在各商店后台设置");
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const field = (key: keyof typeof initial, value: any) =>
    setForm((f) => ({ ...f, [key]: value }));
  return (
    <>
      <div className="section-title">
        <div>
          <h2>订阅与商品</h2>
          <p>关联 App Store / Google Play 商品，查看到账记录与积分流水。</p>
        </div>
        {tab === "products" && write && (
          <button className="button" onClick={() => edit(null)}>
            <Plus size={16} />
            新增商品
          </button>
        )}
      </div>
      <div className="filter-bar">
        {[
          ["products", "商品配置"],
          ["purchases", "购买与订阅"],
          ["credits", "积分流水"],
        ].map(([key, title]) => (
          <button
            key={key}
            className={"button " + (tab === key ? "" : "subtle")}
            onClick={() => setTab(key)}
          >
            {title}
          </button>
        ))}
      </div>
      {paging.error && (
        <p role="alert" className="error">
          {paging.error}
        </p>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {(tab === "products"
                ? [
                    "商品",
                    "类型 / 权益",
                    "美元参考价",
                    "App Store 商品",
                    "Google Play 商品 / 方案",
                    "状态",
                    "操作",
                  ]
                : tab === "purchases"
                  ? [
                      "订单",
                      "用户",
                      "商品",
                      "商店",
                      "权益",
                      "交易状态",
                      "环境",
                      "创建时间",
                    ]
                  : ["流水", "用户", "类型", "积分变动", "变动后余额", "时间"]
              ).map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paging.data?.map((row) => (
              <tr key={row.id}>
                {tab === "products" ? (
                  <>
                    <td>
                      <b>{row.name}</b>
                      <small>{row.code}</small>
                    </td>
                    <td>
                      {row.kind === "SUBSCRIPTION"
                        ? "月度会员"
                        : `${row.credits} 积分`}
                    </td>
                    <td>${Number(row.price_usd).toFixed(2)}</td>
                    <td>{row.apple_product_id || "未关联"}</td>
                    <td>
                      {row.google_product_id || "未关联"}
                      {row.google_product_id &&
                        row.kind === "SUBSCRIPTION" &&
                        row.google_base_plan_id && (
                          <span>（{row.google_base_plan_id}）</span>
                        )}
                    </td>
                    <td>
                      <span
                        className={
                          "badge " + (row.enabled ? "published" : "offline")
                        }
                      >
                        {row.enabled ? "已启用" : "未启用"}
                      </span>
                    </td>
                    <td>
                      {write && (
                        <button
                          className="text-button"
                          onClick={() => edit(row)}
                        >
                          编辑
                        </button>
                      )}
                    </td>
                  </>
                ) : tab === "purchases" ? (
                  <>
                    <td>#{row.id}</td>
                    <td>#{row.user_id}</td>
                    <td>{row.name}</td>
                    <td>
                      {row.platform === "APPLE" ? "App Store" : "Google Play"}
                    </td>
                    <td>
                      {row.expires_at
                        ? "有效期至 " +
                          new Date(row.expires_at).toLocaleString()
                        : `${row.credits_granted} 积分`}
                    </td>
                    <td>
                      {row.revoked
                        ? "已撤销 / 退款"
                        : row.completed
                          ? "已到账并确认"
                          : "已到账，待商店确认"}
                    </td>
                    <td>{row.environment}</td>
                    <td>{new Date(row.created_at).toLocaleString()}</td>
                  </>
                ) : (
                  <>
                    <td>#{row.id}</td>
                    <td>#{row.user_id}</td>
                    <td>{reasons[row.reason] || row.reason}</td>
                    <td
                      style={{ color: row.delta < 0 ? "#e27272" : "#48ad92" }}
                    >
                      {row.delta > 0 ? "+" : ""}
                      {row.delta}
                    </td>
                    <td>{row.balance_after}</td>
                    <td>{new Date(row.created_at).toLocaleString()}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {paging.data?.length === 0 && <div className="empty">暂无记录</div>}
      </div>
      <Pagination
        paging={paging}
        label={
          tab === "products"
            ? "商品列表"
            : tab === "purchases"
              ? "购买列表"
              : "积分流水"
        }
      />
      {editing && (
        <div
          className="preview-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setEditing(null);
          }}
        >
          <form
            className="preview-player commerce-modal"
            onSubmit={save}
            role="dialog"
            aria-modal="true"
            aria-label={editing.id ? "编辑商品" : "新增商品"}
          >
            <div className="modal-header">
              <div>
                <h3>{editing.id ? "编辑商品" : "新增商品"}</h3>
                <p>商品 ID 必须与商店后台完全一致。</p>
              </div>
              <button
                type="button"
                className="icon-button"
                disabled={busy}
                onClick={() => setEditing(null)}
                aria-label="关闭"
              >
                <X size={20} />
              </button>
            </div>
            <div className="commerce-modal-body">
              <div className="form-grid">
                <label>
                  商品编号
                  <input
                    required
                    maxLength={64}
                    value={form.code}
                    onChange={(e) => field("code", e.target.value)}
                  />
                </label>
                <label>
                  商品名称
                  <input
                    required
                    maxLength={100}
                    value={form.name}
                    onChange={(e) => field("name", e.target.value)}
                  />
                </label>
                <label>
                  商品类型
                  <select
                    value={form.kind}
                    onChange={(e) => {
                      field("kind", e.target.value);
                      field("credits", e.target.value === "CREDITS" ? 100 : 0);
                      field(
                        "priceUsd",
                        e.target.value === "CREDITS" ? "1.00" : "9.90",
                      );
                    }}
                  >
                    <option value="SUBSCRIPTION">自动续费月度会员</option>
                    <option value="CREDITS">消耗型积分商品</option>
                  </select>
                </label>
                <label>
                  美元参考价格
                  <input
                    required
                    type="number"
                    min="0.01"
                    max="99999"
                    step="0.01"
                    value={form.priceUsd}
                    onChange={(e) => field("priceUsd", e.target.value)}
                  />
                </label>
                {form.kind === "CREDITS" && (
                  <label>
                    到账积分
                    <input
                      required
                      type="number"
                      min="1"
                      max="1000000"
                      step="1"
                      value={form.credits}
                      onChange={(e) => field("credits", Number(e.target.value))}
                    />
                  </label>
                )}
                <label className="span-two">
                  App Store 产品 ID
                  <input
                    maxLength={180}
                    value={form.appleProductId}
                    placeholder="填写 App Store Connect 中的产品 ID"
                    onChange={(e) => field("appleProductId", e.target.value)}
                  />
                </label>
                <label>
                  Google Play 产品 ID
                  <input
                    maxLength={180}
                    value={form.googleProductId}
                    onChange={(e) => field("googleProductId", e.target.value)}
                  />
                </label>
                {form.kind === "SUBSCRIPTION" && (
                  <label>
                    Google 基础方案 ID
                    <input
                      maxLength={100}
                      value={form.googleBasePlanId}
                      onChange={(e) =>
                        field("googleBasePlanId", e.target.value)
                      }
                    />
                  </label>
                )}
                <label>
                  启用状态
                  <select
                    value={String(form.enabled)}
                    onChange={(e) =>
                      field("enabled", e.target.value === "true")
                    }
                  >
                    <option value="false">未启用</option>
                    <option value="true">启用购买</option>
                  </select>
                </label>
              </div>
              <p className="commerce-help">
                这里保存商品关联，不会创建商店商品或修改商店价格。曾启用或已有交易后，类型、到账积分与商店映射不可修改，请新建商品，避免历史交易错账。
              </p>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
            </div>
            <div className="modal-footer">
              <button
                className="button subtle"
                type="button"
                disabled={busy}
                onClick={() => setEditing(null)}
              >
                取消
              </button>
              <button className="button" type="submit" disabled={busy}>
                {busy ? "保存中…" : "保存商品"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
