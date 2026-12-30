'use strict';
window.MapUI = (() => {
  const colors = [['teal', '青绿'], ['blue', '浅蓝'], ['warm', '暖橙'], ['mono', '黑白']];
  const scales = [100, 125, 150, 200, 250, 300];
  const states = new Map();
  const count = text => (text || '').length;
  const hasMaterials = () => p.docs?.some(d => d.enabled && ['note','source','evidence'].includes(d.role));
  const key = () => 'pilot-map-' + p.id;
  const glyph = (action, label, name, disabled = false, cls = '') =>
    `<button type="button" class="mini ${cls}" data-action="map-${action}" aria-label="${esc(label)}" title="${esc(label)}" ${disabled ? 'disabled' : ''}>${icon(name,16)}</button>`;
  const action = (a, label, ic, cls = 'small') => btn('map-' + a, label, ic, cls);
  const main = (a, label, ic) => action(a, label, ic, 'primary');
  const tone = (a, label, ic) => action(a, label, ic, 'soft');
  const when = map => map?.at ? dt(map.at) : '';
  const title = map => map?.title || '技术路线图';
  const source = map => [map.source, when(map)].filter(Boolean).join(' · ');
  const stat = map => `${map.rows.length} 个阶段 · ${map.rows.reduce((sum, r) => sum + r.nodes.length, 0)} 个节点`;
  let editor, viewer, frame;
  function state() {
    if (!states.has(p.id)) {
      let saved;
      try { saved = JSON.parse(sessionStorage.getItem(key())); } catch {}
      const x = {input: '', cycle: undefined, stage: undefined, draft: null, ...saved};
      if (!Array.isArray(x.draft?.map?.rows)) x.draft = null;
      states.set(p.id, x);
    }
    return states.get(p.id);
  }
  function persist() {
    const {input, cycle, stage, draft} = state();
    try { sessionStorage.setItem(key(), JSON.stringify({input,cycle,stage,draft})); }
    catch { /* The in-memory copy survives tab changes even when storage is disabled. */ }
  }
  function fromCycle(id) {
    if ($('modal').open) close();
    const x = state();
    x.cycle = id;
    x.open = true;
    persist();
    reflow('map');
    if (tab === 'map') $('mapInput')?.focus({preventScroll:true});
  }
  function generation() {
    const x = state(), cycles = p.cycles || [];
    const work = steps.filter(s => p.steps?.[s.id]?.body);
    if (!cycles.some(c => c.id === x.cycle) && x.cycle !== '') x.cycle = cycles[0]?.id || '';
    if (x.stage !== '' && !work.some(s => s.id === x.stage)) x.stage = work.some(s => s.id === step) ? step : '';
    const project = p.topic || p.interest;
    const cycleOptions = cycles.map(c => [c.id,`第 ${c.round} 轮 · ${(c.question || when(c)).slice(0,48)}`]);
    const stepOptions = work.map(s => [s.id,s.name]);
    return `<details class="card mp-generate" id="mapSource" ${x.open ?? !p.roadmap ? 'open' : ''}>
      <summary>${icon('Sparkles',18)}${p.roadmap ? '根据研究材料重新生成' : '用研究内容生成'}${icon('ChevronDown',16)}</summary>
      <div class="mp-material">
        ${project ? `<p class="mp-topic"><span>当前课题</span>${esc(project)}</p>` : ''}
        ${work.length || cycles.length ? `<div class="mp-sources">
          ${work.length ? '<div>'+choose('mapStep','重点参考的步骤',[['','综合已有步骤'], ...stepOptions], x.stage)+'</div>' : ''}
          ${cycles.length ? '<div>'+choose('mapCycle','研究循环',[['','不指定轮次'], ...cycleOptions], x.cycle)+'</div>' : ''}
        </div>` : ''}
        <div class="split mp-label"><label for="mapInput">研究段落或绘图要求${project || work.length || cycles.length || hasMaterials() ? '（选填）' : ''}</label><small id="mapCount">${count(x.input)} / 12000</small></div>
        <textarea id="mapInput" rows="${p.roadmap ? 3 : 5}" placeholder="可直接粘贴研究方案。例如，先整理文献，随后并行开展问卷与访谈，最后交叉核对两类证据。">${esc(x.input)}</textarea>
        <div class="split mp-wrap"><small>助手将结合项目、已有步骤和所选材料绘图。请先移除敏感信息。</small>
        ${job ? '' : main('generate', p.roadmap ? '生成新版' : '生成技术路线图','Sparkles')}</div>
      </div></details>`;
  }
  function snapshot(map) {
    const raw = RoadmapSVG.render(map);
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(raw);
  }
  function image(map) {
    try {
      return `<img class="mp-art" draggable="false" src="${esc(snapshot(map))}" alt="${esc(title(map)+'，'+stat(map))}">`;
    } catch(e) { return `<div class="notice error" role="alert">${esc(e.message)}</div>`; }
  }
  function exportsBar() {
    return `<div class="actions">${tone('svg','可编辑 SVG','FileCode')}${tone('png','高清 PNG','Download')}</div>`;
  }
  function board(map) {
    return `<section class="card mp-board">
      <div class="split mp-wrap mp-boardTop"><div><h2>${esc(title(map))}</h2><small>${esc([stat(map),source(map)].filter(Boolean).join('　'))}</small></div>
      <div class="actions">${action('view','放大预览','Eye')}${main('edit','编辑路线图','PencilLine')}</div></div>
      <button type="button" class="mp-view" data-action="map-view" title="放大预览">${image(map)}</button>
      ${map.notes ? `<details class="mp-notes"><summary>绘图说明</summary><p>${esc(map.notes)}</p></details>` : ''}
      <div class="split mp-wrap mp-export">${exportsBar()}<small>编辑 SVG 需安装宋体和 Times New Roman。用 Office 转为形状后请核对版式。</small></div>
    </section>`;
  }
  function pending() {
    if (!state().draft) return '';
    return `<div class="notice"><span>有一份未保存的路线图草稿。</span>${action('discard','放弃','','small')}${action('resume','继续编辑','PencilLine','soft')}</div>`;
  }
  function html() {
    const x = state();
    if (x.mapId !== p.roadmap?.id) {
      if (x.mapId !== undefined || x.generating) x.open = false;
      x.generating = false;
      x.mapId = p.roadmap?.id;
    }
    const notice = job ? `<div class="running split"><div class="actions"><i class="spinner"></i><span data-progress>${esc(job.msg)}</span></div>${action('stop','停止','Square')}</div>`
      : p.logs?.[0]?.type === 'error' ? `<div class="notice error">${esc(p.logs[0].msg)}</div>` : '';
    return `<div class="mp-page">
      <div class="split title"><h1>技术路线图</h1><div class="actions">${p.maps?.length ? action('history','历史版本','History') : ''}${tone('new','手动创建','Plus')}</div></div>
      <p class="sub">按阶段梳理研究任务，标出并行工作和汇总环节。</p>
      <div id="mapPending">${pending()}</div>${notice}${generation()}
      ${p.roadmap ? board(p.roadmap) : `<div class="rowhelp">${icon('Network',20)}<div><b>还没有完整方案？</b><p>从研究问题、已有材料或一段方法描述开始。生成后可逐层改写节点、调整连线和配色，再导出 SVG 或 PNG。</p></div></div>`}
    </div>`;
  }
  function pop(label, content, foot = '', mode = '') {
    const d = $('modal');
    d.innerHTML = `<div class="mp-dialog ${mode}"><div class="modalTop split"><h2 id="mapDialogTitle">${esc(label)}</h2>${glyph('close','关闭','X')}</div>${content}${foot ? `<div class="modalFoot actions">${foot}</div>` : ''}</div>`;
    if (!d.open) d.showModal();
    d.scrollTop = 0;
  }
  function history() {
    const versions = p.maps || [];
    pop('路线图历史版本', `<div class="modalBody mp-history">${versions.map((m,i) =>
      `<button data-action="map-version:${i}" type="button">${icon('History')}<span><b>${esc(title(m))}</b><small>${esc([source(m),stat(m)].filter(Boolean).join('　'))}</small></span>${icon('ChevronRight')}</button>`
    ).join('') || '还没有旧版本。'}</div>`);
  }
  function zoomBar() {
    return `<div class="actions mp-zoom">${glyph('smaller','缩小','Minus',true)}<button type="button" id="mapScale" title="恢复适宽显示" data-action="map-fit">100%</button>${glyph('larger','放大','Plus')}</div>`;
  }
  function preview(map,isOld=false) {
    viewer = {map, isOld};
    pop(isOld ? '历史版本预览' : '路线图预览', `<div class="split mp-viewTitle"><strong>${esc(title(map))}</strong>${zoomBar()}</div>
      <div class="mp-scroll"><div id="mapZoom" data-scale="100">${image(map)}</div></div>`,
      isOld ? action('history','返回历史版本','ArrowLeft') + main('restore','恢复此版本','RotateCcw') : exportsBar(), 'mp-large');
  }
  function setZoom(delta) {
    const frame = $('mapZoom'), level = scales.indexOf(Number(frame.dataset.scale));
    const index = delta ? Math.min(scales.length-1,Math.max(0,level+delta)) : 0;
    const box = frame.parentElement;
    const x = (box.scrollLeft + box.clientWidth/2)/Math.max(1,box.scrollWidth);
    frame.dataset.scale = scales[index];
    $('mapScale').textContent = scales[index] + '%';
    box.scrollLeft = x*box.scrollWidth - box.clientWidth/2;
    document.querySelector('[data-action="map-smaller"]').disabled = index === 0;
    document.querySelector('[data-action="map-larger"]').disabled = index === scales.length - 1;
  }
  function blankMap() {
    return {title:'技术路线图', theme:'teal', notes:'', rows:[
      {label:'研究问题',nodes:['明确研究对象与关键问题'],join:'all'},
      {label:'研究设计',nodes:['选择研究方法','确定证据来源'],join:'all'},
      {label:'分析验证',nodes:['分析证据并核对替代解释'],join:'all'}
    ]};
  }
  function themeButtons() {
    return colors.map(([code,label]) =>
      `<button type="button" data-action="map-color:${code}" aria-pressed="${editor.map.theme === code}" class="mp-swatch mp-${code}"><i></i>${label}</button>`
    ).join('');
  }
  function renderRows() {
    const {rows} = editor.map;
    return rows.map((row,i) => {
      const canPair = i > 0 && rows[i-1].nodes.length === row.nodes.length;
      return `<section class="mp-row">
        <div class="mp-rowHead"><span>${num(i+1)}</span>
          <input id="mapLabel${i}" aria-label="第 ${i+1} 阶段名称" data-map-field="label:${i}" value="${esc(row.label)}" placeholder="阶段名（最多 10 字）">
          ${glyph('up:'+i,'上移阶段','ArrowUp',!i)}
          ${glyph('down:'+i,'下移阶段','ArrowUp',i===rows.length-1,'mp-down')}
          ${glyph('cut:'+i,'移除阶段','Trash2',rows.length===2,'danger')}
        </div>
        ${i ? `<div class="mp-join"><label for="mapJoin${i}">承接上层</label><select id="mapJoin${i}" data-map-field="join:${i}">
          <option value="all">汇总后分支</option><option value="parallel" ${row.join === 'parallel' ? 'selected' : ''} ${canPair ? '' : 'disabled'}>按列一对一${canPair ? '' : '（需上下同数）'}</option>
        </select></div>` : ''}
        ${row.nodes.map((node,j)=>`<div class="mp-node">
          <textarea rows="1" id="mapNode${i}_${j}" aria-label="第 ${i+1} 阶段第 ${j+1} 个节点" data-map-field="node:${i}:${j}" placeholder="节点文字（最多 62 字）">${esc(node)}</textarea>
          ${glyph('left:'+i+':'+j,'左移节点','ChevronLeft',!j)}
          ${glyph('right:'+i+':'+j,'右移节点','ChevronRight',j===row.nodes.length-1)}
          ${glyph('remove:'+i+':'+j,'移除节点','X',row.nodes.length===1)}
        </div>`).join('')}
        ${row.nodes.length<4 ? action('add:'+i,'添加节点','Plus') : ''}
      </section>`;
    }).join('') + (rows.length<10 ? tone('append','添加阶段','Plus') : '');
  }
  function refreshPreview() {
    cancelAnimationFrame(frame);
    if (!editor || !$('modal').open || !$('mapZoom')) return;
    $('mapZoom').innerHTML = image(editor.map);
    $('mapStat').textContent = stat(editor.map);
  }
  function dirty() {
    state().draft = editor;
    persist();
    $('mapPending').innerHTML = pending();
    $('mapHint').textContent = '尚未保存 · 关闭后可在本页继续编辑';
    $('modal').querySelector('.formerror')?.remove();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(refreshPreview);
  }
  function startEdit(mode) {
    const x = state();
    if (mode !== 'resume' && x.draft) {
      if (!confirm('已有未保存的路线图草稿。放弃这份草稿并重新编辑吗？')) return;
      x.draft = null; persist();
      $('mapPending').innerHTML = '';
    }
    const m = mode === 'new' ? blankMap() : p.roadmap;
    editor = mode === 'resume' ? x.draft : {base: p.roadmap?.id || '', map:{
      title:m.title, theme:m.theme, rows:structuredClone(m.rows), notes:m.notes || ''
    }};
    viewer = null;
    pop(mode === 'new' ? '手动创建路线图' : '编辑路线图',
      `<div class="mp-tabs">${action('form','编辑','PencilLine','active')}${action('peek','预览','Eye')}</div>
      <div class="mp-workbench">
        <div class="mp-form">
          <label for="mapTitle">文件标题</label>
          <input id="mapTitle" data-map-field="title" value="${esc(editor.map.title)}" placeholder="1～80 字">
          <div class="mp-palette" id="mapThemes">${themeButtons()}</div>
          <p class="muted">2～10 个阶段，每阶段 1～4 个节点。阶段名最多 10 字，节点最多 62 字。节点按从左到右排列。</p>
          <div id="mapRows">${renderRows()}</div>
          <label for="mapNotes">绘图说明（不入图）</label>
          <textarea rows="3" id="mapNotes" data-map-field="notes" placeholder="可记录设计依据、需核对的细节等。最多 1200 字。">${esc(editor.map.notes)}</textarea>
        </div>
        <div class="mp-paper">
          <div class="split mp-viewTitle"><b id="mapStat">${stat(editor.map)}</b>${zoomBar()}</div>
          <div class="mp-scroll"><div id="mapZoom" data-scale="100">${image(editor.map)}</div></div>
        </div>
      </div>`,
      '<small id="mapHint">'+(x.draft ? '尚未保存 · 关闭后可在本页继续编辑' : 'Ctrl + S 保存版本')+'</small>' + action('close','关闭') + main('save','保存版本','Save'), 'mp-edit');
  }
  function modify(action,i,j) {
    const {rows} = editor.map;
    const nodes = rows[i]?.nodes;
    let focus;
    const move = (list,from,to) => { [list[from],list[to]] = [list[to],list[from]]; };
    switch (action) {
      case 'append':
        if (rows.length>=10) return;
        rows.push({label:'', nodes:[''], join:'all'});
        focus = 'mapLabel'+(rows.length-1); break;
      case 'cut':
        if (rows.length<=2 || !confirm('移除这个阶段及其全部节点？')) return;
        rows.splice(i,1); break;
      case 'up': case 'down': {
        const to = i + (action === 'up' ? -1 : 1);
        if (!rows[to]) return;
        move(rows,i,to); focus = 'mapLabel'+to; break;
      }
      case 'add':
        if (nodes.length>=4) return;
        nodes.push(''); focus = 'mapNode'+i+'_'+(nodes.length-1); break;
      case 'remove':
        if (nodes.length<=1 || (nodes[j].trim() && !confirm('移除这个节点？'))) return;
        nodes.splice(j,1); break;
      case 'left': case 'right': {
        const to = j + (action === 'left' ? -1 : 1);
        if (to<0 || to>=nodes.length) return;
        move(nodes,j,to); focus = 'mapNode'+i+'_'+to; break;
      }
      default: return;
    }
    let reset = false;
    rows.forEach((row,k) => {
      if (row.join === 'parallel' && (!k || rows[k-1].nodes.length !== row.nodes.length)) {
        row.join = 'all'; if (k) reset = true;
      }
    });
    $('mapRows').innerHTML = renderRows();
    dirty();
    if (reset) $('mapHint').textContent = '上下节点数不同，已改为汇总后分支。';
    if (focus) $(focus)?.focus();
  }
  function onEdit(ev) {
    const el = ev.target;
    if (el.id === 'mapInput' || el.id === 'mapCycle' || el.id === 'mapStep') {
      const x = state();
      if (el.id === 'mapInput') {
        x.input = el.value;
        $('mapCount').textContent = count(x.input)+' / 12000';
      } else if (el.id === 'mapCycle') x.cycle = el.value;
      else x.stage = el.value;
      persist();return;
    }
    if (!editor || !el.dataset?.mapField || !$('modal').open) return;
    const [field,i,j] = el.dataset.mapField.split(':');
    if (field === 'node') editor.map.rows[i].nodes[j] = el.value;
    else if (field === 'label' || field === 'join') editor.map.rows[i][field] = el.value;
    else if (field === 'title' || field === 'notes') editor.map[field] = el.value;
    dirty();
  }
  async function save() {
    const map = structuredClone(editor.map);
    map.title = map.title.trim();
    if (!map.title || count(map.title)>80) throw Error('文件标题须为 1～80 字。');
    if (count(map.notes)>1200) throw Error('绘图说明请缩短到 1200 字以内。');
    RoadmapSVG.render(map);
    const base = p.roadmap?.id || '';
    if (editor.base !== base && !confirm('当前路线图已更新。仍用这份草稿创建新版？当前路线图将保留在历史版本中。')) return;
    const dialog = $('modal');
    dialog.querySelector('.mp-workbench').inert = true;
    try {
      await sendAction('saveMap',{map,base});
      state().draft = null; state().open = false;
      persist();
      if (tab === 'map') desk();
    } finally {
      const bench = dialog.querySelector('.mp-workbench');
      if (bench) bench.inert = false;
    }
  }
  async function download(map, format) {
    const svg = RoadmapSVG.render(map);
    let blob = new Blob([svg], {type:'image/svg+xml;charset=utf-8'});
    if (format === 'png') {
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) throw Error('图像没有有效的宽高，请重新预览。');
      const factor = Math.min(4000/w, 8600/h, Math.sqrt(26000000/(w*h)));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w*factor); canvas.height = Math.round(h*factor);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
      if (!blob) throw Error('浏览器未能生成 PNG，请先导出可编辑 SVG。');
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = title(map).replace(/[\x00-\x1f<>:"/\\|?*]/g,'-').replace(/[. ]+$/,'')+'.'+format;
    a.click(); setTimeout(()=>URL.revokeObjectURL(a.href), 10000);
  }
  async function act(command) {
    const [name,arg,j] = command.slice(4).split(':');
    const x = state();
    if (job && ['generate','restore','save'].includes(name)) throw Error('项目正在运行，请等任务完成或停止后再操作。');
    switch (name) {
      case 'generate': {
        const input = val('mapInput').trim(), cycle = val('mapCycle');
        if (!input && !cycle && !p.topic && !p.interest && !hasMaterials() && !val('mapStep') && !Object.values(p.steps || {}).some(s=>s.body))
          return toast('请输入研究段落，或先在项目中填写研究课题。');
        if (count(input)>12000) return toast('研究段落请缩短到 12000 字以内。');
        x.generating = true;
        try { return await sendAction('makeMap',{input,cycle,stage:step,focus:val('mapStep')}); }
        catch(e) { x.generating = false; throw e; }
      }
      case 'stop': return sendAction('stop');
      case 'close': return close();
      case 'new': case 'edit': case 'resume': return startEdit(name);
      case 'save': return save();
      case 'discard':
        if (confirm('放弃尚未保存的路线图草稿？')) { x.draft = null; persist(); $('mapPending').innerHTML = ''; }
        return;
      case 'view': return preview(p.roadmap);
      case 'history': return history();
      case 'version': return preview(p.maps[+arg],true);
      case 'restore':
        if (viewer?.isOld && confirm('将这个版本恢复为当前路线图？现有版本会保留在历史中。'))
          return sendAction('restoreMap',{id: viewer.map.id});
        return;
      case 'larger': case 'smaller': case 'fit': return setZoom(name==='fit'?0:name==='smaller'?-1:1);
      case 'svg': case 'png': return download($('modal').open ? viewer.map : p.roadmap, name);
      case 'color':
        editor.map.theme = arg;
        $('mapThemes').innerHTML = themeButtons();
        return dirty();
      case 'form': case 'peek':
        $('modal').querySelector('.mp-edit').classList.toggle('mp-peek',name==='peek');
        for (const button of $('modal').querySelectorAll('.mp-tabs button')) button.classList.toggle('active',button.dataset.action===command);
        return;
      default: return modify(name,+arg,+j);
    }
  }
  document.addEventListener('input',onEdit);
  document.addEventListener('toggle',ev=>{
    if (ev.target.id === 'mapSource' && ev.target.isConnected) state().open = ev.target.open;
  },true);
  document.addEventListener('keydown',ev=>{
    if ((ev.ctrlKey||ev.metaKey) && ev.key.toLowerCase()==='s' && !ev.isComposing && $('modal').open && $('modal').querySelector('.mp-edit')) {
      ev.preventDefault();
      $('modal').querySelector('[data-action="map-save"]').click();
    }
  });
  $('modal').addEventListener('close',()=>{
    if (!$('modal').open && $('modal').querySelector('.mp-dialog')) {
      cancelAnimationFrame(frame);
      editor = viewer = null;
      $('modal').replaceChildren();
    }
  });
  return Object.freeze({html,act,fromCycle});
})();
