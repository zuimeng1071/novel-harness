import { useEffect, useRef, useState } from 'react';
import type { HarnessRepository } from '../core/repository.js';
import { newId } from '../core/ids.js';
import {
  BUILTIN_STYLE_SKILLS,
  parseStyleSkillImport,
} from '../core/style-skills.js';
import type { StyleSkill } from '../core/types.js';
import { IconFileText, IconPlus, IconTrash } from './icons.js';
import { InfoTip } from './InfoTip.js';
import { renderMarkdown } from './markdown.js';

interface StyleSkillsSettingsProps {
  repo: HarnessRepository | null;
}

const STYLE_IMPORT_MAX_BYTES = 2_000_000;
const BUILTIN_ORDER = new Map(BUILTIN_STYLE_SKILLS.map((skill, index) => [skill.name, index]));

function sortSkills(skills: readonly StyleSkill[]): StyleSkill[] {
  return [...skills].sort((left, right) => {
    if (left.builtin !== right.builtin) return left.builtin ? -1 : 1;
    if (left.builtin && right.builtin) {
      return (BUILTIN_ORDER.get(left.name) ?? 99) - (BUILTIN_ORDER.get(right.name) ?? 99);
    }
    return left.createdAt - right.createdAt || left.id.localeCompare(right.id);
  });
}

/**
 * 设置 → 文风 Skills：预设 + 自定义文风，一种文风一个 skill；
 * 每轮只把启用 skill 的目录交给模型，模型按需调用 load_style_skill 加载完整指引。
 */
export function StyleSkillsSettings({ repo }: StyleSkillsSettingsProps) {
  const [skills, setSkills] = useState<StyleSkill[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rawSkillIds, setRawSkillIds] = useState<ReadonlySet<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function refresh(): Promise<void> {
    if (repo === null) {
      setSkills([]);
      return;
    }
    try {
      const list = await repo.listStyleSkills();
      setSkills(sortSkills(list));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  useEffect(() => {
    let cancelled = false;
    if (repo === null) {
      setSkills([]);
      return undefined;
    }
    setLoading(true);
    repo
      .listStyleSkills()
      .then((list) => {
        if (!cancelled) setSkills(sortSkills(list));
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repo]);

  async function handleFiles(fileList: FileList | null): Promise<void> {
    if (repo === null || fileList === null || fileList.length === 0) return;
    setImporting(true);
    setNotice(null);
    setError(null);
    let imported = 0;
    let skipped = 0;
    const errors: string[] = [];
    const reserved = new Set<string>((await repo.listStyleSkills()).map((skill) => skill.name));
    try {
      for (const file of Array.from(fileList)) {
        if (file.size > STYLE_IMPORT_MAX_BYTES) {
          errors.push(`${file.name}：文件超过 2 MB`);
          continue;
        }
        let text = '';
        try {
          text = await file.text();
        } catch {
          errors.push(`${file.name}：读取文件失败`);
          continue;
        }
        const parsed = parseStyleSkillImport(text, {
          filename: file.name,
          reservedNames: [...reserved],
        });
        if (!parsed.ok) {
          errors.push(`${file.name}：${parsed.message}`);
          continue;
        }
        skipped += parsed.skipped;
        const now = Date.now();
        for (const [index, draft] of parsed.skills.entries()) {
          const skill: StyleSkill = {
            id: newId('style'),
            name: draft.name,
            title: draft.title,
            description: draft.description,
            content: draft.content,
            enabled: draft.enabled,
            builtin: false,
            createdAt: now + index,
            updatedAt: now + index,
          };
          await repo.putStyleSkill(skill);
          reserved.add(skill.name);
          imported += 1;
        }
      }
    } catch (caught) {
      errors.push(caught instanceof Error ? caught.message : String(caught));
    }
    await refresh();
    if (fileInputRef.current !== null) fileInputRef.current.value = '';
    setImporting(false);
    if (imported > 0) {
      setNotice(`已导入 ${imported} 个自定义文风 Skill${skipped > 0 ? `（跳过 ${skipped} 条无效/空样本）` : ''}，即时生效。`);
    }
    if (errors.length > 0) setError(errors.join('；'));
  }

  async function toggleSkill(skill: StyleSkill): Promise<void> {
    if (repo === null) return;
    const next: StyleSkill = { ...skill, enabled: !skill.enabled, updatedAt: Date.now() };
    try {
      await repo.putStyleSkill(next);
      setSkills((previous) => sortSkills(previous.map((item) => (item.id === skill.id ? next : item))));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  async function deleteSkill(skill: StyleSkill): Promise<void> {
    if (repo === null || skill.builtin) return;
    if (!window.confirm(`删除自定义文风 Skill「${skill.title}」？`)) return;
    try {
      await repo.deleteStyleSkill(skill.id);
      setSkills((previous) => previous.filter((item) => item.id !== skill.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  const enabledCount = skills.filter((skill) => skill.enabled).length;

  return (
    <div className="style-library">
      <div className="style-library__head">
        <div>
          <div className="style-library__eyebrow">STYLE SKILLS</div>
          <div className="style-library__title-row">
            <h3>文风 Skills <span className="style-library__count">{skills.length} 个 · {enabledCount} 启用</span></h3>
            <InfoTip label="文风 Skills 说明">
              一种文风一个 Skill。每轮只自动附带启用 Skill 的目录（名称与适用说明）；模型判断合适时再调用 <code>load_style_skill</code> 加载完整指引，不会把全部文风塞进上下文。预设：末日废土、种田经营、修仙问道、古龙风、悬疑冷峻、都市烟火，可启停；也可导入旧文风库 JSON、样段 Markdown/TXT 或完整 Skill JSON。导入与开关即时生效。输入框输入 <code>/</code> 可选择已启用文风 Skill。
            </InfoTip>
          </div>
        </div>
        <button
          type="button"
          className="button button--primary button--small"
          disabled={repo === null || importing}
          onClick={() => fileInputRef.current?.click()}
        >
          <IconPlus size={13} />
          {importing ? '导入中…' : '导入文风'}
        </button>
        <input
          ref={fileInputRef}
          className="style-library__file-input"
          type="file"
          multiple
          accept=".json,.md,.markdown,.txt,.text,application/json,text/plain,text/markdown"
          aria-label="导入文风 Skill 文件"
          onChange={(event) => {
            void handleFiles(event.target.files);
          }}
        />
      </div>

      {notice !== null && <p className="style-library__notice" role="status">{notice}</p>}
      {error !== null && <p className="style-library__error" role="alert">{error}</p>}
      {repo === null && <p className="style-library__empty">本地仓储尚未就绪，暂时不能管理文风 Skills。</p>}
      {repo !== null && loading && <p className="style-library__empty">正在读取文风 Skills…</p>}
      {repo !== null && !loading && skills.length === 0 && (
        <div className="style-library__empty">
          <IconFileText size={20} />
          <p>还没有文风 Skill。请重新打开应用初始化预设，或点右上角「导入文风」。</p>
        </div>
      )}
      {repo !== null && !loading && skills.length > 0 && (
        <ul className="style-sample-list" aria-label="文风 Skills 列表">
          {skills.map((skill) => {
            const switchLabel = `文风 Skill ${skill.title}（${skill.name}）`;
            const showRaw = rawSkillIds.has(skill.id);
            return (
              <li key={skill.id} className={`style-skill${skill.enabled ? '' : ' style-skill--off'}`}>
                <div className="style-skill__row">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={skill.enabled}
                    aria-label={`${skill.enabled ? '停用' : '启用'}${switchLabel}`}
                    className={`style-toggle${skill.enabled ? ' style-toggle--on' : ''}`}
                    onClick={() => void toggleSkill(skill)}
                  >
                    <span className="style-toggle__knob" />
                  </button>
                  <div className="style-skill__main">
                    <div className="style-skill__head">
                      <strong>{skill.title}</strong>
                      <code className="style-skill__name">{skill.name}</code>
                      <span className={`style-skill__badge${skill.builtin ? ' style-skill__badge--builtin' : ''}`}>
                        {skill.builtin ? '预设' : '自定义'}
                      </span>
                      <span className="style-skill__status">{skill.enabled ? '启用中' : '已停用'}</span>
                    </div>
                    <p className="style-skill__desc">{skill.description}</p>
                    <details className="style-skill__details">
                      <summary>查看 Skill 指引</summary>
                      <div className="style-skill__details-toolbar">
                        <span className="entity-field-label">指引正文</span>
                        <button
                          type="button"
                          className={`mini-toggle${showRaw ? ' mini-toggle--active' : ''}`}
                          aria-pressed={showRaw}
                          onClick={() =>
                            setRawSkillIds((previous) => {
                              const next = new Set(previous);
                              if (next.has(skill.id)) next.delete(skill.id);
                              else next.add(skill.id);
                              return next;
                            })
                          }
                        >
                          {showRaw ? 'MD 预览' : '看原文'}
                        </button>
                      </div>
                      {showRaw ? (
                        <pre className="style-skill__content">{skill.content}</pre>
                      ) : (
                        <div
                          className="style-skill__content style-skill__content--markdown markdown-body"
                          dangerouslySetInnerHTML={{ __html: renderMarkdown(skill.content) }}
                        />
                      )}
                    </details>
                  </div>
                  {!skill.builtin && (
                    <button
                      type="button"
                      className="icon-button icon-button--light style-sample__delete"
                      aria-label={`删除文风 Skill ${skill.title}`}
                      onClick={() => void deleteSkill(skill)}
                    >
                      <IconTrash size={15} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
