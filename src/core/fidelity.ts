export const FIDELITY_MIN_WORD_RATIO = 0.97;
export const FIDELITY_MAX_WORD_RATIO = 1.01;
export const FIDELITY_END_HOOK_MAX_CHARS = 160;
export const FIDELITY_MAX_FACTS = 20;
export const FIDELITY_FACT_MAX_CHARS = 120;

export type FidelityViolationCode =
  | 'original_empty'
  | 'empty_revised'
  | 'word_count'
  | 'numeric_facts'
  | 'protected_terms'
  | 'required_facts'
  | 'end_hook';

export interface FidelityViolation {
  code: FidelityViolationCode;
  message: string;
}

export interface FidelityFactsReport {
  originalNumbers: Record<string, number>;
  revisedNumbers: Record<string, number>;
  missingNumbers: string[];
  addedNumbers: string[];
  missingProtectedTerms: string[];
  missingRequiredFacts: string[];
}

export interface FidelityCheckResult {
  ok: boolean;
  originalChars: number;
  revisedChars: number;
  /** 改稿字数 / 原稿字数；原稿为空时为 0。 */
  ratio: number;
  endHook: { original: string; revised: string; preserved: boolean };
  facts: FidelityFactsReport;
  violations: FidelityViolation[];
}

function stringChars(text: string): number {
  return Array.from(text).length;
}

/**
 * 提取阿拉伯数字事实并做规范化（去千分位、10.0→10），用于多重集比较。
 * 明确边界：不解析中文数词；中文数词改写不在自动冻结范围内。
 */
export function extractNumericFacts(text: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const match of text.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)) {
    const value = Number(match[0].replace(/,/g, ''));
    if (!Number.isFinite(value)) continue;
    const key = String(value);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * 章末钩子 = 最后一个非空段落，去空白后取末尾至多 160 字。
 * 保真要求改稿的这个尾部片段与原稿完全一致（逐字、含标点）。
 */
export function extractEndHook(text: string): string {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((paragraph) => normalizeWhitespace(paragraph))
    .filter((paragraph) => paragraph !== '');
  const last = paragraphs[paragraphs.length - 1] ?? '';
  const chars = Array.from(last);
  return chars.length <= FIDELITY_END_HOOK_MAX_CHARS
    ? chars.join('')
    : chars.slice(-FIDELITY_END_HOOK_MAX_CHARS).join('');
}

function missingCounts(original: Record<string, number>, revised: Record<string, number>): string[] {
  return Object.keys(original)
    .filter((key) => (original[key] ?? 0) > (revised[key] ?? 0))
    .sort((left, right) => Number(left) - Number(right));
}

/**
 * 确定性保真校验（纯函数、只读）：字数比例 97%–101%、阿拉伯数字事实冻结、
 * 原稿中出现的受保护称谓（人物名/别名）不得丢失、调用方指定事实必须逐字保留、
 * 章末钩子（最后一段末尾至多 160 字）逐字守恒。
 * 不判断语义质量/文风，也不识别中文数词与未登记的新专名。
 */
export function checkChapterFidelity(input: {
  original: string;
  revised: string;
  protectedTerms?: readonly string[];
  facts?: readonly string[];
}): FidelityCheckResult {
  const original = input.original.replace(/\r\n?/g, '\n');
  const revised = input.revised.replace(/\r\n?/g, '\n');
  const originalChars = stringChars(original);
  const revisedChars = stringChars(revised);
  const ratio = originalChars === 0 ? 0 : revisedChars / originalChars;
  const originalNumbers = extractNumericFacts(original);
  const revisedNumbers = extractNumericFacts(revised);
  const missingNumbers = missingCounts(originalNumbers, revisedNumbers);
  const addedNumbers = missingCounts(revisedNumbers, originalNumbers);
  const protectedTerms = [...new Set((input.protectedTerms ?? []).map((term) => term.trim()).filter((term) => term !== ''))];
  const missingProtectedTerms = protectedTerms.filter(
    (term) => original.includes(term) && !revised.includes(term),
  );
  const requiredFacts = [...new Set((input.facts ?? []).map((fact) => normalizeWhitespace(fact)).filter((fact) => fact !== ''))];
  const normalizedRevised = normalizeWhitespace(revised);
  const missingRequiredFacts = requiredFacts.filter((fact) => !normalizedRevised.includes(fact));
  const originalHook = extractEndHook(original);
  const revisedHook = extractEndHook(revised);
  const endHookPreserved = originalHook !== '' && originalHook === revisedHook;
  const violations: FidelityViolation[] = [];

  if (original.trim() === '') {
    violations.push({ code: 'original_empty', message: '原稿为空，无法做保真校验' });
  }
  if (revised.trim() === '') {
    violations.push({ code: 'empty_revised', message: '改写稿不能为空' });
  }
  if (original.trim() !== '' && revised.trim() !== '') {
    if (ratio < FIDELITY_MIN_WORD_RATIO - 1e-9 || ratio > FIDELITY_MAX_WORD_RATIO + 1e-9) {
      violations.push({
        code: 'word_count',
        message: `字数比例 ${(ratio * 100).toFixed(2)}% 超出允许范围 ${(FIDELITY_MIN_WORD_RATIO * 100).toFixed(0)}%–${(FIDELITY_MAX_WORD_RATIO * 100).toFixed(0)}%（原稿 ${originalChars} 字，改稿 ${revisedChars} 字）`,
      });
    }
  }
  if (missingNumbers.length > 0 || addedNumbers.length > 0) {
    const parts: string[] = [];
    for (const value of missingNumbers) {
      parts.push(`原稿数字 ${value} 出现 ${originalNumbers[value]} 次，改稿只有 ${revisedNumbers[value] ?? 0} 次`);
    }
    for (const value of addedNumbers) {
      parts.push(`改稿新增原稿没有的数字 ${value}（${revisedNumbers[value]} 次）`);
    }
    violations.push({ code: 'numeric_facts', message: `数字事实不一致：${parts.join('；')}` });
  }
  if (missingProtectedTerms.length > 0) {
    violations.push({
      code: 'protected_terms',
      message: `原稿中的受保护称谓在改稿中丢失：${missingProtectedTerms.map((term) => `「${term}」`).join('、')}`,
    });
  }
  if (missingRequiredFacts.length > 0) {
    violations.push({
      code: 'required_facts',
      message: `指定必须保留的事实缺失：${missingRequiredFacts.map((fact) => `「${fact}」`).join('、')}`,
    });
  }
  if (original.trim() !== '' && revised.trim() !== '' && !endHookPreserved) {
    violations.push({
      code: 'end_hook',
      message: `章末钩子未逐字保持：原稿结尾「${originalHook}」，改稿结尾「${revisedHook}」`,
    });
  }
  return {
    ok: violations.length === 0,
    originalChars,
    revisedChars,
    ratio,
    endHook: { original: originalHook, revised: revisedHook, preserved: endHookPreserved },
    facts: {
      originalNumbers,
      revisedNumbers,
      missingNumbers,
      addedNumbers,
      missingProtectedTerms,
      missingRequiredFacts,
    },
    violations,
  };
}
