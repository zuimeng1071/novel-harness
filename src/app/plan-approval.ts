/** 批准计划后的首轮是否需要还原待审阅计划：未启动，或启动后以 API 错误/异常结束都算失败。 */
export function shouldRestorePlanAfterApproval(execution: {
  started: boolean;
  observed: boolean;
  failed: boolean;
}): boolean {
  return !execution.started || (execution.observed && execution.failed);
}
