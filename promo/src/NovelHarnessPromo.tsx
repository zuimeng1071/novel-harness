import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { easeInOutCubic, ramp } from './anim';
import { CaptionBar } from './components/CaptionBar';
import { BookScene } from './scenes/BookScene';
import { HookScene } from './scenes/HookScene';
import { LongGameScene } from './scenes/LongGameScene';
import { ModesScene } from './scenes/ModesScene';
import { OutroScene } from './scenes/OutroScene';
import { OwnScene } from './scenes/OwnScene';
import { ProofScene } from './scenes/ProofScene';
import { SkillsScene } from './scenes/SkillsScene';
import { COLORS } from './theme';
import { SCENES } from './timeline';

const CURTAIN_FRAMES = 20;

const CURTAINS = [
  { at: 'modes' as const, color: COLORS.paper },
  { at: 'own' as const, color: COLORS.night },
  { at: 'outro' as const, color: COLORS.paper },
];

const SceneCurtains: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <>
      {CURTAINS.map(({ at, color }) => {
        const boundary = SCENES[at].startFrame;
        const local = frame - boundary;
        if (local < 0 || local > CURTAIN_FRAMES) return null;
        const p = easeInOutCubic(ramp(local, 0, CURTAIN_FRAMES));
        return (
          <div
            key={at}
            style={{
              position: 'absolute',
              left: -30,
              right: -30,
              top: -12,
              height: 1160,
              background: color,
              borderBottomLeftRadius: 58,
              borderBottomRightRadius: 58,
              boxShadow: '0 32px 90px rgba(0,0,0,0.23)',
              transform: `translateY(${-p * 1170}px)`,
              zIndex: 160,
              pointerEvents: 'none',
            }}
          />
        );
      })}
    </>
  );
};

export const NovelHarnessPromo: React.FC = () => (
  <AbsoluteFill style={{ background: COLORS.paper }}>
    <Sequence from={SCENES.hook.startFrame} durationInFrames={SCENES.hook.durationInFrames}>
      <HookScene />
    </Sequence>
    <Sequence from={SCENES.proof.startFrame} durationInFrames={SCENES.proof.durationInFrames}>
      <ProofScene />
    </Sequence>
    <Sequence from={SCENES.book.startFrame} durationInFrames={SCENES.book.durationInFrames}>
      <BookScene />
    </Sequence>
    <Sequence from={SCENES.modes.startFrame} durationInFrames={SCENES.modes.durationInFrames}>
      <ModesScene />
    </Sequence>
    <Sequence from={SCENES.skills.startFrame} durationInFrames={SCENES.skills.durationInFrames}>
      <SkillsScene />
    </Sequence>
    <Sequence from={SCENES.longgame.startFrame} durationInFrames={SCENES.longgame.durationInFrames}>
      <LongGameScene />
    </Sequence>
    <Sequence from={SCENES.own.startFrame} durationInFrames={SCENES.own.durationInFrames}>
      <OwnScene />
    </Sequence>
    <Sequence from={SCENES.outro.startFrame} durationInFrames={SCENES.outro.durationInFrames}>
      <OutroScene />
    </Sequence>
    <SceneCurtains />
    <CaptionBar />
    <Audio src={staticFile('audio/mix.wav')} />
  </AbsoluteFill>
);
