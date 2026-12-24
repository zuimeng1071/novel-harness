import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import packageJson from '../package.json';
import {
  APP_VERSION,
  AUTHOR_QQ,
  GITEE_REPO_URL,
  GITHUB_REPO_URL,
  AboutSettings,
} from '../src/app/AboutSettings.js';

describe('about settings information', () => {
  it('shows the package version, Gitee/GitHub sources and the author QQ', () => {
    expect(APP_VERSION).toBe(packageJson.version);
    expect(GITEE_REPO_URL).toBe('https://gitee.com/zuimeng1071/novel-harness');
    expect(GITHUB_REPO_URL).toBe('https://github.com/zuimeng1071/novel-harness');
    expect(AUTHOR_QQ).toBe('2450907441');
  });

  it('uses the clarified AI-workbench tagline and separates local data from configured AI services', () => {
    const html = renderToStaticMarkup(createElement(AboutSettings, { onStartGuide: () => undefined }));
    expect(html).toContain('AI 小说写作工作台');
    expect(html).toContain('数据保存在本机 · AI 能力由你配置的服务提供');
    expect(html).not.toContain('本地优先');
    expect(html).toContain('开始使用引导');
    expect(html).toContain('Gitee');
    expect(html).toContain('GitHub');
    expect(html).toContain('作者 QQ');
  });

  it('keeps short visible copy and moves detailed software and privacy notes behind help buttons', () => {
    const html = renderToStaticMarkup(createElement(AboutSettings, { onStartGuide: () => undefined }));
    expect(html).toContain('aria-label="查看说明：关于软件说明"');
    expect(html).toContain('aria-label="查看说明：数据与隐私说明"');
    expect(html).toContain('和模型一起写作、管理作品资料，都在这一个工作台里。');
    expect(html).toContain('会话、作品、设定、Skills 与插件配置保存在本机');
    expect(html).not.toContain('导出支持 txt / md / json');
    expect(html).not.toContain('清除站点数据、卸载应用或更换设备前');
  });
});
