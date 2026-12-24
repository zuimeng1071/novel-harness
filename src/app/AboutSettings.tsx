import { useEffect, useState } from 'react';
import packageJson from '../../package.json';
import appIconUrl from '../../build/icon.png';
import { copyText } from './clipboard.js';
import { IconCheck, IconCopy } from './icons.js';

export const GITEE_REPO_URL = 'https://gitee.com/zuimeng1071/novel-harness';
export const GITHUB_REPO_URL = 'https://github.com/zuimeng1071/novel-harness';
export const AUTHOR_QQ = '2450907441';
export const APP_VERSION: string = packageJson.version;

type CopyTarget = 'gitee' | 'github' | 'qq';

const SOURCE_LINKS: ReadonlyArray<{ target: CopyTarget; label: string; url: string }> = [
  { target: 'gitee', label: 'Gitee', url: GITEE_REPO_URL },
  { target: 'github', label: 'GitHub', url: GITHUB_REPO_URL },
];

interface CopyFeedback {
  target: CopyTarget;
  ok: boolean;
}

export interface AboutSettingsProps {
  /** 点击「使用引导」时调用：由设置弹层转交 App 关闭设置、准备空白首页并重播引导。 */
  onStartGuide?: () => void;
}

/** 设置里的「关于软件」：软件简介、数据说明、开源地址、作者联系方式。 */
export function AboutSettings({ onStartGuide }: AboutSettingsProps) {
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedback | null>(null);

  useEffect(() => {
    if (copyFeedback === null) return undefined;
    const timer = window.setTimeout(() => setCopyFeedback(null), 2200);
    return () => window.clearTimeout(timer);
  }, [copyFeedback]);

  async function copy(target: CopyTarget, text: string): Promise<void> {
    setCopyFeedback({ target, ok: await copyText(text) });
  }

  function copyLabel(target: CopyTarget, idle: string): string {
    if (copyFeedback === null || copyFeedback.target !== target) return idle;
    return copyFeedback.ok ? '已复制' : '复制失败，请手动选择文本';
  }

  return (
    <div className="about-settings">
      <header className="about-hero">
        <img className="about-hero__icon" src={appIconUrl} alt="" width={64} height={64} />
        <h3>Novel Harness</h3>
        <p className="about-hero__version">版本 {APP_VERSION}</p>
        <p className="about-hero__tagline">本地优先的 AI 小说写作工作台</p>
      </header>

      <section className="about-panel">
        <h4>开源地址</h4>
        <div className="about-list">
          {SOURCE_LINKS.map((source) => (
            <div className="about-list__row" key={source.target}>
              <a
                className="about-link"
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                title={`在浏览器中打开 ${source.label} 仓库`}
              >
                <span className="about-link__site">{source.label}</span>
                <span className="about-link__url">{source.url.replace(/^https:\/\//, '')}</span>
              </a>
              <button
                type="button"
                className="about-copy"
                onClick={() => void copy(source.target, source.url)}
                aria-label={`复制 ${source.label} 开源地址`}
              >
                {copyFeedback?.target === source.target && copyFeedback.ok ? (
                  <IconCheck size={13} />
                ) : (
                  <IconCopy size={13} />
                )}
                {copyLabel(source.target, '复制')}
              </button>
            </div>
          ))}
        </div>
        <p className="about-panel__note">Gitee 与 GitHub 同步维护，欢迎 Star、提 Issue 或 Pull Request。</p>
      </section>

      <section className="about-panel">
        <h4>联系作者</h4>
        <div className="about-list">
          <div className="about-list__row">
            <span className="about-qq">
              作者 QQ <strong>{AUTHOR_QQ}</strong>
            </span>
            <button
              type="button"
              className="about-copy"
              onClick={() => void copy('qq', AUTHOR_QQ)}
              aria-label="复制作者 QQ"
            >
              {copyFeedback?.target === 'qq' && copyFeedback.ok ? <IconCheck size={13} /> : <IconCopy size={13} />}
              {copyLabel('qq', '复制')}
            </button>
          </div>
        </div>
        <p className="about-panel__note">使用问题、想法或合作，欢迎加好友时备注「novel-harness」。</p>
      </section>

      <section className="about-panel">
        <h4>关于软件</h4>
        <p>
          Novel Harness 把和模型的写作对话、作品文档、设定卡、伏笔与长期记忆放在同一个界面里，
          支持脑洞、框架、短篇、长篇四种创作方式。
        </p>
        <p>
          写出的章节、大纲与设定会保存为作品里的 Markdown 文档，随时可改；
          导出支持 txt / md / json，以及按章节排版的 docx。
        </p>
      </section>

      <section className="about-panel" aria-label="使用引导">
        <h4>使用引导</h4>
        <p>
          第一次使用？跟着四步小提示认识创作模式、作品绑定、输入框和模型设置，随时可以跳过。
          之后想再看一遍，也可以从这里重新开始。
        </p>
        <div className="about-guide__action">
          <button type="button" className="button button--primary" onClick={() => onStartGuide?.()}>
            开始使用引导
          </button>
        </div>
      </section>

      <section className="about-panel">
        <h4>数据与隐私</h4>
        <p>
          会话、作品、设定、Skills 与模型配置默认只保存在本机，不会上传到项目自己的服务器。
          只有发起模型请求时，当前上下文才会发送给你配置的模型服务商。
        </p>
        <p className="about-panel__note">清除站点数据、卸载应用或更换设备前，请先在作品面板里导出备份。</p>
      </section>

      <footer className="about-footer">Novel Harness · 本地优先 · 数据保存在本机</footer>
    </div>
  );
}
