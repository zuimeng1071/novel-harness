import { useMemo } from 'react';
import { mulberry32 } from '../anim';

interface RainDrop {
  x: number;
  y: number;
  speed: number;
  drift: number;
  length: number;
  width: number;
  opacity: number;
}

export const Rain: React.FC<{
  time: number;
  seed?: number;
  count?: number;
  intensity?: number;
  color?: string;
}> = ({ time, seed = 20261218, count = 110, intensity = 1, color = '164, 194, 203' }) => {
  const drops = useMemo<RainDrop[]>(() => {
    const random = mulberry32(seed);
    return Array.from({ length: count }, () => ({
      x: random() * 2160 - 80,
      y: random() * 1300 - 100,
      speed: 420 + random() * 620,
      drift: 100 + random() * 150,
      length: 14 + random() * 38,
      width: 0.9 + random() * 1.5,
      opacity: (0.08 + random() * 0.24) * intensity,
    }));
  }, [count, intensity, seed]);

  return (
    <svg
      viewBox="0 0 1920 1080"
      aria-hidden
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    >
      {drops.map((drop, index) => {
        const y = ((drop.y + time * drop.speed) % 1320) - 120;
        const x = (((drop.x - time * drop.drift) % 2160) + 2160) % 2160 - 70;
        return (
          <line
            key={index}
            x1={x}
            y1={y}
            x2={x - drop.length * 0.24}
            y2={y + drop.length}
            stroke={`rgba(${color}, ${drop.opacity})`}
            strokeWidth={drop.width}
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
};
