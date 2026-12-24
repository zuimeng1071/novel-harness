import { describe, expect, it } from 'vitest';
import type { Session, Work } from '../src/core/types.js';
import {
  UNBOUND_SESSION_GROUP_KEY,
  groupSessionsByWork,
  normalizeSessionQuery,
  searchSessions,
  sessionMessageText,
  snippetAround,
} from '../src/app/session-list.js';

function session(id: string, title: string, workspaceId: string | null, updatedAt: number): Session {
  return { id, title, mode: null, workspaceId, createdAt: 1, updatedAt };
}

const WORKS: Work[] = [
  { id: 'work-a', title: '长夜行', description: '', tags: [], createdAt: 1, updatedAt: 1 },
  { id: 'work-b', title: '小院日常', description: '', tags: [], createdAt: 2, updatedAt: 2 },
];

const SESSIONS: Session[] = [
  session('s1', '第一章讨论', 'work-a', 10),
  session('s2', '闲聊天', null, 40),
  session('s3', '大纲梳理', 'work-a', 30),
  session('s4', '菜园', 'work-b', 20),
  session('s5', '已删除作品的会话', 'gone-work', 50),
];

describe('session grouping', () => {
  it('groups by bound work, sorts groups by latest activity, and puts unbound last', () => {
    const groups = groupSessionsByWork(SESSIONS, WORKS);
    expect(groups.map((group) => group.key)).toEqual(['work-a', 'work-b', UNBOUND_SESSION_GROUP_KEY]);
    expect(groups.map((group) => group.title)).toEqual(['长夜行', '小院日常', '未绑定作品']);
    expect(groups[0]?.sessions.map((item) => item.id)).toEqual(['s3', 's1']);
    expect(groups[1]?.sessions.map((item) => item.id)).toEqual(['s4']);
    expect(groups[2]?.sessions.map((item) => item.id)).toEqual(['s5', 's2']);
  });

  it('omits works without sessions and handles an empty session list', () => {
    expect(groupSessionsByWork([], WORKS)).toEqual([]);
    const onlyA = groupSessionsByWork(SESSIONS.filter((item) => item.workspaceId === 'work-a'), WORKS);
    expect(onlyA.map((group) => group.title)).toEqual(['长夜行']);
  });
});

describe('session search helpers', () => {
  it('normalizes whitespace and case in the query', () => {
    expect(normalizeSessionQuery('  Foo   BAR  ')).toBe('foo bar');
    expect(normalizeSessionQuery('   ')).toBe('');
  });

  it('collects only readable text parts from stored messages', () => {
    const text = sessionMessageText([
      {
        parts: [
          { type: 'reasoning', text: '思考内容不参与搜索' },
          { type: 'text', text: '雨下了整夜。' },
          { type: 'tool-call', toolName: 'read_document', input: { path: 'chapters/001.md' } },
        ],
      },
      { parts: [{ type: 'text', text: '   ' }, { type: 'text', text: '他推门进来。' }] },
      {},
      { parts: 'not-an-array' as unknown as unknown[] },
    ]);
    expect(text).toBe('雨下了整夜。\n他推门进来。');
    expect(text).not.toContain('思考内容');
    expect(text).not.toContain('read_document');
  });

  it('snippets flatten newlines and trim around the hit', () => {
    const text = `${'前'.repeat(40)}\n\n这里的雨下了整夜，\n灯却还亮着。${'后'.repeat(60)}`;
    const snippet = snippetAround(text, '雨下了整夜');
    expect(snippet).toContain('雨下了整夜');
    expect(snippet).not.toContain('\n');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippetAround('短文本', '不存在')).toBe('短文本');
  });
});

describe('session search', () => {
  const content = new Map<string, string>([
    ['s1', '他记得那本账册最后一行写着：灯油三钱。'],
    ['s3', '第一章的核心冲突是祖宅归属。'],
  ]);

  it('returns nothing for an empty query', () => {
    expect(searchSessions({ sessions: SESSIONS, works: WORKS, query: '   ', contentBySession: content })).toEqual([]);
  });

  it('matches titles, work names and message content, ordered by recent activity', () => {
    expect(searchSessions({ sessions: SESSIONS, works: WORKS, query: '菜园', contentBySession: content })).toEqual([
      { session: SESSIONS[3], workTitle: '小院日常', field: 'title', snippet: null },
    ]);
    const byWork = searchSessions({ sessions: SESSIONS, works: WORKS, query: '长夜', contentBySession: content });
    expect(byWork.map((hit) => [hit.session.id, hit.field])).toEqual([
      ['s3', 'work'],
      ['s1', 'work'],
    ]);
    const byContent = searchSessions({ sessions: SESSIONS, works: WORKS, query: '账册', contentBySession: content });
    expect(byContent).toHaveLength(1);
    expect(byContent[0]?.session.id).toBe('s1');
    expect(byContent[0]?.field).toBe('content');
    expect(byContent[0]?.snippet).toContain('账册');
  });

  it('prefers title and work hits over content, and skips sessions without loaded content', () => {
    const titleWins = searchSessions({
      sessions: [session('x', '账册疑云', 'work-a', 1), session('y', '别的', 'work-a', 2)],
      works: WORKS,
      query: '账册',
      contentBySession: new Map([['x', '账册'], ['y', '也有账册']]),
    });
    expect(titleWins.map((hit) => [hit.session.id, hit.field])).toEqual([
      ['y', 'content'],
      ['x', 'title'],
    ]);
    expect(
      searchSessions({ sessions: SESSIONS, works: WORKS, query: '账册' }).map((hit) => hit.session.id),
    ).toEqual([]);
  });

  it('finds unbound sessions by content without requiring a work title', () => {
    const hits = searchSessions({
      sessions: SESSIONS,
      works: WORKS,
      query: '闲聊天内容',
      contentBySession: new Map([['s2', '这是一段闲聊天内容。']]),
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.workTitle).toBeNull();
    expect(hits[0]?.field).toBe('content');
  });
});
