import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DocumentCopyButton, WorkspacePanel } from '../src/app/WorkspacePanel.js';
import type { StoredDocument } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const COPY_LABEL = '复制文档内容';
const NOW = 1_700_000_000_000;

function documentOf(path: string, title: string, content: string): StoredDocument {
  return { workspaceId: 'work-1', path, title, content, createdAt: NOW, updatedAt: NOW };
}

function firstButtonMarkup(html: string): { attributes: string; inner: string } {
  const match = /<button\b([^>]*)>([\s\S]*?)<\/button>/.exec(html);
  expect(match, '应渲染一个 <button>').not.toBeNull();
  return { attributes: match![1] ?? '', inner: match![2] ?? '' };
}

function docCopyButtonMarkup(html: string): { attributes: string; inner: string } {
  const match = /<button\b([^>]*doc-copy-button[^>]*)>([\s\S]*?)<\/button>/.exec(html);
  expect(match, '应渲染文档复制按钮').not.toBeNull();
  return { attributes: match![1] ?? '', inner: match![2] ?? '' };
}

/** 去掉 SVG 与标签后剩下的可见文字。 */
function visibleText(html: string): string {
  return html
    .replace(/<svg[\s\S]*?<\/svg>/g, '')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function renderPanel(documents: StoredDocument[]): string {
  return renderToStaticMarkup(
    createElement(WorkspacePanel, {
      open: true,
      workspaceId: 'work-1',
      workTitle: '长夜行',
      documents,
      repo: createMemoryRepository(),
      session: null,
      onClose: () => undefined,
      onChanged: () => undefined,
      onRefresh: async () => ({ workspaceId: 'work-1', documents }),
    }),
  );
}

describe('document copy button (SSR)', () => {
  it('renders an icon-only button with the accessible name and no visible 复制 text', () => {
    const html = renderToStaticMarkup(
      createElement(DocumentCopyButton, { text: '第一章\n\n**未保存**的 Markdown 原文' }),
    );
    const button = firstButtonMarkup(html);
    expect(button.attributes).toContain(`aria-label="${COPY_LABEL}"`);
    expect(button.attributes).toContain(`title="${COPY_LABEL}"`);
    expect(button.attributes).not.toContain('disabled');
    // 复用现有 IconCopy（两个叠放的圆角矩形 + 回折路径），按钮里没有可见的“复制”文字。
    expect(button.inner).toContain('<svg');
    expect(button.inner).toContain('<rect x="9" y="9" width="11" height="11" rx="2"');
    expect(visibleText(button.inner)).toBe('');
    expect(html).not.toContain('已复制');
    expect(html).not.toContain('复制失败');
    // 草稿原文不会被直接渲染进按钮（只作为复制参数）。
    expect(html).not.toContain('未保存');
  });

  it('disables the button for an empty or whitespace-only draft', () => {
    for (const text of ['', '   ', '\n\t\n']) {
      const html = renderToStaticMarkup(createElement(DocumentCopyButton, { text }));
      const button = firstButtonMarkup(html);
      expect(button.attributes).toContain('disabled');
      expect(button.attributes).toContain(`aria-label="${COPY_LABEL}"`);
    }
  });

  it('keeps the icon-only button in the document meta bar in edit state (and no button without a document)', () => {
    const doc = documentOf('stories/001-夜行.md', '夜行', '# 夜行\n\n正文。');
    const html = renderPanel([doc]);
    const button = docCopyButtonMarkup(html);
    expect(button.attributes).toContain('doc-copy-button');
    expect(button.attributes).toContain(`aria-label="${COPY_LABEL}"`);
    expect(button.attributes).toContain(`title="${COPY_LABEL}"`);
    expect(visibleText(button.inner)).toBe('');
    // SSR 初始 draft 为空，空文档时按钮禁用；编辑态的 textarea 与预览切换按钮同时在场。
    expect(button.attributes).toContain('disabled');
    expect(html).toContain('预览 Markdown');
    expect(html).toContain('<textarea');
    expect(button.inner).not.toContain('夜行');
    expect(button.inner).not.toContain('stories/001-夜行.md');

    const emptyPanel = renderPanel([]);
    expect(emptyPanel).not.toContain('doc-copy-button');
  });

  it('renders the copy button beside the preview toggle, outside the edit/preview branches, so both states have it', () => {
    const source = readFileSync(resolve('src/app/WorkspacePanel.tsx'), 'utf8');
    // 按钮只在文档编辑区 meta 栏出现一次，且位于 docPreview 切换的两个分支之前（与两态无关）。
    expect(source.match(/<DocumentCopyButton text=\{draft\} \/>/g)).toHaveLength(1);
    const statusStart = source.indexOf('<div className="doc-editor__status">');
    const copyIndex = source.indexOf('<DocumentCopyButton text={draft} />');
    const previewBranch = source.indexOf('{docPreview ? (');
    const previewToggle = source.indexOf('doc-preview-toggle');
    expect(statusStart).toBeGreaterThan(-1);
    expect(copyIndex).toBeGreaterThan(statusStart);
    expect(previewToggle).toBeGreaterThan(statusStart);
    expect(copyIndex).toBeLessThan(previewBranch);
    // 两个分支都在：预览用渲染后的 Markdown，编辑用 textarea；meta 栏的复制按钮在分支之外。
    expect(source.slice(previewBranch)).toContain('className="doc-editor__preview markdown-body"');
    expect(source.slice(previewBranch)).toContain('className="doc-editor__textarea"');
    // 复制的是编辑器当前 draft 全文，经现有 copyText（含旧 WebView 兜底），不传标题或路径。
    expect(source).toContain('const ok = await copyText(text);');
    expect(source).toContain("import { copyText } from './clipboard.js';");
  });
});
