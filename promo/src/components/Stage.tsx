import type { CSSProperties, ReactNode } from 'react';
import { AbsoluteFill, staticFile } from 'remotion';
import { COLORS, FONTS, RADII } from '../theme';

type GrainBlend = 'soft-light' | 'overlay' | 'screen' | 'multiply';

export const Grain: React.FC<{ opacity?: number; blend?: GrainBlend }> = ({ opacity = 0.16, blend = 'soft-light' }) => (
  <AbsoluteFill
    style={{
      pointerEvents: 'none',
      backgroundImage: `url(${staticFile('textures/grain.png')})`,
      backgroundSize: '512px 512px',
      mixBlendMode: blend,
      opacity,
      zIndex: 80,
    }}
  />
);

export const PaperStage: React.FC<{
  children: ReactNode;
  style?: CSSProperties;
  grain?: number;
}> = ({ children, style, grain = 0.16 }) => (
  <AbsoluteFill
    style={{
      overflow: 'hidden',
      color: COLORS.ink,
      background:
        'radial-gradient(1100px 760px at 92% 4%, rgba(244, 182, 95, 0.22), transparent 64%), radial-gradient(900px 800px at 2% 95%, rgba(212, 79, 42, 0.075), transparent 68%), linear-gradient(135deg, #F6F0E6 0%, #F1E9DD 48%, #ECE0D0 100%)',
      ...style,
    }}
  >
    {children}
    <Grain opacity={grain} blend="soft-light" />
  </AbsoluteFill>
);

export const NightStage: React.FC<{
  children: ReactNode;
  style?: CSSProperties;
  glow?: 'warm-left' | 'warm-right' | 'top' | 'none';
  grain?: number;
}> = ({ children, style, glow = 'warm-left', grain = 0.12 }) => {
  const glowStyle: CSSProperties =
    glow === 'warm-left'
      ? {
          background:
            'radial-gradient(1100px 820px at 4% 96%, rgba(212, 79, 42, 0.20), transparent 64%), radial-gradient(1000px 720px at 92% 4%, rgba(244, 182, 95, 0.10), transparent 65%), linear-gradient(135deg, #111C21 0%, #0D171C 48%, #101A1F 100%)',
        }
      : glow === 'warm-right'
        ? {
            background:
              'radial-gradient(1100px 800px at 94% 92%, rgba(244, 182, 95, 0.17), transparent 64%), radial-gradient(900px 700px at 10% 2%, rgba(131, 174, 187, 0.09), transparent 62%), linear-gradient(145deg, #111D22 0%, #0D171C 52%, #0F1A1F 100%)',
          }
        : glow === 'top'
          ? {
              background:
                'radial-gradient(1200px 780px at 50% -6%, rgba(244, 182, 95, 0.17), transparent 63%), radial-gradient(900px 800px at 92% 100%, rgba(212, 79, 42, 0.13), transparent 64%), linear-gradient(180deg, #111D22 0%, #0C171C 55%, #0A1418 100%)',
            }
          : { background: COLORS.night };
  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        color: COLORS.nightText,
        ...glowStyle,
        ...style,
      }}
    >
      {children}
      <Grain opacity={grain} blend="overlay" />
    </AbsoluteFill>
  );
};

export const BrandMark: React.FC<{ size?: number; muted?: boolean; style?: CSSProperties }> = ({
  size = 58,
  muted = false,
  style,
}) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: size * 0.25,
      background: muted
        ? 'linear-gradient(145deg, #53504B, #35312D)'
        : 'linear-gradient(145deg, #E96C3F 0%, #D4512D 52%, #B43D20 100%)',
      color: '#FFF3E0',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontFamily: FONTS.serif,
      fontWeight: 900,
      fontSize: size * 0.62,
      lineHeight: 1,
      flexShrink: 0,
      boxShadow: muted
        ? 'inset 0 1px 0 rgba(255,255,255,0.15)'
        : 'inset 0 1px 0 rgba(255,255,255,0.35), inset 0 -2px 5px rgba(113,34,12,0.28), 0 8px 22px rgba(127,47,18,0.28)',
      ...style,
    }}
  >
    N
  </div>
);

export const SectionKicker: React.FC<{
  index: string;
  label: string;
  eyebrow: string;
  tone?: 'paper' | 'night';
  style?: CSSProperties;
}> = ({ index, label, eyebrow, tone = 'paper', style }) => {
  const isNight = tone === 'night';
  return (
    <div
      style={{
        position: 'absolute',
        left: 104,
        top: 52,
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        zIndex: 20,
        ...style,
      }}
    >
      <span
        style={{
          fontFamily: FONTS.mono,
          fontSize: 18,
          fontWeight: 700,
          letterSpacing: 1,
          color: isNight ? COLORS.amber : COLORS.accent,
        }}
      >
        {index}
      </span>
      <span style={{ width: 28, height: 1, background: isNight ? 'rgba(244,182,95,.6)' : 'rgba(212,79,42,.55)' }} />
      <span
        style={{
          fontFamily: FONTS.serif,
          fontWeight: 700,
          fontSize: 27,
          letterSpacing: 0.5,
          color: isNight ? COLORS.nightText : COLORS.ink,
          lineHeight: 1.2,
        }}
      >
        {label}
      </span>
      <span
        style={{
          marginLeft: 8,
          fontFamily: FONTS.mono,
          fontSize: 13,
          letterSpacing: 1.2,
          color: isNight ? 'rgba(247,235,217,0.48)' : 'rgba(26,22,19,0.44)',
          whiteSpace: 'nowrap',
        }}
      >
        {eyebrow}
      </span>
    </div>
  );
};

export const GlassCard: React.FC<{
  children: ReactNode;
  style?: CSSProperties;
  active?: number;
}> = ({ children, style, active = 0 }) => (
  <div
    style={{
      background: `rgba(255, 249, 239, ${0.052 + active * 0.035})`,
      border: `1px solid rgba(249, 231, 207, ${0.14 + active * 0.24})`,
      borderRadius: RADII.card,
      boxShadow: `0 24px 70px rgba(0,0,0,${0.12 + active * 0.08}), inset 0 1px 0 rgba(255,255,255,0.05)`,
      ...style,
    }}
  >
    {children}
  </div>
);
