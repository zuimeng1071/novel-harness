import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useBackLayer } from './back-navigation.js';
import {
  GUIDE_BACK_PRIORITY,
  GUIDE_CARD_MARGIN_PX,
  GUIDE_CARD_MAX_WIDTH_PX,
  GUIDE_STEP_COUNT,
  GUIDE_SPOTLIGHT_PADDING_PX,
  measureDomGuideTargets,
  positionGuideCard,
  resolveGuideDisplay,
  spotlightGuideRect,
  type GuideCardSize,
  type GuideRectReader,
  type GuideResolvedStep,
  type GuideStepNumber,
  type GuideViewport,
} from './guide-state.js';

/** 目标尚未测量时用于首帧定位的估算高度；实际卡片挂载后会按内容重测。 */
const ESTIMATED_CARD_HEIGHT_PX = 164;
const ARROW_EDGE_INSET_PX = 18;
/** 没有 requestAnimationFrame 的环境（如旧 WebView/测试）退回的节流间隔。 */
const FALLBACK_FRAME_DELAY_MS = 16;

export interface FirstRunGuideProps {
  /** 控制器当前步骤；目标不可见时会自动前移到后续可见步骤。 */
  step: GuideStepNumber;
  /** 「下一步」或最后一步「完成」。 */
  onNext: () => void;
  /** 「跳过」或 Escape。 */
  onSkip: () => void;
  /** 目标缺失而自动前移时通知，把控制器同步到实际展示的步骤。 */
  onStepChange?: (step: GuideStepNumber) => void;
  /** 可选注入：锚点矩形读取（测试 / 静态渲染）；默认从 DOM 的 data-guide-anchor 测量。 */
  readRect?: GuideRectReader;
  /** 可选注入：视口尺寸（测试 / 静态渲染）；默认读取 window.visualViewport。 */
  readViewport?: () => GuideViewport;
}

function estimateCardSize(viewport: GuideViewport): GuideCardSize {
  return {
    width: Math.max(0, Math.min(GUIDE_CARD_MAX_WIDTH_PX, viewport.width - GUIDE_CARD_MARGIN_PX * 2)),
    height: ESTIMATED_CARD_HEIGHT_PX,
  };
}

function sameViewport(left: GuideViewport, right: GuideViewport): boolean {
  return left.width === right.width && left.height === right.height;
}

function sameResolved(left: GuideResolvedStep | null, right: GuideResolvedStep | null): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  return (
    left.step === right.step &&
    left.anchor === right.anchor &&
    left.usesFallback === right.usesFallback &&
    left.title === right.title &&
    left.body === right.body &&
    left.rect.left === right.rect.left &&
    left.rect.top === right.rect.top &&
    left.rect.width === right.rect.width &&
    left.rect.height === right.rect.height
  );
}

/**
 * 首次使用引导浮层：半透明高亮 + 箭头提示卡。只有提示卡接收指针事件，其余区域全部透传。
 * 目标用 data-guide-anchor 稳定锚点定位，在缩放、滚动、布局变化和视觉视口变化后重新测量；
 * 目标不可见时跳到后续可见步骤（第 4 步先试 model，再退回 sessions）。
 */
export function FirstRunGuide({
  step,
  onNext,
  onSkip,
  onStepChange,
  readRect,
  readViewport,
}: FirstRunGuideProps) {
  const injected = readRect !== undefined && readViewport !== undefined;
  const [domView, setDomView] = useState<{
    resolved: GuideResolvedStep | null;
    viewport: GuideViewport;
  } | null>(null);
  const [cardSize, setCardSize] = useState<GuideCardSize | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const primaryRef = useRef<HTMLButtonElement | null>(null);
  const focusedRef = useRef(false);
  const measureRef = useRef<() => void>(() => undefined);
  const skipRef = useRef(onSkip);
  skipRef.current = onSkip;
  const latestRef = useRef({ step, onStepChange });
  latestRef.current = { step, onStepChange };
  const titleId = useId();
  const bodyId = useId();

  useBackLayer(true, () => skipRef.current(), GUIDE_BACK_PRIORITY);

  const injectedViewport = readRect !== undefined && readViewport !== undefined ? readViewport() : null;
  const resolved =
    readRect !== undefined && readViewport !== undefined && injectedViewport !== null
      ? resolveGuideDisplay(step, readRect, injectedViewport)
      : domView?.resolved ?? null;
  const viewport =
    readRect !== undefined && readViewport !== undefined ? injectedViewport : domView?.viewport ?? null;

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      skipRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (injected || typeof window === 'undefined') return undefined;
    let frame = 0;
    let disposed = false;

    const update = (): void => {
      frame = 0;
      if (disposed) return;
      const measured = measureDomGuideTargets(window, document);
      const next = resolveGuideDisplay(latestRef.current.step, measured.readRect, measured.viewport);
      setDomView((previous) => {
        if (
          previous !== null &&
          sameViewport(previous.viewport, measured.viewport) &&
          sameResolved(previous.resolved, next)
        ) {
          return previous;
        }
        return { resolved: next, viewport: measured.viewport };
      });
      if (next !== null && next.step !== latestRef.current.step) {
        latestRef.current.onStepChange?.(next.step);
      }
    };

    const schedule = (): void => {
      if (frame !== 0 || disposed) return;
      if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(update);
      else frame = setTimeout(update, FALLBACK_FRAME_DELAY_MS) as unknown as number;
    };

    measureRef.current = update;
    window.addEventListener('resize', schedule);
    // 捕获阶段才能收到聊天区、侧栏等内部滚动容器的滚动事件。
    window.addEventListener('scroll', schedule, true);
    const visual = window.visualViewport;
    visual?.addEventListener('resize', schedule);
    visual?.addEventListener('scroll', schedule);
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(schedule);
      resizeObserver.observe(document.documentElement);
      if (document.body !== null) resizeObserver.observe(document.body);
    }
    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && document.body !== null) {
      mutationObserver = new MutationObserver(schedule);
      // 侧栏抽屉开合、面板显隐等布局变化体现在 class / style / hidden 上。
      mutationObserver.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'data-guide-anchor'],
      });
    }
    return () => {
      disposed = true;
      if (frame !== 0) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
        else clearTimeout(frame);
      }
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      visual?.removeEventListener('resize', schedule);
      visual?.removeEventListener('scroll', schedule);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      measureRef.current = () => undefined;
    };
  }, [injected]);

  useEffect(() => {
    if (injected) return;
    measureRef.current();
  }, [injected, step]);

  const resolvedStep = resolved?.step ?? null;
  useEffect(() => {
    const card = cardRef.current;
    if (card === null) return undefined;
    const measure = (): void => {
      const bounds = card.getBoundingClientRect();
      const width = Math.round(bounds.width);
      const height = Math.round(bounds.height);
      if (width <= 0 || height <= 0) return;
      setCardSize((previous) =>
        previous !== null && previous.width === width && previous.height === height
          ? previous
          : { width, height },
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [resolvedStep]);

  const hasView = resolved !== null;
  useEffect(() => {
    if (!hasView || focusedRef.current) return;
    focusedRef.current = true;
    primaryRef.current?.focus({ preventScroll: true });
  }, [hasView]);

  if (resolved === null || viewport === null) return null;

  const size = cardSize ?? estimateCardSize(viewport);
  const slot = positionGuideCard(resolved.rect, size, viewport);
  const spotlight = spotlightGuideRect(resolved.rect, viewport, GUIDE_SPOTLIGHT_PADDING_PX);
  const arrowLeft = Math.min(
    Math.max(resolved.rect.left + resolved.rect.width / 2 - slot.left, ARROW_EDGE_INSET_PX),
    Math.max(ARROW_EDGE_INSET_PX, size.width - ARROW_EDGE_INSET_PX),
  );
  const isLast = resolved.step >= GUIDE_STEP_COUNT;
  const spotlightStyle: CSSProperties = {
    left: spotlight.left,
    top: spotlight.top,
    width: spotlight.width,
    height: spotlight.height,
  };
  const cardStyle: CSSProperties = { left: slot.left, top: slot.top, width: size.width };

  return (
    <div
      className="guide-overlay"
      data-guide-overlay
      data-guide-current-anchor={resolved.anchor}
      data-guide-current-step={resolved.step}
      data-guide-fallback={resolved.usesFallback ? 'true' : undefined}
    >
      <div className="guide-spotlight" style={spotlightStyle} aria-hidden="true" />
      <div
        ref={cardRef}
        className={`guide-card guide-card--${slot.placement}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        style={cardStyle}
      >
        {slot.placement !== 'center' && (
          <span className="guide-card__arrow" style={{ left: arrowLeft }} aria-hidden="true" />
        )}
        <div className="guide-card__meta">
          <span className="guide-card__counter">{`第 ${resolved.step} 步 / 共 ${GUIDE_STEP_COUNT} 步`}</span>
          <span className="guide-card__dots" aria-hidden="true">
            {Array.from({ length: GUIDE_STEP_COUNT }, (_, index) => (
              <span
                key={index}
                className={`guide-card__dot${index < resolved.step ? ' guide-card__dot--active' : ''}`}
              />
            ))}
          </span>
        </div>
        <h2 id={titleId} className="guide-card__title">
          {resolved.title}
        </h2>
        <p id={bodyId} className="guide-card__body">
          {resolved.body}
        </p>
        <div className="guide-card__actions">
          <button type="button" className="guide-card__skip" onClick={() => skipRef.current()}>
            跳过
          </button>
          <button type="button" className="guide-card__next" ref={primaryRef} onClick={onNext}>
            {isLast ? '完成' : '下一步'}
          </button>
        </div>
      </div>
    </div>
  );
}
