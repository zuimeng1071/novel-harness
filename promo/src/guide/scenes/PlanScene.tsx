import { staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { easeOutCubic, ramp } from '../../anim';
import { NightStage } from '../../components/Stage';
import { COLORS, FONTS } from '../../theme';
import {
  CropImage,
  DeviceTag,
  GuideKicker,
  PcFrame,
  PhoneFrame,
} from '../GuideFrames';
import { guideCueInScene } from '../guide-timeline';

const COMMANDS = [
  {
    command: '/plan',
    title: '你的命令',
    desc: '先只读探索、提交计划；你点批准后，它才动笔。',
  },
  {
    command: '/goal',
    title: '你的命令',
    desc: '给长篇一个目标，按轮续写，直到完成或遇到阻碍。',
  },
  {
    command: 'todo_write',
    title: '模型工具',
    desc: '把这一轮拆成待办，当前任务常驻输入区上方。',
  },
  {
    command: 'subagent',
    title: '模型工具',
    desc: '最多 4 个并行：拆书、连续性审稿、文风分析、资料研究。',
  },
];

function focusWindows(t: number): number[] {
  const window = (start: number, end: number) =>
    easeOutCubic(ramp(t, start, start + 0.22)) * (1 - ramp(t, end, end + 0.22));
  return [window(0.9, 2.9), window(3.15, 5.22), window(5.65, 7.15), easeOutCubic(ramp(t, 7.25, 7.6))];
}

export const PlanScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const enter = easeOutCubic(ramp(t, 0, 0.55));
  const focus = focusWindows(t);
  const tipAt = guideCueInScene('plan', 's5_plan_b') + 1.0;

  return (
    <NightStage glow="warm-right" grain={0.12}>
      <div
        style={{
          position: 'absolute',
          right: -90,
          top: 80,
          fontFamily: FONTS.mono,
          fontSize: 300,
          fontWeight: 700,
          letterSpacing: -28,
          lineHeight: 1,
          color: 'rgba(244,182,95,0.045)',
        }}
      >
        04
      </div>
      <GuideKicker
        index="04"
        label="长篇有章法"
        eyebrow="PLAN → WRITE → CONTINUE"
        tone="night"
      />
      <div style={{ position: 'absolute', left: 72, right: 70, top: 232 }}>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 94,
            fontWeight: 850,
            letterSpacing: -0.8,
            lineHeight: 1.13,
            color: COLORS.nightText,
          }}
        >
          先规划，
        </div>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 106,
            fontWeight: 900,
            letterSpacing: -1.5,
            lineHeight: 1.12,
            color: COLORS.amberLight,
          }}
        >
          再动笔。
        </div>
        <div
          style={{
            position: 'absolute',
            left: 490,
            top: 54,
            width: 448,
            paddingLeft: 24,
            borderLeft: '3px solid rgba(244,182,95,0.48)',
            fontFamily: FONTS.sans,
            fontSize: 27,
            lineHeight: 1.58,
            letterSpacing: 0.3,
            color: 'rgba(237,224,206,0.72)',
          }}
        >
          长篇最怕写着写着走丢。
          <br />
          先看计划，再让它按目标续写；
          <br />
          批准之前，不会写入作品。
        </div>
      </div>

      <div style={{ position: 'absolute', left: 64, top: 458 }}>
        <DeviceTag tone="night">真实界面 · PC / 计划审阅</DeviceTag>
      </div>
      <PcFrame
        width={690}
        style={{
          position: 'absolute',
          left: 64,
          top: 502,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 28}px) rotate(-0.5deg)`,
        }}
        address="novel-harness.local / plan review"
        tag="真机界面 · PC"
      >
        <CropImage
          src="guide/desktop-plan-review.png"
          naturalWidth={1783}
          naturalHeight={974}
          crop={{ x: 0.238, y: 0.29, w: 0.735, h: 0.67 }}
          alt="Novel Harness PC 端计划待审阅卡片，带批准并执行按钮"
        />
      </PcFrame>

      <div style={{ position: 'absolute', left: 796, top: 440 }}>
        <DeviceTag tone="night">Android 真机界面</DeviceTag>
      </div>
      <PhoneFrame
        width={228}
        style={{
          position: 'absolute',
          left: 778,
          top: 482,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 34}px) rotate(1.4deg)`,
        }}
      >
        <img
          src={staticFile('guide/android-plan-review.png')}
          alt="Novel Harness Android 真机计划审阅界面"
          style={{ width: '100%', display: 'block' }}
        />
      </PhoneFrame>

      <div
        style={{
          position: 'absolute',
          left: 70,
          right: 70,
          top: 1002,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 18,
        }}
      >
        {COMMANDS.map((item, index) => {
          const cardIn = easeOutCubic(ramp(t, 0.25 + index * 0.12, 0.7 + index * 0.12));
          const lit = focus[index];
          return (
            <div
              key={item.command}
              style={{
                width: 461,
                height: 202,
                boxSizing: 'border-box',
                padding: '21px 24px 20px',
                borderRadius: 25,
                background: `rgba(255, 248, 235, ${0.054 + 0.055 * lit})`,
                border: `1.5px solid rgba(244,182,95,${0.13 + 0.62 * lit})`,
                boxShadow: `0 22px 46px rgba(0,0,0,${0.10 + 0.12 * lit}), inset 0 1px 0 rgba(255,255,255,${0.05 + 0.08 * lit})`,
                opacity: cardIn,
                transform: `translateY(${(1 - cardIn) * 24 - lit * 3}px)`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 15 }}>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 22,
                    fontWeight: 700,
                    letterSpacing: 0.4,
                    color: COLORS.amberLight,
                  }}
                >
                  {item.command}
                </span>
                <span
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 20,
                    color: 'rgba(247,235,217,0.44)',
                    letterSpacing: 0.8,
                  }}
                >
                  {item.title}
                </span>
              </div>
              <div
                style={{
                  marginTop: 14,
                  fontFamily: FONTS.sans,
                  fontSize: 24,
                  fontWeight: 450,
                  lineHeight: 1.5,
                  color: `rgba(247,235,217,${0.72 + 0.27 * lit})`,
                }}
              >
                {item.desc}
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
          top: 1458,
          height: 124,
          boxSizing: 'border-box',
          padding: '20px 26px',
          display: 'flex',
          alignItems: 'center',
          gap: 20,
          borderRadius: 25,
          background: 'rgba(255,248,235,0.065)',
          border: '1px solid rgba(255,242,222,0.14)',
          opacity: easeOutCubic(ramp(t, tipAt, tipAt + 0.4)),
          transform: `translateY(${(1 - easeOutCubic(ramp(t, tipAt, tipAt + 0.4))) * 18}px)`,
        }}
      >
        <span
          style={{
            width: 62,
            height: 62,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 17,
            background: 'rgba(244,182,95,0.16)',
            border: '1px solid rgba(244,182,95,0.46)',
            color: COLORS.amberLight,
            fontFamily: FONTS.mono,
            fontSize: 37,
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          /
        </span>
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 27,
            lineHeight: 1.5,
            color: 'rgba(247,235,217,0.86)',
            letterSpacing: 0.3,
          }}
        >
          记不住命令？在输入框打一个 <span style={{ color: COLORS.amberLight, fontFamily: FONTS.mono }}>/</span>，
          <br />
          菜单会列出系统命令与 Skills；写作工具由模型按需调用。
        </div>
      </div>
    </NightStage>
  );
};
