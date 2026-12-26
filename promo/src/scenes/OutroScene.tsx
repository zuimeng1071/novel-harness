import { useCurrentFrame, useVideoConfig } from 'remotion';
import { easeInOutCubic, easeOutCubic, ramp } from '../anim';
import { Rain } from '../components/Rain';
import { BrandMark, NightStage } from '../components/Stage';
import { COLORS, FONTS } from '../theme';
import { TIMELINE } from '../timeline';

const CHIPS = ['本地优先', 'PC + Android', 'DeepSeek 官方模型实跑'] as const;

export const OutroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const brandIn = easeOutCubic(ramp(t, 0.0, 0.52));
  const titleReveal = easeInOutCubic(ramp(t, 0.55, 2.24));
  const ornamentIn = easeInOutCubic(ramp(t, 2.12, 2.75));
  const subIn = easeOutCubic(ramp(t, 3.2, 3.86));
  const ctaIn = easeOutCubic(ramp(t, 3.75, 4.3));
  const bookIn = easeInOutCubic(ramp(t, 1.08, 2.2));
  const breath = 0.94 + 0.06 * Math.sin(t * 0.8);

  return (
    <NightStage glow="top">
      <Rain time={t + 7.4} seed={90217} count={64} intensity={0.58} color="160, 188, 197" />

      {/* Warm halo and quiet concentric rings behind the closing line */}
      <div
        style={{
          position: 'absolute',
          left: 260,
          top: -170,
          width: 1400,
          height: 930,
          background: 'radial-gradient(ellipse at 50% 46%, rgba(244,182,95,0.20) 0%, rgba(244,182,95,0.075) 34%, rgba(244,182,95,0) 70%)',
          opacity: breath,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 470,
          top: -50,
          width: 980,
          height: 980,
          borderRadius: '50%',
          border: '1px solid rgba(247, 231, 207, 0.055)',
          transform: `scale(${0.98 + 0.02 * titleReveal})`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 590,
          top: 70,
          width: 740,
          height: 740,
          borderRadius: '50%',
          border: '1px solid rgba(247, 231, 207, 0.045)',
        }}
      />

      {/* A small warm glow like the streetlamp from the opening, kept deliberately out of focus */}
      <div
        style={{
          position: 'absolute',
          right: 170,
          top: 136,
          width: 250,
          height: 250,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(255,209,133,0.42) 0%, rgba(244,182,95,0.15) 34%, rgba(244,182,95,0) 70%)',
          opacity: breath,
        }}
      />
      <div
        style={{
          position: 'absolute',
          right: 286,
          top: 248,
          width: 13,
          height: 13,
          borderRadius: 7,
          background: '#FFE8B8',
          boxShadow: '0 0 30px rgba(255,213,140,0.85), 0 0 80px rgba(244,182,95,0.55)',
        }}
      />

      {/* Top brand lock-up */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 102,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 16,
          opacity: 0.25 + 0.75 * brandIn,
          transform: `translateY(${(1 - brandIn) * 10}px)`,
        }}
      >
        <BrandMark size={52} />
        <span style={{ fontFamily: FONTS.serif, fontSize: 31, fontWeight: 800, letterSpacing: 0.3, color: COLORS.nightText }}>
          Novel Harness
        </span>
        <span style={{ width: 1, height: 23, background: 'rgba(247,235,217,0.25)', margin: '0 4px' }} />
        <span style={{ fontFamily: FONTS.mono, fontSize: 13.5, letterSpacing: 2.4, color: 'rgba(247,235,217,0.52)' }}>
          小说写作 HARNESS
        </span>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 82,
          top: 54,
          fontFamily: FONTS.mono,
          fontSize: 12.5,
          letterSpacing: 2.1,
          color: 'rgba(247,235,217,0.36)',
          opacity: brandIn,
        }}
      >
        A NOVEL HARNESS PROMO FILM / 2026
      </div>
      <div
        style={{
          position: 'absolute',
          right: 82,
          top: 54,
          fontFamily: FONTS.mono,
          fontSize: 12.5,
          letterSpacing: 2.1,
          color: 'rgba(247,235,217,0.36)',
          opacity: brandIn,
        }}
      >
        FIN / 88″
      </div>

      {/* Main tagline. A left-to-right clip reveal writes it like a line being set. */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 284,
          textAlign: 'center',
          padding: '12px 0 20px',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'inline-block',
            fontFamily: FONTS.serif,
            fontSize: 132,
            lineHeight: 1.17,
            fontWeight: 900,
            letterSpacing: 0.4,
            whiteSpace: 'nowrap',
            color: COLORS.nightText,
            textShadow: '0 16px 48px rgba(0,0,0,0.28)',
            clipPath: `inset(-30px ${(1 - titleReveal) * 100}% -30px -20px)`,
            transform: `translateY(${(1 - titleReveal) * 10}px)`,
          }}
        >
          把脑洞，写成
          <span
            style={{
              background: 'linear-gradient(180deg, #FFE0A2 0%, #F4B65F 78%)',
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
            }}
          >
            作品
          </span>
          。
        </div>
      </div>

      {/* Ornament rule */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 470,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 18,
          opacity: ornamentIn,
        }}
      >
        <span
          style={{
            width: 250,
            height: 1,
            background: 'linear-gradient(90deg, transparent, rgba(244,182,95,0.62))',
            transform: `scaleX(${ornamentIn})`,
            transformOrigin: 'right center',
          }}
        />
        <span
          style={{
            width: 9,
            height: 9,
            borderRadius: 2,
            background: COLORS.amberLight,
            transform: 'rotate(45deg)',
            boxShadow: '0 0 16px rgba(244,182,95,0.55)',
          }}
        />
        <span
          style={{
            width: 250,
            height: 1,
            background: 'linear-gradient(90deg, rgba(244,182,95,0.62), transparent)',
            transform: `scaleX(${ornamentIn})`,
            transformOrigin: 'left center',
          }}
        />
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 500,
          textAlign: 'center',
          opacity: subIn,
          transform: `translateY(${(1 - subIn) * 12}px)`,
        }}
      >
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 45,
            lineHeight: 1.3,
            fontWeight: 550,
            letterSpacing: 2.2,
            color: '#EADAC3',
          }}
        >
          聊天是入口，作品才是答案。
        </div>
        <div
          style={{
            marginTop: 11,
            fontFamily: FONTS.sans,
            fontSize: 27,
            lineHeight: 1.5,
            fontWeight: 300,
            letterSpacing: 2.4,
            color: 'rgba(244, 195, 127, 0.87)',
            opacity: ctaIn,
          }}
        >
          从一句脑洞开始。
        </div>
      </div>

      {/* Chips */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 652,
          display: 'flex',
          justifyContent: 'center',
          gap: 16,
        }}
      >
        {CHIPS.map((chip, index) => {
          const start = 4.45 + index * 0.14;
          const enter = easeOutCubic(ramp(t, start, start + 0.44));
          return (
            <div
              key={chip}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 21px',
                borderRadius: 999,
                background: 'rgba(255, 249, 239, 0.062)',
                border: '1px solid rgba(249, 231, 207, 0.17)',
                fontFamily: FONTS.sans,
                fontSize: 20.5,
                fontWeight: 400,
                letterSpacing: 0.6,
                color: '#EADAC5',
                opacity: enter,
                transform: `translateY(${(1 - enter) * 12}px)`,
                boxShadow: '0 14px 30px rgba(0,0,0,0.10), inset 0 1px 0 rgba(255,255,255,0.04)',
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  background: index === 2 ? '#9CC4A5' : COLORS.amber,
                  boxShadow: index === 2 ? '0 0 10px rgba(156,196,165,0.65)' : '0 0 10px rgba(244,182,95,0.55)',
                }}
              />
              {chip}
            </div>
          );
        })}
      </div>

      {/* An open book drawn in light, closing the film with the object it is about */}
      <div
        style={{
          position: 'absolute',
          left: 590,
          top: 746,
          width: 740,
          height: 186,
          opacity: 0.30 + 0.70 * bookIn,
          transform: `translateY(${(1 - bookIn) * 18}px)`,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 120,
            top: 14,
            width: 500,
            height: 150,
            background: 'radial-gradient(ellipse at center, rgba(244,182,95,0.17), transparent 70%)',
            filter: 'blur(10px)',
          }}
        />
        <svg width="740" height="186" viewBox="0 0 740 186" fill="none" aria-hidden style={{ position: 'relative' }}>
          <defs>
            <linearGradient id="outro-book-stroke" x1="0" y1="0" x2="740" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#F4B65F" stopOpacity="0.08" />
              <stop offset="0.22" stopColor="#F4B65F" stopOpacity="0.6" />
              <stop offset="0.5" stopColor="#FFE0A2" stopOpacity="0.86" />
              <stop offset="0.78" stopColor="#F4B65F" stopOpacity="0.6" />
              <stop offset="1" stopColor="#F4B65F" stopOpacity="0.08" />
            </linearGradient>
            <linearGradient id="outro-page-fill" x1="370" y1="25" x2="370" y2="178" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#F9D89F" stopOpacity="0.085" />
              <stop offset="1" stopColor="#F4B65F" stopOpacity="0.015" />
            </linearGradient>
          </defs>
          <path
            d="M370 48 C311 17 218 13 122 24 L122 137 C221 127 307 134 370 168 C433 134 519 127 618 137 L618 24 C522 13 429 17 370 48Z"
            fill="url(#outro-page-fill)"
            stroke="url(#outro-book-stroke)"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path d="M370 48V168" stroke="url(#outro-book-stroke)" strokeWidth="2.2" />
          <g stroke="url(#outro-book-stroke)" strokeWidth="1.6" strokeLinecap="round" opacity="0.62">
            <path d="M165 52 C230 44 297 50 343 68" />
            <path d="M165 76 C230 68 297 74 343 92" />
            <path d="M165 100 C230 92 297 98 343 116" />
            <path d="M165 124 C215 118 270 122 310 134" />
            <path d="M575 52 C510 44 443 50 397 68" />
            <path d="M575 76 C510 68 443 74 397 92" />
            <path d="M575 100 C510 92 443 98 397 116" />
            <path d="M575 124 C525 118 470 122 430 134" />
          </g>
          <circle cx="370" cy="177" r="2.4" fill="#FFE0A2" opacity="0.72" />
        </svg>
      </div>

      {/* Bottom credits stay at the edges so the caption pill never collides */}
      <div
        style={{
          position: 'absolute',
          left: 82,
          bottom: 31,
          fontFamily: FONTS.mono,
          fontSize: 12,
          letterSpacing: 2.0,
          color: 'rgba(247,235,217,0.31)',
        }}
      >
        NOVEL HARNESS / PROJECT PROMO
      </div>
      <div
        style={{
          position: 'absolute',
          right: 82,
          bottom: 31,
          fontFamily: FONTS.mono,
          fontSize: 12,
          letterSpacing: 2.0,
          color: 'rgba(247,235,217,0.31)',
        }}
      >
        {`BPM 84 / 2026 / ${TIMELINE.durationSec.toFixed(0)}″`}
      </div>
    </NightStage>
  );
};
