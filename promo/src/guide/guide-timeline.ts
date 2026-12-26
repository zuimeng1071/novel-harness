import raw from '../guide-timeline.json';

export type GuideSceneId =
  | 'hook'
  | 'modes'
  | 'chat'
  | 'book'
  | 'plan'
  | 'skills'
  | 'export'
  | 'outro';

export interface GuideSceneTiming {
  start: number;
  end: number;
  startFrame: number;
  endFrame: number;
  durationInFrames: number;
}

export interface GuideCueTiming {
  start: number;
  end: number;
  duration: number;
  text: string;
  startFrame: number;
  endFrame: number;
}

export interface GuideTimeline {
  fps: number;
  width: number;
  height: number;
  durationInFrames: number;
  durationSec: number;
  nominalDurationSec: number;
  scenes: Record<GuideSceneId, GuideSceneTiming>;
  cues: Record<string, GuideCueTiming>;
  voice: {
    provider: string;
    model: string;
    name: string;
    language_type: string;
  };
}

export const GUIDE_TIMELINE = raw as unknown as GuideTimeline;
export const GUIDE_SCENES = GUIDE_TIMELINE.scenes;
export const GUIDE_CUES = GUIDE_TIMELINE.cues;
export const GUIDE_FPS = GUIDE_TIMELINE.fps;

export const GUIDE_SCENE_ORDER: GuideSceneId[] = [
  'hook',
  'modes',
  'chat',
  'book',
  'plan',
  'skills',
  'export',
  'outro',
];

export function guideCueInScene(scene: GuideSceneId, cueId: string): number {
  return GUIDE_CUES[cueId].start - GUIDE_SCENES[scene].start;
}

export function guideSceneDuration(scene: GuideSceneId): number {
  return GUIDE_SCENES[scene].durationInFrames / GUIDE_FPS;
}
