import type { SessionMode } from '../core/types.js';
import { SKILLS } from '../core/modes.js';

export function Welcome({ onPickMode }: { onPickMode: (mode: SessionMode) => void }) {
  const skills = Object.values(SKILLS);
  return (
    <div className="welcome">
      <div className="welcome__eyebrow">NOVEL HARNESS</div>
      <h1 className="welcome__title">今天想写点什么？</h1>
      <p className="welcome__lead">
        一个专注小说的写作 harness。从脑洞到成稿，选一个起点，剩下的我们边聊边写。
      </p>
      <div className="welcome__grid">
        {skills.map((skill, index) => (
          <button
            type="button"
            className="mode-card"
            key={skill.id}
            onClick={() => onPickMode(skill.id)}
          >
            <span className="mode-card__index">0{index + 1}</span>
            <span className="mode-card__label">{skill.label}</span>
            <span className="mode-card__tagline">{skill.tagline}</span>
            <span className="mode-card__hint">{skill.hint}</span>
          </button>
        ))}
      </div>
      <p className="welcome__footnote">也可以直接输入你的想法，不用先选模式。设定、记忆和文风都在「作品」里，随时可改。</p>
    </div>
  );
}
