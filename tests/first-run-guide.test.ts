import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AboutSettings, type AboutSettingsProps } from '../src/app/AboutSettings.js';
import { FirstRunGuide } from '../src/app/FirstRunGuide.js';
import {
  createGuideController,
  clearGuideSeenStatus,
  GUIDE_STORAGE_KEY,
  GUIDE_STEPS,
  isBlankHomeSession,
  positionGuideCard,
  readGuideSeenStatus,
  replayGuide,
  resolveGuideDisplay,
  resolveGuideStep,
  spotlightGuideRect,
  writeGuideSeenStatus,
  type GuideAnchorId,
  type GuideRect,
  type GuideRectReader,
  type GuideStorage,
  type GuideViewport,
} from '../src/app/guide-state.js';

type MemoryStorage = GuideStorage & { values: Map<string, string> };

function memoryGuideStorage(initial: Record<string, string> = {}): MemoryStorage {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

function brokenGuideStorage(): GuideStorage {
  return {
    getItem: () => {
      throw new Error('storage blocked');
    },
    setItem: () => {
      throw new Error('storage blocked');
    },
    removeItem: () => {
      throw new Error('storage blocked');
    },
  };
}

function readerOf(rects: Partial<Record<GuideAnchorId, GuideRect | null>>): GuideRectReader {
  return (anchor) => rects[anchor] ?? null;
}

const DESKTOP_VIEWPORT: GuideViewport = { width: 1280, height: 800 };

const DESKTOP_RECTS: Record<GuideAnchorId, GuideRect | null> = {
  mode: { left: 900, top: 14, width: 110, height: 34 },
  work: { left: 1018, top: 14, width: 160, height: 34 },
  composer: { left: 350, top: 690, width: 700, height: 52 },
  model: { left: 14, top: 730, width: 240, height: 48 },
  sessions: null,
};

const NARROW_VIEWPORT: GuideViewport = { width: 390, height: 760 };

const NARROW_RECTS: Record<GuideAnchorId, GuideRect | null> = {
  mode: { left: 262, top: 12, width: 60, height: 30 },
  work: { left: 326, top: 12, width: 52, height: 30 },
  composer: { left: 12, top: 640, width: 366, height: 48 },
  // 窄屏侧栏收起：fixed 侧栏被 transform 平移到视口左侧之外。
  model: { left: -320, top: 700, width: 282, height: 48 },
  sessions: { left: 12, top: 10, width: 36, height: 36 },
};

describe('first-run guide state controller', () => {
  it('auto-starts once when ready and usable, advances through four steps and completes as seen forever', () => {
    const storage = memoryGuideStorage();
    const controller = createGuideController({ storage });

    expect(GUIDE_STORAGE_KEY).toContain('v1');
    expect(controller.getSnapshot()).toMatchObject({ phase: 'idle', step: 1, seen: false, seenStatus: null });
    expect(controller.maybeAutoStart(false, true)).toBe(false);
    expect(controller.maybeAutoStart(true, false)).toBe(false);
    expect(controller.maybeAutoStart(true, true)).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({ phase: 'active', step: 1, seen: false });
    // 已在进行中时再次触发不会重置步骤。
    controller.next();
    expect(controller.maybeAutoStart(true, true)).toBe(false);
    expect(controller.getSnapshot().step).toBe(2);

    controller.next();
    controller.next();
    expect(controller.getSnapshot()).toMatchObject({ phase: 'active', step: 4 });
    controller.next();
    expect(controller.getSnapshot()).toMatchObject({ phase: 'idle', step: 1, seen: true, seenStatus: 'completed' });
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBe('completed');

    // 刷新/重启（新的控制器读取同一份存储）后不再自动出现。
    const reloaded = createGuideController({ storage });
    expect(reloaded.getSnapshot()).toMatchObject({ seen: true, seenStatus: 'completed' });
    expect(reloaded.maybeAutoStart(true, true)).toBe(false);
    expect(reloaded.getSnapshot().phase).toBe('idle');
  });

  it('treats skip as seen, persists skipped, and works from any active step', () => {
    const storage = memoryGuideStorage();
    const controller = createGuideController({ storage });
    expect(controller.maybeAutoStart(true, true)).toBe(true);
    controller.next();
    expect(controller.getSnapshot().step).toBe(2);
    controller.skip();
    expect(controller.getSnapshot()).toMatchObject({ phase: 'idle', step: 1, seen: true, seenStatus: 'skipped' });
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBe('skipped');

    const reloaded = createGuideController({ storage });
    expect(reloaded.maybeAutoStart(true, true)).toBe(false);
    expect(reloaded.getSnapshot()).toMatchObject({ seen: true, seenStatus: 'skipped' });
  });

  it('replays from step 1 with the seen record cleared, then records completion again', () => {
    const storage = memoryGuideStorage({ [GUIDE_STORAGE_KEY]: 'completed' });
    const controller = createGuideController({ storage });
    expect(controller.maybeAutoStart(true, true)).toBe(false);

    controller.replay();
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBeNull();
    expect(controller.getSnapshot()).toMatchObject({ phase: 'active', step: 1, seen: false, seenStatus: null });
    expect(controller.maybeAutoStart(true, true)).toBe(false);

    controller.next();
    controller.next();
    // 进行中再次重播（例如从「关于软件」再次进入）也回到第 1 步。
    controller.replay();
    expect(controller.getSnapshot()).toMatchObject({ phase: 'active', step: 1 });

    controller.next();
    controller.next();
    controller.next();
    controller.next();
    expect(controller.getSnapshot()).toMatchObject({ phase: 'idle', seen: true, seenStatus: 'completed' });
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBe('completed');

    const reloaded = createGuideController({ storage });
    expect(reloaded.maybeAutoStart(true, true)).toBe(false);
  });

  it('replaces a previous skipped record on replay and records skipped again', () => {
    const storage = memoryGuideStorage({ [GUIDE_STORAGE_KEY]: 'skipped' });
    const controller = createGuideController({ storage });
    controller.replay();
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBeNull();
    controller.skip();
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBe('skipped');
  });

  it('jumps to a visible step only while active and ignores invalid transitions', () => {
    const storage = memoryGuideStorage();
    const controller = createGuideController({ storage });
    controller.goToStep(3);
    expect(controller.getSnapshot()).toMatchObject({ phase: 'idle', step: 1 });

    controller.maybeAutoStart(true, true);
    controller.goToStep(3);
    expect(controller.getSnapshot()).toMatchObject({ phase: 'active', step: 3 });
    controller.goToStep(0 as never);
    controller.goToStep(5 as never);
    expect(controller.getSnapshot().step).toBe(3);
    controller.goToStep(2);
    expect(controller.getSnapshot().step).toBe(2);

    controller.skip();
    controller.goToStep(4);
    expect(controller.getSnapshot()).toMatchObject({ phase: 'idle', step: 1 });
  });

  it('remembers seen in memory for this session when storage throws or is missing', () => {
    const broken = createGuideController({ storage: brokenGuideStorage() });
    expect(broken.maybeAutoStart(true, true)).toBe(true);
    broken.skip();
    expect(broken.getSnapshot()).toMatchObject({ phase: 'idle', seen: true, seenStatus: 'skipped' });
    expect(broken.maybeAutoStart(true, true)).toBe(false);

    const withoutStorage = createGuideController({ storage: null });
    expect(withoutStorage.maybeAutoStart(true, true)).toBe(true);
    for (let index = 0; index < 4; index += 1) withoutStorage.next();
    expect(withoutStorage.getSnapshot()).toMatchObject({ phase: 'idle', seen: true, seenStatus: 'completed' });
    expect(withoutStorage.maybeAutoStart(true, true)).toBe(false);
  });

  it('treats empty or corrupt persisted values as unseen and tolerates failing storage helpers', () => {
    expect(readGuideSeenStatus(memoryGuideStorage())).toBeNull();
    expect(readGuideSeenStatus(memoryGuideStorage({ [GUIDE_STORAGE_KEY]: 'something-else' }))).toBeNull();
    expect(readGuideSeenStatus(brokenGuideStorage())).toBeNull();

    const corrupt = createGuideController({
      storage: memoryGuideStorage({ [GUIDE_STORAGE_KEY]: '{bad json' }),
    });
    expect(corrupt.maybeAutoStart(true, true)).toBe(true);

    expect(writeGuideSeenStatus('completed', brokenGuideStorage())).toBe(false);
    expect(clearGuideSeenStatus(brokenGuideStorage())).toBe(false);
    const memory = memoryGuideStorage();
    expect(writeGuideSeenStatus('skipped', memory)).toBe(true);
    expect(readGuideSeenStatus(memory)).toBe('skipped');
    expect(clearGuideSeenStatus(memory)).toBe(true);
    expect(memory.values.has(GUIDE_STORAGE_KEY)).toBe(false);
  });

  it('notifies subscribers when state changes and stops after unsubscribe', () => {
    const controller = createGuideController({ storage: memoryGuideStorage() });
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    controller.maybeAutoStart(true, true);
    controller.next();
    controller.skip();
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
    controller.replay();
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe('first-run guide steps and target resolution', () => {
  it('defines four ordered steps with the required anchors and one-sentence copy', () => {
    expect(GUIDE_STEPS.map((step) => step.step)).toEqual([1, 2, 3, 4]);
    expect(GUIDE_STEPS.map((step) => step.anchor)).toEqual(['mode', 'work', 'composer', 'model']);
    expect(GUIDE_STEPS[3]?.fallback?.anchor).toBe('sessions');

    const [mode, work, composer, settings] = GUIDE_STEPS;
    expect(mode?.body).toContain('脑洞');
    expect(mode?.body).toContain('框架');
    expect(mode?.body).toContain('短篇');
    expect(mode?.body).toContain('长篇');
    expect(mode?.body).toContain('直接聊');
    expect(work?.body).toContain('绑定或新建作品');
    expect(work?.body).toContain('章节');
    expect(work?.body).toContain('设定');
    expect(work?.body).toContain('记忆');
    expect(composer?.body).toContain('直接写下');
    expect(composer?.body).toContain('/');
    expect(composer?.body).toContain('命令');
    expect(composer?.body).toContain('Skills');
    expect(settings?.body).toContain('模型');
    expect(settings?.body).toContain('设置');
    expect(settings?.fallback?.body).toContain('会话列表');
    expect(settings?.fallback?.body).toContain('模型与设置');
    for (const definition of GUIDE_STEPS) {
      expect(definition.title.length).toBeGreaterThan(0);
      expect(definition.body.endsWith('。')).toBe(true);
      if (definition.fallback !== undefined) expect(definition.fallback.body.endsWith('。')).toBe(true);
    }
  });

  it('resolves each desktop step to its stable anchor in order', () => {
    const readRect = readerOf(DESKTOP_RECTS);
    expect(resolveGuideStep(1, readRect, DESKTOP_VIEWPORT)).toMatchObject({
      step: 1,
      anchor: 'mode',
      usesFallback: false,
    });
    expect(resolveGuideStep(2, readRect, DESKTOP_VIEWPORT)).toMatchObject({
      step: 2,
      anchor: 'work',
      usesFallback: false,
    });
    expect(resolveGuideStep(3, readRect, DESKTOP_VIEWPORT)).toMatchObject({
      step: 3,
      anchor: 'composer',
      usesFallback: false,
    });
    const fourth = resolveGuideStep(4, readRect, DESKTOP_VIEWPORT);
    expect(fourth).toMatchObject({
      step: 4,
      anchor: 'model',
      usesFallback: false,
      rect: DESKTOP_RECTS.model,
    });
    expect(fourth?.body).toBe(GUIDE_STEPS[3]?.body);
  });

  it('falls back to the topbar session-list button for step 4 when the desktop model anchor is hidden', () => {
    const readRect = readerOf(NARROW_RECTS);
    const fourth = resolveGuideStep(4, readRect, NARROW_VIEWPORT);
    expect(fourth).toMatchObject({
      step: 4,
      anchor: 'sessions',
      usesFallback: true,
      rect: NARROW_RECTS.sessions,
      body: GUIDE_STEPS[3]?.fallback?.body,
    });
    expect(fourth?.body).toContain('打开会话列表');
    expect(fourth?.body).toContain('模型与设置');
    // 第 1–3 步在窄屏仍是各自可见的锚点。
    expect(resolveGuideStep(1, readRect, NARROW_VIEWPORT)?.anchor).toBe('mode');

    // 模型锚点完全缺失、零尺寸或只剩视口内不足 8px 的边角时，都改用会话列表入口。
    for (const model of [
      null,
      { left: -300, top: 700, width: 0, height: 0 },
      { left: -288, top: 700, width: 282, height: 48 },
      { left: 392, top: 700, width: 282, height: 48 },
    ] as const) {
      const fallback = resolveGuideStep(4, readerOf({ ...NARROW_RECTS, model }), NARROW_VIEWPORT);
      expect(fallback?.anchor, `model=${JSON.stringify(model)}`).toBe('sessions');
    }
  });

  it('clips a partially visible target to the viewport so the spotlight never points offscreen', () => {
    const viewport: GuideViewport = { width: 800, height: 600 };
    const partial = resolveGuideStep(
      2,
      readerOf({ work: { left: 740, top: 10, width: 200, height: 34 } }),
      viewport,
    );
    expect(partial?.rect).toEqual({ left: 740, top: 10, width: 60, height: 34 });

    const offscreen = resolveGuideStep(
      2,
      readerOf({ work: { left: 820, top: 10, width: 200, height: 34 } }),
      viewport,
    );
    expect(offscreen).toBeNull();

    expect(resolveGuideStep(1, readerOf(DESKTOP_RECTS), { width: 0, height: 0 })).toBeNull();
    expect(
      resolveGuideStep(1, readerOf({ mode: { left: Number.NaN, top: 0, width: 10, height: 10 } }), viewport),
    ).toBeNull();
    expect(
      resolveGuideStep(1, readerOf({ mode: { left: 0, top: 0, width: -10, height: 10 } }), viewport),
    ).toBeNull();
  });

  it('skips a missing step forward to the next visible step and returns null when nothing is visible', () => {
    expect(resolveGuideDisplay(1, readerOf({ ...DESKTOP_RECTS, mode: null }), DESKTOP_VIEWPORT)).toMatchObject({
      step: 2,
      anchor: 'work',
    });
    expect(
      resolveGuideDisplay(1, readerOf({ ...DESKTOP_RECTS, mode: null, work: null }), DESKTOP_VIEWPORT),
    ).toMatchObject({ step: 3, anchor: 'composer' });
    // 当前步骤目标在布局变化后消失：前进到下一个可见步骤，而不是原地指向屏幕外。
    expect(resolveGuideDisplay(2, readerOf({ ...DESKTOP_RECTS, work: null }), DESKTOP_VIEWPORT)).toMatchObject({
      step: 3,
      anchor: 'composer',
    });
    // 第 4 步主备都不可见时没有可展示目标。
    expect(
      resolveGuideDisplay(4, readerOf({ ...DESKTOP_RECTS, model: null, sessions: null }), DESKTOP_VIEWPORT),
    ).toBeNull();
    const nothing = readerOf({ mode: null, work: null, composer: null, model: null, sessions: null });
    expect(resolveGuideDisplay(1, nothing, DESKTOP_VIEWPORT)).toBeNull();

    // 读取锚点抛错时不让整个引导崩溃。
    const throwingReader: GuideRectReader = () => {
      throw new Error('detached');
    };
    expect(resolveGuideStep(1, throwingReader, DESKTOP_VIEWPORT)).toBeNull();
  });

  it('pads the spotlight within the viewport and clamps the tip card inside it', () => {
    expect(spotlightGuideRect({ left: 2, top: 3, width: 100, height: 40 }, { width: 400, height: 300 })).toEqual({
      left: 0,
      top: 0,
      width: 108,
      height: 49,
    });

    const below = positionGuideCard(
      { left: 100, top: 40, width: 120, height: 30 },
      { width: 300, height: 150 },
      { width: 800, height: 600 },
    );
    expect(below.placement).toBe('below');
    expect(below.top).toBe(84);
    expect(below.left).toBeGreaterThanOrEqual(12);
    expect(below.left + 300).toBeLessThanOrEqual(800 - 12);

    const above = positionGuideCard(
      { left: 700, top: 560, width: 80, height: 30 },
      { width: 300, height: 150 },
      { width: 800, height: 600 },
    );
    expect(above.placement).toBe('above');
    expect(above.top).toBe(396);
    expect(above.left + 300).toBeLessThanOrEqual(800 - 12);

    const cramped = positionGuideCard(
      { left: 10, top: 100, width: 100, height: 40 },
      { width: 280, height: 200 },
      { width: 320, height: 360 },
    );
    expect(cramped.placement).toBe('center');
    expect(cramped.left).toBe(12);
    expect(cramped.top).toBeGreaterThanOrEqual(12);
    expect(cramped.top + 200).toBeLessThanOrEqual(360 - 12);
  });
});

describe('blank home check and replay from About', () => {
  const blankHome = {
    ready: true,
    currentSession: { id: 's1' },
    messages: [],
    liveMessage: null,
    running: false,
  };

  it('reuses only a ready, non-running session without any messages or live message', () => {
    expect(isBlankHomeSession(blankHome)).toBe(true);
    expect(isBlankHomeSession({ ...blankHome, ready: false })).toBe(false);
    expect(isBlankHomeSession({ ...blankHome, currentSession: null })).toBe(false);
    expect(isBlankHomeSession({ ...blankHome, messages: [{}] })).toBe(false);
    expect(isBlankHomeSession({ ...blankHome, messageCount: 3 })).toBe(false);
    expect(isBlankHomeSession({ ...blankHome, liveMessage: { role: 'assistant' } })).toBe(false);
    expect(isBlankHomeSession({ ...blankHome, running: true })).toBe(false);
    expect(isBlankHomeSession({ ...blankHome, messageCount: 0 })).toBe(true);
  });

  it('replays directly on a blank home without creating a session', async () => {
    const storage = memoryGuideStorage({ [GUIDE_STORAGE_KEY]: 'completed' });
    const controller = createGuideController({ storage });
    const openBlankHome = vi.fn(async () => undefined);

    await replayGuide(controller, { isBlankHome: () => true, openBlankHome });

    expect(openBlankHome).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toMatchObject({ phase: 'active', step: 1, seen: false });
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBeNull();
  });

  it('opens a new blank home first when the current session is not blank, then resets and shows step 1', async () => {
    const storage = memoryGuideStorage({ [GUIDE_STORAGE_KEY]: 'skipped' });
    const controller = createGuideController({ storage });
    const order: string[] = [];
    const openBlankHome = vi.fn(async () => {
      order.push(`navigate:${controller.getSnapshot().phase}`);
      await Promise.resolve();
      order.push('navigated');
    });
    const isBlankHome = vi.fn(() => false);

    await replayGuide(controller, { isBlankHome, openBlankHome });

    expect(isBlankHome).toHaveBeenCalledTimes(1);
    expect(openBlankHome).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['navigate:idle', 'navigated']);
    expect(controller.getSnapshot()).toMatchObject({ phase: 'active', step: 1, seen: false, seenStatus: null });
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBeNull();

    controller.skip();
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBe('skipped');
  });

  it('propagates navigation failure before touching the guide so callers can still replay locally', async () => {
    const storage = memoryGuideStorage({ [GUIDE_STORAGE_KEY]: 'completed' });
    const controller = createGuideController({ storage });
    await expect(
      replayGuide(controller, {
        isBlankHome: () => false,
        openBlankHome: async () => {
          throw new Error('db unavailable');
        },
      }),
    ).rejects.toThrow('db unavailable');
    expect(controller.getSnapshot()).toMatchObject({ phase: 'idle', seen: true, seenStatus: 'completed' });
    expect(storage.getItem(GUIDE_STORAGE_KEY)).toBe('completed');
  });
});

describe('first-run guide static rendering', () => {
  function renderGuide(
    step: 1 | 2 | 3 | 4,
    rects: Partial<Record<GuideAnchorId, GuideRect | null>>,
    viewport: GuideViewport,
  ): string {
    return renderToStaticMarkup(
      createElement(FirstRunGuide, {
        step,
        onNext: () => undefined,
        onSkip: () => undefined,
        readRect: readerOf(rects),
        readViewport: () => viewport,
      }),
    );
  }

  it('shows a 「使用引导」 entry with explanation and button in About while keeping existing content', () => {
    const aboutProps: AboutSettingsProps = { onStartGuide: () => undefined };
    const html = renderToStaticMarkup(createElement(AboutSettings, aboutProps));
    expect(html).toContain('<h4>使用引导</h4>');
    expect(html).toContain('四步');
    expect(html).toContain('开始使用引导');
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>开始使用引导<\/button>/);
    expect(html).toContain('关于软件');
    expect(html).toContain('开源地址');
    expect(html).toContain('联系作者');
    expect(html).toContain('数据与隐私');
    // 作为独立组件渲染（不传回调）时也不应抛错。
    expect(() => renderToStaticMarkup(createElement(AboutSettings))).not.toThrow();
  });

  it('renders the spotlight and a step card with number, title, one-sentence copy, 跳过 and 下一步', () => {
    const html = renderGuide(2, DESKTOP_RECTS, DESKTOP_VIEWPORT);
    expect(html).toContain('guide-overlay');
    expect(html).toContain('guide-spotlight');
    expect(html).toContain('guide-card');
    expect(html).toContain('data-guide-current-anchor="work"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="false"');
    expect(html).toContain('第 2 步 / 共 4 步');
    expect(html).toContain(GUIDE_STEPS[1]!.title);
    expect(html).toContain(GUIDE_STEPS[1]!.body);
    expect(html).toContain('>跳过<');
    expect(html).toContain('>下一步<');
    expect(html).not.toContain('>完成<');
  });

  it('renders 完成 on the last step and the sessions fallback copy on narrow screens', () => {
    const last = renderGuide(4, DESKTOP_RECTS, DESKTOP_VIEWPORT);
    expect(last).toContain('data-guide-current-anchor="model"');
    expect(last).toContain('>完成<');
    expect(last).not.toContain('>下一步<');

    const narrow = renderGuide(4, NARROW_RECTS, NARROW_VIEWPORT);
    expect(narrow).toContain('data-guide-current-anchor="sessions"');
    expect(narrow).toContain('data-guide-fallback="true"');
    expect(narrow).toContain(GUIDE_STEPS[3]!.fallback!.body);
    expect(narrow).toContain('>完成<');
  });

  it('renders nothing while every target is missing', () => {
    expect(renderGuide(1, { mode: null, work: null, composer: null, model: null, sessions: null }, DESKTOP_VIEWPORT)).toBe('');
    expect(renderGuide(4, { ...NARROW_RECTS, sessions: null }, NARROW_VIEWPORT)).toBe('');
  });
});
