import { updateAssistantMemory } from "./assistant-memory.js?v=v1.13.3";
import { reminderTime } from "./task-reminders.js?v=v1.13.3";
import { applyTodayFocus, createApi, localDay } from "./domain.js?v=v1.13.3";
import { runPlanningTool } from "./planning-tools.js?v=v1.13.3";

const fields = {
  tasks: ["title", "description", "themeId", "parentId", "status", "due", "workload", "remindAt", "assignee", "priority", "prerequisites", "progress", "guidance", "guidanceSummary", "guidancePrompt", "sourceIdeaId"],
  themes: ["name", "groupId", "status", "priority", "due"],
  groups: ["name"],
  ideas: ["title", "body"],
};

const entities = Object.keys(fields);
const queryFields = {
  tasks: ["id", "title", "description", "themeId", "parentId", "status", "due", "workload", "remindAt", "assignee", "priority", "completedAt", "prerequisites", "guidance", "guidanceSummary", "guidancePrompt", "progress"],
  themes: ["id", ...fields.themes, "completedAt"],
  groups: ["id", "name"],
  ideas: ["id", "title", "body"],
  completions: ["id", "itemId", "kind", "title", "at", "themeName", "parentId", "revokedAt"],
};
const relations = { themeId: "themes", parentId: "tasks", groupId: "groups" };
const readKeys = ["entity", "id", "query", "nameOnly", "themeId", "parentId", "where", "orderBy", "select", "offset", "limit"];
const comparison = {
  eq: (a, b) => a === b, neq: (a, b) => a !== b,
  lt: (a, b) => a != null && a < b, lte: (a, b) => a != null && a <= b,
  gt: (a, b) => a != null && a > b, gte: (a, b) => a != null && a >= b,
  contains: (a, b) => typeof a === "string" ? a.toLowerCase().includes(b.toLowerCase()) : Array.isArray(a) && a.includes(b),
  in: (a, b) => b.includes(a),
};
const scalar = value => value === null || ["string", "number", "boolean"].includes(typeof value);
const queryValue = (item, key) => {
  if (key === "guidanceSummary") return item.guidance?.summary ?? null;
  if (key === "guidancePrompt") return item.guidance?.prompt ?? null;
  if (key === "progress") return item.updates?.map(update => update.body).join("\n") ?? null;
  if (key === "priority") return Boolean(item.priority);
  return item[key] === "" ? null : item[key] ?? null;
};

export const hasWorkspaceControl = text =>
  /WORKBENCH_ACTION|<\/?result\b|<[^<>\n]*\bDSML\b|"(?:requested_operations|tool_call_id)"\s*:|"(?:name|tool)"\s*:\s*"(?:read_workspace|change_workspace|assistant_memory|manage_outlook_calendar|set_today|read_planning|change_planning|change_rewards)"\s*[,}]/i.test(text);

const exists = (values, id) => values.some(item => item.id === id);
const label = item => item.title || item.name || "";
const summary = item => Object.fromEntries(Object.entries(item).filter(([key]) =>
  ["id", "title", "name", "status", "themeId", "groupId", "parentId", "due", "workload", "remindAt", "assignee", "priority", "at", "kind"].includes(key)));

const normalizedName = value => value.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]/gu, "");

function similarName(left, right) {
  const length = Math.max(left.length, right.length);
  if (Math.abs(left.length - right.length) > Math.floor(length / 5)) return false;
  let distances = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 0; i < left.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < right.length; j++) {
      next.push(Math.min(next[j] + 1, distances[j + 1] + 1, distances[j] + Number(left[i] !== right[j])));
    }
    distances = next;
  }
  return distances[right.length] <= Math.floor(length / 5);
}

function read(state, args) {
  const { entity, query, id, offset = 0, limit, themeId, parentId, nameOnly, where = [], orderBy = [], select } = args;
  for (const key of Object.keys(args)) if (!readKeys.includes(key)) throw new Error(`不支持查询参数 ${key}。`);
  if ((id !== undefined && (typeof id !== "string" || !id.trim())) || (query !== undefined && typeof query !== "string")
    || (nameOnly !== undefined && typeof nameOnly !== "boolean")) throw new Error("查询 ID、关键词或精确名称的参数格式无效。");
  const columns = queryFields[entity];
  const checkField = field => { if (!columns.includes(field)) throw new Error(`不支持查询字段 ${field}。`); };
  if (!Number.isSafeInteger(offset) || offset < 0 || (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > 50))) {
    throw new Error("分页范围无效。每页可返回 1 至 50 条。");
  }
  if ([where, orderBy].some(value => !Array.isArray(value)) || (select !== undefined && !Array.isArray(select))) {
    throw new Error("筛选、排序和选择字段都必须使用列表。");
  }
  select?.forEach(checkField);
  const filters = [...where];
  for (const [field, value] of Object.entries({ themeId, parentId })) {
    if (value !== undefined) filters.push({ field, op: "eq", value });
  }
  for (const condition of filters) {
    const { field, op, value } = condition || {};
    checkField(field);
    if (field === "workload" && (value !== null || !["eq", "neq"].includes(op))) throw new Error("预计工作量只能筛选是否为空。");
    if (field === "guidance") throw new Error("请选择指导标题或正文作为筛选字段。");
    if (!Object.hasOwn(comparison, op) || (op === "in" ? !Array.isArray(value) || !value.every(scalar)
      : op === "contains" ? typeof value !== "string" : !scalar(value))
      || (["lt", "lte", "gt", "gte"].includes(op) && typeof value !== "string" && typeof value !== "number")) {
      throw new Error(`字段 ${field} 的筛选条件无效。`);
    }
    if (entity !== "completions" && relations[field] && Array.isArray(state[relations[field]]) && ["eq", "in"].includes(op)) {
      const ids = op === "in" ? value : [value];
      if (ids.some(key => key !== null && (typeof key !== "string" || !exists(state[relations[field]], key)))) {
        throw new Error(`找不到 ${field} 指向的记录，请先按名称查询确认。`);
      }
    }
  }
  for (const rule of orderBy) {
    checkField(rule?.field);
    if (rule.field === "workload") throw new Error("预计工作量不支持直接排序。");
    if (rule.field === "guidance") throw new Error("请选择指导标题或正文作为排序字段。");
    if (!["asc", "desc"].includes(rule.direction)) throw new Error("排序方向必须是 asc 或 desc。");
  }
  const records = (state[entity] || []).filter(item => filters.every(({ field, op, value }) => comparison[op](queryValue(item, field), value)));
  const project = item => select ? Object.fromEntries([...new Set(["id", ...select])].map(key => [key, queryValue(item, key)]))
    : { ...summary(item), ...(entity === "tasks" && { workload: item.workload ?? null }) };
  if (id) {
    const item = records.find(entry => entry.id === id);
    if (!item) throw new Error("找不到该记录。");
    if (select) return project(item);
    return { ...project(item), description: item.description?.slice(0, 1000), body: item.body?.slice(0, 1000),
      prerequisites: item.prerequisites, updates: item.updates?.slice(-5).map(({ at, body }) => ({ at, body: body?.slice(0, 200) })),
      guidance: item.guidance ? { summary: item.guidance.summary?.slice(0, 250), prompt: item.guidance.prompt?.slice(0, 1500) } : undefined };
  }
  const keyword = typeof query === "string" ? query.trim().toLowerCase() : "";
  const target = nameOnly ? normalizedName(keyword) : "";
  let matches;
  if (target) {
    matches = records.filter(item => normalizedName(label(item)) === target);
    if (!matches.length) matches = records.filter(item => similarName(target, normalizedName(label(item))));
  } else {
    matches = records.filter(item => !keyword || [label(item), item.body, item.description].some(value => value?.toLowerCase().includes(keyword)));
  }
  if (orderBy.length) matches.sort((left, right) => {
    for (const { field, direction } of orderBy) {
      const a = queryValue(left, field), b = queryValue(right, field);
      if (a === b) continue;
      if (a == null || b == null) return a == null ? 1 : -1;
      const difference = typeof a === "string" && typeof b === "string" ? a.localeCompare(b, "zh-CN") : Number(a > b) - Number(a < b);
      if (difference) return direction === "asc" ? difference : -difference;
    }
    return left.id.localeCompare(right.id);
  });
  const size = limit ?? (entity === "tasks" && themeId ? 24 : 12);
  const nextOffset = offset + size < matches.length ? offset + size : null;
  return { total: matches.length, offset, nextOffset, complete: offset === 0 && nextOffset === null,
    applied: { where: filters, query: query ?? null, nameOnly: Boolean(nameOnly), orderBy },
    records: matches.slice(offset, offset + size).map(project) };
}

function guidancePatch(value, previous) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some(key => !["summary", "prompt", "references"].includes(key))
    || ["summary", "prompt"].some(key => Object.hasOwn(value, key) && typeof value[key] !== "string")) {
    throw new Error("下一步指导支持修改 summary（标题）、prompt（正文）和 references（参考资料）。");
  }
  if (Object.hasOwn(value, "references")) {
    const retainedFiles = new Set((previous?.references || []).map(ref => ref.url));
    if (!Array.isArray(value.references) || value.references.some(ref => {
      if (!ref || typeof ref.name !== "string" || typeof ref.url !== "string"
        || Object.keys(ref).some(key => !["name", "url"].includes(key))) return true;
      if (!ref.url) return !ref.name.trim();
      if (retainedFiles.has(ref.url)) return false;
      try { return !["https:", "http:"].includes(new URL(ref.url).protocol); }
      catch { return true; }
    })) throw new Error("参考资料须提供名称和有效的网页链接，可保留已有附件。");
  }
  return value;
}

function validatedFields(state, entity, input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("请提供要保存的字段。");
  for (const [key, value] of Object.entries(input)) {
    if (!fields[entity].includes(key)) throw new Error("该字段不支持助手修改。");
    if (key === "workload") continue; // Task saves validate the amount and unit together.
    if (key === "guidance") continue; // The patch is validated against the previous guidance below.
    const valid = key === "priority" ? typeof value === "boolean"
      : key === "prerequisites" ? Array.isArray(value) && value.every(id => typeof id === "string")
      : (key.endsWith("Id") && value === null) || (typeof value === "string" && value.length <= 4000);
    if (!valid) throw new Error("字段值格式无效。");
  }
  if (input.groupId && !exists(state.groups, input.groupId)) throw new Error("分组不存在。");
  if (input.due && !/^\d{4}-\d{2}-\d{2}$/.test(input.due)) throw new Error("日期应为 YYYY-MM-DD。");
  if (entity === "themes" && input.status && !["进行中", "已完成"].includes(input.status)) throw new Error("主题状态无效。");
  return input;
}

export async function runWorkspaceTool(api, name, args, requestConfirmation, context = {}) {
  const state = api.store.get();
  if (!state.session) throw new Error("请先登录。");
  if (name === "today") return api.tasks.today().map(({id, title, status, due}) => ({id, title, status, due}));
  if (name === "set_today" || ["read_planning", "change_planning", "change_rewards"].includes(name)) {
    const operation = () => name === "set_today"
      ? api.store.update(draft => ({ ok: true, updated: applyTodayFocus(draft, args.taskIds), taskIds: args.taskIds }))
      : runPlanningTool(api, name, args, context.today ?? localDay());
    if (name === "read_planning") return operation();
    return requestConfirmation(name === "set_today" ? "更新今日重点？" : "确认修改每日计划或奖励？", () => {
      if (api.store.get().account.email !== state.account.email) throw new Error("当前账号已变化。");
      return operation();
    });
  }
  if (name === "assistant_memory") {
    const change = args || {};
    if (change.action === "used") return updateAssistantMemory(api, change);
    if (!["remember", "forget"].includes(change.action)) throw new Error("记忆操作无效。");
    const description = change.action === "remember"
      ? `保存到长期记忆？\n${change.topic}：${change.preference}`
      : `从长期记忆删除「${change.topic}」？`;
    return requestConfirmation(description, () => {
      if (api.store.get().account.email !== state.account.email) throw new Error("当前账号已变化。");
      updateAssistantMemory(api, change);
      return change.action === "remember" ? "已保存到长期记忆。" : "已移除长期记忆。";
    });
  }
  const { entity, action } = args || {};
  if (name === "read_workspace" && [...entities, "completions"].includes(entity)) return read(state, args);
  if (name === "change_workspace" && action === "batch") return batch(api, api.assistantBatchSnapshot(), args.operations, requestConfirmation, context);
  if (name === "change_workspace" && action === "copy") return change(api, state, name, copyTask(state, args), requestConfirmation, context);
  return change(api, state, name, args, requestConfirmation, context);
}

function change(api, state, name, args, requestConfirmation, { author, authorizeChange }) {
  const { entity, action, id } = args || {};
  if (name !== "change_workspace" || !entities.includes(entity) || !["create", "update", "delete", "convert_to_idea"].includes(action)) {
    throw new Error("不支持该工作台操作。");
  }
  authorizeChange?.(state,args);
  const previous = state[entity].find(item => item.id === id);
  if (action !== "create" && !previous) throw new Error("找不到要修改的记录，请先查询。");
  if (action === "convert_to_idea") {
    if (entity !== "tasks") throw new Error("只能把任务归入灵感池。");
    const children = state.tasks.filter(task => task.parentId === id && task.status !== "已完成");
    const note = children.length ? " 未完成的二级任务将升为一级任务。" : "";
    return requestConfirmation(`将「${previous.title}」归入灵感池并移除原任务？${note}`, () => {
      const current = api.store.get().tasks.find(task => task.id === id);
      if (!current) throw new Error("原任务已不存在。");
      const idea = api.tasks.convertToIdea(id, current);
      return `已归入灵感池「${idea.title}」。`;
    });
  }
  if (action === "delete") {
    return requestConfirmation(`删除「${label(previous)}」？`, () => {
      if (!exists(api.store.get()[entity], id)) throw new Error("该记录已不存在。");
      if (api[entity]?.remove) api[entity].remove(id);
      else api.store.update(data => {
        data[entity] = data[entity].filter(item => item.id !== id);
        if (entity === "groups") for (const theme of data.themes) if (theme.groupId === id) theme.groupId = null;
      });
      return "已删除。";
    });
  }
  const { progress, guidance, guidanceSummary, guidancePrompt, sourceIdeaId, ...patch } = validatedFields(state, entity, args.fields);
  const item = { ...(action === "update" ? previous : {}), ...patch };
  if (sourceIdeaId) {
    if (entity !== "tasks" || action !== "create") throw new Error("原灵感只能用于创建任务。");
    item.ideaId = sourceIdeaId;
  }
  if (patch.remindAt !== undefined) {
    if (patch.remindAt && !/(?:Z|[+-]\d{2}:\d{2})$/i.test(patch.remindAt)) throw new Error("请先确认带时区的完整提醒时间。");
    item.remindAt = reminderTime(patch.remindAt);
  }
  if (progress?.trim()) item.updates = [{ id: crypto.randomUUID(), at: new Date().toISOString(), author: author || "小助手", body: progress.trim() }];
  if (guidance !== undefined || guidanceSummary !== undefined || guidancePrompt !== undefined) {
    item.guidance = { ...previous?.guidance, ...(guidanceSummary !== undefined && { summary: guidanceSummary }),
      ...(guidancePrompt !== undefined && { prompt: guidancePrompt }),
      ...(guidance !== undefined && guidancePatch(guidance, previous?.guidance)) };
  }
  if (api[entity]?.save) {
    const result = api[entity].save(item);
    if (result.code === "CONFIRM_REQUIRED") {
      const children = result.affected.map(label).join("、");
      return requestConfirmation(`完成「${label(item)}」？${children ? "以下未完成任务将重新归属：" + children : ""}`, () => {
        if (item.id && !exists(api.store.get()[entity], item.id)) throw new Error("该记录已不存在。");
        const confirmed = api[entity].save(item, { confirm: true });
        if (!confirmed.ok) throw new Error("保存失败。");
        return "已标记完成。";
      });
    }
    if (!result.ok) throw new Error(result.message || "保存失败。");
    return { ok: true, record: summary(result.item), ...(result.alreadyExists && { alreadyExists: true }) };
  }
  const titleField = entity === "groups" ? "name" : "title";
  item[titleField] = item[titleField]?.trim() || (entity === "ideas" ? item.body?.trim().slice(0, 32) : "");
  if (!item[titleField]) throw new Error("请填写名称。");
  if (action === "create") item.id = crypto.randomUUID();
  api.store.update(data => {
    if (action === "create") data[entity].push(item);
    else Object.assign(data[entity].find(entry => entry.id === id), item);
  });
  return { ok: true, record: summary(item) };
}

function copyTask(state, { entity, id, fields: overrides }) {
  if (entity !== "tasks") throw new Error("复制操作只支持任务。");
  const source = state.tasks.find(task => task.id === id);
  if (!source) throw new Error("找不到源任务，请先查询。");
  const fields = Object.fromEntries(["title", "description", "themeId", "parentId", "due", "workload", "assignee", "priority"]
    .filter(field => source[field] !== undefined).map(field => [field, source[field]]));
  if (source.guidance?.summary) fields.guidanceSummary = source.guidance.summary;
  if (source.guidance?.prompt) fields.guidancePrompt = source.guidance.prompt;
  if (overrides?.parentId && overrides.themeId === undefined) {
    fields.themeId = state.tasks.find(task => task.id === overrides.parentId)?.themeId ?? null;
  }
  return { entity, action: "create", fields: { ...fields, ...overrides } };
}

function batch(api, snapshot, operations, requestConfirmation, context) {
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 50) {
    throw new Error("每批必须包含 1 至 50 个操作。");
  }
  const draft = structuredClone(snapshot);
  const draftApi = createApi({ storage: null, store: { get: () => structuredClone(draft), update: edit => edit(draft) } });
  const descriptions = [];
  const references = new Map();
  const resolve = value => {
    if (typeof value !== "string" || !value.startsWith("@")) return value;
    if (!references.has(value.slice(1))) throw new Error(`找不到前面操作的引用 ${value}。`);
    return references.get(value.slice(1));
  };
  let confirm = false;
  const results = operations.map((operation, index) => {
    try {
      const before = draftApi.store.get();
      if (!operation || !entities.includes(operation.entity)) throw new Error("不支持该记录类型。");
      const { ref } = operation;
      if (ref !== undefined && (!["create", "copy"].includes(operation.action) || !/^[a-zA-Z][\w-]{0,31}$/.test(ref) || references.has(ref))) {
        throw new Error("新增或复制的引用名须唯一，并以英文字母开头。");
      }
      const resolved = { ...operation, id: resolve(operation.id) };
      if (resolved.fields && typeof resolved.fields === "object" && !Array.isArray(resolved.fields)) {
        resolved.fields = Object.fromEntries(Object.entries(resolved.fields).map(([key, value]) => [
          key, key.endsWith("Id") ? resolve(value) : key === "prerequisites" && Array.isArray(value) ? value.map(resolve) : value,
        ]));
      }
      const command = operation.action === "copy" ? copyTask(before, resolved) : resolved;
      const result = change(draftApi, before, "change_workspace", command, (description, perform) => {
        confirm = true;
        const target = before[operation.entity].find(item => item.id === resolved.id);
        const parent = target?.parentId && before.tasks.find(task => task.id === target.parentId);
        const context = [parent && `上级「${parent.title}」`, target?.due && `截止 ${target.due}`].filter(Boolean).join("，");
        descriptions.push(description + (context ? `（${context}）` : ""));
        return { ok: true, message: perform() };
      }, context);
      if (ref) references.set(ref, result.record.id);
      if (result.record) {
        const parent = before.tasks.find(task => task.id === result.record.parentId);
        const verb = { copy: "复制", create: "新增", update: "修改" }[operation.action];
        descriptions.push(`${verb}「${label(result.record)}」${parent ? `（上级「${parent.title}」）` : ""}`);
      }
      return { action: operation.action, entity: operation.entity, ...result };
    } catch (error) {
      throw new Error(`第 ${index + 1} 项无法执行：${error.message} 整批未修改。`);
    }
  });
  const commit = async () => {
    await api.commitAssistantBatch(snapshot, draft);
    return { ok: true, committed: true, results };
  };
  return confirm ? requestConfirmation(`确认执行以下 ${operations.length} 项操作？\n${descriptions.map(line => "• " + line).join("\n")}`, commit) : commit();
}
