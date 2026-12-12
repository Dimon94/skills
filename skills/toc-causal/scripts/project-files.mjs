// INPUT: 本机项目目录。OUTPUT: 同一项目的写入互斥，单个 JSON 文件原子替换。
// POS: 草稿编辑和纪元提交共用文件边界。TEST: ../tests/verifications.test.mjs S9、S10。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const encodeJson = value => JSON.stringify(value, null, 2) + '\n';

// 以实际文件归属识别当前和被替代的纪元，不依赖调用方配置的知识库根目录。
export function frozenEpoch(path) {
  if (!existsSync(dirname(path))) return null;
  const file = existsSync(path) ? realpathSync.native(path) : join(realpathSync.native(dirname(path)), basename(path));
  const dir = dirname(file);
  if (basename(dirname(dir)) !== 'epochs' || !/^epoch-\d{3,}$/.test(basename(dir))) return null;
  const pDir = dirname(dirname(dir));
  if (!existsSync(join(pDir, 'index.json')) && !existsSync(join(dir, 'record.json'))) return null;
  return { pDir, epochId: basename(dir), file };
}

// 图编辑和自选输出不能占用纪元文件。硬链接没有唯一的实际路径。
export function assertWritableOutput(path) {
  const epoch = frozenEpoch(path);
  if (epoch) throw new Error(`项目 ${basename(epoch.pDir)} 的 ${epoch.epochId} 只读，请编辑草稿 ${join(epoch.pDir, 'draft', 'graph.json')} 或另选输出路径。`);
  if (statSync(path, { throwIfNoEntry: false })?.nlink > 1) {
    throw new Error(`${path} 有多个硬链接，无法确认原件归属。请使用独立副本或项目草稿。`);
  }
}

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
