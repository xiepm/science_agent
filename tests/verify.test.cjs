'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { describe, verify } = require('../lib/verify.cjs');

const sample = (values, groups = []) => ({
  sheets: [{ n: values.length, columns: [
    { id: 'score', values }, { id: 'group', values: groups }
  ] }]
});

test('均值比较保留原始十进制精度', () => {
  const data = sample(['0.1', '0.2']);
  const rule = { value: 'score', threshold: '0.15', op: '>' };
  assert.equal(verify(data, rule).pass, false);
  assert.equal(verify(data, { ...rule, op: '>=' }).pass, true);
  assert.equal(verify(data, { ...rule, threshold: '' }).ok, false);
});

test('按 A 减 B 计算，分开统计缺失值与排除的其他组', () => {
  const data = sample([5, null, 7, 2, 4, 99], ['甲', '甲', '甲', '乙', '乙', '丙']);
  const rule = { value: 'score', group: 'group', a: '甲', b: '乙', threshold: '2', op: '>' };
  const result = verify(data, rule);
  assert.equal(result.estimate, 3);
  assert.equal(result.pass, true);
  assert.deepEqual([result.n, result.missing, result.excluded], [4, 1, 1]);
  assert.equal(verify(data, { ...rule, a: '乙', b: '甲' }).estimate, -3);
  assert.equal(verify(data, { ...rule, b: '丙' }).ok, false);
});

test('界面摘要不含原始记录，也不能作为原始数据执行核验', () => {
  const summary = describe(sample([1, 2, 3]));
  assert.equal(summary.ok, true);
  assert.ok(summary.sheets[0].columns.every(column => !('values' in column)));
  assert.equal(verify(summary, { value: 'score', op: '>', threshold: '1' }).ok, false);
});
