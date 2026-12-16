import {api,cloudWorkspace,localDay,openDeadlines,sortTasksByDue,strategicThemeGroups,workloadUnits,assignees as people} from './domain.js?v=v1.13.2';
import {dueReminders,markRemindersRead} from './task-reminders.js?v=v1.13.2';
import {configureOutlook} from './outlook-view.js?v=v1.13.2';
import {searchWorkspace} from './workspace-search.js?v=v1.13.2';
import {authView, settingsView, appendReleaseHistory, ideaView, chatView, searchResults, settingsAction, bindVoice, archiveReminders, syncAssistant, syncAssistantSession, closeAssistantChat, runDailyFocus, hasUnreadDailyFocus, markDailyFocusRead, agentIntegrationEnabled} from './settings.js?v=v1.13.2';
import {agentPreviewSection,refreshAgentConnections} from './agent-preview-view.js?v=v1.13.2';
import {agentAssignment,assignmentLabel,previewConnections} from './agent-preview.js?v=v1.13.2';
import {configurePlanner} from './planner-view.js?v=v1.13.2';
import {plannedTaskPath} from './planner.js?v=v1.13.2';
import {bindSplashPosition,needsSplash,splashScreen,splashSettings,updateSplashDraft} from './splash.js?v=v1.13.2';

const app = document.querySelector('#app');
// A plain home-screen launch resumes the current view. Auth callbacks still need navigation.
globalThis.launchQueue?.setConsumer(({targetURL})=>{
 if(!targetURL)return;
 const target=new URL(targetURL);
 const root=new URL('../',import.meta.url);
 const entry=target.pathname===root.pathname||target.pathname===root.pathname+'index.html';
 if(target.origin===root.origin&&entry&&(target.search||target.hash)&&target.href!==location.href){
  location.assign(target.href);
 }
});
// iPadOS can report a Mac platform when requesting the desktop site.
const {userAgent,platform,maxTouchPoints}=navigator;
if(!/Android/i.test(userAgent)&&(/iPhone|iPad|iPod/i.test(userAgent)||(platform==='MacIntel'&&maxTouchPoints>1))){
 document.documentElement.dataset.appleMobile='true';
}
const state = () => api.store.get();
const makeId = () => crypto.randomUUID();
const completedPageLabel = '已完成项目';
const nav = [['today','今日重点'],['themes','任务清单'],['rewards','奖励中心']];
const statuses = ['未开始','进行中','等待中','逾期','已完成'];
const customAssignee = '其他／自定义';
const chartPageSize = 10;
const firstTrackedChartDay = '2026-11-11';
const ui = {
  page:'today', section:agentIntegrationEnabled?agentPreviewSection:'', themeId:null, mobileTree:false, sidebar:false, collapsed:false, defaultTheme:false,
  editingThemes:false, expanded:new Set(), dialog:null, doneTab:'details', historyDays:14, chartDays:chartPageSize,
  toast:'', chat:null, authMode:'login', authMessage:'', captcha:'', authChallenge:false,
  workspaceQuery:'', searchOrigin:null, searchTheme:false
};
const esc = (value='') => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const icon = name => ({menu:'<span class="menu-lines" aria-hidden="true"></span>',chevron:'<span class="chevron" aria-hidden="true"></span>',star:'<span class="star" aria-hidden="true">★</span>',search:'<span class="search-icon" aria-hidden="true"></span>',plus:'<span class="plus-icon" aria-hidden="true"></span>'}[name] || '');
const button = (text,action,cls='',attributes='') => `<button type="button" class="button ${cls}" data-action="${action}" ${attributes}>${text}</button>`;
const primary = text => `<button class="button primary" type="submit">${text}</button>`;
const field = (label,name,value='',type='text',attrs='') => `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const dateField = value => `<label class="field"><span id="task-due-label">计划完成时间</span><span class="date-control ${value?'':'date-empty'}"><input name="due" type="date" aria-labelledby="task-due-label" value="${esc(value)}"><span class="date-hint" aria-hidden="true">选择日期${icon('chevron')}</span></span></label>`;
const area = (label,name,value='',attrs='') => `<label class="field"><span>${label}</span><textarea name="${name}" ${attrs}>${esc(value)}</textarea></label>`;
const option = (val,text,current,disabled=false) => `<option value="${esc(val)}" ${String(val)===String(current)?'selected':''} ${disabled?'disabled':''}>${esc(text)}</option>`;
const select = (label,name,options,attrs='') => `<label class="field"><span>${label}</span><select name="${name}" ${attrs}>${options}</select></label>`;
const taskSelect = (label,name,value,options) => `<div class="field dropdown"><label id="field-${name}" for="trigger-${name}">${label}</label><select name="${name}" hidden aria-hidden="true" tabindex="-1">${options}</select><button id="trigger-${name}" class="dropdown-trigger" type="button" data-action="open-options" aria-labelledby="field-${name}" aria-haspopup="listbox" aria-expanded="false"><span>${esc(value)}</span>${icon('chevron')}</button></div>`;
const checkbox = (label,name,checked) => `<label class="check ${checked?'checked':''}"><input type="checkbox" name="${name}" ${checked?'checked':''}>${label}</label>`;
const avatar = (name,size='') => `<img class="avatar ${size}" src="./assets/avatar-${/^(cool|warm)-(male|female)$/.test(name)?name:'cool-female'}.png" alt="" draggable="false">`;
const prettyDate = value => {const date = new Date(value);return isNaN(date.valueOf()) ? '' : new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(date).replace(/月|日/g, '/').replace('/ ', ' ');};
const safeURL = value => {try {const url = new URL(value); return ['http:','https:'].includes(url.protocol) ? esc(url.href) : '';} catch {return '';}};
const sidebarButton = (extra='',label='切换侧栏') => button(icon('menu'),'sidebar',`icon-button sidebar-toggle ${extra}`,`aria-label="${label}"`);
const toolbar = (title,back='') => `<header class="page-header"><div class="page-heading">${sidebarButton()}<h1>${title}</h1>${back?button('‹ '+back,'back','text-button page-back'):''}</div></header>`;
const floatingBack = () => button('<span aria-hidden="true"></span>','back','floating-back','aria-label="返回上一级"');
const editConfirmation = action => `<footer class="edit-confirm">${button('确认',action,'primary full')}</footer>`;
const empty = text=>`<p class="empty">${text}</p>`;
const outlook=configureOutlook({cloudWorkspace,state,localDay,ui,render,notify,confirmation:(...args)=>confirmation(...args)});
const helpers = {outlook,ui,state,api,esc,button,primary,field,area,select,option,checkbox,avatar,toolbar,empty,safeURL,makeId,prettyDate};
const planner=configurePlanner(helpers,{localDay,render,notify,complete:(item)=>complete(item),createTask:picker=>openTask(null,null,null,picker),app});

function navBar() {
  const current=ui.page==='deadlines'?'today':['done','search','ideas'].includes(ui.page)?'themes':ui.page;
  return `<nav class="tabs main-tabs" aria-label="待办板块">${nav.map(([name,label])=>button(label,'navigate',current===name?'selected':'',`data-value="${name}" ${current===name?'aria-current="page"':''}`)).join('')}</nav>`;
}

function accountAvatar() {
  const account = state().account;
  return account.avatar?.startsWith('data:image/') ? `<img alt="" class="avatar" src="${esc(account.avatar)}">` : `<span class="account-avatar">${esc((account.displayName||'D')[0])}</span>`;
}

function sidebar() {
  return `${ui.sidebar?'<button class="menu-shade" data-action="sidebar" aria-label="关闭侧栏"></button>':''}<aside class="sidebar ${ui.sidebar?'sidebar-open':''}">
    <h2>个人工作台</h2>${button('<span class="module-full">待办清单</span><span class="module-small">待办</span>','workbench','selected module')}
    <footer>${accountAvatar()}<strong>${esc(state().account.displayName||'Daniel')}</strong>${button('设置','settings','','aria-label="设置"')}</footer>
  </aside>`;
}

function taskItem(task,{card=false,kind='',pastDue=false,tree=false,deadlinePath=null}={}) {
  const isTheme=kind==='theme';
  const root=!isTheme&&!task.parentId;
  const children=root?state().tasks.filter(item=>item.parentId===task.id):[];
  const openChildren=children.filter(item=>item.status!=='已完成');
  const expandable=root&&(tree||openChildren.length>0);
  const expanded=expandable&&ui.expanded.has(task.id);
  const progress=children.length?Math.round(100*children.filter(item=>item.status==='已完成').length/children.length):null;
  const status=task.status==='等待中'?'waiting':task.status==='逾期'?'overdue':'';
  const kindLabel=isTheme?'战略主题':task.parentId?'二级任务':kind==='root'?'一级任务':'';
  const due=task.due?(pastDue?`<span class="overdue">${esc(task.due)}</span>`:esc(task.due)):'';
  const path=deadlinePath?.map(esc).join(' › ');
  const detailPrefix=deadlinePath?path:kindLabel;
  const details=`<p>${detailPrefix?detailPrefix+' · ':''}<span class="${status}">${esc(task.status)}</span>${deadlinePath?'':`${progress===null?'':' · 完成进度 '+progress+'%'}${due?' · '+due:''}`}</p>`;
  const summary=String(task.guidance?.summary??'').trim();
  const title=`${task.priority?icon('star'):''}<span class="task-title">${esc(isTheme?task.name:task.title)}</span>`;
  const heading=expandable?button(icon('chevron')+title,'expand',`task-disclosure ${expanded?'expanded':''}`,
    `data-id="${esc(task.id)}" aria-expanded="${expanded}"`):title;
  const row=`<article class="task-card ${task.priority?'priority':''} ${card?'today-card':''}">
   <div class="task-copy"><h3>${heading}</h3>
   ${details}
   ${!deadlinePath&&summary?`<p class="task-guidance-title">${esc(summary)}</p>`:''}
   </div>
   ${button(isTheme?'查看主题':card?'查看任务':'编辑',isTheme?'edit-theme':'edit-task',task.priority?'soft':'',`data-id="${esc(task.id)}"`)}
  </article>`;
  if(!expandable)return row;
  return `<div class="task-family ${tree?'tree-family':''}">${row}${expanded?`<div class="tree-children">
    ${sortTasksByDue(openChildren).map(item=>taskItem(item,{card,deadlinePath:deadlinePath?[...deadlinePath,task.title]:null})).join('')}
    ${tree?button('新增二级任务','new-task','',`data-parent="${esc(task.id)}"`):''}
  </div>`:''}</div>`;
}
const deadlineWeekday = new Intl.DateTimeFormat('zh-CN',{weekday:'short',timeZone:'UTC'});
function deadlines(data) {
  const today=localDay();
  let currentYear;
  const tasks=openDeadlines(data,today);
  const events=outlook.dates();
  const days=[...new Set([...tasks.keys(),...events.keys()])].sort();
  const sections=days.map(day=>{
    const entries=tasks.get(day)||[];
    const appointments=events.get(day)||[];
    const [year,month,date]=day.split('-').map(Number);
    const pastDue=day<today;
    const yearHeading=year===currentYear?'':`<h2 class="deadline-year">${year} 年</h2>`;
    currentYear=year;
    return `${yearHeading}<section class="deadline-day"><h3><time datetime="${day}"${pastDue?' class="overdue"':''}>${month} 月 ${date} 日</time><small>${day===today?'今天 · ':''}${deadlineWeekday.format(new Date(day))}</small></h3>
      <div class="deadline-entries">${appointments.map(event=>outlook.eventCard(helpers,event)).join('')}${entries.map(({item,kind})=>
        taskItem(item,{card:true,kind,pastDue,deadlinePath:kind==='theme'?[]:plannedTaskPath(data,item.id)})).join('')}</div></section>`;
  }).join('');
  return `${toolbar('今日重点')}<section class="deadline-list plan-deadlines">${planner.tabs()}${sections||empty('暂无有截止日期的任务或日程。')}${outlook.footer(helpers)}</section>`;
}

function themeList() {
  const data=strategicThemeGroups(state());
  return `<section class="theme-list card"><header><h2>战略主题</h2><div class="theme-actions">
  ${button('编辑分组','groups')}${button('编辑主题','theme-mode',ui.editingThemes?'selected':'',`aria-pressed="${ui.editingThemes}"`)}
  <div class="theme-action-icons">${ui.editingThemes?button(icon('plus'),'edit-theme','icon-button','aria-label="新建主题" title="新建主题"'):''}
  ${button(icon('search'),'workspace-search','icon-button workspace-search-button','aria-label="搜索工作台" title="搜索"')}</div></div></header>
  ${data.map(group=>{
    return `<section class="topic-group"><h3>${esc(group.name)}</h3><div>${group.items.map(theme=>{
      const selected=theme.id===ui.themeId;
      const trailing=ui.editingThemes?'<span class="topic-edit-label">编辑</span>':`${selected?'<small>当前查看</small>':''}${icon('chevron')}`;
      return `<button class="topic-tile ${theme.priority?'priority':''} ${selected?'topic-selected':''}" data-action="${ui.editingThemes?'edit-theme':'open-theme'}" data-id="${esc(theme.id)}">${theme.priority?icon('star'):''}<span>${esc(theme.name)}</span>${trailing}</button>`;
    }).join('')}</div></section>`;
  }).join('')}
  ${ui.editingThemes?editConfirmation('theme-mode'):`<div class="theme-footer theme-shortcuts">${button('灵感池','navigate','','data-value="ideas"')}${button(completedPageLabel,'navigate','','data-value="done"')}${button('未归类项目','open-theme','','data-id=""')}</div>`}</section>`;
}

function taskTree() {
  const theme=state().themes.find(item=>item.id===ui.themeId);
  const tasks=state().tasks.filter(item=>(item.themeId||null)===ui.themeId&&item.status!=='已完成');
  return `<section class="task-tree card ${theme?'linked-task-tree':''}"><header><h2>${esc(theme?.name||'未归类项目')}</h2><small>主题内任务</small>${button('新增一级任务','new-task','soft')}</header>
  ${sortTasksByDue(tasks.filter(task=>!task.parentId)).map(task=>taskItem(task,{tree:true})).join('')||empty('这个主题还没有任务。')}${button(completedPageLabel,'navigate','mobile-only','data-value="done"')}</section>`;
}

function themes() {
  return `${toolbar(ui.mobileTree?esc(state().themes.find(t=>t.id===ui.themeId)?.name||'未归类项目'):'战略主题',ui.mobileTree?(ui.searchTheme?'返回搜索':'战略主题'):'')}<div class="theme-layout ${ui.mobileTree?'show-tree':''}">${themeList()}${taskTree()}</div>`;
}

function workspaceResults(data) {
  if(!ui.workspaceQuery.trim())return empty('输入关键词搜索战略主题、任务或灵感。');
  const groups=searchWorkspace(data,ui.workspaceQuery);
  if(!groups.length)return empty('没有找到相关结果。');
  const highlighted=parts=>parts.map((part,i)=>i%2?`<mark>${esc(part)}</mark>`:esc(part)).join('');
  return groups.map(({label,results})=>`<section class="workspace-result-group"><h2>${label}</h2>${results.map(result=>
    button(`<span class="workspace-result-copy"><strong>${highlighted(result.title)}</strong>${result.path?`<small>${esc(result.path)}</small>`:''}${result.snippet?`<small>${highlighted(result.snippet)}</small>`:''}</span>${icon('chevron')}`,
      result.action,'workspace-result',`data-id="${esc(result.id)}"`)).join('')}</section>`).join('');
}

function workspaceSearch(data) {
  return `${toolbar('搜索','返回')}<section class="workspace-search">
    <div class="workspace-search-controls" role="search"><div class="workspace-search-field">${icon('search')}
    <input class="workspace-search-input" type="search" aria-label="搜索关键词" placeholder="搜索主题、任务或灵感" value="${esc(ui.workspaceQuery)}">
    ${button('×','workspace-search-clear','icon-button text-button','aria-label="清空关键词"')}</div></div>
    <div class="workspace-search-results">${workspaceResults(data)}</div></section>`;
}

function openTheme(id) {
  ui.themeId=id||null;
  ui.mobileTree=true;
  const first=state().tasks.find(task=>!task.parentId&&(task.themeId||null)===ui.themeId);
  if(first)ui.expanded.add(first.id);
  render();
}

function history() {
  const data=state();
  const rows=data.completions.filter(entry=>!entry.revokedAt).map(entry=>({
    id:entry.itemId, label:entry.title, type:{theme:'theme',task1:'root',task2:'child'}[entry.kind], completedAt:entry.at
  }));
  const iso=value=>{const d=new Date(value); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  const groups=rows.sort((a,b)=>String(b.completedAt).localeCompare(String(a.completedAt))).reduce((result,record)=>{
    (result[iso(record.completedAt)]??=[]).push(record);return result;
  },{});
  const days=Object.keys(groups);
  const latest=new Date(Math.max(Date.now(),...rows.map(row=>new Date(row.completedAt).valueOf())));
  // The original reporting period includes zero-count days with no completion entry.
  const oldest=data.completions.reduce((earliest,entry)=>{
    const day=iso(entry.at);
    return day<earliest?day:earliest;
  },[firstTrackedChartDay,iso(latest)].sort()[0]);
  const allowance=Math.max(4,...Object.values(groups).map(items=>items.length));
  const tickStep=Math.max(1, Math.ceil(allowance/6));
  const scale=Math.ceil(allowance/tickStep)*tickStep;
  const ticks=Array.from({length:scale/tickStep+1},(_,i)=>`<span>${i*tickStep}</span>`).join('');
  const details=days.slice(0,ui.historyDays).map(day=>`<section class="date-group"><h3>${day.replace(/-/g,' / ')} <small>${groups[day].length} 项</small></h3>${groups[day].map(row=>button(`<time>${new Date(row.completedAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</time>${row.type==='theme'?icon('star'):''}<span>${esc(row.label)}</span>${icon('chevron')}`,row.type==='theme'?'edit-theme':'edit-task',`history-row ${row.type}`,`data-id="${esc(row.id)}"`)).join('')}</section>`).join('');
  const chartDates=Array.from({length:ui.chartDays},(_,index)=>new Date(latest.getFullYear(),latest.getMonth(),latest.getDate()-index))
    .filter(date=>iso(date)>=oldest);
  const moreDates=iso(chartDates.at(-1))>oldest;
  const chart=chartDates.map((d,index)=>{
    const key=iso(d); const items=groups[key]||[];
    const counts=['theme','root','child'].map(type=>items.filter(entry=>entry.type===type).length);
    const monthStart=index>0&&d.getDate()===new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
    return `${monthStart?`<h3 class="chart-month">${d.getFullYear()} 年 ${d.getMonth()+1} 月</h3>`:''}<div class="chart-row" style="--tick-length:${tickStep/scale*100}%"><time datetime="${key}">${key.slice(5).replace('-','/')}</time><div class="bar" role="img" aria-label="主题 ${counts[0]}，一级任务 ${counts[1]}，二级任务 ${counts[2]}，合计 ${items.length}">${['theme','root','child'].map((type,j)=>`<i class="${type}" style="width:${counts[j]/scale*100}%"></i>`).join('')}<span class="bar-total" aria-hidden="true">${items.length}</span></div></div>`;
  }).join('');
  return `${toolbar(completedPageLabel,'战略主题')}<section class="history"><div class="tabs">${button('明细','history-tab',ui.doneTab==='details'?'selected':'','data-value="details"')}${button('统计','history-tab',ui.doneTab==='chart'?'selected':'','data-value="chart"')}</div>
  ${ui.doneTab==='details'?details||empty('暂无已完成任务。'):`<h3 class="chart-month">${latest.getMonth()+1} 月</h3><div class="legend"><span>战略主题</span><span>一级任务</span><span>二级任务</span></div><div class="history-chart">${chart}<div class="chart-row"><span></span><div class="chart-ticks">${ticks}</div></div><div class="chart-axis">完成数量（项）</div></div>`}
  ${ui.doneTab==='chart'
    ? (moreDates?button('展开更早日期','history-more','soft chart-more'):'')
    : (days.length>ui.historyDays?button('加载更多','history-more','soft'):'')}</section>`;
}

function taskForm(task) {
  const data=state(), themes=[{id:'',name:'未归类'},...data.themes.filter(t=>t.status!=='已完成'||t.id===task.themeId)];
  const hasChildren=data.tasks.some(t=>t.parentId===task.id);
  const parents=hasChildren?[]:data.tasks.filter(t=>!t.parentId&&t.id!==task.id&&(t.themeId||'')===(task.themeId||''));
  const selectedPrerequisites=new Set(task.prerequisites||[]);
  const dependencyMap=new Map(data.tasks.map(item=>[item.id,item.prerequisites||[]]));
  function wouldCycle(candidate) {
    if(!task.id)return false;
    const pending=[candidate],visited=new Set();
    while(pending.length){
      const id=pending.pop();
      if(id===task.id)return true;
      if(visited.has(id))continue;
      visited.add(id);
      pending.push(...(dependencyMap.get(id)||[]));
    }
    return false;
  }
  const updateRows=(task.updates||[]).slice().sort((a,b)=>b.at.localeCompare(a.at)).map(update=>`<li><strong>${esc(prettyDate(update.at))} · ${esc(update.author)}</strong><p>${esc(update.body)}</p></li>`).join('');
  const guidance=task.guidance||{};
  const connected=(cloudWorkspace?ui.cloudAgents||[]:agentIntegrationEnabled?previewConnections(data):[])
   .filter(item=>(!item.revoked&&(!cloudWorkspace||item.connected))||agentAssignment(item.id)===task.assignee);
  const assignedToPreset=people.includes(task.assignee)||connected.some(item=>agentAssignment(item.id)===task.assignee);
  const assignee=assignedToPreset?task.assignee:task.assignee?customAssignee:'本人';
  const showCustomAssignee=assignee===customAssignee;
  return `<form data-form="task" class="editor">
  ${field('任务名称','title',task.title,'text','required')}
  ${checkbox('标为重点任务','priority',task.priority)}
  ${area('任务描述（可选）','description',task.description,'rows="3"')}
  ${dateField(task.due)}
  <div class="field">
   <span id="task-workload-label">预计工作量</span>
   <div class="task-workload" role="group" aria-labelledby="task-workload-label">
    <input name="workloadAmount" type="number" inputmode="decimal" step="any" placeholder="输入数字" aria-label="工作量数字" value="${esc(task.workload?.amount)}">
    <span class="workload-unit-control">
     <select name="workloadUnit" aria-label="工作量单位">${option('','选择单位',task.workload?.unit||'')}${workloadUnits.map(unit=>option(unit,unit,task.workload?.unit)).join('')}</select>
     ${icon('chevron')}
    </span>
   </div>
  </div>
  ${taskSelect('所属主题','themeId',themes.find(t=>t.id===(task.themeId||''))?.name||'未归类',themes.map(t=>option(t.id,t.name,task.themeId||'')).join(''))}
  ${taskSelect('上级任务','parentId',parents.find(t=>t.id===task.parentId)?.title||'无上级 · 作为一级任务',option('','无上级 · 作为一级任务',task.parentId||'')+parents.map(t=>option(t.id,t.title,task.parentId)).join(''))}
  ${taskSelect('前置任务','prerequisites',data.tasks.find(t=>selectedPrerequisites.has(t.id))?.title||'关联前置任务',option('','关联前置任务',[...selectedPrerequisites][0]||'')+themes.map(theme=>`<optgroup label="${esc(theme.name)}">${data.tasks.filter(t=>(t.themeId||'')===theme.id).flatMap(t=>t.parentId?[]:[t,...data.tasks.filter(c=>c.parentId===t.id)]).filter(t=>t.id!==task.id).map(t=>option(t.id,(t.parentId?'　':'')+t.title,[...selectedPrerequisites][0],wouldCycle(t.id))).join('')}</optgroup>`).join(''))}
  ${taskSelect('交给谁来做','assignee',connected.find(item=>agentAssignment(item.id)===assignee)?.name||assignmentLabel(data,assignee),people.map(value=>option(value,value,assignee)).join('')+
   connected.map(item=>option(agentAssignment(item.id),item.name+(item.revoked?' · 已撤销':' · 已连接'),assignee)).join(''))}
  <div data-custom-assignee ${showCustomAssignee?'':'hidden'}>${field('自定义执行人','assigneeCustom',assignedToPreset?'':task.assignee,'text',`placeholder="输入执行人姓名" ${showCustomAssignee?'':'disabled'}`)}</div>
  ${taskSelect('进度','status',task.status||'未开始',statuses.map(value=>option(value,value,task.status||'未开始')).join(''))}
  <section><header class="row-head"><h2>任务进展</h2>${button('新增任务进展','progress','soft')}</header>${updateRows?`<ul class="timeline">${updateRows}</ul>`:empty('暂无进展')}</section>
  <section><h2>下一步指导</h2><div class="guidance"><strong>${esc(guidance.summary)}</strong><p>${esc(guidance.prompt)}</p>${(guidance.references||[]).map(ref=>referenceLink(ref)).join('')}${button('编辑 Prompt 和参考资料','guidance')}</div></section>
  <footer class="form-footer">${task.id?button('删除任务','delete-task','danger')+button('归入灵感池','task-to-idea','soft'):''}${button('取消','close-dialog')}${primary('保存修改')}</footer></form>`;
}

function themeForm(theme) {
  return `<form class="editor" data-form="theme">${field('主题名称','name',theme.name,'text','required')}${select('所属分组','groupId',option('','未分组',theme.groupId||'')+state().groups.map(g=>option(g.id,g.name,theme.groupId)).join(''))}${dateField(theme.due)}${checkbox('设为重点主题','priority',theme.priority)}${checkbox('标为已完成','completed',theme.status==='已完成')}<footer class="form-footer">${theme.id?button('删除主题','delete-theme','danger'):''}${button('取消','close-dialog')}${primary('保存修改')}</footer></form>`;
}

function groupList() {
  return `<div class="group-list">${state().groups.map(g=>`<div class="group-row" data-group="${esc(g.id)}"><strong>${esc(g.name)}</strong>${button('编辑','group-edit','',`data-id="${esc(g.id)}"`)}${button(icon('menu'),'group-move','icon-button',`data-id="${esc(g.id)}" draggable="true" aria-label="拖动分组，点击上移"`)}</div>`).join('')}${button('新建分组','group-edit','soft full')}${editConfirmation('back')}</div>`;
}

function dialogHTML(d,underlay=false) {
  if(!d)return '';
  let title, content, extra='';
  if(d.kind==='planner'){
    const view=planner.dialogView(state(),d);
    return `<div class="modal-layer planner-layer ${view.variant}" data-action="dismiss-overlay"><article class="dialog planner-dialog" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="dialog-heading">
      <header><h2 id="dialog-heading">${esc(view.title)}</h2>${button('×','close-dialog','icon-button close','aria-label="关闭"')}</header>
      <div class="dialog-body">${view.content}</div></article></div>`;
  }
  const converting=d.kind==='confirm'&&Number.isInteger(d.promotedCount);
  if(d.kind==='task'){title=d.parent?.view==='pick-task'?'新建任务':'编辑任务';content=taskForm(d.item);extra='task-dialog';}
  if(d.kind==='unsaved-task'){
    const subject=d.idea?'灵感':'任务';
    title='保存'+subject+'修改？';
    content=`<p class="muted">${subject}有未保存的修改。</p><footer class="task-exit-actions">
      ${button('继续编辑','close-dialog','text-button')}
      ${button('不保存','task-discard-exit','text-button')}
      ${button('保存并离开','task-save-exit','primary')}
    </footer>`;
  }
  if(d.kind==='theme'){title=d.item.id?'修改主题':'新建主题';content=themeForm(d.item);extra='task-dialog';}
  if(d.kind==='group'){title=d.item.id?'编辑分组':'新建分组';content=`<form class="editor" data-form="group">${field('组名','name',d.item.name,'text','required')}<footer class="form-footer">${d.item.id?button('删除分组','delete-group','danger'):''}${button('取消','close-dialog')}${primary('保存')}</footer></form>`;}
  if(d.kind==='progress'){title='新增任务进展';content=`<form class="editor" data-form="progress">${area('输入这次进展','body','','rows="7" required')}${primary('确认添加')}</form>`;extra='task-dialog';}
  if(d.kind==='guidance'){title='下一步指导';const g=d.parent.item.guidance||{};content=`<form class="editor" data-form="guidance"><div class="summary-field">${field('摘要（可选）','summary',g.summary)}<p class="muted">留空时保存后从 Prompt 自动提炼。</p></div>${area('给执行人的 Prompt','prompt',g.prompt,'rows="7"')}<section><header class="row-head"><h2>参考文件和链接</h2>${button('添加文件或链接','reference')}</header><div id="references">${(g.references||[]).map(ref=>referenceRow(ref)).join('')}</div></section><footer>${primary('保存指导')}</footer></form>`;extra='task-dialog';}
  if(d.kind==='confirm'){
    title=d.title;
    const details=converting?(d.promotedCount?`<div class="reassign"><section><strong>${d.promotedCount} 条未完成子任务将保留并上移一级</strong></section></div>`:''):completionGroups(d);
    content=`<p>${esc(d.description||'')}</p>${details}<div class="form-footer confirm-footer">${button('取消','close-dialog')}${button(converting?'确认转换':d.completing?'确认完成':'确认','confirm','primary')}</div>`;
  }
  if(d.kind==='celebration'){content=`<div class="celebration-stage"><div class="celebration-badge" aria-hidden="true"><svg viewBox="0 0 40 40" class="celebration-check"><path pathLength="1" d="M 9,20 L 17,28 L 31,13"></path></svg><i></i>${Array.from({length:8},(_,i)=>`<b style="--index:${i}">✦</b>`).join('')}</div></div><h2 id="dialog-heading" class="celebration-heading">${d.isTheme?'战略主题已完成':'任务已完成'}</h2><p class="completion-title">${esc(d.label)}</p><div class="celebration-actions">${button('返回任务列表','celebration-return','primary full')}${button('查看已完成任务','celebration-done','full')}</div>`;}
  if(d.kind==='model-key'){title='配置 API Key';content=`<form class="editor" data-form="model-key">${field('API Key','key','','password','required autocomplete="off"')}<footer class="form-footer">${button('取消','close-dialog')}${primary('确认')}</footer></form>`;}
  const variant=d.kind==='celebration'?' celebration-dialog':d.completing||converting?' completion-confirm':'';
  const closeButton=d.completing||converting?'':'<button type="button" data-action="close-dialog" class="button icon-button close" aria-label="关闭">×</button>';
  const heading=title?`<h2 ${underlay?'':'id="dialog-heading"'}>${title}</h2>`:'';
  const head=title?`<header>${closeButton}${extra?`<div class="page-heading">${sidebarButton('task-mobile-tool')}${heading}</div>`:heading}</header>`:'';
  return `<div class="modal-layer ${extra}${variant}${underlay?' dialog-underlay':''}" ${underlay?'inert aria-hidden="true"':'data-action="dismiss-overlay"'}><article class="dialog" ${underlay?'':'tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="dialog-heading"'}>${head}<div class="dialog-body">${content||''}</div>${extra?`<div class="task-mobile-nav">${navBar()}</div>`:''}${underlay?'':floatingBack()}</article></div>`;
}
function completionGroups(dialog) {
 const affected=dialog.affected||[];
 if(!affected.length)return '';
 let groups=[['未完成直属二级 → 升为同主题一级任务',affected]];
 if(dialog.parent?.kind==='theme'){
   const roots=affected.filter(task=>!task.parentId);
   const rootIds=new Set(roots.map(task=>task.id));
   groups=[
    ['未完成一级任务及其子树 → 未归类项目',roots],
    ['已完成一级中的未完成二级 → 升为未归类一级',affected.filter(task=>task.parentId&&!rootIds.has(task.parentId))]
   ].filter(([,tasks])=>tasks.length);
 }
 return `<div class="reassign"><h3>未完成任务将重新归属</h3>${groups.map(([rule,tasks])=>`<section><strong>${rule}</strong><ul>${tasks.map(task=>`<li>${esc(task.title)}</li>`).join('')}</ul></section>`).join('')}<p class="muted">已完成记录保留原归属路径。</p></div>`;
}
const localAttachment = /^data:application\/octet-stream;base64,[a-zA-Z0-9+/=]+$/;
function referenceLink(ref) {
 const attachment=localAttachment.test(ref.url);
 const url=attachment?esc(ref.url):safeURL(ref.url);
 return url?`<a class="reference-link" href="${url}" ${attachment?`download="${esc(ref.name||'资料')}"`:'target="_blank" rel="noopener noreferrer"'}>${esc(ref.name||'参考资料')}</a>`:ref.name?`<p>${esc(ref.name)}</p>`:'';
}
function referenceRow(ref={}) {
 const attachment=localAttachment.test(ref.url);
 return `<div class="reference-row">${field('资料名','referenceName',ref.name)}${attachment?`<input name="referenceUrl" type="hidden" value="${esc(ref.url)}">${referenceLink(ref)}`:field('链接','referenceUrl',ref.url,'url','placeholder="https://…"')}
 ${button('选择本地文件','reference-choose')}${button('移除','reference-remove','danger')}<input type="file" class="reference-file" hidden aria-label="选择参考文件"></div>`;
}
function hideOptions(restore=false) {
 const menu=app.querySelector('.option-menu');
 if(!menu)return;
 const trigger=menu.previousElementSibling;
 trigger.setAttribute('aria-expanded','false');
 menu.remove();
 if(restore)trigger.focus();
}
function showOptions(trigger) {
 if(trigger.getAttribute('aria-expanded')==='true'){hideOptions(true);return;}
 hideOptions();
 const input=trigger.previousElementSibling;
 const markup=[...input.children].map(node=>{
  const optionHTML=entry=>`<button class="menu-option" type="button" role="option" aria-selected="${entry.selected}" data-action="select-option" data-option="${entry.index}" ${entry.disabled?'disabled':''}>${esc(entry.text)}</button>`;
  if(node.tagName==='OPTGROUP')return node.children.length?`<div role="group" aria-label="${esc(node.label)}"><small>${esc(node.label)}</small>${[...node.children].map(optionHTML).join('')}</div>`:'';
  return optionHTML(node);
 }).join('');
 trigger.setAttribute('aria-expanded','true');
 trigger.insertAdjacentHTML('afterend',`<div role="listbox" class="option-menu" aria-labelledby="field-${input.name}">${markup}</div>`);
 const menu=trigger.nextElementSibling;
 const rect=trigger.getBoundingClientRect();
 const dialog=trigger.closest('.dialog').getBoundingClientRect();
 if(rect.bottom+Math.min(menu.scrollHeight,260)>dialog.bottom-15&&rect.top-dialog.top>200)menu.classList.add('opens-up');
 (menu.querySelector('[aria-selected="true"]')||menu.querySelector('.menu-option'))?.focus({preventScroll:true});
 const active=menu.querySelector('[aria-selected=true]');
 if(active)menu.scrollTop=Math.max(0,active.offsetTop-60);
}

let focusedDialog,lastRenderedRevision,lastRenderedDay,renderedView,renderedThemeId,historyObserver;
const viewPositions=new Map();
const dialogPositions=new WeakMap();
const dialogTriggers=new WeakMap();

function viewKey() {
 if(ui.section)return 'settings:'+ui.section;
 if(ui.page==='themes'&&ui.mobileTree&&!matchMedia('(min-width:1024px)').matches){
  return 'theme:'+(ui.themeId||'uncategorized');
 }
 if((ui.page==='ideas'||ui.page==='search')&&ui.idea)return ui.page+':idea:'+(ui.idea.id||'new');
 if(ui.page==='done')return 'done:'+ui.doneTab;
 if(ui.page==='rewards')return 'rewards:'+(ui.rewardPage||'')+(ui.rewardPage==='history'?':'+ui.rewardFilter:'');
 return ui.page;
}

function observeHistory() {
 historyObserver?.disconnect();
 const releaseLog=ui.section==='release-history';
 if(!releaseLog&&ui.doneTab==='chart')return;
 const button=app.querySelector(releaseLog?'[data-action=release-history-more]':'[data-action=history-more]');
 if(!button||!globalThis.IntersectionObserver)return;
 historyObserver=new IntersectionObserver(([entry])=>{
  if(!button.isConnected||!entry.isIntersecting||ui.dialog)return;
  historyObserver.disconnect();
  if(releaseLog)moreReleaseHistory(button);
  else moreHistory();
 },{rootMargin:releaseLog?'0px':'0px 0px 60px 0px'});
 historyObserver.observe(button);
}

function moreReleaseHistory(button) {
 appendReleaseHistory(button,ui,esc);
 observeHistory();
}

function moreHistory() {
 if(ui.doneTab==='chart')ui.chartDays+=chartPageSize;
 else ui.historyDays+=14;
 render();
}

function resizeChatInput(input){
  input.style.height='auto';
  input.style.height=Math.min(input.scrollHeight,88)+'px';
}

function animateEntry(element,from,duration){
  element?.animate([from,{opacity:1}],{duration,easing:'cubic-bezier(.2,.75,.3,1)'});
}

function animateOverlay(workspace,previousWorkspace,panel,shade,offset){
  const current=workspace.querySelector(panel);
  const previous=previousWorkspace?.querySelector(`${panel}:not([inert])`);
  if(Boolean(previous)===Boolean(current))return;

  const panels=[[panel,{opacity:0,transform:offset}],[shade,{opacity:0}]];
  for(const [selector,frame] of panels){
    if(current){
      animateEntry(workspace.querySelector(selector),frame,180);
      continue;
    }
    const element=previousWorkspace.querySelector(`${selector}:not([inert])`);
    if(!element)continue;
    element.inert=true;
    element.setAttribute('aria-hidden','true');
    workspace.append(element);
    const exit=element.animate([{opacity:1},frame],{duration:130,easing:'ease-in'});
    exit.finished.then(()=>element.remove(),()=>element.remove());
  }
}

const motionEnabled=()=>typeof app.animate==='function'&&!matchMedia('(prefers-reduced-motion: reduce)').matches;

function toggleMobileSidebar(){
  const workspace=app.querySelector('.workspace');
  const previous=document.createElement('div');
  for(const element of workspace.querySelectorAll(':scope > .sidebar,:scope > .menu-shade'))previous.append(element);
  ui.sidebar=!ui.sidebar;
  const menu=document.createElement('template');
  menu.innerHTML=sidebar();
  workspace.prepend(menu.content);
  if(motionEnabled())animateOverlay(workspace,previous,'.sidebar-open','.menu-shade','translateX(-100%)');
  const focusTarget=ui.sidebar?workspace.querySelector('.sidebar-open .module'):
    workspace.querySelector('.dialog[role=dialog] [data-action=sidebar]')||workspace.querySelector('.page-header [data-action=sidebar]');
  focusTarget?.focus({preventScroll:true});
}

const resumablePages=['today','deadlines','themes','ideas','done'];
const lastViewAge=30*60*1000;
let viewAccount=null;
let savedView='';
function resumeCloudView(data,leaving=false){
 const account=data.session&&cloudWorkspace?.getAccountId();
 if(!account){
  viewAccount=null;
  savedView='';
  return;
 }
 const key='personal-workbench:last-view:'+account;
 try{
  if(viewAccount!==account){
   viewAccount=account;
   savedView='';
   const url=new URL(location.href);
   url.searchParams.delete('cloud');
   if(url.search||url.hash)return;
   const previous=JSON.parse(localStorage.getItem(key)||'null');
   if(!resumablePages.includes(previous?.page)||!(Date.now()-previous.at<lastViewAge))return;
   const theme=data.themes.find(item=>item.id===previous.themeId&&item.status!=='已完成');
   const task=data.tasks.find(item=>item.id===previous.taskId);
   Object.assign(ui,{page:previous.page,section:'',themeId:theme?.id||null,
    mobileTree:previous.page==='themes'&&previous.mobileTree&&(Boolean(theme)||previous.themeId===null),
    defaultTheme:true,dialog:task?{kind:'task',item:structuredClone(task)}:null});
  }
  if(ui.section||!resumablePages.includes(ui.page))return;
  const view={page:ui.page,themeId:ui.themeId,mobileTree:ui.mobileTree,
   taskId:ui.dialog?.kind==='task'?ui.dialog.item.id||null:null};
  const fingerprint=JSON.stringify(view);
  if(leaving||fingerprint!==savedView){
   localStorage.setItem(key,JSON.stringify({...view,at:Date.now()}));
   savedView=fingerprint;
  }
 }catch{
  // The workbench still opens normally if browser storage is unavailable.
 }
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)resumeCloudView(state(),true);
});

function render(origin) {
  lastRenderedDay=localDay();
  const data=state();
  syncAssistantSession(ui,data,render);
  archiveReminders(dueReminders(data));
  resumeCloudView(data);
  const theme=data.session&&data.settings.appearance==='warm'?'warm':'cool';
  document.documentElement.dataset.theme=theme;
  const splashOwner=data.session?(cloudWorkspace?.getAccountId()||data.account.email):null;
  if(ui.splashOwner!==splashOwner){
    Object.assign(ui,{splashOwner,splashDraft:null,splashPicker:null,splashPosition:null,splashPreview:false,splashDevice:null});
    if(['splash','splash-wallpaper','splash-position'].includes(ui.section))ui.section='';
  }
  const previousWorkspace=app.querySelector('.workspace');
  if(renderedView)viewPositions.set(renderedView,window.scrollY);
  const prevDialog=app.querySelector('.dialog[role=dialog]');
  if(prevDialog&&focusedDialog)dialogPositions.set(focusedDialog,prevDialog.scrollTop);
  const dialogChanged=focusedDialog!==ui.dialog;
  const returning=dialogChanged&&focusedDialog?.parent===ui.dialog;
  const outside=dialogChanged&&focusedDialog&&!ui.dialog;
  const trigger=document.activeElement?.closest('button[data-action]');
  if(ui.dialog&&dialogChanged&&!returning&&trigger){
    const {action,id,parent,value}=trigger.dataset;
    dialogTriggers.set(ui.dialog,{action,id,parent,value});
  }
  const previousScroll=app.querySelector('.chat:not([inert]) .chat-scroll');
  const activeInput=document.activeElement?.matches('.chat-input')?document.activeElement:null;
  const activeSearch=document.activeElement?.matches('.workspace-search-input')?document.activeElement:null;
  const scrollPosition=previousScroll?.scrollTop||0;
  const following=previousScroll ? previousScroll.scrollHeight-previousScroll.clientHeight-scrollPosition<=36 : true;
  lastRenderedRevision=data.revision;
  if(!data.session){
    outlook.afterRender();
    historyObserver?.disconnect();
    viewPositions.clear();
    renderedView=undefined;
    ui.settingsOrigin=null;
    Object.assign(ui,{workspaceQuery:'',searchOrigin:null,searchTheme:false,planDays:7,planStart:null,rewardPage:'',rewardFilter:'all'});
    planner.observe();
    if(ui.page==='search')ui.page='today';
    ui.defaultTheme=false;
    app.innerHTML=cloudWorkspace?.getStatus()==='正在恢复登录…'
      ? '<main class="auth" data-cloud-restoring><p role="status">正在恢复登录…</p></main>'
      : authView(helpers)+cloudStatusNotice();
    return;
  }
  const startup=needsSplash(data.settings,splashOwner,ui.section);
  if(startup||ui.splashPreview){
    const opening=!app.querySelector('.splash-full');
    historyObserver?.disconnect();
    renderedView=undefined;
    app.innerHTML=splashScreen(helpers,startup?splashSettings(data.settings):ui.splashDraft,theme,ui.splashPreview?'mobile':'auto');
    if(opening){
      window.scrollTo(0,0);
      app.querySelector('.splash-entry')?.focus({preventScroll:true,focusVisible:false});
    }
    return;
  }
  if(!ui.defaultTheme){
    ui.themeId=data.themes.find(t=>t.name==='创业与商业实践')?.id||data.themes.find(t=>t.status!=='已完成')?.id||null;
    const first=data.tasks.find(t=>t.themeId===ui.themeId&&!t.parentId);
    if(first)ui.expanded.add(first.id);
    ui.defaultTheme=true;
  }
  const section=ui.section;
  if(section==='release-history'&&renderedView!==viewKey()){
    ui.releaseLogCount=0;
    viewPositions.delete(viewKey());
  }
  const settingsMode=Boolean(section&&section!=='outlook-event'&&section!=='groups');
  const background=ui.dialog?.completing?ui.dialog.parent:ui.dialog?.background;
  const unreadAssistant=hasUnreadDailyFocus(data)||dueReminders(data).some(item=>item.unread);
  const showBack=!ui.dialog&&((section&&section!=='outlook-event')||ui.page==='done'||ui.page==='ideas'||
    (ui.page==='search'&&ui.idea)||(ui.page==='themes'&&(ui.mobileTree||ui.editingThemes))||(ui.page==='rewards'&&ui.rewardPage));
  const body=section==='groups'?`${toolbar('编辑分组','战略主题')}${groupList()}` : section==='outlook-event'?outlook.detail(helpers) : section ? settingsView(helpers) :
    ui.page==='themes'?themes() : ui.page==='search'?(ui.idea?ideaView(helpers):workspaceSearch(data)) :
    ui.page==='ideas'?ideaView(helpers) : ui.page==='done'?history() : ui.page==='deadlines'?deadlines(data):
    ui.page==='rewards'?planner.rewardsView(data):planner.todayView(data);
  app.innerHTML=`<div class="workspace ${ui.collapsed?'collapsed':''}">${sidebar()}<main><header class="desktop-header">${sidebarButton('',ui.collapsed?'展开侧栏':'收起侧栏')}`+
    `<strong>待办清单</strong>${navBar()}</header><div class="page"${settingsMode?' data-secondary':''}>${cloudStatusNotice()}${body}</div>${settingsMode?'':`<div class="mobile-nav">${navBar()}</div>`}</main>
  ${button(avatar(data.settings.assistant.avatar)+`<span class="assistant-unread" aria-hidden="true" ${unreadAssistant?'':'hidden'}></span>`,'chat-toggle','assistant-launcher',`aria-label="小助手" aria-description="${unreadAssistant?'有未读小助手消息':''}" aria-haspopup="dialog" aria-expanded="${Boolean(ui.chat)}" ${ui.chat?'aria-controls="assistant-dialog"':''}`)}${ui.chat?chatView(helpers):''}${dialogHTML(background,true)}${dialogHTML(ui.dialog)}
  ${showBack?floatingBack():''}${ui.toast?`<div class="toast" role="status">${esc(ui.toast)}</div>`:''}</div>`;
  if(origin?.page)app.querySelector('.page').replaceWith(origin.page);
  if(origin?.dialogLayer)app.querySelector('.modal-layer:not([inert])').replaceWith(origin.dialogLayer);
  if(ui.launcher) Object.assign(app.querySelector('.assistant-launcher').style,{...ui.launcher,bottom:'auto'});
  outlook.afterRender();
  markConnection();
  alignOverlay();
  const chatScroll=app.querySelector('.chat:not([inert]) .chat-scroll');
  const chatInput=app.querySelector('.chat-input');
  if(chatInput?.value)resizeChatInput(chatInput);
  if(chatScroll){
    const request=ui.chat?.scrollRequest;
    if(ui.chat)ui.chat.scrollRequest=null;
    const anchor=request?.key&&[...chatScroll.querySelectorAll('[data-message-key]')].find(node=>node.dataset.messageKey===request.key);
    if(anchor){
      const offset=request.center?(chatScroll.clientHeight-anchor.offsetHeight)/2:request.offset;
      chatScroll.scrollTop+=anchor.getBoundingClientRect().top-chatScroll.getBoundingClientRect().top-offset;
    }else chatScroll.scrollTop=request?.top??(following||request?.latest?chatScroll.scrollHeight:scrollPosition);
  }
  const nextView=viewKey();
  const viewChanged=nextView!==renderedView;
  const focusTabChanged=viewChanged&&['today','deadlines'].includes(nextView)&&['today','deadlines'].includes(renderedView);
  const themeChanged=nextView==='themes'&&ui.themeId!==renderedThemeId;
  renderedView=nextView;
  renderedThemeId=ui.themeId;
  window.scrollTo(0,viewPositions.get(renderedView)||0);
  if(section==='release-history'&&!ui.releaseLogCount){
    appendReleaseHistory(app.querySelector('[data-action=release-history-more]'),ui,esc);
  }
  const underlay=app.querySelector('.dialog-underlay .dialog');
  if(underlay&&background)underlay.scrollTop=dialogPositions.get(background)||0;
  const dialog=app.querySelector('.dialog[role=dialog]');
  if(dialog&&ui.dialog)dialog.scrollTop=dialogPositions.get(ui.dialog)||0;
  if(ui.dialog?.kind==='task'&&ui.dialog.original===undefined){
    const form=dialog?.querySelector('[data-form="task"]');
    if(form)ui.dialog.original=JSON.stringify(applyTaskFields(form));
  }
  if(returning||outside){
    const origin=dialogTriggers.get(focusedDialog);
    const scope=dialog||app;
    const control=origin&&[...scope.querySelectorAll('button[data-action]')].find((candidate)=>
      Object.entries(origin).every(([name,value])=>candidate.dataset[name]===value)&&candidate.getClientRects().length);
    (control||dialog)?.focus({preventScroll:true});
  }else if(ui.dialog&&dialogChanged)dialog?.focus({preventScroll:true});
  else if(!ui.dialog){
    if(chatInput&&activeInput){
      chatInput.focus({preventScroll:true});
      if(chatInput.value===activeInput.value)chatInput.setSelectionRange(activeInput.selectionStart,activeInput.selectionEnd);
    }else if(ui.chat&&!previousScroll)app.querySelector('.chat')?.focus({preventScroll:true});
    else if(!ui.chat&&previousScroll)app.querySelector('.assistant-launcher')?.focus({preventScroll:true});
    else if(trigger?.dataset.action==='plan-tab'){
      const focusedTab=[...app.querySelectorAll('.focus-tabs .button')].find(tab=>tab.dataset.value===trigger.dataset.value);
      focusedTab?.focus({preventScroll:true});
    }
    else if(activeSearch){
      const input=app.querySelector('.workspace-search-input');
      input?.focus({preventScroll:true});
      if(input?.value===activeSearch.value)input.setSelectionRange(activeSearch.selectionStart,activeSearch.selectionEnd);
    }
  }
  if(motionEnabled()){
    const workspace=app.querySelector('.workspace');
    if(viewChanged&&!focusTabChanged)animateEntry(workspace.querySelector('.page'),{opacity:.55},150);
    else if(themeChanged)animateEntry(workspace.querySelector('.task-tree'),{opacity:.55},150);
    animateOverlay(workspace,previousWorkspace,'.sidebar-open','.menu-shade','translateX(-100%)');
    animateOverlay(workspace,previousWorkspace,'.chat','.chat-scrim','translateY(12px)');
    if(dialogChanged&&dialog)animateEntry(dialog,{opacity:.55},150);
  }
  focusedDialog=ui.dialog;
  observeHistory();
  planner.observe();
}

function alignOverlay(){
 const chat=app.querySelector('.chat:not([inert])'), tree=app.querySelector('.task-tree'), launcher=app.querySelector('.assistant-launcher');
 if(!chat||!matchMedia('(min-width:1024px)').matches)return;
 const anchor=launcher.getBoundingClientRect();
 const panel=tree?.getBoundingClientRect();
 const alignToPanel=panel&&panel.width&&panel.height&&!ui.launcher;
 chat.style.right=(alignToPanel?innerWidth-panel.right+12:ui.launcher?(anchor.left<innerWidth/2?innerWidth-anchor.right+12:innerWidth-anchor.right):40)+'px';
 chat.style.bottom=(alignToPanel?Math.max(18,innerHeight-panel.bottom+12):Math.min(innerHeight-140,Math.max(20,innerHeight-anchor.bottom+30)))+'px';
}

function markConnection() {
 const layout=app.querySelector('.theme-layout');
 const tile=layout?.querySelector('.topic-selected');
 if(tile)layout.style.setProperty('--connector-y',`${tile.getBoundingClientRect().top-layout.getBoundingClientRect().top+tile.offsetHeight/2}px`);
}

function notify(message) {
  ui.toast=message;
  render();
  clearTimeout(notify.timer);
  notify.timer=setTimeout(()=>{ui.toast=''; app.querySelector('.toast')?.remove();},2800);
}
function navigate(value) {
 if(askBeforeTaskExit(()=>navigate(value)))return;
 if(value==='done'&&ui.page!=='done'){
  ui.completedOrigin={page:ui.page,themeId:ui.themeId,mobileTree:ui.mobileTree,editingThemes:ui.editingThemes};
 }else if(value!=='done')ui.completedOrigin=null;
 if(ui.page==='search'||ui.page==='ideas')ui.idea=null;
 if(value==='rewards')ui.rewardPage='';
 if(value==='today'&&ui.planStart){ui.planStart=null;ui.planDays=7;}
 Object.assign(ui,{page:value,section:'',mobileTree:false,editingThemes:false,dialog:null,sidebar:false,settingsOrigin:null,searchOrigin:null,searchTheme:false});
 render();
}
function openSettings(){
  if(askBeforeTaskExit(()=>{ui.dialog=null;openSettings();}))return;
  if(!ui.section||ui.section==='groups'){
    const page=app.querySelector('.page');
    ui.settingsOrigin={
      section:ui.section,
      dialog:ui.dialog,
      page:page.querySelector('form')?page:null,
      dialogLayer:app.querySelector('.modal-layer:not([inert])'),
    };
  }
  ui.section='settings';
  ui.dialog=null;
  ui.sidebar=false;
  render();
}
function returnFromSettings(){
  const origin=ui.settingsOrigin;
  ui.settingsOrigin=null;
  ui.section=origin?.section||'';
  ui.dialog=origin?.dialog||null;
  render(origin);
}
const openTask = (id,parent=null,idea=null,picker=null) => {
 const existing=state().tasks.find(t=>t.id===id);
 ui.dialog={kind:'task',parent:picker,item:existing?structuredClone(existing):{title:idea?.title||'',description:idea?.body||'',themeId:picker?null:ui.themeId,parentId:parent,status:'未开始',priority:false,assignee:'本人',prerequisites:[],updates:[],...(idea?{ideaId:idea.id}: {})}};
 render();
};
const close = () => {ui.dialog=ui.dialog?.parent||null;render();};
function dirtyIdea(){
 if(!ui.idea||ui.section)return false;
 const original=state().ideas.find(item=>item.id===ui.idea.id);
 return ['title','body'].some(key=>(ui.idea[key]||'')!==(original?.[key]||''));
}
function askBeforeTaskExit(leave) {
 if(!ui.dialog&&dirtyIdea()){
  ui.sidebar=false;
  ui.dialog={kind:'unsaved-task',idea:true,leave};
  render();
  return true;
 }
 const editor=ui.dialog;
 if(editor?.kind!=='task'||editor.original==null)return false;
 readTaskDraft();
 if(editor.original===JSON.stringify(editor.item))return false;
 ui.dialog={kind:'unsaved-task',parent:editor,leave};
 render();
 return true;
}
const requestClose=()=>{if(!askBeforeTaskExit(close))close();};
function goBack() {
 if(!ui.sidebar&&!ui.dialog&&dirtyIdea()&&askBeforeTaskExit(render))return;
 if(ui.splashPreview){ui.splashPreview=false;render();return;}
 if(ui.sidebar){toggleMobileSidebar();return;}
 if(ui.dialog){
  if(ui.dialog.kind==='celebration')ui.dialog=ui.dialog.background?.parent||null;
  else {requestClose();return;}
 }else if(ui.section==='splash-position'){
  ui.splashPosition=null;
  ui.section='splash';
 }else if(ui.section==='splash-wallpaper'){
  ui.splashPicker=null;
  ui.section='splash';
 }else if(ui.section==='splash'){
  ui.splashDraft=null;
  ui.section='settings';
 }else if(ui.section==='settings'){returnFromSettings();return;}
 else if(ui.section){
  ui.section=ui.section==='assistant-avatars'?'personalization':['agent-connect','agent-permissions','agent-logs'].includes(ui.section)?'agents':
   ['nickname','password','avatar','model','personalization','release-history','agents','external'].includes(ui.section)?'settings':'';
 }else if(ui.page==='search'){
  if(ui.idea)ui.idea=null;
  else {
   Object.assign(ui,ui.searchOrigin,{page:'themes',searchOrigin:null});
   render();
   app.querySelector('[data-action="workspace-search"]')?.focus({preventScroll:true});
   return;
  }
 }else if(ui.searchTheme){
  Object.assign(ui,{page:'search',mobileTree:false,searchTheme:false});
 }else if(ui.page==='ideas'){
  if(ui.idea)ui.idea=null;
  else {navigate('themes');return;}
 }
 else if(ui.page==='rewards'&&ui.rewardPage)ui.rewardPage='';
 else if(ui.page==='done'){
  Object.assign(ui,ui.completedOrigin||{page:'themes',mobileTree:false});
  ui.completedOrigin=null;
 }else if(ui.editingThemes)ui.editingThemes=false;
 else if(ui.mobileTree)ui.mobileTree=false;
 render();
}
const complete=(item)=>{const background=ui.dialog?.completing?ui.dialog.parent:ui.dialog;ui.dialog={kind:'celebration',label:item.title||item.name,isTheme:background?.kind==='theme',background};render();};
const confirmation=(title,description,run,parent=ui.dialog,affected=[],completing=false)=>{ui.dialog={kind:'confirm',title,description,run,parent,affected,completing};render();};

function applyTaskFields(form) {
 const values=Object.fromEntries(new FormData(form));
 const item=ui.dialog.item;
 const oldTheme=item.themeId;
 const prerequisites=values.prerequisites?[values.prerequisites]:[];
 if((item.prerequisites||[])[0]===values.prerequisites)prerequisites.push(...item.prerequisites.slice(1));
 const workload=values.workloadAmount||values.workloadUnit
  ?{amount:values.workloadAmount===''?null:Number(values.workloadAmount),unit:values.workloadUnit}
  :null;
 Object.assign(item,{title:values.title,description:values.description,themeId:values.themeId||null,parentId:values.parentId||null,due:values.due,workload,status:values.status,assignee:values.assignee===customAssignee?(values.assigneeCustom?.trim()||customAssignee):values.assignee,priority:!!values.priority,prerequisites});
 if(oldTheme!==item.themeId&&item.parentId&&!state().tasks.some(t=>t.id===item.parentId&&(t.themeId||null)===item.themeId))item.parentId=null;
 return item;
}

async function saveTask(task,confirm=false,onSaved){
 const editor=ui.dialog?.kind==='task'?ui.dialog:ui.dialog?.parent;
 const prior=state().tasks.find(t=>t.id===task.id);
 const result=await api.tasks.save(task,{confirm});
 if(!result.ok && result.code==='CONFIRM_REQUIRED'){confirmation(task.parentId?'确认完成二级任务？':'确认完成一级任务？',task.title,()=>saveTask(task,true,onSaved),ui.dialog,result.affected,true);return;}
 if(!result.ok)throw new Error(result.message||'保存失败');
 if(onSaved){
  editor.original=null;
  ui.dialog=editor;
  if(!task.id&&task.ideaId)ui.idea=null;
  onSaved();
  return;
 }
 if(editor?.parent?.view==='pick-task'){
  const picker=editor.parent;
  if(result.item.status==='已完成'){
   ui.dialog=picker;
   notify('已保存任务。已完成的任务无法加入计划。');
  }else{
   picker.parent.edit.taskId=result.item.id;
   ui.dialog=picker.parent;
   render();
  }
  return;
 }
 if(!task.id&&task.ideaId)ui.idea=null;
 if(result.item.status==='已完成'&&prior?.status!=='已完成'){complete(result.item);return;}
 if(prior?.status==='已完成'){ui.themeId=result.item.themeId||null;ui.mobileTree=true;ui.page='themes';}
 close();
}

async function saveTheme(theme,confirm=false){
 const prior=state().themes.find(t=>t.id===theme.id);
 const result=await api.themes.save(theme,{confirm});
 if(!result.ok && result.code==='CONFIRM_REQUIRED'){confirmation('确认完成战略主题？',theme.name,()=>saveTheme(theme,true),ui.dialog,result.affected,true);return;}
 if(!result.ok)throw new Error(result.message||'保存失败');
 if(result.item.status==='已完成'&&prior?.status!=='已完成'){complete(result.item);return;}
 close();
}

Object.assign(helpers,{render,navigate,notify,confirmation,openTask,accountAvatar,close});
const readTaskDraft=()=>{const form=app.querySelector('[data-form="task"]');if(form&&ui.dialog?.kind==='task')applyTaskFields(form);};

function requestTaskConversion(form) {
 const name=form.elements.title;
 if(!name.value.trim()){
  name.setCustomValidity('请填写任务名称');
  name.reportValidity();
  name.setCustomValidity('');
  return;
 }
 const {id,title,description}=applyTaskFields(form);
 const parent=ui.dialog;
 const promotedCount=state().tasks.filter(item=>item.parentId===id&&item.status!=='已完成').length;
 ui.dialog={
  kind:'confirm', title:'将任务转为灵感？', parent, background:parent, promotedCount,
  description:`「${title.trim()}」的名称和描述将成为灵感的标题和正文。原任务将从任务清单移除。`,
  run(){
   api.tasks.convertToIdea(id,{title,description});
   ui.expanded.delete(id);
   ui.dialog=null;
   notify('已归入灵感池');
  },
 };
 render();
}

let backdropPress;
document.addEventListener('pointerdown',event=>{
 if(!event.isPrimary)return;
 backdropPress=event.button===0&&event.target.matches?.('[data-action="dismiss-overlay"]')
  ?{target:event.target,id:event.pointerId,x:event.clientX,y:event.clientY}:null;
},true);
document.addEventListener('pointermove',event=>{
 if(backdropPress?.id===event.pointerId&&Math.hypot(event.clientX-backdropPress.x,event.clientY-backdropPress.y)>8)
  backdropPress=null;
},true);
document.addEventListener('pointerup',event=>{
 if(backdropPress?.id!==event.pointerId)return;
 backdropPress.released=document.elementFromPoint(event.clientX,event.clientY)===backdropPress.target;
},true);
document.addEventListener('pointercancel',event=>{
 if(backdropPress?.id===event.pointerId)backdropPress=null;
},true);

app.addEventListener('click',async event=>{
 const backdrop=backdropPress;
 backdropPress=null;
 if(!event.target.closest('.dropdown'))hideOptions();
 const target=event.target.closest('[data-action]');
 if(!target){if(ui.chat&&!event.target.closest('.chat,.assistant-launcher')){closeAssistantChat(ui);render();}return;}
 const {action,id,value,parent}=target.dataset;
 try {
 if(ui.chat&&!target.closest('.chat,.assistant-launcher')&&action!=='dismiss-overlay'){closeAssistantChat(ui);render();return;}
  if(action==='navigate'){navigate(value);return;}
  if(action==='workbench'){navigate('today');return;}
  if(action==='sidebar'){
   if(matchMedia('(min-width:1024px)').matches){ui.collapsed=!ui.collapsed;render();}
   else toggleMobileSidebar();
   return;
  }
  if(action==='settings'){openSettings();return;}
  if(action==='back'){goBack();return;}
  if(action.startsWith('plan-')||action.startsWith('reward-')){planner.action(action,target);return;}
  if(action.startsWith('outlook-')){target.disabled=true;try{await outlook.action(action,id);}finally{target.disabled=false;}return;}
  if(action==='workspace-search'){
   ui.searchOrigin={themeId:ui.themeId,mobileTree:ui.mobileTree,editingThemes:ui.editingThemes};
   Object.assign(ui,{page:'search',workspaceQuery:'',searchTheme:false,idea:null});
   render();
   app.querySelector('.workspace-search-input')?.focus({preventScroll:true});
   return;
  }
  if(action==='workspace-search-clear'){
   const input=app.querySelector('.workspace-search-input');
   input.value='';
   input.dispatchEvent(new Event('input',{bubbles:true}));
   input.focus({preventScroll:true});
   return;
  }
  if(action==='search-theme'){
   if(!state().themes.some(theme=>theme.id===id)){render();return;}
   Object.assign(ui,{page:'themes',searchTheme:true,editingThemes:false});
   openTheme(id);
   return;
  }
  if(action==='open-theme'){openTheme(id);return;}
  if(action==='expand'){
   ui.expanded.has(id)?ui.expanded.delete(id):ui.expanded.add(id);
   render();
   app.querySelector(`[data-action="expand"][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
   return;
  }
  if(action==='edit-task'){openTask(id);return;}
  if(action==='new-task'){openTask(null,parent||null);return;}
  if(action==='open-options'){showOptions(target);return;}
  if(action==='select-option'){
   const dropdown=target.closest('.dropdown'),input=dropdown.querySelector('select');
   input.selectedIndex=Number(target.dataset.option);
   dropdown.querySelector('.dropdown-trigger span').textContent=input.selectedOptions[0].text.trim();
   hideOptions(true);
   input.dispatchEvent(new Event('change',{bubbles:true}));
   return;
  }
  if(action==='theme-mode'){ui.editingThemes=!ui.editingThemes;render();return;}
  if(action==='edit-theme'){ui.dialog={kind:'theme',item:structuredClone(state().themes.find(t=>t.id===id)||{name:'',groupId:'',status:'进行中'})};render();return;}
  if(action==='groups'){ui.section='groups';render();return;}
  if(action==='group-edit'){ui.dialog={kind:'group',item:structuredClone(state().groups.find(g=>g.id===id)||{name:''})};render();return;}
  if(action==='group-move'){moveGroup(id);return;}
  if(action==='history-tab'){ui.doneTab=value;render();return;}
  if(action==='history-more'){moreHistory();return;}
  if(action==='release-history-more'){moreReleaseHistory(target);return;}
  if(action==='dismiss-overlay'){if(backdrop?.released&&backdrop.target===target&&event.target===target)requestClose();return;}
  if(action==='close-dialog'){requestClose();return;}
  if(action==='task-discard-exit'||action==='task-save-exit'){
   const {parent,leave}=ui.dialog;
   if(ui.dialog.idea){
    ui.dialog=null;
    if(action==='task-save-exit'){
     await settingsAction('form:idea',helpers,event);
     if(ui.idea)return;
    }else ui.idea=null;
    leave();return;
   }
   if(action==='task-discard-exit'){parent.original=null;ui.dialog=parent;leave();return;}
   target.disabled=true;
   ui.dialog=parent;
   render();
   if(app.querySelector('[data-form="task"]')?.reportValidity())await saveTask(parent.item,false,leave);
   return;
  }
  if(action==='confirm'){await ui.dialog.run();return;}
  if(action==='task-to-idea'){requestTaskConversion(target.form);return;}
  if(action==='delete-task'){readTaskDraft();confirmation('删除任务？','确认后移除此任务。',async()=>{await api.tasks.remove(ui.dialog.parent.item.id);ui.dialog=null;render();});return;}
  if(action==='delete-theme'){confirmation('删除主题？','该主题下的任务将移至未归类项目。',async()=>{await api.themes.remove(ui.dialog.parent.item.id);ui.themeId=null;ui.dialog=null;render();});return;}
  if(action==='delete-group'){confirmation('删除分组？','该分组下的主题将移至未分组。',()=>{const gid=ui.dialog.parent.item.id;api.store.update(data=>{data.groups=data.groups.filter(g=>g.id!==gid);data.themes.forEach(t=>{if(t.groupId===gid)t.groupId='';});});ui.dialog=null;render();});return;}
  if(action==='progress'||action==='guidance'){readTaskDraft();ui.dialog={kind:action,parent:ui.dialog};render();return;}
  if(action==='reference'){app.querySelector('#references').insertAdjacentHTML('beforeend',referenceRow());app.querySelector('#references .reference-row:last-child input')?.focus();return;}
  if(action==='reference-choose'){target.closest('.reference-row').querySelector('input[type=file]').click();return;}
  if(action==='reference-remove'){target.closest('.reference-row').remove();return;}
  if(action==='celebration-return'){goBack();return;}
  if(action==='celebration-done'){navigate('done');return;}
  await settingsAction(action,helpers,event);
 }catch(error){notify(error.message);}
});

app.addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.target;
 const type=form.dataset.form;
 try {
  if(type?.startsWith('plan-')||type?.startsWith('reward-')){planner.submit(type,form);return;}
  if(type==='task'){await saveTask(applyTaskFields(form));return;}
  const fd=new FormData(form),values=Object.fromEntries(fd);
  if(type==='theme'){const item={...ui.dialog.item,name:values.name,groupId:values.groupId,due:values.due,status:values.completed?'已完成':'进行中',priority:!!values.priority};await saveTheme(item);return;}
  if(type==='group'){const item={...ui.dialog.item,name:values.name.trim()};if(!item.name)return;api.store.update(data=>{if(!item.id)data.groups.push({...item,id:makeId()});else Object.assign(data.groups.find(g=>g.id===item.id),item);});close();return;}
  if(type==='progress'){const body=values.body.trim();if(!body)return;const parent=ui.dialog.parent.item;(parent.updates??=[]).push({id:makeId(),body,at:new Date().toISOString(),author:state().account.displayName||'本人'});close();return;}
  if(type==='guidance'){const item=ui.dialog.parent.item;item.guidance={...item.guidance,summary:values.summary.trim()||values.prompt.trim().split(/[。！？\n]/)[0].slice(0,56),prompt:values.prompt,references:[...form.querySelectorAll('.reference-row')].map(row=>({name:row.querySelector('[name="referenceName"]').value,url:row.querySelector('[name="referenceUrl"]').value})).filter(ref=>ref.name||ref.url)};close();return;}
  await settingsAction('form:'+type,helpers,event);
 }catch(error){notify(error.message);}
});
app.addEventListener('change',async event=>{
 const input=event.target;
 planner.change(input);
 if(input.matches('.date-control input'))input.parentElement.classList.toggle('date-empty',!input.value);
 if(input.matches('.reference-file')){
  const file=input.files[0];
  if(!file)return;
  if(file.size>512*1024){notify('参考文件最大 512 KB，请改用链接引用更大的文件。');return;}
  try{
   const blob=new Blob([await file.arrayBuffer()],{type:'application/octet-stream'});
   const url=await new Promise((resolve,reject)=>{const fr=new FileReader();fr.onload=()=>resolve(fr.result);fr.onerror=reject;fr.readAsDataURL(blob);});
   if(input.isConnected)input.closest('.reference-row').outerHTML=referenceRow({name:file.name,url});
  }catch{notify('无法读取参考文件。');}
  return;
 }
 if(ui.dialog?.kind==='task'&&input.name==='themeId'){applyTaskFields(input.form);render();}
 if(ui.dialog?.kind==='task'&&input.name==='assignee'){
  const showCustom=input.value===customAssignee;
  input.form.querySelector('[data-custom-assignee]').hidden=!showCustom;
  input.form.elements.assigneeCustom.disabled=!showCustom;
 }
 if(input.matches('[data-onchange]'))settingsAction(input.dataset.onchange,helpers,event).catch(error=>notify(error.message));
});
app.addEventListener('input',event=>{
 if(ui.idea&&event.target.closest('[data-form="idea"]')&&['title','body'].includes(event.target.name))ui.idea[event.target.name]=event.target.value;
 if(ui.dialog?.kind==='task'&&event.target.form?.dataset.form==='task')applyTaskFields(event.target.form);
 planner.input(event.target);
 updateSplashDraft(event.target,ui);
 if(event.target.form?.dataset.form==='assistant')syncAssistant(ui);
 if(event.target.matches('.workspace-search-input')){
  ui.workspaceQuery=event.target.value;
  app.querySelector('.workspace-search-results').innerHTML=workspaceResults(state());
 }
 if(event.target.matches('.chat-input')){resizeChatInput(event.target);ui.chat.draft=event.target.value;}
 if(event.target.matches('.chat-search-input')&&ui.chat?.searchOpen){
  ui.chat.searchQuery=event.target.value;
  app.querySelector('.chat-search-results').innerHTML=searchResults(helpers,ui.chat.searchQuery);
 }
});
app.addEventListener('toggle',event=>{
 if(event.target.isConnected&&event.target.matches('[data-assistant-details]'))syncAssistant(ui);
},true);
function loadEarlierChat(target,event){
 if(target?.matches?.('.chat:not([inert]) .chat-scroll[data-has-older]')&&target.scrollTop<=4){
  settingsAction('chat-older',helpers,event).catch(error=>notify(error.message));
 }
}
app.addEventListener('wheel',event=>{
 if(event.deltaY<0)loadEarlierChat(event.target.closest('.chat-scroll'),event);
},{passive:true});
let chatTouchY;
app.addEventListener('touchstart',event=>{
 chatTouchY=event.touches.length===1?event.touches[0].clientY:undefined;
},{passive:true});
app.addEventListener('touchmove',event=>{
 if(chatTouchY===undefined||event.touches.length!==1||!event.target.closest('.chat'))return;
 const y=event.touches[0].clientY;
 const distance=y-chatTouchY;
 chatTouchY=y;
 const scroll=event.target.closest('.chat-scroll,.chat-history,.chat-input');
 if(!scroll||distance>0&&scroll.scrollTop<=0||distance<0&&scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight){
  if(event.cancelable)event.preventDefault();
  if(distance>0)loadEarlierChat(scroll,event);
 }
},{passive:false});
app.addEventListener('scroll',event=>{
 const target=event.target;
 loadEarlierChat(target,event);
},true);
window.addEventListener('scroll',()=>{
 if(ui.section!=='agent-logs'||ui.dialog||window.scrollY<=(ui.agentLogs?.loadedAt??0))return;
 const tail=app.querySelector('[data-agent-log-tail]');
 if(tail&&tail.getBoundingClientRect().bottom<=innerHeight)void settingsAction('agent-log-more',helpers,{target:tail});
},{passive:true});
window.addEventListener('beforeunload',event=>{
 const editor=ui.dialog?.kind==='task'?ui.dialog:ui.dialog?.parent;
 if(dirtyIdea()||(editor?.kind==='task'&&editor.original!=null&&editor.original!==JSON.stringify(editor.item))){
  event.preventDefault();
  event.returnValue='';
 }
});
app.addEventListener('keydown',event=>{
 const input=event.target;
 if(event.key!=='Enter'||!input.matches('.chat-input')||event.isComposing||event.keyCode===229)return;
 if(event.ctrlKey||event.metaKey)return;
 event.preventDefault();
 if(event.shiftKey||event.altKey){
  input.setRangeText('\n',input.selectionStart,input.selectionEnd,'end');
  input.dispatchEvent(new Event('input',{bubbles:true}));
 }else if(!event.repeat){
  input.form.requestSubmit();
 }
});
app.addEventListener('dragstart',event=>{if(event.target.matches('[data-action="group-move"]'))event.dataTransfer.setData('text/plain',event.target.dataset.id);});
app.addEventListener('dragover',event=>{if(event.target.closest('[data-group]'))event.preventDefault();});
app.addEventListener('drop',event=>{const row=event.target.closest('[data-group]');if(row){event.preventDefault();moveGroup(event.dataTransfer.getData('text/plain'),row.dataset.group);}});
let groupPointer;
app.addEventListener('pointerdown',event=>{
 const handle=event.target.closest('[data-action="group-move"]');
 if(!handle||event.pointerType==='mouse')return;
 groupPointer={id:handle.dataset.id,x:event.clientX,y:event.clientY,pointerId:event.pointerId,handle};
 handle.setPointerCapture(event.pointerId);
});
app.addEventListener('pointermove',event=>{
 if(!groupPointer||event.pointerId!==groupPointer.pointerId||Math.hypot(event.clientX-groupPointer.x,event.clientY-groupPointer.y)<9)return;
 groupPointer.moved=true;
 app.querySelector('.group-row.dragging')?.classList.remove('dragging');
 document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-group]')?.classList.add('dragging');
});
app.addEventListener('pointerup',event=>{
 if(!groupPointer||event.pointerId!==groupPointer.pointerId)return;
 const drag=groupPointer;groupPointer=null;
 if(!drag.moved)return;
 const target=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-group]');
 drag.handle.addEventListener('click',click=>{click.preventDefault();click.stopPropagation();},{once:true});
 app.querySelector('.group-row.dragging')?.classList.remove('dragging');
 if(target&&target.dataset.group!==drag.id)moveGroup(drag.id,target.dataset.group);
});
app.addEventListener('pointercancel',()=>{groupPointer=null;app.querySelector('.group-row.dragging')?.classList.remove('dragging');});
function moveGroup(id,to){
 api.store.update(data=>{const index=data.groups.findIndex(g=>g.id===id);const destination=to?data.groups.findIndex(g=>g.id===to):index-1;if(index<0||destination<0||index===destination)return;const [group]=data.groups.splice(index,1);data.groups.splice(destination,0,group);});
 render();
}
document.addEventListener('keydown',event=>{
 const options=app.querySelector('.option-menu');
 if(options&&event.key==='Escape'){event.preventDefault();hideOptions(true);return;}
 if(options&&['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
  event.preventDefault();
  const entries=[...options.querySelectorAll('.menu-option:not(:disabled)')],current=entries.indexOf(document.activeElement);
  const i=event.key==='Home'?0:event.key==='End'?entries.length-1:Math.max(0,Math.min(entries.length-1,current+(event.key==='ArrowDown'?1:-1)));
  entries[i]?.focus();
  return;
 }
 if(event.key==='Escape'){if(ui.splashPreview)goBack();else if(ui.sidebar)toggleMobileSidebar();else if(ui.dialog)requestClose();else if(ui.chat){closeAssistantChat(ui);render();}return;}
 if(event.key!=='Tab'||!ui.dialog&&!ui.sidebar)return;
 const dialog=app.querySelector(ui.sidebar?'.sidebar-open:not([inert])':'.dialog[role=dialog]');
 if(!dialog)return;
 const controls=[...dialog.querySelectorAll('button,input,textarea,select,a[href]')].filter(control=>!control.disabled&&control.getClientRects().length);
 if(!controls.length)return;
 if(event.shiftKey&&(document.activeElement===controls[0]||document.activeElement===dialog)){event.preventDefault();controls.at(-1).focus();}
 if(!event.shiftKey&&document.activeElement===controls.at(-1)){event.preventDefault();controls[0].focus();}
});
window.addEventListener('resize',()=>{markConnection();alignOverlay();});
bindVoice(helpers);
bindSplashPosition(app,ui);
function cloudStatusNotice() {
 const message=cloudWorkspace?.getStatus();
 return cloudWorkspace?`<p class="notice" data-cloud-status role="status" ${message?'':'hidden'}>${esc(message)}</p>`:'';
}
window.addEventListener('workbench-cloud-status',()=>{
 if(app.querySelector('[data-cloud-restoring]')&&cloudWorkspace.getStatus()!=='正在恢复登录…'){render();return;}
 const notice=app.querySelector('[data-cloud-status]');
 if(!notice)return;
 notice.textContent=cloudWorkspace.getStatus();
 notice.hidden=!notice.textContent;
});
api.store.subscribe(next=>{
 queueMicrotask(()=>{
  const changedAccount=syncAssistantSession(ui,next,render);
  if(changedAccount){
   clearTimeout(ui.agentConsentApproved?.timer);
   ui.agentConsentApproved=null;
   ui.agentConsent=null;
  }
  if(changedAccount&&next.session)void refreshAgentConnections(helpers);
  if(!changedAccount&&(next.revision===lastRenderedRevision||ui.dialog&&next.session))return;
  if(!next.session){ui.dialog=null;ui.chat=null;}
  render();
  runDailyFocus(helpers);
 });
});
void cloudWorkspace?.start();
render();
runDailyFocus(helpers);
setInterval(()=>runDailyFocus(helpers),10000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)runDailyFocus(helpers);});
window.addEventListener('focus',()=>{if(cloudWorkspace&&state().session)void refreshAgentConnections(helpers);});
setInterval(()=>{if(cloudWorkspace&&ui.section==='agent-connect'&&!document.hidden)void refreshAgentConnections(helpers);},4000);
setInterval(()=>{
 if(!ui.dialog&&!ui.chat&&!ui.section&&['today','themes','deadlines'].includes(ui.page)&&lastRenderedDay!==localDay())render();
 const current=state(),notices=dueReminders(current);
 archiveReminders(notices);
 const dot=app.querySelector('.assistant-unread');
 if(!dot)return;
 const daily=hasUnreadDailyFocus(current);
 const unread=daily||notices.some(item=>item.unread);
 if(unread&&ui.chat&&!ui.chat.trial&&!ui.chat.searchOpen&&!ui.dialog){
  markRemindersRead(api,notices);
  markDailyFocusRead(current);
  return;
 }
 dot.hidden=!unread;
 dot.parentElement.setAttribute('aria-description',unread?'有未读小助手消息':'');
},1000);
