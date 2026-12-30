/* Pure client-side export. Positions are absolute so removing groups never moves a shape. */
(() => {
  'use strict'
  const SVG = 'http://www.w3.org/2000/svg'
  const BLACK = '#000000', CN = 'SimSun', EN = 'Times New Roman'
  const FONT = 22, LINE = 29, PAD = 12, GAP = 18, STAGE_GAP = 26
  const themes = new Map([
    ['teal', ['#C5E4DB', '#F4FAF8']],
    ['blue', ['#CADFF5', '#F4F8FD']],
    ['warm', ['#F4D9B4', '#FFF9F0']],
    ['mono', ['#FFFFFF', '#FFFFFF']]
  ])
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', {granularity: 'word'}) : null
  const even = n => 2 * Math.ceil(n / 2)
  const round = n => Math.round(n * 100) / 100

  function element(parent, name, attributes, text) {
    const node = document.createElementNS(SVG, name)
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value))
    if (text !== undefined) node.textContent = text
    if (parent) parent.appendChild(node)
    return node
  }

  function clean(value, limit, where) {
    const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : ''
    if (!text || text.length > limit * 2 || Array.from(text).length > limit)
      throw new Error(where + '请填写 1～' + limit + ' 个字符。')
    if (/[\u0000-\u0008\u000b-\u001f\ud800-\udfff\ufffe\uffff]/u.test(text))
      throw new Error(where + '含有无法导出的控制字符。')
    return text.replace(/\t/g, ' ').replace(/\n(?:[ ]*\n)+/g, '\n')
  }

  function validate(map) {
    if (!Array.isArray(map?.rows) || map.rows.length < 2 || map.rows.length > 10)
      throw new Error('请设置 2～10 个研究阶段。')
    return Array.from(map.rows, (row, i) => {
      const where = '第 ' + (i + 1) + ' 阶段'
      if (!Array.isArray(row?.nodes) || row.nodes.length < 1 || row.nodes.length > 4)
        throw new Error(where + '请保留 1～4 个节点。')
      const parallel = i > 0 && row.join === 'parallel'
      if (parallel && map.rows[i - 1].nodes.length !== row.nodes.length)
        throw new Error(where + '与上一阶段的节点数不同，请改为汇总连接或调整节点数。')
      return {
        parallel,
        label: clean(row.label, 10, where + '名称'),
        nodes: Array.from(row.nodes, (n, j) => clean(n, 62, where + '第 ' + (j + 1) + ' 个节点'))
      }
    })
  }

  // A separate run for each script, but only one editable text per box.
  function metrics() {
    const context = document.createElement('canvas').getContext('2d')
    const cache = new Map()
    function width(value, family) {
      const key = family + '|' + value
      if (!cache.has(key)) {
        context.font = FONT + 'px "' + family + '"'
        cache.set(key, context.measureText(value).width)
      }
      return cache.get(key)
    }
    function runs(value) {
      return (value.match(/[ -~]+|[^ -~]+/gu) || []).map(part => {
        const family = /^[ -~]/.test(part) ? EN : CN
        return {part, family, width: width(part, family)}
      })
    }
    const measure = parts => parts.reduce((sum, run) => sum + run.width, 0)

    // Balance successive lines. Keep Latin words, figures and Chinese punctuation
    // intact when possible, while allowing unusually long identifiers to wrap.
    function wrap(str, target) {
      const chars = Array.from(str)
      const n = chars.length
      const prefix = [0]
      for (const ch of chars) {
        prefix.push(prefix[prefix.length - 1] + width(ch, /^[ -~]/.test(ch) ? EN : CN))
      }
      if (prefix[n] <= target) return [str]
      const breaks = new Set()
      if (segmenter) for (const word of segmenter.segment(str)) breaks.add(word.index)
      const offsets = [0]
      for (const c of chars) offsets.push(offsets[offsets.length - 1] + c.length)
      const cost = Array(n + 1).fill(Infinity), next = Array(n)
      cost[n] = 0
      for (let i = n - 1; i >= 0; i--) {
        for (let j = i + 1; j <= n; j++) {
          const w = prefix[j] - prefix[i]
          if (w > target + .1 && j > i + 1) break
          let penalty = 1 + 2 * (1 - w / target) ** 2
          if (j < n) {
            const a = chars[j - 1], b = chars[j]
            if (/[（(《【「“‘［]/.test(a) || /[）)》】」”’，。；、：？！％,.!?;:%\] ]/.test(b)) penalty += 4
            if (/[A-Za-z0-9_]/.test(a) && /[A-Za-z0-9_]/.test(b)) penalty += 4
            if ((/[0-9]/.test(a) && b === '.') || (a === '.' && /[0-9]/.test(b))) penalty += 4
            if (/[=≤≥]/.test(a + b)) penalty += 2
            if (!breaks.has(offsets[j])) penalty += .18
          }
          if (cost[j] + penalty < cost[i]) {
            cost[i] = cost[j] + penalty
            next[i] = j
          }
        }
      }
      const lines = []
      for (let i = 0; i < n; i = next[i]) lines.push(chars.slice(i, next[i]).join(''))
      return lines
    }

    return (value, count) => {
      const isLabel = !count
      const lines = value.split('\n').flatMap(str => {
        const limit = [6, 28, 18, 14, 11][count] * FONT
        const cap = Math.max(limit, FONT * Math.ceil(measure(runs(str)) / FONT / (isLabel ? 2 : 4)))
        return wrap(str, cap)
      }).map(str => {
        const parts = runs(str)
        return {parts, width: measure(parts)}
      })
      const longest = Math.max(...lines.map(line => line.width))
      const minWidth = isLabel ? 3 * FONT : (count === 1 ? 8 : 5) * FONT
      return {
        lines, w: even(Math.max(minWidth, longest) + (isLabel ? 24 : 32)),
        h: 50 + (lines.length - 1) * LINE
      }
    }
  }

  function layout(rows) {
    const measure = metrics()
    const tracks = []
    let labelWidth = 0
    for (const row of rows) {
      row.stage = measure(row.label, 0)
      labelWidth = Math.max(labelWidth, row.stage.w)
      row.cells = row.nodes.map(n => measure(n, row.nodes.length))
      // Only consecutive, explicitly parallel rows share their column centres.
      if (!row.parallel) tracks.push({cols: row.cells.map(() => 0)})
      row.track = tracks[tracks.length - 1]
      row.cells.forEach((cell, i) => {
        row.track.cols[i] = Math.max(row.track.cols[i], cell.w)
      })
    }
    for (const track of tracks) {
      const max = Math.max(...track.cols)
      // Even out minor differences without making every box match a long branch.
      track.cols = track.cols.map(w => max - w <= FONT * 2 ? max : w)
      track.w = track.cols.reduce((sum, w) => sum + w, 0) + GAP * (track.cols.length - 1)
    }
    const core = Math.max(...tracks.map(t => t.w))
    const origin = PAD + labelWidth + STAGE_GAP
    let y = PAD
    rows.forEach((row, i) => {
      if (i > 0) {
        const m = rows[i - 1].cells.length, n = row.cells.length
        y += row.parallel || m + n === 2 ? 32 : m > 1 && n > 1 ? 56 : 40
      }
      const height = Math.max(row.stage.h, ...row.cells.map(n => n.h))
      row.top = y
      row.bottom = y + height
      const cy = y + height / 2
      Object.assign(row.stage, {cx: PAD + labelWidth / 2, cy, w: labelWidth, h: height})
      let x = origin + (core - row.track.w) / 2
      row.cells.forEach((cell, j) => {
        const col = row.track.cols[j]
        cell.cx = x + col / 2
        cell.cy = cy
        cell.w = Math.min(row.cells.length === 1 ? core : col, cell.w + (row.cells.length === 1 ? 88 : 60))
        cell.h = Math.min(height, cell.h + LINE)
        x += col + GAP
      })
      y += height
    })
    return {width: origin + core + PAD, height: y + PAD, mid: origin + core / 2}
  }

  function drawBox(svg, id, cell, fill) {
    const {cx, cy, w, h, lines} = cell
    const group = element(svg, 'g', {id, 'data-object-type': 'text-box'})
    element(group, 'rect', {
      id: id + '-rect', x: cx - w / 2, y: cy - h / 2, width: w, height: h,
      fill, stroke: BLACK, 'stroke-width': 1.7
    })
    const format = {'font-size': FONT, 'font-weight': 'normal', 'font-family': CN,
      'text-anchor': 'start', fill: BLACK, stroke: 'none'}
    const y0 = cy - LINE * (lines.length - 1) / 2 + FONT * .34
    const text = element(group, 'text', {
      id: id + '-text', x: round(cx - lines[0].width / 2), y: round(y0), ...format
    })
    text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
    lines.forEach((line, l) => {
      let x = cx - line.width / 2
      for (const run of line.parts) {
        element(text, 'tspan', {
          ...format, 'font-family': run.family, x: round(x), y: round(y0 + LINE * l),
          style: 'font-size:' + FONT + 'px;white-space:pre'
        }, run.part)
        x += run.width
      }
    })
  }

  function connect(svg, prev, row, mid, index) {
    const from = prev.cells, to = row.cells
    function link(suffix, d, tip) {
      const id = 'route-' + index + '-' + suffix
      const group = element(svg, 'g', {id, 'data-object-type': 'connector'})
      element(group, 'path', {
        id: id + '-line', d, stroke: BLACK, 'stroke-width': 1.9,
        'stroke-linejoin': 'miter', 'stroke-linecap': 'butt', fill: 'none'
      })
      if (tip) {
        const x = tip.cx, y = tip.cy - tip.h / 2
        element(group, 'path', {
          id: id + '-head', d: 'M' + x + ' ' + y + 'l-5.5 -11h11Z',
          fill: BLACK, stroke: 'none'
        })
      }
    }
    const down = (target, y, j) => link('in-' + (j + 1),
      'M' + target.cx + ' ' + y + 'V' + (target.cy - target.h / 2 - 7), target)
    const bottom = cell => cell.cy + cell.h / 2
    if (row.parallel || from.length === 1 && to.length === 1) {
      to.forEach((cell, j) => down(cell, bottom(from[j]), j))
      return
    }
    const both = from.length > 1 && to.length > 1
    const collect = prev.bottom + (both ? 16 : 17)
    const split = both ? row.top - 22 : collect
    from.forEach((cell, j) => link('out-' + (j + 1), 'M' + cell.cx + ' ' + bottom(cell) + 'V' + collect))
    function rail(cells, y, name) {
      link(name, 'M' + Math.min(mid, cells[0].cx) + ' ' + y + 'H' + Math.max(mid, cells[cells.length - 1].cx))
    }
    if (from.length > 1) rail(from, collect, 'merge')
    if (both) link('trunk', 'M' + mid + ' ' + collect + 'V' + split)
    if (to.length > 1) rail(to, split, 'split')
    to.forEach((cell, j) => down(cell, split, j))
  }

  function render(map) {
    const rows = validate(map)
    const {width, height, mid} = layout(rows)
    const [labelFill, nodeFill] = themes.get(map.theme) || themes.get('teal')
    const svg = element(null, 'svg', {
      width, height, viewBox: '0 0 ' + width + ' ' + height,
      version: '1.1', role: 'img', 'aria-label': '研究技术路线'
    })
    element(svg, 'desc', {}, '从上往下阅读，左侧为阶段标签。文字编辑需要宋体（SimSun）和 Times New Roman。')
    element(svg, 'path', {
      id: 'paper', d: 'M0 0H' + width + 'V' + height + 'H0Z', fill: '#FFFFFF', stroke: 'none'
    })
    rows.forEach((row, i) => {
      if (i) connect(svg, rows[i - 1], row, mid, i)
    })
    rows.forEach((row, i) => {
      const id = 'stage-' + (i + 1)
      drawBox(svg, id, row.stage, labelFill)
      row.cells.forEach((cell, j) => drawBox(svg, id + '-node-' + (j + 1), cell, nodeFill))
    })
    return new XMLSerializer().serializeToString(svg)
  }
  window.RoadmapSVG = Object.freeze({render})
})()
