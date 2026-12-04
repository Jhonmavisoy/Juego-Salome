import { useRef, useState } from 'react';

interface MobileJoystickProps {
  onMove: (vx: number, vy: number) => void;
}

export function MobileJoystick({ onMove }: MobileJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const maxRadius = 38;

  const updateFromPointer = (clientX: number, clientY: number) => {
    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    setKnob({ x: dx, y: dy });
    // Normalize: +X is right, +Y input is forward (up on screen = negative dy)
    onMove(dx / maxRadius, -dy / maxRadius);
  };

  const reset = () => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div
      ref={baseRef}
      role="application"
      aria-label="Joystick de movimiento"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (pointerIdRef.current !== null) return;
        pointerIdRef.current = e.pointerId;
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        updateFromPointer(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (e.pointerId !== pointerIdRef.current) return;
        updateFromPointer(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        if (e.pointerId !== pointerIdRef.current) return;
        reset();
      }}
      onPointerCancel={(e) => {
        e.stopPropagation();
        if (e.pointerId !== pointerIdRef.current) return;
        reset();
      }}
      className="w-28 h-28 rounded-full bg-[#161310]/85 border border-[#D9B97E]/40 flex items-center justify-center touch-none select-none shadow-lg"
    >
      <div className="w-20 h-20 rounded-full border border-white/10 flex items-center justify-center pointer-events-none">
        <div
          style={{
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
          }}
          className="w-11 h-11 rounded-full bg-[#D9B97E] border-2 border-[#FFF8EC] shadow-md transition-transform duration-75"
        />
      </div>
    </div>
  );
}
