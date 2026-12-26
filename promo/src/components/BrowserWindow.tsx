import type { CSSProperties, ReactNode } from 'react';
import { FONTS, RADII } from '../theme';

export const BrowserWindow: React.FC<{
  width: number;
  bodyHeight: number;
  address: string;
  children: ReactNode;
  style?: CSSProperties;
  bodyStyle?: CSSProperties;
}> = ({ width, bodyHeight, address, children, style, bodyStyle }) => (
  <div
    style={{
      width,
      borderRadius: RADII.window,
      overflow: 'hidden',
      background: '#1C1917',
      border: '1px solid rgba(71, 53, 39, 0.55)',
      boxShadow: '0 34px 90px rgba(59, 35, 21, 0.24), 0 9px 24px rgba(59, 35, 21, 0.15)',
      ...style,
    }}
  >
    <div
      style={{
        height: 38,
        background: 'linear-gradient(180deg, #2B2521 0%, #1E1A17 100%)',
        display: 'flex',
        alignItems: 'center',
        padding: '0 16px',
        position: 'relative',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <span style={{ width: 10, height: 10, borderRadius: 5, background: '#C86F52' }} />
        <span style={{ width: 10, height: 10, borderRadius: 5, background: '#C9A25E' }} />
        <span style={{ width: 10, height: 10, borderRadius: 5, background: '#708F7D' }} />
      </div>
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: 6,
          transform: 'translateX(-50%)',
          width: Math.min(470, width * 0.36),
          height: 26,
          borderRadius: 8,
          background: 'rgba(255,255,255,0.07)',
          border: '1px solid rgba(255,255,255,0.045)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          color: '#B8A993',
          fontFamily: FONTS.mono,
          fontSize: 12.5,
          letterSpacing: 0.3,
          whiteSpace: 'nowrap',
        }}
      >
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
        {address}
      </div>
      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, opacity: 0.55 }}>
        <span style={{ width: 14, height: 2, borderRadius: 1, background: '#C6B59B' }} />
        <span style={{ width: 14, height: 2, borderRadius: 1, background: '#C6B59B' }} />
      </div>
    </div>
    <div style={{ position: 'relative', width, height: bodyHeight, overflow: 'hidden', background: '#F3ECE1', ...bodyStyle }}>
      {children}
    </div>
  </div>
);
