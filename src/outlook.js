import { addCalendarDays } from "./date-utils.js?v=v1.14.5";
export { addCalendarDays } from "./date-utils.js?v=v1.14.5";

export const outlookTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const dayBoundary = day => new Date(day + "T00:00:00").toISOString();
const localDate = iso => {
  const date = new Date(iso);
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
export const eventDays = (event, first, end) => {
  const start = event.allDay ? event.start.slice(0, 10) : localDate(event.start);
  const lastInstant = new Date(Date.parse(event.end) - 1).toISOString();
  const last = event.allDay ? lastInstant.slice(0, 10) : localDate(lastInstant);
  const days = [];
  for (let day = start < first ? first : start; day <= last && day < end; day = addCalendarDays(day, 1)) days.push(day);
  return days;
};
const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const eventTime = event => event.allDay ? "全天" : clock.format(new Date(event.start)) + " – " + clock.format(new Date(event.end));
export const eventDate = event => {
  const start = event.allDay ? event.start.slice(0, 10) : localDate(event.start);
  const end = event.allDay ? new Date(Date.parse(event.end) - 1).toISOString().slice(0, 10) : localDate(event.end);
  return start === end ? start : start + " 至 " + end;
};

export function createOutlookClient({ remote, owner, today, storage = globalThis.localStorage }) {
  function previewData(account) {
    const day = today();
    const at = time => new Date(day + "T" + time).toISOString();
    const events = [
      { id: "preview-all-day", title: "资料整理日", start: day + "T00:00:00Z", end: addCalendarDays(day, 1) + "T00:00:00Z", allDay: true },
      { id: "preview-design", organizer:"林晓", link:"https://outlook.live.com/calendar/", title: "与设计团队对齐", start: at("14:00"), end: at("15:00"), location: "线上会议", attendees: ["Daniel", "林晓"], description: "确认本周设计范围和下一轮交付时间。" },
      { id: "preview-next-page", title: "月度交流", start: dayBoundary(addCalendarDays(day, 32)), end: new Date(Date.parse(dayBoundary(addCalendarDays(day, 32))) + 3600000).toISOString() },
    ];
    return { connected: true, account: account === "demo@example.com" ? "daniel@example.com" : account, calendar: "示例日历", events };
  }
  const error = message => { throw new Error(message); };
  async function preview(account, action, input) {
    const key = "personal-workbench:outlook-preview:" + account;
    const stored = JSON.parse(storage.getItem(key) || "null") || { connected: false };
    const save = value => storage.setItem(key, JSON.stringify(value));
    if (["status","disconnect","connect","disable-writes"].includes(action)) {
      const data = action === "connect" ? { ...(stored.events ? stored : previewData(account)), connected: true, writeEnabled: input.writeAccess === true }
        : action === "disconnect" ? { ...stored, connected: false, writeEnabled: false } : action === "disable-writes" ? { ...stored, writeEnabled: false } : stored;
      if (action !== "status") save(data);
      return { connected: data.connected, account: data.account, calendar: data.calendar, writeEnabled: data.writeEnabled === true, preview: true };
    }
    if (!stored.connected) error("请先在「设置 → 连接外部应用」连接 Outlook 示例日历。");
    if (["create","update","delete"].includes(action) && stored.writeEnabled !== true) error("Outlook 当前为只读。请先开启允许小助手写入。");
    const { events } = stored;
    if (action === "list") return { ok: true, events: events.filter(event => Date.parse(event.start) < Date.parse(input.end) && Date.parse(event.end) > Date.parse(input.start)) };
    const event = events.find(item => item.id === input.eventId);
    if (action !== "create" && !event) error("Outlook 日程已不存在。");
    if (action === "get") return { ok: true, event };
    if (action === "delete") {
      save({ ...stored, events: events.filter(item => item !== event) });
      return { ok: true, deleted: true };
    }
    const previous = events.find(item => item.id === input.transactionId);
    if (action === "create" && previous) return { ok: true, event: previous };
    const { title, start, end, location, description, importance } = { ...event, ...input };
    if (!title?.trim() || !start || !end || !(Date.parse(end) > Date.parse(start))) error("请核对日程标题、开始时间和结束时间。");
    const result = { ...event, id: event?.id || input.transactionId, title, start: new Date(start).toISOString(), end: new Date(end).toISOString(), location, description, importance };
    save({ ...stored, events: [...events.filter(item => item !== event), result] });
    return { ok: true, event: result };
  }
  return async (action, input = {}) => {
    const account = owner();
    if (!account) throw new Error("请先登录工作台。");
    const result = remote ? await remote(action, input) : await preview(account, action, input);
    if (account !== owner()) throw new Error("登录账号已变化。");
    return result;
  };
}
