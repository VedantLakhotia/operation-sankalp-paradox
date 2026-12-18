import React, { useEffect, useRef } from 'react';
import type { RadarSnapshot } from '../types/fleet';

interface SonarRadarProps {
  radar: RadarSnapshot;
}

const RADAR_SIZE = 140;
const RADAR_RANGE = 520;

export const SonarRadar: React.FC<SonarRadarProps> = ({ radar }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const radarRef = useRef(radar);
  radarRef.current = radar;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let sweepAngle = 0;

    const draw = () => {
      animId = requestAnimationFrame(draw);
      sweepAngle = (sweepAngle + 0.045) % (Math.PI * 2);

      const cx = RADAR_SIZE / 2;
      const cy = RADAR_SIZE / 2;
      const r = RADAR_SIZE / 2 - 4;

      ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);

      // Dark-green naval sonar disc
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(2, 24, 18, 0.78)';
      ctx.fill();
      ctx.clip();

      // Range rings & crosshairs
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.22)';
      ctx.lineWidth = 1;
      for (const frac of [0.33, 0.66, 1.0]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy + r);
      ctx.stroke();

      // Rotating sweep wedge
      const grad = ctx.createConicGradient(sweepAngle, cx, cy);
      grad.addColorStop(0, 'rgba(34, 255, 136, 0.32)');
      grad.addColorStop(0.16, 'rgba(34, 255, 136, 0.0)');
      grad.addColorStop(1, 'rgba(34, 255, 136, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Blips (relative to INS Kolkata, north-up)
      for (const blip of radarRef.current.blips) {
        const nx = (blip.dx / RADAR_RANGE) * r;
        const ny = (blip.dz / RADAR_RANGE) * r;
        const dist = Math.hypot(nx, ny);
        const clampScale = dist > r - 4 ? (r - 4) / dist : 1;
        const bx = cx + nx * clampScale;
        const by = cy + ny * clampScale;

        if (blip.kind === 'boss') {
          ctx.fillStyle = '#f43f5e';
          ctx.fillRect(bx - 4, by - 4, 8, 8);
        } else if (blip.kind === 'tanker') {
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(bx - 3, by - 4, 6, 8);
        } else if (blip.kind === 'buoy') {
          ctx.fillStyle = '#22d3ee';
          ctx.beginPath();
          ctx.moveTo(bx, by - 4.5);
          ctx.lineTo(bx + 4.5, by);
          ctx.lineTo(bx, by + 4.5);
          ctx.lineTo(bx - 4.5, by);
          ctx.closePath();
          ctx.fill();
        } else if (blip.kind === 'mine') {
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(bx, by, 2.3, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(bx, by, blip.kind === 'missile' ? 3.2 : 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // INS Kolkata cyan dot at center
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Outer bezel ring
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    };

    draw();
    return () => cancelAnimationFrame(animId);
  }, []);

  return (
    <div className="pointer-events-auto relative flex flex-col items-center">
      <canvas
        ref={canvasRef}
        width={RADAR_SIZE}
        height={RADAR_SIZE}
        className="rounded-full shadow-[0_0_18px_rgba(16,185,129,0.22)]"
      />
      <span className="mt-1 text-[9px] font-mono tracking-widest text-emerald-300/80 uppercase">
        NAVAL RADAR
      </span>
    </div>
  );
};
