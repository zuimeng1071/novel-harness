import { AbsoluteFill, Img, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { clamp, easeInOutCubic, easeOutCubic, ramp } from '../anim';
import { BrowserWindow } from '../components/BrowserWindow';
import { PaperStage, SectionKicker } from '../components/Stage';
import { COLORS, FONTS } from '../theme';
import { TIMELINE, sceneDuration } from '../timeline';

const CLIP_START_REL = 6.15;
const CLIP_DURATION = TIMELINE.video.liveClipDurationSec;
const CLIP_END_REL = CLIP_START_REL + CLIP_DURATION;
const CLIP_START_FRAME = Math.round(CLIP_START_REL * TIMELINE.fps);
const CLIP_DURATION_FRAMES = Math.round(CLIP_DURATION * TIMELINE.fps);

const STATS = [
  { value: '1,220', unit: '字', label: '第一章正文' },
  { value: '8', unit: '步', label: '工具调用' },
  { value: '3', unit: '张', label: '设定卡' },
  { value: '1', unit: '条', label: '待回收伏笔' },
];

const ClipLayer: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = 1 - ramp(frame / fps, CLIP_DURATION - 0.32, CLIP_DURATION - 0.04);
  return (
    <AbsoluteFill style={{ opacity, zIndex: 5 }}>
      <OffthreadVideo
        src={staticFile('live/live-run-timelapse.mp4')}
        muted
        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      />
    </AbsoluteFill>
  );
};

export const ProofScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const duration = sceneDuration('proof');
  const entry = easeOutCubic(ramp(t, 0, 0.5));
  const zoom = 1.003 + 0.011 * easeInOutCubic(clamp(t / duration));
  const windowTransform = `translateY(${(1 - entry) * 14}px) scale(${zoom})`;
  const headerOpacity = easeOutCubic(ramp(t, 0.1, 0.55));
  const imgCrossfade = easeInOutCubic(ramp(t, 1.36, 1.76));
  const thinkingT = t;
  const subtleDrift = 1 + 0.006 * easeInOutCubic(clamp(thinkingT / 6.5));

  const statsStart = CLIP_END_REL - 0.83;
  const statsVisible = ramp(t, statsStart - 0.1, statsStart + 0.3);
  const realBadgePulse = 0.68 + 0.28 * Math.sin(t * 2.6);

  return (
    <PaperStage>
      <AbsoluteFill style={{ background: 'radial-gradient(900px 600px at 92% 12%, rgba(244,182,95,0.2), transparent 65%)' }} />

      <div style={{ opacity: headerOpacity }}>
        <SectionKicker
          index="01"
          label="真机实跑"
          eyebrow="REAL RUN / 2026.12.18"
          tone="paper"
          style={{ left: 200, top: 34 }}
        />
        <div
          style={{
            position: 'absolute',
            right: 200,
            top: 32,
            zIndex: 25,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '9px 17px',
            borderRadius: 999,
            background: 'rgba(24, 21, 19, 0.93)',
            color: '#F8EDDF',
            boxShadow: '0 12px 30px rgba(45, 32, 22, 0.17)',
            border: '1px solid rgba(255,241,222,0.1)',
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              background: '#8DBA98',
              boxShadow: `0 0 ${8 + realBadgePulse * 8}px rgba(141, 186, 152, 0.65)`,
            }}
          />
          <span style={{ fontFamily: FONTS.sans, fontSize: 17, fontWeight: 500, letterSpacing: 0.4 }}>DeepSeek 官方</span>
          <span style={{ opacity: 0.36 }}>/</span>
          <span style={{ fontFamily: FONTS.mono, fontSize: 15, letterSpacing: 0.2 }}>deepseek-v4-pro</span>
          <span style={{ width: 1, height: 16, background: 'rgba(248,237,223,0.18)', margin: '0 2px' }} />
          <span style={{ fontFamily: FONTS.mono, fontSize: 12.5, letterSpacing: 1, color: '#B6D2B9' }}>真实调用</span>
        </div>
      </div>

      {/* A very faint editorial index behind the window */}
      <div
        style={{
          position: 'absolute',
          left: 164,
          top: 88,
          fontFamily: FONTS.serif,
          fontSize: 210,
          lineHeight: 1,
          fontWeight: 900,
          color: 'rgba(26, 22, 19, 0.035)',
          letterSpacing: -10,
          userSelect: 'none',
        }}
      >
        01
      </div>

      <div
        style={{
          position: 'absolute',
          left: 200,
          top: 80,
          transform: windowTransform,
          transformOrigin: '50% 50%',
          zIndex: 10,
        }}
      >
        <BrowserWindow width={1520} bodyHeight={855} address="Novel Harness / 真机实跑">
          {/* Layer 1: final still, used as the backdrop and the freeze-frame after the replay */}
          <Img
            src={staticFile('live/live-final.png')}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
          />

          {/* Layer 2: the quiet before the tool calls */}
          {frame < CLIP_START_FRAME ? (
            <AbsoluteFill style={{ zIndex: 4, overflow: 'hidden' }}>
              <Img
                src={staticFile('live/live-ready.png')}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  opacity: 1 - imgCrossfade,
                  transform: `scale(${subtleDrift})`,
                }}
              />
              <Img
                src={staticFile('live/live-thinking.png')}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  opacity: imgCrossfade,
                  transform: `scale(${subtleDrift})`,
                }}
              />
            </AbsoluteFill>
          ) : null}

          {/* Layer 3: the compressed real-run replay (3×), fading into the final still */}
          <Sequence from={CLIP_START_FRAME} durationInFrames={CLIP_DURATION_FRAMES} layout="none">
            <ClipLayer />
          </Sequence>

          {/* Proof strip: numbers are read from this run's own UI metadata */}
          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: 638,
              transform: 'translateX(-50%)',
              width: 960,
              height: 80,
              borderRadius: 18,
              background: 'rgba(253, 250, 244, 0.955)',
              border: '1px solid rgba(27, 24, 21, 0.11)',
              boxShadow: '0 16px 42px rgba(64, 43, 26, 0.16), 0 2px 8px rgba(64, 43, 26, 0.08)',
              display: 'flex',
              alignItems: 'stretch',
              overflow: 'hidden',
              opacity: statsVisible,
              zIndex: 20,
            }}
          >
            {STATS.map((stat, index) => {
              const itemIn = easeOutCubic(ramp(t, statsStart + index * 0.17, statsStart + index * 0.17 + 0.42));
              return (
                <div
                  key={stat.label}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderLeft: index === 0 ? 'none' : '1px solid rgba(27, 24, 21, 0.09)',
                    opacity: itemIn,
                    transform: `translateY(${(1 - itemIn) * 8}px)`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span
                      style={{
                        fontFamily: FONTS.serif,
                        fontSize: 30,
                        fontWeight: 800,
                        color: COLORS.ink,
                        lineHeight: 1,
                        letterSpacing: -0.5,
                      }}
                    >
                      {stat.value}
                    </span>
                    <span style={{ fontFamily: FONTS.sans, fontSize: 15, color: COLORS.muted, fontWeight: 500 }}>
                      {stat.unit}
                    </span>
                  </div>
                  <span style={{ fontFamily: FONTS.sans, fontSize: 13.5, color: COLORS.muted, marginTop: 6, letterSpacing: 0.6 }}>
                    {stat.label}
                  </span>
                </div>
              );
            })}
          </div>
        </BrowserWindow>
      </div>

    </PaperStage>
  );
};
