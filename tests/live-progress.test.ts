import { describe, expect, it } from 'vitest';
import { finishedToolCallIds } from '../src/app/live-progress.js';

function dynamicTool(toolCallId: string, state: string): Record<string, unknown> {
  return { type: 'dynamic-tool', toolName: 'read_document', toolCallId, state };
}

describe('finishedToolCallIds', () => {
  it('collects finished tool calls in first-seen order and keeps only one id per call', () => {
    const parts = [
      { type: 'step-start' },
      dynamicTool('call-1', 'output-available'),
      dynamicTool('call-2', 'input-available'),
      dynamicTool('call-1', 'output-available'),
      { type: 'tool-read_document', toolCallId: 'call-3', state: 'output-error' },
      { type: 'tool-write_chapter', toolCallId: 'call-4', state: 'output-denied' },
      { type: 'tool-other', toolCallId: 'call-5', state: 'input-streaming' },
      { type: 'text', text: '不是工具' },
      dynamicTool('call-6', 'output-available'),
      dynamicTool('call-6', 'output-available'),
    ];

    expect(finishedToolCallIds(parts)).toEqual(['call-1', 'call-3', 'call-4', 'call-6']);
  });

  it('tolerates malformed parts without tool ids or terminal state', () => {
    expect(finishedToolCallIds(undefined)).toEqual([]);
    expect(finishedToolCallIds([])).toEqual([]);
    expect(
      finishedToolCallIds([
        null,
        42,
        { type: 'dynamic-tool', state: 'output-available' },
        { type: 'tool-read_document', state: 'output-available' },
        { type: 'tool-read_document', toolCallId: 7, state: 'output-available' },
        { type: 'dynamic-tool', toolCallId: 'running', state: 'input-available' },
      ]),
    ).toEqual([]);
  });
});
