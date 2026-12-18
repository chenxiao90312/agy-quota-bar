import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { accumulateTranscript } from '../lib/transcript.mjs';
import { transcriptCandidates } from '../lib/resolve-transcript.mjs';
import { fixturePath } from './helpers.mjs';

const sample = fs.readFileSync(fixturePath('transcript-sample.jsonl'), 'utf8');

// 样例里 3 个模型步：(17308, 0, 509) (2480, 311403, 132) (3061, 311834, 901)
const EXPECTED = { uncached: 22849, cacheRead: 623237, output: 1542 };

test('accumulateTranscript：按模型步累加未命中输入 / 缓存命中 / 输出', () => {
  assert.deepEqual(accumulateTranscript(sample), EXPECTED);
});

test('accumulateTranscript：没有模型步时返回 null', () => {
  assert.equal(accumulateTranscript(''), null);
  assert.equal(accumulateTranscript(`${sample.split('\n')[0]}\n`), null);
});

test('accumulateTranscript：容忍还没写完的最后一行', () => {
  assert.deepEqual(accumulateTranscript(`${sample}{"step_index":6,"source":"MODEL","input_tokens":999,`), EXPECTED);
});

test('accumulateTranscript：input_tokens 不是数值的记录不计入', () => {
  assert.equal(accumulateTranscript('{"input_tokens":"17308"}\n{"input_tokens":null}\n'), null);
});

const PAYLOAD_PATH = '/Users/demo/.gemini/antigravity/brain/c1/.system_generated/logs/transcript.jsonl';

test('transcriptCandidates：payload 路径优先，其后是同一根目录下的兄弟应用目录', () => {
  const listAppDirs = () => ['config', 'antigravity', 'antigravity-cli', 'sandbox'];
  assert.deepEqual(transcriptCandidates(PAYLOAD_PATH, listAppDirs), [
    PAYLOAD_PATH,
    '/Users/demo/.gemini/antigravity-cli/brain/c1/.system_generated/logs/transcript.jsonl',
    '/Users/demo/.gemini/config/brain/c1/.system_generated/logs/transcript.jsonl',
    '/Users/demo/.gemini/sandbox/brain/c1/.system_generated/logs/transcript.jsonl',
  ]);
});

test('transcriptCandidates：路径为空时没有候选', () => {
  assert.deepEqual(transcriptCandidates('', () => ['antigravity-cli']), []);
});

test('transcriptCandidates：路径里没有 brain 段时只返回原路径', () => {
  assert.deepEqual(transcriptCandidates('/tmp/other/transcript.jsonl', () => ['antigravity-cli']), ['/tmp/other/transcript.jsonl']);
});

test('transcriptCandidates：列不出兄弟目录时只返回原路径', () => {
  const failing = () => { throw new Error('EACCES'); };
  assert.deepEqual(transcriptCandidates(PAYLOAD_PATH, failing), [PAYLOAD_PATH]);
});
