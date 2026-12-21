'use client';

import { useRef, useState } from 'react';

const R = 56;

/** 센서 없는 기기용 가상 조이스틱. 위 = 하강, 아래 = 상승, 좌/우 = 회전 */
export default function Joystick({ onChange }: { onChange: (x: number, y: number) => void }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const move = (e: React.PointerEvent) => {
    const r = base.current!.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
    setKnob({ x: dx, y: dy });
    onChange(dx / R, -dy / R);
  };
  const end = () => { setKnob({ x: 0, y: 0 }); onChange(0, 0); };
  return (
    <div
      ref={base}
      data-testid="joystick"
      className="absolute bottom-8 left-8 h-32 w-32 touch-none select-none rounded-full border-2 border-white/40 bg-white/10"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (e.buttons) move(e); }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div className="absolute left-1/2 top-1/2 h-14 w-14 -ml-7 -mt-7 rounded-full bg-white/50" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
