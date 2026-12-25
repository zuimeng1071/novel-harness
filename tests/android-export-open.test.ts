import { describe, expect, it } from 'vitest';
import {
  openExportedFile,
  parseNativeSaveResult,
  viewMimeForExport,
} from '../src/app/WorkspacePanel.js';
import type { AndroidFileBridge } from '../src/platform/android-env.js';

describe('Android export open-with bridge contract', () => {
  it('parses the new JSON save result and keeps legacy ok/error strings working', () => {
    expect(
      parseNativeSaveResult('{"ok":true,"path":"/storage/Download/书.docx","uri":"content://media/1"}'),
    ).toEqual({ ok: true, location: '/storage/Download/书.docx', uri: 'content://media/1' });
    expect(parseNativeSaveResult('{"ok":false,"message":"磁盘已满"}')).toEqual({
      ok: false,
      message: '磁盘已满',
    });
    expect(parseNativeSaveResult('ok:/storage/Download/a.txt')).toEqual({
      ok: true,
      location: '/storage/Download/a.txt',
      uri: null,
    });
    expect(parseNativeSaveResult('error:没有权限')).toEqual({ ok: false, message: '没有权限' });
    expect(parseNativeSaveResult('')).toEqual({ ok: false, message: '导出失败' });
  });

  it('uses the real docx MIME and text/plain fallbacks for text-like exports', () => {
    expect(viewMimeForExport('docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(viewMimeForExport('txt')).toBe('text/plain');
    expect(viewMimeForExport('md')).toBe('text/plain');
    expect(viewMimeForExport('json')).toBe('text/plain');
  });

  it('calls the openFile bridge with the saved content URI and view MIME', () => {
    const calls: Array<{ uri: string; mime: string }> = [];
    const bridge: AndroidFileBridge = {
      saveFile: () => 'ok',
      openFile: (uri, mime) => {
        calls.push({ uri, mime });
        return 'ok';
      },
    };
    expect(openExportedFile(bridge, 'content://media/1', 'text/plain')).toBeNull();
    expect(calls).toEqual([{ uri: 'content://media/1', mime: 'text/plain' }]);
  });

  it('surfaces a readable error when no app can open the file or the bridge throws', () => {
    const noHandler: AndroidFileBridge = {
      saveFile: () => 'ok',
      openFile: () => 'error:没有可用于打开该文件的应用',
    };
    expect(openExportedFile(noHandler, 'content://media/1', 'text/plain')).toBe(
      '没有可用于打开该文件的应用',
    );
    const throwing: AndroidFileBridge = {
      saveFile: () => 'ok',
      openFile: () => {
        throw new Error('原生桥异常');
      },
    };
    expect(openExportedFile(throwing, 'content://media/1', 'text/plain')).toBe('原生桥异常');
    expect(openExportedFile(undefined, 'content://media/1', 'text/plain')).toBe(
      '当前设备不支持打开文件',
    );
  });
});
