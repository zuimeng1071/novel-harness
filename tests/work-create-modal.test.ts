import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  WORK_DESCRIPTION_MAX_CHARS,
  WORK_TAG_MAX_CHARS,
  WORK_TAGS_MAX_COUNT,
  WORK_TITLE_MAX_CHARS,
} from '../src/core/work-info.js';
import {
  formatWorkTagNotice,
  mergeWorkTags,
  removeWorkTag,
  splitWorkTags,
  validateWorkCreateForm,
} from '../src/app/work-create.js';
import {
  WorkCreateModalView,
  type WorkCreateModalViewProps,
} from '../src/app/WorkCreateModalView.js';

const noop = (): void => undefined;

function viewProps(overrides: Partial<WorkCreateModalViewProps> = {}): WorkCreateModalViewProps {
  return {
    title: '',
    description: '',
    tags: [],
    tagInput: '',
    tagNotice: null,
    error: null,
    submitting: false,
    locked: false,
    onTitleChange: noop,
    onDescriptionChange: noop,
    onTagInputChange: noop,
    onTagInputKeyDown: noop,
    onAddTag: noop,
    onRemoveTag: noop,
    onCancel: noop,
    onSubmit: noop,
    ...overrides,
  };
}

function renderView(overrides: Partial<WorkCreateModalViewProps> = {}): string {
  return renderToStaticMarkup(createElement(WorkCreateModalView, viewProps(overrides)));
}

function buttonFor(html: string, label: string): string {
  return html.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0] ?? '';
}

describe('work tag input parsing', () => {
  it('splits on common separators, trims entries and drops empty pieces', () => {
    expect(splitWorkTags('仙侠, 悬疑，奇幻、武侠;科幻；末日\n  赛博 ,, ')).toEqual([
      '仙侠',
      '悬疑',
      '奇幻',
      '武侠',
      '科幻',
      '末日',
      '赛博',
    ]);
    expect(splitWorkTags('   ')).toEqual([]);
    expect(splitWorkTags('单个标签')).toEqual(['单个标签']);
  });

  it('adds tags while ignoring case-insensitive duplicates and keeping first spelling', () => {
    const result = mergeWorkTags(['仙侠'], ['仙侠', 'XianXia', 'xianxia', '  ', '悬疑']);
    expect(result.tags).toEqual(['仙侠', 'XianXia', '悬疑']);
    expect(result.duplicates).toEqual(['仙侠', 'xianxia']);
    expect(result.overlong).toEqual([]);
    expect(result.overflow).toEqual([]);
  });

  it('rejects overlong tags and entries beyond the tag count limit with feedback', () => {
    const acceptedMax = '标'.repeat(WORK_TAG_MAX_CHARS);
    const overlong = '标'.repeat(WORK_TAG_MAX_CHARS + 1);
    const tooLong = mergeWorkTags(['仙侠'], [acceptedMax, overlong, '悬疑']);
    expect(tooLong.tags).toEqual(['仙侠', acceptedMax, '悬疑']);
    expect(tooLong.overlong).toEqual([overlong]);
    expect(formatWorkTagNotice(tooLong)).toContain(`最多 ${WORK_TAG_MAX_CHARS} 字`);

    const nine = Array.from({ length: WORK_TAGS_MAX_COUNT - 1 }, (_, index) => `标签${index}`);
    const overflowed = mergeWorkTags(nine, ['第十个', '第十一个', '第十二个']);
    expect(overflowed.tags).toHaveLength(WORK_TAGS_MAX_COUNT);
    expect(overflowed.tags.at(-1)).toBe('第十个');
    expect(overflowed.overflow).toEqual(['第十一个', '第十二个']);
    expect(formatWorkTagNotice(overflowed)).toContain(`最多添加 ${WORK_TAGS_MAX_COUNT} 个标签`);
  });

  it('formats duplicate feedback and returns null when nothing was rejected', () => {
    const duplicate = mergeWorkTags(['仙侠'], ['仙侠']);
    expect(formatWorkTagNotice(duplicate)).toContain('重复');
    expect(formatWorkTagNotice(mergeWorkTags([], ['仙侠']))).toBeNull();
  });

  it('removes a tag without touching the others', () => {
    expect(removeWorkTag(['仙侠', '悬疑', 'XianXia'], '悬疑')).toEqual(['仙侠', 'XianXia']);
    expect(removeWorkTag(['仙侠'], '不存在')).toEqual(['仙侠']);
  });
});

describe('work create form validation', () => {
  it('requires a non-blank title within the title limit', () => {
    expect(validateWorkCreateForm({ title: '   ', description: '', tags: [] })).toMatchObject({
      ok: false,
      message: '请填写作品名。',
    });
    const maxTitle = '书'.repeat(WORK_TITLE_MAX_CHARS);
    const accepted = validateWorkCreateForm({ title: ` ${maxTitle} `, description: '', tags: [] });
    expect(accepted).toMatchObject({ ok: true });
    if (accepted.ok) expect(accepted.value.title).toBe(maxTitle);
    expect(
      validateWorkCreateForm({ title: '书'.repeat(WORK_TITLE_MAX_CHARS + 1), description: '', tags: [] }),
    ).toMatchObject({ ok: false });
  });

  it('trims an optional description and enforces its limit', () => {
    const accepted = validateWorkCreateForm({
      title: '长夜行',
      description: `  ${'简'.repeat(WORK_DESCRIPTION_MAX_CHARS)}  `,
      tags: [],
    });
    expect(accepted).toMatchObject({ ok: true });
    if (accepted.ok) {
      expect(accepted.value.description).toBe('简'.repeat(WORK_DESCRIPTION_MAX_CHARS));
    }
    expect(
      validateWorkCreateForm({
        title: '长夜行',
        description: '简'.repeat(WORK_DESCRIPTION_MAX_CHARS + 1),
        tags: [],
      }),
    ).toMatchObject({ ok: false });
  });

  it('validates tag count and per-tag length and returns trimmed values', () => {
    expect(
      validateWorkCreateForm({
        title: '长夜行',
        description: '  守夜人  ',
        tags: [' 仙侠 ', '悬疑', '仙侠'],
      }),
    ).toEqual({
      ok: true,
      value: { title: '长夜行', description: '守夜人', tags: ['仙侠', '悬疑'] },
    });
    expect(
      validateWorkCreateForm({
        title: '长夜行',
        description: '',
        tags: ['标'.repeat(WORK_TAG_MAX_CHARS + 1)],
      }),
    ).toMatchObject({ ok: false });
    const many = Array.from({ length: WORK_TAGS_MAX_COUNT + 1 }, (_, index) => `标签${index}`);
    expect(validateWorkCreateForm({ title: '长夜行', description: '', tags: many })).toMatchObject({
      ok: false,
    });
  });
});

describe('new work modal static render', () => {
  it('renders title, optional description and tag fields with a disabled empty submit', () => {
    const html = renderView();
    expect(html).toContain('新建作品');
    expect(html).toContain('aria-labelledby="work-create-title"');
    expect(html).toContain('作品名');
    expect(html).toContain('简介（可选）');
    expect(html).toContain('标签（可选）');
    expect(html).toContain('name="workTitle"');
    expect(html).toMatch(new RegExp(`maxlength="${WORK_TITLE_MAX_CHARS}"`, 'i'));
    expect(html).toContain('name="workDescription"');
    expect(html).toMatch(new RegExp(`maxlength="${WORK_DESCRIPTION_MAX_CHARS}"`, 'i'));
    expect(html).toContain('name="workTag"');
    expect(html).toContain('添加');
    expect(html).toContain('取消');
    expect(buttonFor(html, '新建并绑定')).not.toBe('');
    expect(buttonFor(html, '新建并绑定')).toContain('disabled');
    expect(buttonFor(html, '取消')).not.toContain('disabled');
    expect(html).not.toContain('aria-label="移除标签');
  });

  it('enables submit once a title is present and renders compact tag chips', () => {
    const html = renderView({
      title: '长夜行',
      description: '一个守夜人的故事',
      tags: ['仙侠', '悬疑'],
    });
    const submit = buttonFor(html, '新建并绑定');
    expect(submit).not.toBe('');
    expect(submit).not.toContain('disabled');
    expect(html).toContain('aria-label="移除标签 仙侠"');
    expect(html).toContain('aria-label="移除标签 悬疑"');
    expect(html).toContain('2 / 10');
    expect(html).toContain('一个守夜人的故事');
    expect(html).toContain('value="长夜行"');
  });

  it('disables submit while submitting or generating and keeps cancel available', () => {
    const submitting = renderView({ title: '长夜行', submitting: true });
    expect(submitting).toContain('正在新建…');
    expect(buttonFor(submitting, '取消')).toContain('disabled');
    expect(submitting).toContain('aria-label="关闭新建作品弹窗"');
    expect(submitting).not.toContain('>新建并绑定</button>');
    const submitButton = submitting.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? '';
    expect(submitButton).toContain('disabled');

    const locked = renderView({ title: '长夜行', locked: true });
    expect(locked).toContain('正在生成');
    const lockedSubmit = locked.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? '';
    expect(lockedSubmit).toContain('disabled');
    expect(buttonFor(locked, '取消')).not.toContain('disabled');
  });

  it('shows tag feedback and readable errors without dropping inputs', () => {
    const html = renderView({
      title: '长夜行',
      tagInput: '超长标签',
      tagNotice: '每个标签最多 20 字：超长标签',
      error: '新建失败：存储空间不足',
    });
    expect(html).toContain('每个标签最多 20 字：超长标签');
    expect(html).toContain('新建失败：存储空间不足');
    expect(html).toMatch(/role="status"/);
    expect(html).toMatch(/role="alert"/);
    expect(html).toContain('value="超长标签"');
  });
});
