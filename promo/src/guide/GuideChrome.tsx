import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { clamp, easeOutCubic } from '../anim';
import { BrandMark } from '../components/Stage';
import { COLORS, FONTS } from '../theme';
import {
  GUIDE_CUES,
  GUIDE_SCENE_ORDER,
  GUIDE_SCENES,
  GUIDE_TIMELINE,
  type GuideSceneId,
} from './guide-timeline';

const NIGHT_SCENES: GuideSceneId[] = ['hook', 'plan', 'skills', 'outro'];
const FEATURE_SCENES: GuideSceneId[] = ['modes', 'chat', 'book', 'plan', 'skills', 'export'];
const SCENE_LABELS: Record<GuideSceneId, string> = {
  hook: 'START HERE',
  modes: '01 / 06',
  chat: '02 / 06',
  book: '03 / 06',
  plan: '04 / 06',
  skills: '05 / 06',
  export: '06 / 06',
  outro: 'NOVEL HARNESS',
};

const CAPTION_DISPLAY: Record<string, string> = {
  s3_chat_a: '说出你的想法，选好模式，\n绑定作品，边聊边写。',
  s7_export_a: '写完，一键导出\nTXT、Markdown、Word 或 JSON。',
  s7_devices: 'PC 和 Android 都完整可用，\n写作、阅读、编辑、导出都能完成。',
};

function sceneAtFrame(frame: number): GuideSceneId {
  const match = (Object.keys(GUIDE_SCENES) as GuideSceneId[]).find(
    (id) => frame >= GUIDE_SCENES[id].startFrame && frame < GUIDE_SCENES[id].endFrame,
  );
  return match ?? 'outro';
}

export const GuideTopBar: React.FC = () => {
  const frame = useCurrentFrame();
  const sceneId = sceneAtFrame(frame);
  const isNight = NIGHT_SCENES.includes(sceneId);
  const foreground = isNight ? COLORS.nightText : COLORS.ink;
  const muted = isNight ? 'rgba(247,235,217,0.56)' : 'rgba(26,22,19,0.52)';
  const accent = isNight ? COLORS.amber : COLORS.accent;
  const track = isNight ? 'rgba(247,235,217,0.20)' : 'rgba(26,22,19,0.14)';

  return (
    <AbsoluteFill style={{ zIndex: 280, pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          left: 64,
          right: 64,
          top: 48,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
        }}
      >
        <BrandMark size={48} />
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 14 }}>
          <span
            style={{
              fontFamily: FONTS.serif,
              fontSize: 29,
              fontWeight: 800,
              letterSpacing: 0.3,
              color: foreground,
              lineHeight: 1,
            }}
          >
            Novel Harness
          </span>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 16,
              letterSpacing: 2.2,
              color: muted,
            }}
          >
            使用指引
          </span>
        </div>
        <span
          style={{
            marginLeft: 'auto',
            fontFamily: FONTS.mono,
            fontSize: 18,
            fontWeight: 700,
            letterSpacing: 2.0,
            color: isNight ? COLORS.amberLight : COLORS.accentDeep,
          }}
        >
          {SCENE_LABELS[sceneId]}
        </span>
      </div>
      <div
        style={{
          position: 'absolute',
          left: 64,
          right: 64,
          top: 122,
          height: 5,
          display: 'flex',
          gap: 7,
        }}
      >
        {GUIDE_SCENE_ORDER.map((id) => {
          const scene = GUIDE_SCENES[id];
          const local = frame - scene.startFrame;
          const fill = clamp(local / scene.durationInFrames);
          const isFeature = FEATURE_SCENES.includes(id);
          return (
            <div
              key={id}
              style={{
                flex: 1,
                height: 5,
                borderRadius: 3,
                background: track,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${fill * 100}%`,
                  height: '100%',
                  borderRadius: 3,
                  background: isFeature ? accent : isNight ? COLORS.amber : COLORS.ink,
                }}
              />
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

export const GuideCaptions: React.FC = () => {
  const frame = useCurrentFrame();
  const activeEntry = Object.entries(GUIDE_CUES).find(
    ([, cue]) => frame >= cue.startFrame && frame < cue.endFrame,
  );
  if (!activeEntry) return null;
  const [activeId, active] = activeEntry;

  const localFrame = frame - active.startFrame;
  const remaining = active.endFrame - frame;
  const opacity = Math.min(clamp(localFrame / 5), clamp(remaining / 5));
  const lift = (1 - easeOutCubic(clamp(localFrame / 9))) * 14;

  return (
    <AbsoluteFill
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'flex-end',
        paddingBottom: 54,
        zIndex: 300,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 16,
          maxWidth: 952,
          padding: '18px 34px 19px 28px',
          borderRadius: 26,
          background: 'rgba(11, 18, 22, 0.92)',
          border: '1px solid rgba(255, 240, 219, 0.17)',
          boxShadow: '0 18px 46px rgba(0, 0, 0, 0.30), 0 2px 8px rgba(0, 0, 0, 0.16)',
          color: '#FFF8EE',
          fontFamily: FONTS.sans,
          fontWeight: 500,
          fontSize: 38,
          letterSpacing: 0.7,
          lineHeight: 1.42,
          opacity,
          transform: `translateY(${lift}px)`,
        }}
      >
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: 5,
            marginTop: 20,
            background: COLORS.amberLight,
            boxShadow: '0 0 14px rgba(245, 188, 105, 0.75)',
            flexShrink: 0,
          }}
        />
        <span style={{ whiteSpace: 'pre-line' }}>
          {CAPTION_DISPLAY[activeId] ?? active.text}
        </span>
      </div>
    </AbsoluteFill>
  );
};

const WIPE_IN_FRAMES = 4;
const WIPE_OUT_FRAMES = 5;

export const GuideSceneWipes: React.FC = () => {
  const frame = useCurrentFrame();
  const boundaries = GUIDE_SCENE_ORDER.slice(1).map((id) => ({
    frame: GUIDE_SCENES[id].startFrame,
    night: NIGHT_SCENES.includes(id),
  }));
  for (const boundary of boundaries) {
    const local = frame - boundary.frame;
    if (local < -WIPE_IN_FRAMES || local >= WIPE_OUT_FRAMES) continue;
    const progress =
      local < 0
        ? easeOutCubic(clamp((local + WIPE_IN_FRAMES) / WIPE_IN_FRAMES))
        : easeOutCubic(clamp(local / WIPE_OUT_FRAMES));
    const offset =
      local < 0 ? (1 - progress) * GUIDE_TIMELINE.height : -progress * GUIDE_TIMELINE.height;
    return (
      <AbsoluteFill style={{ zIndex: 290, pointerEvents: 'none', overflow: 'hidden' }}>
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: GUIDE_TIMELINE.height,
            transform: `translateY(${offset}px)`,
            background: boundary.night
              ? 'linear-gradient(170deg, #173038 0%, #0D171C 64%, #0A1317 100%)'
              : 'linear-gradient(170deg, #F7F0E5 0%, #EFE3D2 70%, #E9D9C5 100%)',
            boxShadow: boundary.night
              ? '0 -34px 80px rgba(0,0,0,0.32)'
              : '0 -34px 80px rgba(89,55,30,0.18)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: 84,
              height: 8,
              borderRadius: 4,
              background: boundary.night ? COLORS.amber : COLORS.accent,
              opacity: 0.9,
            }}
          />
        </div>
      </AbsoluteFill>
    );
  }
  return null;
};
