import { describe, expect, it } from 'vitest';
import packageJson from '../package.json';
import { APP_VERSION, AUTHOR_QQ, SOURCE_REPO_URL } from '../src/app/AboutSettings.js';

describe('about settings information', () => {
  it('shows the package version, Gitee source and the author QQ', () => {
    expect(APP_VERSION).toBe(packageJson.version);
    expect(SOURCE_REPO_URL).toBe('https://gitee.com/zuimeng1071/novel-harness');
    expect(AUTHOR_QQ).toBe('2450907441');
  });
});
