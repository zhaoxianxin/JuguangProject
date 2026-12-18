const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  createTimeline,
  placeMessages,
} = require("../.local/mobile-core/community/timeline.js");
test("danmaku follows play, pause, speed, seek and driver detachment", () => {
  const timeline = createTimeline();
  const events = [];
  const off = timeline.watch((...value) => events.push(value));
  const detach = timeline.bind({
    pause: () => timeline.tick(timeline.ms, false, 2),
    seek: (ms, play) => timeline.tick(ms, play, 2),
  });
  timeline.driver.seek(1234, true);
  timeline.driver.pause();
  timeline.driver.seek(200, true);
  detach();
  off();
  timeline.tick(6000, true, 1);
  assert.deepEqual(events, [
    [0, false, 1],
    [1234, true, 2],
    [1234, false, 2],
    [200, true, 2],
    [200, false, 2],
  ]);
  assert.equal(timeline.driver, null);
});
test("only visible messages occupy lanes, six seconds apart at one speed", () => {
  const msg = (positionMs, status = "VISIBLE") => ({ positionMs, status });
  const items = [
    msg(0, "PENDING"),
    msg(100),
    msg(100),
    msg(200),
    msg(300),
    msg(6000),
    msg(6100),
  ];
  assert.deepEqual(
    placeMessages(items, 1).map((r) => r.start),
    [100, 6100],
  );
  assert.deepEqual(
    placeMessages(items, 3).map((r) => r.lane),
    [0, 1, 2, 0],
  );
});
