import { addCalendarDays } from "./date-utils.js?v=v1.14.4";

export const planKinds = { large: "大任务", medium: "中任务", small: "小任务", none: "无奖励任务" };
const kindOrder = Object.keys(planKinds);
export const repeatOptions = { never: "不重复", daily: "每天", weekly: "每周", monthly: "每月", yearly: "每年", custom: "自定义" };
export const repeatUnits = { day: "天", week: "周", month: "月", year: "年" };
const presetUnits = { daily: "day", weekly: "week", monthly: "month", yearly: "year" };
const dayMs = 86400000;
const validInterval = value => Number.isSafeInteger(value) && value > 0;

export function repeatDescription(repeat) {
  return repeat.frequency === "custom" ? `每 ${repeat.interval} ${repeatUnits[repeat.unit]}重复` : repeatOptions[repeat.frequency] + "重复";
}
const standardSlots = ["large", "small", "small", "small", "small"];
const none = { mode: "none" };
const game = { id: "game-time", name: "游戏时间", unit: "分钟", icon: "game" };
const quantity = (typeId, amount) => ({ mode: "quantity", typeId, amount });
const completed = "已完成";
const find = (items, id) => items.find(item => item.id === id);
const id = () => globalThis.crypto.randomUUID();
const validDate = day => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(Date.parse(day)) && addCalendarDays(day, 0) === day;
const text = (value, label, max) => {
  const result = typeof value === "string" ? value.trim() : "";
  if (!result || result.length > max) throw new Error(`${label}须为 1 至 ${max} 个字符。`);
  return result;
};

export function newPlanning() {
  return {
    series: [], daySlots: {}, settled: {}, ledger: [], types: [{ ...game }],
    defaults: { large: quantity(game.id, 60), medium: quantity(game.id, 30), small: quantity(game.id, 15) },
  };
}

export const planning = state => state.settings.planning || newPlanning();
export const editPlanning = state => state.settings.planning ||= newPlanning();
const entryKey = (seriesId, date) => `${seriesId}:${date}`;

function checkedDate(day) {
  if (!validDate(day)) throw new Error("请选择有效日期。");
  return day;
}

export function rewardAmount(value) {
  const raw = String(value ?? "").trim();
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(raw) || Number(raw) <= 0) {
    throw new Error("请输入大于 0 的数量，最多保留三位小数。");
  }
  return Number(raw);
}

function normalizeReward(plan, value, allowCustom = true) {
  switch (value?.mode) {
    case "none": return { ...none };
    case "default": if (allowCustom) return { mode: "default" }; break;
    case "custom": if (allowCustom) return { mode: "custom", name: text(value.name, "一次性奖励", 100) }; break;
    case "quantity":
      if (!find(plan.types, value.typeId)) throw new Error("请选择已设置的奖励类型。");
      return quantity(value.typeId, rewardAmount(value.amount));
  }
  throw new Error("请选择奖励。");
}

export function resolvedReward(plan, kind, reward = { mode: "default" }) {
  if (kind === "none") return none;
  const selected = reward.mode === "default" ? plan.defaults[kind] : reward;
  if (selected?.mode === "quantity") {
    const type = find(plan.types, selected.typeId);
    return type ? { ...selected, name: type.name, unit: type.unit, icon: type.icon } : none;
  }
  return selected || none;
}

const monthIndex = date => Number(date.slice(0,4)) * 12 + Number(date.slice(5,7)) - 1;
function dateInMonth(index, preferredDay) {
  const year = String(Math.floor(index / 12)).padStart(4,"0");
  const month = String(index % 12 + 1).padStart(2,"0");
  const end = new Date(`${year}-${month}-01T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return `${year}-${month}-${String(Math.min(preferredDay,end.getUTCDate())).padStart(2,"0")}`;
}

function scheduledOnOrAfter(anchor, repeat, from, through) {
  if (from > through) return null;
  if (repeat.frequency === "never") return anchor >= from && anchor <= through ? anchor : null;
  const unit = repeat.frequency === "custom" ? repeat.unit : presetUnits[repeat.frequency];
  const interval = repeat.frequency === "custom" ? repeat.interval : 1;
  if (!Object.hasOwn(repeatUnits,unit) || !validInterval(interval)) return null;
  if (unit === "day" || unit === "week") {
    const offset = (Date.parse(from) - Date.parse(anchor)) / dayMs;
    const step = interval * (unit === "week" ? 7 : 1);
    const wait = Math.ceil(offset / step) * step - offset;
    return wait <= (Date.parse(through) - Date.parse(from)) / dayMs ? addCalendarDays(from,wait) : null;
  }
  const step = interval * (unit === "year" ? 12 : 1);
  const origin = monthIndex(anchor);
  let index = origin + Math.ceil((monthIndex(from) - origin) / step) * step;
  const lastIndex = monthIndex(through);
  if (index > lastIndex) return null;
  const preferredDay = Number(anchor.slice(8));
  let candidate = dateInMonth(index,preferredDay);
  if (candidate < from) {
    index += step;
    if (index > lastIndex) return null;
    candidate = dateInMonth(index,preferredDay);
  }
  return candidate <= through ? candidate : null;
}

function repeatDates(date, anchor, repeat) {
  return (!repeat.until || date <= repeat.until) && scheduledOnOrAfter(anchor,repeat,date,date) === date;
}

function nextRepeatDate(series, date, through = "9999-12-31") {
  if (series.repeat.frequency === "never") return null;
  const until = series.repeat.until && series.repeat.until < through ? series.repeat.until : through;
  const skipped = new Set(series.skips);
  let from = date < series.date ? series.date : date < until ? addCalendarDays(date,1) : null;
  while (from && from <= until) {
    const day = scheduledOnOrAfter(series.repeatAnchor || series.date,series.repeat,from,until);
    if (!day || !skipped.has(day)) return day;
    from = day < until ? addCalendarDays(day,1) : null;
  }
  return null;
}

function hasFutureRepeat(plan, series, date, taskId) {
  if (!series) return false;
  return plan.series.some(candidate => (candidate.id === series.id ||
    series.family && candidate.family === series.family && candidate.taskId === taskId) &&
    nextRepeatDate(candidate, date));
}

export function needsPlanOutcome(plan, card) {
  return card.outcome === "pending" &&
    !hasFutureRepeat(plan, find(plan.series, card.seriesId), card.date, card.taskId);
}

export function plannedTaskPath(state, taskId) {
  const task = find(state.tasks, taskId);
  if (!task) return [];
  const theme = find(state.themes, task.themeId);
  const parent = task.parentId && find(state.tasks, task.parentId);
  return parent ? [theme?.name || "未归类项目", parent.title] : [theme?.name || "未归类项目"];
}

export function occurrence(state, series, date) {
  const plan = planning(state);
  const record = plan.settled[entryKey(series.id, date)];
  if (record) return record;
  if (date < series.date || series.skips.includes(date) ||
    !repeatDates(date, series.repeatAnchor || series.date, series.repeat)) return null;
  const config = series.overrides[date] || series;
  const task = config.event || find(state.tasks, config.taskId);
  if (!task || task.status === completed) return null;
  return {
    seriesId: series.id, date, taskId: task.id, title: task.title, kind: config.kind,
    ...(config.event ? {event:config.event,path:["Outlook",task.time]} : {path:plannedTaskPath(state,task.id)}),
    reward: config.reward, repeat: series.repeat, slot: date === series.date ? series.slot : null,
  };
}

export function dayPlan(state, date) {
  const plan = planning(state);
  const scheduled = plan.series.map(series => occurrence(state, series, date)).filter(Boolean);
  const cards = scheduled.filter(card => card.settledAt || scheduled.findLast(candidate =>
    candidate.taskId === card.taskId && !candidate.settledAt) === card && !scheduled.some(candidate =>
    candidate.taskId === card.taskId && candidate.settledAt));
  const used = new Set();
  const slots = standardSlots.map((kind, i) => ({ kind, slot: i }));
  // Explicit placements take precedence. A recurrence uses a matching free daily slot.
  slots.forEach(slot => {
    const card = cards.find(item => item.slot === slot.slot && item.kind === slot.kind);
    if (card) { slot.card = card; used.add(card.seriesId); }
  });
  const active = slots.filter(slot => slot.card || !plan.daySlots[date]?.includes(slot.slot));
  cards.filter(card => !used.has(card.seriesId)).forEach(card => {
    const position = active.find(slot => !slot.card && slot.kind === card.kind);
    if (position) { position.card = card; used.add(card.seriesId); }
  });
  return [
    ...active.map(slot => slot.card ? { ...slot.card, visualSlot: slot.slot } : slot),
    ...cards.filter(card => !used.has(card.seriesId)),
  ].sort((a,b)=>kindOrder.indexOf(a.kind)-kindOrder.indexOf(b.kind));
}

function* datesBefore(series, today) {
  if (series.date >= today) return;
  if (series.repeat.frequency === "never") {
    yield series.date;
    return;
  }
  const through = addCalendarDays(today, -1);
  for (let date = addCalendarDays(series.date, -1); (date = nextRepeatDate(series,date,through));) {
    yield date;
  }
}

export function overduePlanDays(state, today) {
  const available = new Set(state.tasks.filter(task => task.status !== completed).map(task => task.id));
  const dates = new Set();
  for (const series of planning(state).series) {
    if (series.date >= today) continue;
    if (series.event || available.has(series.taskId)) {
      for (const date of datesBefore(series, today)) dates.add(date);
    } else {
      for (const [date, override] of Object.entries(series.overrides)) {
        if (date < today && (override.event || available.has(override.taskId))) dates.add(date);
      }
    }
  }
  const days = new Map();
  for (const date of [...dates].sort()) {
    const outstanding = dayPlan(state, date).filter(card => card.seriesId && !card.settledAt);
    if (outstanding.length) days.set(date, outstanding);
  }
  return days;
}

export function selectableTasks(state) {
  const parents = new Set(state.tasks.map(task => task.parentId).filter(Boolean));
  return state.tasks.filter(task => task.status !== completed && !parents.has(task.id));
}

function ensureAvailable(state, taskId, date, except) {
  if (dayPlan(state, date).some(item => item.taskId === taskId && item.seriesId !== except)) {
    throw new Error("这项任务已安排在所选日期。");
  }
}

export function planEditChanged(card, edit) {
  return ["date","taskId","kind"].some(key => card[key] !== edit[key]) ||
    !sameRecurrence(card.repeat,edit.repeat) || (card.repeat.until || "") !== (edit.repeat.until || "") ||
    ["mode","typeId","amount","name"].some(key => String(card.reward[key] ?? "") !== String(edit.reward[key] ?? ""));
}

export function sameRecurrence(left, right) {
  return left.frequency === right.frequency && (left.frequency !== "custom" ||
    left.unit === right.unit && Number(left.interval) === Number(right.interval));
}

function splitRepeat(plan, previous, originalDate) {
  const family = previous.family || previous.id;
  const repeatAnchor = previous.repeatAnchor || previous.date;
  const leftEnd = addCalendarDays(originalDate, -1);
  const tailStart = nextRepeatDate(previous, originalDate);
  if (tailStart) {
    plan.series.push({ ...previous, id:id(), family, date:tailStart, repeatAnchor, slot:null,
      skips:previous.skips.filter(day => day >= tailStart).concat(
        Object.values(plan.settled).filter(entry => entry.seriesId === previous.id && entry.date >= tailStart).map(entry => entry.date)),
      overrides:Object.fromEntries(Object.entries(previous.overrides).filter(([day]) => day >= tailStart)),
    });
  }
  previous.family = family;
  previous.repeat = { ...previous.repeat, until:leftEnd };
  previous.overrides = Object.fromEntries(Object.entries(previous.overrides).filter(([day]) => day < originalDate));
  const history = Object.values(plan.settled).some(record => record.seriesId === previous.id);
  if (!history && !nextRepeatDate(previous,addCalendarDays(previous.date,-1))) {
    plan.series = plan.series.filter(series => series !== previous);
  }
  return family;
}

export function savePlan(state, input) {
  const plan = editPlanning(state);
  const date = checkedDate(input.date);
  const previous = input.seriesId ? find(plan.series, input.seriesId) : null;
  const originalDate = previous && checkedDate(input.originalDate ?? date);
  const prior = previous && occurrence(state, previous, originalDate);
  if (input.seriesId && (!prior || prior.settledAt)) throw new Error("这项计划已经变化，请重新打开。");
  const event=input.event;
  if(event){
    if(!event.id?.startsWith("outlook:")||event.id!==input.taskId||!event.title||!event.time)throw new Error("请重新选择日程。");
    if(plan.series.some(s=>s.id!==previous?.id&&s.taskId===event.id))throw new Error("此日程已排期。");
  }else if(!find(selectableTasks(state),input.taskId)&&
    !((input.fromTaskList||input.taskId===prior?.taskId)&&state.tasks.some(t=>t.id===input.taskId&&t.status!==completed))){
    throw new Error("请选择可以安排的任务。有二级任务的一级任务请安排其二级任务。");
  }
  if (!Object.hasOwn(planKinds, input.kind)) throw new Error("请选择任务类型。");
  const frequency = input.repeat?.frequency || "never";
  if (!Object.hasOwn(repeatOptions, frequency)) throw new Error("请选择重复频率。");
  const recurrence = { frequency };
  if (frequency === "custom") {
    const { interval, unit } = input.repeat;
    if (!/^\d+$/.test(String(interval)) || !validInterval(Number(interval)) || !Object.hasOwn(repeatUnits,unit)) {
      throw new Error("自定义重复需要填写正整数，并选择天、周、月或年。");
    }
    Object.assign(recurrence,{ interval:Number(interval), unit });
  }
  const until = frequency !== "never" && input.repeat?.until ? checkedDate(input.repeat.until) : "";
  const unchangedRepeat = previous && sameRecurrence(previous.repeat,recurrence) && until === previous.repeat.until;
  const moving = previous && originalDate !== date;
  const movingOnce = moving && unchangedRepeat && frequency !== "never";
  if (until && until < date && input.scope !== "single" && !movingOnce) throw new Error("重复结束日期不能早于安排日期。");
  const repeat = movingOnce ? { frequency: "never", until: "" } : { ...recurrence, until };
  const config = {
    taskId: input.taskId, kind: input.kind, event:event?{id:event.id,title:event.title,time:event.time}:null,
    reward: input.kind === "none" ? { ...none } : normalizeReward(plan, input.reward),
  };
  if (previous && !planEditChanged(prior,{...config,date,repeat:{...recurrence,until}})) return previous.id;
  if (moving && plan.settled[entryKey(previous.id, date)]) throw new Error("所选日期的这项计划已完成。");
  if (previous && previous.repeat.frequency !== "never" && frequency !== "never" && input.scope) {
    ensureAvailable(state,config.taskId,date, input.scope === "series" || !moving ? previous.id : undefined);
    const slot = standardSlots[prior.slot] === config.kind && !moving ? prior.slot : null;
    if (input.scope === "single") {
      const family = splitRepeat(plan,previous,originalDate);
      const single = { ...config,id:id(),family,date,slot,repeat:{frequency:"never",until:""},skips:[],overrides:{} };
      plan.series.push(single);
      return single.id;
    }
    const offset = (Date.parse(date) - Date.parse(originalDate)) / 86400000;
    const start = checkedDate(addCalendarDays(previous.date,offset));
    const newUntil = until && until === previous.repeat.until ? checkedDate(addCalendarDays(until,offset)) : until;
    if (newUntil && newUntil < date) throw new Error("重复结束日期不能早于安排日期。");
    const shiftedAnchor = addCalendarDays(previous.repeatAnchor || previous.date,offset);
    const repeat = {...recurrence,until:newUntil};
    const repeatAnchor = sameRecurrence(previous.repeat,repeat) && repeatDates(date,shiftedAnchor,repeat) ? shiftedAnchor : date;
    const edits = Object.fromEntries(Object.entries(config).filter(([key,value]) =>
      key === "reward" ? ["mode","typeId","amount","name"].some(field => prior.reward[field] !== value[field]) : prior[key] !== value));
    const overrides = Object.fromEntries(Object.entries(previous.overrides).map(([day,value]) =>
      [addCalendarDays(day,offset),{...value,...edits}]));
    Object.assign(previous,edits,{date:start,repeat,repeatAnchor,overrides,skips:previous.skips.map(day=>addCalendarDays(day,offset))});
    if (standardSlots[previous.slot] !== previous.kind) previous.slot = null;
    return previous.id;
  }
  ensureAvailable(state, config.taskId, date, movingOnce ? undefined : previous?.id);
  if (previous && !moving && unchangedRepeat) {
    previous.overrides[date] = config;
    return previous.id;
  }
  let slot = moving ? null : prior?.slot ?? input.slot ?? null;
  if (!Number.isInteger(slot) || standardSlots[slot] !== config.kind) slot = null;
  if (previous) {
    if (movingOnce) previous.skips.push(originalDate);
    else if (originalDate === previous.date || previous.repeat.frequency === "never") {
      // The ID stays the same so even already-settled later occurrences keep their history.
      Object.assign(previous, config, { date, slot, repeat, repeatAnchor:date, skips: moving ? [] : previous.skips, overrides: {} });
      return previous.id;
    } else previous.repeat.until = addCalendarDays(date < originalDate ? date : originalDate, -1);
  }
  const series = { id: id(), date, slot, ...config, repeat, skips: [], overrides: {} };
  plan.series.push(series);
  return series.id;
}

export function removeSlot(state, date, slot) {
  const plan = editPlanning(state);
  checkedDate(date);
  if (!dayPlan(state, date).some(item => item.slot === slot && !item.seriesId)) {
    throw new Error("这个任务位已改变，请刷新后再试。");
  }
  (plan.daySlots[date] ||= []).push(slot);
}

export function removePlan(state, seriesId, date, scope) {
  const plan = editPlanning(state);
  const series = find(plan.series, seriesId);
  const card = series && occurrence(state, series, date);
  if (!card || card.settledAt) throw new Error("这项计划已不存在或已结算。");
  if (series.repeat.frequency !== "never" && scope === "single") {
    splitRepeat(plan,series,date);
    return;
  }
  if (series.repeat.frequency !== "never" && scope === "series") {
    if (Object.values(plan.settled).some(item => item.seriesId === seriesId)) {
      series.repeat = {...series.repeat,until:addCalendarDays(series.date,-1)};
    } else plan.series = plan.series.filter(item => item.id !== seriesId);
    return;
  }
  if (series.repeat.frequency === "never" && date === series.date
    && !Object.values(plan.settled).some(item => item.seriesId === seriesId)) {
    plan.series = plan.series.filter(item => item.id !== seriesId);
  } else series.skips.push(date);
}

export function settlePlan(state, seriesId, date, today, now = new Date().toISOString()) {
  checkedDate(date);
  if (date > today) throw new Error("只能完成当天或更早的计划。");
  const plan = editPlanning(state);
  const key = entryKey(seriesId, date);
  if (plan.settled[key]) return plan.settled[key];
  const series = find(plan.series, seriesId);
  const card = series && occurrence(state, series, date);
  if (!card || !dayPlan(state, date).some(item => item.seriesId === seriesId)) {
    throw new Error("计划或原任务已变化，请重新打开。");
  }
  const earned = resolvedReward(plan, card.kind, card.reward);
  const record = { ...card, repeat: { ...card.repeat }, settledAt: now, earned,
    outcome: card.event ? "event" : hasFutureRepeat(plan, series, date, card.taskId) ? "repeat" : "pending" };
  plan.settled[key] = record;
  if (earned.mode !== "none") plan.ledger.push({
    id: `earn:${key}`, action: "earn", date: today, at: now, reward: earned, taskTitle: card.title,
  });
  return record;
}

export function finishPlan(state, seriesId, date, outcome, saveSource, extra = {}) {
  const plan = editPlanning(state);
  const record = plan.settled[entryKey(seriesId, date)];
  if (!record) throw new Error("请先确认完成当天计划。");
  if (record.outcome !== "pending") return record;
  if (!needsPlanOutcome(plan, record)) {
    record.outcome = "repeat";
    return record;
  }
  const task = find(state.tasks, record.taskId);
  if (outcome === "finish") {
    if (!task) throw new Error("原任务已移除。当天已获得的奖励仍保留。");
    if (task.status !== completed) saveSource(task, completed, extra.confirmChildren);
  } else if (outcome === "continue" || outcome === "schedule") {
    if (outcome === "schedule") {
      const { nextDate, kind, today } = extra;
      if (!task || task.status === completed) throw new Error("原任务已完成或不存在，无法再安排。");
      if (checkedDate(nextDate) <= (today > date ? today : date)) throw new Error("请选择今天以后的日期。");
      if (!Object.hasOwn(planKinds, kind)) throw new Error("请选择任务类型。");
      ensureAvailable(state, task.id, nextDate);
      plan.series.push({
        id: id(), taskId: task.id, date: nextDate, kind, slot: null, skips: [], overrides: {},
        repeat: { frequency: "never", until: "" },
        reward: kind === "none" ? { ...none } : { mode: "default" },
      });
    }
    if (task && task.status !== completed && task.status !== "进行中") saveSource(task, "进行中");
  } else throw new Error("请选择任务完成情况。");
  record.outcome = outcome;
  return record;
}

export function saveRewardType(state, input) {
  const plan = editPlanning(state);
  const previous = input.id ? find(plan.types, input.id) : null;
  if (input.id && !previous) throw new Error("该奖励类型已不存在。");
  const name = text(input.name, "奖励名称", 40);
  const unit = text(input.unit, "奖励单位", 12);
  if (plan.types.some(type => type.id !== input.id && type.name.toLowerCase() === name.toLowerCase())) {
    throw new Error("已存在同名的奖励类型。");
  }
  const next = { id: previous?.id || id(), name, unit, icon: input.icon || "gift" };
  if (previous) Object.assign(previous, next);
  else plan.types.push(next);
  return next;
}

export function removeRewardType(state, typeId) {
  const plan = editPlanning(state);
  if (!find(plan.types, typeId)) throw new Error("该奖励类型已不存在。");
  const clear = reward => reward.mode === "quantity" && reward.typeId === typeId ? { ...none } : reward;
  plan.types = plan.types.filter(type => type.id !== typeId);
  for (const [kind, reward] of Object.entries(plan.defaults)) plan.defaults[kind] = clear(reward);
  for (const series of plan.series) {
    series.reward = clear(series.reward);
    for (const occurrence of Object.values(series.overrides)) occurrence.reward = clear(occurrence.reward);
  }
}

export function saveDefaultRewards(state, defaults) {
  const plan = editPlanning(state);
  plan.defaults = Object.fromEntries(["large", "medium", "small"].map(kind =>
    [kind, normalizeReward(plan, defaults[kind], false)]));
}

const scaled = amount => Math.round(amount * 1000);
const balanceKey = reward => JSON.stringify([reward.typeId, reward.unit]);
export function rewardBalances(plan, date = null) {
  const numeric = new Map();
  const custom = new Map();
  for (const entry of plan.ledger) {
    if (date && (entry.date !== date || entry.action !== "earn")) continue;
    const reward = entry.reward;
    if (reward.mode === "custom") {
      if (entry.action === "earn") custom.set(entry.id, { ...reward, key: entry.id });
      else custom.delete(entry.earnedId);
    } else if (reward.mode === "quantity") {
      const key = balanceKey(reward);
      const value = numeric.get(key) || { ...reward, key, total: 0 };
      const type = find(plan.types, reward.typeId);
      if (type) { value.name = type.name; value.icon = type.icon; }
      value.total += (entry.action === "earn" ? 1 : -1) * scaled(reward.amount);
      numeric.set(key, value);
    }
  }
  return [...numeric.values()].filter(reward => reward.total > 0)
    .map(({ total, ...reward }) => ({ ...reward, amount: total / 1000 }))
    .concat([...custom.values()]);
}

export function useReward(state, key, value, date, transactionId, now = new Date().toISOString()) {
  const plan = editPlanning(state);
  const duplicate = find(plan.ledger, transactionId);
  if (duplicate?.action === "use") return duplicate;
  const selected = rewardBalances(plan).find(reward => reward.key === key);
  if (!selected) throw new Error("这项奖励已用完或不存在。");
  const { key: _key, ...reward } = selected;
  if (reward.mode === "quantity") {
    reward.amount = rewardAmount(value);
    if (reward.amount > selected.amount) throw new Error("使用数量不能超过可用余额。");
  }
  const entry = { id: transactionId, action: "use", date, at: now, reward };
  if (reward.mode === "custom") entry.earnedId = key;
  plan.ledger.push(entry);
  return entry;
}

export function validatePlanningBackup(plan) {
  const record = value => value && typeof value === "object" && !Array.isArray(value);
  const records = value => Array.isArray(value) && value.every(record);
  const safeReward = value => record(value) && ["none", "custom", "quantity", "default"].includes(value.mode)
    && (value.mode !== "quantity" || typeof value.typeId === "string" && Number.isFinite(value.amount) && value.amount > 0 && value.amount <= 999999999.999);
  const config = value => record(value) && typeof value.taskId === "string" && Object.hasOwn(planKinds, value.kind) && safeReward(value.reward);
  if (!record(plan) || !records(plan.series) || !records(plan.types) || !records(plan.ledger) ||
    !record(plan.defaults) || !record(plan.settled) || !record(plan.daySlots) ||
    !["large", "medium", "small"].every(kind => safeReward(plan.defaults[kind])) ||
    !plan.types.every(type => typeof type.id === "string" && typeof type.name === "string" && typeof type.unit === "string") ||
    !plan.series.every(series => config(series) && typeof series.id === "string" && validDate(series.date) &&
      (!series.repeatAnchor || validDate(series.repeatAnchor)) &&
      record(series.repeat) && Object.hasOwn(repeatOptions, series.repeat.frequency) &&
      (series.repeat.frequency !== "custom" || validInterval(series.repeat.interval) && Object.hasOwn(repeatUnits,series.repeat.unit)) &&
      (!series.repeat.until || validDate(series.repeat.until)) && Array.isArray(series.skips) &&
      series.skips.every(validDate) && record(series.overrides) && Object.values(series.overrides).every(config)) ||
    !Object.values(plan.settled).every(row => config(row) && safeReward(row.earned) && typeof row.seriesId === "string" && validDate(row.date)) ||
    !Object.values(plan.daySlots).every(slots => Array.isArray(slots) && slots.every(slot => Number.isInteger(slot) && slot >= 0 && slot < standardSlots.length)) ||
    !plan.ledger.every(entry => typeof entry.id === "string" && ["earn", "use"].includes(entry.action) &&
      validDate(entry.date) && typeof entry.at === "string" && safeReward(entry.reward) && ["quantity", "custom"].includes(entry.reward.mode))) {
    throw new Error("备份中的每日计划或奖励记录格式无效。");
  }
}
