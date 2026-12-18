import { makeDemoContent } from "./demo-content.js?v=v1.14.4";
import { parseLegacyBoard } from "./legacy-board.js?v=v1.14.4";
import { createRemoteAdapters } from "../domain/remote-adapters.mjs?v=v1.14.4";
import { cloudMode, createCloudWorkspace } from "./cloud-workspace.js?v=v1.14.4";
import { finishPlan, validatePlanningBackup } from "./planner.js?v=v1.14.4";

export const statuses = ["未开始", "进行中", "等待中", "逾期", "已完成"];
export const workloadUnits = ["小时", "天", "周", "月"];
export const assignees = ["本人", "Hermes", "Codex", "Workbuddy", "其他／自定义"];
const done = "已完成";
const storageKey = "personal-workbench:v1";
const copy = (value) => structuredClone(value);
const timestamp = () => new Date().toISOString();
const identifier = () => globalThis.crypto.randomUUID();
export const localDay = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export function strategicThemeGroups({ groups, themes }) {
  return [...groups, { id: "", name: "未分组" }].map(group => ({
    ...group,
    items: themes.filter(theme => theme.status !== done && (theme.groupId || "") === group.id),
  })).filter(group => group.items.length);
}

export function sortTasksByDue(tasks) {
  return [...tasks].sort((a,b) => (a.due || "9999-12-31").localeCompare(b.due || "9999-12-31"));
}

export function openDeadlines({ themes, tasks }, today = localDay()) {
  tasks = withTaskStatuses({tasks}, today).tasks;
  const entries = [
    ...themes.map(item => ({ item, kind: "theme" })),
    ...tasks.map(item => ({ item, kind: item.parentId ? "child" : "root" })),
  ].filter(({ item }) => {
    const { due, status } = item;
    if (status === done || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return false;
    const date = new Date(due);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === due;
  });
  entries.sort((a, b) => a.item.due.localeCompare(b.item.due));
  const byDate = new Map();
  for (const entry of entries) {
    const { due } = entry.item;
    if (!byDate.has(due)) byDate.set(due, []);
    byDate.get(due).push({ ...entry, item: withTaskStatus(entry.item, today) });
  }
  return byDate;
}
function withTaskStatus(task, today) {
  if (task.status === done || task.status === "逾期" || !/^\d{4}-\d{2}-\d{2}$/.test(task.due) || task.due >= today) return task;
  return { ...task, status: "逾期" };
}

function withTaskStatuses(state, today = localDay()) {
  const started = new Set(state.tasks.filter(task => task.status === done).map(task => task.parentId).filter(Boolean));
  return { ...state, tasks: state.tasks.map(task => withTaskStatus(
    task.status === "未开始" && started.has(task.id) ? {...task,status:"进行中"} : task, today)) };
}
const get = (rows, id) => rows.find((row) => row.id === id);
const nameRequired = (value, label) => {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) throw new Error(`请填写${label}`);
  return name;
};

export const blankGuidance = () => ({ summary: "", prompt: "", references: [], version: 0, executedVersion: null });

function makeInitialState() {
  return {
    schemaVersion: 1, revision: 0, session: false,
    account: { displayName: "", email: "", avatar: "" },
    ...makeDemoContent(blankGuidance),
    completions: [], agentClaims: [],
    settings: {
      appearance: "cool", autoBackup: false,
      assistant: { name: "小助手", userName: "", avatar: "cool-female", style: "direct", customPrompt: "" },
      assistantMemory: [],
      model: { provider: "DeepSeek", status: "disconnected", model: "", search: false, thinking: false },
    },
  };
}

function loadState(storage, key) {
  const existing = storage?.getItem(key);
  if (!existing) return makeInitialState();
  try {
    const state = JSON.parse(existing);
    if (state.schemaVersion === 1 && Array.isArray(state.tasks)) return state;
  } catch {
    // A malformed local record can still be retained while the user imports a backup.
  }
  return makeInitialState();
}

function createStore(storage, key) {
  let state = loadState(storage, key);
  const subscribers = new Set();
  function notify() { subscribers.forEach((subscriber) => subscriber(copy(state))); }
  globalThis.addEventListener?.("storage", (event) => {
    if (event.key === key || event.key === null) {
      state = loadState(storage, key);
      notify();
    }
  });
  return {
    get: () => copy(state),
    update(edit) {
      if (storage?.getItem(key)) state = loadState(storage, key);
      const draft = copy(state);
      const result = edit(draft);
      draft.revision = state.revision + 1;
      storage?.setItem(key, JSON.stringify(draft));
      state = draft;
      if (draft.settings.autoBackup && storage) {
        try {
          const day = localDay();
          if (!storage.getItem(key + ":backup:" + day)) {
            storage.setItem(key + ":backup:" + day, JSON.stringify(exportData(draft)));
          }
        } catch {
          // The authoritative local state has already been committed.
        }
      }
      notify();
      return copy(result);
    },
    subscribe(listener) {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
  };
}

function themeName(state, id) { return get(state.themes, id)?.name || "未归类项目"; }
function recordCompletion(state, item, kind) {
  state.completions ||= [];
  state.completions.push({
    id: identifier(), itemId: item.id, kind, title: item.title || item.name,
    at: item.completedAt, themeName: kind === "theme" ? item.name : themeName(state, item.themeId),
    parentId: item.parentId || null,
  });
}
function revokeCompletion(state, id) {
  const latest = state.completions?.findLast((entry) => entry.itemId === id && !entry.revokedAt);
  if (latest) latest.revokedAt = timestamp();
}

function synchronizeParent(state, id) {
  const parent = get(state.tasks, id);
  if (!parent) return;
  const children = state.tasks.filter((task) => task.parentId === id);
  const allDone = children.length > 0 && children.every((task) => task.status === done);
  if (allDone && parent.status !== done) {
    parent.status = done;
    parent.completedAt = timestamp();
    parent.autoCompleted = true;
    recordCompletion(state, parent, "task1");
  } else if (!allDone && parent.status === done && (children.length > 0 || parent.autoCompleted)) {
    revokeCompletion(state, parent.id);
    parent.status = "进行中";
    parent.completedAt = null;
    parent.autoCompleted = false;
  } else if (parent.status === "未开始" && children.some(task => task.status === done)) {
    parent.status = "进行中";
  }
}

function removeTask(state, id) {
  const removed = get(state.tasks, id);
  state.tasks = state.tasks.filter((item) => item.id !== id);
  for (const task of state.tasks) {
    if (task.parentId === id) task.parentId = null;
    if (task.prerequisites?.includes(id)) task.prerequisites = task.prerequisites.filter(key => key !== id);
  }
  revokeCompletion(state, id);
  if (removed?.parentId) synchronizeParent(state, removed.parentId);
}

function summarize(text) {
  return text.trim().split(/[。！？\n]/)[0].slice(0, 42);
}

function normalizeGuidance(previous, input) {
  const source = input || {};
  const prior = previous || blankGuidance();
  const prompt = String(source.prompt || "").trim();
  const summary = String(source.summary || "").trim() || summarize(prompt);
  const referenceContent = (refs) => (refs || []).map((ref) => ({ name: String(ref.name || ""), url: String(ref.url || "") }));
  const references = referenceContent(source.references);
  const sanitized = { summary, prompt, references };
  const changed = JSON.stringify(sanitized) !== JSON.stringify({
    summary: prior.summary || "", prompt: prior.prompt || "", references: referenceContent(prior.references),
  });
  return {
    ...sanitized, version: (prior.version || 0) + Number(changed),
    executedVersion: prior.executedVersion ?? null,
  };
}

function mergeUpdates(previous = [], incoming = []) {
  const byId = new Map(previous.map((entry) => [entry.id, entry]));
  for (const entry of incoming) if (!byId.has(entry.id)) byId.set(entry.id, entry);
  return [...byId.values()];
}

function validateTask(state, task, previous) {
  if (!statuses.includes(task.status)) throw new Error("任务状态无效");
  if (task.themeId && !get(state.themes, task.themeId)) throw new Error("请选择有效的主题");
  const parent = get(state.tasks, task.parentId);
  if (task.parentId && (!parent || parent.id === task.id || parent.parentId || parent.themeId !== task.themeId)) {
    throw new Error("上级必须是该主题下的一级任务");
  }
  const children = state.tasks.filter((item) => item.parentId === task.id);
  if (children.length && task.parentId) throw new Error("有下级任务时不能改为二级任务");
  if (previous && task.themeId !== previous.themeId && children.length) {
    children.forEach((item) => { item.themeId = task.themeId; });
  }
  const dependencies = new Map(state.tasks.map((item) => [item.id, item.prerequisites || []]));
  const pending = [...task.prerequisites];
  const visited = new Set();
  while (pending.length) {
    const id = pending.pop();
    if (id === task.id) throw new Error("前置任务不能形成循环");
    if (!dependencies.has(id)) throw new Error("前置任务不存在");
    if (!visited.has(id)) pending.push(...dependencies.get(id));
    visited.add(id);
  }
}

function validateWorkload(workload) {
  if (workload != null && (typeof workload !== "object" || Array.isArray(workload)
    || Object.keys(workload).length !== 2 || !Number.isFinite(workload.amount) || workload.amount <= 0
    || !workloadUnits.includes(workload.unit))) {
    throw new Error("预计工作量需填写大于 0 的数字，并选择小时、天、周或月。");
  }
}

function saveTask(store, input, { confirm = false } = {}) {
  validateWorkload(input.workload);
  const snapshot = store.get();
  const existing = get(snapshot.tasks, input.id);
  const sourceIdeaId = !input.id ? input.ideaId : null;
  if (sourceIdeaId) {
    const converted = snapshot.tasks.find(task => task.ideaId === sourceIdeaId);
    if (converted && !get(snapshot.ideas, sourceIdeaId)) return { ok: true, item: converted, alreadyExists: true };
    if (converted) throw new Error("这条灵感已关联到现有任务，请查看已转换的任务。");
  }
  const affected = snapshot.tasks.filter((t) => t.parentId && t.parentId === input.id && t.status !== done);
  if (input.status === done && existing?.status !== done && !confirm) return { ok: false, code: "CONFIRM_REQUIRED", affected };
  return store.update((state) => {
    const previous = get(state.tasks, input.id);
    const today = localDay();
    // An automatically displayed status should not overwrite the underlying progress on save.
    const status = input.status === "逾期" && previous && withTaskStatus(previous, today) !== previous
      ? previous.status : input.status || "未开始";
    const source = sourceIdeaId && get(state.ideas, sourceIdeaId);
    if (sourceIdeaId && !source) throw new Error("原灵感已不存在，无法转换。");
    const task = {
      ...previous, ...input,
      id: input.id || identifier(), title: nameRequired(input.title ?? source?.title, "任务名称"),
      parentId: input.parentId || null, themeId: input.themeId || null, description: input.description ?? source?.body ?? "",
      status, due: input.due || "", workload: input.workload === undefined ? previous?.workload ?? null : input.workload,
      assignee: input.assignee || "本人",
      priority: Boolean(input.priority), prerequisites: [...new Set(input.prerequisites || [])],
      updates: mergeUpdates(previous?.updates, input.updates),
      guidance: normalizeGuidance(previous?.guidance, input.guidance || previous?.guidance),
      completedAt: previous?.completedAt || null,
    };
    validateTask(state, task, previous);
    if (task.status === "未开始" && state.tasks.some(child => child.parentId === task.id && child.status === done)) {
      task.status = "进行中";
    }
    if (task.status === done && previous?.status !== done) {
      state.tasks.filter((item) => item.parentId === task.id && item.status !== done)
        .forEach((item) => { item.parentId = null; });
      task.completedAt = timestamp();
      task.autoCompleted = false;
      recordCompletion(state, task, task.parentId ? "task2" : "task1");
    } else if (task.status !== done && previous?.status === done) {
      task.completedAt = null;
      task.autoCompleted = false;
      revokeCompletion(state, task.id);
      const parent = get(state.tasks, task.parentId);
      if (parent?.status === done) {
        revokeCompletion(state, parent.id);
        parent.status = "进行中";
        parent.completedAt = null;
        parent.autoCompleted = false;
      }
    }
    const index = state.tasks.findIndex((item) => item.id === task.id);
    if (index === -1) state.tasks.push(task);
    else state.tasks[index] = task;
    if (task.parentId) synchronizeParent(state, task.parentId);
    if (previous?.parentId && previous.parentId !== task.parentId) synchronizeParent(state, previous.parentId);
    if (source) state.ideas = state.ideas.filter(idea => idea.id !== sourceIdeaId);
    return { ok: true, item: withTaskStatus(task, today) };
  });
}

function saveTheme(store, input, { confirm = false } = {}) {
  const snapshot = store.get();
  if (input.status === done && get(snapshot.themes, input.id)?.status !== done && !confirm) {
    return { ok: false, code: "CONFIRM_REQUIRED",
      affected: snapshot.tasks.filter((item) => item.themeId === input.id && item.status !== done) };
  }
  return store.update((state) => {
    const previous = get(state.themes, input.id);
    const theme = { ...previous, ...input, id: input.id || identifier(),
      name: nameRequired(input.name, "主题名称"), groupId: input.groupId || null, status: input.status || "进行中" };
    if (theme.groupId && !get(state.groups, theme.groupId)) throw new Error("请选择有效的分组");
    if (theme.status === done && previous?.status !== done) {
      const tasks = state.tasks.filter((item) => item.themeId === theme.id);
      const roots = new Set(tasks.filter((item) => !item.parentId && item.status !== done).map((item) => item.id));
      for (const task of tasks) {
        if (roots.has(task.id) || roots.has(task.parentId)) task.themeId = null;
        else if (task.status !== done) { task.themeId = null; task.parentId = null; }
      }
      theme.completedAt = timestamp();
      recordCompletion(state, theme, "theme");
    } else if (theme.status !== done && previous?.status === done) {
      theme.completedAt = null;
      revokeCompletion(state, theme.id);
    }
    const index = state.themes.findIndex((item) => item.id === theme.id);
    if (index === -1) state.themes.push(theme);
    else state.themes[index] = theme;
    return { ok: true, item: theme };
  });
}

export const dailyFocusGuidance = "到点未打开工作台时，下次登录或恢复会话后只补最近一次。优先考虑逾期和临期，其次是重点、前置和基础性任务，再考虑需要提前启动的事项。最多推荐 5 项，并简明说明理由和本人、AI Agent 或外部资源可以怎样推进。";

export function dailyFocusSlot(now=Date.now(), minutes=7*60) {
  if(minutes===null)return null;
  return new Date(now + (8*60-minutes)*60000).toISOString().slice(0,10);
}

export function dailyFocusCandidates(state, day=dailyFocusSlot()) {
  const tasks = new Map(state.tasks.map((task) => [task.id, task]));
  const active=state.tasks.filter(task=>task.status!==done);
  const dayStart=Date.parse(day);
  const daysToDue=task=>{
    const due=Date.parse(task.due);
    return Number.isFinite(due)?(due-dayStart)/86400000:task.status==="逾期"?-1:Infinity;
  };
  const compareUrgency=(a,b)=>Number(Boolean(b.priority))-Number(Boolean(a.priority))
    || (a.due||"9999").localeCompare(b.due||"9999");
  const selected=new Map();
  function consider(task, origin, visiting = new Set()) {
    if (visiting.has(task.id)) return;
    const blocked = (task.prerequisites || []).map((id) => tasks.get(id)).filter((item) => item && item.status !== done);
    if (blocked.length) {
      const next = new Set(visiting).add(task.id);
      blocked.forEach(item=>consider(item,origin,next));
      return;
    }
    const entry=selected.get(task.id)||{task,unblocks:new Map()};
    if(origin!==task)entry.unblocks.set(origin.id,origin);
    selected.set(task.id,entry);
  }
  active.forEach(task=>consider(task,task));
  const ranked=[...selected.values()].map(({task,unblocks})=>{
    const dependent=[...unblocks.values()].sort(compareUrgency);
    const due=Math.min(daysToDue(task),...dependent.map(daysToDue));
    const urgency=due<=0?0:due<=3?1:due<=7?2:due<=30?3:4;
    const priority=Number(Boolean(task.priority));
    const context=[task.title,task.description,task.guidance?.summary].join(" ");
    const foundational=/基础|底座|前置|搭建|初始化|foundation/i.test(context);
    const lead=/提前|周期|排期|等候|等待|审批|审核|预约|排队|采购|lead.?time/i.test(context)||task.status==="等待中";
    const reasons=[];
    if(due<0)reasons.push(task.due&&daysToDue(task)<0?"已逾期":"关联任务已逾期");
    else if(due<=7)reasons.push(due===0?"今天到期或需先解锁今天到期的任务":`${due} 天内有截止期限`);
    if(priority)reasons.push("重点任务");
    if(dependent.length)reasons.push(`可解锁 ${dependent.length} 项后续任务`);
    if(foundational)reasons.push("基础性工作");
    if(lead)reasons.push("可能需要提前排期或等待反馈");
    return {task,urgency,due,priority,foundation:Number(foundational),lead:Number(lead),dependencies:dependent.length,
      reason:reasons.join("、")||"当前可直接推进"};
  });
  return ranked.sort((a,b)=>a.urgency-b.urgency||(a.urgency<4?a.due-b.due:0)||b.priority-a.priority||
    b.dependencies-a.dependencies||b.foundation-a.foundation||b.lead-a.lead||a.task.id.localeCompare(b.task.id)).slice(0,5);
}

function todayFocus(state) {
  const active=new Map(state.tasks.filter(task=>task.status!==done).map(task=>[task.id,task]));
  return (state.settings.todayFocusIds || []).map(id=>active.get(id)).filter(Boolean);
}

export function applyTodayFocus(state, taskIds) {
  if (!Array.isArray(taskIds) || taskIds.some(id => typeof id !== "string" || !id.trim())) {
    throw new Error("请提供按展示顺序排列的任务 ID 列表。");
  }
  if (new Set(taskIds).size !== taskIds.length) throw new Error("今日重点不能包含重复任务。");
  const active=new Set(state.tasks.filter(task=>task.status!==done).map(task=>task.id));
  if (taskIds.some(id=>!active.has(id))) throw new Error("今日重点只能包含当前账号内仍未完成的任务。");
  const saved=state.settings.todayFocusIds;
  if (saved?.length===taskIds.length&&saved.every((id,index)=>id===taskIds[index])) return false;
  state.settings.todayFocusIds=[...taskIds];
  return true;
}

export function applyDailyFocus(state, result) {
  const history=state.settings.dailyFocus||[];
  if(history.at(-1)?.slot>=result.slot)return false;
  const active=new Set(state.tasks.filter(task=>task.status!==done).map(task=>task.id));
  applyTodayFocus(state,result.ids.filter(id=>active.has(id)));
  state.settings.dailyFocus=[...history,result];
  return true;
}

function exportData(state) {
  return {
    schemaVersion: 1, exportedAt: timestamp(), groups: state.groups, themes: state.themes,
    tasks: state.tasks, ideas: state.ideas, completions: state.completions || [],
    ...(state.settings.planning ? { planning: state.settings.planning } : {}),
  };
}

function validateBackup(data) {
  if (!data || data.schemaVersion !== 1) throw new Error("备份格式或版本不正确");
  for (const key of ["groups", "themes", "tasks", "ideas", "completions"]) {
    if (!Array.isArray(data[key])) throw new Error(`备份缺少 ${key}`);
    if (new Set(data[key].map((item) => item?.id)).size !== data[key].length
      || data[key].some((item) => typeof item?.id !== "string" || !item.id)) throw new Error("备份中有无效或重复的记录");
  }
  data.groups.forEach((entry) => nameRequired(entry.name, "分组名称"));
  data.themes.forEach((entry) => {
    nameRequired(entry.name, "主题名称");
    if (entry.groupId && !get(data.groups, entry.groupId)) throw new Error("主题的分组不存在");
  });
  data.tasks.forEach((entry) => {
    nameRequired(entry.title, "任务名称");
    validateWorkload(entry.workload);
    if (entry.prerequisites != null && !Array.isArray(entry.prerequisites)) throw new Error("前置任务格式无效");
    validateTask(data, { ...entry, prerequisites: entry.prerequisites || [] }, null);
  });
  if (Object.hasOwn(data, "planning")) validatePlanningBackup(data.planning);
  return data;
}

export function createApi({ storage = globalThis.localStorage, key = storageKey, store = createStore(storage, key) } = {}) {
  const snapshot = () => withTaskStatuses(store.get());
  return {
    assistantBatchSnapshot: () => store.get(),
    commitAssistantBatch(expected, draft) {
      const edit = current => {
        if (!current.session || current.account.email !== expected.account.email || current.revision !== expected.revision) {
          throw new Error("工作台已变化，请重新查询并确认。整批未修改。");
        }
        for (const key of ["groups", "themes", "tasks", "ideas", "completions"]) current[key] = draft[key];
      };
      return store.commitBatch ? store.commitBatch(edit) : store.update(edit);
    },
    store: {
      ...store,
      get: snapshot,
      subscribe: (listener) => store.subscribe((state) => listener(withTaskStatuses(state))),
    },
    createRemoteAdapters,
    tasks: {
      save: (task, options) => saveTask(store, task, options),
      remove: (id) => store.update((state) => removeTask(state, id)),
      convertToIdea(id, { title, description }) {
        return store.update((state) => {
          if (!get(state.tasks, id)) throw new Error("找不到要归入灵感池的任务。");
          const idea = { id: identifier(), title: nameRequired(title, "任务名称"), body: description ?? "" };
          state.ideas.unshift(idea);
          removeTask(state, id);
          return idea;
        });
      },
      today: () => todayFocus(snapshot()),
    },
    finishPlannedTask(seriesId, date, outcome, extras) {
      return store.update(state => finishPlan(state, seriesId, date, outcome, (task, status, confirm) => {
        const draftStore = { get: () => state, update: edit => edit(state) };
        // Choosing finish already confirms this task. Only promoting unfinished children needs separate consent.
        const pendingChildren = state.tasks.some(child => child.parentId === task.id && child.status !== done);
        const result = saveTask(draftStore, { ...task, status }, { confirm: !pendingChildren || confirm === true });
        if (!result.ok) throw new Error("原任务还有未完成的二级任务，请确认后再完成。");
      }, extras));
    },
    themes: {
      save: (theme, options) => saveTheme(store, theme, options),
      remove(id) {
        return store.update((state) => {
          state.themes = state.themes.filter((item) => item.id !== id);
          state.tasks.filter((task) => task.themeId === id).forEach((task) => { task.themeId = null; });
          revokeCompletion(state, id);
        });
      },
    },
    backup: {
      export: () => JSON.stringify(exportData(store.get()), null, 2),
      import(json) {
        const data = validateBackup(typeof json === "string" ? JSON.parse(json) : copy(json));
        return store.update((state) => {
          for (const key of ["groups", "themes", "tasks", "ideas", "completions"]) state[key] = data[key];
          state.agentClaims = [];
          if (data.planning) state.settings.planning = data.planning;
          else delete state.settings.planning;
          return { tasks: state.tasks.length, ideas: state.ideas.length };
        });
      },
      importLegacyHtml(html) { return this.import(parseLegacyBoard(html)); },
    },
  };
}

export const cloudWorkspace = cloudMode ? createCloudWorkspace(makeInitialState()) : null;
export const api = createApi({ store: cloudWorkspace?.store });
