import { useEffect, useState } from 'react';
import type { PlanReview } from '../core/types.js';
import { renderMarkdown } from './markdown.js';
import { IconCheck, IconClose, IconList } from './icons.js';

interface PlanReviewPanelProps {
  review: PlanReview;
  running: boolean;
  onApprove: () => Promise<boolean>;
  onFeedback: (text: string) => Promise<boolean>;
  onDismiss: () => void;
}

export function PlanReviewPanel({ review, running, onApprove, onFeedback, onDismiss }: PlanReviewPanelProps) {
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setFeedback('');
    setBusy(false);
  }, [review.submittedAt]);

  async function approve(): Promise<void> {
    if (busy || running) return;
    setBusy(true);
    try {
      await onApprove();
    } finally {
      setBusy(false);
    }
  }

  async function keepPlanning(): Promise<void> {
    if (busy || running) return;
    setBusy(true);
    try {
      const text = feedback.trim() || '请继续完善计划：补充更具体的步骤、涉及文件与验收标准。';
      const ok = await onFeedback(text);
      if (ok) setFeedback('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="plan-review" aria-label="计划审阅">
      <header className="plan-review__head">
        <div className="plan-review__title">
          <span className="plan-review__eyebrow">
            <IconList size={12} /> PLAN REVIEW
          </span>
          <h3>计划待审阅</h3>
        </div>
            <button type="button" className="icon-button icon-button--light" aria-label="收起计划审阅面板" onClick={onDismiss}>
          <IconClose size={16} />
        </button>
      </header>
      <div
        className="plan-review__body markdown-body"
        dangerouslySetInnerHTML={{ __html: renderMarkdown(review.plan) }}
      />
      <div className="plan-review__feedback">
        <textarea
          value={feedback}
          rows={2}
          placeholder="修改意见（可留空，直接让助手继续完善计划）"
          aria-label="计划修改意见"
          onChange={(event) => setFeedback(event.target.value)}
          disabled={running || busy}
        />
      </div>
      <footer className="plan-review__foot">
        <button
          type="button"
          className="button button--ghost button--small"
          onClick={() => void keepPlanning()}
          disabled={running || busy}
        >
          继续规划
        </button>
        <button
          type="button"
          className="button button--primary button--small"
          onClick={() => void approve()}
          disabled={running || busy}
        >
          <IconCheck size={13} />
          批准并执行
        </button>
      </footer>
    </section>
  );
}
