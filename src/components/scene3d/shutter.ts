/** 셔터 소리: 짧은 노이즈 + 낮은 딸깍음을 WebAudio 로 합성 (파일 없음). 컨텍스트는 출발 버튼 클릭 안에서 만든다(iOS) */
export function createShutter(): () => void {
  const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!AC) return () => {};
  const ctx = new AC();
  void ctx.resume();
  return () => {
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.09);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    noise.connect(hp).connect(g).connect(ctx.destination);
    noise.start(t);
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.setValueAtTime(220, t + 0.05);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.15);
    og.gain.setValueAtTime(0.4, t + 0.05);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    o.connect(og).connect(ctx.destination);
    o.start(t + 0.05);
    o.stop(t + 0.16);
  };
}
