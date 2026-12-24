/**
 * 应用级弹窗控制器：把确认 / 输入 / 提示请求排队，交给顶层弹窗宿主渲染。
 * 不依赖 React 与 window，组件、非组件逻辑和单元测试都可直接使用。
 */

export type DialogTone = 'default' | 'danger';

export interface ConfirmDialogOptions {
  title: string;
  message?: string;
  /** 需要逐条强调的影响范围；没有则不显示列表。 */
  details?: readonly string[];
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: DialogTone;
}

export interface PromptDialogOptions {
  title: string;
  message?: string;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  maxLength?: number;
  confirmLabel?: string;
  cancelLabel?: string;
  /** 返回错误文案则留在弹窗内展示；返回 null 表示通过。 */
  validate?: (value: string) => string | null;
}

export interface AlertDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  tone?: DialogTone;
}

interface DialogMeta {
  requestId: number;
}

export type ConfirmDialogView = ConfirmDialogOptions & DialogMeta & { kind: 'confirm' };
export type PromptDialogView = PromptDialogOptions & DialogMeta & { kind: 'prompt' };
export type AlertDialogView = AlertDialogOptions & DialogMeta & { kind: 'alert' };
export type DialogView = ConfirmDialogView | PromptDialogView | AlertDialogView;

export interface DialogSnapshot {
  current: DialogView | null;
}

export interface DialogController {
  confirm(options: ConfirmDialogOptions): Promise<boolean>;
  prompt(options: PromptDialogOptions): Promise<string | null>;
  alert(options: AlertDialogOptions): Promise<void>;
  /** 确认 / 提示：接受；输入：接受当前输入值（缺省为空串）。 */
  accept(value?: string): void;
  /** 确认 / 输入取消；提示类视为关闭。 */
  cancel(): void;
  getSnapshot(): DialogSnapshot;
  subscribe(listener: () => void): () => void;
}

type QueuedDialog =
  | { kind: 'confirm'; view: ConfirmDialogView; resolve: (value: boolean) => void }
  | { kind: 'prompt'; view: PromptDialogView; resolve: (value: string | null) => void }
  | { kind: 'alert'; view: AlertDialogView; resolve: () => void };

/** 创建独立的弹窗控制器；生产用全局实例，测试可各自新建互不影响。 */
export function createDialogController(): DialogController {
  const queue: QueuedDialog[] = [];
  const listeners = new Set<() => void>();
  let nextRequestId = 1;
  let snapshot: DialogSnapshot = { current: null };

  function publish(): void {
    const current = queue[0]?.view ?? null;
    if (current === snapshot.current) return;
    snapshot = { current };
    for (const listener of listeners) listener();
  }

  function enqueue<T extends QueuedDialog>(item: T): void {
    queue.push(item);
    publish();
  }

  function settle(accepted: boolean, value?: string): void {
    const head = queue.shift();
    if (head === undefined) return;
    if (head.kind === 'confirm') head.resolve(accepted);
    else if (head.kind === 'prompt') head.resolve(accepted ? (value ?? '') : null);
    else head.resolve();
    publish();
  }

  return {
    confirm(options) {
      return new Promise<boolean>((resolve) => {
        enqueue({
          kind: 'confirm',
          view: { ...options, kind: 'confirm', requestId: nextRequestId++ },
          resolve,
        });
      });
    },
    prompt(options) {
      return new Promise<string | null>((resolve) => {
        enqueue({
          kind: 'prompt',
          view: { ...options, kind: 'prompt', requestId: nextRequestId++ },
          resolve,
        });
      });
    },
    alert(options) {
      return new Promise<void>((resolve) => {
        enqueue({
          kind: 'alert',
          view: { ...options, kind: 'alert', requestId: nextRequestId++ },
          resolve,
        });
      });
    },
    accept(value) {
      settle(true, value);
    },
    cancel() {
      settle(false);
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** 全局弹窗入口：App 渲染一个 DialogHost，业务代码直接 await 这里的方法。 */
export const appDialogs: DialogController = createDialogController();
