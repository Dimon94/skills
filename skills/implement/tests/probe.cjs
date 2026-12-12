// 复制到临时 Git 仓库。仓外的 x 模拟批准人漏列的输入，runs 只供测试计数。
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const [, , scenario, root] = process.argv;
fs.appendFileSync(path.join(root, 'runs'), scenario + '\n');
let input = 1, seen = 1, ok = true;
switch (scenario) {
  case 'K':
  case 'different':
    input = fs.readFileSync(path.join(root, 'x'), 'utf8');
    if (input === 'C') throw Error('无报告');
    if (input === 'kill') process.kill(process.ppid, 'SIGKILL');
    ok = scenario === 'different' || input === 'A';
    break;
  case 'dep':
    seen = require(path.join(root, 'dep.cjs'));
    ok = seen === 1;
    break;
  case 'clock':
    seen = Date.now();
    break;
  case 'external':
    seen = { locator: 'turn/42', observed: 'stopped' };
    break;
  case 'fail':
    ok = false;
    break;
  case 'P':
    execFileSync('git', ['status']);
    break;
  case 'Q':
    seen = spawnSync('git', ['status']).status;
    ok = seen === 0;
    break;
  case 'move':
    execFileSync('git', ['-C', path.join(root, 'repo'), 'commit', '--allow-empty', '-qm', 'move']);
}
console.log(JSON.stringify({ scenario, cases: [{ input, seen, ok }] }));
process.exitCode = ok ? 0 : 1;
