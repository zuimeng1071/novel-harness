import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { SKILL_CONTENT_MAX_CHARS } from '../core/skills.js';
import { SESSION_MODES, SESSION_MODE_LABELS, type SessionMode } from '../core/session-mode.js';
import {
  resolutionsForConflict,
  resolutionLabel,
  type SkillImportReviewItem,
} from './skill-import-plan.js';
import { IconClose } from './icons.js';
import { InfoTip } from './InfoTip.js';
import { useModalFocus } from './modal-focus.js';
import { EnumSelect } from './Select.js';
import { SKILL_RESOURCE_MAX_LABEL, SKILL_ZIP_MAX_LABEL } from './skill-import-files.js';

export interface ReviewState {
  items: SkillImportReviewItem[];
  warnings: string[];
  legacyInput: boolean;
  modes: SessionMode[];
}

export interface SkillImportChooserProps {
  parsing: boolean;
  error: string | null;
  onClose: () => void;
  onPickFolder: () => void;
  onPickZip: () => void;
  onPickFile: () => void;
}

function ChooserGuide() {
  return (
    <div className="skill-import-guide">
      <p className="skill-modal__hint">
        标准 Skill（参考 DSH / Agent Skills）是一个目录，根目录放 <code>SKILL.md</code>，可附带文本资源：
      </p>
      <pre className="skill-import-structure">{[
        'my-skill/',
        '├── SKILL.md           # YAML frontmatter: name、description；正文 Markdown',
        '├── references/…       # 可选文本资料，模型按需读取',
        '├── scripts/…          # 可选文本脚本，只读参考、不执行',
        '└── assets/…           # 非文本/二进制文件会跳过并提示',
      ].join('\n')}</pre>
      <ul className="skill-import-limits">
        <li><code>SKILL.md</code> 正文最多 {SKILL_CONTENT_MAX_CHARS.toLocaleString()} 字；至少包含非空正文。</li>
        <li>单个 Skill 最多 50 个文本资源，单文件 ≤ {SKILL_RESOURCE_MAX_LABEL}，总计 ≤ 1 MB；ZIP 解压总量 ≤ {SKILL_ZIP_MAX_LABEL}。</li>
        <li>可一次导入多个 Skill 目录；重名在下一步弹窗里逐项选择跳过、覆盖更新（仅自定义）或另存为副本。</li>
        <li>也兼容旧的 Skill JSON、样段 JSON 与纯文本样段，导入后会提示“旧格式已兼容导入”。</li>
      </ul>
    </div>
  );
}

function ChooserChoices({
  onPickFolder,
  onPickZip,
  onPickFile,
}: Pick<SkillImportChooserProps, 'onPickFolder' | 'onPickZip' | 'onPickFile'>) {
  return (
    <div className="skill-import-choices">
      <button type="button" className="skill-import-choice" onClick={onPickFolder}>
        <strong>选择 Skill 文件夹</strong>
        <span>标准目录（含 SKILL.md 与可选 references/、scripts/）</span>
      </button>
      <button type="button" className="skill-import-choice" onClick={onPickZip}>
        <strong>选择 ZIP 压缩包</strong>
        <span>包含一个或多个标准 Skill 目录</span>
      </button>
      <button type="button" className="skill-import-choice" onClick={onPickFile}>
        <strong>选择 SKILL.md / 其他文件</strong>
        <span>单个 SKILL.md，或旧的 .json / .md / .txt 兼容格式</span>
      </button>
    </div>
  );
}

/** 导入第一步：说明标准结构并提供文件夹/ZIP/单文件入口。 */
export function SkillImportChooserDialog({
  parsing,
  error,
  onClose,
  onPickFolder,
  onPickZip,
  onPickFile,
}: SkillImportChooserProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const requestClose = (): void => {
    if (!parsing) onClose();
  };
  useModalFocus({ open: true, dialogRef, onClose: requestClose });
  return createPortal(
    <div
      className="modal-backdrop skill-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div ref={dialogRef} tabIndex={-1} className="modal skill-modal skill-modal--import" role="dialog" aria-modal="true" aria-labelledby="skill-import-title">
        <div className="modal__header skill-modal__header">
          <div>
            <div className="modal__eyebrow">IMPORT SKILLS</div>
            <h2 id="skill-import-title">导入 Skill</h2>
          </div>
          <button
            type="button"
            className="icon-button icon-button--light"
            aria-label="关闭导入弹窗"
            onClick={requestClose}
            disabled={parsing}
          >
            <IconClose size={17} />
          </button>
        </div>
        <div className="modal__body skill-modal__body">
          <ChooserGuide />
          {parsing ? (
            <div className="skill-import-status" role="status">
              <span className="spinner spinner--small" aria-hidden="true" />
              <span>正在解析文件…</span>
            </div>
          ) : (
            <ChooserChoices onPickFolder={onPickFolder} onPickZip={onPickZip} onPickFile={onPickFile} />
          )}
          {error !== null && <p className="skill-modal__error" role="alert">导入解析失败：{error}</p>}
        </div>
        <div className="modal__footer skill-modal__footer">
          <button type="button" className="button button--ghost button--small" onClick={requestClose} disabled={parsing}>
            取消
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ReviewItem({
  item,
  applying,
  onPatch,
}: {
  item: SkillImportReviewItem;
  applying: boolean;
  onPatch: (key: string, patch: Partial<SkillImportReviewItem>) => void;
}) {
  const options = resolutionsForConflict(item.conflict);
  const totalBytes = item.draft.resources.reduce((sum, resource) => sum + resource.bytes, 0);
  return (
    <li className={`skill-review-item${item.selected ? '' : ' skill-review-item--off'}`}>
      <label className="skill-review-item__check">
        <input
          type="checkbox"
          checked={item.selected}
          disabled={applying}
          aria-label={`导入 ${item.draft.title}`}
          onChange={(event) => onPatch(item.key, { selected: event.target.checked })}
        />
      </label>
      <div className="skill-review-item__main">
        <div className="skill-review-item__head">
          <strong>{item.draft.title}</strong>
          <code>/{item.draft.name}</code>
          {item.conflict !== null && (
            <span className="style-skill__badge style-skill__badge--builtin">
              重名 · {item.conflict.builtin ? '内置预设' : '已有 Skill'}
            </span>
          )}
        </div>
        <p className="skill-review-item__desc">{item.draft.description}</p>
        <div className="skill-review-item__meta">
          <span>正文 {Array.from(item.draft.content).length.toLocaleString()} 字</span>
          <span>资源 {item.draft.resources.length} 个{totalBytes > 0 ? `（${(totalBytes / 1024).toFixed(1)} KB）` : ''}</span>
          <span>默认{item.draft.enabled ? '启用' : '停用'}</span>
        </div>
        {item.draft.resources.length > 0 && (
          <div className="skill-review-item__resources">
            {item.draft.resources.map((resource) => (
              <span key={resource.path} className="skill-resource-chip">{resource.path}</span>
            ))}
          </div>
        )}
      </div>
      <div className="skill-review-item__resolution">
        <span className="field__label">重名处理</span>
        {item.conflict === null ? (
          <span className="skill-review-resolution-static">新建</span>
        ) : item.selected && !applying ? (
          <EnumSelect
            label={`${item.draft.title} 的重名处理`}
            value={item.resolution}
            options={options.map((resolution) => ({
              value: resolution,
              label: resolutionLabel(resolution, item.conflict),
            }))}
            onChange={(value) => onPatch(item.key, { resolution: value })}
            className="skill-review-resolution-select"
          />
        ) : (
          <span className="skill-review-resolution-static">{resolutionLabel(item.resolution, item.conflict)}</span>
        )}
      </div>
    </li>
  );
}

export interface SkillImportReviewProps {
  review: ReviewState;
  applying: boolean;
  error: string | null;
  onClose: () => void;
  onPatchItem: (key: string, patch: Partial<SkillImportReviewItem>) => void;
  onToggleMode: (mode: SessionMode) => void;
  onConfirm: () => void;
}

/** 导入第二步：勾选条目、统一选择适用模式、逐项处理重名并确认写入。 */
export function SkillImportReviewDialog({
  review,
  applying,
  error,
  onClose,
  onPatchItem,
  onToggleMode,
  onConfirm,
}: SkillImportReviewProps) {
  const selectedCount = review.items.filter((item) => item.selected).length;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const requestClose = (): void => {
    if (!applying) onClose();
  };
  useModalFocus({ open: true, dialogRef, onClose: requestClose });
  return createPortal(
    <div
      className="modal-backdrop skill-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div ref={dialogRef} tabIndex={-1} className="modal skill-modal skill-modal--review" role="dialog" aria-modal="true" aria-labelledby="skill-review-title">
        <div className="modal__header skill-modal__header">
          <div>
            <div className="modal__eyebrow">CONFIRM IMPORT</div>
            <h2 id="skill-review-title">确认导入 Skill</h2>
            <p className="skill-modal__sub">
              解析到 {review.items.length} 个可导入 Skill，已默认全选；请确认适用模式与重名处理。
            </p>
          </div>
          <button
            type="button"
            className="icon-button icon-button--light"
            aria-label="关闭导入确认弹窗"
            onClick={requestClose}
            disabled={applying}
          >
            <IconClose size={17} />
          </button>
        </div>
        <div className="modal__body skill-modal__body">
          {review.legacyInput && (
            <p className="skill-import-legacy" role="status">
              旧格式已兼容导入：识别到旧的私有 Skill JSON / 样段格式，建议后续改用标准 <code>SKILL.md</code> 目录。
            </p>
          )}
          {review.warnings.length > 0 && (
            <details className="skill-import-warnings">
              <summary>解析警告（{review.warnings.length} 条，已跳过或自动处理的文件）</summary>
              <ul>
                {review.warnings.map((warning, index) => (
                  <li key={`${index}-${warning}`}>{warning}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="skill-review-modes">
            <span className="field__label field__label-row">
              所选 Skill 的初始适用模式
              <InfoTip label="适用模式说明">
                统一应用到本次导入的 Skill；导入后仍可逐个在编辑弹窗里修改。通用会话（未选模式）可使用全部启用的 Skill。
              </InfoTip>
            </span>
            <div className="skill-mode-picker" role="group" aria-label="导入 Skill 的适用模式">
              {SESSION_MODES.map((mode) => {
                const active = review.modes.includes(mode);
                return (
                  <button
                    key={mode}
                    type="button"
                    className={`filter-chip${active ? ' filter-chip--active' : ''}`}
                    aria-pressed={active}
                    onClick={() => onToggleMode(mode)}
                    disabled={applying}
                  >
                    {SESSION_MODE_LABELS[mode]}
                  </button>
                );
              })}
            </div>
            {review.modes.length === 0 && (
              <span className="skill-editor__error" role="alert">至少选择一个适用模式</span>
            )}
          </div>
          <ul className="skill-review-list" aria-label="待导入 Skill 列表">
            {review.items.map((item) => (
              <ReviewItem key={item.key} item={item} applying={applying} onPatch={onPatchItem} />
            ))}
          </ul>
          {error !== null && <p className="skill-modal__error" role="alert">导入失败：{error}</p>}
        </div>
        <div className="modal__footer skill-modal__footer">
          <span className="skill-modal__footer-note">已选 {selectedCount} / {review.items.length}</span>
          <button type="button" className="button button--ghost button--small" onClick={onClose} disabled={applying}>
            取消
          </button>
          <button
            type="button"
            className="button button--primary button--small"
            disabled={applying || selectedCount === 0 || review.modes.length === 0}
            onClick={onConfirm}
          >
            {applying ? '导入中…' : `导入所选（${selectedCount}）`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
