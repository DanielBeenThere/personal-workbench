import { publishableKey, supabaseUrl } from "./cloud-config.js?v=v1.13.5";

const workspacePath = "/rest/v1/workbench_workspaces";

export function createCloudData(fetcher = globalThis.fetch) {
  async function request(path, { token, method = "GET", body, representation = false, timeout = 15000 } = {}) {
    const headers = { apikey: publishableKey };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (representation) headers.Prefer = "return=representation";
    let response, data;
    const signal = AbortSignal.timeout(timeout);
    try {
      response = await fetcher(new URL(path, supabaseUrl), {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
      data = response.status === 204 ? null : await response.json();
    } catch (cause) {
      const timeoutError = signal.aborted || cause.name === "TimeoutError";
      if (!timeoutError && !(cause instanceof TypeError) && !(response?.status >= 500)) throw cause;
      const error = new Error(timeoutError ? "连接超时，请检查网络后重试。" : "暂时无法连接工作台，请稍后重试。", { cause });
      error.transient = true;
      throw error;
    }
    if (!response.ok) {
      const error = new Error(data?.message || data?.msg || data?.error || "工作台服务暂时不可用。");
      error.status = response.status;
      error.code = data?.code || data?.error_code;
      throw error;
    }
    return data;
  }
  const workspaceQuery = (userId, receiptOnly = false) => `${workspacePath}?user_id=eq.${encodeURIComponent(userId)}&select=${receiptOnly ? "revision,last_write_id" : "revision,snapshot,last_write_id"}`;
  async function authToken(grantType, body) {
    const session = await request(`/auth/v1/token?grant_type=${grantType}`, { method: "POST", body });
    session.expires_at ??= Math.floor(Date.now() / 1000) + session.expires_in;
    return session;
  }

  return {
    async loadChats(owner,token){
      const rows=[];
      let after='';
      while(true){
        const page=await request('/rest/v1/workbench_chats?select=id,messages,updatedAt:updated_at_ms&user_id=eq.'+encodeURIComponent(owner)+'&order=id.asc&limit=50'+after,{token});
        if(!page.length)return rows;
        rows.push(...page);
        after='&id=gt.'+encodeURIComponent(page.at(-1).id);
      }
    },
    saveChats(entries,token){
      return request('/rest/v1/rpc/save_workbench_chats',{method:'POST',body:{entries},token});
    },
    agentRequest(action, token, body) {
      return request("/functions/v1/workbench-mcp/manage/"+action, {token, method:"POST", body});
    },
    outlookRequest(action, token, body) {
      return request("/functions/v1/workbench-outlook/"+action, {token, method:"POST", body, timeout:55000});
    },
    modelRequest(action, token, init) {
      return fetcher(new URL(`/functions/v1/workbench-deepseek/${action}`, supabaseUrl), {
        ...init,
        headers: { ...init.headers, apikey: publishableKey, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(145000),
      });
    },
    signIn(email, password) {
      return authToken("password", { email, password });
    },
    changePassword(token, currentPassword, newPassword) {
      return request("/auth/v1/user", {
        method: "PUT", token, body: { current_password: currentPassword, password: newPassword },
      });
    },
    refresh(refreshToken) {
      return authToken("refresh_token", { refresh_token: refreshToken });
    },
    sessionActive(token) {
      return request("/rest/v1/rpc/workbench_session_active",{method:"POST",token,body:{}});
    },
    signOutEverywhere(token) {
      return request("/auth/v1/logout?scope=global",{method:"POST",token});
    },
    signOut(token) {
      return request("/auth/v1/logout?scope=local", { method: "POST", token });
    },
    async load(userId, token, afterRevision) {
      const [row] = await request(workspaceQuery(userId) + (Number.isInteger(afterRevision) ? "&revision=gt." + afterRevision : ""), { token });
      return row ?? null;
    },
    async create(userId, snapshot, token) {
      const [row] = await request(workspacePath, {
        method: "POST", token, representation: true, body: { user_id: userId, snapshot },
      });
      return row;
    },
    async save(userId, revision, snapshot, writeId, token, receiptOnly = false) {
      const query = workspaceQuery(userId, receiptOnly);
      const [row] = await request(`${query}&revision=eq.${revision}`, {
        method: "PATCH", token, representation: true, timeout: 30000,
        body: { revision: revision + 1, snapshot, last_write_id: writeId },
      });
      return row ?? null;
    },
  };
}
