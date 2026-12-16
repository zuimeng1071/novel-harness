import { useEffect, useState } from 'react';
import type { ModelSettings } from '../core/types.js';
import { DEFAULT_MODEL_SETTINGS } from '../core/types.js';
import { parseCustomHeaders } from '../core/agent.js';
import { IconClose } from './icons.js';

interface SettingsDialogProps {
  open: boolean;
  settings: ModelSettings;
  onClose: () => void;
  onSave: (settings: ModelSettings) => Promise<void> | void;
}

export function SettingsDialog({ open, settings, onClose, onSave }: SettingsDialogProps) {
  const [draft, setDraft] = useState<ModelSettings>(settings);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(settings);
    setError(null);
  }, [open, settings]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const update = <K extends keyof ModelSettings>(key: K, value: ModelSettings[K]): void => {
    setDraft((previous) => ({ ...previous, [key]: value }));
  };

  async function handleSave(): Promise<void> {
    const baseUrl = draft.baseUrl.trim();
    if (baseUrl === '') {
      setError('请填写 Base URL，例如 https://api.deepseek.com/v1');
      return;
    }
    try {
      const parsed = new URL(baseUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('unsupported');
      }
    } catch {
      setError('Base URL 必须是 http:// 或 https:// 开头的完整地址');
      return;
    }
    if (draft.model.trim() === '') {
      setError('请填写模型名');
      return;
    }
    try {
      parseCustomHeaders(draft.headersJson);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave({
        baseUrl,
        apiKey: draft.apiKey.trim(),
        model: draft.model.trim(),
        headersJson: draft.headersJson.trim(),
      });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="modal settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="modal__header">
          <div>
            <div className="modal__eyebrow">MODEL CONNECTION</div>
            <h2 id="settings-title">模型设置</h2>
          </div>
          <button type="button" className="icon-button icon-button--light" aria-label="关闭设置" onClick={onClose}>
            <IconClose size={18} />
          </button>
        </div>
        <div className="modal__body">
          <label className="field">
            <span className="field__label">Base URL</span>
            <input
              name="baseUrl"
              value={draft.baseUrl}
              placeholder={DEFAULT_MODEL_SETTINGS.baseUrl}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => update('baseUrl', event.target.value)}
            />
            <span className="field__hint">OpenAI 兼容接口的根地址，会自动拼接 /chat/completions。</span>
          </label>
          <label className="field">
            <span className="field__label">API Key</span>
            <input
              name="apiKey"
              type="password"
              value={draft.apiKey}
              placeholder="sk-..."
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => update('apiKey', event.target.value)}
            />
            <span className="field__hint">只保存在这台设备的本地存储，不会写进日志或导出文件。</span>
          </label>
          <label className="field">
            <span className="field__label">模型名</span>
            <input
              name="model"
              value={draft.model}
              placeholder="deepseek-chat"
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => update('model', event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field__label">自定义请求头（可选）</span>
            <textarea
              name="headersJson"
              value={draft.headersJson}
              rows={3}
              spellCheck={false}
              placeholder={'{\n  "X-Route": "novel"\n}'}
              onChange={(event) => update('headersJson', event.target.value)}
            />
            <span className="field__hint">JSON 对象；只在发请求时带上（例如网关的路由头）。留空即可。</span>
          </label>
          <p className="settings-note">不发送 temperature 等采样参数，使用模型默认设置。</p>
          {error !== null && <div className="form-error" role="alert">{error}</div>}
        </div>
        <div className="modal__footer">
          <button type="button" className="button button--ghost" onClick={onClose}>取消</button>
          <button type="button" className="button button--primary" disabled={saving} onClick={() => void handleSave()}>
            {saving ? '正在保存…' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
}
