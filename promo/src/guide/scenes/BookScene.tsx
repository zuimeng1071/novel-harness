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
import { guideCueInScene } from '../guide-timeline';

const FEATURES = [
  ['01', '文档', '章节 / 框架 / 笔记，支持 Markdown 预览、编辑与保存'],
  ['02', '设定卡', '人物 / 地点 / 物品 / 势力，硬约束与当前状态一卡记全'],
  ['03', '伏笔', '埋设章节、回收章节、是否久未回收，一眼看清'],
  ['04', '连续性笔记', '每章写完及时更新，长篇线索不断档'],
];

export const BookScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const inspectAt = guideCueInScene('book', 's4_book_b');
  const enter = easeOutCubic(ramp(t, 0, 0.55));

  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        color: COLORS.ink,
        background:
          'radial-gradient(980px 900px at 102% 18%, rgba(92,128,106,0.22), transparent 65%), radial-gradient(900px 780px at 0% 92%, rgba(212,79,42,0.07), transparent 68%), linear-gradient(150deg, #F7F3E9 0%, #EFF0E5 48%, #E4E9DD 100%)',
      }}
    >
      <GuideKicker index="03" label="写进书里" eyebrow="THE BOOK REMEMBERS" />
      <div style={{ position: 'absolute', left: 72, right: 70, top: 230 }}>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 89,
            fontWeight: 850,
            letterSpacing: -0.8,
            lineHeight: 1.13,
            color: COLORS.ink,
          }}
        >
          写进书里，
        </div>
        <div
          style={{
            fontFamily: FONTS.serif,
            fontSize: 100,
            fontWeight: 900,
            letterSpacing: -1.5,
            lineHeight: 1.12,
            color: '#2B5D49',
          }}
        >
          就不会散。
        </div>
        <div
          style={{
            position: 'absolute',
            left: 500,
            top: 68,
            width: 434,
            paddingLeft: 24,
            borderLeft: '3px solid rgba(67, 109, 85, 0.42)',
            fontFamily: FONTS.sans,
            fontSize: 27,
            lineHeight: 1.6,
            letterSpacing: 0.3,
            color: '#58665D',
          }}
        >
          聊天会翻篇，作品会留下。
          <br />
          正文、设定、伏笔和连续性，
          <br />
          都收在同一本书里。
        </div>
      </div>

      <div style={{ position: 'absolute', left: 64, top: 498 }}>
        <DeviceTag tone="paper">真实界面 · PC / 书籍页</DeviceTag>
      </div>
      <PcFrame
        width={600}
        style={{
          position: 'absolute',
          left: 64,
          top: 544,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 30}px) rotate(-0.7deg)`,
        }}
        address="novel-harness.local / 作品 · 设定实体"
        tag="真机界面 · PC"
      >
        <CropImage
          src="guide/desktop-book-entities.png"
          naturalWidth={1783}
          naturalHeight={974}
          crop={{ x: 0.452, y: 0.015, w: 0.54, h: 0.955 }}
          alt="Novel Harness PC 端书籍面板，设定实体卡展开"
        />
      </PcFrame>

      <div style={{ position: 'absolute', left: 720, top: 480 }}>
        <DeviceTag tone="paper">Android 真机界面</DeviceTag>
      </div>
      <PhoneFrame
        width={300}
        style={{
          position: 'absolute',
          left: 704,
          top: 526,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 38}px) rotate(1.3deg)`,
        }}
      >
        <img
          src={staticFile('guide/android-book-entities.png')}
          alt="Novel Harness Android 真机书籍面板，设定实体卡展开"
          style={{ width: '100%', display: 'block' }}
        />
      </PhoneFrame>

      <div
        style={{
          position: 'absolute',
          left: 70,
          right: 70,
          top: 1220,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 18,
        }}
      >
        {FEATURES.map(([number, title, desc], index) => {
          const cardIn = easeOutCubic(ramp(t, 0.34 + index * 0.13, 0.78 + index * 0.13));
          const lit = easeOutCubic(
            ramp(t, inspectAt + 0.1 + index * 0.22, inspectAt + 0.42 + index * 0.22),
          );
          return (
            <div
              key={number}
              style={{
                width: 461,
                height: 174,
                boxSizing: 'border-box',
                padding: '20px 24px 20px 24px',
                borderRadius: 24,
                background: `rgba(255, 253, 246, ${0.56 + 0.22 * lit})`,
                border: `1.5px solid rgba(63, 104, 83, ${0.12 + 0.4 * lit})`,
                boxShadow: `0 12px 30px rgba(44, 66, 51, ${0.06 + 0.06 * lit})`,
                opacity: cardIn,
                transform: `translateY(${(1 - cardIn) * 22 - lit * 2}px)`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 18,
                    fontWeight: 700,
                    color: '#4C7B63',
                    letterSpacing: 1.2,
                  }}
                >
                  {number}
                </span>
                <span
                  style={{
                    fontFamily: FONTS.serif,
                    fontSize: 34,
                    fontWeight: 800,
                    color: COLORS.ink,
                    lineHeight: 1.2,
                  }}
                >
                  {title}
                </span>
                <span
                  style={{
                    marginLeft: 'auto',
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    background: '#4C7B63',
                    opacity: 0.25 + 0.75 * lit,
                    boxShadow: lit > 0.5 ? '0 0 12px rgba(76,123,99,0.6)' : 'none',
                  }}
                />
              </div>
              <div
                style={{
                  marginTop: 9,
                  fontFamily: FONTS.sans,
                  fontSize: 24,
                  lineHeight: 1.46,
                  color: '#5D675F',
                }}
              >
                {desc}
              </div>
            </div>
          );
        })}
      </div>
      <Grain opacity={0.15} blend="soft-light" />
    </AbsoluteFill>
  );
};
