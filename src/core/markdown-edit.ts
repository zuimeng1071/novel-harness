export type MarkdownEditAction = 'bold' | 'heading' | 'list' | 'quote' | 'code' | 'link' | 'divider';

export interface MarkdownEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

function clampRange(value: string, start: number, end: number): { start: number; end: number } {
  const lower = Number.isFinite(start) ? Math.max(0, Math.min(value.length, start)) : value.length;
  const upper = Number.isFinite(end) ? Math.max(0, Math.min(value.length, end)) : lower;
  return { start: Math.min(lower, upper), end: Math.max(lower, upper) };
}

function lineRange(value: string, start: number, end: number): { start: number; end: number } {
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextBreak = value.indexOf('\n', end);
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;
  return { start: lineStart, end: Math.max(lineStart, lineEnd) };
}

/**
 * 轻量 Markdown 编辑器的纯文本变换（不依赖 DOM）：
 * 对选区/当前行加粗、标题、列表、引用、行内代码/代码块、链接或分隔线，并返回新的选区。
 */
export function applyMarkdownEdit(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  action: MarkdownEditAction,
): MarkdownEditResult {
  const range = clampRange(value, selectionStart, selectionEnd);
  const selected = value.slice(range.start, range.end);

  if (action === 'bold') {
    const inner = selected === '' ? '加粗文本' : selected;
    const insert = `**${inner}**`;
    return {
      value: `${value.slice(0, range.start)}${insert}${value.slice(range.end)}`,
      selectionStart: range.start + 2,
      selectionEnd: range.start + 2 + inner.length,
    };
  }
  if (action === 'code') {
    if (selected.includes('\n')) {
      const inner = selected.replace(/\n$/, '');
      const insert = `\n\`\`\`\n${inner}\n\`\`\`\n`;
      return {
        value: `${value.slice(0, range.start)}${insert}${value.slice(range.end)}`,
        selectionStart: range.start + 5,
        selectionEnd: range.start + 5 + inner.length,
      };
    }
    const inner = selected === '' ? '代码' : selected;
    const insert = `\`${inner}\``;
    return {
      value: `${value.slice(0, range.start)}${insert}${value.slice(range.end)}`,
      selectionStart: range.start + 1,
      selectionEnd: range.start + 1 + inner.length,
    };
  }
  if (action === 'link') {
    const label = selected === '' ? '链接文字' : selected;
    const url = 'https://';
    const insert = `[${label}](${url})`;
    const urlStart = range.start + label.length + 3;
    return {
      value: `${value.slice(0, range.start)}${insert}${value.slice(range.end)}`,
      selectionStart: urlStart,
      selectionEnd: urlStart + url.length,
    };
  }
  if (action === 'divider') {
    const before = value.slice(0, range.start);
    const after = value.slice(range.end);
    const prefix = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const suffix = after === '' ? '\n' : after.startsWith('\n') ? '\n' : '\n\n';
    const insert = `${prefix}---${suffix}`;
    return {
      value: `${before}${insert}${after}`,
      selectionStart: before.length + insert.length,
      selectionEnd: before.length + insert.length,
    };
  }

  const lines = lineRange(value, range.start, range.end);
  const block = value.slice(lines.start, lines.end);
  const blockLines = block.split('\n');
  let formatted: string[];
  if (action === 'heading') {
    formatted = blockLines.map((line) => {
      const stripped = line.replace(/^#{1,6}\s+/, '');
      return `## ${stripped}`;
    });
  } else if (action === 'list') {
    formatted = blockLines.map((line) => (line.trim() === '' || /^\s*[-*+]\s+/.test(line) ? line : `- ${line}`));
  } else {
    formatted = blockLines.map((line) => (line.trim() === '' || /^\s*>\s?/.test(line) ? line : `> ${line}`));
  }
  const nextBlock = formatted.join('\n');
  return {
    value: `${value.slice(0, lines.start)}${nextBlock}${value.slice(lines.end)}`,
    selectionStart: lines.start,
    selectionEnd: lines.start + nextBlock.length,
  };
}
