'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

async function start(t) {
  // Let the OS pick a port. Only send requests after our own server reports ready.
  const socket = net.createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  const tmp = path.resolve(os.tmpdir());
  const root = fs.mkdtempSync(path.join(tmp, 'paperpilot-test-'));
  const data = path.join(root, 'projects');
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.cjs')], {
    windowsHide: true, cwd: root,
    env: {
      SystemRoot: process.env.SystemRoot,
      TMPDIR: root, TEMP: root, TMP: root, HOME: root, USERPROFILE: root,
      PILOT_PORT: String(port), PILOT_DATA: data,
      PILOT_CODEX: path.join(root, 'no-codex'), PILOT_PYTHON: path.join(root, 'no-python'),
      HTTPS_PROXY: origin // Skip Windows desktop proxy discovery in offline tests.
    }
  });
  const stopped = new Promise(resolve => child.once('close', resolve));
  t.after(async () => {
    child.kill();
    await stopped;
    assert.equal(path.dirname(root), tmp);
    assert.ok(path.basename(root).startsWith('paperpilot-test-'));
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  let output = '';
  child.stderr.on('data', chunk => { output += chunk; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Server did not start: ' + output)), 15000);
    child.once('error', reject);
    child.once('close', () => { clearTimeout(timer); reject(Error('Server exited: ' + output)); });
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.includes('PaperPilot ' + origin)) { clearTimeout(timer); resolve(); }
    });
  });
  const get = async (url, status = 200, init = {}) => {
    const r = await fetch(origin + url, { ...init, signal: AbortSignal.timeout(5000) });
    assert.equal(r.status, status, url + ' returned ' + r.status);
    return r;
  };
  const post = async (pid, action, fields = {}, status = 200) => {
    const r = await get('/api/do', status, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pilot': 'local' },
      body: JSON.stringify({ pid, action, ...fields })
    });
    const value = await r.json();
    if (status !== 200) assert.ok(value.error);
    return value.project;
  };
  return { get, post, data };
}

test('本地工作台，无模型、无 Python、仅使用临时项目', async t => {
  const { get, post, data } = await start(t);
  const snapshot = await (await get('/api/snapshot')).json();
  const id = snapshot.project.id;
  const upload = (pid, name, text, extra = {}) => post(pid, 'upload', {
    name, content: Buffer.from(text).toString('base64'), ...extra
  });

  await t.test('健康检查、静态资源和新项目', async () => {
    assert.equal((await (await get('/api/health')).json()).app, 'PaperPilot');
    assert.equal(snapshot.modelStatus, '未检测到 Codex');
    assert.equal(snapshot.all.length, 1);
    assert.ok(fs.existsSync(path.join(data, id, 'project.json')));
    const html = await (await get('/')).text();
    const assets = Array.from(html.matchAll(/(?:src|href)="(\/[^"]+)"/g), m => m[1]);
    for (const url of ['/app.js', '/style.css', '/cycles.js', '/map-ui.js', '/roadmap-svg.js']) {
      assert.ok(assets.includes(url), url);
    }
    for (const url of new Set(assets)) assert.ok((await (await get(url)).text()).trim(), url);
    await get('/missing-file', 404);
    assert.equal((await (await get('/api/job?pid=' + id)).json()).job, null);
  });

  await t.test('导入两种题录，合并 DOI，保留旧稿并导出引文', async () => {
    await upload(id, 'sample.ris', 'TY  - JOUR\nTI  - 示例题录\nDO  - 10.0000/DEMO.A\nER  -');
    const p = await upload(id, 'sample.bib', '@article{a,title={Demo},doi={10.0000/demo.a},year=2020}');
    assert.equal(p.refs.length, 1);
    assert.equal(p.refs[0].year, '2020');
    const stage = 'draft';
    await post(id, 'body', { stage, body: '草稿 [S1]' });
    const edited = await post(id, 'body', { stage, body: '修订版' });
    const restored = await post(id, 'restore', { key: edited.versions[0].key });
    assert.equal(restored.steps.draft.body, '草稿 [S1]');
    const md = await (await get('/api/export?pid=' + id + '&stage=draft&fmt=md')).text();
    assert.match(md, /示例题录/);
    assert.match(md, /10\.0000\/demo\.a/);
  });

  await t.test('证据须明确选用，撤回后原确认失效', async () => {
    const { id: pid } = await post(id, 'create', { title: '核对示例' });
    const stage = 'analysis';
    const p = await upload(pid, 'note.txt', '模拟记录', { role: 'evidence' });
    assert.equal(p.docs[0].enabled, false);
    await post(pid, 'body', { stage, body: '演示结论' });
    await post(pid, 'approve', { stage }, 400);
    await post(pid, 'item', { id: 'D1', enabled: true });
    assert.equal((await post(pid, 'approve', { stage })).steps.analysis.approved, true);
    assert.equal((await post(pid, 'item', { id: 'D1', enabled: false })).steps.analysis.approved, false);
    await post(pid, 'cycle', { mode: 'metric', rounds: 1, focus: '示例', doc: 'D1' }, 400);
  });

  await t.test('不同项目可以使用相同材料编号，内容独立', async () => {
    const a = await post(id, 'create', { title: '示例甲' });
    const b = await post(id, 'create', { title: '示例乙' });
    const read = async pid => (await (await get('/api/document?pid=' + pid + '&id=D1')).json()).text;
    await upload(a.id, 'sample.md', '甲');
    await get('/api/document?pid=' + b.id + '&id=D1', 400);
    await upload(b.id, 'sample.md', '乙');
    assert.equal(await read(a.id), '甲');
    assert.equal(await read(b.id), '乙');
  });

  await t.test('路线图验证、版本冲突与历史恢复', async () => {
    const map = { title: '演示路线', rows: [
      { label: '起点', nodes: ['问题'] }, { label: '任务', nodes: ['甲', '乙'], join: 'parallel' }
    ] };
    await post(id, 'saveMap', { map }, 400);
    map.rows[1].join = 'all';
    const base = (await post(id, 'saveMap', { map })).roadmap.id;
    map.title = '新版';
    await post(id, 'saveMap', { map, base });
    await post(id, 'saveMap', { map, base }, 400);
    assert.equal((await post(id, 'restoreMap', { id: base })).roadmap.title, '演示路线');
  });
});
