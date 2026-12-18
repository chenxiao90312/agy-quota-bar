// agy statusline payload（StatusLineData）→ 渲染用的视图模型。纯函数，不做任何 I/O。
import { num } from './format.mjs';

// Claude / GPT 系模型共用 "3p" 组额度，其余模型按 Gemini 组处理
const THIRD_PARTY_MODEL = /claude|gpt|openai/i;
const WINDOWS = [['5h', '5h'], ['7d', 'weekly']];

// 重置倒计时（秒）：优先用 payload 给的剩余秒数，其次由 reset_time 推算；已过期或未知返回 null
function resetInSeconds(bucket, now) {
  if (num(bucket.reset_in_seconds) > 0) return Math.round(bucket.reset_in_seconds);
  const resetAt = Date.parse(bucket.reset_time || '');
  if (Number.isNaN(resetAt) || resetAt <= now) return null;
  return Math.round((resetAt - now) / 1000);
}

function buildUsage(quota, group, now) {
  if (!quota || typeof quota !== 'object') return null;
  const buckets = [];
  for (const [label, suffix] of WINDOWS) {
    const bucket = quota[`${group}-${suffix}`];
    if (!bucket || bucket.disabled) continue;
    // remaining_fraction 带 omitempty：缺失即 0（额度已耗尽）
    const remaining = typeof bucket.remaining_fraction === 'number' ? bucket.remaining_fraction : 0;
    buckets.push({
      label,
      used: Math.round(Math.max(0, Math.min(100, (1 - remaining) * 100))),
      resetInSeconds: resetInSeconds(bucket, now),
    });
  }
  return buckets.length ? buckets : null;
}

export function buildView(data, { user = '', host = '', now = Date.now() } = {}) {
  const d = data && typeof data === 'object' ? data : {};
  const model = d.model || {};
  const cw = d.context_window || {};
  const isThirdParty = THIRD_PARTY_MODEL.test(`${model.id || ''} ${model.display_name || ''}`);
  const size = num(cw.context_window_size);

  return {
    user,
    host,
    dir: d.workspace?.current_dir || d.cwd || '',
    model: model.display_name || model.id || 'unknown',
    vcsType: d.vcs?.type || null,
    branch: d.vcs?.branch || null,
    ctx: { tokens: num(cw.total_input_tokens), pct: size > 0 ? Math.floor(num(cw.used_percentage)) : null },
    usage: buildUsage(d.quota, isThirdParty ? '3p' : 'gemini', now),
    payloadOutput: num(cw.total_output_tokens),
    transcriptPath: d.transcript_path || null,
    conversationId: d.conversation_id || d.session_id || '',
    width: num(d.terminal_width) > 0 ? Math.floor(num(d.terminal_width)) : null,
  };
}
