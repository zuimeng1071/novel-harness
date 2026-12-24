import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SettingsDialog } from '../src/app/SettingsDialog.js';
import { createDefaultModelCatalog } from '../src/core/model-catalog.js';
import { DEFAULT_GENERATION_PREFERENCES, normalizeGenerationPreferences } from '../src/core/preferences.js';

function renderSettings(cacheControl: boolean): string {
  const catalog = createDefaultModelCatalog(100);
  catalog.connections[0]!.cacheControl = cacheControl;
  return renderToStaticMarkup(
    createElement(SettingsDialog, {
      open: true,
      catalog,
      preferences: normalizeGenerationPreferences(DEFAULT_GENERATION_PREFERENCES),
      repo: null,
      onClose: () => undefined,
      onSave: () => undefined,
    }),
  );
}

describe('connection cache_control setting', () => {
  it('renders an off-by-default manual switch with gateway guidance', () => {
    const html = renderSettings(false);
    expect(html).toContain('主动写缓存（cache_control）');
    expect(html).toContain('aria-label="主动写缓存（cache_control）"');
    expect(html).toContain('仅在网关支持 cache_control 时开启。');
    expect(html).toContain('aria-label="查看说明：主动写缓存说明"');
    expect(html).not.toContain('checked=""');
  });

  it('shows the switch checked when the connection opted in', () => {
    expect(renderSettings(true)).toContain('checked=""');
  });
});
