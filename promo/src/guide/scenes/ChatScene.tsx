import { staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { easeOutCubic, ramp } from '../../anim';
import { PaperStage } from '../../components/Stage';
import { COLORS, FONTS } from '../../theme';
import { DeviceTag, GuideKicker, PcFrame, PhoneFrame } from '../GuideFrames';
import { guideCueInScene } from '../guide-timeline';

const STEPS = [
  ['01', '选模式 & 绑定作品', '脑洞 / 框架 / 短篇 / 长篇；没有作品就新建一个'],
  ['02', '直接说出要求', '情节、文风、字数、要保存什么，就像聊天一样'],
  ['03', '写完自动入库', '看到「已保存到作品」，消息里也能回看执行过程'],
];

export const ChatScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const savedAt = guideCueInScene('chat', 's3_chat_b');
  const enter = easeOutCubic(ramp(t, 0, 0.5));
  const savedIn = easeOutCubic(ramp(t, savedAt - 0.18, savedAt + 0.22));
  const pulse = 0.72 + 0.28 * Math.sin(Math.max(0, t - savedAt) * 4.2);

  return (
    <PaperStage grain={0.14}>
      <GuideKicker index="02" label="直接开聊" eyebrow="CHAT TO DRAFT" />
      <div style={{ position: 'absolute', left: 72, right: 70, top: 230 }}>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 88,
            fontWeight: 850,
            letterSpacing: -0.8,
            lineHeight: 1.15,
            color: COLORS.ink,
          }}
        >
          说一句，
        </div>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 98,
            fontWeight: 900,
            letterSpacing: -1.5,
            lineHeight: 1.12,
            color: COLORS.accentDeep,
          }}
        >
          就开写。
        </div>
        <div
          style={{
            position: 'absolute',
            left: 508,
            top: 64,
            width: 424,
            paddingLeft: 24,
            borderLeft: '3px solid rgba(212,79,42,0.42)',
            fontFamily: FONTS.sans,
            fontSize: 27,
            lineHeight: 1.62,
            letterSpacing: 0.3,
            color: COLORS.muted,
          }}
        >
          不用背提示词模板。
          <br />
          选好模式、绑上作品，
          <br />
          像聊天一样把要求说清楚。
        </div>
      </div>

      <PcFrame
        width={940}
        style={{
          position: 'absolute',
          left: 70,
          top: 520,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 28}px)`,
        }}
        address="novel-harness.local / 写作会话"
      >
        <div style={{ position: 'relative', lineHeight: 0 }}>
          <img
            src={staticFile('guide/desktop-chat.png')}
            alt="Novel Harness PC 端会话界面：执行过程、已保存到作品、底部用量条"
            style={{ width: '100%', display: 'block' }}
          />
          <div
            style={{
              position: 'absolute',
              left: '29.8%',
              top: '27.2%',
              width: '60.2%',
              height: '7.5%',
              borderRadius: 11,
              border: `3px solid ${COLORS.accent}`,
              boxShadow: `0 0 0 4px rgba(212,79,42,${0.16 * savedIn}), 0 0 28px rgba(212,79,42,${0.30 * savedIn})`,
              opacity: savedIn,
              transform: `scale(${0.985 + 0.015 * savedIn})`,
            }}
          />
          <div
            style={{
              position: 'absolute',
              right: 20,
              bottom: 18,
              padding: '8px 16px',
              borderRadius: 999,
              background: 'rgba(24, 30, 30, 0.90)',
              color: '#FFF6E9',
              fontFamily: FONTS.mono,
              fontSize: 16,
              letterSpacing: 0.8,
              lineHeight: 1.2,
              opacity: savedIn * pulse,
              boxShadow: '0 8px 20px rgba(0,0,0,0.22)',
            }}
          >
            写完 → 自动存进作品
          </div>
        </div>
      </PcFrame>

      <div style={{ position: 'absolute', left: 70, top: 1110, width: 566 }}>
        <div
          style={{
            fontFamily: FONTS.mono,
            fontSize: 18,
            letterSpacing: 1.8,
            color: COLORS.accent,
            fontWeight: 700,
          }}
        >
          一段对话，三步完成
        </div>
        {STEPS.map(([number, title, desc], index) => {
          const rowIn = easeOutCubic(ramp(t, 0.42 + index * 0.18, 0.84 + index * 0.18));
          const isSavedStep = index === 2;
          const active = isSavedStep ? savedIn : 0;
          return (
            <div
              key={number}
              style={{
                position: 'relative',
                marginTop: index === 0 ? 18 : 11,
                padding: '15px 20px 15px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: 16,
                borderRadius: 20,
                background: isSavedStep
                  ? `rgba(212, 79, 42, ${0.09 * active})`
                  : 'rgba(255, 253, 247, 0.62)',
                border: `1px solid ${isSavedStep && active > 0.2 ? `rgba(212,79,42,${0.35 * active})` : 'rgba(55,38,26,0.09)'}`,
                boxShadow: '0 8px 22px rgba(72, 47, 28, 0.055)',
                opacity: rowIn,
                transform: `translateX(${(1 - rowIn) * 20}px)`,
              }}
            >
              <span
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  background: isSavedStep && active > 0.2 ? COLORS.accent : COLORS.ink,
                  color: '#FFF8EC',
                  fontFamily: FONTS.mono,
                  fontSize: 16,
                  fontWeight: 700,
                }}
              >
                {number}
              </span>
              <div>
                <div
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 29,
                    fontWeight: 650,
                    letterSpacing: 0.3,
                    color: COLORS.ink,
                    lineHeight: 1.25,
                  }}
                >
                  {title}
                </div>
                <div
                  style={{
                    marginTop: 4,
                    fontFamily: FONTS.sans,
                    fontSize: 21,
                    lineHeight: 1.35,
                    color: COLORS.muted,
                  }}
                >
                  {desc}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div
        style={{
          position: 'absolute',
          left: 70,
          top: 1528,
          width: 566,
          boxSizing: 'border-box',
          height: 164,
          padding: '20px 26px 20px 28px',
          borderRadius: 24,
          background: 'linear-gradient(150deg, #29353B 0%, #131C21 100%)',
          color: COLORS.nightText,
          boxShadow: '0 18px 36px rgba(31, 23, 18, 0.18)',
          transform: 'rotate(-0.7deg)',
          opacity: easeOutCubic(ramp(t, 1.05, 1.55)),
        }}
      >
        <div
          style={{
            fontFamily: FONTS.mono,
            fontSize: 16,
            letterSpacing: 1.6,
            color: COLORS.amberLight,
          }}
        >
          例如，直接这样说
        </div>
        <div
          style={{
            marginTop: 8,
            fontFamily: FONTS.serif,
            fontSize: 27,
            fontWeight: 600,
            lineHeight: 1.48,
            letterSpacing: 0.3,
            color: '#F9EDDC',
          }}
        >
          “把雨夜、修灯人、一封信写进第一章，并记下伏笔。”
        </div>
      </div>

      <div style={{ position: 'absolute', left: 690, top: 1064 }}>
        <DeviceTag tone="accent">Android 真机界面</DeviceTag>
      </div>
      <PhoneFrame
        width={268}
        style={{
          position: 'absolute',
          left: 680,
          top: 1118,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 36}px) rotate(1.2deg)`,
        }}
      >
        <img
          src={staticFile('guide/android-chat.png')}
          alt="Novel Harness Android 真机会话界面"
          style={{ width: '100%', display: 'block' }}
        />
      </PhoneFrame>
    </PaperStage>
  );
};
