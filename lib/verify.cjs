'use strict';

// This module is deliberately synchronous and local. Neither the original rows
// nor user-provided column and group names belong in the summary sent to a model.
const MAX_ROWS = 50000;
const MAX_LEVELS = 20;
const DECIMAL = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;

function describe(metrics) {
  if (!Array.isArray(metrics?.sheets) || !metrics.sheets.length) {
    return {ok: false, error: '没有可用的本地数据副本，请重新导入表格并允许本机核验。'};
  }
  return {
    ok: true, note: metrics.note || '',
    sheets: metrics.sheets.map(({name, n, columns}) => ({
      name, n, columns: columns.map(({id, label, numeric, missing, invalid, levels, reason}) => ({
        id, label, numeric, missing, invalid,
        levels: Array.isArray(levels) && levels.length <= MAX_LEVELS ? [...levels] : [],
        reason: reason || ''
      }))
    }))
  };
}

function failure(error) { return {ok: false, error}; }

function text(value) {
  return (typeof value === 'string' || typeof value === 'number') ? String(value).trim() : '';
}

// Keep the original decimal digits until the final comparison. Computing a JS
// mean first would incorrectly make (0.1 + 0.2) / 2 strictly larger than 0.15.
function readDecimal(value) {
  const s = text(value);
  if (!s || s.length > 80 || !Number.isFinite(Number(s))) return null;
  const m = DECIMAL.exec(s);
  if (!m) return null;
  const fraction = m[3] || m[4] || '';
  const units = BigInt((m[2] || '0') + fraction);
  if (units === 0n) return {units: 0n, exponent: 0};
  if (Number(s) === 0) return null;
  const exponent = Number(m[5] || 0) - fraction.length;
  return {units: m[1] === '-' ? -units : units, exponent};
}

function toUnits(decimal, exponent) {
  return decimal.units * 10n ** BigInt(decimal.exponent - exponent);
}

// Denominators are at most MAX_ROWS². Thirty guard digits avoid division of
// giant integer mantissas in floating point and retain enough display digits.
function approximate(numerator, denominator, exponent) {
  const digits = numerator * 10n ** 30n / denominator;
  const value = Number(String(digits) + 'e' + (exponent - 30));
  return (Number.isFinite(value) && (value !== 0 || numerator === 0n)) ? value : null;
}

function compare(left, op, right) {
  switch (op) {
    case '>': return left > right;
    case '>=': return left >= right;
    case '<': return left < right;
    case '<=': return left <= right;
  }
}

function verify(metrics, rule = {}) {
  if (!metrics?.sheets?.length) return failure('没有本地数据副本，请导入 CSV 或 XLSX 并允许本机核验。');
  if (!rule || typeof rule !== 'object') return failure('请先设置核验规则。');
  const index = text(rule.sheet ?? 0);
  const sheet = /^\d+$/.test(index) ? metrics.sheets[Number(index)] : null;
  if (!sheet || !Array.isArray(sheet.columns)) return failure('指定的工作表不存在，请重新选择。');
  if (!Number.isInteger(sheet.n) || sheet.n < 1 || sheet.n > MAX_ROWS) {
    return failure('核验需要包含 1 至 50000 条数据的完整工作表。');
  }
  const op = rule.op === '≥' ? '>=' : rule.op === '≤' ? '<=' : rule.op;
  if (!['>', '>=', '<', '<='].includes(op)) return failure('请明确比较方向，仅支持 >、>=、< 或 <=。');
  const threshold = readDecimal(rule.threshold);
  if (!threshold) return failure('请明确填写一个有限的十进制阈值，不能留空或带单位。');
  const outcome = sheet.columns.find(c => c.id === rule.value);
  if (!outcome) return failure('请选择工作表中的数值列。');
  if (outcome.reason) return failure('数值列无法核验。' + outcome.reason);
  if (outcome.invalid > 0) {
    return failure('数值列含 ' + outcome.invalid + ' 个非空但无法识别的数值，请核对单位、缺失编码和格式。');
  }
  if (!Array.isArray(outcome.values) || outcome.values.length !== sheet.n) {
    return failure('未找到完整的数值列，无法通过预览或汇总统计反推原始数据。');
  }
  const grouped = rule.group !== undefined && rule.group !== null && rule.group !== '';
  let group;
  const a = text(rule.a), b = text(rule.b);
  if (grouped) {
    group = sheet.columns.find(c => c.id === rule.group);
    if (!group || group === outcome) return failure('请选择与数值列不同的组别列。');
    if (!a || !b || a === b) return failure('请指定两个不同且非空的组别，差值按 A 减 B 计算。');
    if (group.reason) return failure('组别列无法核验。' + group.reason);
    if (!Array.isArray(group.values) || group.values.length !== sheet.n) {
      return failure('缺少完整的组别列。请使用含 2 至 20 个不同组别的列。');
    }
    const levels = new Set(group.values.map(text).filter(Boolean));
    if (levels.size > MAX_LEVELS) return failure('组别超过 20 类，请先整理为明确的分组。');
    if (!levels.has(a) || !levels.has(b)) return failure('指定的组别 A 或 B 在当前工作表中不存在。');
  }

  const buckets = (grouped ? ['A', 'B'] : ['全部']).map(label => ({label, n: 0, missing: 0, sum: 0n}));
  let exponent = threshold.exponent, missingGroup = 0, otherGroup = 0;
  for (let i = 0; i < sheet.n; i++) {
    const raw = outcome.values[i];
    const blank = raw === null || (typeof raw === 'string' && !raw.trim());
    const value = blank ? null : readDecimal(raw);
    if (!blank && !value) return failure('数值列包含非数值、超出范围的数字或不支持的格式。请检查后重新导入。');
    let bucket = buckets[0];
    if (grouped) {
      const key = text(group.values[i]);
      if (!key) { missingGroup++; continue; }
      if (key !== a && key !== b) { otherGroup++; continue; }
      if (key === b) bucket = buckets[1];
    }
    if (blank) { bucket.missing++; continue; }
    if (value.exponent < exponent) {
      const factor = 10n ** BigInt(exponent - value.exponent);
      for (const item of buckets) item.sum *= factor;
      exponent = value.exponent;
    }
    bucket.n++;
    bucket.sum += toUnits(value, exponent);
  }
  for (const bucket of buckets) {
    const scope = grouped ? bucket.label + ' 组' : '选定数值列';
    if (!bucket.n) return failure(scope + '没有有效数值，不能计算均值。');
    if (bucket.n < 2) return failure(scope + '仅有 1 条有效记录。为避免均值泄露单条数据，暂不输出核验结果。');
  }
  const [first, second] = buckets;
  let numerator = first.sum, denominator = BigInt(first.n);
  if (grouped) {
    numerator = first.sum * BigInt(second.n) - second.sum * BigInt(first.n);
    denominator *= BigInt(second.n);
  }
  const estimate = approximate(numerator, denominator, exponent);
  const groups = buckets.map(({label, n, missing, sum}) => ({
    label, n, missing, mean: approximate(sum, BigInt(n), exponent)
  }));
  if (estimate === null || groups.some(g => g.mean === null)) return failure('均值或差值超出可显示范围，请统一更换计量单位。');
  const pass = compare(numerator, op, toUnits(threshold, exponent) * denominator);
  const n = groups.reduce((total, g) => total + g.n, 0);
  const missing = groups.reduce((total, g) => total + g.missing, 0);
  const excluded = otherGroup + missingGroup;
  const limitations = [
    '仅对当前样本逐行等权计算，未检验统计显著性、总体效应、因果关系或假设真伪。',
    '请核对单位、编码和重复记录。阈值若依据已知结果制定或修改，应标明为探索性。'
  ];
  if (missing || missingGroup) limitations.push('缺失值未插补，排除缺失记录可能引入偏差。');
  if (grouped) limitations.push('两组对比未进行配对、加权、基线或混杂因素校正。');
  const info = groups.map(g => (grouped ? g.label + ' 组' : '样本') +
    '有效 ' + g.n + ' 条，数值缺失 ' + g.missing + ' 条，均值 ' + g.mean + '。').join('');
  const detail = grouped ? '组别缺失 ' + missingGroup + ' 条，其他组 ' + otherGroup +
    ' 条，均未纳入。均值差（A−B）为 ' + estimate + '。' : '';
  const summary = '本地描述性核验共 ' + sheet.n + ' 条记录。' + info + detail +
    '按未舍入值判断，' + (grouped ? '均值差' : '均值') + ' ' + op + ' ' + text(rule.threshold) +
    ' 的条件' + (pass ? '满足' : '未满足') + '。仅描述本样本，不作显著性或因果推断。';
  return {ok: true, pass, estimate, n, missing, excluded, missingGroup, otherGroup, groups, summary, limitations};
}

module.exports = {describe, verify};
