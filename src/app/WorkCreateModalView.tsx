import type { KeyboardEvent, Ref } from 'react';
import {
  WORK_DESCRIPTION_MAX_CHARS,
  WORK_TAG_MAX_CHARS,
  WORK_TAGS_MAX_COUNT,
  WORK_TITLE_MAX_CHARS,
} from '../core/work-info.js';
import { IconClose } from './icons.js';

export interface WorkCreateModalViewProps {
  title: string;
  description: string;
  tags: readonly string[];
  tagInput: string;
  tagNotice: string | null;
  error: string | null;
  submitting: boolean;
  /** 生成中：可以继续编辑或取消，但不能提交新建。 */
  locked: boolean;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onTagInputChange: (value: string) => void;
  onTagInputKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onAddTag: () => void;
  onRemoveTag: (tag: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
  dialogRef?: Ref<HTMLDivElement>;
}

/** 新建作品弹窗的纯展示实现，供有状态弹层与静态渲染测试共用。 */
export function WorkCreateModalView({
  title,
  description,
  tags,
  tagInput,
  tagNotice,
  error,
  submitting,
  locked,
  onTitleChange,
  onDescriptionChange,
  onTagInputChange,
  onTagInputKeyDown,
  onAddTag,
  onRemoveTag,
  onCancel,
  onSubmit,
  dialogRef,
}: WorkCreateModalViewProps) {
  const submitDisabled = submitting || locked || title.trim() === '';
  const titleChars = Array.from(title).length;
  const descriptionChars = Array.from(description).length;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="modal work-create-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="work-create-title"
    >
      <div className="modal__header work-create-modal__header">
        <div>
          <div className="modal__eyebrow">NEW WORK</div>
          <h2 id="work-create-title">新建作品</h2>
        </div>
        <button
          type="button"
          className="icon-button icon-button--light"
          aria-label="关闭新建作品弹窗"
          onClick={onCancel}
          disabled={submitting}
        >
          <IconClose size={17} />
        </button>
      </div>

      <form
        className="work-create-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (submitDisabled) return;
          onSubmit();
        }}
      >
        <div className="modal__body work-create-modal__body">
          <label className="field work-create-field">
            <span className="work-create-field__head">
              <span className="field__label">
                作品名 <span className="work-create-field__required">必填</span>
              </span>
              <span className="work-create-field__count">
                {`${titleChars} / ${WORK_TITLE_MAX_CHARS}`}
              </span>
            </span>
            <input
              name="workTitle"
              value={title}
              maxLength={WORK_TITLE_MAX_CHARS}
              required
              placeholder="例如：杂役剑式"
              aria-label="作品名"
              data-modal-autofocus
              autoComplete="off"
              disabled={submitting}
              onChange={(event) => onTitleChange(event.target.value)}
            />
          </label>

          <label className="field work-create-field">
            <span className="work-create-field__head">
              <span className="field__label">简介（可选）</span>
              <span className="work-create-field__count">
                {`${descriptionChars} / ${WORK_DESCRIPTION_MAX_CHARS}`}
              </span>
            </span>
            <textarea
              name="workDescription"
              value={description}
              rows={3}
              maxLength={WORK_DESCRIPTION_MAX_CHARS}
              placeholder="一两句话记下这部作品讲什么"
              aria-label="简介"
              disabled={submitting}
              onChange={(event) => onDescriptionChange(event.target.value)}
            />
          </label>

          <div className="field work-create-field">
            <span className="work-create-field__head">
              <span className="field__label">标签（可选）</span>
              <span className="work-create-field__count">
                {`${tags.length} / ${WORK_TAGS_MAX_COUNT}`}
              </span>
            </span>
            {tags.length > 0 && (
              <ul className="work-create-tags" aria-label="已添加的标签">
                {tags.map((tag) => (
                  <li className="work-create-tag" key={tag}>
                    <span className="work-create-tag__label">{tag}</span>
                    <button
                      type="button"
                      className="work-create-tag__remove"
                      aria-label={`移除标签 ${tag}`}
                      title={`移除标签 ${tag}`}
                      disabled={submitting}
                      onClick={() => onRemoveTag(tag)}
                    >
                      <IconClose size={11} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="work-create-tag-add">
              <input
                name="workTag"
                value={tagInput}
                placeholder="输入标签后回车，或用逗号、顿号分隔"
                aria-label="添加标签"
                autoComplete="off"
                disabled={submitting}
                onChange={(event) => onTagInputChange(event.target.value)}
                onKeyDown={onTagInputKeyDown}
              />
              <button
                type="button"
                className="button button--ghost button--small"
                disabled={submitting || tagInput.trim() === ''}
                onClick={onAddTag}
              >
                添加
              </button>
            </div>
            {tagNotice !== null && (
              <p className="work-create-notice" role="status">
                {tagNotice}
              </p>
            )}
            <p className="field__hint">
              最多 {WORK_TAGS_MAX_COUNT} 个标签，每个最多 {WORK_TAG_MAX_CHARS} 字；重复标签不会重复添加。
            </p>
          </div>

          {locked && (
            <p className="work-create-locked" role="status">
              正在生成：本轮结束后才能新建并绑定作品。
            </p>
          )}
          {error !== null && (
            <p className="work-create-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="modal__footer work-create-modal__footer">
          <button
            type="button"
            className="button button--ghost button--small"
            onClick={onCancel}
            disabled={submitting}
          >
            取消
          </button>
          <button
            type="submit"
            className="button button--primary button--small"
            disabled={submitDisabled}
          >
            {submitting ? '正在新建…' : '新建并绑定'}
          </button>
        </div>
      </form>
    </div>
  );
}
