// INPUT: 本机项目目录。OUTPUT: 同一项目的写入互斥，单个 JSON 文件原子替换。
// POS: 草稿编辑和纪元提交共用文件边界。TEST: ../tests/verifications.test.mjs S9、S10。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const encodeJson = value => JSON.stringify(value, null, 2) + '\n';

export function writeJsonAtomic(path, value, beforePublish, tmp = `${path}.tmp.${process.pid}`) {
  mkdirSync(dirname(path), { recursive: true });
  const text = encodeJson(value);
  writeFileSync(tmp, text, 'utf8');
  beforePublish?.();
  renameSync(tmp, path);
  return text;
}

function clearOwner(owner) {
  const tmp = join(owner, 'next.json');
  if (existsSync(tmp)) unlinkSync(tmp);
  rmdirSync(owner);
}

function reclaim(lock, project) {
  const [owner] = readdirSync(lock);
  if (!owner) return;
  const match = /^\.writer-(\d+)-[a-zA-Z0-9]+$/.exec(owner);
  if (!match) throw new Error(`项目 ${project} 的写入标记异常，请核对 ${lock}。`);
  try {
    process.kill(Number(match[1]), 0);
  } catch (err) {
    if (err.code !== 'ESRCH') throw err;
    return clearOwner(join(lock, owner));
  }
  throw new Error(`项目 ${project} 正在写入，请稍后重试。`);
}

// 非空目录整体取得写权。回收只移除死亡进程的唯一标记，不能误删后来者的锁。
function acquire(claim, lock) {
  for (;;) {
    try {
      renameSync(claim, lock);
      return;
    } catch (err) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(err.code)) throw err;
    }
    try {
      reclaim(lock, basename(dirname(lock)));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
}

export function withProjectLock(dir, write) {
  const lock = join(dir, '.writer');
  const claim = mkdtempSync(join(dir, `.writer-${process.pid}-`));
  const owner = basename(claim);
  mkdirSync(join(claim, owner));
  try {
    acquire(claim, lock);
    const tmp = join(lock, owner, 'next.json');
    try {
      return write((path, value, check) => writeJsonAtomic(path, value, check, tmp));
    } finally {
      renameSync(lock, claim);
    }
  } finally {
    clearOwner(join(claim, owner));
    rmdirSync(claim);
  }
}
