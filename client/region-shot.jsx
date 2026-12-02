/**
 * 框选截图：共享当前标签页后，页面（半透明遮罩下）依旧是真实画面，用户直接在上面拉框，
 * 确认时从共享流的当前帧裁出选区——不显示实时镜像，所以不会出现「画面套画面」。
 * 只做「视口坐标 → 视频像素」的等比换算。
 */
import { useEffect, useRef, useState } from "react";

const HINT = {
  position: "absolute", left: 0, right: 0, top: 0, padding: "10px 16px", fontSize: 13,
  color: "#e6edf3", background: "rgba(8,10,14,.78)", display: "flex", gap: 12, alignItems: "center",
};

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function RegionShot({ stream, onConfirm, onCancel, surface }) {
  const videoRef = useRef(null);
  const pending = useRef(null);
  const [box, setBox] = useState(null);
  const [drag, setDrag] = useState(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [capturing, setCapturing] = useState(false);
  const [failed, setFailed] = useState(false);
  const mismatch = surface && surface !== "browser";

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) return undefined;
    video.srcObject = stream;
    video.play().catch(() => {});
    return () => {
      video.srcObject = null;
      for (const track of stream.getTracks()) track.stop();
    };
  }, [stream]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  function down(event) {
    // 顶栏里的按钮/文字不参与框选，否则点「用这块」会把选区重置成 0×0。
    if (event.target?.closest?.('[data-role="bar"]')) return;
    setDrag({ x: event.clientX, y: event.clientY });
    setBox({ x: event.clientX, y: event.clientY, w: 0, h: 0 });
  }

  function move(event) {
    if (!drag) return;
    const x = clamp(event.clientX, 0, window.innerWidth);
    const y = clamp(event.clientY, 0, window.innerHeight);
    setBox({
      x: Math.min(drag.x, x), y: Math.min(drag.y, y),
      w: Math.abs(x - drag.x), h: Math.abs(y - drag.y),
    });
    setSize({ w: Math.round(Math.abs(x - drag.x)), h: Math.round(Math.abs(y - drag.y)) });
  }

  function up() {
    setDrag(null);
  }

  function confirm() {
    const video = videoRef.current;
    if (!video || !box || box.w < 8 || box.h < 8) return;
    // 共享标签页时，视频就是视口本身：等比换算一次即可。
    const scaleX = (video.videoWidth || window.innerWidth) / window.innerWidth;
    const scaleY = (video.videoHeight || window.innerHeight) / window.innerHeight;
    pending.current = {
      sx: Math.round(box.x * scaleX), sy: Math.round(box.y * scaleY),
      sw: Math.max(1, Math.round(box.w * scaleX)), sh: Math.max(1, Math.round(box.h * scaleY)),
    };
    setCapturing(true); // 先把自己藏起来，避免遮罩被截进去
  }

  // 遮罩隐藏后等两帧再取帧，保证拿到的是没有遮罩的画面。
  useEffect(() => {
    if (!capturing) return;
    let cancelled = false;
    const run = (left) => {
      if (cancelled) return;
      if (left > 0) return requestAnimationFrame(() => run(left - 1));
      const video = videoRef.current;
      const crop = pending.current;
      if (!video || !crop) { setCapturing(false); return onCancel(); }
      if (video.readyState < 2) { setCapturing(false); setFailed(true); return undefined; }
      const canvas = document.createElement("canvas");
      canvas.width = crop.sw;
      canvas.height = crop.sh;
      const context = canvas.getContext("2d");
      if (!context) { setCapturing(false); return onCancel(); }
      context.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.sw, crop.sh);
      const dataUrl = canvas.toDataURL("image/png");
      setCapturing(false);
      onConfirm(dataUrl);
      return undefined;
    };
    requestAnimationFrame(() => run(2));
    return () => { cancelled = true; };
  }, [capturing]);

  const ready = Boolean(box && box.w >= 8 && box.h >= 8);

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2147483000, cursor: "crosshair", userSelect: "none", visibility: capturing ? "hidden" : "visible" }}
      onMouseDown={down} onMouseMove={move} onMouseUp={up}>
      <video ref={videoRef} muted playsInline style={{ display: "none" }} />
      {!box && <div style={{ position: "absolute", inset: 0, background: "rgba(8,10,14,.35)", pointerEvents: "none" }} />}
      {box && (
        <div style={{
          position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h,
          border: "1px solid #3b82f6", boxShadow: "0 0 0 9999px rgba(8,10,14,.45)",
          pointerEvents: "none", boxSizing: "border-box",
        }} />
      )}
      <div style={HINT} data-role="bar">
        <span>{failed ? "取帧失败，请重试一次（共享画面可能还没就绪）"
          : mismatch ? "⚠ 当前共享的是整屏/窗口，建议改成「标签页」，否则会裁偏"
            : "在页面上拖拽选择范围，Esc 取消"}</span>
        {ready && <span style={{ opacity: 0.75 }}>{size.w} × {size.h}</span>}
        <span style={{ flex: 1 }} />
        <button type="button" disabled={!ready} onClick={(event) => { event.stopPropagation(); confirm(); }}
          style={{ cursor: ready ? "pointer" : "not-allowed", opacity: ready ? 1 : 0.45, padding: "4px 12px", borderRadius: 6, border: 0, background: "#2563eb", color: "#fff" }}>
          用这块
        </button>
        <button type="button" onClick={(event) => { event.stopPropagation(); onCancel(); }}
          style={{ cursor: "pointer", padding: "4px 12px", borderRadius: 6, border: "1px solid #3a4452", background: "transparent", color: "#e6edf3" }}>
          取消
        </button>
      </div>
    </div>
  );
}
