export type PlanCommand =
  | { kind: 'activate' }
  | { kind: 'deactivate' }
  | { kind: 'activate_and_send'; message: string };

/** 解析 `/plan ...`：只有完全等于 off 才退出；其余非空后缀作为要连同计划模式一起发送的消息。 */
export function parsePlanCommand(input: string): PlanCommand | null {
  const text = input.trim();
  if (!/^\/plan(?:\s|$)/.test(text)) return null;
  const rest = text.slice('/plan'.length).trim();
  if (rest === '') return { kind: 'activate' };
  if (rest === 'off') return { kind: 'deactivate' };
  return { kind: 'activate_and_send', message: rest };
}

/** 返回错误文案；合法返回 null。 */
export function validatePlanMarkdown(plan: string): string | null {
  const text = plan.trim();
  if (text === '') return '计划内容不能为空';
  if (!/^#{1,6}\s+\S/.test(text)) return '计划必须是 Markdown，且以 # 标题开头';
  return null;
}

export const PLAN_POLICY = `## 计划模式（当前生效）
你现在处于计划模式：先探索、再设计，最后把完整计划呈交作者批准；批准前不要执行计划。
- 只能读取作品文档、附件与故事上下文；write_document / write_chapter / create_work / switch_work 在本模式下会被拒绝。
- 先查清事实（需要时调用 get_story_context、read_document、read_attachment、list_attachments），再用 Markdown 写一份可执行计划：以 \`# 标题\` 开头，写清目标、已知依据、分步行动、将修改或创建的文件、验收方式与主要风险。
- 通过 \`exit_plan_mode\` 提交完整计划，然后停止本轮，等待作者批准或反馈；不要继续修改作品，也不要自行假设已获批准。
- 作者反馈修改意见或要求继续规划时，修订计划并再次调用 \`exit_plan_mode\`；作者批准后的下一轮才会解除计划模式并开始执行。`;

export const PLAN_EXIT_TOOL_DESCRIPTION =
  '在计划模式中把完整计划提交给作者审阅；plan 必须是 Markdown 且以 # 标题开头。提交后等待作者批准（批准前本轮不要继续执行或写入作品）。';
