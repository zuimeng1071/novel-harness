import { useCurrentFrame, useVideoConfig } from 'remotion';
import { easeOutCubic, ramp } from '../../anim';
import { PaperStage } from '../../components/Stage';
import { COLORS, FONTS } from '../../theme';
import { GuideKicker } from '../GuideFrames';
import { guideCueInScene } from '../guide-timeline';

type ModeId = 'idea' | 'framework' | 'short' | 'long';

const MODES: Array<{
  id: ModeId;
  number: string;
  title: string;
  tagline: string;
  tools: string;
  background: string;
  foreground: string;
  soft: string;
  accent: string;
  entersAt: number;
}> = [
  {
    id: 'idea',
    number: '01',
    title: '脑洞',
    tagline: '先把点子聊亮',
    tools: '轻装上阵 · 只聊灵感',
    background: 'linear-gradient(145deg, #FCF0D9 0%, #F6DFB9 100%)',
    foreground: '#3C2A18',
    soft: 'rgba(60,42,24,0.67)',
    accent: '#B5681F',
    entersAt: 0.55,
  },
  {
    id: 'framework',
    number: '02',
    title: '框架',
    tagline: '把想法搭成能写的书',
    tools: '设定卡 · 伏笔 · 框架',
    background: 'linear-gradient(145deg, #EAF0E2 0%, #D9E4D4 100%)',
    foreground: '#21382D',
    soft: 'rgba(33,56,45,0.67)',
    accent: '#426D55',
    entersAt: 1.55,
  },
  {
    id: 'short',
    number: '03',
    title: '短篇',
    tagline: '一次写成，结尾有劲',
    tools: '正文 · 起落 · 收束',
    background: 'linear-gradient(145deg, #F8E2D5 0%, #EFC8B4 100%)',
    foreground: '#4B281D',
    soft: 'rgba(75,40,29,0.67)',
    accent: '#B64A2A',
    entersAt: 2.55,
  },
  {
    id: 'long',
    number: '04',
    title: '长篇',
    tagline: '把一部长篇一章章写下去',
    tools: '计划 · 目标 · 连续性',
    background: 'linear-gradient(150deg, #24333B 0%, #101A1F 100%)',
    foreground: '#F7EAD6',
    soft: 'rgba(247,234,214,0.63)',
    accent: '#F2BC75',
    entersAt: 3.45,
  },
];

const WHEN_TO_PICK = [
  ['01', '只有点子', '先选脑洞，边聊边找方向'],
  ['02', '要搭世界', '选框架，先把人物与伏笔立住'],
  ['03', '想一次写完', '选短篇，让故事有完整起落'],
  ['04', '要长期连载', '选长篇，一章接一章写下去'],
];

const ModeGlyph: React.FC<{ mode: ModeId; accent: string }> = ({ mode, accent }) => (
  <svg width="48" height="48" viewBox="0 0 48 48" fill="none" aria-hidden>
    {mode === 'idea' ? (
      <>
        <circle cx="24" cy="21" r="10" stroke={accent} strokeWidth="2.6" />
        <path d="M19 35h10M21 39h6" stroke={accent} strokeWidth="2.6" strokeLinecap="round" />
        <path d="M24 4v4M8 12l3 3M40 12l-3 3M5 25h4M39 25h4" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
      </>
    ) : null}
    {mode === 'framework' ? (
      <>
        <rect x="6" y="7" width="14" height="12" rx="3" stroke={accent} strokeWidth="2.5" />
        <rect x="28" y="28" width="14" height="12" rx="3" stroke={accent} strokeWidth="2.5" />
        <rect x="6" y="29" width="12" height="11" rx="3" stroke={accent} strokeWidth="2.5" />
        <path d="M20 13h6a4 4 0 0 1 4 4v11M18 34h10" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
      </>
    ) : null}
    {mode === 'short' ? (
      <>
        <rect x="10" y="6" width="28" height="36" rx="5" stroke={accent} strokeWidth="2.6" />
        <path d="M17 15h14M17 22h14M17 29h8" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
        <path d="m26 34 3 3 6-7" stroke={accent} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ) : null}
    {mode === 'long' ? (
      <>
        <rect x="13" y="5" width="26" height="34" rx="4" stroke={accent} strokeWidth="2.5" />
        <path d="M8 11v27a5 5 0 0 0 5 5h22M19 14h14M19 21h14M19 28h9" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
      </>
    ) : null}
  </svg>
);

export const ModesScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const toolsAt = guideCueInScene('modes', 's2_modes_b');

  return (
    <PaperStage grain={0.14}>
      <div
        style={{
          position: 'absolute',
          right: -70,
          top: 90,
          fontFamily: FONTS.serif,
          fontSize: 410,
          fontWeight: 900,
          lineHeight: 1,
          color: 'rgba(188, 92, 49, 0.055)',
          letterSpacing: -18,
          userSelect: 'none',
        }}
      >
        01
      </div>
      <GuideKicker index="01" label="选一个起点" eyebrow="FOUR MODES" />
      <div
        style={{
          position: 'absolute',
          left: 72,
          right: 72,
          top: 232,
          opacity: 0.25 + 0.75 * easeOutCubic(ramp(t, 0, 0.55)),
          transform: `translateY(${(1 - easeOutCubic(ramp(t, 0, 0.55))) * 20}px)`,
        }}
      >
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 90,
            fontWeight: 850,
            lineHeight: 1.17,
            letterSpacing: -1,
            color: COLORS.ink,
          }}
        >
          今天，
          <br />
          想从哪里开始？
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          left: 76,
          right: 76,
          top: 482,
          fontFamily: FONTS.sans,
          fontSize: 28,
          lineHeight: 1.45,
          letterSpacing: 0.3,
          color: COLORS.muted,
          opacity: easeOutCubic(ramp(t, 0.3, 0.9)),
        }}
      >
        先选一个起点。模式会决定这一轮可用的工具，之后也能随时切换。
      </div>

      <div
        style={{
          position: 'absolute',
          left: 70,
          right: 70,
          top: 550,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 18,
        }}
      >
        {MODES.map((mode) => {
          const enter = easeOutCubic(ramp(t, mode.entersAt, mode.entersAt + 0.45));
          const toolsIn = easeOutCubic(ramp(t, toolsAt + MODES.indexOf(mode) * 0.22, toolsAt + MODES.indexOf(mode) * 0.22 + 0.38));
          return (
            <div
              key={mode.id}
              style={{
                position: 'relative',
                width: 461,
                height: 286,
                boxSizing: 'border-box',
                padding: '26px 28px 24px',
                borderRadius: 28,
                background: mode.background,
                color: mode.foreground,
                border: '1px solid rgba(255,255,255,0.35)',
                boxShadow: '0 20px 42px rgba(67, 42, 24, 0.13), inset 0 1px 0 rgba(255,255,255,0.34)',
                overflow: 'hidden',
                opacity: enter,
                transform: `translateY(${(1 - enter) * 36}px) scale(${0.968 + 0.032 * enter})`,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 21,
                    fontWeight: 700,
                    letterSpacing: 1.8,
                    color: mode.accent,
                  }}
                >
                  {mode.number}
                </span>
                <ModeGlyph mode={mode.id} accent={mode.accent} />
              </div>
              <div
                style={{
                  marginTop: -4,
                  fontFamily: FONTS.serif,
                  fontSize: 70,
                  fontWeight: 900,
                  letterSpacing: 0.5,
                  lineHeight: 1.15,
                }}
              >
                {mode.title}
              </div>
              <div
                style={{
                  marginTop: 7,
                  fontFamily: FONTS.sans,
                  fontSize: 28,
                  fontWeight: 500,
                  lineHeight: 1.32,
                  color: mode.foreground,
                }}
              >
                {mode.tagline}
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: 28,
                  right: 26,
                  bottom: 23,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  fontFamily: FONTS.sans,
                  fontSize: 22,
                  fontWeight: 500,
                  letterSpacing: 0.4,
                  color: mode.soft,
                  opacity: toolsIn,
                  transform: `translateX(${(1 - toolsIn) * -12}px)`,
                }}
              >
                <span style={{ width: 22, height: 2, background: mode.accent, opacity: 0.7 }} />
                {mode.tools}
              </div>
            </div>
          );
        })}
      </div>

      <div
        style={{
          position: 'absolute',
          left: 70,
          right: 70,
          top: 1202,
          height: 342,
          boxSizing: 'border-box',
          padding: '28px 32px 28px 38px',
          borderRadius: 28,
          background: 'rgba(255, 252, 246, 0.72)',
          border: '1px solid rgba(70, 48, 32, 0.105)',
          boxShadow: '0 18px 40px rgba(76, 51, 31, 0.08)',
          opacity: easeOutCubic(ramp(t, toolsAt, toolsAt + 0.45)),
          transform: `translateY(${(1 - easeOutCubic(ramp(t, toolsAt, toolsAt + 0.45))) * 24}px)`,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 28,
            bottom: 28,
            width: 6,
            borderRadius: 3,
            background: COLORS.accent,
          }}
        />
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 16,
          }}
        >
          <span
            style={{
              fontFamily: FONTS.serif,
              fontSize: 38,
              fontWeight: 800,
              color: COLORS.ink,
            }}
          >
            选不准？
          </span>
          <span style={{ fontFamily: FONTS.sans, fontSize: 27, color: COLORS.muted }}>
            从你的当下需要出发。
          </span>
        </div>
        <div
          style={{
            marginTop: 22,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            columnGap: 26,
            rowGap: 18,
          }}
        >
          {WHEN_TO_PICK.map(([number, title, hint], index) => (
            <div
              key={number}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                opacity: easeOutCubic(ramp(t, toolsAt + 0.3 + index * 0.16, toolsAt + 0.7 + index * 0.16)),
              }}
            >
              <span
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  background: COLORS.ink,
                  color: COLORS.paperLight,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: FONTS.mono,
                  fontSize: 15,
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {number}
              </span>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 27,
                    fontWeight: 650,
                    color: COLORS.ink,
                    lineHeight: 1.2,
                  }}
                >
                  {title}
                </div>
                <div
                  style={{
                    marginTop: 4,
                    fontFamily: FONTS.sans,
                    fontSize: 21,
                    color: COLORS.muted,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {hint}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </PaperStage>
  );
};
