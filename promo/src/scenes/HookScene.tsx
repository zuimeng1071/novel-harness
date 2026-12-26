import { useMemo } from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  easeInCubic,
  easeInOutCubic,
  lerp,
  mulberry32,
  ramp,
  takeChars,
} from '../anim';
import { Rain } from '../components/Rain';
import { BrandMark, Grain } from '../components/Stage';
import { COLORS, FONTS } from '../theme';
import { cueInScene, sceneDuration } from '../timeline';

const IDEA_LINE_ONE = '暴雨夜，';
const IDEA_LINE_TWO = '修灯人捡到一封';
const IDEA_LINE_THREE = '寄给十年后的信。';

const DUST = (() => {
  const random = mulberry32(1107);
  return Array.from({ length: 26 }, () => ({
    x: 1020 + random() * 740,
    y: 200 + random() * 660,
    radius: 1.2 + random() * 2.5,
    phase: random() * Math.PI * 2,
    drift: 14 + random() * 26,
    speed: 0.35 + random() * 0.6,
    alpha: 0.18 + random() * 0.48,
  }));
})();

export const HookScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const total = sceneDuration('hook');
  const questionAt = cueInScene('hook', 's1_question');
  const answerAt = cueInScene('hook', 's1_answer');

  const charsTwo = Math.floor(ramp(t, 0.05, 1.32) * Array.from(IDEA_LINE_TWO).length);
  const charsThree = Math.floor(ramp(t, 1.28, 2.92) * Array.from(IDEA_LINE_THREE).length);
  const typedTwo = takeChars(IDEA_LINE_TWO, charsTwo);
  const typedThree = takeChars(IDEA_LINE_THREE, charsThree);
  const typingLineTwo = charsTwo < Array.from(IDEA_LINE_TWO).length;
  const cursorOn = Math.floor(t * 3.3) % 2 === 0 && t < 4.15;

  const answerP = easeInOutCubic(ramp(t, answerAt + 0.05, answerAt + 1.4));
  const ideaOpacity = lerp(1, 0.5, answerP);
  const ideaY = lerp(0, -14, answerP);
  const introP = easeInOutCubic(ramp(t, 0, 0.7));
  const flicker = 0.93 + 0.045 * Math.sin(t * 7.3) + 0.024 * Math.sin(t * 17.1 + 1.3);

  const hintP = ramp(t, 2.85, 3.32);
  const hintOut = 1 - easeInOutCubic(ramp(t, 4.47, 4.78));
  const hintIn = easeInOutCubic(ramp(t, 4.92, 5.36));
  const qIn = ramp(t, questionAt - 0.15, questionAt + 0.55);

  const wipeAt = total - 0.74;
  const wipeP = easeInCubic(ramp(t, wipeAt, total));
  const wipeRadius = wipeP <= 0 ? 0 : 16 + wipeP * 2350;

  const dust = useMemo(
    () =>
      DUST.map((particle) => ({
        ...particle,
        cx: particle.x + Math.sin(t * particle.speed + particle.phase) * particle.drift,
        cy: particle.y - ((t * (9 + particle.speed * 9) + particle.phase * 18) % 260),
        opacity:
          particle.alpha * (0.48 + 0.5 * (0.5 + 0.5 * Math.sin(t * 1.7 + particle.phase))) * (1 - wipeP),
      })),
    [t, wipeP],
  );

  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: COLORS.night, color: COLORS.nightText }}>
      {/* Stage: night sky, ambient glow, roofs and rain */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(900px 680px at 75% 22%, rgba(244, 182, 95, 0.22), transparent 67%), radial-gradient(850px 600px at 12% 74%, rgba(78, 112, 124, 0.14), transparent 70%), linear-gradient(160deg, #0F1B20 0%, #0D171C 48%, #091216 100%)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(ellipse at 53% 45%, transparent 42%, rgba(3, 8, 10, 0.42) 100%)',
        }}
      />

      <AbsoluteFill style={{ transform: `scale(${1.025 + t * 0.0015})`, transformOrigin: '54% 50%' }}>
        <Rain time={t} seed={759} count={118} intensity={0.95} color="150, 184, 196" />

        <svg
          width="1920"
          height="1080"
          viewBox="0 0 1920 1080"
          aria-hidden
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <defs>
            <radialGradient id="hook-big-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFE2A8" stopOpacity="0.62" />
              <stop offset="22%" stopColor="#FFC877" stopOpacity="0.32" />
              <stop offset="52%" stopColor="#F0A64B" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#F0A64B" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="hook-bulb" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFF6DA" />
              <stop offset="42%" stopColor="#FFD586" />
              <stop offset="100%" stopColor="#F2A34A" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="hook-puddle" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFD386" stopOpacity="0.28" />
              <stop offset="48%" stopColor="#F1AE5B" stopOpacity="0.11" />
              <stop offset="100%" stopColor="#F1AE5B" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="hook-cone" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFD995" stopOpacity="0.24" />
              <stop offset="50%" stopColor="#FFD995" stopOpacity="0.075" />
              <stop offset="100%" stopColor="#FFD995" stopOpacity="0" />
            </linearGradient>
            <filter id="hook-blur-soft" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="22" />
            </filter>
            <filter id="hook-blur-wide" x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur stdDeviation="54" />
            </filter>
          </defs>

          {/* Streetlamp cone and glow */}
          <g opacity={flicker}>
            <polygon points="1272,242 1368,242 1790,1010 880,1010" fill="url(#hook-cone)" opacity="0.88" />
            <circle cx="1320" cy="246" r="490" fill="url(#hook-big-glow)" opacity="0.82" filter="url(#hook-blur-wide)" />
            <circle cx="1320" cy="248" r="118" fill="url(#hook-big-glow)" opacity="0.9" filter="url(#hook-blur-soft)" />
          </g>

          {dust.map((particle, index) => (
            <circle
              key={index}
              cx={particle.cx}
              cy={particle.cy}
              r={particle.radius}
              fill="#FFD995"
              opacity={particle.opacity}
            />
          ))}

          {/* Distant wet roofs */}
          <g fill="#091216" opacity="0.95">
            <rect x="0" y="1004" width="1920" height="90" />
            <path d="M0 1008 L0 982 L106 982 L106 959 L242 959 L242 1004 Z" />
            <path d="M196 1004 L196 944 L304 944 L304 926 L430 926 L430 1004 Z" />
            <path d="M392 1004 L392 962 L522 962 L522 934 L630 934 L630 1004 Z" />
            <path d="M612 1006 L612 962 L742 962 L742 945 L852 945 L852 1006 Z" />
            <path d="M825 1002 L825 963 L948 963 L948 945 L1066 945 L1066 1002 Z" />
            <path d="M1034 1006 L1034 965 L1150 965 L1150 982 L1210 982 L1210 1006 Z" />
            <path d="M1456 1006 L1456 963 L1560 963 L1560 933 L1640 933 L1640 914 L1760 914 L1760 1006 Z" />
            <path d="M1702 1006 L1702 965 L1840 965 L1840 981 L1920 981 L1920 1006 Z" />
          </g>
          {/* A couple of lit windows far away */}
          <g opacity={0.42 + 0.12 * Math.sin(t * 0.7)}>
            <rect x="462" y="962" width="9" height="12" rx="1" fill="#F5B65C" opacity="0.5" />
            <rect x="1700" y="949" width="10" height="13" rx="1" fill="#F5B65C" opacity="0.45" />
            <rect x="292" y="958" width="8" height="12" rx="1" fill="#F5B65C" opacity="0.32" />
          </g>

          {/* Puddle reflection */}
          <g opacity={flicker}>
            <ellipse cx="1320" cy="967" rx="360" ry="38" fill="url(#hook-puddle)" filter="url(#hook-blur-soft)" />
            <ellipse cx="1303" cy="974" rx="44" ry="7" fill="#FFDB94" opacity="0.24" filter="url(#hook-blur-soft)" />
            <ellipse cx="1368" cy="990" rx="94" ry="8" fill="#FFDB94" opacity="0.11" filter="url(#hook-blur-soft)" />
          </g>

          {/* The lamp */}
          <g>
            <path
              d="M1458 933 L1458 372 C1458 266 1400 213 1320 213"
              fill="none"
              stroke="#111B1E"
              strokeWidth="16"
              strokeLinecap="round"
            />
            <path
              d="M1448 930 L1448 366 C1448 275 1396 224 1324 224"
              fill="none"
              stroke="#443B31"
              strokeWidth="5.5"
              strokeLinecap="round"
              opacity="0.8"
            />
            <path d="M1434 932 L1484 932 L1475 950 L1441 950 Z" fill="#0A1317" />
            <path d="M1270 213 L1376 213 L1348 172 L1298 172 Z" fill="#101B1F" />
            <path d="M1270 213 L1376 213" stroke="#C59859" strokeWidth="3" strokeLinecap="round" opacity="0.55" />
            <path d="M1298 172 L1348 172" stroke="#756045" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
            <rect x="1316" y="156" width="14" height="16" rx="4" fill="#0E181C" />
            <path d="M1323 147 C1320 135 1326 129 1332 121" fill="none" stroke="#6D5941" strokeWidth="2" opacity="0.45" strokeLinecap="round" />
            <ellipse cx="1323" cy="214" rx="31" ry="11" fill="#FFE5AE" opacity="0.9" />
            <circle cx="1323" cy="220" r="56" fill="url(#hook-bulb)" opacity={0.85 * flicker} filter="url(#hook-blur-soft)" />
            <circle cx="1323" cy="220" r="20" fill="#FFEAC0" opacity="0.96" />
            <circle cx="1323" cy="217" r="9" fill="#FFF8E9" />
          </g>
        </svg>

        {/* Foreground rain layer for depth */}
        <AbsoluteFill style={{ opacity: 0.48, transform: 'scale(1.08)' }}>
          <Rain time={t + 1.7} seed={517} count={22} intensity={1.35} color="184, 207, 213" />
        </AbsoluteFill>

        {/* Brand / top chrome */}
        <div
          style={{
            position: 'absolute',
            left: 96,
            top: 62,
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            opacity: 0.45 + 0.55 * introP,
          }}
        >
          <BrandMark size={56} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ fontFamily: FONTS.serif, fontSize: 27, fontWeight: 800, letterSpacing: 0.2 }}>Novel Harness</span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 12, letterSpacing: 2.2, color: 'rgba(247,235,217,0.55)' }}>
              小说写作 HARNESS
            </span>
          </div>
        </div>
        <div
          style={{
            position: 'absolute',
            right: 98,
            top: 78,
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            fontFamily: FONTS.mono,
            fontSize: 13,
            letterSpacing: 2.1,
            color: 'rgba(247,235,217,0.43)',
            opacity: 0.45 + 0.55 * introP,
          }}
        >
          <span>ONE IDEA / ONE BOOK</span>
          <span style={{ width: 48, height: 1, background: 'rgba(247,235,217,0.26)' }} />
          <span>01—88</span>
        </div>

        {/* The single idea, typed out under the lamp */}
        <div
          style={{
            position: 'absolute',
            left: 112,
            top: 228,
            width: 1050,
            opacity: ideaOpacity,
            transform: `translateY(${ideaY}px)`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              marginBottom: 22,
              opacity: ramp(t, 0.15, 0.75),
            }}
          >
            <span style={{ width: 42, height: 1, background: 'rgba(244,182,95,0.74)' }} />
            <span
              style={{
                fontFamily: FONTS.sans,
                fontSize: 19,
                fontWeight: 400,
                letterSpacing: 4.2,
                color: 'rgba(246,228,198,0.69)',
              }}
            >
              一句还没被写下的故事
            </span>
          </div>

          <div
            style={{
              fontFamily: FONTS.serif,
              fontSize: 70,
              lineHeight: 1.16,
              fontWeight: 600,
              letterSpacing: 2,
              color: 'rgba(246,230,207,0.7)',
            }}
          >
            {IDEA_LINE_ONE}
          </div>
          <div
            style={{
              marginTop: 9,
              fontFamily: FONTS.serif,
              fontSize: 96,
              lineHeight: 1.2,
              fontWeight: 860,
              letterSpacing: 1.5,
              color: '#F7EBD9',
              textShadow: '0 10px 38px rgba(0,0,0,0.28)',
              whiteSpace: 'nowrap',
            }}
          >
            {typedTwo}
            {typingLineTwo && charsTwo > 0 ? (
              <span
                style={{
                  display: 'inline-block',
                  width: 9,
                  height: '0.8em',
                  marginLeft: 9,
                  verticalAlign: '-0.03em',
                  background: COLORS.amber,
                  opacity: cursorOn ? 0.94 : 0.16,
                  borderRadius: 2,
                  boxShadow: '0 0 22px rgba(244,182,95,0.36)',
                }}
              />
            ) : null}
          </div>
          <div
            style={{
              marginTop: 5,
              fontFamily: FONTS.serif,
              fontSize: 96,
              lineHeight: 1.2,
              fontWeight: 860,
              letterSpacing: 1.5,
              color: '#F5C77C',
              textShadow: '0 12px 48px rgba(0,0,0,0.28), 0 0 46px rgba(244,182,95,0.15)',
              whiteSpace: 'nowrap',
              minHeight: '1.2em',
            }}
          >
            {typedThree}
            {!typingLineTwo && charsThree > 0 ? (
              <span
                style={{
                  display: 'inline-block',
                  width: 9,
                  height: '0.8em',
                  marginLeft: 9,
                  verticalAlign: '-0.03em',
                  background: COLORS.amber,
                  opacity: cursorOn ? 0.94 : 0.16,
                  borderRadius: 2,
                  boxShadow: '0 0 22px rgba(244,182,95,0.36)',
                }}
              />
            ) : null}
          </div>

          <div
            style={{
              marginTop: 46,
              height: 46,
              display: 'flex',
              alignItems: 'center',
              gap: 18,
              opacity: hintP,
              fontFamily: FONTS.serif,
              fontSize: 29,
              letterSpacing: 1.4,
            }}
          >
            <span style={{ width: 40, height: 1, background: 'rgba(244,182,95,0.55)' }} />
            <span style={{ position: 'relative', height: 44, flex: 1 }}>
              <span
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  whiteSpace: 'nowrap',
                  color: 'rgba(246,230,207,0.64)',
                  opacity: hintOut,
                  transform: `translateY(${-(1 - hintOut) * 10}px)`,
                }}
              >
                起初，它只是一句话。
              </span>
              <span
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  whiteSpace: 'nowrap',
                  color: COLORS.amberLight,
                  opacity: hintIn,
                  transform: `translateY(${(1 - hintIn) * 10}px)`,
                }}
              >
                然后，它被写进一本书。
              </span>
            </span>
          </div>
        </div>

        <div
          style={{
            position: 'absolute',
            right: 64,
            top: 586,
            fontFamily: FONTS.mono,
            fontSize: 13.5,
            letterSpacing: 3.2,
            color: 'rgba(247,235,217,0.36)',
            opacity: qIn * 0.78,
            writingMode: 'vertical-rl',
          }}
        >
          槐安巷 · 23:47
        </div>

        <div
          style={{
            position: 'absolute',
            left: 98,
            bottom: 38,
            fontFamily: FONTS.mono,
            fontSize: 12.5,
            letterSpacing: 2.2,
            color: 'rgba(247,235,217,0.29)',
            opacity: introP,
          }}
        >
          A NOVEL HARNESS PROMO FILM / 2026
        </div>

        {/* Small progress ticks: makes the idea feel like a reel, not a slide */}
        <div
          style={{
            position: 'absolute',
            right: 100,
            bottom: 42,
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            opacity: introP,
          }}
        >
          {Array.from({ length: 6 }).map((_, index) => (
            <span
              key={index}
              style={{
                width: index === 0 ? 32 : 8,
                height: 3,
                borderRadius: 2,
                background: index === 0 ? COLORS.amber : 'rgba(247,235,217,0.22)',
              }}
            />
          ))}
        </div>
      </AbsoluteFill>

      <Grain opacity={0.11} blend="overlay" />

      {wipeRadius > 0 ? (
        <div
          style={{
            position: 'absolute',
            left: 1320 - wipeRadius,
            top: 236 - wipeRadius,
            width: wipeRadius * 2,
            height: wipeRadius * 2,
            borderRadius: '50%',
            background: COLORS.paper,
            boxShadow: 'inset 0 0 0 14px rgba(255,255,255,0.12)',
            zIndex: 120,
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};
