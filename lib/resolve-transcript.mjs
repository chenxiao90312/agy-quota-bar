// payload 的 transcript_path 指向桌面版的应用目录（~/.gemini/antigravity/brain/...），
// 而 CLI 会话的 transcript 实际落在 ~/.gemini/antigravity-cli/brain/...。
// 所以原路径之外，再给出同一根目录下其它应用目录里的同名相对路径，由调用方逐个探测。
import path from 'node:path';

export function transcriptCandidates(transcriptPath, listAppDirs) {
  if (!transcriptPath) return [];
  const m = /^(.+)[/\\]([^/\\]+)[/\\](brain[/\\].+)$/.exec(transcriptPath);
  if (!m) return [transcriptPath];
  const [, root, appDir, rest] = m;
  let siblings = [];
  try {
    siblings = listAppDirs(root).filter((d) => d !== appDir).sort();
  } catch {}
  return [transcriptPath, ...siblings.map((d) => path.join(root, d, rest))];
}
