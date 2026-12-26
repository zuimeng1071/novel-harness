import { AbsoluteFill, Audio, Sequence, staticFile } from 'remotion';
import { COLORS } from '../theme';
import { GuideCaptions, GuideSceneWipes, GuideTopBar } from './GuideChrome';
import { GUIDE_SCENES } from './guide-timeline';
import { BookScene } from './scenes/BookScene';
import { ChatScene } from './scenes/ChatScene';
import { ExportScene } from './scenes/ExportScene';
import { HookScene } from './scenes/HookScene';
import { ModesScene } from './scenes/ModesScene';
import { OutroScene } from './scenes/OutroScene';
import { PlanScene } from './scenes/PlanScene';
import { SkillsScene } from './scenes/SkillsScene';

export const GuidePromo: React.FC = () => (
  <AbsoluteFill style={{ background: COLORS.paper }}>
    <Sequence from={GUIDE_SCENES.hook.startFrame} durationInFrames={GUIDE_SCENES.hook.durationInFrames}>
      <HookScene />
    </Sequence>
    <Sequence from={GUIDE_SCENES.modes.startFrame} durationInFrames={GUIDE_SCENES.modes.durationInFrames}>
      <ModesScene />
    </Sequence>
    <Sequence from={GUIDE_SCENES.chat.startFrame} durationInFrames={GUIDE_SCENES.chat.durationInFrames}>
      <ChatScene />
    </Sequence>
    <Sequence from={GUIDE_SCENES.book.startFrame} durationInFrames={GUIDE_SCENES.book.durationInFrames}>
      <BookScene />
    </Sequence>
    <Sequence from={GUIDE_SCENES.plan.startFrame} durationInFrames={GUIDE_SCENES.plan.durationInFrames}>
      <PlanScene />
    </Sequence>
    <Sequence from={GUIDE_SCENES.skills.startFrame} durationInFrames={GUIDE_SCENES.skills.durationInFrames}>
      <SkillsScene />
    </Sequence>
    <Sequence from={GUIDE_SCENES.export.startFrame} durationInFrames={GUIDE_SCENES.export.durationInFrames}>
      <ExportScene />
    </Sequence>
    <Sequence from={GUIDE_SCENES.outro.startFrame} durationInFrames={GUIDE_SCENES.outro.durationInFrames}>
      <OutroScene />
    </Sequence>
    <GuideTopBar />
    <GuideSceneWipes />
    <GuideCaptions />
    <Audio src={staticFile('audio/guide-mix.wav')} />
  </AbsoluteFill>
);
