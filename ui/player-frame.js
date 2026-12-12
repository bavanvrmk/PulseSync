"use strict";
(() => {
  if (location.origin !== "https://player.pulsesync.studio" || window === parent) return;
  const appOrigin = "https://app.pulsesync.studio";
  let player, ready = false, playlist = false;
  function report(event, error) {
    const state = ready ? player.getPlayerState() : -1;
    parent.postMessage({event, error, state: state ?? -1, id: ready ? player.getVideoData()?.video_id : "",
      time: ready ? player.getCurrentTime() || 0 : 0, duration: ready ? player.getDuration() || 0 : 0,
      speed: ready ? player.getPlaybackRate() : 1,
      list: ready && playlist ? player.getPlaylist()?.slice(0, 64) : undefined}, appOrigin);
  }
  addEventListener("message", e => {
    if (!ready || e.origin !== appOrigin || e.source !== parent || !e.data) return;
    const {command, value} = e.data;
    switch (command) {
      case "mute": case "unMute": case "playVideo": case "pauseVideo": case "stopVideo":
        player[command](); break;
      case "setPlaybackRate":
        if ([0.75, 1, 1.25].includes(value) && player.getAvailablePlaybackRates().includes(value))
          player.setPlaybackRate(value);
        break;
      case "seekTo":
        if (Number.isFinite(value) && value >= 0) player.seekTo(value, true);
        break;
      case "cueVideoById": case "loadVideoById":
        if (value && /^[\w-]{11}$/.test(value.videoId) && Number.isFinite(value.startSeconds))
          player[command]({videoId:value.videoId, startSeconds:value.startSeconds});
        break;
      case "cuePlaylist":
        if (typeof value === "string" && /^[\w-]{2,100}$/.test(value)) {
          playlist = true;
          player.cuePlaylist({listType:"playlist", list:value});
        }
        break;
    }
  });
  window.onYouTubeIframeAPIReady = () => {
    player = new YT.Player("video", {playerVars:{playsinline:1, controls:0, disablekb:1, origin:location.origin},
      events:{
        onReady: () => { ready = true; report("ready"); },
        onStateChange: () => report("state"),
        onAutoplayBlocked: () => report("blocked"),
        onError: e => report("error", e.data)
      }});
  };
  setInterval(() => { if (ready && (playlist || player.getPlayerState() === 1)) report("sample"); }, 200);
  const sdk = document.createElement("script");
  sdk.src = "https://www.youtube.com/iframe_api";
  sdk.onerror = () => report("error", 0);
  document.head.append(sdk);
})();
