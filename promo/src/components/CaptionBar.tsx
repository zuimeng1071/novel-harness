import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { clamp, easeOutCubic } from '../anim';
import { COLORS, FONTS } from '../theme';
import { CUES } from '../timeline';

export const CaptionBar: React.FC = () => {
  const frame = useCurrentFrame();
  const active = Object.values(CUES).find((cue) => frame >= cue.startFrame && frame < cue.endFrame);
  if (!active) return null;

  const localFrame = frame - active.startFrame;
  const remaining = active.endFrame - frame;
  const fade = 6;
  const opacity = Math.min(clamp(localFrame / fade), clamp(remaining / fade));
  const inner = easeOutCubic(clamp(localFrame / 10));
  const motion = 70 + (1 - inner) * 10;

  return (
    <AbsoluteFill
      style={{
        position: 'absolute',
        top: 'auto',
        height: 78,
        bottom: 24,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        pointerEvents: 'none',
        zIndex: 200,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 13,
          padding: '12px 26px',
          borderRadius: 18,
          background: 'rgba(20, 18, 16, 0.89)',
          border: '1px solid rgba(255, 241, 222, 0.17)',
          boxShadow: '0 16px 44px rgba(0, 0, 0, 0.28), 0 2px 6px rgba(0, 0, 0, 0.16)',
          color: '#FFF7EB',
          fontFamily: FONTS.sans,
          fontWeight: 500,
          fontSize: 27,
          letterSpacing: 0.9,
          lineHeight: 1.36,
          whiteSpace: 'nowrap',
          opacity,
          transform: `translateY(${motion - 70}px)`,
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            background: COLORS.amberLight,
            boxShadow: '0 0 14px rgba(245, 188, 105, 0.8)',
            flexShrink: 0,
          }}
        />
        <span>{active.text}</span>
      </div>
    </AbsoluteFill>
  );
};
