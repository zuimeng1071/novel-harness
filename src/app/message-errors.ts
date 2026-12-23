const UNBOUND_WORK_PATTERN = /还没有绑定作品|未绑定作品|没有绑定作品|未绑定任何作品/;

/** 判断错误文本是否表示当前会话尚未绑定作品（用于展示绑定 CTA 而不是技术工具名）。 */
export function isUnboundWorkError(text: string | null | undefined): boolean {
  return typeof text === 'string' && UNBOUND_WORK_PATTERN.test(text);
}

/** 未绑定作品的工具/模型报错改写成作者可读文案；其它错误原样返回。 */
export function authorFriendlyError(text: string): string {
  if (isUnboundWorkError(text)) {
    return '当前对话还没有绑定作品。请先新建一部作品或选择已有作品，再继续写作。';
  }
  return text;
}
