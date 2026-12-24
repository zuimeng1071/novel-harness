import { useState } from 'react';
import { IconChevronLeft } from '../icons.js';
import {
  PLUGIN_DEFINITIONS,
  type PluginSettingsMap,
  type RegisteredPlugin,
} from './registry.js';
import './plugins.css';

export interface PluginsSettingsProps {
  /** 设置弹窗里的插件草稿映射；本组件只编辑草稿，不直接读写存储。 */
  values: PluginSettingsMap;
  onChange: (next: PluginSettingsMap) => void;
}

function valueOf(values: PluginSettingsMap, plugin: RegisteredPlugin): unknown {
  return values[plugin.id] ?? plugin.normalize(undefined);
}

interface PluginSwitchProps {
  plugin: RegisteredPlugin;
  checked: boolean;
  onChange: (enabled: boolean) => void;
}

function PluginSwitch({ plugin, checked, onChange }: PluginSwitchProps) {
  return (
    <label className="plugin-switch" title={checked ? `关闭${plugin.name}` : `开启${plugin.name}`}>
      <input
        type="checkbox"
        className="switch"
        role="switch"
        checked={checked}
        aria-label={`启用「${plugin.name}」插件`}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

interface PluginDetailProps {
  plugin: RegisteredPlugin;
  values: PluginSettingsMap;
  onChange: (next: PluginSettingsMap) => void;
  onBack: () => void;
}

export function PluginDetail({ plugin, values, onChange, onBack }: PluginDetailProps) {
  const value = valueOf(values, plugin);
  const active = plugin.isEnabled(value);
  const Icon = plugin.Icon;
  const ConfigPanel = plugin.ConfigPanel;

  function setEnabled(enabled: boolean): void {
    onChange({ ...values, [plugin.id]: plugin.setEnabled(value, enabled) });
  }

  return (
    <div className="plugins-detail">
      <button type="button" className="plugin-detail__back" onClick={onBack}>
        <IconChevronLeft size={15} />
        插件
      </button>
      <header className="plugin-detail__head">
        <span className="plugin-detail__icon">
          <Icon size={22} />
        </span>
        <div className="plugin-detail__title">
          <h3>{plugin.name}</h3>
          <p>{plugin.summary}</p>
        </div>
        <PluginSwitch plugin={plugin} checked={active} onChange={setEnabled} />
      </header>
      <div className="plugin-detail__panel">
        <ConfigPanel value={value} onChange={(next) => onChange({ ...values, [plugin.id]: next })} />
      </div>
    </div>
  );
}

/** 设置里的「插件」页：内置插件列表（图标、名称、摘要、开关）与插件配置子页。 */
export function PluginsSettings({ values, onChange }: PluginsSettingsProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = PLUGIN_DEFINITIONS.find((plugin) => plugin.id === selectedId) ?? null;

  if (selected !== null) {
    return (
      <PluginDetail
        plugin={selected}
        values={values}
        onChange={onChange}
        onBack={() => setSelectedId(null)}
      />
    );
  }

  function togglePlugin(plugin: RegisteredPlugin, enabled: boolean): void {
    const current = valueOf(values, plugin);
    const next = plugin.setEnabled(current, enabled);
    onChange({ ...values, [plugin.id]: next });
    // 开启但配置尚不完整（如缺少 API Key）：直接进入配置子页补填。
    if (enabled && !plugin.isEnabled(next)) setSelectedId(plugin.id);
  }

  return (
    <div className="plugins-settings">
      <header className="plugins-settings__head">
        <span className="plugins-settings__eyebrow">PLUGINS</span>
        <h3>插件</h3>
        <p>按需启用和配置扩展能力。</p>
      </header>
      <section aria-labelledby="builtin-plugins-title">
        <h4 id="builtin-plugins-title" className="plugins-settings__section-title">
          内置插件
        </h4>
        <div className="plugin-list">
          {PLUGIN_DEFINITIONS.map((plugin) => {
            const value = valueOf(values, plugin);
            const active = plugin.isEnabled(value);
            const Icon = plugin.Icon;
            return (
              <div
                className={`plugin-row${active ? ' plugin-row--active' : ''}`}
                key={plugin.id}
              >
                <button
                  type="button"
                  className="plugin-row__main"
                  aria-label={`配置插件 ${plugin.name}`}
                  onClick={() => setSelectedId(plugin.id)}
                >
                  <span className="plugin-row__icon">
                    <Icon size={19} />
                  </span>
                  <span className="plugin-row__text">
                    <strong>{plugin.name}</strong>
                    <span>{plugin.summary}</span>
                  </span>
                </button>
                <PluginSwitch
                  plugin={plugin}
                  checked={active}
                  onChange={(enabled) => togglePlugin(plugin, enabled)}
                />
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
