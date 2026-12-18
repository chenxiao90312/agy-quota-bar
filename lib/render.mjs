// 视图模型 → statusline 文本：始终 3 行，放不下时右栏降级、再放不下截断。纯函数，不做任何 I/O。
import { C, color, displayWidth, fmtTokens, formatDuration, renderBar, truncateWidth } from './format.mjs';

const dim = (text) => color(C.dim, text);
const SEP = ` ${dim('|')} `;

function renderHeader(v, width) {
  const head = color(C.green, `${v.user}@${v.host}`);
  if (!v.dir) return head;
  const branch = v.branch ? ` ${color(C.cyan, `(${v.branch})`)}` : '';
  const maxDir = width - displayWidth(head) - 1 - displayWidth(branch);
  return `${head} ${color(C.yellow, shortenPath(v.dir, maxDir))}${branch}`;
}

// 放不下时从左裁掉路径的前几段，保证分支名可见
function shortenPath(dir, maxCells) {
  if (displayWidth(dir) <= maxCells) return dir;
  const parts = dir.split('/');
  while (parts.length > 1) {
    parts.shift();
    const candidate = `…/${parts.join('/')}`;
    if (displayWidth(candidate) <= maxCells) return candidate;
  }
  return `…${truncateLeft(dir, maxCells - 1)}`;
}

function truncateLeft(text, maxCells) {
  if (maxCells <= 0) return '';
  const chars = [...text];
  let end = chars.length;
  let w = 0;
  while (end > 0 && w + displayWidth(chars[end - 1]) <= maxCells) {
    w += displayWidth(chars[end - 1]);
    end--;
  }
  return chars.slice(end).join('');
}

function renderUsage(buckets) {
  if (!buckets) return dim('--');
  return buckets.map((b) => {
    const countdown = formatDuration(b.resetInSeconds);
    return `${dim(b.label)} ${renderBar(b.used)}${countdown ? ` ${dim(countdown)}` : ''}`;
  }).join('  ');
}

function renderCtx(ctx) {
  return `${fmtTokens(ctx.tokens)}(${ctx.pct === null ? '--' : ctx.pct}%)`;
}

// transcript 累加 → "385k in:300k/350k(85%) out:35k"；transcript 不可用时 payload 只给得出累计输出
function renderSession(session, payloadOutput) {
  if (session) {
    const prompt = session.uncached + session.cacheRead;
    const hitRate = prompt > 0 ? Math.floor((session.cacheRead * 100) / prompt) : 0;
    const used = fmtTokens(prompt + session.output);
    return `${used} in:${fmtTokens(session.cacheRead)}/${fmtTokens(prompt)}(${hitRate}%) out:${fmtTokens(session.output)}`;
  }
  return payloadOutput > 0 ? `out:${fmtTokens(payloadOutput)}` : dim('--');
}

// 右栏的紧凑形式：Usage 只留第一桶（5h），Session 只留累计输出
function compactUsage(usage) {
  return usage && usage.length ? renderUsage(usage.slice(0, 1)) : dim('--');
}

function compactSession(session, payloadOutput) {
  const out = session ? session.output : payloadOutput;
  return out > 0 ? `out:${fmtTokens(out)}` : dim('--');
}

// 每行是「左栏 | 右栏」，左栏按最宽的对齐。整行放不下时右栏换成紧凑形式，再放不下只留左栏。
// 始终一行，左栏也放不下时由 render 截断：agent-deck 只允许 statusline 占 3 行
function layoutRows(rows, width) {
  const leftWidth = Math.max(...rows.map(([left]) => displayWidth(left)));
  const lines = [];
  for (const [left, right, compactRight] of rows) {
    const padded = left + ' '.repeat(leftWidth - displayWidth(left));
    const joined = `${padded}${SEP}${right}`;
    if (displayWidth(joined) <= width) {
      lines.push(joined);
      continue;
    }
    const compact = `${padded}${SEP}${compactRight}`;
    lines.push(displayWidth(compact) <= width ? compact : padded.trimEnd());
  }
  return lines;
}

export function render(v, session) {
  const width = v.width ?? Infinity;
  const lines = [
    renderHeader(v, width),
    ...layoutRows([
      [`${dim('Model:')} ${color(C.blue, v.model)}`, `${dim('Usage:')} ${renderUsage(v.usage)}`, `${dim('Usage:')} ${compactUsage(v.usage)}`],
      [`${dim('Ctx:')} ${renderCtx(v.ctx)}`, `${dim('Session:')} ${renderSession(session, v.payloadOutput)}`, `${dim('Session:')} ${compactSession(session, v.payloadOutput)}`],
    ], width),
  ];
  return lines.map((line) => truncateWidth(line, width));
}
