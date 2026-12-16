import DOMPurify from 'dompurify';
import { marked } from 'marked';

/** 聊天区安全渲染 Markdown：marked 转 HTML，DOMPurify 清洗后注入。 */
export function renderMarkdown(text: string): string {
  const rendered = marked.parse(text, { async: false, gfm: true, breaks: true }) as string;
  return DOMPurify.sanitize(rendered, { USE_PROFILES: { html: true } });
}
