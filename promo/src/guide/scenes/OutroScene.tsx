import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { easeOutCubic, ramp } from '../../anim';
import { Rain } from '../../components/Rain';
import { BrandMark, NightStage } from '../../components/Stage';
import { COLORS, FONTS } from '../../theme';

const CHIPS = ['PC + Android', '本地保存', 'TXT / MD / DOCX / JSON'];

const OpenBook: React.FC<{ opacity: number; lift: number }> = ({ opacity, lift }) => (
  <svg
    width="356"
    height="206"
    viewBox="0 0 356 206"
    fill="none"
    aria-hidden
    style={{
      opacity,
      transform: `translateY(${lift}px)`,
      filter: 'drop-shadow(0 0 24px rgba(244,182,95,0.25))',
    }}
  >
    <defs>
      <linearGradient id="guide-book-left" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FFE1A9" stopOpacity="0.15" />
        <stop offset="100%" stopColor="#F2B15F" stopOpacity="0.045" />
      </linearGradient>
      <linearGradient id="guide-book-right" x1="1" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FFE1A9" stopOpacity="0.11" />
        <stop offset="100%" stopColor="#F2B15F" stopOpacity="0.04" />
      </linearGradient>
    </defs>
    <path
      d="M178 46C140 25 88 22 38 39V167C88 150 140 154 178 178Z"
      fill="url(#guide-book-left)"
      stroke="#F3C179"
      strokeWidth="3.2"
      strokeLinejoin="round"
    />
    <path
      d="M178 46C216 25 268 22 318 39V167C268 150 216 154 178 178Z"
      fill="url(#guide-book-right)"
      stroke="#F3C179"
      strokeWidth="3.2"
      strokeLinejoin="round"
    />
    <path d="M178 47V178" stroke="#FFE2AF" strokeWidth="3.2" strokeLinecap="round" />
    <path d="M62 69C92 62 124 66 151 78M62 94C92 87 124 91 151 103M62 119C92 112 116 115 137 123" stroke="#F7D49D" strokeOpacity="0.48" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M294 67C264 61 232 65 205 77M294 92C264 86 232 90 205 102M286 118C264 113 240 115 219 122" stroke="#F7D49D" strokeOpacity="0.42" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M38 39 25 45V172L38 167M318 39l13 6v127l-13-5" stroke="#E7A757" strokeOpacity="0.55" strokeWidth="2.6" strokeLinejoin="round" />
    <circle cx="178" cy="24" r="3" fill="#FFD995" />
    <circle cx="154" cy="14" r="1.8" fill="#FFD995" opacity="0.8" />
    <circle cx="206" cy="17" r="1.5" fill="#FFD995" opacity="0.65" />
  </svg>
);

export const OutroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const titleIn = easeOutCubic(ramp(t, 0.05, 0.65));
  const subIn = easeOutCubic(ramp(t, 0.55, 1.15));
  const ctaIn = easeOutCubic(ramp(t, 1.95, 2.5));
  const bookIn = easeOutCubic(ramp(t, 0.35, 1.15));
  const lineGrow = easeOutCubic(ramp(t, 0.7, 1.45));

  return (
    <NightStage glow="top" grain={0.12}>
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(760px 760px at 50% 35%, rgba(244,182,95,0.16), transparent 68%), radial-gradient(600px 500px at 10% 96%, rgba(211,84,44,0.14), transparent 70%)',
        }}
      />
      <AbsoluteFill style={{ opacity: 0.48 }}>
        <Rain time={t + 3.1} seed={2712} count={46} intensity={0.52} color="160,190,200" />
      </AbsoluteFill>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 282,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 19,
          opacity: easeOutCubic(ramp(t, 0, 0.5)),
        }}
      >
        <BrandMark size={68} />
        <div>
          <div
            style={{
              fontFamily: FONTS.serif,
              fontSize: 44,
              fontWeight: 800,
              lineHeight: 1.08,
              color: COLORS.nightText,
              letterSpacing: 0.5,
            }}
          >
            Novel Harness
          </div>
          <div
            style={{
              marginTop: 7,
              fontFamily: FONTS.mono,
              fontSize: 18,
              letterSpacing: 3.4,
              color: 'rgba(244,182,95,0.78)',
            }}
          >
            AI 小说写作工作台
          </div>
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 40,
          right: 40,
          top: 502,
          textAlign: 'center',
          opacity: 0.18 + 0.82 * titleIn,
          transform: `translateY(${(1 - titleIn) * 26}px)`,
        }}
      >
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 132,
            fontWeight: 850,
            letterSpacing: -1.6,
            lineHeight: 1.15,
            color: COLORS.nightText,
          }}
        >
          把脑洞，
        </div>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 152,
            fontWeight: 900,
            letterSpacing: -2.6,
            lineHeight: 1.15,
            color: '#FFD795',
            textShadow: '0 14px 48px rgba(244,182,95,0.22)',
          }}
        >
          写成作品。
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: 872,
          width: 340 * lineGrow,
          height: 7,
          marginLeft: -170 * lineGrow,
          borderRadius: 4,
          background: 'linear-gradient(90deg, rgba(212,79,42,0) 0%, #E76B42 20%, #F2BC75 80%, rgba(244,182,95,0) 100%)',
        }}
      />

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 914,
          textAlign: 'center',
          fontFamily: FONTS.serif,
          fontSize: 46,
          fontWeight: 600,
          letterSpacing: 8,
          color: 'rgba(247,235,217,0.78)',
          opacity: subIn,
          transform: `translateY(${(1 - subIn) * 16}px)`,
        }}
      >
        从第一句话开始。
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 1048,
          display: 'flex',
          justifyContent: 'center',
          opacity: ctaIn,
          transform: `translateY(${(1 - ctaIn) * 20}px) scale(${0.97 + 0.03 * ctaIn})`,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            padding: '25px 42px 25px 40px',
            borderRadius: 999,
            background: 'linear-gradient(145deg, #E56A42 0%, #CD4D2C 50%, #B83F24 100%)',
            color: '#FFF8EC',
            fontFamily: FONTS.sans,
            fontSize: 34,
            fontWeight: 650,
            letterSpacing: 1.0,
            boxShadow:
              '0 24px 50px rgba(174,62,31,0.36), 0 0 0 1px rgba(255,222,175,0.3), inset 0 1px 0 rgba(255,255,255,0.30)',
          }}
        >
          打开 Novel Harness，写下第一句
          <span
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              background: 'rgba(255,247,233,0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 29,
              lineHeight: 1,
            }}
          >
            →
          </span>
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 1174,
          display: 'flex',
          justifyContent: 'center',
          gap: 14,
        }}
      >
        {CHIPS.map((chip, index) => {
          const chipIn = easeOutCubic(ramp(t, 2.25 + index * 0.18, 2.68 + index * 0.18));
          return (
            <div
              key={chip}
              style={{
                padding: '12px 20px',
                borderRadius: 999,
                background: 'rgba(255,248,235,0.065)',
                border: '1px solid rgba(255,242,222,0.16)',
                color: 'rgba(247,235,217,0.78)',
                fontFamily: FONTS.mono,
                fontSize: 18,
                letterSpacing: 0.5,
                whiteSpace: 'nowrap',
                opacity: chipIn,
                transform: `translateY(${(1 - chipIn) * 12}px)`,
              }}
            >
              {chip}
            </div>
          );
        })}
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 1314,
          display: 'flex',
          justifyContent: 'center',
        }}
      >
        <OpenBook opacity={0.2 + 0.8 * bookIn} lift={(1 - bookIn) * 18} />
      </div>
    </NightStage>
  );
};
