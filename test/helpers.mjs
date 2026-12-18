// 测试工具：读 fixture、去 ANSI 转义
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

export const fixturePath = (name) => path.join(fixturesDir, name);

export const loadFixture = (name) => JSON.parse(fs.readFileSync(fixturePath(name), 'utf8'));

export const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
