import { createCloudData } from "./cloud-data.js?v=v1.14.1";

export const cloudMode = Boolean(globalThis.document?.querySelector('meta[name="workbench-cloud"]')) ||
  new URLSearchParams(globalThis.location?.search).get("cloud") === "1";

const rememberFor = 30 * 24 * 60 * 60 * 1000;

export function createCloudWorkspace(initialState, data = createCloudData()) {
  const blank = structuredClone(initialState);
  for (const key of ["groups", "themes", "tasks", "ideas", "completions", "agentClaims"]) blank[key] = [];
  const listeners = new Set();
  const sessionKey = "personal-workbench:supabase-session";
  const rememberedKey = sessionKey + ":remembered";
  let session;
  let restorePaused = false;
  let rememberUntil;
  let identity;
  let state = blank;
  let remoteRevision = 0;
  let pending;
  let inFlight;
  let writing = false;
  let assistantBatchOwner;
  let reading = false;
  let refreshing;
  let activeFlush;
  let conflict = false;
  let status = "";
  const hasChanges = () => Boolean(pending || inFlight);

  function notify() {
    listeners.forEach(listener => listener(structuredClone(state)));
  }

  function setStatus(message) {
    if (status === message) return;
    status = message;
    globalThis.dispatchEvent?.(new Event("workbench-cloud-status"));
  }

  function readRemembered() {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(rememberedKey) || "null");
    } catch {
      return null;
    }
  }

  function remember(next) {
    session = next;
    if (next && rememberUntil) {
      globalThis.localStorage?.setItem(rememberedKey, JSON.stringify({ session: next, expiresAt: rememberUntil }));
      globalThis.sessionStorage?.removeItem(sessionKey);
    } else if (next) {
      globalThis.sessionStorage?.setItem(sessionKey, JSON.stringify(next));
    } else {
      globalThis.sessionStorage?.removeItem(sessionKey);
    }
  }

  function endSession(message = "") {
    if (rememberUntil && readRemembered()?.expiresAt === rememberUntil) globalThis.localStorage?.removeItem(rememberedKey);
    rememberUntil = null;
    remember(null);
    identity = null;
    pending = null;
    inFlight = null;
    conflict = false;
    state = { ...blank, revision: state.revision + 1 };
    setStatus(message);
    notify();
  }

  function syncRemembered() {
    if (!rememberUntil) return;
    const latest = readRemembered();
    if (!latest || latest.expiresAt !== rememberUntil || latest.expiresAt <= Date.now()) {
      if (hasChanges()) throw new Error("登录已过期。请先导出本页未同步的改动，再重新登录。");
      endSession("请重新登录工作台。");
      throw new Error("请重新登录工作台。");
    }
    session = latest.session;
  }

  function rememberExpired() {
    return rememberUntil && (rememberUntil <= Date.now() || readRemembered()?.expiresAt !== rememberUntil);
  }

  async function renew() {
    syncRemembered();
    if (!session) throw new Error("请先登录工作台。");
    if (session.expires_at * 1000 > Date.now() + 60000) return session.access_token;
    const previous = session;
    const previousDeadline = rememberUntil;
    try {
      const next = await data.refresh(previous.refresh_token);
      if (session?.refresh_token !== previous.refresh_token || rememberUntil !== previousDeadline ||
          (previousDeadline && readRemembered()?.expiresAt !== previousDeadline)) {
        throw new Error("登录状态已变化，请重试。");
      }
      remember(next);
      return next.access_token;
    } catch (error) {
      if (error.status === 400 || error.status === 401 || error.status === 403) {
        if (!hasChanges()) endSession("登录会话已失效，请重新登录。");
      }
      throw error;
    }
  }

  async function token() {
    if (!refreshing) {
      const locks = globalThis.navigator?.locks;
      refreshing = (rememberUntil && locks ? locks.request(rememberedKey, renew) : renew())
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  function apply(row, user) {
    remoteRevision = row.revision;
    state = { ...structuredClone(row.snapshot), session: true, revision: state.revision + 1 };
    state.account = { ...blank.account, ...state.account, email: user.email };
    notify();
  }

  async function checkSession(access) {
    if (!data.sessionActive) return;
    const previous=session;
    let active;
    try { active=await data.sessionActive(access); }
    catch(error){ if(error.status!==401)throw error; active=false; }
    if(previous?.access_token!==session?.access_token)throw new Error("登录状态已变化。");
    if(active!==true){
      endSession("登录已失效，请重新登录。");
      throw new Error("登录已失效，请重新登录。");
    }
  }

  async function activate(next) {
    session = next;
    const user = next.user;
    const accessToken = await token();
    await checkSession(accessToken);
    let row = await data.load(user.id, accessToken);
    if (!row) {
      try {
        row = await data.create(user.id, blank, accessToken);
      } catch (error) {
        if (error.code !== "23505") throw error;
        row = await data.load(user.id, accessToken);
        if (!row) throw error;
      }
    }
    identity = user;
    apply(row, user);
  }

  function flush() {
    activeFlush ??= Promise.resolve().then(flushPending).finally(() => { activeFlush = null; });
    return activeFlush;
  }

  async function flushPending() {
    if (writing || conflict || !hasChanges() || !identity) return;
    writing = true;
    const user = identity;
    try {
      while (hasChanges()) {
        if (!inFlight) {
          inFlight = pending;
          pending = null;
        }
        const write = inFlight;
        setStatus("正在同步到云端…");
        const accessToken = await token();
        let row = await data.save(user.id, remoteRevision, write.snapshot, write.id, accessToken, true);
        if (!row) {
          const latest = await data.load(user.id, accessToken);
          if (latest?.last_write_id === write.id) row = latest;
        }
        if (!row) {
          conflict = true;
          setStatus("其他设备已有更新。本页的改动未同步，请先导出备份，再刷新读取云端版本。");
          return;
        }
        remoteRevision = row.revision;
        inFlight = null;
      }
      setStatus("");
    } catch {
      if (identity === user) setStatus(rememberExpired()
        ? "登录已过期。请先导出本页未同步的改动，再重新登录。"
        : "改动暂未同步，请保持本页打开，恢复连接后会重试。");
    } finally {
      writing = false;
    }
  }

  async function refreshWorkspace() {
    if (!identity || reading) return;
    reading = true;
    const user = identity;
    const revisionBefore = state.revision;
    try {
      const access=await token();
      await checkSession(access);
      if(identity!==user||writing||conflict)return;
      if(hasChanges()){await flush();return;}
      const row = await data.load(user.id, access, remoteRevision);
      if (identity === user && revisionBefore === state.revision && row?.revision > remoteRevision) apply(row, user);
      if (identity === user && !hasChanges()) setStatus("");
    } catch {
      if (identity === user && !hasChanges()) setStatus("暂时无法读取最新任务，恢复连接后会重试。");
    } finally {
      reading = false;
    }
  }

  async function readForAssistant() {
    const user = identity;
    if (!user) throw new Error("请先登录工作台。");
    if (hasChanges() || writing) await flush();
    if (writing || conflict || hasChanges()) throw new Error("工作台改动尚未同步，请同步完成后再查询。");
    const revision = state.revision;
    const row = await data.load(user.id, await token());
    if (identity !== user || revision !== state.revision || hasChanges()) {
      throw new Error("工作台刚刚发生变化，请重新查询。");
    }
    if (!row || row.revision < remoteRevision) throw new Error("暂时无法取得 Supabase 上的工作台数据。");
    if (row.revision > remoteRevision) apply(row, user);
    return structuredClone(state);
  }

  return {
    getStatus: () => status,
    restorePaused: () => restorePaused,
    switchLogin() {
      if (!restorePaused) return;
      restorePaused = false;
      endSession();
    },
    getAccountId: () => identity?.id,
    async history(owner, entries){
      const check=()=>{if(!owner||owner!==identity?.id)throw new Error('账号已变化');};
      check();
      const access=await token();
      check();
      const result=await (entries?data.saveChats(entries,access):data.loadChats(owner,access));
      check();
      return result;
    },
    async agentRequest(action, body={}) {
      const user=identity;
      if(!user)throw new Error("请先登录工作台。");
      const accessToken=await token();
      if(user!==identity)throw new Error("登录账号已变化。");
      return data.agentRequest(action,accessToken,body);
    },
    async outlookRequest(action, body) {
      const user = identity;
      if (!user) throw new Error("请先登录工作台。");
      const accessToken = await token();
      if (user !== identity) throw new Error("登录账号已变化。");
      try {
        return await data.outlookRequest(action, accessToken, body);
      } catch (error) {
        // Never replay a calendar modification after an ambiguous network failure.
        if (!["list", "get", "status"].includes(action) ||
            !(error.transient || [502,503,504].includes(error.status))) throw error;
        await new Promise(resolve => setTimeout(resolve, 900));
        if (user !== identity) throw new Error("登录账号已变化。");
        const retryToken = await token();
        if (user !== identity) throw new Error("登录账号已变化。");
        return data.outlookRequest(action, retryToken, body);
      }
    },
    async modelRequest(path, init) {
      const action = /^\/api\/deepseek\/(models|chat|search|transcribe)$/.exec(path)?.[1];
      const user = identity;
      if (!user || !action) throw new Error("工作台会话或模型请求无效。");
      const accessToken = await token();
      if (user !== identity) throw new Error("登录账号已变化。");
      return data.modelRequest(action, accessToken, init);
    },
    readForAssistant,
    async saveDailyFocus(result, edit) {
      const user = identity;
      if (!user) return false;
      await this.readForAssistant();
      if (user !== identity || writing || hasChanges()) return false;
      const draft = structuredClone(state);
      if (!edit(draft, result)) return false;
      draft.revision += 1;
      writing = true;
      try {
        const accessToken = await token();
        if (user !== identity) return false;
        const row = await data.save(user.id, remoteRevision, draft, crypto.randomUUID(), accessToken);
        if (!row || user !== identity) return false;
        if (hasChanges()) {
          remoteRevision = row.revision;
          edit(state, result);
          state.revision += 1;
          if (pending) {
            edit(pending.snapshot, result);
            pending.snapshot.revision = state.revision;
          }
          notify();
        } else apply(row, user);
        return true;
      } finally {
        if (user === identity) {
          writing = false;
          if (hasChanges()) void flush();
        }
      }
    },
    store: {
      get: () => structuredClone(state),
      async commitBatch(edit) {
        const user = identity;
        await readForAssistant();
        if (identity !== user || writing || hasChanges()) throw new Error("工作台已变化，请重新查询并确认。整批未修改。");
        const draft = structuredClone(state);
        edit(draft);
        draft.revision += 1;
        const revision = remoteRevision;
        const writeId = crypto.randomUUID();
        assistantBatchOwner = user;
        writing = true;
        try {
          const accessToken = await token();
          if (identity !== user) throw new Error("登录账号已变化。整批未修改。");
          let row;
          try {
            row = await data.save(user.id, revision, draft, writeId, accessToken);
          } catch {
            row = await data.load(user.id, accessToken).catch(() => null);
            if (row?.last_write_id !== writeId) throw new Error("无法确认云端是否提交。请重新查询后再决定是否重试。");
          }
          if (identity !== user) throw new Error("登录账号已变化。请重新查询本批操作结果。");
          if (!row) throw new Error("其他设备已有更新。整批未修改，请重新查询。");
          apply(row, user);
        } finally {
          if (assistantBatchOwner === user) {
            assistantBatchOwner = null;
            writing = false;
            if (hasChanges()) void flush();
          }
        }
      },
      update(edit) {
        if (!identity) throw new Error("请先登录工作台。");
        if (assistantBatchOwner) throw new Error("正在提交小助手的批量操作，请稍后再修改。");
        const draft = structuredClone(state);
        const result = edit(draft);
        draft.revision += 1;
        state = draft;
        pending = { id: crypto.randomUUID(), snapshot: draft };
        void flush();
        notify();
        return structuredClone(result);
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    auth: {
      async changePassword({ currentPassword, newPassword }) {
        const user = identity;
        if (!user) throw new Error("请先登录工作台。");
        try {
          await flush();
          if(hasChanges()||writing||conflict)throw new Error("请等待工作台同步完成后再修改密码。");
          // Older projects may ignore current_password unless the Auth setting is enabled.
          const verification = await data.signIn(user.email, currentPassword);
          await data.signOut(verification.access_token).catch(() => {});
          const accessToken = await token();
          if (identity !== user || verification.user.id !== user.id) {
            throw new Error("登录账号已变化，请重试。");
          }
          await data.changePassword(accessToken, currentPassword, newPassword);
          try {
            await data.signOutEverywhere(accessToken);
            return {allSignedOut:true};
          } catch {
            return {allSignedOut:false};
          } finally {
            if(identity===user)endSession();
          }
        } catch (error) {
          const messages = {
            invalid_credentials: "旧密码不正确。",
            current_password_invalid: "旧密码不正确。",
            current_password_mismatch: "旧密码不正确。",
            current_password_required: "请输入旧密码。",
            same_password: "新密码不能与旧密码相同。",
            weak_password: "新密码未达到安全要求，请换一个更长、更难猜的密码。",
            reauthentication_needed: "请重新登录后再修改密码。",
          };
          if (messages[error.code]) throw new Error(messages[error.code]);
          if (error.status === 401) throw new Error("登录会话已失效，请重新登录后再修改密码。");
          if (error.status === 429) throw new Error("操作太频繁，请稍后再试。");
          throw error;
        }
      },
      async login({ email, password, keepSignedIn = false }) {
        try {
          const signedIn = await data.signIn(email.trim(), password);
          rememberUntil = keepSignedIn ? Date.now() + rememberFor : null;
          globalThis.localStorage?.removeItem(rememberedKey);
          remember(signedIn);
          await activate(signedIn);
          setStatus("");
        } catch (error) {
          if (session && !identity && (error.transient || error.status >= 500)) {
            restorePaused = true;
            setStatus("登录成功，暂时无法加载工作台。");
            return;
          }
          endSession();
          if (error.code === "invalid_credentials") throw new Error("邮箱或密码不正确。");
          throw error;
        }
      },
      async logout() {
        if (hasChanges() || writing) throw new Error("还有改动未同步，请等待同步或先导出备份再刷新。");
        try { await data.signOut(await token()); }
        finally { endSession(); }
      },
    },
    async start() {
      try {
        const stored = JSON.parse(globalThis.sessionStorage?.getItem(sessionKey) || "null");
        const remembered = readRemembered();
        const saved = stored || (remembered?.expiresAt > Date.now() && remembered.session);
        if (saved) {
          rememberUntil = stored ? null : remembered.expiresAt;
          setStatus("正在恢复登录…");
          try {
            await activate(saved);
          } catch (error) {
            if (!session || !(error.transient || error.status >= 500 || error.name === "TimeoutError")) throw error;
            await new Promise(resolve => setTimeout(resolve, 800));
            await activate(session);
          }
          setStatus("");
        } else if (remembered) {
          globalThis.localStorage?.removeItem(rememberedKey);
        }
      } catch (error) {
        if (session && (error.transient || error.status >= 500 || error.name === "TimeoutError")) {
          restorePaused = true;
          setStatus("暂时无法连接工作台，已保留登录信息。");
        } else {
          rememberUntil = null;
          remember(null);
          setStatus("暂未恢复登录，请重新登录。");
        }
      }
      globalThis.addEventListener("online", () => {
        if (restorePaused) globalThis.location.reload();
        else void refreshWorkspace();
      });
      globalThis.addEventListener("focus", refreshWorkspace);
      globalThis.addEventListener("pageshow", event => {
        if (event.persisted) void refreshWorkspace();
      });
      globalThis.document?.addEventListener?.("visibilitychange", () => {
        if (!globalThis.document.hidden) void refreshWorkspace();
      });
      globalThis.addEventListener("beforeunload", event => {
        if (hasChanges()) event.preventDefault();
      });
      globalThis.setInterval(() => {
        if (!globalThis.document.hidden) void refreshWorkspace();
      }, 4000);
    },
  };
}
