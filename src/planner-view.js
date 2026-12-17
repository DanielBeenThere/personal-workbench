import {eventTime,eventDate} from "./outlook.js?v=v1.14.1";
import { addCalendarDays } from "./date-utils.js?v=v1.14.1";
import { sortTasksByDue, strategicThemeGroups } from "./domain.js?v=v1.14.1";
import {
  dayPlan, needsPlanOutcome, overduePlanDays, planEditChanged, planKinds, plannedTaskPath, planning, removePlan, removeRewardType, removeSlot, repeatDescription, repeatOptions, repeatUnits, selectableTasks,
  resolvedReward, rewardBalances, sameRecurrence, saveDefaultRewards, savePlan, saveRewardType, settlePlan, useReward,
} from "./planner.js?v=v1.14.1";
import { rewardIcon, rewardIcons } from "./reward-icons.js?v=v1.14.1";
import { earnedArtwork, walletArtwork } from "./planner-art.js?v=v1.14.1";

const kinds = Object.entries(planKinds);
const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "long", timeZone: "UTC" });
const shortWeekday = new Intl.DateTimeFormat("zh-CN", { weekday: "short", timeZone: "UTC" });
const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const shortDay = day => `${Number(day.slice(5, 7))} 月 ${Number(day.slice(8))} 日`;
const rewardValue = reward => reward.mode === "quantity" ? `${reward.amount} ${reward.unit}` : reward.name;
const rewardText = reward => reward.mode === "quantity" ? `${reward.name} · ${rewardValue(reward)}` : reward.name || "无奖励";
const fullDate = day => `${day.slice(0,4)}年${Number(day.slice(5,7))}月${Number(day.slice(8))}日`;
function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}
const gift = () => rewardIcon("softGift", 26);
const filters = [["all", "全部"], ["earn", "获得"], ["use", "使用"]];
const rewardPages = { history: "获取明细", types: "设置奖励类型", defaults: "设置默认奖励" };

export function configurePlanner(h, { localDay, render, notify, complete, createTask, app }) {
  const { ui, state, api, esc, button, primary, field, select, option, toolbar, empty, makeId } = h;
  let planObserver, dialogObserver;
  const tab = (page, label) => button(label, "plan-tab", ui.page === page ? "selected" : "",
    `data-value="${page}" aria-pressed="${ui.page === page}"`);
  const tabs = () => `<nav class="plan-tabs focus-tabs" aria-label="今日重点视图">${tab("today", "每日计划")}${tab("deadlines", "截止日期")}</nav>`;
  const sourceName = (data, taskId) => data.tasks.find(task => task.id === taskId)?.title;
  const cardAttrs = card => `data-id="${esc(card.seriesId)}" data-parent="${esc(card.date)}"`;
  const rewardMark = reward => rewardIcon(reward.icon || "gift", 17);
  const subtitle = (reward, settled = false) => reward.mode === "none"
    ? '<span class="plan-no-reward">无奖励</span>'
    : `<span class="plan-prize${settled ? ' earned' : ''}"><span class="ticket-icon">${settled ? rewardIcon("check",19) : rewardMark(reward)}</span>
      ${reward.mode === "quantity" ? `<strong>+${esc(reward.amount)}</strong><small>${esc(reward.unit)}${esc(reward.name)}</small>` : `<strong>${esc(reward.name)}</strong>`}</span>`;

  function planCard(data, plan, card, date, today) {
    if (!card.seriesId) return `<div class="plan-slot">${button(`<span class="plan-slot-plus">${rewardIcon("plus",16)}</span> 添加${planKinds[card.kind]}`, "plan-add", "plan-slot-add",
      `data-parent="${date}" data-id="${card.slot}" data-value="${card.kind}"`)}${button("−", "plan-slot-remove", "plan-slot-remove",
      `data-parent="${date}" data-id="${card.slot}" aria-label="移除空白${planKinds[card.kind]}位"`)}</div>`;
    const reward = card.earned || resolvedReward(plan, card.kind, card.reward);
    const attributes = cardAttrs(card);
    const path = card.path ?? plannedTaskPath(data,card.taskId);
    const done = Boolean(card.settledAt);
    return `<article class="plan-ticket ${done ? 'is-settled' : ''}" data-plan-series="${esc(card.seriesId)}">
      <header><div><h3>${esc(card.title)}</h3>
      ${path.length ? `<p class="plan-task-path">${path.map(esc).join(' <span aria-hidden="true">›</span> ')}</p>` : ""}</div>
      ${done ? `<span class="plan-complete-label">${rewardIcon("check",15)}已完成</span>` :
        `<span class="plan-kind-tag">${planKinds[card.kind]}</span>`}</header>
      ${!done && card.repeat?.frequency !== "never" ? `<small class="plan-repeat-label">${esc(repeatDescription(card.repeat))}</small>` : ""}
      ${done && card.outcome==="schedule" ? '<small class="plan-repeat-label">原任务进行中 · 已安排收尾</small>' :
        done && card.outcome==="continue" ? '<small class="plan-repeat-label">原任务进行中</small>' : ""}
      ${done && reward.mode==="none" ? '' : subtitle(reward, done)}
      <div class="plan-card-actions">${card.settledAt
        ? (needsPlanOutcome(plan,card) ? button("确认整项任务", "plan-outcome", "soft", attributes) : "")
        : button("排期", "plan-edit", "", attributes) +
          (card.event ? "" : button("编辑", "edit-task", "", `data-id="${esc(card.taskId)}"`)) +
          button("删除", "plan-delete", "", attributes) +
          (date <= today ? button("完成", "plan-complete", "primary", attributes) : "")}</div>
    </article>`;
  }

  function dateGroup(data, plan, date, today, cards, emptyPast = false) {
    const late = date < today && !emptyPast;
    return `<section class="plan-day" data-plan-date="${date}" aria-labelledby="plan-${date}">
      <header class="plan-day-heading"><div class="plan-date-caption">
        <h2><label class="plan-date-picker"><time id="plan-${date}" datetime="${date}">${fullDate(date)}</time>
          <input type="date" value="${date}" max="9999-12-25" aria-label="选择日期并跳转" data-plan-jump data-action="plan-calendar"></label></h2>
        <small>${shortWeekday.format(new Date(date))}${date === today ? ' · 今天' : ''}</small>
        ${late ? '<strong class="plan-date-overdue">逾期</strong>' : ""}</div></header>
      <div class="plan-day-cards">${emptyPast ? empty("这一天没有未完成的计划。") : cards.map(card => planCard(data,plan,card,date,today)).join("")}</div>
      ${emptyPast ? "" : `<footer>${button(rewardIcon("plus",15) + " 添加任务","plan-add","plan-add-day",`data-parent="${date}"`)}</footer>`}</section>`;
  }

  function todayView(data) {
    const today = localDay();
    const plan = planning(data);
    const earned = rewardBalances(plan, today);
    const heroIcon = earned[0]?.icon || "game";
    const earnedMarkup = earned.length ? earned.map(item => item.mode==="quantity"
      ? `<div class="earned-value"><strong>+${esc(item.amount)}</strong><small>${esc(item.unit)}${esc(item.name)}</small></div>`
      : `<div class="earned-once"><span aria-hidden="true">✦</span> ${esc(item.name)}</div>`).join("")
      : '<p class="earned-empty">今天的第一份奖励，等你来领。</p>';
    const overdueDays = overduePlanDays(data,today);
    if(ui.planStart && ui.planStart < today && !overdueDays.has(ui.planStart)) overdueDays.set(ui.planStart,null);
    const overdue = [...overdueDays].sort(([a],[b])=>a.localeCompare(b))
      .map(([date,cards])=>dateGroup(data,plan,date,today,cards,!cards)).join("");
    const dates = Array.from({ length: ui.planDays || 7 }, (_, i) => {
      const date = addCalendarDays(today, i);
      return dateGroup(data,plan,date,today,dayPlan(data,date));
    }).join("");
    return `${toolbar("今日重点")}<div class="daily-planner">${tabs()}
      <section class="earned-hero"><div><h2>今日已赚取奖励</h2><div class="earned-values">${earnedMarkup}</div></div>
      ${earnedArtwork(heroIcon)}</section>
      ${overdue}${dates}<div data-planner-tail><button type="button" class="button" data-action="plan-more">加载接下来 7 天</button></div></div>`;
  }

  function rewardHistory(plan) {
    const current = ui.rewardFilter || "all";
    const all = plan.ledger.filter(entry => current === "all" || entry.action === current)
      .sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));
    const days = groupBy(all, entry => entry.date);
    const limit = ui.rewardHistoryDays || 7;
    let year;
    const groups = [...days].slice(0, limit).map(([date, entries]) => {
      const nextYear=date.slice(0,4);
      const heading=year===nextYear?"":`<h2 class="deadline-year">${nextYear} 年</h2>`;
      year=nextYear;
      return `${heading}<section class="reward-history-day"><header><h2><time datetime="${date}">${shortDay(date)}</time></h2>
        <small>${shortWeekday.format(new Date(date))}</small></header><div class="reward-records">
      ${entries.map(entry => {
        const isEarn = entry.action === "earn";
        const reward = entry.reward;
        return `<article class="${isEarn?"reward-earned":""}"><span class="reward-entry-icon">${rewardIcon(isEarn?"plus":"arrow",17)}</span>
          <div><strong>${isEarn ? "获得" : "使用"} ${esc(reward.name)}</strong><small>${isEarn ? esc(entry.taskTitle) : "奖励中心"}</small></div>
          <div>${reward.mode === "quantity" ? `<strong>${isEarn ? "+" : "−"}${esc(rewardValue(reward))}</strong>` : ""}
          <time datetime="${esc(entry.at)}">${Number.isFinite(Date.parse(entry.at)) ? clock.format(new Date(entry.at)) : ""}</time></div></article>`;
      }).join("")}</div></section>`;
    }).join("");
    return `<nav class="plan-tabs" aria-label="奖励明细视图">${filters.map(([id, label]) => button(label, "reward-filter", id === current ? "selected" : "",
      `data-value="${id}" aria-pressed="${id === current}"`)).join("")}</nav>${groups || empty("暂无奖励记录。")}
      ${days.size > limit ? '<div data-planner-tail><button type="button" class="button" data-action="reward-history-more">加载更多明细</button></div>' : ""}`;
  }

  function rewardDefaults(plan) {
    return `<form class="editor planner-form" data-form="reward-defaults">${kinds.filter(([kind]) => kind !== "none").map(([kind, label]) => {
      const actual = plan.defaults[kind], name = `${kind}Amount`;
      const type = plan.types.find(type => type.id === actual.typeId);
      return `<section class="reward-default-card">
        ${select(label, kind, option("", "无奖励", actual.typeId || "") + plan.types.map(type => option(type.id, type.name, actual.typeId)).join(""), `data-default-kind="${kind}"`)}
        <label class="field reward-measure" ${type ? "" : "hidden"}><span>数量 <i data-reward-unit>${esc(type?.unit)}</i></span>
        <input type="number" name="${name}" value="${esc(actual.amount ?? "")}" step="0.001" min="0.001" max="999999999.999" inputmode="decimal" ${type ? "required" : "disabled"}></label>
      </section>`;
    }).join("")}<footer>${primary("保存默认奖励")}</footer></form>`;
  }

  function rewardsView(data) {
    const plan = planning(data);
    const page = ui.rewardPage;
    if (page) {
      let body;
      if (page === "history") body = rewardHistory(plan);
      if (page === "types") body = `<div class="reward-new">${button(rewardIcon("plus",16)+" 新增奖励类型", "reward-type", "primary")}</div>
        <div class="reward-types">${plan.types.map(type => `<article>${button(
          `<span class="reward-entry-icon">${rewardIcon(type.icon)}</span><span><strong>${esc(type.name)}</strong><small>单位 · ${esc(type.unit)}</small></span>${rewardIcon("right",17)}`,
          "reward-type","reward-type-button",`data-id="${esc(type.id)}" aria-label="编辑奖励类型 ${esc(type.name)}"`)}</article>`).join("")}</div>`;
      if (page === "defaults") body = rewardDefaults(plan);
      return `${toolbar(rewardPages[page])}<div class="reward-content">${body}</div>`;
    }
    const balances = rewardBalances(plan);
    return `${toolbar("奖励中心")}<div class="reward-content">
      <section class="reward-wallet"><h2>可用奖励</h2>
      ${balances.length ? balances.map(reward => `<article class="wallet-card ${reward.mode === 'quantity' ? 'quantity' : 'one-off'}">
        ${reward.mode === "quantity" ? walletArtwork(reward.icon || "gift") : ""}
        <div class="wallet-copy"><h3>${esc(reward.name)}</h3>
        ${reward.mode === "quantity" ? `<p><strong>${esc(reward.amount)}</strong> <span>${esc(reward.unit)}</span></p>` : ""}</div>
        ${button(gift(), "reward-use", "reward-gift-button", `data-value="${esc(reward.key)}" aria-label="使用${esc(reward.name)}" title="使用奖励"`)}</article>`).join("")
        : `<div class="wallet-empty">${rewardIcon("gift", 30)}<p>完成每日计划，就能在这里领取和使用奖励。</p></div>`}</section>
      <div class="reward-shortcuts">${Object.entries(rewardPages).map(([id, label]) => button(
        `<span>${rewardIcon({ history:"list", types:"layers", defaults:"sliders" }[id])} ${label}</span>${rewardIcon("right", 17)}`,
        "reward-page", "", `data-value="${id}"`)).join("")}</div></div>`;
  }

  const footer = (main, label = "取消") => `<footer class="plan-dialog-actions">${label ? button(label, "close-dialog") : ""}${main}</footer>`;
  const dialog = (view, values = {}, parent = null) => {
    ui.dialog = { kind:"planner", view, ...values, parent };
    render();
  };
  const update = edit => api.store.update(draft => {
    if (!draft.session) throw new Error("请先登录工作台。");
    return edit(draft);
  });
  const stop = () => { ui.dialog = null; render(); };
  const backTo = current => { ui.dialog = current.parent; render(); };
  const model = (title, content, variant = "") => ({ title, content, variant });

  function eventSource(e){
    const taskId="outlook:"+e.id;
    return {taskId,event:{id:taskId,title:e.title||"无标题日程",time:eventTime(e)}};
  }
  function alreadyPlanned(data,id,except){
    return planning(data).series.some(s=>s.id!==except&&(s.taskId===id||Object.values(s.overrides||{}).some(o=>o.taskId===id)));
  }
  async function loadEvents(d){
    d.failed=false;
    try{d.events=await h.outlook.forPlan(d.parent.edit.date);}
    catch{d.failed=true;}
    const list=app.querySelector(".planner-picker");
    if(ui.dialog===d&&list)list.innerHTML=taskPicker(state(),d);
  }
  function taskPicker(data,d){
    const today=d.parent.edit.date===localDay();
    const events=d.events?.map((e,i)=>{
      const source=eventSource(e);
      if(![e.title,e.location,source.event.time,"Outlook"].join(" ").toLowerCase().includes(d.query.trim().toLowerCase()))return "";
      const taken=alreadyPlanned(data,source.taskId,d.parent.card?.seriesId);
      return button("<span><strong>"+esc(source.event.title)+"</strong><small class='picker-due'>"+esc(source.event.time)+(taken?" · 已排期":"")+"</small></span>","plan-pick-event","picker-task schedule-event","data-id="+i+(taken?" disabled":""));
    }).join("");
    const hint=d.failed?button("读取失败，点击重试","plan-events-retry","text-button"):d.events===null?"尚未连接 Outlook":!d.events?"正在读取日程…":d.query?"没有匹配的日程":"当天没有日程";
    return '<section class="picker-group"><h3>'+(today?"今日":"当日")+' Outlook 日程</h3>'+(events||'<small class="muted">'+hint+'</small>')+'</section>'+workspacePicker(data,d);
  }
  function workspacePicker(data, d) {
    const tokens = d.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (...values) => {
      const haystack=values.join(" ").toLowerCase();
      return tokens.every(token => haystack.includes(token));
    };
    const today=localDay();
    const label = task => `<span><strong>${task.priority ? '<span class="picker-star" aria-label="重点任务">★</span>' : ""}${esc(task.title)}</strong>
      ${task.due ? `<small class="picker-due${task.due<today?' overdue':''}">截止 <time datetime="${esc(task.due)}">${esc(task.due.slice(0,4)===today.slice(0,4)?shortDay(task.due):fullDate(task.due))}</time></small>` : ""}</span>`;
    const matched = selectableTasks(data);
    const records = groupBy(matched, task => task.themeId || null);
    const ordered = [...strategicThemeGroups(data).flatMap(group=>group.items), {id:null,name:"未归类项目"}];
    return ordered.map(({id:themeId,name:theme}) => {
      const tasks = records.get(themeId);
      if (!tasks?.length) return "";
      const parentIds = new Set(tasks.map(task => task.parentId || task.id));
      const roots = data.tasks.filter(task => !task.parentId && task.status !== "已完成" && parentIds.has(task.id));
      const rows = sortTasksByDue(roots).map(parent => {
        const children = sortTasksByDue(tasks.filter(task => task.parentId === parent.id));
        const choice = task => button(label(task),"plan-task-select",`picker-task${task.priority?' priority':''}`,
          `data-id="${esc(task.id)}"`);
        if (!children.length) return matches(theme,parent.title,parent.description) ? button(label(parent),"plan-leaf-info","picker-task","disabled title=\"请从任务清单直接排期\"") : "";
        const visible=children.filter(task=>matches(theme,parent.title,parent.description,task.title,task.description));
        if (!visible.length) return "";
        const expanded=tokens.length>0 || d.expanded.has(parent.id);
        const arrow=expanded ? '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>' : rewardIcon("right",16);
        return `<div class="picker-parent">${button(label(parent)+arrow,"plan-picker-toggle",`picker-task picker-branch${parent.priority?' priority':''}`,
          `data-id="${esc(parent.id)}" aria-expanded="${expanded}"${tokens.length?' aria-disabled="true"':''}`)}
          ${expanded?`<div class="picker-children">${visible.map(choice).join("")}</div>`:""}</div>`;
      }).join("");
      return rows ? `<section class="picker-group"><h3>${esc(theme)}</h3>${rows}</section>` : "";
    }).join("") || empty(tokens.length ? "找不到匹配任务。" : "暂无可安排的任务。");
  }

  function planEdit(data, d) {
    const item = d.edit;
    const plan = planning(data);
    const selected = resolvedReward(plan, item.kind, item.reward);
    const single = d.scope === "single";
    const repeats = !single && item.repeat.frequency !== "never";
    const endDate = d.endMode === "date" ? item.repeat.until : "";
    const sameRepeat = d.card && sameRecurrence(d.card.repeat,item.repeat) && d.card.repeat.until === endDate;
    const shiftsSeries = d.scope === "series" && sameRepeat && d.card.date !== item.date;
    const taskName=item.event?.title||sourceName(data,item.taskId);
    const path=item.event?["Outlook",item.event.time]:taskName?plannedTaskPath(data,item.taskId):[];
    return `<form class="editor planner-form" data-form="plan-edit">
      ${field("计划日期", "date", item.date, "date", `required min="${d.minDate}" data-plan-setting`)}
      ${d.scope ? `<p class="plan-form-date">${single ? "只针对本次任务" : "针对全系列任务"}</p>` : ""}
      <div class="field"><span>任务内容</span>${button(`<span class="plan-chosen-task">${taskName?`<strong>${esc(taskName)}</strong>${path.length?`<small>${path.map(esc).join(" › ")}</small>`:""}`:"从任务清单选择"}</span>${rewardIcon("right", 16)}`, "plan-task-picker", "plan-field-button"+(taskName?" soft":""))}</div>
      ${select("任务类型", "kind", kinds.map(([id, label]) => option(id, label, item.kind)).join(""), 'data-plan-setting')}
      <div class="field"><span>奖励</span>${item.kind === "none" ? '<span class="plan-static-control">无奖励</span>' : button(
        `<span>${esc(rewardText(selected))}</span>${rewardIcon("right", 16)}`, "plan-reward-picker", "plan-field-button")}</div>
      ${single ? '<div class="field"><span>重复</span><span class="plan-static-control">不重复</span></div>'
        : select("重复", "frequency", Object.entries(repeatOptions).map(([id, label]) => option(id, label, item.repeat.frequency)).join(""), 'data-plan-setting')}
      ${repeats && item.repeat.frequency === "custom" ? `<div class="plan-repeat-custom">
        ${field("每", "repeatInterval", item.repeat.interval ?? 1, "number", 'required min="1" step="1" inputmode="numeric" data-plan-setting aria-label="重复间隔"')}
        ${select("单位", "repeatUnit", Object.entries(repeatUnits).map(([id,label]) => option(id,label,item.repeat.unit ?? "day")).join(""), 'data-plan-setting')}
      </div>` : ""}
      ${repeats ? select("结束时间", "endMode", option("forever","无结束日期",d.endMode) + option("date","重复至指定日期",d.endMode), 'data-plan-setting') : ""}
      ${repeats && d.endMode === "date" ? field("重复至", "until", item.repeat.until, "date", `required min="${esc(shiftsSeries ? d.card.date : item.date)}" data-plan-setting`) : ""}
      ${footer(primary("保存任务"))}</form>`;
  }

  function rewardPicker(plan, d) {
    const draft = d.reward;
    const choice = (key,label,html="", glyph="") => `<label class="reward-choice"><span><input type="radio" name="choice" value="${esc(key)}" ${draft.key === key ? 'checked' : ''} data-pick-reward>${glyph}<span>${esc(label)}</span></span>${html}</label>`;
    const selectedType = plan.types.find(type => type.id === draft.key);
    return `<form class="editor planner-form" data-form="plan-reward">
      <div class="reward-choices">${choice("default", "使用默认奖励", `<small>${esc(rewardText(resolvedReward(plan, d.parent.edit.kind)))}</small>`)}
      ${plan.types.map(type => choice(type.id, type.name, type.id === selectedType?.id
        ? `<span class="reward-inline"><input name="amount" value="${esc(draft.amount)}" type="number" min="0.001" max="999999999.999" step="0.001" inputmode="decimal" aria-label="奖励数量" required><small>${esc(type.unit)}</small></span>` : "", rewardIcon(type.icon, 17))).join("")}
      ${choice("custom", "其他奖励", draft.key === "custom" ? `<input name="custom" value="${esc(draft.custom)}" maxlength="100" aria-label="其他奖励内容" placeholder="输入奖励" required>` : "")}
      ${choice("none", "无奖励")}</div>${footer(primary("确认奖励"))}</form>`;
  }

  function receipt(d) {
    const { entry, view } = d;
    const isEarn = view === "earned";
    const askOutcome = isEarn && needsPlanOutcome(planning(state()),d.card);
    return model(isEarn ? "奖励已到账" : "奖励已使用",
      `<div class="reward-receipt" role="status"><span class="reward-burst">${gift()}${Array.from({length:8}, (_, index) =>
        `<i style="--i:${index}" aria-hidden="true">✦</i>`).join("")}</span><strong>${esc(rewardText(entry.reward))}</strong>
        ${d.remaining == null ? "" : `<p>剩余 ${esc(d.remaining)} ${esc(entry.reward.unit)}</p>`}</div>`
      + footer(button(askOutcome ? "继续" : "完成", askOutcome ? "plan-receipt-next" : "reward-receipt-done", "primary"), ""), "reward-receipt-dialog");
  }

  function dialogView(data, d) {
    const plan = planning(data);
    const card = d.card;
    if (d.view === "edit") return model(card ? "任务排期" : "添加任务内容", planEdit(data, d));
    if (d.view === "pick-task") return model("从任务清单选择", `<div class="planner-search-row">
      <label class="planner-search"><span class="search-icon" aria-hidden="true"></span><input type="search" data-plan-task-search value="${esc(d.query)}" placeholder="搜索任务或主题" aria-label="搜索任务或主题"></label>
      ${button(rewardIcon("plus",21),"plan-create-task","soft planner-create-task",'aria-label="创建新任务" title="创建新任务"')}</div>
      <div class="planner-picker">${taskPicker(data,d)}</div>`);
    if (d.view === "pick-reward") return model("选择奖励", rewardPicker(plan, d), "reward-picker-sheet");
    if (d.view === "scope") {
      const deleting = d.operation === "delete";
      return model(deleting ? "删除重复排期？" : "排期适用于哪些任务？", `<p>${esc(card.title)}</p>
        <p class="muted">选择影响范围。已经完成的记录会保留。</p>
        <form class="editor" data-form="plan-scope">
          <fieldset class="reward-choices"><legend>影响范围</legend>
            <label class="reward-choice"><span><input type="radio" name="scope" value="series" ${d.selected !== "single" ? "checked" : ""}>针对全系列任务</span></label>
            <label class="reward-choice"><span><input type="radio" name="scope" value="single" ${d.selected === "single" ? "checked" : ""}>只针对本次任务</span></label>
          </fieldset>
          ${footer(primary(deleting ? "确认删除" : "继续"))}
        </form>`, "plan-confirm");
    }
    if (d.view === "delete") return model("删除当天的任务？", `<p>${esc(card.title)}</p><p class="muted">任务清单里的原任务会保留。</p>
      ${footer(button("确认删除", "plan-delete-confirm", "primary"))}`, "plan-confirm");
    if (d.view === "confirm") return model(card.date < localDay() ? "完成逾期计划？" : "完成今日计划？", `<p>${esc(card.title)}</p>
      ${card.date < localDay() ? `<p class="muted">计划日期 ${fullDate(card.date)}</p>` : ""}
      <div class="plan-confirm-prize">${subtitle(resolvedReward(plan, card.kind, card.reward))}</div>
      ${footer(button("确认完成", "plan-earn", "primary"))}`, "plan-confirm");
    if (d.view === "outcome") {
      const source = data.tasks.find(task => task.id === card.taskId);
      const children = data.tasks.filter(task => task.parentId === card.taskId && task.status !== "已完成");
      return model("整项任务也完成了吗？", `<p>${esc(card.title)}</p>
        ${!source ? '<p class="muted">原任务已移除，当天已获得的奖励仍保留。</p>' : ""}
        ${children.length ? `<p class="muted">还有 ${children.length} 项二级任务未完成，下一步可查看清单。</p>` : ""}
        <div class="plan-outcome-actions">${source
          ? button("是，标记为已完成", "plan-source-complete", "primary") + (source.status === "已完成" ? "" :
            button("否，遗留收尾工作", "plan-reschedule") + button("否，保留进行中", "plan-source-continue", "text-button"))
          : button("知道了", "plan-source-continue", "primary")}</div>`, "plan-confirm");
    }
    if (d.view === "reschedule") {
      const first = d.direct ? localDay() : addCalendarDays(localDay() > card.date ? localDay() : card.date, 1);
      return model(d.direct?"排到哪一天？":"安排收尾工作", `<div class="reschedule-dates" data-reschedule-dates>
        ${scheduleDates(data, first, 0, d.limit || 7)}
        <button type="button" class="button" data-action="plan-reschedule-more">加载接下来 7 天</button></div>`);
    }
    if (d.view === "reschedule-kind") return model("选择收尾任务类型", `<p class="muted">${esc(shortDay(d.nextDate))} · ${esc(card.title)}</p>
      <div class="plan-outcome-actions">${kinds.map(([id, name]) => button(name, "plan-reschedule-save", "", `data-value="${id}"`)).join("")}</div>`);
    if (d.view === "earned" || d.view === "used") return receipt(d);
    if (d.view === "use") {
      const reward = d.reward;
      return model(reward.mode === "custom" ? "使用奖励" : "使用" + reward.name,
        `<form class="editor planner-form" data-form="reward-use">
          <p>${esc(reward.mode === "quantity" ? `可用 ${rewardValue(reward)}` : reward.name)}</p>
          ${reward.mode === "quantity" ? `<label class="field"><span>使用数量</span><span class="use-quantity-control"><input name="amount" type="number"
          value="${esc(d.amount)}" min="0.001" max="${reward.amount}" step="0.001" inputmode="decimal" required data-use-quantity><span>${esc(reward.unit)}</span></span></label>
          <p class="reward-left">使用后剩余 <strong data-reward-remaining>${esc(rewardValue(reward))}</strong></p>` : ""}
          ${footer(primary("确认使用"))}</form>`, reward.mode==="quantity" ? "reward-picker-sheet" : "plan-confirm");
    }
    if (d.view === "type") {
      const item = d.type;
      return model(item.id ? "编辑奖励类型" : "新增奖励类型", `<form class="editor planner-form" data-form="reward-type">
        ${field("奖励名称", "name", item.name, "text", 'maxlength="40" required data-type-draft')}
        ${field("单位", "unit", item.unit, "text", 'maxlength="12" required data-type-draft')}
        <div class="field"><span>图标</span>${button(`<span>${rewardIcon(item.icon)} 选择图标</span>${rewardIcon("right", 16)}`, "reward-icons", "plan-field-button")}</div>
        ${footer(primary("保存奖励类型"))}
        ${item.id ? button("删除", "reward-type-delete", "danger reward-type-delete", 'aria-label="删除奖励类型"') : ""}</form>`);
    }
    if (d.view === "delete-type") return model("删除奖励类型？",
      `<p>「${esc(d.type.name)}」将从奖励选项移除。引用它的默认奖励和未结算计划将改为无奖励。</p>
      <p class="muted">已赚取的余额和获取明细会保留，余额仍可使用。</p>
      ${footer(button("确认删除", "reward-type-delete-confirm", "primary"))}`, "plan-confirm");
    if (d.view === "icons") return model("选择图标", `<div class="reward-icon-grid">${rewardIcons.map(([name, label]) => button(
      rewardIcon(name, 24) + (d.selected === name ? '<span aria-hidden="true">✓</span>' : ""), "reward-icon-select", d.selected === name ? "selected" : "",
      `data-value="${name}" aria-label="${label}" title="${label}" aria-pressed="${d.selected === name}"`)).join("")}</div>
      ${footer(button("使用此图标", "reward-icon-save", "primary"), "返回")}`);
  }

  function scheduleDates(data, first, start, count) {
    return Array.from({ length:count }, (_, i) => {
      const date = addCalendarDays(first, start + i);
      const counts = { large:0, medium:0, small:0, none:0 };
      for (const card of dayPlan(data, date)) if (card.seriesId) counts[card.kind]++;
      return button(`<span><strong>${shortDay(date)}</strong> <small>${weekday.format(new Date(date))}</small></span>
        <small>大 ${counts.large} · 中 ${counts.medium} · 小 ${counts.small}${counts.none ? ` · 无奖励 ${counts.none}` : ""}</small>${rewardIcon("right",16)}`, "plan-reschedule-date",
        "reschedule-date", `data-value="${date}"`);
    }).join("");
  }

  function editDialog(date, card, kind = "small", slot = null, scopeDialog = null, source = {}) {
    const edit = card ? { ...card, originalDate:card.date, repeat:{ ...card.repeat } } : {
      date, kind, slot, taskId:"", ...source, reward:{ mode:"default" }, repeat:{ frequency:"never", until:"" },
    };
    const today=localDay();
    dialog("edit", { card, edit, scope:scopeDialog?.selected, minDate:date < today ? date : today, endMode:edit.repeat.until ? "date" : "forever" },scopeDialog);
  }

  function saveOutcome(d, outcome, extra = {}) {
    const card = d.card;
    const result = api.finishPlannedTask(card.seriesId, card.date, outcome, { ...extra, today:localDay() });
    if (outcome === "finish" && result.outcome === "finish") {
      ui.dialog = null;
      complete({ title:card.title });
    } else {
      ui.dialog = null;
      if(outcome==="schedule") prepareDay(extra.nextDate);
      notify(outcome === "schedule" ? `已安排到 ${shortDay(extra.nextDate)}`
        : sourceName(state(),card.taskId) ? "任务保留在任务清单中" : "当天奖励已保留");
      if(outcome==="schedule"){
        const followUp=dayPlan(state(),extra.nextDate).find(item=>item.taskId===card.taskId);
        locateDay(extra.nextDate,followUp?.seriesId);
      }
    }
  }

  function prepareDay(date) {
    if(app.querySelector(`[data-plan-date="${CSS.escape(date)}"]`))return false;
    const daysAhead = (Date.parse(date) - Date.parse(localDay())) / 86400000;
    ui.planStart=date;
    ui.planDays=Math.max(ui.planDays || 7,daysAhead + 7);
    return true;
  }

  function locateDay(date,seriesId,focusDate = false) {
    requestAnimationFrame(()=>{
      const day=app.querySelector(`[data-plan-date="${CSS.escape(date)}"]`);
      const card=seriesId&&day?.querySelector(`[data-plan-series="${CSS.escape(seriesId)}"]`);
      const target=card||day?.querySelector(".plan-day-heading");
      target?.scrollIntoView({block:focusDate?"start":"nearest",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
      (focusDate?day?.querySelector("[data-plan-jump]"):card?.querySelector(".button")||day?.querySelector(".plan-add-day"))?.focus({preventScroll:true});
    });
  }

  function action(action, target) {
    const { id, parent:date, value } = target.dataset;
    const data = state();
    const d = ui.dialog;
    const card = date && id && dayPlan(data, date).find(item => item.seriesId === id);
    if (action === "plan-calendar") {
      try { target.showPicker?.(); } catch { /* The native date control handles the click. */ }
      return;
    }
    if (action === "plan-tab") {
      if (ui.page !== value) {
        ui.page = value;
        render();
        app.querySelector('.focus-tabs [aria-pressed="true"]')?.focus({preventScroll:true});
      }
      return;
    }
    if (action === "plan-more") { ui.planDays = (ui.planDays || 7) + 7; render(); return; }
    if (action === "plan-add") { editDialog(date,null,value || "small",id === undefined ? null : Number(id)); return; }
    if (action === "plan-slot-remove") { update(draft => removeSlot(draft,date,Number(id))); render(); return; }
    if (action === "plan-edit" && card) {
      if (card.repeat.frequency !== "never") dialog("scope",{card,operation:"edit"});
      else editDialog(date,card);
      return;
    }
    if (action === "plan-delete" && card) {
      if (!card.settledAt && card.repeat.frequency !== "never") dialog("scope",{card,operation:"delete"});
      else dialog("delete",{card});
      return;
    }
    if (action === "plan-delete-confirm") { update(draft => removePlan(draft,d.card.seriesId,d.card.date)); stop(); return; }
    if(action==="plan-direct"){
      if(!data.tasks.some(t=>t.id===id&&t.status!=='已完成'))return;
      dialog("reschedule",{direct:id});return;
    }
    if(action==="plan-event-card"||action==="plan-event-detail"||(action==="plan-reschedule-date"&&d.direct)){
      const event=action==="plan-event-card"?h.outlook.listedEvent(id):action==="plan-event-detail"?h.outlook.detailEvent():null;
      if(!event&&action!=="plan-reschedule-date"){notify("日程已变化，请刷新后重试。");return;}
      const chosen=event?eventDate(event).slice(0,10):value;
      const source=event?eventSource(event):{taskId:d.direct,fromTaskList:true};
      if(event&&alreadyPlanned(data,source.taskId)){notify("此日程已排期");return;}
      Object.assign(ui,{section:"",page:"today",dialog:null,mobileTree:false});
      prepareDay(chosen);
      editDialog(chosen,null,"small",null,null,source);
      locateDay(chosen,undefined,true);
      return;
    }
    if(action==="plan-events-retry"){void loadEvents(d);return;}
    if(action==="plan-pick-event"){
      Object.assign(d.parent.edit,eventSource(d.events[id]));
      backTo(d);return;
    }
    if (action === "plan-task-picker") { dialog("pick-task",{query:"",expanded:new Set()},d); void loadEvents(ui.dialog);return; }
    if (action === "plan-create-task") { createTask(d); return; }
    if (action === "plan-picker-toggle") {
      if(d.query.trim())return;
      if(d.expanded.has(id))d.expanded.delete(id);else d.expanded.add(id);
      const list=app.querySelector(".planner-picker");
      list.innerHTML=taskPicker(data,d);
      list.querySelector(`[data-action="plan-picker-toggle"][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
      return;
    }
    if (action === "plan-task-select") { if(!data.tasks.some(t=>t.id===id&&t.parentId))return;d.parent.edit.fromTaskList=false;d.parent.edit.event=null;d.parent.edit.taskId = id; backTo(d); return; }
    if (action === "plan-reward-picker") {
      const reward = d.edit.reward;
      const key = reward.mode === "quantity" ? reward.typeId : reward.mode;
      dialog("pick-reward",{reward:{ key, amount:reward.amount ?? "", custom:reward.name || "" }},d); return;
    }
    if (action === "plan-complete" && card) { dialog("confirm",{card}); return; }
    if (action === "plan-earn") {
      const record = update(draft => settlePlan(draft,d.card.seriesId,d.card.date,localDay()));
      if (record.earned.mode !== "none") dialog("earned",{card:record,entry:{reward:record.earned}});
      else if (needsPlanOutcome(planning(state()),record)) dialog("outcome",{card:record});
      else stop();
      return;
    }
    if (action === "plan-receipt-next") {
      if (needsPlanOutcome(planning(data),d.card)) dialog("outcome",{card:d.card});
      else stop();
      return;
    }
    if (action === "plan-outcome" && card && needsPlanOutcome(planning(data),card)) { dialog("outcome",{card}); return; }
    if (action === "plan-source-complete") {
      const pending=()=>state().tasks.filter(t=>t.parentId===d.card.taskId&&t.status!=="已完成");
      const review=()=>{
        const affected=pending();
        if(!affected.length){saveOutcome(d,"finish");return;}
        const snapshot=JSON.stringify(affected.map(t=>[t.id,t.title]));
        h.confirmation("确认完成一级任务？",d.card.title+" 下还有未完成的二级任务。",()=>{
          if(snapshot!==JSON.stringify(pending().map(t=>[t.id,t.title]))){review();return;}
          saveOutcome(d,"finish",{confirmChildren:true});
        },d,affected,true);
      };
      review();return;
    }
    if (action === "plan-source-continue") { saveOutcome(d,"continue"); return; }
    if (action === "plan-reschedule") { dialog("reschedule",{card:d.card},d); return; }
    if (action === "plan-reschedule-more") {
      const count = d.limit || 7;
      const first = d.direct ? localDay() : addCalendarDays(localDay() > d.card.date ? localDay() : d.card.date, 1);
      target.insertAdjacentHTML("beforebegin",scheduleDates(data,first,count,7));
      d.limit = count + 7;
      watchDialog();
      return;
    }
    if (action === "plan-reschedule-date") { dialog("reschedule-kind",{ card:d.card, nextDate:value },d); return; }
    if (action === "plan-reschedule-save") { saveOutcome(d,"schedule",{ nextDate:d.nextDate, kind:value }); return; }
    if (action === "reward-page") { ui.rewardPage = value; ui.rewardFilter = "all"; ui.rewardHistoryDays = 7; render(); return; }
    if (action === "reward-filter") { ui.rewardFilter = value; ui.rewardHistoryDays = 7; window.scrollTo(0,0); render(); return; }
    if (action === "reward-history-more") { ui.rewardHistoryDays = (ui.rewardHistoryDays || 7) + 7; render(); return; }
    if (action === "reward-type") {
      const selected = id && planning(data).types.find(type => type.id === id);
      dialog("type",{type:selected || { name:"", unit:"", icon:"gift" }}); return;
    }
    if (action === "reward-type-delete") {
      const type=planning(data).types.find(type=>type.id===d.type.id);
      if (type) dialog("delete-type",{type},d);
      return;
    }
    if (action === "reward-type-delete-confirm") {
      update(draft=>removeRewardType(draft,d.type.id));
      ui.dialog=null;
      notify("已删除奖励类型");
      return;
    }
    if (action === "reward-icons") { dialog("icons",{selected:d.type.icon},d); return; }
    if (action === "reward-icon-select") {
      d.selected = value;
      const grid = target.closest(".reward-icon-grid");
      grid.querySelectorAll("button").forEach(node => {
        const selected = node === target;
        node.classList.toggle("selected",selected);
        node.setAttribute("aria-pressed",String(selected));
        node.innerHTML = rewardIcon(node.dataset.value,24) + (selected ? '<span aria-hidden="true">✓</span>' : "");
      });
      return;
    }
    if (action === "reward-icon-save") { d.parent.type.icon = d.selected; backTo(d); return; }
    if (action === "reward-use") {
      const reward = rewardBalances(planning(data)).find(item => item.key === value);
      if (reward) dialog("use",{reward,amount:"",transactionId:makeId()});
      return;
    }
    if (action === "reward-receipt-done") stop();
  }

  function savePlanEdit(d) {
    const moved = d.card && d.card.date !== d.edit.date;
    const seriesId = update(draft => savePlan(draft,{...d.edit,scope:d.scope}));
    if(!d.card){ui.dialog=null;prepareDay(d.edit.date);render();locateDay(d.edit.date,seriesId);return;}
    if (moved) {
      ui.dialog=null;
      prepareDay(d.edit.date);
      notify(`已改到 ${shortDay(d.edit.date)}`);
      locateDay(d.edit.date,seriesId);
    } else stop();
  }

  function submit(type, form) {
    const values = Object.fromEntries(new FormData(form));
    const d = ui.dialog;
    if (type === "plan-edit") {
      d.edit.date = values.date;
      if (values.frequency === "custom") Object.assign(d.edit.repeat,{interval:values.repeatInterval,unit:values.repeatUnit});
      d.edit.repeat.until = d.endMode === "date" ? values.until || "" : "";
      if (d.card && !planEditChanged(d.card,d.edit)) { stop(); return; }
      savePlanEdit(d);
      return;
    }
    if (type === "plan-scope") {
      if (d.operation === "edit") {
        d.selected = values.scope;
        editDialog(d.card.date,d.card,undefined,undefined,d);
      }
      else { update(draft => removePlan(draft,d.card.seriesId,d.card.date,values.scope)); stop(); }
      return;
    }
    if (type === "plan-reward") {
      const mode = values.choice;
      d.parent.edit.reward = mode === "custom" ? { mode, name:values.custom.trim() }
        : mode === "none" || mode === "default" ? { mode }
        : { mode:"quantity", typeId:mode, amount:values.amount };
      backTo(d);
    }
    if (type === "reward-type") {
      update(draft => saveRewardType(draft,{ ...d.type, ...values }));
      stop();
    }
    if (type === "reward-use") {
      d.amount = values.amount || "";
      const entry = update(draft => useReward(draft,d.reward.key,d.amount,localDay(),d.transactionId));
      const remaining=d.reward.mode==="quantity"
        ? rewardBalances(planning(state())).find(reward=>reward.key===d.reward.key)?.amount || 0 : null;
      dialog("used",{entry,remaining});
    }
    if (type === "reward-defaults") {
      update(draft => saveDefaultRewards(draft,Object.fromEntries(kinds.filter(([kind])=>kind !== "none").map(([kind])=>
        [kind, values[kind] ? { mode:"quantity", typeId:values[kind], amount:values[kind+"Amount"] } : { mode:"none" }]))));
      ui.rewardPage = "";
      notify("已保存默认奖励");
    }
  }

  function change(input) {
    const d = ui.dialog;
    if (input.matches("[data-plan-jump]")) {
      if (!input.value || !input.validity.valid) return;
      const date = input.value;
      if(prepareDay(date))render();
      else input.value=input.defaultValue;
      locateDay(date,undefined,true);
      return;
    }
    if (input.matches("[data-plan-setting]")) {
      const { name,value } = input;
      if (name === "date") {
        if(!input.validity.valid)return;
        d.edit.date = value;
      }
      if (name === "kind") d.edit.kind = value;
      if (name === "frequency") {
        d.edit.repeat.frequency = value;
        if (value === "custom") {
          d.edit.repeat.interval ??= 1;
          d.edit.repeat.unit ??= "day";
        }
      }
      if (name === "repeatInterval") { d.edit.repeat.interval = value; return; }
      if (name === "repeatUnit") d.edit.repeat.unit = value;
      if (name === "endMode") d.endMode = value;
      if (name === "until") {
        d.edit.repeat.until = value;
        if(!input.validity.valid)return;
      }
      render();
      app.querySelector(`.planner-form [name="${name}"]`)?.focus({preventScroll:true});
    }
    if (input.matches("[data-pick-reward]")) {
      const form = input.form;
      const oldAmount = form.querySelector("[name=amount]")?.value;
      if (oldAmount != null) d.reward.amount = oldAmount;
      const oldCustom = form.querySelector("[name=custom]")?.value;
      if (oldCustom != null) d.reward.custom = oldCustom;
      if (planning(state()).types.some(type=>type.id===input.value) && d.reward.key !== input.value) d.reward.amount = "";
      d.reward.key = input.value;
      render();
      app.querySelector(".reward-choices input:checked")?.focus({preventScroll:true});
    }
    if (input.matches("[data-default-kind]")) {
      const type = planning(state()).types.find(type => type.id === input.value);
      const measure = input.closest(".reward-default-card").querySelector(".reward-measure");
      const amount = measure.querySelector("input");
      measure.hidden = !type;
      amount.disabled = !type;
      amount.required = Boolean(type);
      measure.querySelector("[data-reward-unit]").textContent = type?.unit || "";
    }
  }

  function input(control) {
    const d = ui.dialog;
    if (control.matches("[data-type-draft]")) d.type[control.name] = control.value;
    if (control.matches("[data-use-quantity]")) {
      d.amount = control.value;
      const balance = d.reward.amount;
      const amount=Number(control.value);
      const difference=Math.round((balance-amount)*1000)/1000;
      control.form.querySelector("[data-reward-remaining]").textContent = amount > balance ? "超过可用余额"
        : amount < 0 ? "请输入正数" : `${difference} ${d.reward.unit}`;
    }
    if (control.matches("[data-plan-task-search]")) {
      d.query=control.value;
      const picker = app.querySelector(".planner-picker");
      picker.innerHTML=taskPicker(state(),d);
      picker.scrollTop=0;
    }
  }

  function watchDialog() {
    dialogObserver?.disconnect();
    const list = app.querySelector(".dialog[role=dialog] [data-reschedule-dates]");
    const tail = list?.querySelector("[data-action=plan-reschedule-more]");
    if (!tail || !globalThis.IntersectionObserver) return;
    dialogObserver = new IntersectionObserver(([entry]) => {
      if (tail.isConnected && entry.isIntersecting) {
        dialogObserver.disconnect();
        action("plan-reschedule-more",tail);
      }
    },{root:list,rootMargin:"0px 0px 25px"});
    dialogObserver.observe(tail);
  }

  function observe() {
    planObserver?.disconnect();
    watchDialog();
    if (ui.dialog || ui.section || !globalThis.IntersectionObserver) return;
    const tail = app.querySelector("[data-planner-tail] button");
    if (!tail) return;
    planObserver = new IntersectionObserver(([entry]) => {
      if (tail.isConnected && entry.isIntersecting) {
        planObserver.disconnect();
        action(tail.dataset.action,tail);
      }
    },{ rootMargin:"0px 0px 40px" });
    planObserver.observe(tail);
  }
  return { todayView, rewardsView, dialogView, tabs, action, submit, change, input, observe };
}
