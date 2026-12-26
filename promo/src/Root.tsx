import { Composition } from 'remotion';
import { NovelHarnessPromo } from './NovelHarnessPromo';
import { TIMELINE } from './timeline';
import { GuidePromo } from './guide/GuidePromo';
import { GUIDE_TIMELINE } from './guide/guide-timeline';

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="NovelHarnessPromo"
      component={NovelHarnessPromo}
      durationInFrames={TIMELINE.durationInFrames}
      fps={TIMELINE.fps}
      width={TIMELINE.width}
      height={TIMELINE.height}
    />
    <Composition
      id="NovelHarnessGuide"
      component={GuidePromo}
      durationInFrames={GUIDE_TIMELINE.durationInFrames}
      fps={GUIDE_TIMELINE.fps}
      width={GUIDE_TIMELINE.width}
      height={GUIDE_TIMELINE.height}
    />
  </>
);
