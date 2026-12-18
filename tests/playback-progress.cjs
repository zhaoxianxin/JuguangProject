const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const vm = require("node:vm");
const source = ts.transpileModule(
  fs.readFileSync("apps/mobile/src/data/playback-progress.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
function setup() {
  const calls = [],
    responses = [];
  class ApiError extends Error {
    code = "HISTORY_EPOCH_MISMATCH";
  }
  let id = "viewer",
    refreshed = 0,
    reset = 0;
  const api = async (_, init) => {
    calls.push(JSON.parse(init.body));
    return responses.length ? responses.shift()() : { accepted: true };
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require: (name) =>
      name === "../api"
        ? { api, currentSession: () => ({ user: { id } }) }
        : { ApiError },
  });
  const unwatch = exports.observeHistory(() => refreshed++);
  const save = exports.progressWriter(
    { playSessionId: "7", historyEpoch: "1" },
    () => reset++,
  );
  return {
    save,
    calls,
    responses,
    ApiError,
    unwatch,
    stats: () => [refreshed, reset],
    switchAccount: () => {
      id = "other";
    },
  };
}
test("pause, end and cleanup deduplicate; no progress crosses accounts", async () => {
  const w = setup();
  await Promise.all([w.save(0), w.save(1000), w.save(1000)]);
  w.unwatch();
  await w.save(2000);
  w.switchAccount();
  await w.save(3000);
  assert.deepEqual(
    w.calls.map((c) => [c.seq, c.positionMs]),
    [
      [1, 1000],
      [2, 2000],
    ],
  );
  assert.deepEqual(w.stats(), [1, 0]);
});
test("transient failure retries, rejected sessions stay excluded", async () => {
  const w = setup();
  w.responses.push(
    () => Promise.reject(Error("offline")),
    () => ({ accepted: true }),
    () => ({ accepted: false }),
  );
  for (const ms of [500, 500, 1000, 1500]) await w.save(ms);
  assert.deepEqual(
    w.calls.map((c) => c.seq),
    [1, 2, 3],
  );
  assert.deepEqual(w.stats(), [1, 0]);
});
test("a late response cannot disable newer progress; a cleared epoch resets once", async () => {
  const w = setup();
  let finish;
  w.responses.push(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const first = w.save(1000);
  await w.save(2000);
  finish({ accepted: false });
  await first;
  w.responses.push(() => Promise.reject(new w.ApiError()));
  await w.save(3000);
  await w.save(4000);
  assert.deepEqual(w.stats(), [1, 1]);
  assert.equal(w.calls.length, 3);
});
