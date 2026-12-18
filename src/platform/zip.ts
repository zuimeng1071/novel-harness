/** 当前运行环境允许解压的 ZIP 条目上限（单条解压后字节数）。 */
function describeLimit(maxBytes: number): string {
  return `${Math.round(maxBytes / 1024 / 1024)} MB`;
}

/**
 * 用浏览器/Node 的 DecompressionStream 解压 raw deflate 流，并在读取过程中强制大小上限，
 * 防止伪造 ZIP 头声明的解压尺寸绕过限制导致一次性缓冲超大内存。
 * throws Error：环境不支持、数据损坏或超限时抛出给调用方转为导入警告。
 */
export async function inflateRawWithCap(compressed: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前环境不支持解压该 ZIP（缺少 DecompressionStream）');
  }
  const copy = compressed.buffer.slice(
    compressed.byteOffset,
    compressed.byteOffset + compressed.byteLength,
  ) as ArrayBuffer;
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`ZIP 条目解压后超过 ${describeLimit(maxBytes)} 上限`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}
