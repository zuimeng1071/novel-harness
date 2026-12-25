const BEARER_PATTERN = /\bBearer\s+[^\s"',;]+/gi;
const OPENAI_KEY_PATTERN = /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{8,}\b/g;

function clipChars(text: string, maxChars: number): string {
  const chars = Array.from(text);
  return chars.length <= maxChars ? text : `${chars.slice(0, maxChars).join('')}…`;
}

/** 脱敏外部错误文本中的配置密钥与常见令牌格式，避免回显到模型上下文/界面。 */
export function redactSecrets(text: string, secrets: readonly string[] = []): string {
  let next = text;
  for (const secret of secrets) {
    const value = secret.trim();
    if (value.length < 3) continue;
    next = next.split(value).join('***');
  }
  return next.replace(BEARER_PATTERN, 'Bearer ***').replace(OPENAI_KEY_PATTERN, 'sk-***');
}

/** 单行化并截断外部错误说明；在截断前先脱敏，避免半截密钥漏过。 */
export function summarizeExternalError(
  text: string,
  secrets: readonly string[] = [],
  maxChars = 300,
): string {
  const singleLine = redactSecrets(text, secrets).replace(/\s+/g, ' ').trim();
  return clipChars(singleLine, maxChars);
}
