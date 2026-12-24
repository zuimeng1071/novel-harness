import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nextTabIndexForKey } from '../src/app/tabs.js';

const css = readFileSync(resolve('src/app/styles.css'), 'utf8');

function luminance(hex: string): number {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((char) => char + char).join('') : raw;
  const channels = [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16) / 255);
  const linear = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
}

function contrast(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function cssColor(variable: string): string {
  const match = new RegExp(`--${variable}:\\s*(#[0-9a-fA-F]{3,6})`).exec(css);
  expect(match, `css variable --${variable}`).not.toBeNull();
  return match![1]!;
}

function colorFromDeclaration(block: string): string | undefined {
  const match = /color:\s*(#[0-9a-fA-F]{3,6}|var\(--([a-z-]+)\))/.exec(block);
  if (match === null) return undefined;
  return match[1]!.startsWith('#') ? match[1]! : cssColor(match[2]!);
}

describe('tab keyboard navigation', () => {
  it('supports arrows with wrapping, Home/End and ignores unrelated keys', () => {
    expect(nextTabIndexForKey('ArrowRight', 0, 4)).toBe(1);
    expect(nextTabIndexForKey('ArrowRight', 3, 4)).toBe(0);
    expect(nextTabIndexForKey('ArrowLeft', 0, 4)).toBe(3);
    expect(nextTabIndexForKey('ArrowLeft', 2, 4)).toBe(1);
    expect(nextTabIndexForKey('Home', 3, 4)).toBe(0);
    expect(nextTabIndexForKey('End', 1, 4)).toBe(3);
    expect(nextTabIndexForKey('Enter', 1, 4)).toBeNull();
    expect(nextTabIndexForKey('ArrowDown', 1, 4)).toBeNull();
    expect(nextTabIndexForKey('ArrowRight', 0, 0)).toBeNull();
    expect(nextTabIndexForKey('ArrowRight', -1, 3)).toBe(1);
  });

  it('wires roving tabindex and arrow handling into settings and workspace tablists', () => {
    const settings = readFileSync(resolve('src/app/SettingsDialog.tsx'), 'utf8');
    const workspace = readFileSync(resolve('src/app/WorkspacePanel.tsx'), 'utf8');
    for (const source of [settings, workspace]) {
      expect(source).toContain('nextTabIndexForKey');
      expect(source).toContain('role="tablist"');
      expect(source).toContain('tabIndex=');
    }
    expect(settings).toContain('settings-tab-${nextId}');
    expect(workspace).toContain('workspace-tab-${nextTab}');
  });
});

describe('secondary text contrast and touch targets', () => {
  it('keeps muted text, placeholders and hints at WCAG AA contrast on paper/panel surfaces', () => {
    const muted = cssColor('muted');
    const paper = cssColor('paper');
    const panel = cssColor('panel');
    const panelStrong = cssColor('panel-strong');
    for (const surface of [paper, panel, panelStrong]) {
      expect(contrast(muted, surface)).toBeGreaterThanOrEqual(4.5);
    }
    const placeholderRule = /\.composer textarea::placeholder\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const placeholder = colorFromDeclaration(placeholderRule);
    expect(placeholder).toBeDefined();
    expect(contrast(placeholder!, paper)).toBeGreaterThanOrEqual(4.5);
    expect(placeholderRule).toContain('opacity: 1');
    const hintRule = /\.composer__hint\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const hintColor = colorFromDeclaration(hintRule);
    expect(hintColor).toBeDefined();
    expect(contrast(hintColor!, paper)).toBeGreaterThanOrEqual(4.5);
  });

  it('defines at least 44px touch targets for coarse pointers and narrow screens', () => {
    const start = css.lastIndexOf('@media (pointer: coarse), (max-width: 720px)');
    expect(start).toBeGreaterThan(0);
    const block = css.slice(start);
    expect(block).toMatch(/button,[\s\S]*?min-height:\s*44px/);
    expect(block).toMatch(/min-width:\s*44px/);
    expect(block).toContain('.icon-button');
    expect(block).toContain('input[type=\'checkbox\']');
  });
});

describe('author-facing terminology and hidden internal ids', () => {
  it('unifies work/setting/detail action labels and removes entity/foreshadow ids from cards', () => {
    const workspace = readFileSync(resolve('src/app/WorkspacePanel.tsx'), 'utf8');
    expect(workspace).not.toContain('BOOKS');
    expect(workspace).not.toContain('>书籍');
    expect(workspace).toContain('作品文档');
    expect(workspace).toContain('展开详情');
    expect(workspace).toContain('收起详情');
    expect(workspace).toContain('查看原文');
    expect(workspace).toContain('返回预览');
    expect(workspace).not.toContain('id: {entity.id}');
    expect(workspace).not.toContain('id: {item.id}');
    const skills = readFileSync(resolve('src/app/SkillsSettings.tsx'), 'utf8');
    expect(skills).toContain('查看原文');
    expect(skills).toContain('返回预览');
    const infoTip = readFileSync(resolve('src/app/InfoTip.tsx'), 'utf8');
    expect(infoTip).toContain('aria-describedby={open ? id : undefined}');
    expect(infoTip).toContain('role="tooltip"');
  });
});
