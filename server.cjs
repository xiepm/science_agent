'use strict';
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const {stages,block,answer,status,login}=require('./lib/agent.cjs');
const {search,parseRefs}=require('./lib/literature.cjs');
const lab=require('./lib/lab.cjs'),{describe}=require('./lib/verify.cjs');
const PORT=Number(process.env.PILOT_PORT||43187),HOST='127.0.0.1',ORIGIN='http://'+HOST+':'+PORT;
const HOME=process.env.PILOT_DATA||path.join(__dirname,'data');
const pyCandidates=process.platform==='win32'?
 [path.join(__dirname,'runtime','python','python.exe'),path.join(__dirname,'.venv','Scripts','python.exe'),path.join(os.homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','python','python.exe')]:
 [path.join(__dirname,'.venv','bin','python3')];
const python=process.env.PILOT_PYTHON||pyCandidates.find(f=>fs.existsSync(f))||(process.platform==='win32'?'python':'python3');
fs.mkdirSync(HOME,{recursive:true});
const now=()=>new Date().toISOString(), txt=(s,n=8000)=>typeof s==='string'?s.trim().slice(0,n):'';
const fail=m=>{throw Error(m)};
const docPath=(p,d)=>path.join(HOME,p.id,d.id+'.txt');
const metricPath=(p,d)=>path.join(HOME,p.id,d.id+'.metrics.json');
const readMetrics=(p,d)=>JSON.parse(fs.readFileSync(metricPath(p,d),'utf8'));
const projects=new Map(),jobs=new Map();
const save=p=>{
 p.updated=now();
 const dir=path.join(HOME,p.id);fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'project.json');
 fs.writeFileSync(file+'.new',JSON.stringify(p));
 fs.renameSync(file+'.new',file);
 projects.set(p.id,p);
};
function create(title='我的第一篇论文'){
 const p={id:randomUUID(),title,kind:'自动判断',interest:'',topic:'',notes:'',created:now(),chat:[],refs:[],searches:[],docs:[],steps:{},versions:[],current:'ideate',seq:0,docSeq:0,logs:[]};
 save(p);return p;
}
for(const f of fs.readdirSync(HOME)){
 if(!/^[0-9a-f-]{36}$/.test(f))continue;
 try{const p=JSON.parse(fs.readFileSync(path.join(HOME,f,'project.json'),'utf8'));if(p.id===f)projects.set(f,p)}catch{console.warn('项目无法载入',f)}
}
if(!projects.size)create();
for(const p of projects.values()){
 for(const r of (p.cycles||[]))if(r.status==='running'){r.status='stopped';r.pause='上次运行被中断，已保留完成的步骤。'}
}
let modelStatus=status();
const findStage=id=>stages.find(x=>x.id===id)||fail('无效步骤');
const logs=(p,msg,type='info')=>{p.logs.unshift({msg,at:now(),type});p.logs=p.logs.slice(0,60)};
const briefJob=j=>j?{msg:j.msg,type:j.type,stage:j.stage,started:j.started,auto:j.auto,phase:j.phase,turn:j.turn,stopping:j.controller.signal.aborted}:null;
function view(p){
 return {project:{...p,versions:p.versions.map(({body,...x})=>x)},all:Array.from(projects.values()).sort((a,b)=>b.updated.localeCompare(a.updated)).map(x=>({id:x.id,title:x.title})),job:briefJob(jobs.get(p.id)),stages,modelStatus};
}
function setBody(p,id,content,reason){
 const s=findStage(id);
 const prev=p.steps[s.id];
 if(prev?.body===content)return;
 if(prev?.body){
   p.versions.unshift({key:randomUUID(),stage:id,body:prev.body,at:prev.at,reason:prev.reason,approved:prev.approved});
   p.versions=p.versions.filter((v,i,a)=>a.slice(0,i).filter(x=>x.stage===v.stage).length<20);
 }
 p.steps[id]={body:content,at:now(),approved:false,reason};
}
function canonical(s){return (s||'').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'')}
function ingest(p,items){
 const ids=[];
 for(const a of items.slice(0,250)){
  if(!txt(a.title))continue;
  const dup=p.refs.find(r=>(r.doi&&a.doi&&r.doi.toLowerCase()===a.doi.toLowerCase())||canonical(r.title)===canonical(a.title));
  if(dup){
   for(const k of ['year','abstract','venue','doi','authors','url','openUrl'])if(!dup[k]&&a[k])dup[k]=txt(a[k],12000);
   ids.push(dup.id);continue;
  }
  const item={id:'S'+(++p.seq),enabled:p.refs.filter(r=>r.enabled).length<32,notes:'',at:now()};
  for(const k of ['title','year','authors','venue','doi','url','openUrl','abstract','source'])item[k]=txt(a[k],k==='abstract'?16000:2000);
  p.refs.push(item);ids.push(item.id);
 }
 return [...new Set(ids)];
}
function papers(opts){
 return new Promise((res,rej)=>{
  const proc=spawn(python,[path.join(__dirname,'lib/papers.py')],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  const parts=[];let timer=setTimeout(()=>proc.kill(),80000);
  proc.stdout.on('data',b=>parts.push(b));
  proc.on('error',()=>rej(Error('文档组件未安装，请查看使用说明。')));
  proc.stdin.on('error',()=>{});
  proc.on('close',()=>{clearTimeout(timer);try{const obj=JSON.parse(Buffer.concat(parts).toString('utf8'));obj.error?rej(Error(obj.error)):res(obj)}catch{rej(Error('文档解析失败或耗时过长，请换用小文件或纯文本。'))}});
  proc.stdin.end(JSON.stringify(opts));
 });
}
async function upload(p,b){
 const name=txt(b.name,220)||'研究记录.txt', ext=path.extname(name).toLowerCase();
 const buf=Buffer.from(b.content||'','base64');
 if(!buf.length||buf.length>25*1024*1024)fail('文件为空或超过 25 MB。');
 if(['.ris','.bib','.bibtex'].includes(ext)){
  const items=parseRefs(buf.toString('utf8'));if(!items.length)fail('没有识别到可用题录。');
  const ids=ingest(p,items);return '已识别 '+ids.length+' 条文献，自动合并重复项。';
 }
 if(!['.md','.txt','.pdf','.csv','.docx','.xlsx'].includes(ext))fail('暂不支持该格式。');
 const role=['note','evidence','source','review','proof'].includes(b.role)?b.role:'note';
 let d={name,id:'D'+(++p.docSeq),role,enabled:b.enabled===true,at:now(),link:p.refs.find(r=>r.id===b.link)?.id||''};
 if(d.enabled&&p.docs.filter(x=>x.enabled).length>=12)fail('至多同时选用 12 份材料，请先取消部分材料。');
 let value;
 if(['.txt','.md'].includes(ext)){
  const s=buf.toString('utf8').trim();value={text:s.slice(0,120000),summary:'文本 · '+s.length+' 字'+(s.length>120000?'（提取前 12 万字）':''),kind:'text',stats:''};
 }else{
  const file=path.join(HOME,p.id,randomUUID()+ext);
  try{
    fs.writeFileSync(file,buf);
    value=await papers({op:'extract',path:file,name});
    if(b.metrics===true&&['.xlsx','.csv'].includes(ext)){
       const cols=await papers({op:'metrics',path:file,name});
       d.metrics=describe(cols);
       if(!d.metrics.ok)fail(d.metrics.error);
       fs.writeFileSync(metricPath(p,d),JSON.stringify(cols));
    }
  }finally{fs.rmSync(file,{force:true})}
 }
 if(!value.text?.trim())fail('没有可读取的文本，扫描件请先转换为文字。');
 const {text,...meta}=value;d={...d,...meta};
 fs.writeFileSync(docPath(p,d),text);p.docs.push(d);
 return '已提取 '+d.id+' · '+d.name+'，'+(d.enabled?'已选用。':'仅保存在本机。');
}
function getRefList(p,body){
 const ids=[...new Set([...body.matchAll(/\[(S\d+)\]/g)].map(m=>m[1]))];
 return ids.map(id=>{
 const r=p.refs.find(x=>x.id===id);
 return '['+id+'] '+(r?[r.authors,r.title,r.venue,r.year,r.doi?'https://doi.org/'+r.doi:r.url].filter(Boolean).join('. '):'【待补：编号不在文献库】');
 });
}
async function output(p,stage,format){
 const body=p.steps[stage]?.body||fail('还没有可导出的内容。');
 const refs=getRefList(p,body);
 const title=(body.match(/^# ([^\n]+)/)?.[1]|| (stage==='draft'?p.topic||p.title:findStage(stage).deliverable)).trim();
 if(format==='docx'){
  const file=path.join(HOME,p.id,randomUUID()+'.docx');
  try{await papers({op:'word',path:file,title,body,refs});return fs.readFileSync(file)}finally{fs.rmSync(file,{force:true})}
 }
 return Buffer.from((/^# /.test(body)?'':'# '+title+'\n\n')+body+(refs.length?'\n\n## 参考文献\n\n'+refs.join('\n\n'):''));
}
function start(p,b){
 const type=b.action, question=txt(b.question,16000);
 if(type==='cycle')lab.validateRun(p,b,{metrics:d=>readMetrics(p,d)});
 const initial=findStage(b.stage||p.current);
 if(type==='run'&&block(p,initial))fail(block(p,initial));
 if((type==='chat'||type==='revise')&&!question)fail('请写下你的问题。');
 if(type==='revise'&&!p.steps[initial.id]?.body)fail('请先保存需要修改的正文。');
 if(modelStatus!=='已登录')modelStatus=status();
 if(modelStatus!=='已登录')fail(modelStatus==='未检测到 Codex'?'未检测到 Codex，请下载完整便携版或配置 PILOT_CODEX。':'请先在工作台登录 Codex，再开始 AI 任务。');
 if(type==='chat'){p.chat.push({role:'研究者',text:question,at:now()});}
 const j={type,stage:initial.id,controller:new AbortController(),msg:'读取项目记录',auto:!!b.auto,started:now()};
 jobs.set(p.id,j);
 const log=(msg,level='info')=>{j.msg=msg;logs(p,msg,level);save(p)};
 const io={save:()=>save(p),log,ingest,search,readDoc:d=>fs.readFileSync(docPath(p,d),'utf8'),metrics:d=>readMetrics(p,d)};
 const stopCheck=()=>{if(j.controller.signal.aborted)throw Error('已停止')};
 save(p);
 (async()=>{
   if(type==='cycle')return lab.cycle(p,b,j,io);
   if(type==='makeMap')return lab.makeMap(p,b,j,io);
   if(type==='chat'||type==='revise'){
     const body=p.steps[initial.id]?.body||'';
     const edit=type==='revise'?txt(b.selection,30000)||body:'';
     if(edit.length>35000)fail('本次修改范围过大，请先选择部分段落。');
     if(edit&&!body.includes(edit))fail('编辑内容已变动，请保存后重新选择。');
     const text=await answer(p,j,{question,deep:!!b.deep,edit,current:initial.name},io);stopCheck();
     if(type==='chat')p.chat.push({role:'研舟',text,at:now()});
     else p.proposal={id:initial.id,before:edit,after:text,question};
     logs(p,type==='chat'?'已回复你的问题。':'修订草稿已生成，等待你采纳。','done');return;
   }
   for(let i=stages.indexOf(initial);i<stages.length;i++){
     const s=stages[i];stopCheck();
     if(i>stages.indexOf(initial)&&p.steps[s.id]?.body){
       logs(p,'已停在「'+s.name+'」前，保留现有版本。','pause');break;
     }
     const blocked=block(p,s);if(blocked){logs(p,blocked,'pause');break}
     j.stage=s.id;p.current=s.id;
     log('第 '+(i+1)+' 步 · '+s.name);
     const body=await answer(p,j,{stage:s,extra:i===stages.indexOf(initial)?txt(b.extra,6000):''},io);
     stopCheck();setBody(p,s.id,body,'研舟生成');
     logs(p,'已生成「'+s.deliverable+'」。','done');save(p);
     if(!b.auto)break;
     if(/【需暂停】/.test(body)){logs(p,'当前证据不足，先检查本步产物。','pause');break}
     const checkpoints={ideate:'请选择并确认你的研究选题。',question:'请确认研究问题，并检查本轮选用的文献。',plan:'请核实分析方案以及试做前需要的授权。',pilot:'请完成必要的试做或补充记录。',collect:'请确认真实材料已经齐备。',analysis:'请逐项核实分析结果，再进入写作。',journal:'请记录目标期刊或选择通用稿。',audit:'请按审稿建议复核文稿。',submission:'请由作者核查和提交，研舟不会代投。',revision:'请结合期刊的真实决定继续。',proof:'请核对最终校样。'};
     if(checkpoints[s.id]){logs(p,checkpoints[s.id],'pause');break}
   }
 })().catch(err=>{logs(p,j.controller.signal.aborted?'已停止，已完成的记录保留。':err.message,j.controller.signal.aborted?'pause':'error')})
 .finally(()=>{jobs.delete(p.id);save(p)});
}
async function mutate(p,b){
 const {action:a}=b;
 if(['login','checkLogin'].includes(a)){
   modelStatus=status();
   if(modelStatus==='请登录 Codex'&&a==='login'){
     login();
     return {msg:'请在官方登录页完成登录，随后点「检查登录」。'};
   }
   return {msg:modelStatus==='已登录'?'Codex 已就绪。':modelStatus};
 }
 if(a==='stop'){jobs.get(p.id)?.controller.abort();return}
 if(jobs.has(p.id))fail('该项目仍在处理。请完成或停止当前任务后再操作。');
 if(['chat','revise','run','makeMap','cycle'].includes(a)){start(p,b);return}
 let msg='';
 const evidenceState=()=>JSON.stringify(p.docs.filter(x=>x.enabled&&x.role==='evidence').map(x=>[x.id,x.link]));
 const oldEvidence=evidenceState(),oldTopic=p.topic;
 if(a==='saveMap'){
   if((p.roadmap?.id||'')!==(b.base||''))fail('图稿已更新，请刷新后再编辑。');
   lab.saveMap(p,b.map,'作者编辑');msg='技术路线图已保存。';
 }else if(a==='restoreMap'){
   const old=p.maps?.find(m=>m.id===b.id)||fail('找不到该图稿。');
   lab.saveMap(p,old,'恢复历史版本');msg='已恢复旧图稿。';
 }else if(a==='useCycle'){
   const c=p.cycles?.find(c=>c.id===b.id);
   if(!c?.revision)fail('没有可用的修订。');
   const section=['question','theory','design'].includes(b.section)?b.section:'question';
   const add=txt(b.content,16000)||fail('请填写要追加的内容。');
   const body=(p.steps[section]?.body||'')+'\n\n## 研究循环 · 第 '+c.round+' 轮探索性修订\n\n'+add;
   setBody(p,section,body.trim(),'采纳研究循环修订');p.current=section;
   if(p.steps.analysis?.approved)p.steps.analysis.approved=false;
   msg='已追加修订，请核对本步及其后续结论。';
 }else if(a==='project'){
   if(txt(b.title,200))p.title=txt(b.title,200);
   for(const k of ['interest','topic','notes','kind'])if(k in b)p[k]=txt(b[k],k==='topic'?1000:12000);
   if(b.topic&&p.current==='ideate'){p.current='search';if(p.steps.ideate)p.steps.ideate.approved=true}
 }else if(a==='lookup'){
   const q=txt(b.q,280)||fail('请填写关键词或 DOI。');
   const result=await search(q,{limit:10});
   return {lookup:result};
 }else if(a==='addRefs'){
   const added=ingest(p,b.items||[]);if(!added.length)fail('请检查文献题名。');
   msg='文献库已更新，处理 '+added.length+' 条，重复题录已合并。';
   if(b.q)p.searches.push({at:now(),query:txt(b.q,280),ids:added});
 }else if(a==='upload')msg=await upload(p,b);
 else if(a==='item'){
   const ref=p.refs.find(x=>x.id===b.id),d=p.docs.find(x=>x.id===b.id),x=ref||d||fail('找不到记录。');
   if(typeof b.enabled==='boolean'){
    if(!x.enabled&&b.enabled&&(ref?p.refs:p.docs).filter(i=>i.enabled).length>=(ref?32:12))fail('已达本次上下文上限，请先取消部分勾选。');
    x.enabled=b.enabled;
   }
   if(ref){
     for(const k of ['authors','abstract','notes','doi','venue','title','year','url'])if(k in b&&!(k==='title'&&!txt(b[k])))ref[k]=txt(b[k],16000);
   }else{
     if(['evidence','source','note','proof','review'].includes(b.role))d.role=b.role;
     if('link' in b)d.link=p.refs.find(r=>r.id===b.link)?.id||'';
   }
 }else if(a==='remove'){
    const d=p.docs.find(z=>z.id===b.id);
    if(d){fs.rmSync(docPath(p,d),{force:true});if(d.metrics)fs.rmSync(metricPath(p,d),{force:true});p.docs=p.docs.filter(i=>i!==d)}
    else {p.refs=p.refs.filter(z=>z.id!==b.id);p.docs.filter(z=>z.link===b.id).forEach(z=>z.link='')}
 }else if(a==='body'||a==='approve'){
    const s=findStage(b.stage);
    if(a==='body'){
      const text=txt(b.body,200000)||fail('正文不能为空。');
      if(b.base&&p.steps[s.id]?.at!==b.base)fail('此步骤已经有更新的版本。请保留你的编辑并刷新后比较。');
      setBody(p,s.id,text,'作者编辑');p.current=s.id;
    }else{
      if(!p.steps[s.id]?.body)fail('请先生成或保存此步成果。');
      if(s.id==='analysis'&&block(p,s))fail(block(p,s));
      p.steps[s.id].approved=true;p.current=(stages[stages.indexOf(s)+1]||s).id;
    }
 }else if(a==='restore'){
    const v=p.versions.find(v=>v.key===b.key)||fail('找不到历史版本。');
    setBody(p,v.stage,v.body,'恢复历史版本');
 }else if(a==='proposal'){
    const v=p.proposal||fail('没有待处理修改。');
    if(b.take){const old=p.steps[v.id].body;if(!old.includes(v.before))fail('原文已改变，请重新生成修改。');
    setBody(p,v.id,old.replace(v.before,()=>v.after),'采纳修订')}
    delete p.proposal;
 }else fail('无法识别的操作。');
 if((oldEvidence!==evidenceState()||oldTopic!==p.topic)&&p.steps.analysis?.approved){
   p.steps.analysis.approved=false;
   msg='选题或证据已变化，请重新核对第 11 步的结论。';
   logs(p,msg,'pause');
 }
 if(a==='approve'||a==='project'&&p.topic!==oldTopic)logs(p,a==='approve'?'已确认「'+findStage(b.stage).name+'」。':'已更新选题。','done');
 save(p);return {msg};
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
 function send(payload,code=200){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(payload))}
 try{
  if(req.headers.host!==HOST+':'+PORT||req.headers.origin&&req.headers.origin!==ORIGIN)return send({error:'仅限本机使用'},403);
  const url=new URL(req.url,ORIGIN),route=url.pathname,val=k=>url.searchParams.get(k);
  if(req.method==='GET'){
   if(route==='/api/health')return send({app:'PaperPilot',version:require('./package.json').version});
   if(!route.startsWith('/api/')){
    const name=route==='/'?'index.html':route.slice(1);
    if(!['index.html','app.js','style.css','marked.js','purify.js','icons.js','mark.svg','map-ui.js','map-ui.css','roadmap-svg.js','cycles.js','cycles.css'].includes(name))return send({},404);
    const content=fs.readFileSync(path.join(__dirname,'public',name));
    res.setHeader('Content-Type',({'html':'text/html','js':'text/javascript','css':'text/css','svg':'image/svg+xml'})[name.split('.').pop()]+'; charset=utf-8');return res.end(content);
   }
   const p=projects.get(val('pid'))||(!val('pid')?[...projects.values()].sort((a,b)=>b.updated.localeCompare(a.updated))[0]:null)||fail('未找到指定项目。');
   if(route==='/api/snapshot')return send(view(p));
   if(route==='/api/job')return send({job:briefJob(jobs.get(p.id)),updated:p.updated});
   if(route==='/api/document'){
     const d=p.docs.find(d=>d.id===val('id'))||fail('找不到该材料。');
     return send({text:fs.readFileSync(docPath(p,d),'utf8')});
   }
   if(route==='/api/version')return send({body:p.versions.find(v=>v.key===val('key'))?.body||''});
   if(route==='/api/export'){
     const format=val('fmt')==='docx'?'docx':'md',st=findStage(val('stage'));
     const out=await output(p,st.id,format);
     res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(p.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,60)+'-'+st.name+'.'+format));
     res.setHeader('Content-Type',format==='docx'?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'text/markdown; charset=utf-8');return res.end(out);
   }
  }
  if(req.method==='POST'&&route==='/api/do'&&req.headers['x-pilot']==='local'&&req.headers['content-type']?.startsWith('application/json')){
    const chunks=[];let total=0;
    for await(const piece of req){total+=piece.length;if(total>36*1024*1024)fail('上传内容过大。');chunks.push(piece)}
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(body.action==='create')return send(view(create(txt(body.title,200)||'新论文')));
    if(body.action==='exit'){
      if(jobs.size)fail('仍有项目正在运行，请先停止任务。');
      send({exit:true});server.close();setTimeout(()=>process.exit(0),700).unref();return;
    }
    const p=projects.get(body.pid)||fail('项目不存在。');
    const data=await mutate(p,body);
    send(data?.lookup?data:{...view(p),...data});return;
  }
  send({},404);
 }catch(e){send({error:e.message||'任务未完成。'},400)}
});
server.on('error',e=>{console.error(e.code||e.message);process.exitCode=1});
server.listen(PORT,HOST,()=>console.log('PaperPilot '+ORIGIN+' · '+modelStatus));
module.exports=server;
