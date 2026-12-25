import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  appDialogs,
  type DialogController,
  type DialogView,
  type ToastView,
} from './dialog-service.js';
import { BACK_PRIORITY_DIALOG, useBackLayer } from './back-navigation.js';
import { useModalFocus } from './modal-focus.js';
import { IconAlert, IconCheck } from './icons.js';
import './dialogs.css';

export interface DialogCardProps {
  request: DialogView;
  onAccept: (value?: string) => void;
  onCancel: () => void;
}

interface DialogHeadingProps {
  request: DialogView;
  danger: boolean;
  titleId: string;
}

function DialogHeading({ request, danger, titleId }: DialogHeadingProps) {
  return (
    <div className="modal__header dialog-modal__header">
      {danger && (
        <span className="dialog-modal__mark" aria-hidden="true">
          <IconAlert size={17} />
        </span>
      )}
      <h2 id={titleId} className="dialog-modal__title">
        {request.title}
      </h2>
    </div>
  );
}

interface DialogBodyProps {
  request: DialogView;
  inputValue: string;
  error: string | null;
  inputRef: RefObject<HTMLInputElement | null>;
  messageId: string;
  errorId: string;
  onInputChange: (value: string) => void;
}

function DialogBody({
  request,
  inputValue,
  error,
  inputRef,
  messageId,
  errorId,
  onInputChange,
}: DialogBodyProps) {
  const isPrompt = request.kind === 'prompt';
  return (
    <div className="modal__body dialog-modal__body">
      {request.message !== undefined && (
        <p id={messageId} className="dialog-modal__message">
          {request.message}
        </p>
      )}
      {request.kind === 'confirm' && request.details !== undefined && request.details.length > 0 && (
        <ul className="dialog-modal__details">
          {request.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
      {isPrompt && (
        <label className="field dialog-modal__field">
          {request.label !== undefined && <span className="field__label">{request.label}</span>}
          <input
            ref={inputRef}
            name="dialogInput"
            type="text"
            value={inputValue}
            placeholder={request.placeholder}
            maxLength={request.maxLength}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : errorId}
            data-modal-autofocus=""
            onChange={(event) => onInputChange(event.target.value)}
          />
        </label>
      )}
      {error !== null && (
        <p id={errorId} className="dialog-modal__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface DialogFooterProps {
  request: DialogView;
  danger: boolean;
  cancelIsDefault: boolean;
  confirmIsDefault: boolean;
  onCancel: () => void;
}

function DialogFooter({ request, danger, cancelIsDefault, confirmIsDefault, onCancel }: DialogFooterProps) {
  const confirmLabel = request.confirmLabel ?? (request.kind === 'alert' ? '知道了' : '确定');
  const cancelLabel = request.kind === 'alert' ? '取消' : (request.cancelLabel ?? '取消');
  return (
    <div className="modal__footer dialog-modal__footer">
      {request.kind !== 'alert' && (
        <button
          type="button"
          className="button button--ghost"
          onClick={onCancel}
          {...(cancelIsDefault ? { 'data-modal-autofocus': '' } : {})}
        >
          {cancelLabel}
        </button>
      )}
      <button
        type="submit"
        className={`button ${danger ? 'button--danger' : 'button--primary'}`}
        {...(confirmIsDefault ? { 'data-modal-autofocus': '' } : {})}
      >
        {confirmLabel}
      </button>
    </div>
  );
}

/** 纯展示的弹窗卡片（不创建 portal）：确认 / 输入 / 提示三种形态共用同一外壳。 */
export function DialogCard({ request, onAccept, onCancel }: DialogCardProps) {
  const [inputValue, setInputValue] = useState(request.kind === 'prompt' ? (request.initialValue ?? '') : '');
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const titleId = useId();
  const messageId = useId();
  const errorId = useId();
  const formId = useId();
  const isPrompt = request.kind === 'prompt';
  const danger = request.kind !== 'prompt' && request.tone === 'danger';
  // 危险操作默认落在「取消」，避免回车或误触直接执行破坏性动作。
  const cancelIsDefault = request.kind === 'confirm' && danger;
  const confirmIsDefault = !isPrompt && !cancelIsDefault;

  useModalFocus({ open: true, dialogRef, onClose: onCancel });
  useBackLayer(true, onCancel, BACK_PRIORITY_DIALOG);
  useEffect(() => {
    if (!isPrompt || inputRef.current === null) return;
    inputRef.current.focus({ preventScroll: true });
    inputRef.current.select();
  }, [isPrompt]);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!isPrompt) {
      onAccept();
      return;
    }
    const validationError = request.validate?.(inputValue) ?? null;
    if (validationError !== null) {
      setError(validationError);
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    onAccept(inputValue);
  }

  return (
    <div
      className="modal-backdrop dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`modal dialog-modal${danger ? ' dialog-modal--danger' : ''}`}
        role={isPrompt ? 'dialog' : 'alertdialog'}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={request.message === undefined ? undefined : messageId}
      >
        <DialogHeading request={request} danger={danger} titleId={titleId} />
        <form id={formId} className="dialog-modal__form" onSubmit={submit} noValidate>
          <DialogBody
            request={request}
            inputValue={inputValue}
            error={error}
            inputRef={inputRef}
            messageId={messageId}
            errorId={errorId}
            onInputChange={(value) => {
              setInputValue(value);
              setError(null);
            }}
          />
          <DialogFooter
            request={request}
            danger={danger}
            cancelIsDefault={cancelIsDefault}
            confirmIsDefault={confirmIsDefault}
            onCancel={onCancel}
          />
        </form>
      </div>
    </div>
  );
}

export interface DialogHostProps {
  controller?: DialogController;
}

/** 保存成功等短暂反馈；由 DialogHost 以 aria-live 状态节点渲染。 */
export function ToastNotice({ toast }: { toast: ToastView }) {
  return (
    <div className="app-toast" role="status" aria-live="polite" aria-atomic="true">
      <span className="app-toast__icon" aria-hidden="true">
        <IconCheck size={15} />
      </span>
      <span>{toast.message}</span>
    </div>
  );
}

/** 应用顶层弹层宿主：订阅全局控制器，把当前弹窗与 Toast 通过 portal 渲染到 body。 */
export function DialogHost({ controller = appDialogs }: DialogHostProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const request = snapshot.current;
  const toast = snapshot.toast;
  if (typeof document === 'undefined' || (request === null && toast === null)) return null;
  return (
    <>
      {request !== null && createPortal(
        <DialogCard
          key={request.requestId}
          request={request}
          onAccept={(value) => controller.accept(value)}
          onCancel={() => controller.cancel()}
        />,
        document.body,
      )}
      {toast !== null && createPortal(
        <ToastNotice key={toast.id} toast={toast} />,
        document.body,
      )}
    </>
  );
}
