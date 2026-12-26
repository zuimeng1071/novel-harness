import type { CSSProperties } from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  easeInOutCubic,
  easeOutCubic,
  layerOpacity,
  ramp,
  smoothstep,
} from '../anim';
import { PaperStage, SectionKicker } from '../components/Stage';
import { COLORS, FONTS } from '../theme';
import { cueInScene, sceneDuration } from '../timeline';

const FEATURES = [
  {
    index: '01',
    title: '设定卡',
    subtitle: '人物、地点、物品，连硬约束与当前状态一起记住。',
    tag: '3 张 · 本次实跑',
  },
  {
    index: '02',
    title: '伏笔看板',
    subtitle: '哪章埋的、是否回收、怎么兑现，都有据可查。',
    tag: '待回收 1 · 已回收 0',
  },
  {
    index: '03',
    title: '连续性笔记',
    subtitle: '每次写完，回写事实、状态与未解事项。',
    tag: 'memory/continuity.md',
  },
] as const;

const ScreenLayer: React.FC<{ file: string; opacity: number; style?: CSSProperties }> = ({ file, opacity, style }) => (
  <Img
    src={staticFile(`live/${file}`)}
    style={{
      position: 'absolute',
      width: 2000,
      height: 1125,
      maxWidth: 'none',
      left: -981,
      top: -16,
      opacity,
      ...style,
    }}
  />
);

export const BookScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const duration = sceneDuration('book');
  const cardsAt = cueInScene('book', 's3_cards');
  const foreshadowAt = cueInScene('book', 's3_foreshadow');
  const contextAt = cueInScene('book', 's3_context');

  const headIn = easeOutCubic(ramp(t, 0, 0.45));
  const headingOpacity = 0.35 + 0.65 * headIn;
  const phaseB = easeInOutCubic(ramp(t, cardsAt - 0.34, cardsAt + 0.18));

  const weights = [
    smoothstep(cardsAt - 0.15, cardsAt + 0.22, t) * (1 - smoothstep(foreshadowAt - 0.15, foreshadowAt + 0.22, t)),
    smoothstep(foreshadowAt - 0.15, foreshadowAt + 0.22, t) * (1 - smoothstep(contextAt - 0.15, contextAt + 0.22, t)),
    smoothstep(contextAt - 0.15, contextAt + 0.22, t),
  ];

  const docOut = cardsAt + 0.12;
  const entityIn = cardsAt - 0.12;
  const entityOut = cardsAt + 2.9;
  const detailIn = cardsAt + 2.68;
  const detailOut = foreshadowAt + 0.08;
  const foreIn = foreshadowAt - 0.12;
  const foreOut = contextAt + 0.08;
  const contIn = contextAt - 0.12;

  const screenOpacities = {
    doc: layerOpacity(t, -1, docOut),
    entities: layerOpacity(t, entityIn, entityOut),
    detail: layerOpacity(t, detailIn, detailOut),
    foreshadow: layerOpacity(t, foreIn, foreOut),
    continuity: layerOpacity(t, contIn, 999),
  };

  let statusText = '正文 · 1,220 字';
  if (t >= detailIn - 0.1) statusText = '设定卡 · 3 张';
  else if (t >= entityIn - 0.1) statusText = '人物设定卡 · 硬约束';
  if (t >= foreIn - 0.1) statusText = '伏笔 · 待回收 1 条';
  if (t >= contIn - 0.1) statusText = '连续性笔记 · 390 字';
  if (t < entityIn - 0.1) statusText = '正文 · 1,220 字';

  const panelIn = easeOutCubic(ramp(t, 0, 0.58));
  const fineZoom = 1 + 0.004 * easeInOutCubic(ramp(t, 0, duration));

  return (
    <PaperStage>
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(800px 700px at 99% 84%, rgba(212,79,42,0.09), transparent 65%), radial-gradient(900px 600px at 86% 2%, rgba(244,182,95,0.19), transparent 65%)',
        }}
      />
      <SectionKicker index="02" label="作品记忆" eyebrow="BOOK MEMORY / BIBLE & CONTINUITY" />

      {/* Left editorial column */}
      <div style={{ position: 'absolute', left: 108, top: 142, width: 610 }}>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 2,
            fontFamily: FONTS.mono,
            fontSize: 13.5,
            fontWeight: 600,
            letterSpacing: 2.6,
            color: COLORS.accent,
            opacity: headingOpacity,
          }}
        >
          THE BOOK REMEMBERS
        </div>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 42,
            width: 590,
            height: 200,
            fontFamily: FONTS.serif,
            fontWeight: 850,
            fontSize: 78,
            lineHeight: 1.17,
            letterSpacing: -2.6,
            color: COLORS.ink,
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 0,
              opacity: (1 - phaseB) * headingOpacity,
              transform: `translateY(${-phaseB * 20 + (1 - headIn) * 24}px)`,
            }}
          >
            <div>最怕写着写着，</div>
            <div>
              就<span style={{ color: 'rgba(26,22,19,0.52)' }}>忘了</span>
              <span style={{ color: COLORS.accent }}>。</span>
            </div>
          </div>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              opacity: phaseB,
              transform: `translateY(${(1 - phaseB) * 24}px)`,
            }}
          >
            <div>写进作品，</div>
            <div>
              就不会<span style={{ color: COLORS.accent }}>散</span>。
            </div>
          </div>
        </div>
      </div>

      {/* Feature list */}
      <div style={{ position: 'absolute', left: 108, top: 393, width: 606 }}>
        {FEATURES.map((feature, index) => {
          const active = weights[index];
          const enterStart = cardsAt - 0.62 + index * 0.12;
          const enter = easeOutCubic(ramp(t, enterStart, enterStart + 0.46));
          const chipBackground = active > 0.5 ? 'rgba(212, 79, 42, 0.10)' : 'rgba(26, 22, 19, 0.055)';
          const chipColor = active > 0.5 ? COLORS.accentDeep : COLORS.muted;
          return (
            <div
              key={feature.title}
              style={{
                position: 'relative',
                height: 118,
                boxSizing: 'border-box',
                marginBottom: 16,
                padding: '19px 22px 18px 24px',
                borderRadius: 19,
                overflow: 'hidden',
                background: `rgba(253, 250, 244, ${0.70 + 0.24 * active})`,
                border: `1px solid rgba(${active > 0.5 ? '212, 79, 42' : '26, 22, 19'}, ${0.10 + (active > 0.5 ? 0.26 : 0) * active})`,
                boxShadow: `0 16px 34px rgba(92, 57, 32, ${0.035 + 0.095 * active}), 0 2px 5px rgba(60, 40, 25, 0.045)`,
                opacity: enter,
                transform: `translate(${10 * active}px, ${(1 - enter) * 18}px)`,
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 20,
                  bottom: 20,
                  width: 4,
                  borderRadius: 2,
                  background: COLORS.accent,
                  opacity: active,
                }}
              />
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <span
                  style={{
                    width: 34,
                    paddingTop: 8,
                    fontFamily: FONTS.mono,
                    fontSize: 13.5,
                    fontWeight: 600,
                    color: active > 0.5 ? COLORS.accent : 'rgba(26,22,19,0.42)',
                    letterSpacing: 0.5,
                  }}
                >
                  {feature.index}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <span
                      style={{
                        fontFamily: FONTS.serif,
                        fontWeight: 800,
                        fontSize: 30,
                        lineHeight: 1.25,
                        letterSpacing: 0.4,
                        color: COLORS.ink,
                      }}
                    >
                      {feature.title}
                    </span>
                    <span
                      style={{
                        flexShrink: 0,
                        padding: '4px 10px',
                        borderRadius: 999,
                        fontFamily: FONTS.sans,
                        fontSize: 12.5,
                        fontWeight: 500,
                        letterSpacing: 0.2,
                        color: chipColor,
                        background: chipBackground,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {feature.tag}
                    </span>
                  </div>
                  <div
                    style={{
                      marginTop: 5,
                      fontFamily: FONTS.sans,
                      fontSize: 18.5,
                      lineHeight: 1.55,
                      letterSpacing: 0.25,
                      color: 'rgba(69, 57, 46, 0.88)',
                    }}
                  >
                    {feature.subtitle}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Fine print under the list */}
      <div
        style={{
          position: 'absolute',
          left: 116,
          top: 815,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          fontFamily: FONTS.mono,
          fontSize: 12.5,
          letterSpacing: 1.6,
          color: 'rgba(26,22,19,0.36)',
          opacity: ramp(t, cardsAt + 0.45, cardsAt + 1.0),
        }}
      >
        <span style={{ width: 28, height: 1, background: 'rgba(26,22,19,0.24)' }} />
        <span>WRITE IT DOWN. THEN IT STAYS.</span>
      </div>

      {/* Right: live book panel, cropped to the drawer */}
      <div
        style={{
          position: 'absolute',
          left: 792,
          top: 82,
          width: 1000,
          height: 893,
          borderRadius: 26,
          overflow: 'hidden',
          background: '#EFE6D9',
          border: '1px solid rgba(26, 22, 19, 0.17)',
          boxShadow: '0 38px 90px rgba(63, 38, 22, 0.20), 0 8px 22px rgba(63, 38, 22, 0.10)',
          opacity: 0.35 + 0.65 * panelIn,
          transform: `translate(${(1 - panelIn) * 36}px, ${(1 - panelIn) * 14}px) scale(${0.985 + 0.015 * panelIn})`,
          transformOrigin: '60% 40%',
          zIndex: 10,
        }}
      >
        <AbsoluteFill style={{ transform: `scale(${fineZoom})`, transformOrigin: '55% 42%' }}>
          <ScreenLayer file="book-documents.png" opacity={screenOpacities.doc} />
          <ScreenLayer file="book-entities.png" opacity={screenOpacities.entities} />
          <ScreenLayer file="book-entity-chen-du.png" opacity={screenOpacities.detail} />
          <ScreenLayer file="book-foreshadows.png" opacity={screenOpacities.foreshadow} />
          <ScreenLayer file="book-continuity.png" opacity={screenOpacities.continuity} />
        </AbsoluteFill>

        {/* Warm top-edge sheen helps the crop read as a live product panel */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(115deg, rgba(255,255,255,0.10), transparent 24%, transparent 80%, rgba(95,61,34,0.04))',
            pointerEvents: 'none',
          }}
        />

        <div
          style={{
            position: 'absolute',
            left: 22,
            bottom: 18,
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            padding: '8px 13px',
            borderRadius: 999,
            background: 'rgba(22, 19, 17, 0.82)',
            color: '#F8EDDF',
            boxShadow: '0 8px 24px rgba(26, 17, 10, 0.18)',
            backdropFilter: 'blur(8px)',
            fontFamily: FONTS.mono,
            fontSize: 12.5,
            letterSpacing: 0.3,
            whiteSpace: 'nowrap',
            zIndex: 5,
          }}
        >
          <span style={{ width: 6, height: 6, borderRadius: 3, background: COLORS.amber, boxShadow: '0 0 10px rgba(244,182,95,0.7)' }} />
          <span style={{ fontFamily: FONTS.sans, fontWeight: 500, fontSize: 13.5 }}>{statusText}</span>
        </div>
      </div>
    </PaperStage>
  );
};
