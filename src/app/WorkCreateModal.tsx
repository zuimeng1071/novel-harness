import { useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { WorkCreateInput } from '../core/work-info.js';
import { BACK_PRIORITY_MENU, useBackLayer } from './back-navigation.js';
import { useModalFocus } from './modal-focus.js';
import {
  cleanRejectedWorkTagInput,
  formatWorkTagNotice,
  hasWorkTagSeparator,
  mergeWorkTags,
  removeWorkTag,
  splitWorkTags,
  validateWorkCreateForm,
} from './work-create.js';
import { WorkCreateModalView } from './WorkCreateModalView.js';

export interface WorkCreateModalProps {
  /** 正在生成时禁用提交，但保留编辑与取消。 */
  locked: boolean;
  onCancel: () => void;
  /** 成功时 resolve；抛错或 reject 时弹窗保留输入并显示错误。 */
  onCreate: (input: WorkCreateInput) => void | Promise<void>;
}

function readableError(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message.trim();
  const text = String(error).trim();
  return text === '' ? '请稍后重试。' : text;
}

/** 新建作品弹窗：管理表单与标签输入，提交成功由父组件关闭弹窗与下拉。 */
export function WorkCreateModal({ locked, onCancel, onCreate }: WorkCreateModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [tagNotice, setTagNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const requestClose = (): void => {
    if (submitting) return;
    onCancel();
  };
  useBackLayer(true, requestClose, BACK_PRIORITY_MENU);
  useModalFocus({ open: true, dialogRef, onClose: requestClose });

  /** 把一段标签文本并入已添加标签；有标签被拒绝时返回 false 并保留输入。 */
  function commitTagCandidates(raw: string): boolean {
    const candidates = splitWorkTags(raw);
    if (candidates.length === 0) {
      setTagInput('');
      return true;
    }
    const result = mergeWorkTags(tags, candidates);
    setTags(result.tags);
    setTagNotice(formatWorkTagNotice(result));
    const blocked = result.overlong.length > 0 || result.overflow.length > 0;
    if (!blocked) {
      setTagInput('');
    }
    return !blocked;
  }

  function handleTagInputChange(value: string): void {
    setError(null);
    if (!hasWorkTagSeparator(value)) {
      setTagInput(value);
      setTagNotice(null);
      return;
    }
    const accepted = commitTagCandidates(value);
    if (!accepted) {
      setTagInput(cleanRejectedWorkTagInput(value));
    }
  }

  function addPendingTag(): void {
    setError(null);
    commitTagCandidates(tagInput);
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Enter') return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    addPendingTag();
  }

  function handleRemoveTag(tag: string): void {
    setTags(removeWorkTag(tags, tag));
    setTagNotice(null);
    setError(null);
  }

  async function submit(): Promise<void> {
    if (submitting || locked) return;
    setError(null);
    let nextTags = tags;
    if (tagInput.trim() !== '') {
      const result = mergeWorkTags(tags, splitWorkTags(tagInput));
      nextTags = result.tags;
      setTags(result.tags);
      const notice = formatWorkTagNotice(result);
      setTagNotice(notice);
      if (result.overlong.length > 0 || result.overflow.length > 0) {
        setError(notice ?? '标签未加入，请修改后再提交。');
        return;
      }
      setTagInput('');
    }
    const checked = validateWorkCreateForm({ title, description, tags: nextTags });
    if (!checked.ok) {
      setError(checked.message);
      return;
    }
    setSubmitting(true);
    try {
      await onCreate(checked.value);
    } catch (caught) {
      setError(`新建失败：${readableError(caught)}`);
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div
      className="modal-backdrop work-create-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <WorkCreateModalView
        dialogRef={dialogRef}
        title={title}
        description={description}
        tags={tags}
        tagInput={tagInput}
        tagNotice={tagNotice}
        error={error}
        submitting={submitting}
        locked={locked}
        onTitleChange={(value) => {
          setTitle(value);
          setError(null);
        }}
        onDescriptionChange={(value) => {
          setDescription(value);
          setError(null);
        }}
        onTagInputChange={handleTagInputChange}
        onTagInputKeyDown={handleTagKeyDown}
        onAddTag={addPendingTag}
        onRemoveTag={handleRemoveTag}
        onCancel={requestClose}
        onSubmit={() => void submit()}
      />
    </div>,
    document.body,
  );
}
