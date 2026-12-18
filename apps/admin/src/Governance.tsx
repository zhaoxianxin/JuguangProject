import React, { useEffect, useState } from "react";
import Pagination from "./Pagination";
import { useAdminPage } from "./usePagination";
type Props = {
  api: (p: string, o?: RequestInit) => Promise<any>;
  post: (p: string, b?: unknown) => Promise<any>;
  version: number;
  notify: (s: string) => void;
  onDone: () => void;
  actorId: string;
};
export default function Governance({
  api,
  post,
  version,
  notify,
  onDone,
  actorId,
}: Props) {
  const adminsPage = useAdminPage("/admin-users", version);
  const admins = adminsPage.data ?? [];
  const [roles, setRoles] = useState<any[]>([]),
    [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [role, setRole] = useState("editor");
  useEffect(() => {
    let active = true;
    api("/roles")
      .then((r) => {
        if (active) {
          setRoles(r);
        }
      })
      .catch((e) => {
        if (active) notify(e.message);
      });
    return () => {
      active = false;
    };
  }, [version]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await post("/admin-users", { username, password, roleCode: role });
      setUsername("");
      setPassword("");
      notify("团队账号已创建");
      onDone();
    } catch (e) {
      notify((e as Error).message);
    }
  }
  return (
    <>
      <section className="panel">
        <div className="section-title">
          <div>
            <h3>创建团队账号</h3>
            <p>密码仅在此处设置，不会写入操作日志。</p>
          </div>
        </div>
        <form onSubmit={submit} className="form-grid">
          <label>
            账号
            <input
              required
              value={username}
              pattern="[a-zA-Z][a-zA-Z0-9_-]{2,63}"
              onChange={(e) => setUsername(e.target.value)}
              placeholder="3—64 位字母、数字、下划线"
            />
          </label>
          <label>
            初始密码
            <input
              required
              type="password"
              minLength={16}
              maxLength={72}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
          </label>
          <label>
            角色
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              {roles.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <div style={{ alignSelf: "end" }}>
            <button className="button primary">创建账号</button>
          </div>
        </form>
      </section>
      <section className="panel">
        <h3>团队账号</h3>
        <table style={{ marginTop: 20 }}>
          <thead>
            <tr>
              <th>账号</th>
              <th>状态</th>
              <th>调整角色并启用</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {admins.map((a) => (
              <tr key={a.id}>
                <td>
                  {a.username}
                  {a.id === actorId ? "（当前账号）" : ""}
                </td>
                <td>{a.status === "ACTIVE" ? "可用" : "已禁用"}</td>
                <td>
                  <select
                    defaultValue=""
                    disabled={a.id === actorId}
                    onChange={async (e) => {
                      if (!e.target.value) return;
                      try {
                        await api("/admin-users/" + a.id, {
                          method: "PATCH",
                          body: JSON.stringify({
                            status: "ACTIVE",
                            roleCode: e.target.value,
                          }),
                        });
                        notify("角色已更新，目标账号需重新登录");
                        onDone();
                      } catch (e) {
                        notify((e as Error).message);
                      }
                    }}
                  >
                    <option value="">选择新角色</option>
                    {roles.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button
                    className="text-button"
                    disabled={a.id === actorId || a.status === "DISABLED"}
                    onClick={async () => {
                      if (confirm("禁用账号并撤销全部后台会话？"))
                        try {
                          await api("/admin-users/" + a.id, {
                            method: "PATCH",
                            body: JSON.stringify({
                              status: "DISABLED",
                              roleCode: "editor",
                            }),
                          });
                          notify("账号已禁用");
                          onDone();
                        } catch (e) {
                          notify((e as Error).message);
                        }
                    }}
                  >
                    禁用账号
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {adminsPage.error && (
          <p className="error-box" role="alert">
            {adminsPage.error}
          </p>
        )}
        <Pagination paging={adminsPage} label="团队账号" />
      </section>
      <div className="notice">
        编辑创建内容，审核员独立审阅，运营负责发布与账号治理。不能修改当前账号自己的角色或禁用自己。
      </div>
    </>
  );
}
