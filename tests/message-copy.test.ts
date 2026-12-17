import { describe, expect, it, vi } from 'vitest';
import { copyText } from '../src/app/clipboard.js';
import { copyableTextOf, messageTextOf } from '../src/app/message-copy.js';
import type { ChatMessage } from '../src/core/types.js';

describe('message copy text extraction', () => {
  it('returns user text without copying any other part types', () => {
    const message: ChatMessage = {
      id: 'u1',
      role: 'user',
      parts: [
        { type: 'reasoning', text: '内部推理' },
        { type: 'text', text: '  第一段  ' },
        { type: 'text', text: '第二段' },
      ],
    };
    expect(messageTextOf(message)).toBe('第一段  \n\n第二段');
    expect(copyableTextOf(message)).toBe('第一段  \n\n第二段');
  });

  it('copies only final text of assistant messages, excluding reasoning and tool parts', () => {
    const message: ChatMessage = {
      id: 'a1',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: '先想一下' },
        { type: 'tool-write_chapter', toolCallId: 'c1', state: 'output-available', input: { content: '工具里的正文' }, output: '已保存' },
        { type: 'text', text: '第一章已经保存好了。' },
        { type: 'step-start' },
        { type: 'text', text: '  下一章想怎么写？  ' },
      ],
    };
    expect(copyableTextOf(message)).toBe('第一章已经保存好了。\n\n  下一章想怎么写？');
  });

  it('hides copy text for compaction notices and empty/tool-only messages', () => {
    const notice: ChatMessage = {
      id: 'n1',
      role: 'assistant',
      parts: [{ type: 'text', text: '上下文已压缩：3 条较早消息整理为 100 字摘要。' }],
      metadata: { compactionNotice: true },
    };
    const toolOnly: ChatMessage = {
      id: 'a2',
      role: 'assistant',
      parts: [{ type: 'tool-write_chapter', toolCallId: 'c1', state: 'output-available', input: {}, output: '已保存' }],
    };
    expect(copyableTextOf(notice)).toBe('');
    expect(copyableTextOf(toolOnly)).toBe('');
  });

  it('copies the visible slash command for explicitly loaded skills instead of inlined skill content', () => {
    const message: ChatMessage = {
      id: 'u-inline',
      role: 'user',
      parts: [{ type: 'text', text: '【作者通过 /gulong 显式加载了 Skill：古龙风】\n<skill_content name="gulong">完整正文</skill_content>\n写一段雨夜长街' }],
      metadata: { displayText: '/gulong 写一段雨夜长街', invokedSkill: 'gulong' },
    };
    expect(copyableTextOf(message)).toBe('/gulong 写一段雨夜长街');
    expect(messageTextOf(message)).toContain('<skill_content name="gulong">');
  });
});

describe('copyText clipboard behavior', () => {
  it('uses the modern clipboard writer when it succeeds', async () => {
    const writeClipboard = vi.fn(async () => {});
    const legacyCopy = vi.fn(() => true);
    await expect(copyText('要复制的正文', { writeClipboard, legacyCopy })).resolves.toBe(true);
    expect(writeClipboard).toHaveBeenCalledWith('要复制的正文');
    expect(legacyCopy).not.toHaveBeenCalled();
  });

  it('falls back to legacy copy when the modern writer rejects', async () => {
    const writeClipboard = vi.fn(async () => {
      throw new Error('NotAllowedError');
    });
    const legacyCopy = vi.fn(() => true);
    await expect(copyText('要复制的正文', { writeClipboard, legacyCopy })).resolves.toBe(true);
    expect(writeClipboard).toHaveBeenCalledTimes(1);
    expect(legacyCopy).toHaveBeenCalledWith('要复制的正文');
  });

  it('returns false when both clipboard paths fail and never copies empty text', async () => {
    const writeClipboard = vi.fn(async () => {
      throw new Error('denied');
    });
    const legacyCopy = vi.fn(() => false);
    await expect(copyText('正文', { writeClipboard, legacyCopy })).resolves.toBe(false);
    await expect(copyText('', { writeClipboard, legacyCopy })).resolves.toBe(false);
    expect(writeClipboard).toHaveBeenCalledTimes(1);
    expect(legacyCopy).toHaveBeenCalledTimes(1);
  });

  it('returns false when the legacy copy throws', async () => {
    const writeClipboard = vi.fn(async () => {
      throw new Error('denied');
    });
    const legacyCopy = vi.fn(() => {
      throw new Error('execCommand failed');
    });
    await expect(copyText('正文', { writeClipboard, legacyCopy })).resolves.toBe(false);
  });
});
