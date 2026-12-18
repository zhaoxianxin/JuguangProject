const $ = (selector) => document.querySelector(selector),
  video = $("video"),
  form = $("form");
let hls,
  revision = 0,
  timer,
  active = false,
  duration = 0,
  attempt = 0,
  episodeId = "",
  advancing = false,
  ended = false;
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
  advancing = false;
  ended = false;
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
  ended = state.ended;
  $("#status").textContent = state.ended
    ? {
        SERIES_END: "本剧已播完",
        LOCKED: "下一集尚未解锁，请在 App 查看解锁权益",
        UNAVAILABLE: "下一集暂不可播放",
        DISABLED: "本集播放完毕，自动连播已关闭",
      }[state.endReason] || "本集播放完毕"
    : "";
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
    if (state.episodeId !== episodeId) return load(state);
    if (video.readyState >= 1) apply(state);
    timer = setTimeout(() => pulse(key), 1200);
  } catch {
    if (attempt === key) stop("投屏已结束，可重新连接");
  }
}
function load(state) {
  const key = ++attempt;
  clearTimeout(timer);
  if (hls) hls.destroy();
  hls = null;
  revision = 0;
  ended = false;
  episodeId = state.episodeId;
  duration = state.durationMs;
  $("#start").hidden = true;
  $("#status").textContent = "";
  $("#title").textContent = state.title + " · 第 " + state.episodeNo + " 集";
  const url = "api/stream/" + episodeId + "/index.m3u8";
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
}
form.onsubmit = async (e) => {
  e.preventDefault();
  form.querySelector("button").disabled = true;
  try {
    const state = await send("pair", { code: $("input").value });
    $("input").value = "";
    $("#pair").hidden = true;
    $("#screen").hidden = false;
    active = true;
    load(state);
  } catch {
    stop("投屏码无效、已过期或尝试次数过多，请检查后重试");
  } finally {
    form.querySelector("button").disabled = false;
  }
};
$("#start").onclick = play;
$("#leave").onclick = () => stop("已断开投屏");
video.onended = async () => {
  if (!active || advancing || ended) return;
  advancing = true;
  const key = ++attempt;
  clearTimeout(timer);
  try {
    const state = await send("next", { episodeId });
    if (!active || key !== attempt) return;
    if (state.episodeId !== episodeId) load(state);
    else {
      apply(state);
      void pulse(key);
    }
  } catch {
    if (active && key === attempt) stop("暂时无法继续播放，请重新连接");
  } finally {
    if (active) advancing = false;
  }
};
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
