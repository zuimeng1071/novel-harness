import { describe, expect, it } from 'vitest';
import type { StoredDocument } from '../src/core/types.js';
import {
  DOCUMENT_CATEGORIES,
  classifyDocumentPath,
  groupDocumentsByCategory,
} from '../src/core/document-categories.js';

function doc(path: string): StoredDocument {
  return { workspaceId: 'work-1', path, title: path, content: '内容', createdAt: 1, updatedAt: 1 };
}

describe('document categories by path', () => {
  it('classifies chapter, outline, setting, working and other documents', () => {
    expect(classifyDocumentPath('chapters/001-夜雨.md')).toBe('chapter');
    expect(classifyDocumentPath('stories/短篇.md')).toBe('chapter');
    expect(classifyDocumentPath('outlines/001-夜雨.md')).toBe('outline');
    expect(classifyDocumentPath('outlines/archive/old.md')).toBe('outline');
    expect(classifyDocumentPath('framework.md')).toBe('outline');
    expect(classifyDocumentPath('outline.md')).toBe('outline');
    expect(classifyDocumentPath('ideas.md')).toBe('outline');
    expect(classifyDocumentPath('bible/characters.md')).toBe('setting');
    expect(classifyDocumentPath('bible/requirements.md')).toBe('setting');
    expect(classifyDocumentPath('style/sample.md')).toBe('setting');
    expect(classifyDocumentPath('memory/continuity.md')).toBe('working');
    expect(classifyDocumentPath('memory/summary-001.md')).toBe('working');
    expect(classifyDocumentPath('notes/random.md')).toBe('other');
  });

  it('matches only real directory prefixes, not file names that merely start the same', () => {
    expect(classifyDocumentPath('chapters-notes.md')).toBe('other');
    expect(classifyDocumentPath('bible.md')).toBe('other');
    expect(classifyDocumentPath('memory.md')).toBe('other');
    // 反斜杠/大小写/前导 ./ 也按同一规则归一。
    expect(classifyDocumentPath('.\\Chapters\\001-夜雨.md')).toBe('chapter');
    expect(classifyDocumentPath('./Bible/World.md')).toBe('setting');
  });

  it('groups documents in fixed category order and hides empty categories', () => {
    const groups = groupDocumentsByCategory([
      doc('memory/continuity.md'),
      doc('chapters/002-第二.md'),
      doc('bible/world.md'),
      doc('chapters/001-第一.md'),
      doc('notes/random.md'),
      doc('outlines/001-第一.md'),
    ]);
    expect(groups.map((group) => group.category.label)).toEqual(['正文', '大纲', '设定', '中间文件', '其他']);
    expect(groups[0]?.documents.map((item) => item.path)).toEqual(['chapters/001-第一.md', 'chapters/002-第二.md']);
    expect(groups.map((group) => group.documents.length)).toEqual([2, 1, 1, 1, 1]);

    const chapterOnly = groupDocumentsByCategory([doc('chapters/001-第一.md')]);
    expect(chapterOnly.map((group) => group.category.id)).toEqual(['chapter']);
    expect(groupDocumentsByCategory([])).toEqual([]);
    expect(DOCUMENT_CATEGORIES.map((category) => category.id)).toEqual([
      'chapter',
      'outline',
      'setting',
      'working',
      'other',
    ]);
  });
});
