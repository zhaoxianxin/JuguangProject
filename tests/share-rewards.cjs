const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const js = ts.transpileModule(
  fs.readFileSync("apps/mobile/src/sharing/rewards.ts", "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  },
).outputText;
function native(platform, success) {
  const pending = new Map(),
    writes = [];
  const state = { uid: "8", online: true };
  const mocks = {
    "@react-native-async-storage/async-storage": {
      default: {
        getAllKeys: async () => [...pending.keys()],
        getItem: async (k) => pending.get(k),
        setItem: async (k, v) => pending.set(k, v),
        removeItem: async (k) => pending.delete(k),
      },
    },
    "react-native": {
      Platform: { OS: platform },
      Share: {
        sharedAction: "sharedAction",
        share: async (text) => ({
          action: success ? "sharedAction" : "dismissedAction",
          activityType: success ? "example.share" : null,
        }),
      },
    },
    expo: {
      requireOptionalNativeModule: () => ({
        shareText: async (text) => success,
      }),
    },
    "../api": {
      currentSession: () => ({ user: { id: state.uid } }),
      post: async (path, body) => {
        if (path.endsWith("complete")) {
          if (!state.online) throw new Error("offline");
          writes.push(body);
          return { credited: true };
        }
        return {
          ticket: "once",
          url: "https://example.test/s/AY62XQF9",
          inviteCode: "AY62XQF9",
        };
      },
    },
  };
  const api = {};
  new Function("exports", "require", js)(api, (name) => mocks[name]);
  return { api, writes, state, pending };
}
for (const platform of ["ios", "android"]) {
  test(platform + " cancellation never reports a share", async () => {
    const { api, writes, pending } = native(platform, false);
    assert.equal(await api.shareNatively("8"), "cancelled");
    assert.equal(writes.length, 0);
    assert.equal(pending.size, 0);
  });
  test(platform + " success sends the right event for one ticket", async () => {
    const { api, writes, pending } = native(platform, true);
    assert.equal(
      await api.shareNatively("8", { id: "1", title: "Example" }),
      "credited",
    );
    assert.deepEqual(writes, [
      {
        ticket: "once",
        event: platform === "ios" ? "COMPLETED" : "TARGET_SELECTED",
      },
    ]);
    assert.equal(pending.size, 0);
  });
}
test("lost connection retries only the original account and ticket", async () => {
  const { api, writes, state, pending } = native("android", true);
  state.online = false;
  assert.equal(await api.shareNatively("8"), "pending");
  state.uid = "9";
  state.online = true;
  assert.equal(await api.retryShareRewards("9"), false);
  assert.equal(writes.length, 0);
  state.uid = "8";
  assert.equal(await api.retryShareRewards("8"), true);
  assert.equal(await api.retryShareRewards("8"), false);
  assert.equal(pending.size, 0);
  assert.equal(writes.length, 1);
});
