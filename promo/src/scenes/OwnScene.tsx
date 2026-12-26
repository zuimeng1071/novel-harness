import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { easeOutCubic, ramp } from '../anim';
import { PaperStage, SectionKicker } from '../components/Stage';
import { COLORS, FONTS } from '../theme';
import { cueInScene, sceneDuration } from '../timeline';

const PRIVACY_ROWS = [
  {
    icon: 'device',
    title: '存在本机',
    desc: '会话、作品、设定，都在你的设备里。',
  },
  {
    icon: 'user',
    title: '无需账号',
    desc: '打开就写，不用注册，不绑手机号。',
  },
  {
    icon: 'cloud',
    title: '没有云同步',
    desc: '不上传云端，不被某个平台锁住。',
  },
] as const;

const FORMATS = [
  { name: 'TXT', ext: '.txt', label: '纯文本', color: '#9F3A22' },
  { name: 'MD', ext: '.md', label: 'Markdown', color: '#5B4A37' },
  { name: 'DOCX', ext: '.docx', label: 'Word 文档', color: '#35534A' },
  { name: 'JSON', ext: '.json', label: '结构化数据', color: '#7B4F2A' },
] as const;

const PrivacyIcon: React.FC<{ icon: (typeof PRIVACY_ROWS)[number]['icon'] }> = ({ icon }) => (
  <svg width="27" height="27" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {icon === 'device' ? (
      <>
        <rect x="6" y="8" width="20" height="16" rx="2.5" />
        <path d="M12 28h8M16 24v4M10.5 13h11M10.5 16.5h7" />
      </>
    ) : null}
    {icon === 'user' ? (
      <>
        <circle cx="16" cy="12.5" r="4.4" />
        <path d="M7.5 27c.9-5 4.2-7.6 8.5-7.6s7.6 2.6 8.5 7.6" />
        <path d="M24.3 4.4l4.2 4.2M28.5 4.4l-4.2 4.2" />
      </>
    ) : null}
    {icon === 'cloud' ? (
      <>
        <path d="M9.2 22.5h13.2a5.2 5.2 0 0 0 .7-10.35A8 8 0 0 0 7.9 11.5a5.6 5.6 0 0 0 1.3 11Z" />
        <path d="M6 5l20 22" />
      </>
    ) : null}
  </svg>
);

export const OwnScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const total = sceneDuration('own');
  const localAt = cueInScene('own', 's5_local');
  const exportAt = cueInScene('own', 's5_export');

  const headIn = easeOutCubic(ramp(t, 0.0, 0.48));
  const subIn = easeOutCubic(ramp(t, 0.08, 0.62));
  const desktopIn = easeOutCubic(ramp(t, 0.12, 0.76));
  const phoneIn = easeOutCubic(ramp(t, 0.24, 0.88));
  const exportIn = easeOutCubic(ramp(t, exportAt - 0.04, exportAt + 0.4));
  const float = Math.sin(t * 0.9) * 2.4;
  const subtleGlow = 0.86 + 0.14 * Math.sin(t * 0.55);
  const endProgress = ramp(t, total - 0.3, total);

  return (
    <PaperStage>
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(1000px 780px at 85% 48%, rgba(244,182,95,0.24), transparent 64%), radial-gradient(850px 700px at 96% 90%, rgba(212,79,42,0.10), transparent 66%)',
        }}
      />
      <SectionKicker index="04" label="本地优先" eyebrow="LOCAL-FIRST / YOUR STORY STAYS YOURS" />
      <div
        style={{
          position: 'absolute',
          right: 108,
          top: 56,
          fontFamily: FONTS.mono,
          fontSize: 13,
          letterSpacing: 2.2,
          color: 'rgba(26,22,19,0.42)',
          opacity: headIn,
        }}
      >
        NO ACCOUNT · NO CLOUD SYNC · PC + ANDROID
      </div>

      {/* Warm sun / lamp disc behind the devices */}
      <div
        style={{
          position: 'absolute',
          left: 1195,
          top: 165,
          width: 650,
          height: 650,
          borderRadius: '50%',
          background: 'radial-gradient(circle at 50% 48%, rgba(243,185,111,0.36) 0%, rgba(243,185,111,0.17) 45%, rgba(243,185,111,0) 70%)',
          opacity: subtleGlow,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 1274,
          top: 244,
          width: 492,
          height: 492,
          borderRadius: '50%',
          border: '1px solid rgba(26,22,19,0.075)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 1321,
          top: 291,
          width: 398,
          height: 398,
          borderRadius: '50%',
          border: '1px solid rgba(26,22,19,0.055)',
        }}
      />

      {/* Editorial left column */}
      <div
        style={{
          position: 'absolute',
          left: 108,
          top: 116,
          width: 900,
          opacity: 0.3 + 0.7 * headIn,
          transform: `translateY(${(1 - headIn) * 22}px)`,
        }}
      >
        <div
          style={{
            fontFamily: FONTS.serif,
            fontWeight: 860,
            fontSize: 93,
            lineHeight: 1.18,
            letterSpacing: -2.8,
            color: COLORS.ink,
          }}
        >
          故事，<span style={{ color: COLORS.accent }}>只属于你</span>。
        </div>
        <div
          style={{
            marginTop: 13,
            marginLeft: 4,
            fontFamily: FONTS.sans,
            fontSize: 26.5,
            lineHeight: 1.6,
            fontWeight: 350,
            letterSpacing: 0.45,
            color: '#5F5143',
            opacity: subIn,
          }}
        >
          本地优先的小说写作 harness。没有账号，也没有云同步。
        </div>
      </div>

      {/* Privacy pillars */}
      <div style={{ position: 'absolute', left: 112, top: 348, width: 780 }}>
        {PRIVACY_ROWS.map((row, index) => {
          const start = localAt + 0.22 + index * 0.48;
          const enter = easeOutCubic(ramp(t, start, start + 0.5));
          return (
            <div
              key={row.title}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 21,
                height: 74,
                marginBottom: 10,
                opacity: enter,
                transform: `translateX(${(1 - enter) * -22}px)`,
              }}
            >
              <span
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: 25,
                  background: 'rgba(212, 79, 42, 0.095)',
                  border: '1px solid rgba(212, 79, 42, 0.17)',
                  color: COLORS.accentDeep,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <PrivacyIcon icon={row.icon} />
              </span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 26,
                    lineHeight: 1.3,
                    fontWeight: 650,
                    color: COLORS.ink,
                    letterSpacing: 0.6,
                  }}
                >
                  {row.title}
                </span>
                <span
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 19,
                    lineHeight: 1.5,
                    fontWeight: 350,
                    color: '#6C5D4F',
                    letterSpacing: 0.35,
                  }}
                >
                  {row.desc}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Export formats */}
      <div style={{ position: 'absolute', left: 110, top: 614, width: 828 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 11,
            height: 42,
            opacity: exportIn,
            transform: `translateY(${(1 - exportIn) * 12}px)`,
          }}
        >
          <span style={{ fontFamily: FONTS.mono, fontSize: 13.5, fontWeight: 600, letterSpacing: 1.8, color: COLORS.accent }}>
            EXPORT /
          </span>
          <span
            style={{
              fontFamily: FONTS.serif,
              fontSize: 34,
              fontWeight: 780,
              letterSpacing: 0.15,
              color: COLORS.ink,
            }}
          >
            写好的书，是你的文件。
          </span>
        </div>

        <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
          {FORMATS.map((format, index) => {
            const start = exportAt + 0.46 + index * 0.20;
            const enter = easeOutCubic(ramp(t, start, start + 0.46));
            return (
              <div
                key={format.name}
                style={{
                  width: 198,
                  height: 98,
                  boxSizing: 'border-box',
                  padding: '14px 15px 12px 16px',
                  borderRadius: 18,
                  background: 'rgba(253, 250, 244, 0.84)',
                  border: '1px solid rgba(26, 22, 19, 0.12)',
                  boxShadow: '0 14px 32px rgba(82, 54, 32, 0.085), 0 2px 5px rgba(82, 54, 32, 0.05)',
                  opacity: enter,
                  transform: `translateY(${(1 - enter) * 26}px)`,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 26,
                      lineHeight: 1.15,
                      fontWeight: 650,
                      letterSpacing: -1,
                      color: format.color,
                    }}
                  >
                    {format.name}
                  </span>
                  <span style={{ fontFamily: FONTS.mono, fontSize: 13, color: 'rgba(26,22,19,0.40)', letterSpacing: 0.2 }}>{format.ext}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontFamily: FONTS.sans, fontSize: 18.5, fontWeight: 400, color: '#655548', letterSpacing: 0.3 }}>
                    {format.label}
                  </span>
                  <span style={{ width: 7, height: 7, borderRadius: 4, background: format.color, opacity: 0.65 }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Device captions */}
      <div
        style={{
          position: 'absolute',
          left: 980,
          top: 424,
          fontFamily: FONTS.mono,
          fontSize: 12.5,
          letterSpacing: 1.7,
          color: 'rgba(26,22,19,0.48)',
          opacity: desktopIn,
        }}
      >
        DESKTOP / 宽屏写作
      </div>
      <div
        style={{
          position: 'absolute',
          right: 94,
          top: 117,
          fontFamily: FONTS.mono,
          fontSize: 12.5,
          letterSpacing: 1.7,
          color: 'rgba(26,22,19,0.48)',
          opacity: phoneIn,
        }}
      >
        ANDROID / 竖向阅读
      </div>

      {/* Desktop mini window */}
      <div
        style={{
          position: 'absolute',
          left: 976,
          top: 464,
          width: 642,
          borderRadius: 19,
          overflow: 'hidden',
          background: '#1C1917',
          border: '1px solid rgba(72, 54, 39, 0.47)',
          boxShadow: '0 27px 64px rgba(67, 42, 24, 0.24), 0 6px 16px rgba(67, 42, 24, 0.14)',
          opacity: desktopIn,
          transform: `translateY(${(1 - desktopIn) * 30}px) rotate(-1.5deg)`,
          transformOrigin: '50% 60%',
          zIndex: 3,
        }}
      >
        <div
          style={{
            height: 34,
            boxSizing: 'border-box',
            padding: '0 13px',
            background: 'linear-gradient(180deg, #2A2521 0%, #1E1A17 100%)',
            display: 'flex',
            alignItems: 'center',
            position: 'relative',
          }}
        >
          <div style={{ display: 'flex', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: '#C86F52' }} />
            <span style={{ width: 8, height: 8, borderRadius: 4, background: '#C9A25E' }} />
            <span style={{ width: 8, height: 8, borderRadius: 4, background: '#708F7D' }} />
          </div>
          <span
            style={{
              position: 'absolute',
              left: '50%',
              top: 6,
              transform: 'translateX(-50%)',
              width: 230,
              height: 22,
              borderRadius: 7,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(255,255,255,0.065)',
              color: 'rgba(222,203,177,0.68)',
              fontFamily: FONTS.mono,
              fontSize: 10.5,
              letterSpacing: 0.35,
              whiteSpace: 'nowrap',
            }}
          >
            Novel Harness / Desktop
          </span>
        </div>
        <div style={{ width: 640, height: 360, overflow: 'hidden', background: COLORS.paper, lineHeight: 0 }}>
          <Img
            src={staticFile('live/home-fresh.png')}
            style={{ display: 'block', width: 640, height: 360, objectFit: 'cover' }}
          />
        </div>
      </div>

      {/* Phone with real Android build screenshot */}
      <div
        style={{
          position: 'absolute',
          left: 1468,
          top: 158,
          width: 364,
          boxSizing: 'border-box',
          padding: 10,
          borderRadius: 48,
          background: 'linear-gradient(145deg, #3E3630 0%, #1B1714 44%, #0C0B0A 100%)',
          border: '1px solid rgba(255, 255, 255, 0.18)',
          boxShadow: '0 38px 82px rgba(65, 40, 22, 0.34), 0 10px 23px rgba(65, 40, 22, 0.2), inset 0 0 0 1px rgba(255,255,255,0.055)',
          opacity: phoneIn,
          transform: `translateY(${(1 - phoneIn) * 38 + float}px) rotate(${2.2 - (1 - phoneIn) * 1.4}deg)`,
          transformOrigin: '50% 55%',
          zIndex: 7,
        }}
      >
        <div
          style={{
            width: 344,
            height: 764.44,
            borderRadius: 39,
            overflow: 'hidden',
            position: 'relative',
            background: '#EFE8DC',
            lineHeight: 0,
          }}
        >
          <Img
            src={staticFile('android/android-doc-preview.png')}
            style={{ display: 'block', width: 344, height: 764.44, objectFit: 'cover' }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(118deg, rgba(255,255,255,0.12) 0%, transparent 24%, transparent 76%, rgba(255,255,255,0.035) 100%)',
              pointerEvents: 'none',
            }}
          />
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 110,
          bottom: 52,
          fontFamily: FONTS.mono,
          fontSize: 12,
          letterSpacing: 2.1,
          color: 'rgba(26,22,19,0.34)',
          opacity: 1 - endProgress * 0.7,
        }}
      >
        INDEXEDDB ON-DEVICE STORAGE / EXPORT WHENEVER YOU WANT
      </div>
    </PaperStage>
  );
};
