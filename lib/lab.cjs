'use strict';
const {randomUUID}=require('node:crypto');
const {core,model,clip,excerpt}=require('./agent.cjs');
const {verify}=require('./verify.cjs');
const now=()=>new Date().toISOString();
const text=(s,max=2000)=>typeof s==='string'?s.trim().slice(0,max):'';
const fail=m=>{throw Error(m)};
const eq=s=>String(s||'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
function safe(s,n,who){
 if(typeof s!=='string'||!s.trim()||s.trim().length>n)fail(who+'需填写 1～'+n+' 个字符。');
 return s.trim();
}
function check(job){if(job.controller.signal.aborted)fail('已停止')}
function validateMap(m){
 if(!m||!Array.isArray(m.rows)||m.rows.length<2||m.rows.length>10)fail('技术路线图需要 2～10 个阶段。');
 const rows=m.rows.map((r,i)=>{
   if(!r||!Array.isArray(r.nodes)||r.nodes.length<1||r.nodes.length>4)fail('每个阶段需要 1～4 个节点。');
   if(i&&r.join==='parallel'&&m.rows[i-1].nodes.length!==r.nodes.length)fail('一对一连接需要上下两层节点数量相同。');
   return {label:safe(r.label,10,'阶段名'),nodes:r.nodes.map(x=>safe(x,62,'节点')),join:i&&r.join==='parallel'?'parallel':'all'};
 });
 return {title:text(m.title,80)||'技术路线图',theme:['teal','blue','mono','warm'].includes(m.theme)?m.theme:'teal',rows,notes:text(m.notes,1200)};
}
function saveMap(p,m,source){
 const good=validateMap(m);
 if(p.roadmap)p.maps=[p.roadmap,...(p.maps||[])].slice(0,20);
 p.roadmap={...good,id:randomUUID(),at:now(),source};
}
function projectMaterial(p){
 return {topic:p.topic,interest:p.interest,type:p.kind,decisions:p.notes,
 work:Object.fromEntries(['ideate','question','theory','design','tools','plan','pilot','collect','analysis','discussion'].filter(k=>p.steps[k]?.body).map(k=>[k,{confirmed:p.steps[k].approved,content:clip(p.steps[k].body,k==='design'?5300:1600)}]))};
}
async function ask(job,prompt,parse,effort='low'){
 let retry='';
 for(let i=0;i<2;i++){
   check(job);
   const s=await model(core+'\n用简体中文，直接输出唯一合法的 JSON 对象。所有键和字符串用双引号，禁止输出代码块或附加文字。\n'+prompt+retry,job,{reasoning:effort});
   check(job);
   try{
     const a=s.indexOf('{'),b=s.lastIndexOf('}');
     if(a<0||b<a)fail('没有得到 JSON 对象');
     return parse(JSON.parse(s.slice(a,b+1)));
   }catch(e){
     if(i)fail('模型的结构化输出未通过检查。可调整说明后重试。'+(e instanceof SyntaxError?'':text(e.message,120)));
     retry='\n重新检查字段和格式，上次响应的结构不符。'+(e instanceof SyntaxError?'请检查 JSON 引号、换行和转义。':e.message);
   }
 }
}
function cycleAbstract(c){
 if(!c)return null;
 return {round:c.round,question:c.question,hypothesis:c.hypothesis,reflection:c.reflection,revision:c.revision,next:c.next,scope:c.verdict||'待核实'};
}
async function makeMap(p,b,j,io){
 const input=text(b.input,12000);
 const cycle=b.cycle?p.cycles?.find(c=>c.id===b.cycle):null;
 if(b.cycle&&!cycle)fail('未找到选中的研究轮次。');
 const project=projectMaterial(p);
 const emphasis=text(p.steps[b.focus]?.body,12500);
 if(emphasis)project.primaryStep={id:b.focus,content:emphasis};
 const records=p.docs.filter(d=>d.enabled&&['note','source','evidence'].includes(d.role)).slice(0,6).map(d=>({id:d.id,excerpt:d.kind==='table'?clip(d.stats,1500):clip(io.readDoc(d),2200)}));
 if(!input&&!cycle&&!p.topic&&!p.interest&&!emphasis&&!Object.keys(project.work).length&&!records.length)fail('请先粘贴一段研究方案或填写课题。');
 io.log('正在梳理研究对象、方法与证据的依赖关系');
 const plan=await ask(j,[
 '将研究者的真实内容整理成论文技术路线图。优先采用本轮输入和选定的研究循环修订。若输入明确是独立方案，勿混入其他课题。项目中的草稿和循环提议不是执行记录。只返回结构化路线，不能返回 SVG 或 HTML。',
 '把输入、对象、任务、方法、证据或目标组织成2～10个阶段，每阶段1～4节点。每行代表一个阶段，同时发生的不同任务并列，先后依赖分行。join 指本行怎样接收上行，all 表示上层共同汇总再分配，parallel 表示同数量的一对一对应。专属输入不能跨支线。首行使用 all。勿把论文目录或写作步骤当作技术路线。',
 '严格遵守输入给出的关键术语、样本数字、组别和条件。不可虚构试验、独立验证或结果。区分拟开展、已完成和建议补证，不足之处在 notes 中列明。若只有主题，给出标注为拟议的最小方案。不得把假设写成结论。每个节点用短语，建议6～20字，不超过62个字符，每个阶段名最多10字符。并列分支应保持顺序。',
 '格式 {"title":"技术路线图名","theme":"teal","rows":[{"label":"输入","nodes":["研究对象"],"join":"all"},{"label":"任务","nodes":["拟执行任务一","拟执行任务二"],"join":"all"}],"notes":"简要列出来源、关键依赖和待确认处"}，示例仅说明结构，不得照抄。',
 JSON.stringify({input,selectedRound:cycleAbstract(cycle),project,records})
 ].join('\n'),validateMap,'medium');
 check(j);
 saveMap(p,plan,[cycle?'第 '+cycle.round+' 轮修订':'',input?'自填方案':'',project.topic||Object.keys(project.work).length||records.length?'项目资料':''].filter(Boolean).join(' · ')||'课题构想');
 io.log('技术路线图已生成，可编辑阶段和节点。','done');
}
const stmts={
 literature:'用可核对的文献摘要或原文核查假设，主动查找竞争解释和相反结果。文献材料不等于本项目的实验结果。',
 selected:'仅核对研究者勾选的材料和摘要。区分描述性统计、文本证据和作者解释，不假设缺失的分析结果。',
 metric:'按已经选定的统计量、组别、方向与阈值核对当前数据的描述性结果。规则在本轮计算前锁定。若此前已看到数据，仍是探索性。'
};
function validateRun(p,b,io){
 if(!stmts[b.mode]||!Object.hasOwn(stmts,b.mode))fail('请选择验证方式。');
 if(!Number.isInteger(b.rounds)||b.rounds<1||b.rounds>3)fail('每次可运行 1～3 轮。');
 const previous=b.parent?p.cycles?.find(c=>c.id===b.parent):null;
 if(b.parent&&!previous)fail('没有找到上一轮记录。');
 const seed=text(b.focus,1800)||previous?.next||p.topic||p.interest||text(p.steps.question?.body,1000);
 if(!seed)fail('先填写要研究的问题或研究方向。');
 if(b.mode==='metric'){
   const d=p.docs.find(d=>d.id===b.doc&&d.enabled&&d.role==='evidence'&&d.metrics);
   if(!d)fail('选择已勾选且保留核验副本的表格研究证据。');
   if(b.rounds!==1)fail('同一规则和数据仅执行一轮，避免重复计为新证据。');
   const result=verify(io.metrics(d),b.rule);
   if(!result.ok)fail(result.error);
 }
 return {seed,previous};
}
function corpus(p,io,focus,ids=[]){
 const sources=[];
 const refs=p.refs.filter(r=>r.enabled&&r.abstract?.trim()).sort((a,b)=>Number(ids.includes(b.id))-Number(ids.includes(a.id)));
 for(const r of refs.slice(0,32))sources.push({id:r.id,title:clip(r.title,180),scope:'摘要',value:clip(r.abstract,1500)});
 for(const d of p.docs.filter(d=>d.enabled&&['source','evidence'].includes(d.role)).slice(0,12)){
  const v=d.kind==='table'?clip(d.stats,3400):excerpt(io.readDoc(d),3600,focus);
  if(v.trim())sources.push({id:d.id,title:d.name,scope:d.kind==='table'?'列级统计':d.role==='source'?'文献摘录':'研究材料摘录',value:v});
 }
 return sources;
}
function grounding(raw,source){
 const accepted=[],dropped=[];
 for(const f of (Array.isArray(raw)?raw:[]).slice(0,10)){
   const id=text(f?.id,16).replace(/[\[\]]/g,''),r=source.find(s=>s.id===id),quote=text(f?.quote,220);
   if(!r||!quote||eq(quote).length<6||!eq(r.value).includes(eq(quote))||!text(f?.finding)){
     dropped.push(id||'无编号');continue;
   }
   if(!accepted.some(c=>c.id===id))accepted.push({id,title:r.title,scope:r.scope,quote,finding:text(f.finding,500),direction:['支持','反例','局限','间接'].includes(f.direction)?f.direction:'间接'});
 }
 return {accepted,dropped};
}
function cleanRule(r){
 return {sheet:r.sheet,value:r.value,group:r.group||'',a:r.a||'',b:r.b||'',op:r.op,threshold:r.threshold};
}
const fields=(arr,x)=>Object.fromEntries(arr.map(n=>[n,safe(x?.[n],1400,n)]));
async function cycle(p,b,j,io){
 const {seed,previous}=validateRun(p,b,io);
 p.cycles??=[];
 const series=previous?.series||randomUUID();
 let prior=previous;
 const seen=new Set();
 const docs=p.docs.filter(d=>d.enabled&&['source','evidence'].includes(d.role));
 const mode=b.mode;
 for(let k=1;k<=b.rounds;k++){
  check(j);
  const focus=k===1?seed:prior.next;
  const r={id:randomUUID(),series,parent:prior?.id||'',round:(prior?.round||0)+1,at:now(),mode,focus,status:'running',phase:1,searches:[],support:[],dropped:[],topic:p.topic};
  p.cycles.unshift(r);
  const progress=(phase,msg)=>{check(j);r.phase=phase;j.phase=phase;j.turn=r.round;io.log('第 '+r.round+' 轮 · '+msg)};
  const insight=cycleAbstract(prior);
  try{
   progress(1,'发现问题，识别研究中的未决争议');
   const project=projectMaterial(p);
   const d=mode==='metric'&&docs.find(d=>d.id===b.doc);
   let fixed='';
   if(d){
     r.doc=d.id;r.rule=cleanRule(b.rule);
     fixed='所选指标的'+(r.rule.group?' A 组均值减 B 组均值':'全列均值')+' '+r.rule.op+' '+r.rule.threshold;
     r.test=fixed;
   }
   const input=JSON.stringify({focus,prior:insight,mode:stmts[mode],lockedTest:fixed,project,materials:mode==='metric'?[]:docs.map(x=>x.id+' '+x.name),titles:mode==='metric'?[]:p.refs.filter(x=>x.enabled).slice(0,16).map(x=>x.id+' '+x.title)});
   Object.assign(r,await ask(j,'从下列记录提取一个值得验证的具体问题。若有上一轮，必须接续上一轮修订或局限，解释本轮将解决什么。区分待核实的空白与事实。若指定统计规则，只能围绕本指标和范围提出描述性问题。不要捏造编号或结果。返回 {"gap":"关键不确定性或待查问题","question":"单个具体问题"}\n'+input,x=>fields(['gap','question'],x)));
   progress(2,'提出可被反驳的假设，固定判断条件');
   const frame=await ask(j,[
    '根据主问题拟一项可被反例挑战的假设或解释性命题，写出有区分力的竞争解释、需要看到的证据及反驳条件。纯理论和质性研究保留开放性。新提出的主张标为探索性。不要提前声称已见验证结果。指定了统计规则时，不得改方向或阈值。没有必要用同方向的文献证明该规则。',
    '另给两个相互补充的英文公开检索短语，一条针对主题，另一条采用不同术语寻找反例或边界条件。每条 3～9 个词，限英文、空格、数字和短横线。排除姓名、单位、私有路径、项目代号和敏感信息。不采用上轮已检索短语。',
    '格式 {"hypothesis":"主张","alternative":"竞争解释","falsifier":"削弱或反驳条件","plan":"证据要求","queries":["...", "..."]}',
    JSON.stringify({question:r.question,gap:r.gap,prior:insight,lockedTest:fixed,previousSearches:prior?.searches?.map(s=>s.query),kind:p.kind,mode:stmts[mode]})
   ].join('\n'),x=>{
     const qs=[...new Set((Array.isArray(x.queries)?x.queries:[]).map(q=>text(q,140)).filter(q=>/^[a-z][a-z0-9 -]{4,138}$/i.test(q)))].slice(0,2);
     if(mode==='literature'&&!qs.length)fail('需至少一条可用公开检索短语。');
     return {...fields(['hypothesis','alternative','falsifier','plan'],x),queries:qs};
   });
   Object.assign(r,frame);r.lockedAt=now();
   if(fixed)r.hypothesis='探索性描述命题：'+fixed;
   progress(3,'按事先记录的条件核对证据');
   let promptFacts,hasChecks=false,newCount=0;
   if(mode==='metric'){
     const result=verify(io.metrics(d),r.rule);
     if(!result.ok)fail(result.error);
     r.metric=result;r.verdict=result.pass?'符合预设描述条件':'不符合预设描述条件';
     promptFacts={test:fixed,summary:result.summary,limits:result.limitations};hasChecks=true;newCount=1;
   }else{
     if(mode==='literature'){
       for(const q of r.queries){
          progress(3,'检索 '+q);
          const result=await io.search(q,{limit:6,signal:j.controller.signal}).catch(e=>({items:[],warnings:[e.message]}));
          check(j);
          const ids=io.ingest(p,result.items);
          const query={at:now(),query:q,ids,warnings:result.warnings||[]};
          r.searches.push(query);p.searches.push(query);io.save();
       }
     }
     const available=corpus(p,io,r.question,r.searches.flatMap(x=>x.ids));
     r.visible=available.map(s=>s.id);
     r.skipped=r.searches.flatMap(s=>s.ids).filter(id=>!r.visible.includes(id));
     if(available.length){
        progress(3,'核对引文原句和材料编号');
        const checked=await ask(j,[
          '从可见材料中找最多 5 个最有判别力的证据片段，包括反例。必须有真实编号。每个编号最多一条，quote 逐字复制连续的 8～65 个字或 5～16 个英文词，不可翻译、改写或加省略号。finding 用中文解释原句与问题的关系，不可外推。没有相关证据时返回空数组。只看题录不能据此判断。',
          '格式 {"evidence":[{"id":"S1","quote":"材料原句","finding":"实际观察及其边界","direction":"支持/反例/局限/间接，四选一"}]}',
          JSON.stringify({question:r.question,prediction:r.hypothesis,counter:r.alternative,falsifier:r.falsifier,available})
        ].join('\n'),x=>{if(!Array.isArray(x.evidence))fail('缺少 evidence 数组。');return grounding(x.evidence,available)},'medium');
        r.support=checked.accepted;r.dropped=checked.dropped;
     }
     hasChecks=!!r.support.length;
     for(const item of r.support){
       const key=item.id+'|'+eq(item.quote);
       if(!seen.has(key))newCount++;
       seen.add(key);
     }
     r.verdict=!hasChecks?'缺少可定位证据':r.support.some(s=>s.direction==='反例')?'存在潜在反例，待复核':'已定位 '+r.support.length+' 处材料，待复核';
     promptFacts={verifiedExcerpts:r.support,scope:r.verdict};
   }
   r.verifiedAt=now();
   progress(4,'主动寻找反例，审查其他解释');
   const facts=JSON.stringify({question:r.question,prediction:r.hypothesis,alternative:r.alternative,limits:r.falsifier,checked:promptFacts});
   if(hasChecks){
     const critique=await ask(j,'以独立方法审查者的视角质疑下述主张。只依赖本轮已核对片段或聚合值。区分支持、反例、无法判断和无关证据。不得增加数字和引文。不以摘要代替全文，不把原句匹配说成推断成立。描述统计只说明当前样本是否满足条件。指出竞争解释和足以改变本结论的证据。给出公开的简短评议，不输出思维链。返回 {"reflection":"限制与反例","weakness":"最关键的剩余证据缺口"}\n'+facts,x=>fields(['reflection','weakness'],x),'medium');
     Object.assign(r,critique);
   }else{
     r.reflection='本轮没有找到可核对的相关原句。没有证据不能解释为假设被反驳。';
     r.weakness=r.visible?.length?'需要与命题直接相关的可定位文本。':'尚无可读取的摘要、原文或研究证据。';
   }
   progress(5,'修订命题，确定下一步');
   if(hasChecks){
      const revision=await ask(j,[
        '依据下列问题、核验记录和审查意见，生成可替换的研究问题或有边界的探索性命题，逐项说明改动和下一项区分性核对。不要补数据、文献或新编号。文献与描述核验都不能替代实际的因果验证。若必须补充实物实验、未有数据或请人决定，或继续查证已不能增加信息，令 pause 为具体原因；否则 pause 为空字符串，next 给下一轮新的可核查问题。用中文。',
        '输出 {"revision":"修订后的命题或问题","change":"与原命题有何差异及理由","next":"下一轮应解决的一个问题","pause":"需要暂停时的具体原因，允许空"}',
        facts,JSON.stringify({reflection:r.reflection,weakness:r.weakness,mode:stmts[mode]})
      ].join('\n'),x=>({...fields(['revision','change','next'],x),pause:text(x.pause,360)}));
      Object.assign(r,revision);
   }else{
      r.revision='待核实的研究问题：'+r.question;
      r.change='保留问题，暂不把原假设写成得到支持的结论。';
      r.next='如何取得可直接检验这一问题的原文或真实材料？';
      r.pause='请补充并勾选含相关证据的文献摘要或研究材料，再继续。';
   }
   if(k>1&&(!newCount||eq(r.next)===eq(focus)||eq(r.revision)===eq(prior?.revision)))r.pause='未取得新的可区分证据或研究问题重复，已停止自动迭代。';
   if(mode==='metric')r.pause='已完成当前样本的单次描述核验。检查缺失、方向和分组后再决定下一轮。';
   r.status=r.pause?'paused':'done';r.finished=now();io.save();
   if(r.pause||k===b.rounds){
     io.log(r.pause||'本次计划已完成，已保存到研究循环。',r.pause?'pause':'done');return;
   }
   prior=r;
  }catch(e){
    r.status=j.controller.signal.aborted?'stopped':'error';r.pause=j.controller.signal.aborted?'已停止，保留已完成的步骤。':e.message;r.finished=now();io.save();throw e;
  }
 }
}
module.exports={validateMap,saveMap,makeMap,validateRun,cycle,grounding,cycleAbstract};
