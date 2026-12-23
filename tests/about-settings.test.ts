import { describe, expect, it } from 'vitest';
import packageJson from '../package.json';
import {
  APP_VERSION,
  AUTHOR_QQ,
  GITEE_REPO_URL,
  GITHUB_REPO_URL,
} from '../src/app/AboutSettings.js';

describe('about settings information', () => {
  it('shows the package version, Gitee/GitHub sources and the author QQ', () => {
    expect(APP_VERSION).toBe(packageJson.version);
    expect(GITEE_REPO_URL).toBe('https://gitee.com/zuimeng1071/novel-harness');
    expect(GITHUB_REPO_URL).toBe('https://github.com/zuimeng1071/novel-harness');
    expect(AUTHOR_QQ).toBe('2450907441');
  });
});
