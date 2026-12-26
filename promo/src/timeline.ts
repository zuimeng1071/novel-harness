import raw from './timeline.json';

export type SceneId = 'hook' | 'proof' | 'book' | 'modes' | 'skills' | 'longgame' | 'own' | 'outro';

export interface SceneTiming {
  start: number;
  end: number;
  startFrame: number;
  endFrame: number;
  durationInFrames: number;
}

export interface CueTiming {
  start: number;
  end: number;
  duration: number;
  text: string;
  startFrame: number;
  endFrame: number;
}

export interface Timeline {
  fps: number;
  width: number;
  height: number;
  durationInFrames: number;
  durationSec: number;
  scenes: Record<SceneId, SceneTiming>;
  cues: Record<string, CueTiming>;
  voice: { name: string; rate: string; pitch: string; volume: string };
  video: {
    liveClipSourceStartSec: number;
    liveClipSpeed: number;
    liveClipSourceEndSec: number;
    liveClipDurationSec: number;
  };
}

export const TIMELINE = raw as unknown as Timeline;
export const FPS = TIMELINE.fps;
export const SCENES = TIMELINE.scenes;
export const CUES = TIMELINE.cues;

/** Cue start, in seconds relative to the start of its scene. */
export function cueInScene(scene: SceneId, cueId: string): number {
  return CUES[cueId].start - SCENES[scene].start;
}

export function cueEndInScene(scene: SceneId, cueId: string): number {
  return CUES[cueId].end - SCENES[scene].start;
}

export function sceneDuration(scene: SceneId): number {
  return SCENES[scene].end - SCENES[scene].start;
}
