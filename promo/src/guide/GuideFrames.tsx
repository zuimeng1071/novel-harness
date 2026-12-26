import type { CSSProperties, ReactNode } from 'react';
import { staticFile } from 'remotion';
import { COLORS, FONTS } from '../theme';

export interface ImageCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const CropImage: React.FC<{
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  crop: ImageCrop;
  style?: CSSProperties;
  alt?: string;
}> = ({ src, naturalWidth, naturalHeight, crop, style, alt = '' }) => (
  <div
    style={{
      position: 'relative',
      overflow: 'hidden',
      aspectRatio: `${naturalWidth * crop.w} / ${naturalHeight * crop.h}`,
      ...style,
    }}
  >
    <img
      src={staticFile(src)}
      alt={alt}
      style={{
        position: 'absolute',
        display: 'block',
        maxWidth: 'none',
        width: `${100 / crop.w}%`,
        height: 'auto',
        left: `${(-crop.x / crop.w) * 100}%`,
        top: `${(-crop.y / crop.h) * 100}%`,
      }}
    />
  </div>
);

export const GuideKicker: React.FC<{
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
        left: 72,
        top: 176,
        right: 72,
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        zIndex: 10,
        ...style,
      }}
    >
      <span
        style={{
          fontFamily: FONTS.mono,
          fontSize: 22,
          fontWeight: 700,
          letterSpacing: 1.5,
          color: isNight ? COLORS.amber : COLORS.accent,
        }}
      >
        {index}
      </span>
      <span
        style={{
          width: 30,
          height: 2,
          background: isNight ? 'rgba(244,182,95,.62)' : 'rgba(212,79,42,.55)',
        }}
      />
      <span
        style={{
          fontFamily: FONTS.serif,
          fontWeight: 700,
          fontSize: 29,
          letterSpacing: 0.7,
          color: isNight ? COLORS.nightText : COLORS.ink,
          lineHeight: 1.2,
        }}
      >
        {label}
      </span>
      <span
        style={{
          marginLeft: 'auto',
          fontFamily: FONTS.mono,
          fontSize: 15,
          letterSpacing: 2.1,
          color: isNight ? 'rgba(247,235,217,0.46)' : 'rgba(26,22,19,0.43)',
          whiteSpace: 'nowrap',
        }}
      >
        {eyebrow}
      </span>
    </div>
  );
};

export const PcFrame: React.FC<{
  width: number;
  children: ReactNode;
  style?: CSSProperties;
  address?: string;
  tag?: string;
}> = ({ width, children, style, address = 'novel-harness.local / workspace', tag = '真机界面 · PC' }) => (
  <div
    style={{
      width,
      borderRadius: 24,
      overflow: 'hidden',
      background: '#1B1917',
      border: '1px solid rgba(52, 40, 31, 0.70)',
      boxShadow: '0 32px 72px rgba(55, 33, 20, 0.23), 0 8px 22px rgba(55, 33, 20, 0.14)',
      ...style,
    }}
  >
    <div
      style={{
        height: 38,
        padding: '0 16px',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        background: 'linear-gradient(180deg, #2D2722 0%, #201C19 100%)',
        position: 'relative',
        boxSizing: 'border-box',
      }}
    >
      <span style={{ width: 9, height: 9, borderRadius: 5, background: '#C86F52' }} />
      <span style={{ width: 9, height: 9, borderRadius: 5, background: '#C9A25E' }} />
      <span style={{ width: 9, height: 9, borderRadius: 5, background: '#708F7D' }} />
      <span
        style={{
          position: 'absolute',
          left: '50%',
          transform: 'translateX(-50%)',
          maxWidth: width * 0.46,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          color: 'rgba(226,213,196,0.62)',
          fontFamily: FONTS.mono,
          fontSize: 12.5,
          letterSpacing: 0.4,
        }}
      >
        {address}
      </span>
      <span
        style={{
          marginLeft: 'auto',
          color: '#F2BC85',
          fontFamily: FONTS.mono,
          fontSize: 12,
          letterSpacing: 0.6,
          whiteSpace: 'nowrap',
        }}
      >
        {tag}
      </span>
    </div>
    <div style={{ position: 'relative', overflow: 'hidden', background: '#F3ECE1' }}>{children}</div>
  </div>
);

export const PhoneFrame: React.FC<{
  width: number;
  children: ReactNode;
  style?: CSSProperties;
  dark?: boolean;
}> = ({ width, children, style, dark = true }) => (
  <div
    style={{
      width,
      padding: 9,
      borderRadius: Math.max(34, width * 0.135),
      background: dark
        ? 'linear-gradient(145deg, #34302C 0%, #171614 44%, #0A0A0A 100%)'
        : 'linear-gradient(145deg, #F8F1E7 0%, #D9CCBA 100%)',
      border: '1px solid rgba(255,255,255,0.18)',
      boxShadow:
        '0 36px 70px rgba(25, 18, 13, 0.30), 0 10px 20px rgba(25, 18, 13, 0.20), inset 0 1px 0 rgba(255,255,255,0.22)',
      boxSizing: 'border-box',
      position: 'relative',
      ...style,
    }}
  >
    <div
      style={{
        width: '100%',
        borderRadius: Math.max(26, width * 0.105),
        overflow: 'hidden',
        background: '#000',
        lineHeight: 0,
      }}
    >
      {children}
    </div>
  </div>
);

export const DeviceTag: React.FC<{
  children: ReactNode;
  tone?: 'paper' | 'night' | 'accent' | 'plain';
  style?: CSSProperties;
}> = ({ children, tone = 'paper', style }) => {
  const backgrounds = {
    paper: 'rgba(255, 252, 245, 0.86)',
    night: 'rgba(255, 248, 236, 0.09)',
    accent: 'rgba(212, 79, 42, 0.13)',
    plain: 'rgba(26, 22, 19, 0.07)',
  };
  const colors = {
    paper: COLORS.ink,
    night: COLORS.nightText,
    accent: COLORS.accentDeep,
    plain: COLORS.inkSoft,
  };
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 16px',
        borderRadius: 999,
        background: backgrounds[tone],
        border: '1px solid rgba(26,22,19,0.10)',
        color: colors[tone],
        fontFamily: FONTS.mono,
        fontSize: 17,
        fontWeight: 600,
        letterSpacing: 0.8,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: 4,
          background: tone === 'night' ? COLORS.amber : COLORS.accent,
          flexShrink: 0,
        }}
      />
      {children}
    </span>
  );
};
