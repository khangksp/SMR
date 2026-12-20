/** Tiếng chuông ngắn báo lượt phát biểu (tự tạo bằng Web Audio, không cần tải tệp). Trình duyệt chặn tiếng thì thôi. */
export function chime(kind: "next" | "now") {
  try {
    const ctx = new AudioContext();
    const notes = kind === "now" ? [659, 880, 1109] : [587, 784];
    notes.forEach((freq, i) => {
      const at = ctx.currentTime + i * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.14, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.55);
    });
    window.setTimeout(() => ctx.close().catch(() => undefined), 1500);
  } catch {
    /* không có tiếng cũng không sao, popup vẫn hiện */
  }
  navigator.vibrate?.(kind === "now" ? [180, 90, 180] : 160);
}
