import { Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { easeInOutCubic, easeOutCubic, ramp, smoothstep } from '../anim';
import { NightStage, SectionKicker } from '../components/Stage';
import { COLORS, FONTS } from '../theme';
import { cueInScene } from '../timeline';

const NODES = [
  {
    command: '/goal',
    title: '长期目标',
    desc: '拆成多轮继续推进，最多 256 轮。',
    icon: 'goal',
  },
  {
    command: '/plan',
    title: '计划模式',
    desc: '先给完整计划，等你批准再动笔。',
    icon: 'plan',
  },
  {
    command: 'todo_write',
    title: '任务清单',
    desc: '最多 30 项，同时只推进一件。',
    icon: 'todo',
  },
  {
    command: 'subagent',
    title: '只读子智能体',
    desc: '并行拆书、审稿、研究，各自回报。',
    icon: 'agent',
  },
] as const;

const FlowIcon: React.FC<{ icon: (typeof NODES)[number]['icon'] }> = ({ icon }) => (
  <svg width="28" height="28" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {icon === 'goal' ? (
      <>
        <circle cx="16" cy="16" r="10.5" />
        <circle cx="16" cy="16" r="5" />
        <circle cx="16" cy="16" r="1.2" fill="currentColor" stroke="none" />
        <path d="M16 2.5v3M16 26.5v3M2.5 16h3M26.5 16h3" />
      </>
    ) : null}
    {icon === 'plan' ? (
      <>
        <path d="M8 4.5h11l5 5v18H8Z" />
        <path d="M19 4.5v5h5M12 15l3 3 6-6M12 22h7" />
      </>
    ) : null}
    {icon === 'todo' ? (
      <>
        <path d="M5.5 8.5l2 2 3.5-4M5.5 16l2 2 3.5-4M5.5 23.5l2 2 3.5-4M15 9h11M15 16.5h11M15 24h11" />
      </>
    ) : null}
    {icon === 'agent' ? (
      <>
        <circle cx="16" cy="6" r="3" />
        <circle cx="7" cy="25" r="3" />
        <circle cx="25" cy="25" r="3" />
        <path d="M16 9v5M16 14L7 22M16 14l9 8M16 16h.01" />
      </>
    ) : null}
  </svg>
);

export const LongGameScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const cueAt = cueInScene('longgame', 's4c_split');
  const u = t - cueAt;

  const weights = [
    1 - smoothstep(1.05, 1.45, u),
    smoothstep(1.05, 1.45, u) * (1 - smoothstep(2.2, 2.6, u)),
    smoothstep(2.2, 2.6, u) * (1 - smoothstep(3.35, 3.75, u)),
    smoothstep(3.35, 3.75, u),
  ];
  const flowProgress = easeInOutCubic(ramp(u, 0.15, 4.95));
  const headIn = easeOutCubic(ramp(t, 0, 0.48));
  const lowerIn = easeOutCubic(ramp(t, 0.22, 0.72));

  return (
    <NightStage glow="warm-left">
      <SectionKicker index="03" label="长任务" eyebrow="GOAL · PLAN · TODO · SUBAGENT" tone="night" />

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
        STEP BY STEP / EVERY CHECKPOINT IN SIGHT
      </div>

      <div
        style={{
          position: 'absolute',
          left: 108,
          top: 108,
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
          长任务，<span style={{ color: COLORS.amberLight }}>拆开走</span>。
        </div>
        <div
          style={{
            marginTop: 8,
            marginLeft: 3,
            fontFamily: FONTS.sans,
            fontSize: 25,
            fontWeight: 300,
            letterSpacing: 1,
            color: COLORS.nightMuted,
          }}
        >
          一步一步，看得见。
        </div>
      </div>

      {/* The thread connecting all four checkpoints */}
      <div
        style={{
          position: 'absolute',
          left: 128,
          top: 262,
          width: 1665,
          height: 2,
          background: 'rgba(249,231,207,0.13)',
          opacity: headIn,
        }}
      >
        <div
          style={{
            width: `${flowProgress * 100}%`,
            height: 2,
            background: 'linear-gradient(90deg, rgba(244,182,95,0.65), #FFD995)',
            boxShadow: '0 0 16px rgba(244,182,95,0.34)',
          }}
        />
        {NODES.map((node, index) => {
          const x = 108 + index * 435 + 205;
          const lit = weights[index];
          return (
            <span
              key={node.command}
              style={{
                position: 'absolute',
                left: x - 128 - 5,
                top: -4,
                width: 10,
                height: 10,
                borderRadius: 5,
                background: lit > 0.45 ? COLORS.amberLight : '#3D3A35',
                boxShadow: lit > 0.45 ? '0 0 16px rgba(244,182,95,0.7)' : 'none',
                opacity: 0.7 + 0.3 * lit,
              }}
            />
          );
        })}
      </div>

      {/* Four checkpoints */}
      {NODES.map((node, index) => {
        const active = weights[index];
        const enter = easeOutCubic(ramp(t, 0.06 + index * 0.075, 0.06 + index * 0.075 + 0.44));
        const left = 108 + index * 435;
        return (
          <div
            key={node.command}
            style={{
              position: 'absolute',
              left,
              top: 288,
              width: 410,
              height: 244,
              boxSizing: 'border-box',
              padding: '22px 24px 19px 24px',
              borderRadius: 22,
              background: `linear-gradient(150deg, rgba(255,250,240,${0.068 + 0.04 * active}), rgba(255,250,240,${0.034 + 0.025 * active}))`,
              border: `1px solid rgba(249, 231, 207, ${0.14 + 0.26 * active})`,
              boxShadow: `0 24px 56px rgba(0,0,0,${0.13 + 0.12 * active}), 0 0 68px rgba(244,182,95,${0.095 * active})`,
              opacity: enter * (0.74 + 0.26 * active),
              transform: `translateY(${(1 - enter) * 26 - active * 8}px)`,
              zIndex: 5,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 13.5,
                  fontWeight: 600,
                  letterSpacing: 1,
                  color: `rgba(244, 182, 95, ${0.55 + 0.45 * active})`,
                }}
              >
                0{index + 1}
              </span>
              <span
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: active > 0.45 ? COLORS.amberLight : 'rgba(247,235,217,0.5)',
                  background: 'rgba(244, 182, 95, 0.09)',
                }}
              >
                <FlowIcon icon={node.icon} />
              </span>
            </div>
            <div
              style={{
                marginTop: 16,
                fontFamily: FONTS.mono,
                fontSize: 25,
                lineHeight: 1.25,
                letterSpacing: -0.6,
                fontWeight: 500,
                color: active > 0.45 ? COLORS.amberLight : 'rgba(247,235,217,0.64)',
              }}
            >
              {node.command}
            </div>
            <div
              style={{
                marginTop: 3,
                fontFamily: FONTS.serif,
                fontSize: 30,
                lineHeight: 1.3,
                fontWeight: 750,
                letterSpacing: 0.3,
                color: COLORS.nightText,
              }}
            >
              {node.title}
            </div>
            <div
              style={{
                marginTop: 9,
                fontFamily: FONTS.sans,
                fontSize: 18,
                lineHeight: 1.5,
                fontWeight: 300,
                letterSpacing: 0.25,
                color: 'rgba(232,215,190,0.66)',
              }}
            >
              {node.desc}
            </div>
            <div
              style={{
                position: 'absolute',
                left: 24,
                right: 24,
                bottom: 17,
                height: 2,
                borderRadius: 2,
                background: 'rgba(249,231,207,0.10)',
                overflow: 'hidden',
              }}
            >
              <div style={{ width: `${active * 100}%`, height: 2, background: COLORS.amberLight, boxShadow: '0 0 10px rgba(244,182,95,0.5)' }} />
            </div>
          </div>
        );
      })}

      {/* Real UI fragments under the flow */}
      <div
        style={{
          position: 'absolute',
          left: 108,
          top: 574,
          width: 800,
          opacity: lowerIn,
          transform: `translateY(${(1 - lowerIn) * 18}px)`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 11, height: 24 }}>
          <span style={{ fontFamily: FONTS.mono, fontSize: 12.5, fontWeight: 600, letterSpacing: 1.3, color: COLORS.amber }}>REAL UI /</span>
          <span style={{ fontFamily: FONTS.sans, fontSize: 19, fontWeight: 400, color: 'rgba(239,224,202,0.77)', letterSpacing: 0.45 }}>
            计划先审阅，批准后再写
          </span>
        </div>
        <div
          style={{
            width: 800,
            height: 326,
            borderRadius: 18,
            overflow: 'hidden',
            border: '1px solid rgba(255, 236, 211, 0.16)',
            boxShadow: '0 20px 48px rgba(0, 0, 0, 0.25)',
            background: COLORS.paper,
            lineHeight: 0,
          }}
        >
          <Img
            src={staticFile('archive/plan-review-crop.png')}
            style={{ display: 'block', width: 800, height: 326, objectFit: 'cover' }}
          />
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 948,
          top: 574,
          width: 840,
          opacity: lowerIn,
          transform: `translateY(${(1 - lowerIn) * 18}px)`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 11, height: 24 }}>
          <span style={{ fontFamily: FONTS.mono, fontSize: 12.5, fontWeight: 600, letterSpacing: 1.3, color: COLORS.amber }}>REAL UI /</span>
          <span style={{ fontFamily: FONTS.sans, fontSize: 19, fontWeight: 400, color: 'rgba(239,224,202,0.77)', letterSpacing: 0.45 }}>
            任务清单：当前只做一件
          </span>
        </div>
        <div
          style={{
            width: 840,
            height: 119,
            borderRadius: 16,
            overflow: 'hidden',
            border: '1px solid rgba(255, 236, 211, 0.16)',
            boxShadow: '0 18px 44px rgba(0, 0, 0, 0.22)',
            background: COLORS.paper,
            lineHeight: 0,
          }}
        >
          <Img
            src={staticFile('archive/todo-crop.png')}
            style={{ display: 'block', width: 840, height: 119, objectFit: 'cover' }}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 21, marginBottom: 10, height: 24 }}>
          <span style={{ fontFamily: FONTS.mono, fontSize: 12.5, fontWeight: 600, letterSpacing: 1.3, color: COLORS.amber }}>REAL UI /</span>
          <span style={{ fontFamily: FONTS.sans, fontSize: 19, fontWeight: 400, color: 'rgba(239,224,202,0.77)', letterSpacing: 0.45 }}>
            长期目标：自动续行，最多 256 轮
          </span>
        </div>
        <div
          style={{
            width: 840,
            height: 46,
            borderRadius: 13,
            overflow: 'hidden',
            border: '1px solid rgba(255, 236, 211, 0.16)',
            boxShadow: '0 14px 38px rgba(0, 0, 0, 0.20)',
            background: COLORS.paper,
            lineHeight: 0,
          }}
        >
          <Img
            src={staticFile('archive/goal-crop.png')}
            style={{ display: 'block', width: 840, height: 46, objectFit: 'cover' }}
          />
        </div>
        <div
          style={{
            marginTop: 24,
            fontFamily: FONTS.sans,
            fontSize: 18.5,
            lineHeight: 1.7,
            fontWeight: 300,
            letterSpacing: 0.35,
            color: 'rgba(232,215,190,0.55)',
          }}
        >
          任务最多 30 项 · 只读子智能体最多并行 4 个
        </div>
      </div>

    </NightStage>
  );
};
