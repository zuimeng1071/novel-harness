import { AbsoluteFill, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { easeOutCubic, ramp } from '../../anim';
import { Grain } from '../../components/Stage';
import { COLORS, FONTS } from '../../theme';
import {
  CropImage,
  DeviceTag,
  GuideKicker,
  PcFrame,
  PhoneFrame,
} from '../GuideFrames';

const STYLE_SKILLS = [
  ['/gulong', '古龙风'],
  ['/suspense', '悬疑冷峻'],
  ['/cultivation', '修仙问道'],
  ['/apocalypse', '末日废土'],
  ['/farming', '种田经营'],
  ['/slice-of-life', '都市烟火'],
];

function chipFocus(t: number): number {
  if (t < 2.18) return -1;
  if (t < 2.72) return 0;
  if (t < 3.25) return 1;
  if (t < 3.82) return 2;
  if (t >= 4.95) return 3 + Math.floor((t - 4.95) / 0.48) % 3;
  return -1;
}

export const SkillsScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const enter = easeOutCubic(ramp(t, 0, 0.55));
  const focus = chipFocus(t);
  const tipIn = easeOutCubic(ramp(t, 0.78, 1.22));

  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        color: COLORS.nightText,
        background:
          'radial-gradient(900px 880px at 94% 2%, rgba(243,174,96,0.25), transparent 66%), radial-gradient(850px 800px at 0% 98%, rgba(193,67,36,0.30), transparent 67%), linear-gradient(158deg, #291813 0%, #1A1210 55%, #21130F 100%)',
      }}
    >
      <GuideKicker
        index="05"
        label="文风与 Skills"
        eyebrow="ONE SLASH, ANOTHER VOICE"
        tone="night"
      />
      <div style={{ position: 'absolute', left: 72, right: 68, top: 230 }}>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 89,
            fontWeight: 850,
            letterSpacing: -0.8,
            lineHeight: 1.13,
            color: COLORS.nightText,
          }}
        >
          想换文风？
        </div>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 99,
            fontWeight: 900,
            letterSpacing: -1.5,
            lineHeight: 1.12,
            color: COLORS.amberLight,
          }}
        >
          输入一个 /
        </div>
        <div
          style={{
            position: 'absolute',
            left: 488,
            top: 64,
            width: 426,
            paddingLeft: 24,
            borderLeft: '3px solid rgba(244,182,95,0.45)',
            fontFamily: FONTS.sans,
            fontSize: 26,
            lineHeight: 1.58,
            letterSpacing: 0.2,
            color: 'rgba(247,232,212,0.72)',
          }}
        >
          内置六种文风预设；
          <br />
          也可以在设置里新建、导入、
          <br />
          编辑自己的 Skill 指令包。
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 70,
          right: 70,
          top: 492,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 11,
        }}
      >
        {STYLE_SKILLS.map(([command, label], index) => {
          const chipIn = easeOutCubic(ramp(t, 0.22 + index * 0.05, 0.56 + index * 0.05));
          const lit = focus === index ? 1 : 0;
          return (
            <div
              key={command}
              style={{
                width: 302,
                height: 66,
                boxSizing: 'border-box',
                padding: '0 17px',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                borderRadius: 18,
                background: lit
                  ? 'rgba(244,182,95,0.19)'
                  : 'rgba(255,246,233,0.065)',
                border: `1.5px solid rgba(244,182,95,${lit ? 0.8 : 0.15})`,
                boxShadow: lit ? '0 8px 28px rgba(244,182,95,0.15)' : 'none',
                opacity: chipIn,
                transform: `translateY(${(1 - chipIn) * 15 - lit * 3}px)`,
              }}
            >
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: command.length > 11 ? 17 : 21,
                  fontWeight: 600,
                  letterSpacing: -0.2,
                  color: lit ? '#FFE0AF' : COLORS.amberLight,
                  whiteSpace: 'nowrap',
                }}
              >
                {command}
              </span>
              <span
                style={{
                  marginLeft: 'auto',
                  fontFamily: FONTS.sans,
                  fontSize: 22,
                  fontWeight: 500,
                  color: lit ? '#FFF4E2' : 'rgba(247,235,217,0.72)',
                  whiteSpace: 'nowrap',
                }}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>

      <div style={{ position: 'absolute', left: 60, top: 694 }}>
        <DeviceTag tone="night">真实界面 · PC / 设置 → Skills</DeviceTag>
      </div>
      <PcFrame
        width={592}
        style={{
          position: 'absolute',
          left: 60,
          top: 740,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 28}px) rotate(-0.6deg)`,
        }}
        address="novel-harness.local / settings · skills"
        tag="真机界面 · PC"
      >
        <CropImage
          src="guide/desktop-skills.png"
          naturalWidth={1783}
          naturalHeight={974}
          crop={{ x: 0.19, y: 0.025, w: 0.635, h: 0.952 }}
          alt="Novel Harness PC 端设置里的 Skills 列表与启用开关"
        />
      </PcFrame>

      <div style={{ position: 'absolute', left: 722, top: 686 }}>
        <DeviceTag tone="night">Android 真机界面</DeviceTag>
      </div>
      <PhoneFrame
        width={286}
        style={{
          position: 'absolute',
          left: 704,
          top: 730,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 34}px) rotate(1.4deg)`,
        }}
      >
        <img
          src={staticFile('guide/android-skills.png')}
          alt="Novel Harness Android 真机设置里的 Skills 列表"
          style={{ width: '100%', display: 'block' }}
        />
      </PhoneFrame>

      <div
        style={{
          position: 'absolute',
          left: 70,
          right: 70,
          top: 1366,
          height: 238,
          boxSizing: 'border-box',
          padding: '24px 28px',
          borderRadius: 26,
          background: 'rgba(16, 9, 7, 0.54)',
          border: '1px solid rgba(255,220,180,0.16)',
          boxShadow: '0 18px 40px rgba(0,0,0,0.16)',
          opacity: tipIn,
          transform: `translateY(${(1 - tipIn) * 22}px)`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <span
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              background: COLORS.amberLight,
              color: '#2C1911',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: FONTS.mono,
              fontSize: 20,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            1
          </span>
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: 26,
              lineHeight: 1.45,
              color: 'rgba(255,242,223,0.9)',
            }}
          >
            在输入框打 <span style={{ fontFamily: FONTS.mono, color: COLORS.amberLight }}>/</span>，
            选一门文风，再说出你的要求。
          </span>
        </div>
        <div style={{ height: 1, background: 'rgba(255,225,190,0.13)', margin: '19px 0 18px' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <span
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              background: 'rgba(244,182,95,0.16)',
              border: '1px solid rgba(244,182,95,0.6)',
              color: COLORS.amberLight,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: FONTS.mono,
              fontSize: 20,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            2
          </span>
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: 26,
              lineHeight: 1.45,
              color: 'rgba(255,242,223,0.9)',
            }}
          >
            到「设置 → Skills」里，新建、编辑、导入或启用你自己的指令包。
          </span>
        </div>
      </div>

      <Grain opacity={0.14} blend="overlay" />
    </AbsoluteFill>
  );
};
