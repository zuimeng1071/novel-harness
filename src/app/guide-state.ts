/**
 * 首次使用引导的纯状态与目标解析辅助：不依赖 React，模块顶层不访问 window / localStorage。
 * 控制器把「是否看过」持久化到版本化本机存储；存储不可用时退化为本次会话的内存记忆。
 */

export const GUIDE_STORAGE_KEY = 'novel-harness:first-run-guide:v1';
export const GUIDE_STEP_COUNT = 4;
export const GUIDE_ANCHOR_ATTRIBUTE = 'data-guide-anchor';
export const GUIDE_BACK_PRIORITY = 150;
export const GUIDE_SPOTLIGHT_PADDING_PX = 6;
export const GUIDE_CARD_MARGIN_PX = 12;
export const GUIDE_CARD_GAP_PX = 14;
export const GUIDE_CARD_MAX_WIDTH_PX = 332;
/** 目标与视口交集至少要有这么多像素，才认为当前可见。 */
export const MIN_GUIDE_TARGET_VISIBLE_PX = 8;

export type GuideStepNumber = 1 | 2 | 3 | 4;
export type GuideSeenStatus = 'completed' | 'skipped';
export type GuidePhase = 'idle' | 'active';
export type GuideAnchorId = 'mode' | 'work' | 'composer' | 'model' | 'sessions';

export interface GuideStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface GuideSnapshot {
  phase: GuidePhase;
  step: GuideStepNumber;
  seen: boolean;
  seenStatus: GuideSeenStatus | null;
  /** 每次开始/重播递增；用于让浮层重新挂载并聚焦主按钮。 */
  activation: number;
}

export interface GuideStepDefinition {
  readonly step: GuideStepNumber;
  readonly title: string;
  readonly body: string;
  readonly anchor: GuideAnchorId;
  /** 主锚点不可见时使用的可见备选锚点与对应说明。 */
  readonly fallback?: {
    readonly anchor: GuideAnchorId;
    readonly body: string;
  };
}

export const GUIDE_STEPS: readonly GuideStepDefinition[] = [
  {
    step: 1,
    title: '选择创作模式',
    anchor: 'mode',
    body: '先选创作模式（脑洞 / 框架 / 短篇 / 长篇），也可以直接聊。',
  },
  {
    step: 2,
    title: '绑定或新建作品',
    anchor: 'work',
    body: '绑定或新建作品后，模型才能把章节、设定和记忆存进作品。',
  },
  {
    step: 3,
    title: '写下想法或输入 / 命令',
    anchor: 'composer',
    body: '直接写下你的想法；输入 / 可调用命令和当前模式可用的 Skills。',
  },
  {
    step: 4,
    title: '配置模型与设置',
    anchor: 'model',
    body: '在左下角的模型入口配置模型和设置。',
    fallback: {
      anchor: 'sessions',
      body: '侧栏已收起：先点这里打开会话列表，再从左下角的模型入口进入模型与设置。',
    },
  },
];

function isGuideStepNumber(value: number): value is GuideStepNumber {
  return Number.isInteger(value) && value >= 1 && value <= GUIDE_STEP_COUNT;
}

function isFiniteNumber(value: number): boolean {
  return typeof value === 'number' && Number.isFinite(value);
}

function browserGuideStorage(): GuideStorage | null {
  try {
    const scope = globalThis as unknown as { localStorage?: GuideStorage | null };
    const storage = scope.localStorage;
    return storage !== null && storage !== undefined ? storage : null;
  } catch {
    return null;
  }
}

function resolveGuideStorage(storage: GuideStorage | null | undefined): GuideStorage | null {
  return storage === undefined ? browserGuideStorage() : storage;
}

function parseSeenStatus(raw: string | null): GuideSeenStatus | null {
  return raw === 'completed' || raw === 'skipped' ? raw : null;
}

/** 读取已看过状态；无记录、值损坏或存储不可用时返回 null（按未看过处理）。 */
export function readGuideSeenStatus(storage?: GuideStorage | null): GuideSeenStatus | null {
  const target = resolveGuideStorage(storage);
  if (target === null) return null;
  try {
    return parseSeenStatus(target.getItem(GUIDE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** 写入已看过状态（completed / skipped）；返回是否成功持久化。 */
export function writeGuideSeenStatus(status: GuideSeenStatus, storage?: GuideStorage | null): boolean {
  const target = resolveGuideStorage(storage);
  if (target === null) return false;
  try {
    target.setItem(GUIDE_STORAGE_KEY, status);
    return true;
  } catch {
    return false;
  }
}

/** 清除已看过记录（重播前调用）；返回是否成功清除。 */
export function clearGuideSeenStatus(storage?: GuideStorage | null): boolean {
  const target = resolveGuideStorage(storage);
  if (target === null) return false;
  try {
    target.removeItem(GUIDE_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export interface GuideControllerOptions {
  /** 注入存储；不传时使用浏览器的 localStorage，传 null 表示无存储。 */
  storage?: GuideStorage | null;
}

export interface GuideController {
  getSnapshot(): GuideSnapshot;
  subscribe(listener: () => void): () => void;
  /** 应用就绪且当前会话可用时尝试自动开始第 1 步；不依赖模型配置。 */
  maybeAutoStart(ready: boolean, sessionUsable: boolean): boolean;
  /** 重播：清除已看记录，从第 1 步立即展示。 */
  replay(): void;
  /** 下一步；最后一步等价于完成。 */
  next(): void;
  /** 跳过（Escape 同义）：记为已看过。 */
  skip(): void;
  /** 完成：记为已看过。 */
  complete(): void;
  /** 引导进行中时跳到指定步骤（目标缺失自动前移时同步控制器）。 */
  goToStep(step: GuideStepNumber): void;
}

/**
 * 创建引导控制器。状态对象不可变，subscribe 只在快照变化时通知。
 * 完成或跳过后写入存储并同步内存标记，因此存储不可用或写入失败也不会在本次会话重复弹出。
 */
export function createGuideController(options: GuideControllerOptions = {}): GuideController {
  const storage = resolveGuideStorage(options.storage);
  const listeners = new Set<() => void>();
  let memorySeen: GuideSeenStatus | null = null;

  const persistedAtStart = readGuideSeenStatus(storage);
  let snapshot: GuideSnapshot = {
    phase: 'idle',
    step: 1,
    seen: persistedAtStart !== null,
    seenStatus: persistedAtStart,
    activation: 0,
  };

  function update(next: GuideSnapshot): void {
    if (
      next.phase === snapshot.phase &&
      next.step === snapshot.step &&
      next.seen === snapshot.seen &&
      next.seenStatus === snapshot.seenStatus &&
      next.activation === snapshot.activation
    ) {
      return;
    }
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function seenStatusNow(): GuideSeenStatus | null {
    return memorySeen ?? readGuideSeenStatus(storage);
  }

  function markSeen(status: GuideSeenStatus): void {
    memorySeen = status;
    writeGuideSeenStatus(status, storage);
    update({
      phase: 'idle',
      step: 1,
      seen: true,
      seenStatus: status,
      activation: snapshot.activation,
    });
  }

  function maybeAutoStart(ready: boolean, sessionUsable: boolean): boolean {
    if (!ready || !sessionUsable) return false;
    if (snapshot.phase === 'active') return false;
    const seenStatus = seenStatusNow();
    if (seenStatus !== null) {
      if (!snapshot.seen || snapshot.seenStatus !== seenStatus) {
        update({ phase: 'idle', step: 1, seen: true, seenStatus, activation: snapshot.activation });
      }
      return false;
    }
    update({
      phase: 'active',
      step: 1,
      seen: false,
      seenStatus: null,
      activation: snapshot.activation + 1,
    });
    return true;
  }

  function replay(): void {
    clearGuideSeenStatus(storage);
    memorySeen = null;
    update({
      phase: 'active',
      step: 1,
      seen: false,
      seenStatus: null,
      activation: snapshot.activation + 1,
    });
  }

  function next(): void {
    if (snapshot.phase !== 'active') return;
    if (snapshot.step >= GUIDE_STEP_COUNT) {
      markSeen('completed');
      return;
    }
    update({ ...snapshot, step: (snapshot.step + 1) as GuideStepNumber });
  }

  function skip(): void {
    if (snapshot.phase !== 'active') return;
    markSeen('skipped');
  }

  function complete(): void {
    if (snapshot.phase !== 'active') return;
    markSeen('completed');
  }

  function goToStep(step: GuideStepNumber): void {
    if (snapshot.phase !== 'active' || !isGuideStepNumber(step) || snapshot.step === step) return;
    update({ ...snapshot, step });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    maybeAutoStart,
    replay,
    next,
    skip,
    complete,
    goToStep,
  };
}

export interface GuideRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface GuideViewport {
  width: number;
  height: number;
}

/** 按稳定锚点读取目标矩形（视口坐标）；不可见/不存在时返回 null。 */
export type GuideRectReader = (anchor: GuideAnchorId) => GuideRect | null;

export interface GuideResolvedStep {
  step: GuideStepNumber;
  title: string;
  body: string;
  anchor: GuideAnchorId;
  usesFallback: boolean;
  /** 目标与视口的交集，已夹在视口内。 */
  rect: GuideRect;
}

/** 把目标矩形裁到视口内；完全在视口外、尺寸无效或可见部分太小时返回 null。 */
export function intersectGuideRectWithViewport(rect: GuideRect, viewport: GuideViewport): GuideRect | null {
  if (
    !isFiniteNumber(rect.left) ||
    !isFiniteNumber(rect.top) ||
    !isFiniteNumber(rect.width) ||
    !isFiniteNumber(rect.height) ||
    !isFiniteNumber(viewport.width) ||
    !isFiniteNumber(viewport.height)
  ) {
    return null;
  }
  if (rect.width <= 0 || rect.height <= 0 || viewport.width <= 0 || viewport.height <= 0) return null;
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(viewport.width, rect.left + rect.width);
  const bottom = Math.min(viewport.height, rect.top + rect.height);
  const width = right - left;
  const height = bottom - top;
  if (width < MIN_GUIDE_TARGET_VISIBLE_PX || height < MIN_GUIDE_TARGET_VISIBLE_PX) return null;
  return { left, top, width, height };
}

/** 解析单个步骤的目标：先主锚点，再可见备选锚点；都不可见时返回 null。 */
export function resolveGuideStep(
  step: GuideStepNumber,
  readRect: GuideRectReader,
  viewport: GuideViewport,
): GuideResolvedStep | null {
  const definition = GUIDE_STEPS.find((item) => item.step === step);
  if (definition === undefined) return null;
  const candidates: ReadonlyArray<{ anchor: GuideAnchorId; body: string; usesFallback: boolean }> = [
    { anchor: definition.anchor, body: definition.body, usesFallback: false },
    ...(definition.fallback === undefined
      ? []
      : [{ anchor: definition.fallback.anchor, body: definition.fallback.body, usesFallback: true }]),
  ];
  for (const candidate of candidates) {
    let raw: GuideRect | null;
    try {
      raw = readRect(candidate.anchor);
    } catch {
      raw = null;
    }
    if (raw === null) continue;
    const visible = intersectGuideRectWithViewport(raw, viewport);
    if (visible === null) continue;
    return {
      step,
      title: definition.title,
      body: candidate.body,
      anchor: candidate.anchor,
      usesFallback: candidate.usesFallback,
      rect: visible,
    };
  }
  return null;
}

/**
 * 从指定步骤起向后寻找第一个可见目标；当前步骤目标缺失时跳过它，而不是把箭头指向屏幕外。
 * 所有后续步骤都不可见时返回 null（控制器保持进行中，布局恢复后仍可继续展示）。
 */
export function resolveGuideDisplay(
  step: GuideStepNumber,
  readRect: GuideRectReader,
  viewport: GuideViewport,
): GuideResolvedStep | null {
  const start = isGuideStepNumber(step) ? step : 1;
  for (let candidate = start; candidate <= GUIDE_STEP_COUNT; candidate += 1) {
    const resolved = resolveGuideStep(candidate as GuideStepNumber, readRect, viewport);
    if (resolved !== null) return resolved;
  }
  return null;
}

/** 给目标加一圈外扩高亮，并夹在视口内。 */
export function spotlightGuideRect(
  rect: GuideRect,
  viewport: GuideViewport,
  padding: number = GUIDE_SPOTLIGHT_PADDING_PX,
): GuideRect {
  const safePadding = isFiniteNumber(padding) ? Math.max(0, padding) : 0;
  const left = Math.max(0, Math.min(viewport.width, rect.left - safePadding));
  const top = Math.max(0, Math.min(viewport.height, rect.top - safePadding));
  const right = Math.max(0, Math.min(viewport.width, rect.left + rect.width + safePadding));
  const bottom = Math.max(0, Math.min(viewport.height, rect.top + rect.height + safePadding));
  return {
    left,
    top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

export type GuideCardPlacement = 'above' | 'below' | 'center';

export interface GuideCardSlot {
  left: number;
  top: number;
  placement: GuideCardPlacement;
}

export interface GuideCardSize {
  width: number;
  height: number;
}

/**
 * 把提示卡贴在目标下方或上方，水平居中并始终夹在视口内；上下都放不下时叠在目标附近并夹住。
 */
export function positionGuideCard(
  target: GuideRect,
  card: GuideCardSize,
  viewport: GuideViewport,
  options: { margin?: number; gap?: number } = {},
): GuideCardSlot {
  const margin = options.margin ?? GUIDE_CARD_MARGIN_PX;
  const gap = options.gap ?? GUIDE_CARD_GAP_PX;
  const maxLeft = Math.max(margin, viewport.width - card.width - margin);
  const left = Math.min(Math.max(target.left + target.width / 2 - card.width / 2, margin), maxLeft);
  const maxTop = Math.max(margin, viewport.height - card.height - margin);
  const below = target.top + target.height + gap;
  if (below <= maxTop) return { left, top: below, placement: 'below' };
  const above = target.top - gap - card.height;
  if (above >= margin) return { left, top: above, placement: 'above' };
  const centered = target.top + target.height / 2 - card.height / 2;
  return {
    left,
    top: Math.min(Math.max(centered, margin), maxTop),
    placement: 'center',
  };
}

export interface BlankHomeSessionFacts {
  ready: boolean;
  currentSession: object | null;
  messages: readonly unknown[];
  /** 仓库里当前会话的消息总数（可选）；用于排除只加载了最后一页的非空会话。 */
  messageCount?: number;
  liveMessage: unknown | null;
  running: boolean;
}

/** 当前会话是否已经是可复用的空白首页：就绪、会话存在、无消息/流式消息且未在生成。 */
export function isBlankHomeSession(facts: BlankHomeSessionFacts): boolean {
  return (
    facts.ready &&
    facts.currentSession !== null &&
    facts.messages.length === 0 &&
    (facts.messageCount ?? 0) === 0 &&
    facts.liveMessage === null &&
    !facts.running
  );
}

export interface ReplayGuideDeps {
  /** 当前是否已经是空白首页会话。 */
  isBlankHome: () => boolean;
  /** 新建并切换到一个空白首页会话（不删除/不改动已有数据）。 */
  openBlankHome: () => Promise<void> | void;
}

/**
 * 「关于软件 → 使用引导」的重播流程：当前不是空白首页时先导航到新的空白首页，再重置引导并展示第 1 步。
 * 导航抛错时不改动引导状态，由调用方决定是否仍在当前会话重播。
 */
export async function replayGuide(
  controller: GuideController,
  deps: ReplayGuideDeps,
): Promise<{ reusedBlankHome: boolean }> {
  const reusedBlankHome = deps.isBlankHome();
  if (!reusedBlankHome) await deps.openBlankHome();
  controller.replay();
  return { reusedBlankHome };
}

export interface GuideDomMeasurement {
  viewport: GuideViewport;
  readRect: GuideRectReader;
}

/**
 * 浏览器端测量：读取视觉视口（退回 window 尺寸）与所有 `[data-guide-anchor]` 的矩形。
 * 同一锚点有多个元素时取可见面积最大的那个；隐藏、零尺寸或完全在视口外的元素被忽略。
 */
export function measureDomGuideTargets(
  win: Window = window,
  doc: Document = win.document,
): GuideDomMeasurement {
  const visual = win.visualViewport;
  const viewport: GuideViewport =
    visual !== null && visual !== undefined
      ? { width: visual.width, height: visual.height }
      : { width: win.innerWidth, height: win.innerHeight };
  // 使用视口局部坐标：部分移动端场景 scrollX/scrollY 会让视觉视口相对布局视口偏移。
  const offsetLeft = visual !== null && visual !== undefined ? visual.offsetLeft : 0;
  const offsetTop = visual !== null && visual !== undefined ? visual.offsetTop : 0;
  const readRect: GuideRectReader = (anchor) => {
    const elements = doc.querySelectorAll<HTMLElement>(`[${GUIDE_ANCHOR_ATTRIBUTE}="${anchor}"]`);
    let best: GuideRect | null = null;
    let bestVisibleArea = 0;
    for (const element of Array.from(elements)) {
      if (typeof element.getBoundingClientRect !== 'function') continue;
      const style = typeof win.getComputedStyle === 'function' ? win.getComputedStyle(element) : null;
      if (style !== null && (style.display === 'none' || style.visibility === 'hidden')) continue;
      const bounds = element.getBoundingClientRect();
      const rect: GuideRect = {
        left: bounds.left - offsetLeft,
        top: bounds.top - offsetTop,
        width: bounds.width,
        height: bounds.height,
      };
      const visible = intersectGuideRectWithViewport(rect, viewport);
      if (visible === null) continue;
      const visibleArea = visible.width * visible.height;
      if (best === null || visibleArea > bestVisibleArea) {
        best = rect;
        bestVisibleArea = visibleArea;
      }
    }
    return best;
  };
  return { viewport, readRect };
}
