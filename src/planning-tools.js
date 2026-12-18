import { dayPlan, occurrence, overduePlanDays, plannedTaskPath, planning, removePlan, removeSlot, rewardBalances,
  saveDefaultRewards, savePlan, saveRewardType, removeRewardType, selectableTasks, settlePlan, useReward } from "./planner.js?v=v1.14.4";

export function runPlanningTool(api, name, input, today) {
  const day = input.date ?? today;
  if (name === "read_planning") {
    const state = api.store.get();
    const plan = planning(state);
    if (input.section === "day") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
          new Date(day).toISOString().slice(0, 10) !== day) throw new Error("请选择有效日期。");
      return { date: day, cards: dayPlan(state, day) };
    }
    if (input.section === "overdue") return { dates: overduePlanDays(state, today) };
    if (input.section === "selectable") return { tasks: selectableTasks(state).map(task => ({
      id: task.id, title: task.title, due: task.due ?? null, status: task.status,
      priority: Boolean(task.priority), path: plannedTaskPath(state, task.id),
    })) };
    if (input.section === "rewards") {
      const offset = input.offset ?? 0;
      const limit = input.limit ?? 20;
      if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
        throw new Error("分页参数无效。");
      }
      const ledger = plan.ledger.slice().reverse();
      return { types: plan.types, defaults: plan.defaults, balances: rewardBalances(plan),
        ledger: ledger.slice(offset, offset + limit), nextOffset: offset + limit < ledger.length ? offset + limit : null };
    }
    throw new Error("请选择要读取的计划或奖励内容。");
  }
  const { action, seriesId, scope, taskId, kind, reward, repeat, originalDate, slot } = input;
  const targetDay = () => {
    if (typeof input.date !== "string") throw new Error("请明确填写计划日期。");
    return day;
  };
  if (scope !== undefined && !["single", "series"].includes(scope)) throw new Error("重复范围无效。");
  if (name === "change_planning") {
    if (action === "finish") return api.finishPlannedTask(seriesId, targetDay(), input.outcome, {
      nextDate: input.nextDate, kind, today, confirmChildren: input.confirmChildren === true,
    });
    return api.store.update(state => {
      const series = seriesId && planning(state).series.find(entry => entry.id === seriesId);
      if (["save", "remove"].includes(action) && series && series.repeat.frequency !== "never" && !scope) {
        throw new Error("重复计划请明确选择本次或整个系列。");
      }
      if (action === "save") {
        const date = targetDay();
        const prior = series && occurrence(state, series, originalDate ?? date);
        return { seriesId: savePlan(state, { date, seriesId, scope, originalDate, slot,
          taskId: taskId ?? prior?.taskId, event: !taskId||taskId===prior?.taskId ? prior?.event : null, kind: kind ?? prior?.kind ?? "small",
          reward: reward ?? prior?.reward ?? { mode: "default" }, repeat: repeat ?? prior?.repeat,
        }) };
      }
      if (action === "settle") return settlePlan(state, seriesId, targetDay(), today);
      if (action === "remove") removePlan(state, seriesId, targetDay(), scope);
      else if (action === "remove_slot") removeSlot(state, targetDay(), slot);
      else throw new Error("计划操作无效。");
      return { ok: true };
    });
  }
  if (name !== "change_rewards") throw new Error("不支持这项工具。");
  return api.store.update(state => {
    if (action === "save_type") return saveRewardType(state, { id: input.id, name: input.name, unit: input.unit, icon: input.icon });
    if (action === "use") {
      if (typeof input.transactionId !== "string" || !input.transactionId.trim() || input.transactionId.length > 100) {
        throw new Error("请提供本次兑换的唯一交易 ID，重试时沿用同一 ID。");
      }
      return useReward(state, input.key, input.amount, today, input.transactionId);
    }
    if (action === "remove_type") removeRewardType(state, input.id);
    else if (action === "save_defaults" && input.defaults && typeof input.defaults === "object") saveDefaultRewards(state, input.defaults);
    else throw new Error("奖励操作无效。");
    return { ok: true };
  });
}
