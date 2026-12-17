import { addCalendarDays,createOutlookClient,dayBoundary,eventDate,eventDays,eventTime,outlookTimeZone } from "./outlook.js?v=v1.14.0";

export function configureOutlook({ cloudWorkspace, state, localDay, ui, render, notify, confirmation }) {
  const owner = () => state().session ? (cloudWorkspace ? cloudWorkspace.getAccountId() : state().account.email) : null;
  const request = createOutlookClient({ remote: cloudWorkspace?.outlookRequest, owner, today: localDay });
  let current;
  let observer;
  const dayView = () => ui.page === "deadlines" && !ui.section && !ui.dialog;
  const visible = () => dayView() || ["external", "outlook-event"].includes(ui.section);
  function resetEvents(context) {
    context.events = new Map();
    context.first = localDay();
    context.next = context.first;
    context.loaded = false;
    context.listError = "";
    context.loading = null;
  }
  function context() {
    const account = owner();
    if (!account) { current = null; return null; }
    if (current?.account !== account) {
      current = { account };
      resetEvents(current);
    }
    return current;
  }
  function refreshView(session) {
    if (session === current && owner() === session.account && visible()) render();
  }
  async function status(session, retry = false) {
    if (retry) session.statusError = "";
    if (session.connection || session.statusError || session.statusLoading) return session.statusLoading;
    session.statusLoading = request("status").then(result => { session.connection = result; },
      error => { session.statusError = error.message; }).finally(() => {
      session.statusLoading = null;
      refreshView(session);
    });
    return session.statusLoading;
  }
  async function load(session) {
    if (session.loading || !session.connection?.connected) return;
    const start = session.next, end = addCalendarDays(start, session.loaded ? 30 : 31);
    const events = session.events;
    session.listError = "";
    session.loading = request("list", { start: dayBoundary(start), end: dayBoundary(end) }).then(result => {
      if (events !== session.events) return;
      for (const event of result.events) events.set(event.id, event);
      session.pageHasEvents = result.events.length > 0;
      session.next = end;
      session.loaded = true;
    }, error => {
      if (events === session.events) session.listError = error.message;
    }).finally(() => {
      if (events !== session.events) return;
      session.loading = null;
      refreshView(session);
    });
    return session.loading;
  }
  function clearDateCache(session) {
    resetEvents(session);
    if (dayView()) void load(session);
  }

  return {
    afterRender() {
      observer?.disconnect();
      const session = context();
      if (!session) return;
      const callback = new URL(location.href);
      const result = callback.searchParams.get("outlook");
      if (result && cloudWorkspace) {
        const oauthState = callback.searchParams.get("outlook_completion");
        callback.searchParams.delete("outlook");
        callback.searchParams.delete("outlook_completion");
        history.replaceState(null, "", callback);
        ui.section = "external";
        queueMicrotask(async () => {
          if (session !== context()) return;
          if (result !== "authorized") { notify(result === "wrong-account" ? "请使用已连接的 Microsoft 账号授权写入。" : "Outlook 授权未完成，请重新连接。"); return; }
          session.statusError = "";
          const completing = request("finalize",{state:oauthState});
          session.statusLoading = completing;
          render();
          try {
            session.connection = await completing;
            if (session === context()) notify("Outlook 已连接");
          } catch (error) {
            if (session === context()) notify(error.message);
          } finally {
            if (session.statusLoading === completing) session.statusLoading = null;
            refreshView(session);
          }
        });
      }
      if (!visible() || result) return;
      if (!session.connection) { void status(session); return; }
      if (!dayView() || !session.connection.connected) return;
      if (session.first !== localDay()) resetEvents(session);
      if (!session.loaded && !session.listError) { void load(session); return; }
      const tail = document.querySelector("[data-outlook-tail]");
      if (tail && !session.loading && !session.listError && typeof IntersectionObserver === "function") {
        observer = new IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting || !dayView() || session !== context()) return;
          observer.disconnect();
          void load(session);
        }, { rootMargin: "0px 0px 120px" });
        observer.observe(tail);
      }
    },
    settings(h, toggle) {
      const { toolbar,button,esc } = h;
      const session = context();
      const connection = session?.connection;
      const preview = connection?.preview || !cloudWorkspace;
      const connected = connection?.connected;
      return toolbar("连接外部应用", "设置") + `<div class="settings-stack"><section class="settings-card outlook-connection">
       <h2>Outlook 日历</h2>${connected ? `<p class="muted">${esc(connection.account)} · ${esc(connection.calendar)}</p>` : ""}
       <p class="${connected ? "outlook-connected" : "muted"}" role="status">${session?.statusError ? esc(session.statusError) : connection ? connected ? "● 已连接" : "未连接" : "正在读取连接状态…"}</p>
       ${preview ? '<p class="muted">本地预览使用示例日历。</p>' : ""}
       ${connected ? `<dl><dt>访问权限</dt><dd>${connection.writeEnabled ? "读取与写入" : "只读"}</dd><dt>显示范围</dt><dd>今天及未来 30 天，向下滚动可继续查看</dd></dl>
       ${toggle("允许小助手写入 Outlook", "outlook-write-toggle", connection.writeEnabled)}
       <p class="muted">开启后，小助手可新增、修改和删除日程。${preview ? "" : "首次开启需在 Microsoft 重新授权。"}</p>` : ""}
       <div class="button-row">${session?.statusError ? button("重试","outlook-status") :
         button(connected ? "重新授权" : preview ? "连接示例日历" : "连接 Outlook","outlook-connect",connected ? "" : "primary",!connection ? "disabled" : "")}
       ${connected ? button("断开连接","outlook-disconnect","danger") : ""}</div></section></div>`;
    },
    detailEvent(){return context()?.detail;},
    async forPlan(date){
      const session=context();
      if(!session)return [];
      await status(session,true);
      if(session.statusError)throw Error(session.statusError);
      if(!session.connection?.connected)return null;
      const result=await request("list",{start:dayBoundary(date),end:dayBoundary(addCalendarDays(date,1))});
      return session===context()?result.events.filter(e=>!e.isCancelled).sort((a,b)=>a.start.localeCompare(b.start)):[];
    },
    dates() {
      const session = context();
      const grouped = new Map();
      if (!session?.connection?.connected || session.first !== localDay()) return grouped;
      for (const event of session.events.values()) {
        for (const day of eventDays(event, session.first, session.next)) {
          if (!grouped.has(day)) grouped.set(day, []);
          grouped.get(day).push(event);
        }
      }
      for (const events of grouped.values()) events.sort((a,b) => Number(b.allDay === true)-Number(a.allDay === true) || a.start.localeCompare(b.start));
      return grouped;
    },
    footer(h) {
      const session = context();
      const { button, esc } = h;
      if (session?.statusError) return `<p class="muted" role="status">${esc(session.statusError)}</p>${button("重试 Outlook","outlook-status")}`;
      if (!session?.connection?.connected) return "";
      if (session.listError) return `<p class="muted" role="status">${esc(session.listError)}</p>${button("重试 Outlook 日程","outlook-more")}`;
      if (session.loading || !session.loaded) return '<p class="muted" role="status">正在读取 Outlook 日程…</p>';
      return `<div class="outlook-more" ${session.events.size && session.pageHasEvents ? "data-outlook-tail" : ""}>${button("查看更多 Outlook 日程","outlook-more")}</div>`;
    },
    listedEvent(id){return context()?.events.get(id);},
    eventCard({esc,scheduleActions},event) {
      return `<article class="outlook-card"><small class="outlook-card-meta"><span>${esc(eventTime(event))}</span><span>Outlook</span></small>
        <div class="outlook-copy"><strong>${esc(event.title)}</strong>${event.location ? `<span>${esc(event.location)}</span>` : ""}</div>
        ${scheduleActions(event.id,true)}</article>`;
    },
    detail(h) {
      const { toolbar,button,esc,safeURL } = h;
      const session = context();
      const event = session?.detail;
      const head = toolbar("日程详情");
      if (session?.detailError) return head + `<div class="settings-stack"><p role="status">${esc(session.detailError)}</p>${button("重试","outlook-event","","data-id=\"" + esc(session.detailId) + "\"")}</div>`;
      if (!event) return head + '<p class="muted" role="status">正在读取 Outlook 日程…</p>';
      const link = safeURL(event.link);
      const clean = value => typeof value === "string" && /[^\s\u200B-\u200F\u2060]/u.test(value) ? value.trim() : "";
      const people = (event.attendees ?? []).map(clean).filter(Boolean).join("、");
      const lines = [["地点", clean(event.location)], ["组织者",clean(event.organizer)],["参与人", people],["日历来源",clean(event.calendar)||clean(session.connection?.calendar)], ["会议说明", clean(event.description)]].filter(([, value]) => value);
      return head + `<section class="settings-stack outlook-detail"><div class="outlook-hero"><small>Outlook 日历</small><h2>${esc(event.title)}</h2><p>${esc(eventDate(event))}</p><strong>${esc(eventTime(event))}</strong> ${event.allDay ? "" : `<small>${esc(outlookTimeZone())}</small>`}</div>
       ${lines.length ? `<dl>${lines.map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>` : ""}
       ${link ? `<a class="button" href="${link}" target="_blank" rel="noopener noreferrer">在 Outlook 打开和编辑 ↗</a>` : ""}${button("排期","plan-event-detail","schedule-event")}</section>`;
    },
    async action(action, id, enabled = false) {
      const session = context();
      if (!session) return;
      if (action === "outlook-status") { await status(session, true); return; }
      if (action === "outlook-more") { await load(session); return; }
      if (action === "outlook-write-toggle" && !enabled) {
        session.connection = await request("disable-writes");
        refreshView(session);
        return;
      }
      if (action === "outlook-connect" || action === "outlook-write-toggle") {
        const result = await request("connect",{writeAccess: action === "outlook-write-toggle" && enabled});
        if (result.url) {
          const url = new URL(result.url);
          if (url.origin !== "https://login.microsoftonline.com" || url.pathname !== "/consumers/oauth2/v2.0/authorize") throw new Error("Microsoft 授权地址无效。");
          location.assign(url.href);
          return;
        }
        session.connection = result;
        resetEvents(session);
        refreshView(session);
      }
      if (action === "outlook-disconnect") {
        confirmation("断开 Outlook 日历？","断开后，工作台和小助手将停止访问此日历。",async () => {
          session.connection = await request("disconnect");
          resetEvents(session);
          ui.dialog = null;
          notify("Outlook 已断开");
        });
      }
      if (action === "outlook-event") {
        ui.section = "outlook-event";
        session.detail = null;
        session.detailError = "";
        session.detailId = id;
        render();
        try {
          const { event } = await request("get",{eventId:id});
          if (session.detailId === id) session.detail = event;
        } catch (error) {
          if (session.detailId === id) session.detailError = error.message;
        }
        if (ui.section === "outlook-event") refreshView(session);
      }
    },
    async assistantConnection() {
      const session = context();
      if (!session) return false;
      await status(session);
      return session === context() && session.connection?.connected ? session.connection : null;
    },
    async tool(args, { isCurrent, confirm, receipts, transactions }) {
      const session = context();
      if (!isCurrent() || !session) throw new Error("小助手会话已结束。");
      const { action, ...input } = args || {};
      if (!["list","get","create","update","delete"].includes(action)) throw new Error("未知的 Outlook 操作。");
      if (["create","update","delete"].includes(action) && session.connection?.writeEnabled !== true) throw new Error("Outlook 当前为只读。请在「设置 → 连接外部应用」开启允许小助手写入。");
      const execute = async (method, value) => {
        if (!isCurrent() || session !== context()) throw new Error("小助手会话已结束。");
        return request(method,value);
      };
      if (action === "list") {
        const { events } = await execute("list", {start:input.start,end:input.end});
        const offset = Number.isSafeInteger(input.offset) && input.offset >= 0 ? input.offset : 0;
        const sorted = events.slice().sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
        return {ok:true,total:sorted.length,events:sorted.slice(offset,offset+40),nextOffset:offset+40<sorted.length?offset+40:null};
      }
      if (action === "get") return execute(action,{eventId:input.eventId});
      if (action === "create") {
        const fields = ["title","start","end","location","description","importance"];
        const details = Object.fromEntries(fields.filter(key=>input[key]!==undefined).map(key=>[key,input[key]]));
        const signature = JSON.stringify(details);
        if (transactions.has(signature)) return transactions.get(signature);
        const operation = execute(action,{...details,transactionId:crypto.randomUUID()});
        transactions.set(signature,operation);
        const result = await operation;
        if (result.ok && result.event) {
          receipts.push({title:result.event.title,start:result.event.start,end:result.event.end,allDay:result.event.allDay,link:result.event.link});
          clearDateCache(session);
        }
        return result;
      }
      const { event } = await execute("get",{eventId:input.eventId});
      const time = eventDate(event) + " " + eventTime(event) + (event.allDay ? "" : " " + outlookTimeZone());
      const changes = ["title","start","end","location","description","importance"].filter(key=>input[key]!==undefined);
      const labels = {title:"标题",start:"开始",end:"结束",location:"地点",description:"说明",importance:"重要性"};
      const proposed = changes.map(key=>labels[key] + " " + (input[key] || "（清空）")).join("；");
      if (action === "update" && !proposed) throw new Error("请指定要修改的日程字段。");
      const notification = event.attendees?.length ? " 此日程含参与者，Outlook 可能向他们发送变更或取消通知。" : "";
      return confirm(`确认${action === "delete" ? "删除" : "修改"} Outlook 日程「${event.title}」？原时间 ${time}。${proposed ? " 改为 " + proposed : ""}${notification}`, async () => {
        const result = await execute(action,{...Object.fromEntries(changes.map(key=>[key,input[key]])),eventId:event.id});
        if (result.ok) clearDateCache(session);
        return result;
      });
    },
  };
}
