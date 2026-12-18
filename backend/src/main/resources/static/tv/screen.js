const $ = (selector) => document.querySelector(selector),
  video = $("video"),
  form = $("form");
let hls,
  revision = 0,
  timer,
  active = false,
  duration = 0,
  attempt = 0;
async function send(path, data = {}) {
  const result = await fetch("api/" + path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  if (!result.ok) throw Error("连接已失效，请重新配对");
  return (await result.json()).data;
}
function stop(reason) {
  if (active) void send("leave").catch(() => {});
  active = false;
  attempt++;
  clearTimeout(timer);
  revision = 0;
  if (hls) hls.destroy();
  hls = null;
  video.pause();
  video.removeAttribute("src");
  video.load();
  $("#screen").hidden = true;
  $("#pair").hidden = false;
  $("#hint").textContent = reason;
  $("input").focus();
}
function play() {
  video
    .play()
    .then(() => {
      $("#start").hidden = true;
    })
    .catch(() => {
      $("#start").hidden = false;
      $("#start").focus();
    });
}
function apply(state) {
  if (state.revision === revision) return;
  revision = state.revision;
  if (Math.abs(video.currentTime - state.targetMs / 1000) > 0.35)
    video.currentTime = state.targetMs / 1000;
  if (state.paused) {
    video.pause();
    $("#start").hidden = true;
  } else play();
}
async function pulse(key) {
  if (!active || attempt !== key) return;
  try {
    const state = await send("pulse", {
      positionMs: Math.min(duration, Math.round(video.currentTime * 1000)),
      revision,
    });
    if (!active || attempt !== key) return;
    if (video.readyState >= 1) apply(state);
    timer = setTimeout(() => pulse(key), 1200);
  } catch {
    if (attempt === key) stop("投屏已结束，可重新连接");
  }
}
form.onsubmit = async (e) => {
  e.preventDefault();
  form.querySelector("button").disabled = true;
  try {
    const state = await send("pair", { code: $("input").value });
    $("input").value = "";
    $("#pair").hidden = true;
    $("#screen").hidden = false;
    $("#start").hidden = true;
    active = true;
    const key = ++attempt;
    duration = state.durationMs;
    $("#title").textContent = state.title + " · 第 " + state.episodeNo + " 集";
    const url = "api/stream/index.m3u8";
    video.onloadedmetadata = () => {
      if (active && key === attempt && revision === 0) apply(state);
    };
    // Some desktop browsers advertise native HLS without being able to play it.
    // Use the same MSE player as the mobile web preview whenever available.
    if (window.Hls && Hls.isSupported()) {
      hls = new Hls({
        startPosition: state.positionMs / 1000,
        maxBufferLength: 8,
        backBufferLength: 10,
      });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal && active && key === attempt) {
          console.warn("[TV] HLS playback failed", data.type, data.details);
          stop("播放已中止，请检查授权或网络");
        }
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl"))
      video.src = url;
    else return stop("此浏览器不支持 HLS，请使用其他设备");
    void pulse(key);
  } catch {
    stop("投屏码无效、已过期或尝试次数过多，请检查后重试");
  } finally {
    form.querySelector("button").disabled = false;
  }
};
$("#start").onclick = play;
$("#leave").onclick = () => stop("已断开投屏");
video.onended = () => stop("本集播放完毕");
video.onerror = () => {
  if (active) {
    console.warn(
      "[TV] Video playback failed",
      video.error?.code,
      video.error?.message,
    );
    stop("电视播放失败，请重新连接");
  }
};
window.addEventListener("pagehide", () => {
  if (active) navigator.sendBeacon("api/leave");
});
