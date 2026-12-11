import { createLocalAgent } from "./integrations.js?v=v1.4.0";
import { runWorkspaceTool } from "./workspace-tools.js?v=v1.4.0";
import { memoryMarkdown } from "./assistant-memory.js?v=v1.4.0";
import { applyTodayFocus } from "./domain.js?v=v1.4.0";

export const agentPermissions = [
  ["read", "读取工作台", "筛选和查看分组、主题、任务、灵感、今日重点与完成记录。"],
  ["edit", "新建与编辑", "维护任务、主题、分组与灵感，更新重点、期限和指导，并发布今日重点清单。"],
  ["execute", "领取与写回执", "查看待领任务、接手、释放、追加进展和提交回执。"],
  ["assign", "分配任务", "通过「交给谁来做」为新任务或已有任务设置执行人。"],
  ["remove", "删除与归入灵感池", "删除可管理的记录，或将任务归入灵感池。"],
  ["memory", "更新长期记忆", "查看或维护当前账号的长期偏好。"],
];
const ids = agentPermissions.map(([id]) => id);
const ownerOf = state => state.session ? state.account.email : "";
const requireOwner = state => {
  const owner = ownerOf(state);
  if (!owner) throw new Error("请先登录本地测试账号。");
  return owner;
};

export function previewConnections(state) {
  const owner = ownerOf(state);
  return owner ? (state.settings.agentConnections || []).filter(connection => connection.owner === owner) : [];
}

export const agentAssignment = id => "agent:" + id;
export const assignmentLabel = (state, value) => previewConnections(state)
  .find(entry => agentAssignment(entry.id) === value)?.name || value;

export function connectPreviewAgent(api, name, permissions) {
  name = String(name ?? "").trim();
  if (!name || name.length > 40) throw new Error("请输入 1 至 40 字的 Agent 名称。");
  return api.store.update(state => {
    const owner = requireOwner(state);
    if (previewConnections(state).some(entry => !entry.revoked && entry.name.toLowerCase() === name.toLowerCase())) {
      throw new Error("这个账号已连接同名 Agent。");
    }
    const agent = { id: crypto.randomUUID(), name, owner, permissions: ids.filter(id => permissions.includes(id)) };
    (state.settings.agentConnections ||= []).push(agent);
    return agent;
  });
}

export function updatePreviewConnection(api, id, permissions, revoke = false) {
  api.store.update(state => {
    const agent = previewConnections(state).find(item => item.id === id && !item.revoked);
    if (!agent) throw new Error("这个连接已撤销或不存在。");
    if (revoke) {
      agent.revoked = true;
      state.agentClaims = (state.agentClaims || []).filter(claim => claim.agent !== agentAssignment(agent.id));
    } else agent.permissions = ids.filter(key => permissions.includes(key));
  });
}

function record(state, agent, action, task) {
  const entries = state.settings.agentOperations ||= [];
  entries.unshift({ id: crypto.randomUUID(), owner: agent.owner, agentId: agent.id, agent: agent.name, action,
    at: new Date().toISOString(), taskId: task?.id, title: task?.title });
  const connection = state.settings.agentConnections.find(item => item.id === agent.id);
  if (connection) connection.lastUsed = entries[0].at;
}

export function previewOperationPage(state, { agentId = "", before, limit = 6 } = {}) {
  const owner = requireOwner(state);
  const size = Math.max(1, Math.min(20, Math.floor(limit) || 6));
  const rows = (state.settings.agentOperations || [])
    .filter(entry => entry.owner === owner && (!agentId || entry.agentId === agentId))
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
    .filter(entry => !before || entry.at < before.at || entry.at === before.at && entry.id < before.id)
    .slice(0, size + 1);
  const records = rows.slice(0, size);
  const last = records.at(-1);
  return { records, next: rows.length > size ? { at: last.at, id: last.id } : null };
}

export async function runPreviewAgent(api, id, tool, input = {}) {
  const state = api.store.get();
  const agent = previewConnections(state).find(item => item.id === id && !item.revoked);
  if (!agent) throw new Error("Agent 连接无效或已撤销。");
  const assignment = agentAssignment(id);
  const allow = permission => {
    if (!agent.permissions.includes(permission)) throw new Error("当前连接没有这项权限。");
  };
  if (tool === "memory") {
    allow("memory");
    return { markdown: memoryMarkdown(state.settings) };
  }
  if (tool === "read_workspace" || tool === "today") {
    allow("read");
    if (tool === "read_workspace") return runWorkspaceTool(api, tool, input);
    return api.tasks.today().map(({id, title, status, due}) => ({id, title, status, due}));
  }
  if (tool === "set_today") {
    allow("edit");
    return api.store.update(draft => {
      const updated=applyTodayFocus(draft,input.taskIds);
      if (updated) record(draft,agent,"更新今日重点",{title:input.taskIds.length?`${input.taskIds.length} 项任务`:"清空清单"});
      return {ok:true,updated,taskIds:input.taskIds};
    });
  }
  const task = state.tasks.find(item => item.id === input.taskId);
  const execution = createLocalAgent(api.store, {
    author: agent.name,
    authorize(draft) {
      if (!previewConnections(draft).some(entry => entry.id === id && !entry.revoked && entry.permissions.includes("execute"))) {
        throw new Error("连接已撤销或没有执行权限。");
      }
    },
    onChange(draft, operation, item, claim) {
      record(draft, agent, operation, item);
      if (operation === "领取任务" || operation === "释放领取" && item) {
        const body = operation === "领取任务" ? `已领取这项任务的第 ${claim.version} 版下一步指导。` : "已释放这项任务的领取。";
        (item.updates ||= []).unshift({ id: crypto.randomUUID(), body, author: agent.name, at: new Date().toISOString() });
      }
    },
  });
  if (["list", "claim", "finish", "release", "progress"].includes(tool)) {
    allow("execute");
    if (tool === "list") return execution.list(assignment);
    if (tool === "claim") return execution.claim({ ...input, agent: assignment });
    if (tool === "release") return execution.release(input.claimId, assignment);
    if (tool === "finish") return execution.finish(input.claimId, { agent: assignment, progress: input.progress && String(input.progress).trim() ? "执行回执：" + String(input.progress).trim() : "" });
    return api.store.update(draft => {
      const item = draft.tasks.find(entry => entry.id === task?.id);
      if (!item || item.assignee !== assignment) throw new Error("只可记录分给自己的任务进展。");
      const body = String(input.progress ?? "").trim();
      if (!body) throw new Error("请填写进展。");
      (item.updates ||= []).unshift({ id: crypto.randomUUID(), body, author: agent.name, at: new Date().toISOString() });
      record(draft, agent, "追加任务进展", item);
      return { ok: true };
    });
  }
  if (tool === "assign") {
    allow("assign");
    return api.store.update(draft => {
      const target = previewConnections(draft).find(entry => entry.id === input.agentId && !entry.revoked);
      const item = draft.tasks.find(entry => entry.id === task?.id);
      if (!target || !item) throw new Error("任务或接收方无效。");
      if (item.assignee !== agentAssignment(target.id)) {
        item.assignee = agentAssignment(target.id);
        draft.agentClaims = (draft.agentClaims || []).filter(claim => claim.taskId !== item.id);
        record(draft, agent, "分配任务", item);
      }
      return { ok: true };
    });
  }
  if (tool !== "change_workspace" && tool !== "assistant_memory") throw new Error("不支持这项工具。");
  if (tool === "assistant_memory") allow("memory");
  const result = await runWorkspaceTool(api, tool, input, (_message, perform) => perform(), {
    author: agent.name,
    authorizeChange(snapshot, op) {
      allow(["delete", "convert_to_idea"].includes(op.action) ? "remove" : "edit");
      if (!Object.hasOwn(op.fields || {}, "assignee")) return;
      allow("assign");
      const target = op.fields.assignee;
      if (typeof target === "string" && target.startsWith("agent:")
        && !previewConnections(snapshot).some(entry => !entry.revoked && agentAssignment(entry.id) === target)) {
        throw new Error("请选择本账号已连接的 Agent。");
      }
    },
  });
  const affected = state[["tasks", "themes", "groups", "ideas"].includes(input.entity) ? input.entity : "tasks"]?.find(item => item.id === input.id);
  if (result?.ok !== false) api.store.update(draft => {
    if (ownerOf(draft) === agent.owner) record(draft, agent, tool === "assistant_memory" ? "更新长期记忆" : "修改工作台记录",
      result?.record || (affected && { id: input.entity === "tasks" ? affected.id : undefined, title: affected.title || affected.name }));
  });
  return result;
}
