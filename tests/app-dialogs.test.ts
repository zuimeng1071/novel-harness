import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DialogCard, ToastNotice } from '../src/app/dialogs.js';
import { createDialogController, type DialogView } from '../src/app/dialog-service.js';
import {
  newDocumentPromptRequest,
  renameSessionPromptRequest,
  SESSION_TITLE_MAX_CHARS,
} from '../src/app/input-dialog-requests.js';

describe('dialog controller', () => {
  it('resolves confirm with the author decision and exposes the current request', async () => {
    const controller = createDialogController();
    let notified = 0;
    const unsubscribe = controller.subscribe(() => {
      notified += 1;
    });
    const accepted = controller.confirm({ title: '删除？', tone: 'danger' });
    const current = controller.getSnapshot().current;
    expect(current?.kind).toBe('confirm');
    expect(current?.title).toBe('删除？');
    expect(notified).toBe(1);
    controller.accept();
    await expect(accepted).resolves.toBe(true);
    expect(controller.getSnapshot().current).toBeNull();

    const cancelled = controller.confirm({ title: '放弃？' });
    controller.cancel();
    await expect(cancelled).resolves.toBe(false);
    unsubscribe();
    expect(notified).toBeGreaterThanOrEqual(3);
  });

  it('resolves prompts with the submitted value, an empty default or null on cancel', async () => {
    const controller = createDialogController();
    const first = controller.prompt({ title: '重命名会话', initialValue: '旧标题' });
    expect(controller.getSnapshot().current?.kind).toBe('prompt');
    controller.accept(' 新标题 ');
    await expect(first).resolves.toBe(' 新标题 ');

    const second = controller.prompt({ title: '新文档' });
    controller.accept();
    await expect(second).resolves.toBe('');

    const third = controller.prompt({ title: '新文档' });
    controller.cancel();
    await expect(third).resolves.toBeNull();
  });

  it('resolves alerts on both accept and cancel, and presents queued dialogs in order', async () => {
    const controller = createDialogController();
    const alert = controller.alert({ title: '无法新建文档', message: '路径无效' });
    const confirm = controller.confirm({ title: '继续？' });
    const prompt = controller.prompt({ title: '最后一步' });

    expect(controller.getSnapshot().current?.kind).toBe('alert');
    controller.cancel();
    await expect(alert).resolves.toBeUndefined();

    expect(controller.getSnapshot().current?.kind).toBe('confirm');
    controller.accept();
    await expect(confirm).resolves.toBe(true);

    expect(controller.getSnapshot().current?.kind).toBe('prompt');
    controller.accept('完成');
    await expect(prompt).resolves.toBe('完成');
    expect(controller.getSnapshot().current).toBeNull();
  });

  it('ignores settling when no dialog is pending', () => {
    const controller = createDialogController();
    expect(() => controller.accept()).not.toThrow();
    expect(() => controller.cancel()).not.toThrow();
    expect(controller.getSnapshot().current).toBeNull();
  });

  it('shows a toast, replaces it on re-notify, and clears it after the default duration', () => {
    vi.useFakeTimers();
    try {
      const controller = createDialogController();
      let notified = 0;
      const unsubscribe = controller.subscribe(() => {
        notified += 1;
      });

      controller.toast('设置已保存');
      const firstId = controller.getSnapshot().toast?.id;
      expect(controller.getSnapshot().toast?.message).toBe('设置已保存');
      expect(controller.getSnapshot().current).toBeNull();
      expect(notified).toBe(1);
      vi.advanceTimersByTime(2599);
      expect(controller.getSnapshot().toast).not.toBeNull();
      vi.advanceTimersByTime(1);
      expect(controller.getSnapshot().toast).toBeNull();

      controller.toast('第一条');
      vi.advanceTimersByTime(2000);
      controller.toast('第二条');
      expect(controller.getSnapshot().toast?.id).toBeGreaterThan(firstId!);
      vi.advanceTimersByTime(2599);
      expect(controller.getSnapshot().toast?.message).toBe('第二条');
      vi.advanceTimersByTime(1);
      expect(controller.getSnapshot().toast).toBeNull();

      vi.advanceTimersByTime(5000);
      expect(controller.getSnapshot().toast).toBeNull();
      unsubscribe();
      expect(notified).toBe(5);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('input dialog request builders', () => {
  it('prefills the rename prompt and validates trimmed non-empty bounded titles', () => {
    const request = renameSessionPromptRequest('旧标题');
    expect(request).toMatchObject({
      title: '重命名会话',
      label: '会话标题',
      initialValue: '旧标题',
      confirmLabel: '保存',
      maxLength: SESSION_TITLE_MAX_CHARS,
    });
    expect(request.validate?.('')).toBe('会话标题不能为空');
    expect(request.validate?.('   ')).toBe('会话标题不能为空');
    expect(request.validate?.('新标题')).toBeNull();
    expect(request.validate?.('长'.repeat(SESSION_TITLE_MAX_CHARS))).toBeNull();
    expect(request.validate?.('长'.repeat(SESSION_TITLE_MAX_CHARS + 1))).toContain('不能超过');
  });

  it('builds the new document prompt with inline workspace path validation', () => {
    const request = newDocumentPromptRequest();
    expect(request.title).toBe('新建文档');
    expect(request.label).toBe('文档路径');
    expect(request.confirmLabel).toBe('创建');
    expect(request.validate?.('bible/requirements.md')).toBeNull();
    expect(request.validate?.('../escape.md')).not.toBeNull();
    expect(request.validate?.('')).not.toBeNull();
  });
});

function renderCard(request: DialogView): string {
  return renderToStaticMarkup(
    createElement(DialogCard, {
      request,
      onAccept: () => undefined,
      onCancel: () => undefined,
    }),
  );
}

function buttonMarkup(html: string, label: string): string {
  const match = html.match(new RegExp(`<button[^>]*>${label}</button>`));
  return match?.[0] ?? '';
}

describe('DialogCard markup', () => {
  it('renders a danger confirm with details and gives the safe action default focus', () => {
    const html = renderCard({
      kind: 'confirm',
      requestId: 1,
      title: '删除会话「旧稿」？',
      message: '聊天记录会被永久删除。',
      details: ['此操作不能撤销。'],
      confirmLabel: '删除会话',
      tone: 'danger',
    });
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('删除会话「旧稿」？');
    expect(html).toContain('聊天记录会被永久删除。');
    expect(html).toContain('<li>此操作不能撤销。</li>');
    expect(buttonMarkup(html, '取消')).toContain('data-modal-autofocus');
    expect(buttonMarkup(html, '删除会话')).not.toContain('data-modal-autofocus');
    expect(buttonMarkup(html, '删除会话')).toContain('button--danger');
  });

  it('renders a non-danger confirm with default focus on the confirm button', () => {
    const html = renderCard({ kind: 'confirm', requestId: 2, title: '继续？' });
    expect(buttonMarkup(html, '确定')).toContain('data-modal-autofocus');
    expect(buttonMarkup(html, '取消')).not.toContain('data-modal-autofocus');
    expect(html).not.toContain('button--danger');
  });

  it('renders a prompt with an editable input, placeholder, max length and prefilled value', () => {
    const html = renderCard({
      kind: 'prompt',
      requestId: 3,
      title: '重命名会话',
      label: '会话标题',
      initialValue: '旧标题',
      placeholder: '输入标题',
      maxLength: 120,
      confirmLabel: '保存',
      validate: () => null,
    });
    expect(html).toContain('role="dialog"');
    expect(html).toContain('name="dialogInput"');
    expect(html).toContain('value="旧标题"');
    expect(html).toContain('placeholder="输入标题"');
    expect(html.toLowerCase()).toContain('maxlength="120"');
    expect(html).toContain('会话标题');
    expect(html).toContain('data-modal-autofocus');
    expect(html).toContain('保存');
    expect(html).not.toContain('role="alertdialog"');
  });

  it('renders an alert with only a confirm button', () => {
    const html = renderCard({
      kind: 'alert',
      requestId: 4,
      title: '无法新建文档',
      message: '路径无效',
    });
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('路径无效');
    expect(html).toContain('知道了');
    expect(html).not.toContain('button--ghost');
    expect(buttonMarkup(html, '知道了')).toContain('data-modal-autofocus');
  });
});

describe('ToastNotice markup', () => {
  it('announces the save feedback as a polite status message', () => {
    const html = renderToStaticMarkup(
      createElement(ToastNotice, { toast: { id: 1, message: '设置已保存' } }),
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain('设置已保存');
    expect(html).toContain('aria-hidden="true"');
  });
});
