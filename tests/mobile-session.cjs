const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  vm = require("node:vm"),
  ts = require("typescript");
const contracts = require("../.local/token-compiled/token-client.js");
const source = ts.transpileModule(
  fs.readFileSync("apps/mobile/src/api.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const pair = (name) => ({
  user: { id: "1" },
  accessToken: name,
  refreshToken: "rotate-" + name,
  expiresIn: 60,
});
const response = (status, data) =>
  new Response(JSON.stringify({ data }), { status });
function setup(refreshStatus = 200) {
  const retries = [],
    requests = [],
    writes = [];
  let stored = JSON.stringify(pair("old")),
    renewals = 0;
  const unavailable = () => {
    throw Error(
      "Calling the 'setValueWithKeyAsync' function has failed: 没有所需的授权。",
    );
  };
  const storage = {
    getItemAsync: async () => stored,
    setItemAsync: async (key, text) => {
      assert.equal(key, "juguang.session");
      writes.push(text);
      stored = text;
    },
    deleteItemAsync: async () => {
      stored = null;
    },
  };
  const modules = {
    "./config": { API_ORIGIN: "http://localhost" },
    "./nativeLogger": { nativeLoggingEnabled: false },
    "expo-secure-store": storage,
    "react-native": { Platform: { OS: "ios" } },
    "@juguang/contracts": contracts,
    "./network/retry": {
      networkFetch: async (url, init) => {
        if (url.endsWith("/auth/refresh")) {
          renewals++;
          return response(refreshStatus, pair("fresh"));
        }
        requests.push({
          url,
          body: init.body,
          key: init.headers.get("Idempotency-Key"),
        });
        return init.headers.get("Authorization") === "Bearer fresh"
          ? response(200, "ok")
          : response(401, {});
      },
    },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require: (id) => modules[id],
    setTimeout: (fn) => retries.push(fn),
  });
  return {
    app: exports,
    storage,
    unavailable,
    writes,
    requests,
    renewals: () => renewals,
    stored: () => stored,
    retry: async () => {
      for (const fn of retries.splice(0)) fn();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}
test("VIP playback and danmaku retry once after the same renewal even when Keychain cannot write", async () => {
  const f = setup();
  await f.app.restoreSession();
  const write = f.storage.setItemAsync;
  f.storage.setItemAsync = f.unavailable;
  const results = await Promise.all([
    f.app.post("/episodes/1/play-sessions", { deviceId: "test" }),
    f.app.post("/episodes/1/messages", {
      kind: "DANMAKU",
      body: "test",
      positionMs: 1000,
    }),
  ]);
  assert.deepEqual(results, ["ok", "ok"]);
  assert.equal(f.renewals(), 1);
  assert.equal(f.app.currentSession().accessToken, "fresh");
  assert.equal(f.requests.length, 4);
  for (const original of f.requests.slice(0, 2)) {
    assert.equal(
      f.requests.filter(
        (r) =>
          r.url === original.url &&
          r.key === original.key &&
          r.body === original.body,
      ).length,
      2,
    );
  }
  f.storage.setItemAsync = write;
  await f.retry();
  assert.equal(f.writes.length, 1);
  assert.equal(JSON.parse(f.stored()).accessToken, "fresh");
});
test("a write already in progress completes before logout deletes the session", async () => {
  const f = setup();
  await f.app.restoreSession();
  let unblock, started;
  const blocked = new Promise((resolve) => {
    started = resolve;
  });
  const write = f.storage.setItemAsync;
  f.storage.setItemAsync = async (...args) => {
    started();
    await new Promise((resolve) => {
      unblock = resolve;
    });
    await write(...args);
  };
  const request = f.app.api("/me");
  await blocked;
  const logout = f.app.saveSession(null);
  unblock();
  await logout;
  await assert.rejects(request, { status: 401 });
  assert.equal(f.stored(), null);
  assert.equal(f.app.currentSession(), null);
});
test("failed refresh persistence cannot recreate a session after logout", async () => {
  const f = setup();
  await f.app.restoreSession();
  const write = f.storage.setItemAsync;
  f.storage.setItemAsync = f.unavailable;
  await f.app.api("/me");
  f.storage.setItemAsync = write;
  await f.app.saveSession(null);
  await f.retry();
  assert.equal(f.stored(), null);
  assert.equal(f.app.currentSession(), null);
});
test("server rejection still requires login if local deletion fails", async () => {
  const f = setup(401);
  await f.app.restoreSession();
  f.storage.deleteItemAsync = f.unavailable;
  await assert.rejects(f.app.api("/me"), { code: "AUTH_EXPIRED" });
  assert.equal(f.app.currentSession(), null);
  assert.equal(f.requests.length, 1);
});
test("temporary read failure does not delete stored tokens or expose an unpersisted new login", async () => {
  const f = setup();
  f.storage.getItemAsync = f.unavailable;
  await f.app.restoreSession();
  assert.equal(JSON.parse(f.stored()).accessToken, "old");
  f.storage.setItemAsync = f.unavailable;
  await assert.rejects(f.app.saveSession(pair("new")), /无法安全保存登录信息/);
  assert.equal(f.app.currentSession(), null);
});
