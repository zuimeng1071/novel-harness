import { Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { easeOutCubic, ramp, smoothstep, takeChars } from '../anim';
import { NightStage, SectionKicker } from '../components/Stage';
import { COLORS, FONTS } from '../theme';
import { cueInScene } from '../timeline';

const SKILLS = [
  { title: '末日废土', command: '/apocalypse' },
  { title: '种田经营', command: '/farming' },
  { title: '修仙问道', command: '/cultivation' },
  { title: '古龙风', command: '/gulong' },
  { title: '悬疑冷峻', command: '/suspense' },
  { title: '都市烟火', command: '/slice-of-life' },
] as const;

const FEATURE_ROWS = [
  {
    mark: '6',
    title: '内置原创文风预设',
    desc: '末日废土 · 种田经营 · 修仙问道 · 古龙风 · 悬疑冷峻 · 都市烟火',
  },
  {
    mark: '＋',
    title: '自定义 Skill',
    desc: '新建、导入、编辑、启停；Markdown 正文 + 实时预览',
  },
  {
    mark: '/',
    title: '按需加载',
    desc: '只把合适的放进上下文：按模式过滤，需要时再读取',
  },
] as const;

export const SkillsScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const askAt = cueInScene('skills', 's4b_ask');
  const notAllAt = cueInScene('skills', 's4b_notall');
  const u = t - askAt;

  const first = '/gulong';
  const second = '/suspense';
  const isSecond = u >= 2.25;
  const typed = isSecond
    ? takeChars(second, Math.floor(ramp(u, 2.25, 2.9) * second.length))
    : takeChars(first, Math.floor(ramp(u, 0.18, 0.82) * first.length));
  const command = typed;
  const cursorOn = Math.floor(t * 2.7) % 2 === 0;
  const loaded = smoothstep(u, 2.95, 3.35);
  const suspenseActive = smoothstep(u, 2.12, 2.62);
  const gulongActive = 1 - smoothstep(u, 1.98, 2.36);
  const onlyOne = smoothstep(t, notAllAt - 0.08, notAllAt + 0.34);

  const headIn = easeOutCubic(ramp(t, 0, 0.48));
  const panelIn = easeOutCubic(ramp(t, 0.06, 0.62));
  const gridIn = easeOutCubic(ramp(t, 0.38, 0.86));
  const rightIn = easeOutCubic(ramp(t, 0.22, 0.78));
  const commandLineIn = easeOutCubic(ramp(t, askAt - 0.1, askAt + 0.32));

  const activeSkill = isSecond ? 'suspense' : 'gulong';

  return (
    <NightStage glow="warm-left">
      <SectionKicker index="03" label="按需 Skills" eyebrow="SKILLS ON DEMAND" tone="night" />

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
        ONE SLASH · ONE SKILL · ONLY WHAT YOU NEED
      </div>

      <div
        style={{
          position: 'absolute',
          left: 108,
          top: 110,
          opacity: 0.3 + 0.7 * headIn,
          transform: `translateY(${(1 - headIn) * 18}px)`,
        }}
      >
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 70,
            lineHeight: 1.16,
            fontWeight: 800,
            letterSpacing: -1.4,
            color: COLORS.nightText,
          }}
        >
          一个斜杠，<span style={{ color: COLORS.amberLight }}>换一种笔法</span>。
        </div>
        <div
          style={{
            marginTop: 10,
            marginLeft: 3,
            fontFamily: FONTS.sans,
            fontSize: 25,
            fontWeight: 300,
            letterSpacing: 1,
            color: COLORS.nightMuted,
          }}
        >
          古龙风的冷，悬疑的紧。把需要的那一份，叫出来。
        </div>
      </div>

      {/* Left: live terminal-style command preview */}
      <div
        style={{
          position: 'absolute',
          left: 108,
          top: 282,
          width: 710,
          height: 240,
          boxSizing: 'border-box',
          padding: '22px 28px 22px 28px',
          borderRadius: 25,
          background:
            'linear-gradient(145deg, rgba(255,252,245,0.095) 0%, rgba(255,250,242,0.04) 100%)',
          border: '1px solid rgba(249, 231, 207, 0.18)',
          boxShadow: '0 26px 68px rgba(0, 0, 0, 0.22), inset 0 1px 0 rgba(255,255,255,0.06)',
          opacity: panelIn,
          transform: `translateY(${(1 - panelIn) * 18}px)`,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontFamily: FONTS.mono, fontSize: 13.5, fontWeight: 600, letterSpacing: 2.1, color: COLORS.amber }}>
            LOAD SKILL / ON DEMAND
          </span>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '5px 11px',
              borderRadius: 999,
              background: `rgba(140, 186, 151, ${0.10 + 0.10 * loaded})`,
              color: loaded > 0.45 ? '#C5DFC6' : 'rgba(247,235,217,0.48)',
              fontFamily: FONTS.mono,
              fontSize: 12.5,
              letterSpacing: 0.4,
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                background: loaded > 0.45 ? '#91BC9C' : 'rgba(247,235,217,0.35)',
                boxShadow: loaded > 0.45 ? '0 0 10px rgba(145,188,156,0.8)' : 'none',
              }}
            />
            {loaded > 0.45 ? '已加载 · 只读这一份' : '等待调用'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 18, height: 91, opacity: commandLineIn }}>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 46,
              fontWeight: 500,
              color: COLORS.amber,
              marginRight: 17,
              transform: 'translateY(-5px)',
              display: 'inline-block',
            }}
          >
            &gt;
          </span>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 73,
              fontWeight: 600,
              letterSpacing: -2.2,
              lineHeight: 1.1,
              color: COLORS.nightText,
            }}
          >
            {command}
          </span>
          <span
            style={{
              display: 'inline-block',
              width: 14,
              height: 62,
              marginLeft: 7,
              background: COLORS.amberLight,
              borderRadius: 2,
              opacity: cursorOn ? 0.95 : 0.14,
              boxShadow: '0 0 22px rgba(244,182,95,0.28)',
              transform: 'translateY(4px)',
            }}
          />
        </div>

        <div
          style={{
            marginTop: 13,
            height: 28,
            fontFamily: FONTS.sans,
            fontSize: 19.5,
            fontWeight: 350,
            letterSpacing: 0.5,
            color: 'rgba(235,217,192,0.72)',
            whiteSpace: 'nowrap',
          }}
        >
          {isSecond ? (
            <span>
              <span style={{ color: COLORS.amberLight, fontWeight: 500 }}>悬疑冷峻</span> · 适用于悬疑、推理、惊悚、规则怪谈
            </span>
          ) : (
            <span>
              <span style={{ color: COLORS.amberLight, fontWeight: 500 }}>古龙风</span> · 适用于江湖、侠客、刀剑与冷冽对话
            </span>
          )}
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 114,
          top: 541,
          display: 'flex',
          alignItems: 'center',
          gap: 11,
          fontFamily: FONTS.sans,
          fontSize: 19,
          fontWeight: 400,
          letterSpacing: 0.4,
          color: COLORS.amberLight,
          opacity: easeOutCubic(ramp(u, 2.62, 3.1)),
        }}
      >
        <span style={{ width: 7, height: 7, borderRadius: 4, background: COLORS.amber }} />
        本次实跑：模型自己加载了 /suspense
        <span style={{ width: 34, height: 1, background: 'rgba(244,182,95,0.45)' }} />
      </div>

      <div
        style={{
          position: 'absolute',
          left: 108,
          top: 584,
          width: 710,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 12,
          opacity: gridIn,
          transform: `translateY(${(1 - gridIn) * 16}px)`,
        }}
      >
        {SKILLS.map((skill) => {
          const active = skill.command === '/gulong' ? gulongActive : skill.command === '/suspense' ? suspenseActive : 0;
          const dim = 1 - 0.40 * onlyOne * (1 - active);
          const isCurrent = skill.command === `/${activeSkill}`;
          return (
            <div
              key={skill.command}
              style={{
                height: 54,
                padding: '0 16px',
                boxSizing: 'border-box',
                borderRadius: 14,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                background: `rgba(244, 182, 95, ${0.075 + 0.80 * active})`,
                border: `1px solid rgba(249, 226, 190, ${0.13 + 0.36 * active})`,
                boxShadow: `0 10px 25px rgba(0,0,0,${0.07 + 0.04 * active}), inset 0 1px 0 rgba(255,255,255,${0.03 + 0.12 * active})`,
                opacity: dim * (0.9 + 0.1 * active),
                transform: `translateY(${-2 * active}px)`,
              }}
            >
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 21,
                  fontWeight: active > 0.45 ? 650 : 500,
                  color: active > 0.45 ? COLORS.ink : COLORS.nightText,
                  whiteSpace: 'nowrap',
                }}
              >
                {skill.title}
              </span>
              <span
                style={{
                  marginLeft: 'auto',
                  fontFamily: FONTS.mono,
                  fontSize: 14.5,
                  fontWeight: 500,
                  letterSpacing: -0.2,
                  color: active > 0.45 ? 'rgba(26,22,19,0.7)' : 'rgba(247,235,217,0.5)',
                  whiteSpace: 'nowrap',
                }}
              >
                {skill.command}
              </span>
              {isCurrent && active > 0.45 ? (
                <span
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: 3,
                    background: COLORS.ink,
                    opacity: 0.68,
                    flexShrink: 0,
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      <div
        style={{
          position: 'absolute',
          left: 114,
          top: 813,
          width: 700,
          fontFamily: FONTS.sans,
          fontSize: 18.5,
          fontWeight: 300,
          lineHeight: 1.6,
          letterSpacing: 0.5,
          color: 'rgba(235,217,192,0.58)',
          opacity: easeOutCubic(ramp(t, 1.0, 1.5)),
        }}
      >
        新建 · 导入 · 编辑 · 启停。也可以是拆书、修订、审校的流程。
      </div>

      {/* Right: actual slash menu screenshot + feature notes */}
      <div
        style={{
          position: 'absolute',
          left: 894,
          top: 130,
          width: 938,
          opacity: rightIn,
          transform: `translateY(${(1 - rightIn) * 20}px)`,
        }}
      >
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 33,
            fontWeight: 700,
            letterSpacing: 0.3,
            color: COLORS.nightText,
          }}
        >
          输入 <span style={{ fontFamily: FONTS.mono, color: COLORS.amber, fontWeight: 500 }}>/</span>，需要的那份就在手边。
        </div>
        <div
          style={{
            marginTop: 8,
            fontFamily: FONTS.sans,
            fontSize: 19,
            letterSpacing: 0.4,
            color: 'rgba(235,217,192,0.56)',
          }}
        >
          真实界面 · 命令与 Skills 在同一个入口
        </div>
        <div
          style={{
            marginTop: 20,
            padding: 7,
            borderRadius: 24,
            background: 'rgba(255, 249, 240, 0.055)',
            border: '1px solid rgba(249, 231, 207, 0.17)',
            boxShadow: '0 24px 58px rgba(0, 0, 0, 0.23)',
          }}
        >
          <div style={{ borderRadius: 17, overflow: 'hidden', lineHeight: 0 }}>
            <Img
              src={staticFile('live/slash-skills-crop.png')}
              style={{ display: 'block', width: 923, height: 290, objectFit: 'cover' }}
            />
          </div>
        </div>

        <div style={{ marginTop: 18 }}>
          {FEATURE_ROWS.map((row, index) => {
            const rowIn = easeOutCubic(ramp(t, 0.42 + index * 0.09, 0.78 + index * 0.09));
            const highlight = index === 2 ? onlyOne : 0;
            return (
              <div
                key={row.title}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 16,
                  padding: '14px 16px 14px 18px',
                  borderTop: '1px solid rgba(249, 231, 207, 0.105)',
                  borderRadius: 12,
                  background: `rgba(244, 182, 95, ${0.075 * highlight})`,
                  opacity: rowIn,
                  transform: `translateX(${(1 - rowIn) * 18}px)`,
                }}
              >
                <span
                  style={{
                    width: 34,
                    flexShrink: 0,
                    fontFamily: FONTS.mono,
                    fontSize: 29,
                    lineHeight: 1.25,
                    fontWeight: 500,
                    color: COLORS.amber,
                  }}
                >
                  {row.mark}
                </span>
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      fontFamily: FONTS.sans,
                      fontSize: 22,
                      fontWeight: 500,
                      letterSpacing: 0.35,
                      color: COLORS.nightText,
                    }}
                  >
                    {row.title}
                    {index === 2 ? (
                      <span
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: 11.5,
                          letterSpacing: 1.1,
                          color: COLORS.amber,
                          opacity: 0.85 * onlyOne,
                          fontWeight: 500,
                        }}
                      >
                        ONLY WHAT YOU NEED
                      </span>
                    ) : null}
                  </div>
                  <div
                    style={{
                      marginTop: 5,
                      fontFamily: FONTS.sans,
                      fontSize: 16,
                      lineHeight: 1.5,
                      letterSpacing: 0.15,
                      color: 'rgba(226, 207, 181, 0.64)',
                    }}
                  >
                    {row.desc}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

    </NightStage>
  );
};
