// 终端显示小工具：颜色、token 缩写、进度条、显示宽度。
// 缩写、进度条、倒计时的规则和 cc-quota-bar 相同，两边观感一致。

export const C = {
  reset: '\x1b[0m', dim: '\x1b[2m',
  green: '\x1b[32m', yellow: '\x1b[33m', red: '\x1b[31m', cyan: '\x1b[36m', blue: '\x1b[34m',
};

export const color = (code, text) => `${code}${text}${C.reset}`;

// 有限数值原样返回，其余（缺失 / null / NaN）按 0 处理
export const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// 999 / 61k / 9.4M
export function fmtTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + 'M';
  if (v >= 1000) return Math.floor(v / 1000) + 'k';
  return String(Math.floor(v));
}

// 剩余秒数 → 重置倒计时：44m / 3.7h / 4.7d。<=0 记为 now，未知返回空串
export function formatDuration(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '';
  if (seconds <= 0) return 'now';
  const min = seconds / 60;
  if (min < 60) return `${Math.floor(min)}m`;
  const h = min / 60;
  if (h < 24) return h.toFixed(1) + 'h';
  const d = h / 24;
  if (d < 10) return d.toFixed(1) + 'd';
  return `${Math.floor(d)}d`;
}

const BAR_WIDTH = 8;

export function colorByUsed(used) {
  return used >= 80 ? C.red : used >= 60 ? C.yellow : C.green;
}

// 已用百分比 → "██░░░░░░  23%"（8 格进度条 + 3 位百分比）
export function renderBar(used) {
  const u = Math.max(0, Math.min(100, used));
  const filled = Math.floor(u / (100 / BAR_WIDTH));
  const clr = colorByUsed(u);
  const fillPart = filled > 0 ? color(clr, '█'.repeat(filled)) : '';
  const emptyPart = filled < BAR_WIDTH ? color(C.dim, '░'.repeat(BAR_WIDTH - filled)) : '';
  return `${fillPart}${emptyPart} ${color(clr, `${Math.round(u).toString().padStart(3)}%`)}`;
}

// 东亚宽字符 / 全角字符在等宽终端里占 2 列。
// JS 正则不支持 East_Asian_Width 属性，只能按码点区间判断（升序、互不重叠）
const WIDE_RANGES = [
  [0x1100, 0x115f],   // 谚文字母
  [0x2e80, 0x303e],   // CJK 部首、注音符号
  [0x3041, 0x33ff],   // 假名、仓颉、CJK 兼容
  [0x3400, 0x4dbf],   // CJK 扩展 A
  [0x4e00, 0x9fff],   // CJK 统一表意文字
  [0xa000, 0xa4cf],   // 彝文
  [0xac00, 0xd7a3],   // 谚文音节
  [0xf900, 0xfaff],   // CJK 兼容表意文字
  [0xfe30, 0xfe6f],   // CJK 兼容形式
  [0xff00, 0xff60],   // 全角 ASCII、全角标点
  [0xffe0, 0xffe6],   // 全角符号
  [0x1f300, 0x1f64f], // emoji
  [0x1f900, 0x1f9ff],
  [0x20000, 0x3fffd], // CJK 扩展 B 及以后
];

function isWide(codePoint) {
  for (const [lo, hi] of WIDE_RANGES) {
    if (codePoint < lo) return false;
    if (codePoint <= hi) return true;
  }
  return false;
}

// SGR 颜色转义，不计列宽
const ANSI = /\x1b\[[0-9;]*m/g;

export function displayWidth(text) {
  let w = 0;
  for (const ch of text.replace(ANSI, '')) w += isWide(ch.codePointAt(0)) ? 2 : 1;
  return w;
}

// 一个 SGR 转义，或者一个码点
const CELL_OR_SGR = /\x1b\[[0-9;]*m|[\s\S]/gu;

// 超过 maxCells 列的部分换成省略号。SGR 转义不占列、原样保留，不会被切开；
// 截断处补一个 reset，颜色不会带到下一行
export function truncateWidth(text, maxCells) {
  if (maxCells <= 0) return '';
  if (displayWidth(text) <= maxCells) return text;
  let kept = '';
  let w = 0;
  for (const token of text.match(CELL_OR_SGR) ?? []) {
    if (token.charCodeAt(0) !== 0x1b) {
      const cw = isWide(token.codePointAt(0)) ? 2 : 1;
      if (w + cw > maxCells - 1) break; // 留 1 列给省略号
      w += cw;
    }
    kept += token;
  }
  const cut = kept.replace(/(?:\x1b\[[0-9;]*m)+$/, '') + '…';
  return kept.includes('\x1b') ? cut + C.reset : cut;
}
