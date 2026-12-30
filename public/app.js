'use strict';
const $=id=>document.getElementById(id);
const esc=x=>String(x??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const icon=(name,size=17)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name]||glyphs.Circle}</svg>`;
const btn=(a,label,ic='',cls='',title='')=>`<button type="button" class="${cls}" data-action="${esc(a)}" title="${esc(title||label)}">${ic?icon(ic):''}${esc(label)}</button>`;
const mini=(a,i,t)=>btn(a,'',i,'mini',t);
const anchor=(url,text)=>/^https?:\/\/[^\s]+$/i.test(url)?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)} ${icon('ExternalLink',13)}</a>`:'';
const dt=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const opt=(list,value)=>list.map(z=>{const [v,n]=typeof z==='string'?[z,z]:z;return `<option value="${esc(v)}" ${v===value?'selected':''}>${esc(n)}</option>`}).join('');
const num=n=>String(n).padStart(2,'0');
const markup=s=>{
 const clean=DOMPurify.sanitize(marked.parse(s||'',{gfm:true,breaks:true}),{ALLOWED_TAGS:['h1','h2','h3','h4','h5','table','thead','tbody','tr','td','th','p','em','b','a','strong','i','ul','ol','li','del','hr','br','blockquote','code','pre','sup','sub'],ALLOWED_ATTR:['href','start']});
 const div=document.createElement('div');div.innerHTML=clean;
 for(const a of div.querySelectorAll('a')){if(!/^https?:\/\//i.test(a.getAttribute('href')||''))a.removeAttribute('href');else {a.target='_blank';a.rel='noopener noreferrer'}}
 div.querySelectorAll('table').forEach(t=>{let w=document.createElement('div');w.className='tableWrap';t.replaceWith(w);w.append(t)});
 const walk=document.createTreeWalker(div,NodeFilter.SHOW_TEXT),nodes=[];
 while(walk.nextNode())if(walk.currentNode.parentNode.closest('a,code,pre')===null&&/\[[SD]\d+\]/.test(walk.currentNode.data))nodes.push(walk.currentNode);
 nodes.forEach(n=>{const span=document.createElement('span');span.innerHTML=esc(n.data).replace(/\[([DS]\d+)\]/g,(m,v)=>`<button class="cite" data-action="item:${v}">${m}</button>`);n.replaceWith(span)});
 return div.innerHTML;
};
const art=`<svg class="art" viewBox="0 0 232 117" aria-hidden="true">
<circle cx="157" cy="39" r="23" fill="#e8ac77"/>
<path fill="#bfdbce" d="M0 86Q25 83 51 74T98 62Q130 59 146 68T198 51L232 43V117H0Z"/>
<path fill="#8fbcaf" d="M48 89Q86 62 121 80T180 70L232 55V117H48Z"/>
<path fill="#72a998" d="M99 88Q137 90 163 79T232 69V117H99Z"/>
<path fill="#dcebe3" d="M0 83Q124 78 232 88V117H0Z"/>
<g transform="translate(87 49)"><path d="M-19 25 13 -8 4 32Z" fill="#fffdf5"/><path d="M8 30 16 -6 38 23Z" fill="#32766c"/><path d="M-27 27 4 34 46 24 29 40 -11 40Z" fill="#17564e"/><path d="M-27 27 4 34 -11 40Z" fill="#559586"/></g>
<g stroke="#36786c" fill="none" stroke-linecap="round" stroke-width="1.2"><path d="M62 18q4 -2 8 2 1 -5 7 -6M84 29q3 -1 5 1 2 -4 5 -4"/><path d="M48 93h81m-43 5h18m-38 6h10m75-7h33m12 6h22" opacity=".45"/></g></svg>`;
const categories=['自动判断','定量实证','工程与算法','质性研究','纯理论研究','混合方法','文献综述'];
const roles=[['note','背景笔记'],['evidence','研究证据'],['source','文献原文'],['review','审稿意见'],['proof','出版社校样']];
let v,p,steps,job,step,tab='flow',editing=false,closed=new Set(),timer,toastTimer,searchResult=null,qText='',qPick=[],chatInput='',deep=false,blocking=false,workExtra='',activeFilter='';
const active=()=>steps.find(x=>x.id===step);
const item=id=>[...p.refs,...p.docs].find(x=>x.id===id);
const mine=()=>p.steps[step];
const onclass=x=>x?'active':'';
function toast(msg){if(!msg)return;clearTimeout(toastTimer);$('toast').hidden=false;$('toast').textContent=msg;toastTimer=setTimeout(()=>$('toast').hidden=true,4400)}
async function call(action,body={},path){
 const r=await fetch(path||'/api/do',path?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Pilot':'local'},body:JSON.stringify({pid:p?.id,action,...body})});
 const obj=await r.json();if(obj.error)throw Error(obj.error);return obj;
}
function assign(data){v=data;p=data.project;steps=data.stages;job=data.job;localStorage.pilotId=p.id}
async function load(pid=''){
 try{assign(await call('',{},'/api/snapshot?pid='+pid))}catch(e){if(pid)return load();throw e}
}
function show(){
 topbar();sidebar();desk();partner();if(job)poll();
}
const currentTab=t=>t==='flow'&&step==='draft'?'draft':t;
function topbar(){
 $('header').innerHTML=`<div class="brand">${mini('rail','Menu','研究步骤')}<img src="mark.svg" alt="">研舟<span>PaperPilot</span></div>
 <div class="projectBtn">${btn('projects',p.title,'FolderClosed','project')}${icon('ChevronsUpDown',14)}</div>
 <div class="topTabs">${[['flow','研究流程','Route'],['cycles','研究循环','RefreshCw'],['map','技术路线图','Network'],['refs','文献库','BookOpen'],['docs','材料','Files'],['draft','论文','FilePenLine']].map(([t,l,i])=>btn('tab:'+t,l,i,onclass(currentTab(tab)===t))).join('')}</div>
 <div class="tools">${v.modelStatus!=='已登录'?mini('connect','KeyRound','登录 Codex'):''}${btn('settings','项目设置','Settings2','projectSettings')}${mini('menu','CircleHelp','使用说明与退出')}${mini('partner','PanelRight','切换研舟助手')}</div>`;
}
function sidebar(){
 const n=Object.keys(p.steps).filter(k=>p.steps[k]?.approved).length;
 $('rail').innerHTML=`<div class="railTop"><div class="split"><strong>研究进度</strong><span>${n} / ${steps.length}</span></div><div class="track"><i style="width:${100*n/steps.length}%"></i></div></div><div class="railBody">
 ${[...new Set(steps.map(x=>x.group))].map((g,i)=>`<button class="group" data-action="group:${i}">${esc(g)}${icon(closed.has(i)?'ChevronRight':'ChevronDown',14)}</button>${closed.has(i)?'':steps.map((s,k)=>s.group===g?`<button data-action="step:${s.id}" class="rowStep ${onclass(s.id===step&&['flow','draft'].includes(tab))} ${p.steps[s.id]?.approved?'ok':''}"><b>${p.steps[s.id]?.approved?icon('Check',14):num(k+1)}</b>${esc(s.name)}${job&&job.stage===s.id?icon('LoaderCircle',14):p.steps[s.id]?.body&&!p.steps[s.id].approved?'<i></i>':''}</button>`:'').join('')}`).join('')}</div>
 <div class="railFoot">${btn('log','工作记录','History')}${mini('create','FolderPlus','新建项目')}</div>`;
}
function desk(){
 $('desk').innerHTML=tab==='map'?MapUI.html():tab==='cycles'?CycleUI.html():tab==='refs'?library():tab==='docs'?materials():flow();
 if($('interest')){
    const cached=sessionStorage.getItem('interest-'+p.id);
    if(cached!==null)$('interest').value=cached;
    $('kind').value=sessionStorage.getItem('kind-'+p.id)||p.kind;
    $('interest').disabled=$('kind').disabled=!!job;
 }
 if($('extra'))$('extra').disabled=!!job;
 if(editing&&$('editor'))$('editor').focus();
}
function partner(){
 const empty=!p.chat.length;
 $('partner').innerHTML=`<div class="chatTop"><span class="avatar">${icon('Sparkles',19)}</span><div><b>研舟助手</b><small><i class="dot ${v.modelStatus!=='已登录'?'off':''}"></i>Codex · ${esc(v.modelStatus)}</small></div>${mini('partner','PanelRight','收起助手')}</div>
 <div id="thread">${empty?`<div class="hello"><div class="kicker">${icon('MessageSquare',16)} 和我讨论</div><p>${p.topic?'我会结合当前课题和已选材料，帮你核对证据、检查思路，或一起改稿。':'你好，我是研舟。告诉我你对什么感兴趣，或者你手边有什么材料。我们可以一起把它变成值得研究的问题。'}</p></div>
 <div class="hints">${(p.topic?['这个课题有哪些替代解释？','目前还缺什么证据？','帮我质疑一下当前方案']:['还没选题，从哪里开始？','只有一份数据，怎么找选题？','给我解释一下研究流程']).map((t,i)=>btn('hint:'+i,t,'ArrowUp','hint')).join('')}</div>`:''}
 ${p.chat.map(m=>`<div class="bubble ${m.role==='研舟'?'ai':'me'}"><small>${esc(m.role)}　${dt(m.at)}</small><div class="prose">${m.role==='研舟'?markup(m.text):esc(m.text)}</div></div>`).join('')}${job?`<div class="workStatus"><i></i><span data-progress>${esc(job.msg)}</span>${mini('stop','CircleStop','停止')}</div>`:''}</div>
 <div class="chatBottom"><div class="composer"><textarea id="say" rows="3" placeholder="问我问题，或说说你的想法…" ${job?'disabled':''}>${esc(chatInput)}</textarea>
 <div class="split">${btn('deep','查文献','Search','toggle '+onclass(deep),'启用两轮公开检索后再回答')}${btn('send','','ArrowUp','send','发送消息')}</div></div>
 <small>${deep?'根据问题提炼公开检索词，请勿包含隐私。':'Enter 发送 · Shift + Enter 换行'}</small></div>`;
 $('thread').scrollTop=$('thread').scrollHeight;
 if(v.modelStatus!=='已登录')$('thread').insertAdjacentHTML('afterbegin',`<section class="login-help"><b>${esc(v.modelStatus)}</b><p>AI 任务需要你自己的账号。手动编辑和路线图绘制可以直接使用。</p><div class="actions">${primary('connect','登录 Codex','KeyRound')}${btn('checkLogin','检查登录','','small')}</div></section>`);
}
const primary=(a,l,i='ArrowRight')=>btn(a,l,i,'primary');
const soft=(a,l,i)=>btn(a,l,i,'soft');
function flow(){
 const s=active(),a=mine(),isFirst=step==='ideate',index=steps.indexOf(s),next=steps[index+1],busy=job&&job.stage===step,selCount=p.docs.filter(x=>x.enabled).length;
 const msg=p.logs[0];
 let warning='';
 if(s.gate==='topic'&&!p.topic)warning='请先在项目中填写并确认选题。';
 if(s.gate==='sources'&&!p.refs.some(r=>r.enabled))warning='需要已选用的文献。可以检索或导入 RIS / BibTeX。';
 if(s.gate==='results'&&!p.steps.analysis?.approved)warning='需要先核对并确认第 11 步的研究结果。';
 if(s.gate==='evidence'&&!p.docs.some(d=>d.enabled&&d.role==='evidence'))warning='需要先添加真实的研究证据，或理论原文与推导记录。';
 if(s.gate==='decision'&&!p.docs.some(d=>d.enabled&&d.role===(step==='proof'?'proof':'review')))warning='请先上传真实的审稿意见或出版社校样。';
 const shortcut=({topic:'topic',evidence:'tab:docs',decision:'tab:docs',sources:'tab:refs',results:'step:analysis'})[s.gate];
 const tools=`<div class="actions">${btn('edit',a?'编辑':'自己填写','PencilLine','small')}${p.versions.some(v=>v.stage===step)?mini('history','History','查看历史版本'):''}${a?mini('export','Download','导出与复制'):''}</div>`;
 const runButtons=`<div class="actions">${primary('run',isFirst?'帮我探索选题':step==='search'?'检索并研读':step==='draft'?'撰写初稿':'生成本步成果','Sparkles')}${isFirst?soft('topic','已有选题','Check'):soft('auto','自动推进','Play')}</div>`;
 const latest=msg&&['pause','error'].includes(msg.type)&&!job?`<div class="notice ${msg.type}">${icon(msg.type==='error'?'TriangleAlert':'CirclePause')}<span>${esc(msg.msg)}</span>${mini('dismiss','X','关闭提示')}</div>`:'';
 const status=job?`<div class="running"><div class="split"><div class="actions"><i class="spinner"></i><span data-progress>${esc(job.msg)}</span></div>${btn('stop','停止','Square','small')}</div><div class="beam"></div></div>`:latest;
 const intro=`<div class="stepMeta"><span>STEP ${num(index+1)} / ${steps.length}</span>${icon('ChevronRight',13)}${esc(s.group)}</div>
 <div class="split title"><h1>${esc(s.name)}</h1>${a?.approved?'<span class="tag">已确认</span>':editing?'':tools}</div>
 <p class="sub">${esc(s.goal)}</p>`;
 if(editing)return intro+`<div class="card editBox"><div class="split"><b>${esc(s.deliverable)}</b>${btn('history','历史版本','History','small')}</div>
 <textarea id="editor" placeholder="可输入或粘贴已有内容，支持 Markdown 格式。">${esc(a?.body||'')}</textarea>
 <div class="split"><span class="muted">Ctrl + S 保存</span><div class="actions">${btn('cancelEdit','取消')}${primary('saveBody','保存版本','Save')}</div></div></div>`;
 if(!a?.body)return intro+status+`<section class="card setup">
 <div class="wash"><div><b>${isFirst?'你想研究什么？':esc(s.deliverable)}</b><p>${isFirst?'从一个现象、问题或手边的数据说起。':esc(s.tip)}</p></div>${art}</div>
 <div class="form">${isFirst?`<label>研究兴趣与已有条件</label>
 <textarea rows="5" id="interest" placeholder="例如，我想研究不同复习方式对记忆的影响。能接触到两个班的学生，有两个月时间。">${esc(p.interest)}</textarea>
 <div class="split pathRow"><label for="kind">研究类型</label><select id="kind">${opt(categories,p.kind)}</select></div>`:`<div class="topicLine"><span>当前选题</span><b>${esc(p.topic||'尚未确定')}</b>${mini('topic','PencilLine','确认选题')}</div>
 <label>本步补充要求 <small>选填</small></label><textarea rows="4" id="extra" placeholder="可指定研究范围、比较对象、写作要求等。">${esc(workExtra)}</textarea>`}
 ${warning?`<div class="notice">${icon('Info')}<span>${esc(warning)}</span>${btn(shortcut,'前往','ArrowRight','small')}</div>`:''}
 ${!job?runButtons:''}
 </div></section>
 <div class="rowhelp">${icon(isFirst?'Compass':'Lightbulb',19)}<div><b>${isFirst?'本步会得到什么':'自动推进会在哪里停下？'}</b>
 <p>${isFirst?'最多三个可行的研究问题、各自的证据需求和中英文检索词。选定方向后，助手会继续检索和对比文献。':'助手会连续生成后续成果，遇到需要你决策、补充证据或已有版本时停下。可在工作记录中查看进展。'}</p></div></div>
 <div class="muted footline">${icon('ShieldCheck',15)} 项目保存在本机。AI 处理时会发送项目上下文和已选材料摘录。${btn('menu','了解详情','','small')}</div>`;
 const pp=p.proposal?.id===step?p.proposal:null;
 const missing=Array.from(new Set([...a.body.matchAll(/\[([DS]\d+)\]/g)].map(m=>m[1]).filter(id=>!item(id))));
 const refs=p.refs.filter(r=>a.body.includes('['+r.id+']'));
 return intro+status+`<section class="card paper">
 <div class="paperTools split"><span class="muted">${esc(a.reason)} · ${dt(a.at)}</span>
 <div class="actions">${mini('run','RefreshCw','重新生成，保存旧版')}${btn('revise','AI 修订','WandSparkles','small')}${a.approved?tools:mini('export','Download','导出与复制')}</div></div>
 ${missing.length?`<div class="notice error">未找到以下引文，导出前请补正：${esc(missing.join('、'))}</div>`:''}
 ${pp?`<div class="notice">已生成修改建议。${btn('proposal','查看对比','Eye','small')}</div>`:''}
 <article class="prose" id="output">${markup(a.body)}</article>
 ${refs.length?`<details><summary>引用文献 · ${refs.length}</summary>${refs.map(r=>`<p><button class="cite" data-action="item:${r.id}">[${r.id}]</button> ${esc(r.title)} · ${esc(r.year)}</p>`).join('')}</details>`:''}
 <div class="paperEnd"><div class="split"><div class="actions">${btn('copy','复制','Copy','small')}${btn('export','导出','FileDown','small')}</div><div class="actions">
 ${isFirst?primary('topic','确认选题'):!job?primary('approve',next?'确认并进入下一步':'标记完成','Check'):''}
 </div></div></div></section>`;
}
const refLink=r=>anchor(r.doi?'https://doi.org/'+r.doi:r.url,r.doi?'DOI':'来源')+' '+anchor(r.openUrl,'开放原文');
function refHTML(r,i,lookup){
 const k=lookup?'pick:'+i:'check:'+r.id;
 return `<div class="ref"><input aria-label="选用文献" type="checkbox" data-select="${k}" ${(lookup?qPick.includes(i):r.enabled)?'checked':''}>
 <div><button class="refTitle" data-action="${lookup?'preview:'+i:'item:'+r.id}">${!lookup?'<em>'+r.id+'</em>':''}${esc(r.title)}</button>
 <p>${esc([r.year,r.venue,r.authors?.slice(0,90)].filter(Boolean).join(' · '))}</p>
 <div class="actions small"><span class="pill">${r.abstract?'含摘要':'仅题录'}</span>${refLink(r)}</div></div></div>`;
}
function library(){
 const count=p.refs.filter(r=>r.enabled).length;
 return `<div class="split title"><h1>文献库</h1><div class="actions">${soft('addRef','手动录入','Plus')}${soft('fileRefs','导入题录','Upload')}</div></div>
 <p class="sub">按题名、关键词或 DOI 检索，导入 RIS 和 BibTeX 文件。</p>
 <div class="searchLine"><input id="query" value="${esc(qText)}" placeholder="输入关键词或 DOI，建议用英文检索"><button class="primary" data-action="search">${icon('Search')}检索</button></div>
 <p class="muted">检索词会发送至 OpenAlex、Crossref 和 Europe PMC。</p>
 ${searchResult?`<div class="split pad"><b>检索结果 · ${searchResult.items.length}</b>${btn('clearSearch','返回文献库','X','small')}</div><div class="muted">${esc(searchResult.warnings?.join('；'))}</div>
 <div class="actions pad">${primary('takeRefs','导入所选','Plus')}${btn('pickAll','全选或清空')}</div>
 ${searchResult.items.map((r,i)=>refHTML(r,i,true)).join('')}`:`<div class="split pad"><b>项目文献 · ${p.refs.length}</b>${btn('searchlog','检索记录','History','small')}</div><p class="muted">已选 ${count} / 32 篇供助手使用。点击标题可核对来源、摘要或记录阅读笔记。</p>
 ${p.refs.length?`<input id="filter" placeholder="筛选项目文献" value="${esc(activeFilter)}"><div id="filtered">${filtered()}</div>`:blank('BookOpen','文献库还是空的','你可以直接检索，或让助手根据已确认的选题自动查找相关研究。','step:search','进入检索研读') }`}`;
}
function filtered(){return p.refs.filter(r=>[r.id,r.title,r.authors,r.year,r.notes].join(' ').toLowerCase().includes(activeFilter.toLowerCase())).map(r=>refHTML(r,0,false)).join('')}
function blank(ic,t,h,a,l){return `<div class="card blank">${icon(ic,30)}<h3>${t}</h3><p>${h}</p>${soft(a,l,'ArrowRight')}</div>`}
function materials(){
 return `<div class="split title"><h1>研究材料</h1><div class="actions">${soft('paste','粘贴文字','ClipboardPaste')}${primary('import','导入文件','FileUp')}</div></div>
 <p class="sub">PDF、Word、CSV、XLSX、Markdown 或 TXT，单文件最大 25 MB。</p>
 <div class="rowhelp">${icon('ShieldCheck',22)}<div><b>已选 ${p.docs.filter(d=>d.enabled).length} / 12 份供助手使用</b><p>文件在本机提取。勾选后，模型会收到摘录或表格统计。请先去除敏感信息，检查提取范围与使用授权。</p></div></div>
 ${p.docs.map(d=>`<div class="ref"><input aria-label="选用材料" type="checkbox" data-select="check:${d.id}" ${d.enabled?'checked':''}><div><button class="refTitle" data-action="item:${d.id}"><em>${d.id}</em>${esc(d.name)}</button><p>${esc(d.summary)}</p><span class="pill">${esc(roles.find(a=>a[0]===d.role)[1])} ${esc(d.link)}</span></div></div>`).join('')||blank('Files','添加你自己的材料','导入已有的理论框架、论文原文或研究数据，给助手一个具体的研究起点。','paste','粘贴记录')}`;
}
const input=(id,l,v='',hint='')=>`<label for="${id}">${esc(l)}</label><input id="${id}" value="${esc(v)}" placeholder="${esc(hint)}">`;
const area=(id,l,val,n=3,ph='')=>`<label for="${id}">${esc(l)}</label><textarea rows="${n}" id="${id}" placeholder="${esc(ph)}">${esc(val||'')}</textarea>`;
const choose=(id,l,list,val)=>`<label for="${id}">${l}</label><select id="${id}">${opt(list,val)}</select>`;
const val=id=>$(id)?.value||'';
function modal(title,html,actions=''){
 const m=$('modal');
 m.innerHTML=`<div class="modalTop split"><h2>${esc(title)}</h2>${mini('close','X','关闭')}</div><div class="modalBody">${html}</div>${actions?'<div class="modalFoot actions">'+actions+'</div>':''}`;
 if(!m.open)m.showModal();m.scrollTop=0;
}
function close(){$('modal').close()}
function field(x){return document.querySelector('[data-action="'+x+'"]')}
const linkOpts=()=>[['','无'],...p.refs.map(r=>[r.id,r.id+'  '+r.title.slice(0,37)])];
function refForm(r={}){
 return input('reftitle','题名',r.title)+input('refauthors','作者',r.authors)+input('refvenue','期刊或会议',r.venue)+input('refyear','年份',r.year)+input('refdoi','DOI',r.doi)+input('refurl','链接',r.url)+area('refabstract','摘要',r.abstract,5)+(r.id?area('refnotes','我的阅读笔记',r.notes,4):'');
}
function getRef(){return Object.fromEntries(['title','authors','venue','year','doi','url','abstract','notes'].map(k=>[k,val('ref'+k)]))}
function uploadDialog(mode){
 const ris=mode==='fileRefs',paste=mode==='paste';
 modal(ris?'导入文献题录':paste?'粘贴文字材料':'添加研究材料',
 (paste?input('pasteName','材料名','','如：原典摘录与反例')+area('pasteBody','正文','',7):`<input type="file" id="upload" accept="${ris?'.bib,.bibtex,.ris':'.md,.docx,.pdf,.csv,.xlsx,.txt'}">`)+
 (ris?'<p class="muted">常用 RIS、BibTeX 字段。单次最多 250 条，自动去重。</p>':
 choose('role','用途',roles,tab==='cycles'||step==='analysis'||step==='collect'?'evidence':step==='revision'?'review':step==='proof'?'proof':'note')+
 choose('link','对应文献（选填）',linkOpts(),'')+'<label class="check"><input type="checkbox" id="share">选用并允许 AI 读取材料摘录或表格统计</label>'+
 (paste?'':'<div id="dataLocal" hidden><label class="check"><input type="checkbox" id="metrics">保留本机核验副本，用于研究循环的数值比较</label><p class="muted">将额外明文保存可用的逐行列值。仅在本机计算，模型接收汇总。移除该材料时一并删除副本。</p></div>')+
 '<p class="muted">保留提取文本、统计和预览。请自行保存原文件。</p>'),primary('upload:'+mode,'保存到项目','Save'));
 if(!paste&&!ris)$('upload').onchange=()=>{$('dataLocal').hidden=!/\.(csv|xlsx)$/i.test($('upload').files[0]?.name||'');$('metrics').checked=false};
}
function docInfo(d,body){
 modal(d.id+' · '+d.name,`<p>${esc(d.summary)}</p>`+choose('role','材料用途',roles,d.role)+choose('link','对应文献',linkOpts(),d.link)+
 (d.stats?`<h3>本地描述统计</h3><pre>${esc(d.stats)}</pre>`:'')+
 `<h3>本机提取结果</h3><pre>${esc(body)}</pre>`,btn('remove:'+d.id,'移除','Trash2','danger')+primary('saveDoc:'+d.id,'保存修改','Check'));
}
function reflow(t,id){
 if(!mayLeave())return;
 tab=t;if(id)step=id;
 if(t==='draft')step='draft';
 if(t==='flow'&&step==='draft'&&!id)step=p.current==='draft'?'ideate':p.current;
 editing=false;workExtra='';document.body.classList.remove('openRail','openChat');
 show();$('desk').scrollTop=0;
}
function mayLeave(){return !editing||val('editor')===(mine()?.body||'')||confirm('编辑内容尚未保存，确认放弃此次修改吗？')}
function update(data,move=false){
 assign(data);close();
 if(move){step=p.current;tab=step==='draft'?'draft':'flow';workExtra=''}
 show();if(move)$('desk').scrollTop=0;toast(data.msg);
}
async function sendAction(a,data={},move=false){const obj=await call(a,data);update(obj,move);return obj}
function poll(){
 clearTimeout(timer);
 timer=setTimeout(async()=>{
  const pid=p.id;
  try{
   const r=await call('',{},'/api/job?pid='+pid);
   if(pid!==p.id)return;
   if(!r.job||r.job.stage!==job?.stage||r.job.phase!==job?.phase||r.job.turn!==job?.turn){
    const prev=job;const latest=await call('',{},'/api/snapshot?pid='+pid);if(pid!==p.id)return;
    assign(latest);
    if(prev?.type==='run'&&step===prev.stage&&['flow','draft'].includes(tab)){
     step=p.current;tab=step==='draft'?'draft':'flow';workExtra='';$('desk').scrollTop=0;
    }
    show();
    if(!job&&p.logs[0])toast(p.logs[0].msg);
    if(!job&&prev?.type==='revise'&&p.proposal&&!$('modal').open)showProposal();
   }else{
    job=r.job;
    document.querySelectorAll('[data-progress]').forEach(x=>x.textContent=job.stopping?'正在停止…':job.msg);poll();
   }
  }catch{poll()}
 },1200);
}
function showProposal(){
 const x=p.proposal;
 modal('审阅修改',`<b>${esc(x.question)}</b><h3>修改前</h3><div class="prose">${markup(x.before)}</div><h3>建议版本</h3><div class="prose">${markup(x.after)}</div>`,btn('discard','放弃建议')+primary('take','采纳并保存版本','Check'));
}
async function remember(){
 if(!$('interest')||job)return;
 if(p.interest!==val('interest').trim()||p.kind!==val('kind'))assign(await call('project',{interest:val('interest'),kind:val('kind')}));
 sessionStorage.removeItem('interest-'+p.id);
 sessionStorage.removeItem('kind-'+p.id);
}
function showSettings(onlyTopic=false){
 modal(onlyTopic?'确认研究选题':'项目设置',
 (onlyTopic?'':input('projectTitle','项目名称',p.title)+choose('pathType','研究类型',categories,p.kind)+area('idea','研究兴趣与可用资源',p.interest))+
 area('question','我确认的研究选题',p.topic,3,'写下你准备研究的具体问题。')+
 area('notes','长期记录与要求',p.notes,4,'可记录选题边界、可用资源、目标期刊、写作语言或已经做出的决定。')+
 '<p class="muted">确认后的选题用于生成公开检索词。已生成的成果不会随设置自动重写。</p>',
 primary(onlyTopic?'topicSave':'set','保存并确认','Check'));
}
async function perform(command,el){
 const [a,id]=command.split(':');
 if(a==='close')return close();
 if(a==='partner'){
   if(matchMedia('(max-width:1100px)').matches)document.body.classList.toggle('openChat');
   else document.body.classList.toggle('noPartner');
   return;
 }
 if(a==='rail')return document.body.classList.toggle('openRail');
 if(a==='group'){closed.has(+id)?closed.delete(+id):closed.add(+id);return sidebar()}
 if(a==='hint'){chatInput=el.textContent.trim();$('say').value=chatInput;$('say').focus();return}
 if(a==='deep'){deep=!deep;return partner()}
 if(a==='stop')return sendAction('stop');
 if(['run','auto','edit','send','approve','revise','autoOk','confirmedRun','upload','saveBody','settings','topic','search'].includes(a)&&job)return toast('项目正在运行，可等待完成或按停止。');
 if(editing&&!['cancelEdit','saveBody','history','version','copy','restore'].includes(a)){
  if(['tab','step','projects'].includes(a)){if(!mayLeave())return;editing=false}
  else return toast('请先保存编辑，或取消后再操作。');
 }
 if(['tab','step','topic','settings','run','send','projects','create','edit','menu'].includes(a))await remember();
 if(command.startsWith('map-'))return MapUI.act(command,el);
 if(command.startsWith('cy-'))return CycleUI.act(command,el);
 switch(a){
 case 'connect':return modal('连接 Codex',v.modelStatus==='未检测到 Codex'?
 '<p>请使用 Windows 完整便携版，或安装 Codex CLI 并重新启动研舟。若已安装，可以在启动前设置 PILOT_CODEX 指向可执行文件。</p>':
 '<p>点击下方按钮会由本机 Codex CLI 打开官方登录页。完成后回到这里点「检查登录」。研舟无需你粘贴令牌或密码。</p><p>AI 将处理你选用的项目上下文和材料摘录，并使用自己的账号额度。若没有自动打开，请双击便携包里的 Login.cmd，或在终端运行 codex login。</p>',
 soft('checkLogin','检查登录','RefreshCw')+(v.modelStatus==='请登录 Codex'?primary('login','前往登录','ExternalLink'):''));
 case 'login':case 'checkLogin':return sendAction(a);
 case 'tab':return reflow(id);
 case 'step':return reflow(id==='draft'?'draft':'flow',id);
 case 'projects':return modal('切换论文项目',v.all.map(x=>btn('switch:'+x.id,x.title,x.id===p.id?'Check':'FolderClosed','projectItem')).join(''),primary('create','新建论文项目','Plus'));
 case 'create':return modal('新建论文项目',input('newTitle','项目名称','','我的研究课题'),primary('createOk','创建','Plus'));
 case 'switch':case 'createOk':{
  clearTimeout(timer);
  if(a==='switch')await load(id);else assign(await call('create',{title:val('newTitle')}));
  tab='flow';step=p.current;chatInput='';qText='';activeFilter='';workExtra='';deep=false;searchResult=null;editing=false;close();show();$('desk').scrollTop=0;return;
 }
 case 'settings':case 'topic':return showSettings(a==='topic');
 case 'topicSave':case 'set':{
   if(a==='topicSave'&&!val('question').trim())throw Error('请填写具体选题。');
   let data={topic:val('question'),notes:val('notes')};
   if(a==='set')Object.assign(data,{title:val('projectTitle'),kind:val('pathType'),interest:val('idea')});
   return sendAction('project',data,step==='ideate'&&!!data.topic.trim());
 }
 case 'edit':editing=true;return desk();
 case 'saveBody':{let r=await call('body',{body:val('editor'),stage:step,base:mine()?.at});editing=false;update(r);toast('已在本机保存版本。');return}
 case 'cancelEdit':if(mayLeave()){editing=false;desk()}return;
 case 'history':return modal('历史版本',p.versions.filter(x=>x.stage===step).map(x=>btn('version:'+x.key,dt(x.at)+' · '+x.reason,'History','projectItem')).join('')||'还没有旧版本。首次修改后会保留此前内容。');
 case 'version':{
  const r=await call('',{},'/api/version?pid='+p.id+'&key='+id);return modal('历史版本','<div class="prose">'+markup(r.body)+'</div>',primary('restore:'+id,'恢复此版本','RotateCcw'));
 }
 case 'restore':if(!mayLeave())return;editing=false;return sendAction('restore',{key:id});
 case 'send':{
  const q=chatInput.trim();if(!q)return toast('先输入你的问题。');
  const r=await call('chat',{question:q,stage:step,deep});chatInput='';update(r);return;
 }
 case 'auto':return modal('自动推进',`<p>从「${esc(active().name)}」开始，自动执行，逐步保存。遇到选题、研究问题、方案、证据、期刊等需要确认的事项或已有版本时会暂停。</p><p>连续运行会使用多次 Codex 调用。检索阶段会发送公开检索词，选刊阶段可查询期刊官网。可随时停止。</p>`,primary('autoOk','开始自动推进','Play'));
 case 'run':if(mine()?.body)return modal('重新生成本步',area('regen','希望助手改进什么？','',4)+'<p>原成果将保留在历史版本中。</p>',primary('confirmedRun','重新生成','RefreshCw'));
 case 'confirmedRun':case 'autoOk':{
  const extra=a==='confirmedRun'?val('regen'):workExtra;
  return sendAction('run',{stage:step,auto:a==='autoOk',extra},true);
 }
 case 'approve':{
  if(step==='analysis'&&!confirm('请核对真实数据、分析记录与结论。确认它们足以作为后续写作依据吗？'))return;
  return sendAction('approve',{stage:step},true);
 }
 case 'revise':return modal('让研舟修订',area('revisionAsk','修改要求','',3,'例如，保留引用，收窄因果表述。')+area('target','待改文字（默认整篇，可粘贴一段原文）','',4,'请粘贴原始 Markdown 中的连续文本。')+'<p class="muted">生成对比后，由你决定是否采纳。</p>',primary('askrev','生成建议','Sparkles'));
 case 'askrev':return sendAction('revise',{stage:step,question:val('revisionAsk'),selection:val('target')});
 case 'proposal':return showProposal();
 case 'discard':case 'take':return sendAction('proposal',{take:a==='take'});
 case 'copy':await navigator.clipboard.writeText(mine().body);return toast('已复制 Markdown 内容。');
 case 'export':return modal('导出 · '+active().name,'<p>自动附上文中 [S编号] 对应的参考文献。请再核对著录格式、引用范围以及待补标记。</p>',soft('copy','复制正文','Copy')+soft('download:md','Markdown','Download')+primary('download:docx','Word 文档','FileDown'));
 case 'download':{
   const res=await fetch('/api/export?pid='+p.id+'&stage='+step+'&fmt='+id);
   if(!res.ok)throw Error((await res.json()).error);
   const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=p.title+'-'+active().name+'.'+id;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);return close();
 }
 case 'paste':case 'import':case 'fileRefs':return uploadDialog(a);
 case 'upload':{
   let name,buf;
   if(id==='paste'){
      name=(val('pasteName')||'研究记录')+'.txt';
      buf=new TextEncoder().encode(val('pasteBody'));
   }else{
      const f=$('upload').files[0];if(!f)throw Error('请选择文件。');
      if(f.size>25*1024*1024)throw Error('文件超过 25 MB，请拆分后上传。');
      name=f.name;buf=new Uint8Array(await f.arrayBuffer());
   }
   let binary='';for(let i=0;i<buf.length;i+=32768)binary+=String.fromCharCode(...buf.subarray(i,i+32768));
   return sendAction('upload',{name,content:btoa(binary),role:val('role'),metrics:!!$('metrics')?.checked,enabled:!!$('share')?.checked,link:val('link')});
 }
 case 'search':{
  const q=val('query').trim();if(!q)throw Error('请填写关键词或 DOI。');
  qText=q;el.textContent='检索中…';
  try{searchResult=(await call('lookup',{q})).lookup;searchResult.q=q;qPick=[];desk()}
  finally{if(el.isConnected)el.textContent='检索'}return;
 }
 case 'pickAll':qPick=qPick.length?[]:searchResult.items.map((_,i)=>i);return desk();
 case 'clearSearch':searchResult=null;qPick=[];return desk();
 case 'takeRefs':{
   if(!qPick.length)throw Error('请先勾选要导入的题录。');
   const r=await call('addRefs',{items:qPick.map(i=>searchResult.items[i]),q:searchResult.q});
   searchResult=null;activeFilter='';qPick=[];return update(r);
 }
 case 'preview':{const r=searchResult.items[id];return modal('文献详情','<h3>'+esc(r.title)+'</h3><p>'+esc(r.authors)+'</p>'+refLink(r)+'<p>'+esc(r.abstract||'只有题录，未取得摘要。')+'</p>')}
 case 'addRef':return modal('手动添加文献',refForm(),primary('saveRef','保存','Check'));
 case 'item':{
   const r=item(id);if(!r)throw Error('文献库或材料中未找到该编号。');
   if(id.startsWith('D')){const x=await call('',{},'/api/document?pid='+p.id+'&id='+id);return docInfo(r,x.text)}
   return modal(r.id+' · 核对文献',`<p>${esc(r.source)}　${refLink(r)}</p>`+refForm(r),btn('remove:'+id,'移除','Trash2','danger')+primary('saveRef:'+id,'保存修改','Check'));
 }
 case 'saveDoc':return sendAction('item',{id,role:val('role'),link:val('link')});
 case 'saveRef':{
    let details=getRef();if(!details.title.trim())throw Error('缺少题名。');
    details.doi=details.doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i,'');
    return id?sendAction('item',{id,...details}):sendAction('addRefs',{items:[{...details,source:'手动添加'}]});
 }
 case 'remove':if(confirm('移除该条记录？正文中已有的引用不会自动改写。'))return sendAction('remove',{id});return;
 case 'searchlog':return modal('检索记录',p.searches.slice().reverse().map(r=>`<div class="log"><small>${dt(r.at)}</small><b>${esc(r.query)}</b><p>${esc(r.ids.join(' · '))}</p><span>${esc(r.warnings?.join(' '))}</span></div>`).join('')||'尚无检索记录。');
 case 'log':return modal('工作记录',p.logs.map(l=>`<div class="log"><small>${dt(l.at)}</small>${esc(l.msg)}</div>`).join('')||'项目创建于 '+dt(p.created)+'。执行步骤后在这里查看助手的进度。');
 case 'dismiss':el.closest('.notice')?.remove();return;
 case 'menu':return modal('使用研舟',`<div class="help">
 <h3>从一个想法起步</h3><p>先聊聊研究兴趣，再点「帮我探索选题」。有明确问题可以直接确认选题。自动推进会使用多轮 Codex 调用，遇到关键决定时暂停。已生成的步骤可手工编辑或让助手修订，保留最近 20 个旧版本。</p>
 <h3>证据决定结论</h3><p>请在文献库核对检索到的题录与摘要。全文可在「材料」中导入并关联到文献编号。提供真实记录后标记为「研究证据」并勾选。第 11 步需人工确认，论文可在第 14 步生成、修改与导出。</p>
 <h3>你的材料如何使用</h3><p>项目以明文保存在本机 PaperPilot/data 文件夹。通过本机登录的 Codex 处理时，项目设置、近期对话、阶段草稿、已选文献和材料摘录会发给模型。长文本只取部分内容。表格发送描述统计，不发送行预览。取消勾选不会移除先前分析中已有的内容。</p>
 <p>公开检索词会发给 OpenAlex、Crossref、Europe PMC。选刊可查询官网。请勿输入保密或可识别个人的材料。每次运行使用你的模型额度。关掉网页后任务仍可运行，退出服务才会停止本机服务。</p>
 <h3>研究循环与路线图</h3><p>研究循环可用公开文献、已有材料或本机表格核验。可选保留表格列值的本地副本。原句定位和描述比较都需要你审核。研究循环仅在明确采纳后追加到步骤。路线图可选定轮次或步骤，支持手工编辑和 SVG、PNG 导出。</p>
 <p class="muted">模型状态　${esc(v.modelStatus)} · 研舟 1.2</p></div>`,btn('exit','退出本地服务','CircleStop','danger')+btn('connect','登录与检查','KeyRound')+primary('close','知道了','Check'));
 case 'exit':if(confirm('确认关闭本机服务？下次双击启动器即可重新打开。')){await call('exit');close();document.body.innerHTML='<main class="blank"><h2>研舟已退出</h2>你的项目已保存在本机。请关闭这个页面。</main>'}return;
 }
}
function alertErr(e){
 if($('modal').open){let d=$('modal').querySelector('.formerror');if(!d){d=document.createElement('div');d.className='formerror';$('modal').appendChild(d)}d.textContent=e.message}
 else toast(e.message);
}
document.addEventListener('click',async ev=>{
 const el=ev.target.closest('[data-action]');if(!el||blocking)return;
 blocking=true;el.disabled=true;
 try{await perform(el.dataset.action,el)}catch(e){alertErr(e)}
 finally{blocking=false;el.disabled=false}
});
document.addEventListener('input',e=>{
 let x=e.target;
 if(x.id==='interest'||x.id==='kind')sessionStorage.setItem(x.id+'-'+p.id,x.value);
 if(x.id==='say')chatInput=x.value;
 if(x.id==='extra')workExtra=x.value;
 if(x.id==='query')qText=x.value;
 if(x.id==='filter'){activeFilter=x.value;$('filtered').innerHTML=filtered()}
});
document.addEventListener('change',async e=>{
 const x=e.target;if(!x.dataset.select)return;
 const [a,id]=x.dataset.select.split(':');
 if(a==='pick')qPick=x.checked?[...qPick,+id]:qPick.filter(q=>q!==+id);
 else try{await sendAction('item',{id,enabled:x.checked})}catch(e){x.checked=!x.checked;alertErr(e)}
});
document.addEventListener('keydown',e=>{
 if(e.isComposing||$('modal').open)return;
 if(e.key==='Enter'&&!e.shiftKey&&e.target.id==='say'){e.preventDefault();field('send')?.click()}
 if(e.key==='Enter'&&e.target.id==='query')field('search')?.click();
 if(e.ctrlKey&&e.key.toLowerCase()==='s'&&editing){e.preventDefault();field('saveBody')?.click()}
});
$('veil').onclick=()=>document.body.classList.remove('openRail','openChat');
window.addEventListener('beforeunload',e=>{if(editing&&val('editor')!==(mine()?.body||'')){e.preventDefault();e.returnValue=''}});
window.addEventListener('DOMContentLoaded',()=>load(localStorage.pilotId||'').then(()=>{step=p.current;tab=['map','cycles'].includes(location.hash.slice(1))?location.hash.slice(1):job?.type==='cycle'?'cycles':job?.type==='makeMap'?'map':'flow';show()}).catch(e=>$('desk').textContent='本地服务暂时不可用。请重新启动研舟。'+e.message));
window.addEventListener('hashchange',()=>{const t=location.hash.slice(1);if(p&&['map','cycles'].includes(t))reflow(t)});
