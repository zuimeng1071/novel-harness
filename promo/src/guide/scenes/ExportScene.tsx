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

const FORMATS = [
  ['TXT', '纯文本', '任何编辑器都能打开'],
  ['MD', 'Markdown', '保留标题与结构'],
  ['DOCX', 'Word 文档', '按章生成 Heading 1'],
  ['JSON', '结构化数据', '保留标题、时间与文档'],
];

function activeFormat(t: number): number {
  if (t < 1.12) return -1;
  if (t < 1.82) return 0;
  if (t < 2.50) return 1;
  if (t < 3.14) return 2;
  return 3;
}

export const ExportScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const devicesAt = 1.85;
  const devicesIn = easeOutCubic(ramp(t, devicesAt, devicesAt + 0.6));
  const active = activeFormat(t);

  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        color: COLORS.ink,
        background:
          'radial-gradient(900px 800px at 100% 15%, rgba(58,117,107,0.18), transparent 65%), radial-gradient(780px 760px at 0% 96%, rgba(212,79,42,0.075), transparent 68%), linear-gradient(155deg, #F6F2E8 0%, #ECEEE5 55%, #E3EAE4 100%)',
      }}
    >
      <GuideKicker index="06" label="导出与双端" eyebrow="EXPORT · PC · ANDROID" />
      <div style={{ position: 'absolute', left: 72, right: 68, top: 230 }}>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 86,
            fontWeight: 850,
            letterSpacing: -0.8,
            lineHeight: 1.12,
            color: COLORS.ink,
          }}
        >
          写完，带走。
        </div>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 92,
            fontWeight: 900,
            letterSpacing: -1.4,
            lineHeight: 1.12,
            color: '#2E6C64',
          }}
        >
          随时，开写。
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 76,
          right: 72,
          top: 444,
          fontFamily: FONTS.sans,
          fontSize: 25,
          lineHeight: 1.4,
          letterSpacing: 0.1,
          color: '#5D6B66',
          whiteSpace: 'nowrap',
        }}
      >
        一键导出四种格式；PC 与 Android 都提供完整写作体验。
      </div>

      <div
        style={{
          position: 'absolute',
          left: 72,
          top: 490,
          fontFamily: FONTS.sans,
          fontSize: 31,
          fontWeight: 700,
          color: COLORS.ink,
        }}
      >
        导出格式
      </div>
      <div
        style={{
          position: 'absolute',
          left: 72,
          right: 72,
          top: 542,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {FORMATS.map(([extension, title, note], index) => {
          const rowIn = easeOutCubic(ramp(t, 0.32 + index * 0.11, 0.72 + index * 0.11));
          const lit = active === index ? 1 : 0;
          return (
            <div
              key={extension}
              style={{
                width: 358,
                height: 100,
                boxSizing: 'border-box',
                padding: '13px 17px',
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                borderRadius: 21,
                background: lit ? 'rgba(46,108,100,0.12)' : 'rgba(255,253,247,0.68)',
                border: `1.5px solid rgba(46,108,100,${0.12 + 0.52 * lit})`,
                boxShadow: lit
                  ? '0 14px 30px rgba(40,91,84,0.12)'
                  : '0 8px 22px rgba(82, 67, 48, 0.055)',
                opacity: rowIn,
                transform: `translateX(${(1 - rowIn) * -20 + lit * 5}px)`,
              }}
            >
              <span
                style={{
                  width: 66,
                  height: 66,
                  borderRadius: 16,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: lit ? '#2E6C64' : 'rgba(46,108,100,0.12)',
                  color: lit ? '#FFF9EC' : '#2E6C64',
                  fontFamily: FONTS.mono,
                  fontSize: extension.length > 3 ? 15 : 19,
                  fontWeight: 700,
                  letterSpacing: -0.3,
                  flexShrink: 0,
                }}
              >
                {extension}
              </span>
              <div>
                <div
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 28,
                    fontWeight: 650,
                    lineHeight: 1.22,
                    color: COLORS.ink,
                  }}
                >
                  {title}
                </div>
                <div
                  style={{
                    marginTop: 4,
                    fontFamily: FONTS.sans,
                    fontSize: 21,
                    color: COLORS.muted,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {note}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ position: 'absolute', left: 492, top: 494 }}>
        <DeviceTag tone="paper">真实界面 · PC / 导出菜单</DeviceTag>
      </div>
      <PcFrame
        width={558}
        style={{ position: 'absolute', left: 454, top: 536 }}
        address="novel-harness.local / 书籍 · 导出"
        tag="真机界面 · PC"
      >
        <CropImage
          src="guide/desktop-export-menu.png"
          naturalWidth={1783}
          naturalHeight={974}
          crop={{ x: 0.46, y: 0.03, w: 0.53, h: 0.4 }}
          alt="Novel Harness PC 端书籍面板的导出菜单，含 txt、md、docx、json"
        />
      </PcFrame>

      <div style={{ position: 'absolute', left: 696, top: 848 }}>
        <DeviceTag tone="paper">Android 真机界面</DeviceTag>
      </div>
      <PhoneFrame
        width={258}
        style={{ position: 'absolute', left: 684, top: 892 }}
      >
        <CropImage
          src="guide/android-export-menu.png"
          naturalWidth={1080}
          naturalHeight={2400}
          crop={{ x: 0.02, y: 0.02, w: 0.96, h: 0.36 }}
          alt="Novel Harness Android 真机导出菜单"
        />
      </PhoneFrame>

      <div
        style={{
          position: 'absolute',
          left: 50,
          width: 980,
          top: 1126,
          height: 536,
          boxSizing: 'border-box',
          padding: '24px 28px',
          borderRadius: 34,
          background:
            'radial-gradient(600px 360px at 100% 100%, rgba(244,182,95,0.10), transparent 65%), linear-gradient(150deg, #24333B 0%, #111B20 62%, #0D161A 100%)',
          boxShadow: '0 32px 70px rgba(29, 35, 34, 0.28)',
          color: COLORS.nightText,
          opacity: devicesIn,
          transform: `translateY(${(1 - devicesIn) * 42}px)`,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            height: 46,
          }}
        >
          <span
            style={{
              fontFamily: FONTS.serif,
              fontSize: 34,
              fontWeight: 800,
              color: COLORS.nightText,
              letterSpacing: 0.5,
            }}
          >
            PC + Android，都是完整工作台
          </span>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 17,
              letterSpacing: 1.8,
              color: COLORS.amberLight,
            }}
          >
            LOCAL FIRST
          </span>
        </div>

        <div
          style={{
            position: 'absolute',
            left: 28,
            top: 88,
            width: 560,
            borderRadius: 14,
            overflow: 'hidden',
            border: '1px solid rgba(255,255,255,0.15)',
            boxShadow: '0 16px 32px rgba(0,0,0,0.26)',
            lineHeight: 0,
          }}
        >
          <img
            src={staticFile('guide/desktop-chat.png')}
            alt="Novel Harness PC 端真实会话与用量界面"
            style={{ width: '100%', display: 'block' }}
          />
        </div>
        <div
          style={{
            position: 'absolute',
            left: 28,
            top: 407,
            width: 560,
            fontFamily: FONTS.sans,
            fontSize: 24,
            lineHeight: 1.45,
            letterSpacing: 0.2,
            color: 'rgba(247,235,217,0.80)',
            whiteSpace: 'nowrap',
          }}
        >
          PC（Electron）：写作、书籍、设置、导出全部可用。
        </div>

        <div
          style={{
            position: 'absolute',
            left: 612,
            top: 100,
            width: 124,
            textAlign: 'center',
            fontFamily: FONTS.mono,
            fontSize: 19,
            lineHeight: 1.58,
            letterSpacing: 0.7,
            color: 'rgba(244,182,95,0.80)',
          }}
        >
          SAME
          <br />
          UI + CORE
        </div>
        <div
          style={{
            position: 'absolute',
            left: 612,
            top: 176,
            width: 124,
            height: 1,
            background: 'rgba(244,182,95,0.25)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 612,
            top: 192,
            width: 124,
            textAlign: 'center',
            fontFamily: FONTS.mono,
            fontSize: 18,
            lineHeight: 1.58,
            letterSpacing: 0.5,
            color: 'rgba(247,235,217,0.72)',
          }}
        >
          DESKTOP
          <br />
          + MOBILE
        </div>

        <PhoneFrame
          width={176}
          style={{
            position: 'absolute',
            left: 774,
            top: 82,
            boxShadow:
              '0 24px 44px rgba(0,0,0,0.36), inset 0 1px 0 rgba(255,255,255,0.22)',
          }}
        >
          <img
            src={staticFile('guide/android-chat.png')}
            alt="Novel Harness Android 真机会话与用量界面"
            style={{ width: '100%', display: 'block' }}
          />
        </PhoneFrame>

        <div
          style={{
            position: 'absolute',
            left: 28,
            right: 28,
            top: 466,
            paddingTop: 15,
            borderTop: '1px solid rgba(255,242,222,0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontFamily: FONTS.sans,
            fontSize: 23,
            lineHeight: 1.3,
            color: 'rgba(247,235,217,0.62)',
          }}
        >
          <span>Android 端：写作、阅读、编辑、导出，一个都不少。</span>
          <span style={{ color: COLORS.amberLight, whiteSpace: 'nowrap' }}>本地保存 · 无需账号</span>
        </div>
      </div>
      <Grain opacity={0.14} blend="soft-light" />
    </AbsoluteFill>
  );
};
