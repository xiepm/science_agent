'use strict';
// Minimal bootstrap. A portable installation always uses its own components.
const {spawn}=require('node:child_process');
const port=Number(process.env.PILOT_PORT||43187);
const base='http://127.0.0.1:'+port;
function openBrowser(){
 if(process.env.PILOT_NO_OPEN==='1')return;
 const command=({win32:'explorer.exe',darwin:'open'})[process.platform]||'xdg-open';
 const browser=spawn(command,[base],{detached:true,windowsHide:true,stdio:'ignore'});
 browser.on('error',()=>console.log('请在浏览器打开 '+base));
 browser.unref();
}
(async()=>{
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('PILOT_PORT 需要填写有效端口。');
 console.log('研舟  ·  '+base);
 let exists;
 try{
  exists=await fetch(base+'/api/health',{redirect:'manual',signal:AbortSignal.timeout(3000)});
 }catch(err){if(err.cause?.code!=='ECONNREFUSED')throw Error('请检查本机端口 '+port+' 是否被占用。')}
 if(exists){
  if((await exists.json().catch(()=>null))?.app!=='PaperPilot')throw Error('本机端口已被其他服务占用。');
  console.log('已有研舟实例。若要更换版本，请先在原工作台的帮助菜单退出服务。');
  return openBrowser();
 }
 console.log('请保留此窗口。完成工作后可按 Ctrl + C，或在页面的帮助菜单退出。');
 require('../server.cjs').once('listening',openBrowser);
})().catch(e=>{console.error(e.message);process.exitCode=1});
