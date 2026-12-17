import {
  formatCompactTokens,
  formatRate,
  formatTps,
  type SessionUsageSummary,
} from '../core/usage.js';

interface UsageBarProps {
  summary: SessionUsageSummary;
  running?: boolean;
}

/** 底部会话用量条：桌面显示全部指标，窄屏由 CSS 收成轮/步/用量/上下文。 */
export function UsageBar({ summary, running = false }: UsageBarProps) {
  const usageTitle = `累计输入 ${formatCompactTokens(summary.inputTokens)} tok · 输出 ${formatCompactTokens(summary.outputTokens)} tok`;
  const contextTitle = `约 ${formatCompactTokens(summary.contextTokens)} / ${formatCompactTokens(summary.contextWindowTokens)} tokens${summary.contextEstimated ? '（按字符估算）' : '（模型上报）'}`;
  return (
    <div className="usage-bar" aria-label="会话用量">
      <span className="usage-bar__group">
        <span className="usage-bar__item">
          <span className="usage-bar__value">{summary.turns}</span>
          <span className="usage-bar__label">轮</span>
        </span>
        <span className="usage-bar__item">
          <span className="usage-bar__value">{summary.steps}</span>
          <span className="usage-bar__label">步</span>
        </span>
      </span>
      <span className="usage-bar__item usage-bar__item--speed" title="最近一轮输出速度">
        <span className="usage-bar__label">速度</span>
        <span className="usage-bar__value">{formatTps(summary.tps)}</span>
        <span className="usage-bar__unit">tok/s</span>
      </span>
      <span className="usage-bar__item usage-bar__item--usage" title={usageTitle}>
        <span className="usage-bar__label">用量</span>
        <span className="usage-bar__value">
          {summary.hasReportedUsage ? formatCompactTokens(summary.totalTokens) : '—'}
        </span>
        <span className="usage-bar__unit">tok</span>
      </span>
      <span className="usage-bar__item usage-bar__item--cache" title="缓存命中输入占总输入 token 的比例">
        <span className="usage-bar__label">命中率</span>
        <span className="usage-bar__value">
          {summary.cacheHitRate === null ? '—' : formatRate(summary.cacheHitRate)}
        </span>
      </span>
      <span className="usage-bar__item usage-bar__item--context" title={contextTitle}>
        <span className="usage-bar__label">上下文</span>
        <span className="usage-bar__value">
          {summary.contextEstimated && summary.contextTokens > 0 ? '≈' : ''}
          {summary.contextPercent}%
        </span>
        <span className="usage-bar__detail">
          {formatCompactTokens(summary.contextTokens)} / {formatCompactTokens(summary.contextWindowTokens)}
        </span>
      </span>
      {running && <span className="usage-bar__running">生成中</span>}
    </div>
  );
}
