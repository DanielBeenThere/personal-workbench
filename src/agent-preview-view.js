import { agentPermissions, connectPreviewAgent, previewConnections, previewOperationPage, runPreviewAgent, updatePreviewConnection } from "./agent-preview.js?v=v1.13.3";
import { cloudWorkspace } from "./domain.js?v=v1.13.3";
import { supabaseUrl } from "./cloud-config.js?v=v1.13.3";

const clientName = new URLSearchParams(globalThis.location?.search).get("testAgent");
const authorizationId = new URLSearchParams(globalThis.location?.search).get("authorization_id");
export const agentPreviewSection = cloudWorkspace ? (authorizationId?"agent-consent":"") : (clientName?"agent-client":"");
const groupKeys = agentPermissions.map(([id]) => id);
const toolChoices = [
  ["today","查看今日重点"], ["set_today","发布今日重点"], ["read_workspace","查工作台"], ["list","查看待领任务"],
  ["claim","领取任务"], ["progress","追加进展"], ["finish","提交执行回执"], ["release","释放领取"],
  ["assign","分配任务"], ["change_workspace","编辑工作台"], ["memory","查看长期记忆"], ["assistant_memory","更新长期记忆"],
];
const toolExamples = {
 set_today:{taskIds:["任务 ID"]},
 read_workspace:{entity:"tasks",limit:6},
 claim:{taskId:"任务 ID",version:1},
 progress:{taskId:"任务 ID",progress:"进展正文"},
 finish:{claimId:"领取 ID",progress:"回执正文"},
 release:{claimId:"领取 ID"},
 assign:{taskId:"任务 ID",agentId:"接收方连接 ID"},
 change_workspace:{entity:"tasks",action:"update",id:"任务 ID",fields:{priority:true}},
 assistant_memory:{action:"remember",topic:"工作偏好",preference:"先整理材料清单"},
};

function permissionsView(h, selected) {
 const {esc}=h;
 return `<section class="settings-card agent-permissions"><h2>授予权限</h2>${agentPermissions.map(([id,title,description])=>
  `<div class="agent-permission"><label><input type="checkbox" name="permission" value="${id}" ${selected.includes(id)?"checked":""}> ${esc(title)}</label>
  <details><summary>查看操作</summary><p class="muted">${esc(description)}</p></details></div>`).join("")}</section>`;
}

function presentRecords(h, logs, tasks) {
 const {esc,button,prettyDate}=h;
 let lastDay;
 const date = new Intl.DateTimeFormat("zh-CN",{month:"long",day:"numeric"});
 const taskIds=new Set(tasks.map(task=>task.id));
 return logs.records.map(entry=>{
  const day = date.format(new Date(entry.at));
  const heading=day!==lastDay?`<h2 class="agent-log-day">${day}</h2>`:"";
  lastDay=day;
  const exists = taskIds.has(entry.taskId);
  return heading+`<section class="settings-card"><header class="row-head"><h2>${esc(entry.action)}</h2><time datetime="${esc(entry.at)}">${esc(prettyDate(entry.at))}</time></header>
  ${entry.title?`<p>${esc(entry.title)}</p>`:""}<p class="muted">${esc(entry.agent)}</p>
  ${exists?button("查看任务","agent-log-task","",`data-id="${esc(entry.taskId)}"`):""}</section>`;
 }).join("");
}

export function agentPreviewView(h) {
 const {ui,state,esc,button,toolbar,field,area,select,option,primary,empty,prettyDate}=h;
 const snapshot=state();
 const connections=cloudWorkspace?(ui.cloudAgents||[]):previewConnections(snapshot);
 const active=connections.filter(entry=>!entry.revoked&&(!cloudWorkspace||entry.connected));
 switch(ui.section) {
 case "agent-consent":{
  if(ui.agentConsentApproved) return `${toolbar("授权成功")}<div class="settings-stack"><section class="settings-card">
   <div role="status"><p>已授权，正在返回 Agent 完成连接。</p>
   <p lang="en" class="muted">Authorization approved. Returning to the Agent to finish connecting.</p></div>
   ${button("返回 Agent","agent-consent-return","primary")}</section></div>`;
  const details=ui.agentConsent;
  return `${toolbar("授权 Agent")}${details?.error?empty(esc(details.error)):details?`<form data-form="agent-consent" class="settings-stack">
   <section class="settings-card"><h2>${esc(details.name)}</h2><p class="muted">申请访问当前工作台账号</p>
   <p class="agent-address">${esc(details.redirectUri||"")}</p></section>${permissionsView(h,groupKeys)}
   <p class="muted">权限仅限当前账号。Agent 遇到需要决定的事，会在原对话询问。</p>
   <div class="button-row">${button("取消","agent-deny")}${primary("确认授权")}</div></form>`:empty("正在核对授权请求…")}`;
 }
 case "agents": return `${toolbar("Agent 接入","设置")}<div class="settings-stack agent-stack">
  <header class="row-head"><h2>我的连接</h2>${button("＋ 连接 Agent","setting-section","primary",'data-value="agent-connect"')}</header>
  ${active.map(entry=>`<section class="settings-card"><header class="row-head"><h2>${esc(entry.name)}</h2><span class="agent-tag">已连接</span></header>
  <p class="muted">${entry.lastUsed?`最近操作 · ${esc(prettyDate(entry.lastUsed))}`:"暂无操作记录"}</p>
  <div class="row-head agent-permission-row"><span>${entry.permissions.length===groupKeys.length?"与内置小助手同等权限":`已授予 ${entry.permissions.length} 组权限`}</span>
  ${button("编辑权限","agent-edit-permissions","",`data-id="${entry.id}"`)}</div>
  <div class="button-row">${button("操作记录","agent-logs","",`data-id="${entry.id}"`)}${button("撤销连接","agent-revoke","danger",`data-id="${entry.id}"`)}</div></section>`).join("")||empty("还没有已连接的 Agent。")}
  ${button("所有操作记录","agent-logs")}</div>`;
 case "agent-connect": {
  const name=ui.agentClient||"Hermes";
  const url=new URL(location.pathname,location.origin);
  url.searchParams.set("testAgent",name);
  const address=cloudWorkspace?new URL("/functions/v1/workbench-mcp",supabaseUrl).href:url.href;
  const connected=active.some(entry=>entry.name.toLowerCase().includes(name.toLowerCase()));
  return `${toolbar("连接 Agent","Agent 接入")}<div class="settings-stack">
   ${select("选择客户端","agentClient",["Hermes","其他 MCP 客户端"].map(item=>option(item,item,name)).join(""),'data-onchange="agent-client-choice"')}
   <section class="settings-card"><h2>工作台连接地址</h2><p class="agent-address">${esc(address)}</p>
   ${cloudWorkspace?"":'<p class="muted">本地测试地址，使用同一浏览器的测试账号。</p>'}
   <div class="button-row">${button("复制地址","agent-copy","soft",`data-value="${esc(address)}"`)}
   ${cloudWorkspace?"":`<a class="button" href="${esc(url.href)}" target="_blank" rel="noopener">打开测试客户端</a>`}</div></section>
   <section class="settings-card"><h2>完成连接</h2><ol class="agent-steps"><li>${cloudWorkspace?"在 Agent 的 MCP 设置中添加地址，并使用 OAuth 发起连接。":"在客户端打开上方地址。"}</li><li>在浏览器核对并确认首次授权。</li><li>首次连接成功后会自动出现在「我的连接」。</li></ol></section>
   <section class="settings-card"><header class="row-head"><h2>连接状态</h2><span class="agent-tag">${connected?"已连接":"等待授权"}</span></header>
   ${button("刷新状态","agent-refresh")}</section></div>`;
 }
 case "agent-permissions": {
  const entry=active.find(item=>item.id===ui.agentId);
  return `${toolbar("编辑权限","Agent 接入")}${entry?`<form data-form="agent-permissions" class="settings-stack"><h2>${esc(entry.name)}</h2>
  ${permissionsView(h,entry.permissions)}${primary("保存权限")}</form>`:empty("连接已撤销或不存在。")}`;
 }
 case "agent-logs": {
  const logs=ui.agentLogs||{records:[],next:null,filter:""};
  return `${toolbar("操作记录","Agent 接入")}<div class="settings-stack agent-stack">
   ${select("筛选 Agent","agentLogFilter",option("","全部 Agent",logs.filter)+connections.map(entry=>option(entry.id,entry.name,logs.filter)).join(""),'data-onchange="agent-filter"')}
   <div class="agent-log-list">${presentRecords(h,logs,snapshot.tasks)||(!logs.failed?empty("暂无操作记录。"):"")}</div>
   <div class="agent-log-tail" ${logs.next&&!logs.failed&&!logs.loading?'data-agent-log-tail':''}>${logs.loading?"正在加载记录…":logs.failed?`加载失败 ${button("重试","agent-log-retry")}`:logs.next?button("加载更多","agent-log-more"):logs.records.length?"已显示全部记录":""}</div></div>`;
 }
 case "agent-client": {
  const entry=active.find(item=>item.name===clientName);
  if(!entry)return `${toolbar("授权 Agent")}<form data-form="agent-connect" class="settings-stack"><section class="settings-card"><h2>${esc(clientName)}</h2>
  <p class="muted">申请访问 ${esc(snapshot.account.displayName||snapshot.account.email)} 的个人工作台</p></section>
  ${permissionsView(h,groupKeys)}<p class="muted">权限限当前测试账号。日常沟通在 Agent 原对话中进行。</p>
  <div class="button-row">${button("取消","agent-cancel")}${primary("确认授权")}</div></form>`;
  const chosen=ui.agentTool||"today";
  return `${toolbar("Agent 测试客户端")}<form data-form="agent-tool" class="settings-stack"><section class="settings-card">
   <header class="row-head"><h2>${esc(entry.name)}</h2><span class="agent-tag">已连接</span></header>
   <p class="muted">此窗口用来模拟 Agent 发起工具调用。</p><p class="agent-address">连接 ID · ${entry.id}</p>
   ${select("选择操作","agentTool",toolChoices.map(([id,title])=>option(id,title,chosen)).join(""),'data-onchange="agent-tool-choice"')}
   ${area("操作参数（JSON）","args",ui.agentToolInput??JSON.stringify(toolExamples[chosen]||{},null,2),'rows="5"')}
   ${primary("执行测试")}</section>
   ${ui.agentResult!==undefined?`<section class="settings-card"><h2>调用结果</h2><pre class="agent-result">${esc(ui.agentResult)}</pre></section>`:""}</form>`;
 }
 default:return "";
 }
}

export async function refreshAgentConnections(h){
 if(!cloudWorkspace)return;
 const {ui,render}=h;
 const owner=cloudWorkspace.getAccountId();
 if(!owner||ui.agentRefreshOwner===owner)return;
 ui.agentRefreshOwner=owner;
 try{
  if(ui.section==="agent-consent"){
   if(ui.agentConsent||ui.agentConsentApproved)return;
   const result=await cloudWorkspace.agentRequest("consent-details",{authorizationId});
   if(cloudWorkspace.getAccountId()!==owner||ui.section!=="agent-consent")return;
   if(result.redirectUrl){location.assign(result.redirectUrl);return;}
   ui.agentConsent=result;render();return;
  }
  const connections=await cloudWorkspace.agentRequest("connections");
  if(cloudWorkspace.getAccountId()===owner&&JSON.stringify(connections)!==JSON.stringify(ui.cloudAgents)){
   ui.cloudAgents=connections; if(!ui.dialog)render();
  }
 }catch(error){
  if(ui.section==="agent-consent"&&cloudWorkspace.getAccountId()===owner){ui.agentConsent={error:error.message};render();}
 }finally{if(ui.agentRefreshOwner===owner)ui.agentRefreshOwner=null;}
}

async function loadRecords(h,{filter=h.ui.agentLogs?.filter||"", append=false}={}) {
 const {ui,state,render}=h;
 const before=append?ui.agentLogs.next:null;
 const limit=Math.max(3,Math.min(12,Math.floor((globalThis.innerHeight-200)/110)));
 const records=append?ui.agentLogs.records:[];
 const loadedAt=append?window.scrollY:0;
 if(append&&ui.agentLogs.loading)return;
 const loading={filter,records,next:before,loadedAt,loading:true};
 if(cloudWorkspace){ui.agentLogs=loading;render();}
 try{
  const params={agentId:filter,before,limit};
  const page=cloudWorkspace?await cloudWorkspace.agentRequest("logs",params):previewOperationPage(state(),params);
  if(cloudWorkspace&&ui.agentLogs!==loading)return;
  ui.agentLogs={filter,records:[...records,...page.records],next:page.next,loadedAt};
 }catch{
  if(cloudWorkspace&&ui.agentLogs!==loading)return;
  ui.agentLogs={filter,records,next:before,failed:true,loadedAt};
 }
 if(ui.section==="agent-logs")render();
}

function returnToAgent(ui) {
 const approved=ui.agentConsentApproved;
 if(ui.section!=="agent-consent"||!approved||cloudWorkspace.getAccountId()!==approved.owner)return;
 clearTimeout(approved.timer);
 location.assign(approved.redirectUrl);
}

export async function agentPreviewAction(action,h,event) {
 const {ui,state,api,render,notify,confirmation,openTask}=h;
 const control=event.target.closest("[data-action]")||event.target;
 const {id,value}=control.dataset;
 const form=event.type==="submit"?new FormData(event.target):null;
 switch(action){
 case "agent-client-choice":ui.agentClient=event.target.value;render();return;
 case "agent-refresh":await refreshAgentConnections(h);render();return;
 case "agent-copy":await navigator.clipboard.writeText(value);notify("已复制连接地址");return;
 case "agent-consent-return":returnToAgent(ui);return;
 case "form:agent-consent":
 case "agent-deny":{
  if(!cloudWorkspace||ui.agentConsentPending||ui.agentConsentApproved)return;
  const approve=action==="form:agent-consent";
  const owner=cloudWorkspace.getAccountId();
  ui.agentConsentPending=true;
  try {
   const result=await cloudWorkspace.agentRequest("consent-decision",{authorizationId,approve,
    permissions:form?.getAll("permission")||[]});
   if(ui.section!=="agent-consent"||cloudWorkspace.getAccountId()!==owner)return;
   if(!approve){location.assign(result.redirectUrl);return;}
   ui.agentConsentApproved={owner,redirectUrl:result.redirectUrl,timer:setTimeout(()=>returnToAgent(ui),1600)};
   render();
  } finally {ui.agentConsentPending=false;}
  return;
 }
 case "form:agent-connect":connectPreviewAgent(api,clientName,form.getAll("permission"));render();return;
 case "agent-cancel":location.assign(location.pathname);return;
 case "agent-edit-permissions":ui.agentId=id;ui.section="agent-permissions";render();return;
 case "form:agent-permissions":
  if(cloudWorkspace)await cloudWorkspace.agentRequest("permissions",{id:ui.agentId,permissions:form.getAll("permission")});
  else updatePreviewConnection(api,ui.agentId,form.getAll("permission"));
  ui.section="agents";await refreshAgentConnections(h);render();return;
 case "agent-revoke":{
  const name=(cloudWorkspace?ui.cloudAgents||[]:previewConnections(state())).find(item=>item.id===id)?.name;
  confirmation("撤销连接？",`撤销后，${name||"该 Agent"} 将无法访问当前账号。`,async()=>{
   if(cloudWorkspace)await cloudWorkspace.agentRequest("revoke",{id});
   else updatePreviewConnection(api,id,[],true);
   ui.dialog=null;await refreshAgentConnections(h);render();
  });
  return;
 }
 case "agent-logs":ui.section="agent-logs";loadRecords(h,{filter:id||""});return;
 case "agent-filter":loadRecords(h,{filter:event.target.value});window.scrollTo(0,0);return;
 case "agent-log-more":if(ui.agentLogs?.next)loadRecords(h,{append:true});return;
 case "agent-log-retry":loadRecords(h,{append:Boolean(ui.agentLogs?.next)});return;
 case "agent-log-task":openTask(id);return;
 case "agent-tool-choice":ui.agentTool=event.target.value;ui.agentResult=undefined;ui.agentToolInput=undefined;render();return;
 case "form:agent-tool":{
  const name=clientName;
  const agent=previewConnections(state()).find(item=>item.name===name&&!item.revoked);
  if(!agent)throw new Error("连接已撤销。");
  ui.agentToolInput=String(form.get("args"));
  const owner=state().account.email;
  try{
   const response=await runPreviewAgent(api,agent.id,form.get("agentTool"),JSON.parse(ui.agentToolInput));
   if(state().account.email===owner)ui.agentResult=JSON.stringify(response,null,2);
  }catch(error){if(state().account.email===owner)ui.agentResult=error instanceof SyntaxError?"请输入有效的 JSON 参数。":error.message;}
  if(state().account.email===owner)render();
  return;
 }
 }
}
