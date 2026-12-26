import type { CSSProperties } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { easeOutCubic, ramp, smoothstep } from '../anim';
import { NightStage, SectionKicker } from '../components/Stage';
import { COLORS, FONTS } from '../theme';
import { cueInScene } from '../timeline';

interface ModeInfo {
  index: string;
  en: string;
  title: string;
  desc: string;
  bullets: readonly string[];
  tags: readonly string[];
  icon: 'spark' | 'frame' | 'page' | 'book';
  gradient: string;
}

const MODES: readonly ModeInfo[] = [
  {
    index: '01',
    en: 'IDEA',
    title: '脑洞',
    desc: '先别急着写，先多给几个方向。',
    bullets: ['3–5 个差异明显的脑洞', '选一个，再继续往下聊'],
    tags: ['发散', '选择'],
    icon: 'spark',
    gradient: 'linear-gradient(155deg, #FBF5EA 0%, #F4E9D8 100%)',
  },
  {
    index: '02',
    en: 'FRAMEWORK',
    title: '框架',
    desc: '把想法，搭成一本能写的书。',
    bullets: ['书名与卖点', '人物、主线与章节骨架'],
    tags: ['结构', '设定'],
    icon: 'frame',
    gradient: 'linear-gradient(155deg, #F9F2E6 0%, #F1E8D9 100%)',
  },
  {
    index: '03',
    en: 'SHORT',
    title: '短篇',
    desc: '一次写成，结尾要有劲。',
    bullets: ['完整短篇，可直接出稿', '也可以先看结构'],
    tags: ['完整', '收束'],
    icon: 'page',
    gradient: 'linear-gradient(155deg, #FAF2E7 0%, #F3E5D2 100%)',
  },
  {
    index: '04',
    en: 'LONG',
    title: '长篇',
    desc: '一部长篇，一章一章写下去。',
    bullets: ['大纲、设定、续写与修改', '章节与伏笔按章保存'],
    tags: ['连载', '长记忆'],
    icon: 'book',
    gradient: 'linear-gradient(155deg, #FFF5E5 0%, #F3DEC1 100%)',
  },
];

const ModeIcon: React.FC<{ icon: ModeInfo['icon']; size?: number; style?: CSSProperties }> = ({ icon, size = 30, style }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={style}>
    {icon === 'spark' ? (
      <>
        <path d="M16 4.5c.8 6 2.7 7.9 8.7 8.7-6 .8-7.9 2.7-8.7 8.7-.8-6-2.7-7.9-8.7-8.7 6-.8 7.9-2.7 8.7-8.7Z" />
        <path d="M24.5 21.5c.3 2 .9 2.6 2.9 2.9-2 .3-2.6.9-2.9 2.9-.3-2-.9-2.6-2.9-2.9 2-.3 2.6-.9 2.9-2.9Z" />
      </>
    ) : null}
    {icon === 'frame' ? (
      <>
        <rect x="7" y="7" width="18" height="18" rx="2.5" />
        <path d="M7 13V9.5A2.5 2.5 0 0 1 9.5 7H13M19 7h3.5A2.5 2.5 0 0 1 25 9.5V13M25 19v3.5a2.5 2.5 0 0 1-2.5 2.5H19M13 25H9.5A2.5 2.5 0 0 1 7 22.5V19" />
        <path d="M12 16h8M12 20h5" />
      </>
    ) : null}
    {icon === 'page' ? (
      <>
        <path d="M9 5.5h9l5 5v16H9Z" />
        <path d="M18 5.5v5h5M13 16h6M13 20h7" />
        <path d="M5.5 10v16.5H21" opacity="0.5" />
      </>
    ) : null}
    {icon === 'book' ? (
      <>
        <path d="M5 7.5c4-1.2 8-.6 11 1.8 3-2.4 7-3 11-1.8v16.8c-4-1.2-8-.6-11 1.8-3-2.4-7-3-11-1.8Z" />
        <path d="M16 9.3v16.8M9 12.5c1.8-.2 3.2.1 4.6.8M9 16.5c1.8-.2 3.2.1 4.6.8M18.8 13.3c1.4-.7 2.8-1 4.6-.8M18.8 17.3c1.4-.7 2.8-1 4.6-.8" />
      </>
    ) : null}
  </svg>
);

export const ModesScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const cueAt = cueInScene('modes', 's4a_modes');
  const u = t - cueAt;

  const weights = [
    1 - smoothstep(1.10, 1.55, u),
    smoothstep(1.10, 1.55, u) * (1 - smoothstep(2.62, 3.0, u)),
    smoothstep(2.62, 3.0, u) * (1 - smoothstep(3.42, 3.82, u)),
    smoothstep(3.42, 3.82, u),
  ];

  const headIn = easeOutCubic(ramp(t, 0.02, 0.5));
  return (
    <NightStage glow="warm-left">
      <SectionKicker index="03" label="四种模式" eyebrow="FOUR WAYS IN" tone="night" />

      <div
        style={{
          position: 'absolute',
          right: 108,
          top: 56,
          fontFamily: FONTS.mono,
          fontSize: 13,
          letterSpacing: 2.2,
          color: 'rgba(247,235,217,0.38)',
          opacity: headIn,
        }}
      >
        01 IDEA · 02 FRAMEWORK · 03 SHORT · 04 LONG
      </div>

      <div
        style={{
          position: 'absolute',
          left: 108,
          top: 114,
          opacity: 0.25 + 0.75 * headIn,
          transform: `translateY(${(1 - headIn) * 20}px)`,
        }}
      >
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 74,
            fontWeight: 800,
            lineHeight: 1.16,
            letterSpacing: -1.6,
            color: COLORS.nightText,
          }}
        >
          一个想法，<span style={{ color: COLORS.amberLight }}>四种写法</span>。
        </div>
        <div
          style={{
            marginTop: 10,
            marginLeft: 4,
            fontFamily: FONTS.sans,
            fontSize: 25,
            fontWeight: 300,
            letterSpacing: 1.1,
            color: COLORS.nightMuted,
          }}
        >
          四种模式，各有一套顺手的工具与流程。
        </div>
      </div>

      {MODES.map((mode, index) => {
        const active = weights[index];
        const enter = easeOutCubic(ramp(t, 0.07 + index * 0.068, 0.07 + index * 0.068 + 0.46));
        const cardOpacity = enter * (0.54 + 0.46 * active);
        const translateY = (1 - enter) * 42 - active * 18;
        const scale = 0.975 + 0.025 * active;
        const left = 108 + index * (410 + 25);
        return (
          <div
            key={mode.title}
            style={{
              position: 'absolute',
              left,
              top: 284,
              width: 410,
              height: 584,
              boxSizing: 'border-box',
              padding: '28px 28px 26px 28px',
              borderRadius: 28,
              background: mode.gradient,
              color: COLORS.ink,
              overflow: 'hidden',
              opacity: cardOpacity,
              transform: `translateY(${translateY}px) scale(${scale})`,
              transformOrigin: '50% 60%',
              boxShadow: `0 30px 68px rgba(0, 0, 0, ${0.22 + 0.2 * active}), 0 0 0 ${2.2 * active}px rgba(244, 182, 95, ${0.66 * active}), 0 0 92px rgba(244, 182, 95, ${0.13 * active})`,
              zIndex: 10 + Math.round(active * 5),
            }}
          >
            <div
              style={{
                position: 'absolute',
                right: -70,
                top: -100,
                width: 240,
                height: 240,
                borderRadius: '50%',
                background: `radial-gradient(circle, rgba(212,79,42,${0.09 + 0.11 * active}), transparent 70%)`,
                pointerEvents: 'none',
              }}
            />
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <span
                style={{
                  fontFamily: FONTS.serif,
                  fontSize: 76,
                  lineHeight: 0.9,
                  fontWeight: 800,
                  letterSpacing: -5,
                  color: `rgba(212, 79, 42, ${0.52 + 0.45 * active})`,
                }}
              >
                {mode.index}
              </span>
              <div
                style={{
                  width: 58,
                  height: 58,
                  borderRadius: 29,
                  background: 'rgba(212, 79, 42, 0.095)',
                  color: '#9F3A22',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: 6,
                }}
              >
                <ModeIcon icon={mode.icon} size={31} />
              </div>
            </div>

            <div
              style={{
                marginTop: 33,
                fontFamily: FONTS.serif,
                fontSize: 65,
                fontWeight: 860,
                lineHeight: 1.08,
                letterSpacing: 0.5,
                color: COLORS.ink,
              }}
            >
              {mode.title}
            </div>
            <div
              style={{
                marginTop: 10,
                fontFamily: FONTS.mono,
                fontSize: 13,
                fontWeight: 600,
                letterSpacing: 2.8,
                color: 'rgba(26,22,19,0.43)',
              }}
            >
              {mode.en}
            </div>
            <div
              style={{
                marginTop: 22,
                fontFamily: FONTS.sans,
                fontSize: 22.5,
                lineHeight: 1.55,
                fontWeight: 500,
                letterSpacing: 0.2,
                color: '#3F342B',
              }}
            >
              {mode.desc}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 20 }}>
              {mode.bullets.map((bullet) => (
                <div key={bullet} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: 3,
                      marginTop: 10,
                      background: COLORS.accent,
                      opacity: 0.55 + 0.4 * active,
                      flexShrink: 0,
                    }}
                  />
                  <span
                    style={{
                      fontFamily: FONTS.sans,
                      fontSize: 18,
                      lineHeight: 1.55,
                      color: 'rgba(68,54,43,0.82)',
                      letterSpacing: 0.15,
                    }}
                  >
                    {bullet}
                  </span>
                </div>
              ))}
            </div>

            <div style={{ position: 'absolute', left: 28, right: 28, bottom: 25, display: 'flex', gap: 9 }}>
              {mode.tags.map((tag) => (
                <span
                  key={tag}
                  style={{
                    padding: '5px 12px',
                    borderRadius: 999,
                    border: '1px solid rgba(26,22,19,0.16)',
                    background: 'rgba(255,255,255,0.28)',
                    fontFamily: FONTS.sans,
                    fontSize: 14,
                    fontWeight: 500,
                    color: 'rgba(48,39,32,0.72)',
                    letterSpacing: 0.5,
                  }}
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        );
      })}

    </NightStage>
  );
};
