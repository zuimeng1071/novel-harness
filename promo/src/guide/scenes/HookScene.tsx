import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { easeInOutCubic, easeOutCubic, ramp, takeChars } from '../../anim';
import { Rain } from '../../components/Rain';
import { NightStage } from '../../components/Stage';
import { COLORS, FONTS } from '../../theme';
import { guideCueInScene } from '../guide-timeline';

const IDEA = '暴雨夜，修灯人捡到一封\n寄给十年后的信。';
const STEPS = [
  ['01', '选一个模式'],
  ['02', '说出你的想法'],
  ['03', '回作品里查看'],
];
const ROADMAP = [
  ['01', '选一个模式', '脑洞 / 框架 / 短篇 / 长篇'],
  ['02', '直接开聊', '说清要求，写完自动入库'],
  ['03', '收进书籍', '正文 / 设定卡 / 伏笔'],
  ['04', '长任务', '计划 / 目标 / 任务清单'],
  ['05', 'Skills', '输入 / 换一种笔法'],
  ['06', '导出与双端', '四种格式，双端完整可用'],
];

export const HookScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const hookAt = guideCueInScene('hook', 's1_hook');
  const introIn = easeOutCubic(ramp(t, 0.02, 0.55));
  const introOut = easeInOutCubic(ramp(t, hookAt - 0.54, hookAt - 0.10));
  const hookIn = easeOutCubic(ramp(t, hookAt - 0.32, hookAt + 0.12));
  const pageIn = easeOutCubic(ramp(t, hookAt - 0.04, hookAt + 0.42));
  const typingCount = Math.floor(
    ramp(t, hookAt + 0.32, hookAt + 2.06) * Array.from(IDEA).length,
  );
  const typed = takeChars(IDEA, typingCount);
  const typingDone = typingCount >= Array.from(IDEA).length;
  const cursorVisible = !typingDone || Math.floor(t * 3.0) % 2 === 0;
  const stepsIn = easeOutCubic(ramp(t, hookAt + 1.98, hookAt + 2.42));

  return (
    <NightStage glow="warm-left" grain={0.12}>
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(780px 780px at 76% 36%, rgba(244,182,95,0.20), transparent 66%), radial-gradient(560px 620px at 10% 83%, rgba(211,84,44,0.16), transparent 70%)',
        }}
      />
      <AbsoluteFill style={{ opacity: 0.76 }}>
        <Rain time={t} seed={2612} count={62} intensity={0.62} color="152, 184, 196" />
      </AbsoluteFill>

      <div
        style={{
          position: 'absolute',
          right: 34,
          top: 176,
          fontFamily: FONTS.mono,
          fontSize: 260,
          fontWeight: 700,
          lineHeight: 1,
          letterSpacing: -18,
          color: 'rgba(244,182,95,0.045)',
          userSelect: 'none',
        }}
      >
        60″
      </div>

      <div
        style={{
          position: 'absolute',
          top: 170,
          left: 0,
          right: 0,
          textAlign: 'center',
          fontFamily: FONTS.mono,
          fontSize: 21,
          fontWeight: 600,
          letterSpacing: 3.4,
          color: COLORS.amberLight,
          opacity: 0.92,
        }}
      >
        NOVEL HARNESS · 一分钟使用指引
      </div>

      {/* Opening slate: greeting + six-step roadmap */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: introIn * (1 - introOut),
          transform: `translateY(${-26 * introOut}px)`,
        }}
      >
        <div style={{ position: 'absolute', left: 68, right: 68, top: 238 }}>
          <div
            style={{
              fontFamily: FONTS.sans,
              fontSize: 44,
              fontWeight: 500,
              letterSpacing: 2.4,
              color: 'rgba(247,235,217,0.70)',
              lineHeight: 1.2,
            }}
          >
            大家好，欢迎来到
          </div>
          <div
            style={{
              marginTop: 10,
              fontFamily: FONTS.serif,
              fontSize: 112,
              fontWeight: 900,
              letterSpacing: -2.0,
              lineHeight: 1.1,
              color: COLORS.nightText,
              whiteSpace: 'nowrap',
              textShadow: '0 10px 40px rgba(0,0,0,0.24)',
            }}
          >
            Novel Harness
          </div>
          <div
            style={{
              marginTop: 9,
              fontFamily: FONTS.serif,
              fontSize: 62,
              fontWeight: 700,
              letterSpacing: 5,
              lineHeight: 1.2,
              color: COLORS.amberLight,
            }}
          >
            一分钟使用指引
          </div>
          <div
            style={{
              marginTop: 20,
              fontFamily: FONTS.sans,
              fontSize: 31,
              lineHeight: 1.52,
              letterSpacing: 0.4,
              color: 'rgba(247,235,217,0.70)',
            }}
          >
            这是一支功能导览。跟着六个步骤，
            <br />
            从第一句话，走到第一本书。
          </div>
        </div>

        <div
          style={{
            position: 'absolute',
            left: 70,
            right: 70,
            top: 690,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 16,
          }}
        >
          {ROADMAP.map(([number, title, hint], index) => {
            const cardIn = easeOutCubic(
              ramp(t, 0.26 + index * 0.1, 0.65 + index * 0.1),
            );
            return (
              <div
                key={number}
                style={{
                  width: 462,
                  height: 164,
                  boxSizing: 'border-box',
                  padding: '20px 23px',
                  borderRadius: 24,
                  background: 'rgba(255, 248, 235, 0.065)',
                  border: '1px solid rgba(255, 242, 222, 0.14)',
                  boxShadow: '0 14px 30px rgba(0,0,0,0.10)',
                  opacity: cardIn,
                  transform: `translateY(${(1 - cardIn) * 20}px)`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 20,
                      fontWeight: 700,
                      letterSpacing: 1.4,
                      color: COLORS.amberLight,
                    }}
                  >
                    {number}
                  </span>
                  <span
                    style={{
                      width: 22,
                      height: 1,
                      background: 'rgba(244,182,95,0.52)',
                    }}
                  />
                  <span
                    style={{
                      fontFamily: FONTS.serif,
                      fontSize: 34,
                      fontWeight: 800,
                      letterSpacing: 0.4,
                      color: COLORS.nightText,
                    }}
                  >
                    {title}
                  </span>
                </div>
                <div
                  style={{
                    marginTop: 13,
                    fontFamily: FONTS.sans,
                    fontSize: 25,
                    lineHeight: 1.4,
                    color: 'rgba(247,235,217,0.64)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {hint}
                </div>
              </div>
            );
          })}
        </div>

        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 1290,
            textAlign: 'center',
            fontFamily: FONTS.serif,
            fontSize: 34,
            fontWeight: 600,
            letterSpacing: 3.0,
            color: 'rgba(255,220,170,0.80)',
            opacity: easeOutCubic(ramp(t, 1.0, 1.5)),
          }}
        >
          从第一句话，到第一本书。
        </div>
      </div>

      {/* The first sentence, typed on a draft page */}
      <div style={{ position: 'absolute', inset: 0, opacity: hookIn }}>
        <div
          style={{
            position: 'absolute',
            left: 68,
            right: 68,
            top: 242,
            transform: `translateY(${(1 - hookIn) * 26}px)`,
          }}
        >
          <div
            style={{
              fontFamily: FONTS.sans,
              fontSize: 60,
              fontWeight: 500,
              letterSpacing: 5,
              color: 'rgba(247,235,217,0.74)',
              lineHeight: 1.1,
            }}
          >
            写小说，
          </div>
          <div
            style={{
              marginTop: 8,
              fontFamily: FONTS.serif,
              fontSize: 111,
              fontWeight: 900,
              letterSpacing: -1.5,
              lineHeight: 1.16,
              color: COLORS.nightText,
              textShadow: '0 10px 40px rgba(0,0,0,0.24)',
              whiteSpace: 'nowrap',
            }}
          >
            从第一句话开始。
          </div>
        </div>

        <div
          style={{
            position: 'absolute',
            left: 108,
            top: 700,
            width: 864,
            height: 660,
            boxSizing: 'border-box',
            padding: '40px 54px',
            borderRadius: 10,
            background: 'linear-gradient(145deg, #FBF3E5 0%, #F2E6D3 62%, #EDDDC6 100%)',
            border: '1px solid rgba(255,255,255,0.42)',
            boxShadow:
              '0 48px 90px rgba(0,0,0,0.40), 0 14px 30px rgba(0,0,0,0.24), inset 0 1px 0 rgba(255,255,255,0.7)',
            transform: `translateY(${(1 - pageIn) * 70}px) rotate(${-2.1 - (1 - pageIn) * 2.5}deg) scale(${0.955 + pageIn * 0.045})`,
            opacity: pageIn,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontFamily: FONTS.mono,
              fontSize: 20,
              letterSpacing: 1.3,
              color: 'rgba(64,45,34,0.55)',
            }}
          >
            <span>第 1 章 · 草稿</span>
            <span>DRAFT / 001</span>
          </div>
          <div
            style={{
              position: 'absolute',
              left: 84,
              top: 116,
              width: 3,
              height: 480,
              background: 'rgba(203, 77, 47, 0.33)',
            }}
          />
          {Array.from({ length: 6 }, (_, index) => (
            <div
              key={index}
              style={{
                position: 'absolute',
                left: 52,
                right: 44,
                top: 228 + index * 74,
                height: 1,
                background: 'rgba(112, 85, 60, 0.15)',
              }}
            />
          ))}
          <div
            style={{
              position: 'absolute',
              left: 112,
              top: 176,
              right: 44,
              fontFamily: FONTS.serif,
              fontSize: 53,
              fontWeight: 650,
              letterSpacing: 1.2,
              lineHeight: 1.72,
              color: '#2B211B',
              whiteSpace: 'pre-wrap',
            }}
          >
            {typed}
            <span
              style={{
                display: 'inline-block',
                width: 5,
                height: 54,
                marginLeft: 5,
                verticalAlign: '-8px',
                background: COLORS.accent,
                opacity: cursorVisible ? 0.9 : 0,
              }}
            />
          </div>
          <div
            style={{
              position: 'absolute',
              right: 52,
              bottom: 38,
              fontFamily: FONTS.mono,
              fontSize: 18,
              letterSpacing: 1.5,
              color: 'rgba(64,45,34,0.45)',
            }}
          >
            Novel Harness · 01 / 01
          </div>
          <div
            style={{
              position: 'absolute',
              right: -18,
              top: 28,
              width: 74,
              height: 112,
              borderRadius: 7,
              background: 'linear-gradient(180deg, #D95D38 0%, #B84024 100%)',
              boxShadow: '0 10px 22px rgba(110,40,20,0.28)',
              opacity: typingDone ? 0.95 : 0,
              transform: `translateY(${(1 - easeOutCubic(ramp(t, hookAt + 2.06, hookAt + 2.42))) * -20}px)`,
            }}
          />
        </div>

        <div
          style={{
            position: 'absolute',
            left: 68,
            right: 68,
            top: 1442,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            opacity: stepsIn,
            transform: `translateY(${(1 - stepsIn) * 28}px)`,
          }}
        >
          {STEPS.map(([number, label], index) => (
            <div key={number} style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1 }}>
              <div
                style={{
                  flex: 1,
                  padding: '20px 12px',
                  textAlign: 'center',
                  borderRadius: 20,
                  background: 'rgba(255, 248, 235, 0.075)',
                  border: '1px solid rgba(255, 242, 222, 0.16)',
                }}
              >
                <div
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 17,
                    letterSpacing: 1.4,
                    color: COLORS.amberLight,
                  }}
                >
                  {number}
                </div>
                <div
                  style={{
                    marginTop: 7,
                    fontFamily: FONTS.sans,
                    fontSize: 28,
                    fontWeight: 500,
                    letterSpacing: 0.5,
                    color: COLORS.nightText,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {label}
                </div>
              </div>
              {index < STEPS.length - 1 ? (
                <span style={{ color: 'rgba(244,182,95,0.62)', fontSize: 28, fontFamily: FONTS.mono }}>›</span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </NightStage>
  );
};
