'use strict';
window.CycleUI=(()=>{
 const phases=['发现问题','提出假设','验证','反思','修订'];
 const modes={literature:'检索文献',selected:'已有材料',metric:'表格核验'};
 const hints={
   literature:'助手围绕假设与反例发起两组公开检索，核对可见摘要和已选材料中的原句。请勿输入敏感信息。',
   selected:'仅使用已勾选的摘要、文献原文和研究证据。没有可核对的片段时将保留问题，暂停补证。',
   metric:'在本机用完整数值列核算均值或两组均值差。阈值由你预先指定，单次运行一轮，不自动调整。'
 };
 const states=new Map();
 const state=()=>{if(!states.has(p.id))states.set(p.id,{mode:'literature',rounds:1,parent:'',active:'',focus:'',form:false,doc:'',sheet:0});return states.get(p.id)};
 const records=()=>p.cycles||[];
 const get=id=>records().find(x=>x.id===id);
 const tables=()=>p.docs.filter(x=>x.enabled&&x.role==='evidence'&&x.metrics?.ok);
 const b=(a,l,i='',cl='soft')=>btn('cy-'+a,l,i,cl);
 const names={paused:'等待确认',stopped:'已停止',done:'已完成',running:'运行中',error:'未完成'};
 const showVal=(title,str)=>str?`<div class="cy-line"><span>${esc(title)}</span><div>${esc(str)}</div></div>`:'';
 const recordName=r=>`第 ${r.round} 轮 · ${(r.question||r.focus).slice(0,36)}`;
 const mtable=()=>{
   const x=state(),list=tables();
   if(!list.length)return `<div class="notice"><span>请导入 CSV 或 XLSX，标为「研究证据」，勾选供助手使用，并允许保存本机核验副本。</span>${soft('import','导入表格','Upload')}</div>`;
   const d=list.find(a=>a.id===x.doc)||list[0];x.doc=d.id;
   const sheets=d.metrics.sheets, sh=sheets[x.sheet]||sheets[0];
   const nums=sh.columns.filter(c=>c.numeric>1&&!c.invalid&&!c.reason);
   const values=nums.map(c=>[c.id,c.label+' · n='+c.numeric]);
   if(!nums.some(c=>c.id===x.value))x.value=nums[0]?.id||'';
   const categories=sh.columns.filter(c=>c.id!==x.value&&c.levels?.length>=2&&!c.reason);
   const g=categories.find(c=>c.id===x.group);
   if(!g)x.group='';
   return `<div class="cy-pair"><div>${choose('cyDoc','研究证据',list.map(z=>[z.id,z.id+' · '+z.name]),x.doc)}</div>
   <div>${choose('cySheet','工作表',sheets.map((s,i)=>[String(i),s.name+' · '+s.n+' 行']),String(x.sheet))}</div></div>
   ${!values.length?'<div class="notice">没有完整的可用数值列，请检查非数字内容与有效记录数。</div>':
   `<div class="cy-pair"><div>${choose('cyValue','数值列',values,x.value)}</div>
   <div>${choose('cyGroup','比较方式',[['','直接计算整体均值'],...categories.map(c=>[c.id,'按 '+c.label+' 分组'])],x.group)}</div></div>
   ${g?`<div class="cy-pair"><div>${choose('cyA','A 组',g.levels,x.a||g.levels[0])}</div><div>${choose('cyB','B 组',g.levels,x.b||g.levels[1])}</div></div>`:''}
   <div class="cy-pair"><div>${choose('cyOp',g?'均值差 A − B':'样本均值',[['>','大于 >'],['>=','不小于 ≥'],['<','小于 <'],['<=','不大于 ≤']],x.op||'>')}</div><div>${input('cyThreshold','预设阈值',x.threshold||'','请填入数值')}</div></div>`}
   <p class="muted">仅比较描述统计，不判断显著性或因果。不得将看过结果后设定的阈值视为事先预测。核验汇总不含原始行和组名。</p>`;
 };
 function setup(){
   const x=state(),last=get(x.parent);
   const count=p.refs.filter(r=>r.enabled&&r.abstract).length,docs=p.docs.filter(d=>d.enabled&&['evidence','source'].includes(d.role)).length;
   return `<section class="card cy-form"><div class="split"><h2>${last?'接续第 '+last.round+' 轮':'从一个问题开始'}</h2>
   ${records().length?b('back','返回记录','History','small'):''}</div>
   ${last?`<p class="cy-previous">上轮修订　${esc(last.revision||last.question||last.focus)}</p>`:''}
   ${area('cyFocus','研究方向、疑问或本轮要求',x.focus||last?.next||p.topic||p.interest,3,'例如，间隔练习对长期记忆的影响，会不会取决于测试时间？')}
   <label>验证方式</label><div class="cy-choice">${Object.entries(modes).map(([id,name],i)=>b('mode:'+id,name,['Search','Files','ChartNoAxesCombined'][i],x.mode===id?'chosen':'')).join('')}</div>
   <p class="cy-help">${hints[x.mode]}</p>
   ${x.mode==='metric'?'<div id="cyNumbers">'+mtable()+'</div>':`<div class="cy-info">${icon('Library',15)} 可用摘要 ${count} 篇 · 研究材料 ${docs} 份 ${btn('tab:docs','管理','ChevronRight','small')}</div>`}
   <div class="split cy-start"><div class="actions"><span>最多运行</span>
     <select id="cyRounds" aria-label="最多运行轮数" ${x.mode==='metric'?'disabled':''}>${opt([['1','1 轮'],['2','2 轮'],['3','3 轮']],x.mode==='metric'?'1':String(x.rounds))}</select></div>
     ${b('run',last?'继续研究':'开始研究循环','Play','primary')}</div>
   <p class="muted">每轮会调用 Codex 多次。证据不足、问题重复或需要你决定时，助手会提前停止。不会自动改写论文。</p></section>`;
 }
 function bar(r){
   const phase=r?.phase||0;
   return `<div class="cy-bar">${phases.map((n,i)=>`<div class="${i+1===phase&&r?.status==='running'?'doing':i<phase?'reached':''}"><b>${i<phase-1||i<phase&&r?.revision?icon('Check',15):num(i+1)}</b><span>${n}</span></div>`).join('')}</div>`;
 }
 function evidence(r){
   const m=r.metric,rule=r.rule;
   let content=`<b class="cy-verdict">${esc(r.verdict||'等待核对')}</b>`;
   if(m){
    content+=`<div class="cy-facts"><div><label>${rule.group?'均值差 A − B':'样本均值'}</label><strong>${esc(m.estimate)}</strong></div><div><label>有效记录</label><strong>${m.n}</strong></div><div><label>缺失 / 排除</label><strong>${m.missing} / ${m.excluded}</strong></div></div>
    <p>${esc(m.summary)}</p><div class="muted">${esc(m.limitations.join(' '))}</div>`;
   }
   for(const e of r.support)content+=`<div class="cy-evidence"><button class="cite" data-action="item:${e.id}">[${e.id}]</button> <span>${esc(e.direction)} · ${esc(e.scope)}</span>
    <p>${esc(e.finding)}</p><details><summary>核对原句</summary><b>${esc(e.title)}</b><blockquote>${esc(e.quote)}</blockquote></details></div>`;
   if(r.support.length)content+='<p class="muted">已匹配材料中的连续文字。证据的适用范围和解释仍需人工判断。</p>';
   if(r.dropped.length)content+=`<p class="muted">已排除 ${r.dropped.length} 处无法定位的引文。</p>`;
   if(r.searches.length)content+=`<details><summary>公开检索记录 · ${r.searches.length} 条</summary>
   ${r.searches.map(z=>`<p>${esc(z.query)}<br>${z.ids.map(id=>btn('item:'+id,id,'','cite')).join(' ')} ${esc(z.warnings?.join(' '))}</p>`).join('')}
   <p class="muted">只核对已选且有内容的摘要或材料，题录不会单独作为证据。</p></details>`;
   return content;
 }
 function panel(r){
  const parts=[showVal('缺口',r.gap)+showVal('问题',r.question),
    showVal('命题',r.hypothesis)+showVal('其他解释',r.alternative)+showVal('反驳条件',r.falsifier)+showVal('证据计划',r.plan)
    +(r.doc?`<p>${btn('item:'+r.doc,r.doc,'','cite')} ${esc(r.rule.value)} ${r.rule.group?'· 组 A '+esc(r.rule.a)+' / 组 B '+esc(r.rule.b):''}</p>`:'')
    +(r.lockedAt?`<small>判断条件记录于 ${dt(r.lockedAt)}</small>`:''),
    r.verdict||r.searches.length?evidence(r):'',
    showVal('审查意见',r.reflection)+showVal('仍缺证据',r.weakness),
    showVal('修订后',r.revision)+showVal('改动理由',r.change)+showVal('下一问题',r.next)];
  const old=get(r.parent);
  return `<div class="card cy-result"><div class="split"><b>第 ${r.round} 轮 · ${modes[r.mode]}</b><small>${dt(r.at)} · ${names[r.status]}</small></div>
    <p class="cy-subject">${esc(r.focus)}</p>
    ${old?`<details><summary>对比上一轮修订</summary><p>${esc(old.revision||old.question)}</p></details>`:''}
    ${phases.map((h,i)=>parts[i]?`<section class="cy-section"><h3><em>${num(i+1)}</em>${h}</h3>${parts[i]}</section>`:'').join('')}
    ${r.pause?`<div class="notice ${r.status==='error'?'error':''}">${icon('CirclePause')}<span>${esc(r.pause)}</span></div>`:''}
    ${job?'':`<div class="actions cy-actions">${b('continue','接续研究','Play','primary')}${r.revision?b('map','生成路线图','Network')+b('adopt','写入步骤','Check'):''}${b('export','导出记录','Download','small')}</div>`}
    </div>`;
 }
 function current(){return get(state().active)||records()[0]}
 function html(){
  const x=state(),all=records(),r=current(),live=job?.type==='cycle';
  const showForm=!live&&(!r||x.form);
  return `<section class="cy-page"><div class="split title"><h1>研究循环</h1><div class="actions">
   ${all.length&&!live?b('history','历史记录','History','small')+b('new','新建循环','Plus'):''}</div></div>
   <p class="sub">根据证据修订问题，把仍有疑问的部分带到下一轮。</p>
   ${bar(showForm?null:r)}
   ${job?`<div class="running"><div class="split"><div class="actions"><i class="spinner"></i><span data-progress>${esc(job.msg)}</span></div>${btn('stop','停止','Square','small')}</div></div>`:''}
   ${showForm?setup():r?panel(r):''}
   ${!all.length?`<div class="rowhelp">${icon('ShieldCheck',19)}<div><b>验证保留依据</b><p>每轮先记录反驳条件，再核对原句或数值。你可以审阅修改前后的差异，选择是否将修订追加到研究步骤。</p></div></div>`:''}
   </section>`;
 }
 function exportLog(r){
   const rows=['# 研究循环 · 第 '+r.round+' 轮',r.at+' · '+modes[r.mode]+' · '+names[r.status],r.focus,'## 发现问题',r.gap,r.question,'## 提出假设',r.hypothesis,r.alternative,r.falsifier,r.plan,'## 验证',r.verdict];
   if(r.metric)rows.push('['+r.doc+'] '+r.test, '工作表 '+(+r.rule.sheet+1)+' · 列 '+r.rule.value+(r.rule.group?' · '+r.rule.group+' · A = '+r.rule.a+' / B = '+r.rule.b:''),r.metric.summary,...r.metric.limitations);
   for(const e of r.support)rows.push('['+e.id+'] '+e.title+' · '+e.scope,'> '+e.quote,e.direction+' · '+e.finding);
   for(const q of r.searches)rows.push('检索词 '+q.query+' · '+q.ids.join(', '));
   rows.push('## 反思',r.reflection,r.weakness,'## 修订',r.revision,r.change,r.next,r.pause);
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([rows.filter(Boolean).join('\n\n')],{type:'text/markdown;charset=utf-8'}));
   a.download='研究循环-'+r.at.slice(0,10)+'-第'+r.round+'轮.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 }
 const refresh=()=>{desk();$('desk').scrollTop=0};
 async function act(command){
   const [act,id]=command.slice(3).split(':'),x=state(),r=current();
   switch(act){
    case 'new':Object.assign(x,{form:true,parent:'',focus:'',mode:'literature'});return refresh();
    case 'continue':Object.assign(x,{parent:r.id,form:true,focus:r.status==='error'||r.status==='stopped'?r.focus:r.next||r.question,mode:r.mode,rounds:1});return refresh();
    case 'mode':x.focus=val('cyFocus');x.mode=id;desk();return;
    case 'back':x.form=false;return refresh();
    case 'open':x.form=false;x.active=id;close();return refresh();
    case 'history':return modal('研究循环记录',records().map(c=>b('open:'+c.id,dt(c.at)+' · '+recordName(c)+' · '+names[c.status],'History','projectItem')).join(''));
    case 'map':return MapUI.fromCycle(r.id);
    case 'export':return exportLog(r);
    case 'adopt':return modal('核对并追加修订',choose('cySection','写入步骤',[['question','04 明确研究问题'],['theory','05 构建理论'],['design','06 设计研究']],'question')+area('cyAdd','准备追加的内容',[r.revision,'修改理由：'+r.change,'限制：'+r.weakness,'核验范围：'+r.verdict+' '+r.support.map(e=>'['+e.id+']').join(' ')+(r.doc?'['+r.doc+'] '+r.metric?.summary:'')].join('\n\n'),9)+'<p class="muted">保留原文并追加为探索性修订。若已有已确认的分析，需重新核对第 11 步。</p>',b('take','确认追加','Check','primary'));
    case 'take':return sendAction('useCycle',{id:r.id,section:val('cySection'),content:val('cyAdd')},true);
    case 'run':{
      if(job)throw Error('请等待当前任务结束。');
      const payload={focus:val('cyFocus').trim(),mode:x.mode,stage:step,rounds:Number(val('cyRounds')),parent:x.parent};
      if(x.mode==='metric'){
        if(!val('cyValue'))throw Error('请先添加符合条件的表格并选择数值列。');
        const group=val('cyGroup');
        payload.doc=val('cyDoc');
        payload.rule={sheet:+val('cySheet'),value:val('cyValue'),group,a:val('cyA'),b:val('cyB'),op:val('cyOp'),threshold:val('cyThreshold').trim()};
      }
      const data=await call('cycle',payload);Object.assign(x,{form:false,active:'',parent:'',focus:''});update(data);$('desk').scrollTop=0;return;
    }
   }
 }
 function capture(e){
  const id=e.target.id;
  if(!p||!/^cy[A-Z]/.test(id))return;
  const key=id[2].toLowerCase()+id.slice(3),x=state();x[key]=['rounds','sheet'].includes(key)?Number(e.target.value):e.target.value;
  if(e.type==='change'&&['doc','sheet','value','group'].includes(key)){
    if(key==='doc')x.sheet=0;
    if(['doc','sheet'].includes(key))x.value='';
    if(key!=='group')x.group='';
    x.a=x.b='';
    $('cyNumbers').innerHTML=mtable();
  }
 }
 document.addEventListener('change',capture);document.addEventListener('input',capture);
 return {html,act};
})();
