// 从 agy 会话的 transcript.jsonl 累加 token 用量。
// 每个模型响应步一行 JSON，带 input_tokens（未命中缓存的输入）、cache_read_tokens、output_tokens。
import { num } from './format.mjs';

export function accumulateTranscript(text) {
  const totals = { uncached: 0, cacheRead: 0, output: 0 };
  let steps = 0;
  for (const line of text.split('\n')) {
    // 先做廉价的子串判断：用户输入、工具输出这些行不必 JSON.parse
    if (!line.includes('"input_tokens"')) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;   // 最后一行可能还没写完
    }
    if (typeof rec.input_tokens !== 'number') continue;
    steps++;
    totals.uncached += rec.input_tokens;
    totals.cacheRead += num(rec.cache_read_tokens);
    totals.output += num(rec.output_tokens);
  }
  return steps ? totals : null;
}
