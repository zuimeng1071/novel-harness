import { useEffect, useState } from 'react';
import type { HarnessRepository } from '../core/repository.js';
import type { Session, StoredDocument } from '../core/types.js';
import { countChars, normalizeDocumentPath, titleFromPath } from '../core/workspace.js';
import { IconClose, IconPlus, IconTrash } from './icons.js';
import { BACK_PRIORITY_WORKSPACE, useBackLayer } from './back-navigation.js';

interface WorkspacePanelProps {
  open: boolean;
  session: Session;
  workspaceId: string | null;
  workTitle: string;
  documents: StoredDocument[];
  repo: HarnessRepository;
  onClose: () => void;
  onChanged: (documents: StoredDocument[]) => void;
}

function downloadText(filename: string, text: string, mime: string): void {
  const nativeFiles = window.__novelFiles;
  if (nativeFiles !== undefined) {
    try {
      const bytes = new TextEncoder().encode(text);
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      const result = nativeFiles.saveFile(filename, mime.split(';')[0] ?? mime, btoa(binary));
      if (result.startsWith('ok:')) {
        window.alert(`已导出到：${result.slice(3)}`);
      } else {
        window.alert(`导出失败：${result.replace(/^error:/, '')}`);
      }
      return;
    } catch (error) {
      window.alert(`导出失败：${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileStem(title: string): string {
  return title.replace(/[\\/:*?"<>|]/g, '_').trim() || 'novel-harness';
}

export function WorkspacePanel({
  open,
  session,
  workspaceId,
  workTitle,
  documents,
  repo,
  onClose,
  onChanged,
}: WorkspacePanelProps) {
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [baseline, setBaseline] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useBackLayer(open, onClose, BACK_PRIORITY_WORKSPACE);

  const selected = documents.find((doc) => doc.path === selectedPath) ?? documents[0] ?? null;

  useEffect(() => {
    if (selected === null || workspaceId === null) {
      setSelectedPath(null);
      setDraft('');
      setBaseline('');
      return;
    }
    if (selected.path !== selectedPath) {
      setSelectedPath(selected.path);
      setDraft(selected.content);
      setBaseline(selected.content);
      setNotice(null);
      return;
    }
    if (draft === baseline) {
      setDraft(selected.content);
      setBaseline(selected.content);
    }
  }, [documents, selected, selectedPath, draft, baseline, workspaceId]);

  if (!open) return null;

  const dirty = draft !== baseline;
  const externallyChanged = selected !== null && draft === baseline && selected.content !== baseline;

  async function refresh(nextSelected?: string | null): Promise<void> {
    if (workspaceId === null) return;
    const next = await repo.listDocuments(workspaceId);
    onChanged(next);
    if (nextSelected !== undefined) setSelectedPath(nextSelected);
  }

  async function handleSave(): Promise<void> {
    if (selected === null || saving || workspaceId === null) return;
    if (draft.trim() === '') {
      setNotice('文档内容不能为空');
      return;
    }
    setSaving(true);
    try {
      const saved: StoredDocument = { ...selected, content: draft, updatedAt: Date.now() };
      await repo.putDocument(saved);
      setBaseline(draft);
      setNotice('已保存');
      await refresh(selected.path);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateDocument(): Promise<void> {
    if (workspaceId === null) return;
    const raw = window.prompt('新文档路径（工作区内相对路径，例如 bible/requirements.md 写作要求、bible/style.md 文风样例、bible/factions.md）');
    if (raw === null) return;
    try {
      const path = normalizeDocumentPath(raw);
      const existing = await repo.getDocument(workspaceId, path);
      if (existing === null) {
        const now = Date.now();
        await repo.putDocument({
          workspaceId,
          path,
          title: titleFromPath(path),
          content: `# ${titleFromPath(path)}\n\n`,
          createdAt: now,
          updatedAt: now,
        });
      }
      setSelectedPath(path);
      setDraft('');
      setBaseline('');
      await refresh(path);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleDeleteDocument(): Promise<void> {
    if (selected === null || workspaceId === null) return;
    if (!window.confirm(`删除《${selected.title}》（${selected.path}）？此操作不能撤销。`)) return;
    await repo.deleteDocument(workspaceId, selected.path);
    setSelectedPath(null);
    setDraft('');
    setBaseline('');
    await refresh();
  }

  function exportBundle(kind: 'markdown' | 'json'): void {
    const stem = fileStem(session.title);
    if (kind === 'json') {
      const payload = { title: session.title, exportedAt: new Date().toISOString(), documents };
      downloadText(`${stem}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
      return;
    }
    const body = documents
      .map((doc) => `<!-- ${doc.path} -->\n\n${doc.content.trim()}\n`)
      .join('\n---\n\n');
    downloadText(`${stem}.md`, `# ${session.title}\n\n${body}`, 'text/markdown;charset=utf-8');
  }

  return (
    <>
      <div className="workspace-backdrop" onClick={onClose} role="presentation" />
      <aside className="workspace" aria-label="作品文档">
        <header className="workspace__header">
          <div>
            <div className="workspace__eyebrow">WORKSPACE</div>
            <h2>
              作品
              {workTitle !== '' && <span className="workspace__work-name">{workTitle}</span>}
            </h2>
          </div>
          <div className="workspace__header-actions">
            <button type="button" className="text-button" onClick={() => exportBundle('markdown')} title="导出全部文档为 Markdown">
              导出 MD
            </button>
            <button type="button" className="text-button" onClick={() => exportBundle('json')} title="导出全部文档为 JSON">
              导出 JSON
            </button>
            <button type="button" className="icon-button icon-button--light" aria-label="关闭作品面板" onClick={onClose}>
              <IconClose size={18} />
            </button>
          </div>
        </header>

        <div className="workspace__body">
          <div className="doc-list">
            <div className="doc-list__top">
              <span>文档 {documents.length}</span>
              <button type="button" className="doc-list__add" onClick={() => void handleCreateDocument()}>
                <IconPlus size={13} />
                新建
              </button>
            </div>
            <div className="doc-list__items">
              {workspaceId === null && (
                <div className="doc-list__empty">还没有绑定作品。用顶栏的作品菜单选择或新建一部。</div>
              )}
              {workspaceId !== null && documents.length === 0 && (
                <div className="doc-list__empty">还没有文档。和助手写一章，或自己新建一份。</div>
              )}
              {documents.map((doc) => (
                <button
                  type="button"
                  key={doc.path}
                  className={`doc-item${selected?.path === doc.path ? ' doc-item--active' : ''}`}
                  onClick={() => {
                    setSelectedPath(doc.path);
                    setNotice(null);
                  }}
                  title={doc.path}
                >
                  <span className="doc-item__title">{doc.title}</span>
                  <span className="doc-item__path">{doc.path}</span>
                </button>
              ))}
            </div>
          </div>

          <section className="doc-editor">
            {selected === null ? (
              <div className="doc-editor__empty">
                <div className="doc-editor__empty-mark">稿</div>
                <p>
                  {workspaceId === null
                    ? '这场对话还没有绑定作品。绑定或新建作品后，助手写出的框架、章节和设定会存在这里。'
                    : '这里会把助手写出的框架、章节和设定都存成 Markdown 文档，你可以直接改。'}
                </p>
              </div>
            ) : (
              <>
                <div className="doc-editor__meta">
                  <div>
                    <div className="doc-editor__title">{selected.title}</div>
                    <div className="doc-editor__path">{selected.path}</div>
                  </div>
                  <div className="doc-editor__status">
                    {dirty && <span className="doc-flag doc-flag--dirty">未保存</span>}
                    {externallyChanged && <span className="doc-flag">内容已更新</span>}
                    {notice !== null && <span className="doc-flag">{notice}</span>}
                  </div>
                </div>
                <textarea
                  className="doc-editor__textarea"
                  value={draft}
                  spellCheck={false}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    setNotice(null);
                  }}
                />
                <div className="doc-editor__footer">
                  <button type="button" className="text-button text-button--danger" onClick={() => void handleDeleteDocument()}>
                    <IconTrash size={13} />
                    删除文档
                  </button>
                  <span className="doc-editor__count">{countChars(draft)} 字</span>
                  <button
                    type="button"
                    className="button button--primary button--small"
                    disabled={!dirty || saving}
                    onClick={() => void handleSave()}
                  >
                    {saving ? '保存中…' : '保存修改'}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      </aside>
    </>
  );
}
