/**
 * 设置页「调试日志与反馈」卡片：仓库类型 / 仓库 / 分支 / 目录前缀 / 令牌 / 本地目录。
 * 只读写宿主 /api/debug-log-config；令牌保存后不再回显，只显示「已配置」。
 */
import { useEffect, useState } from "react";
import { loadConfig, loadHistory, saveConfig } from "./transport.mjs";

const EMPTY = { provider: "none", repo: "", branch: "main", prefix: "debug-log", dir: "", apiBase: "", userName: "", aiAnalysis: false };

const S = {
  card: { listStyle: "none", border: "1px solid var(--dsw-alias-border-l2, #2a323d)", borderRadius: 12, padding: 16, margin: "8px 0" },
  title: { margin: 0, fontSize: 15, fontWeight: 600, color: "var(--dsw-alias-label-primary, #e6edf3)" },
  desc: { margin: "4px 0 12px", fontSize: 13, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", lineHeight: 1.5 },
  field: { display: "grid", gap: 6, padding: "8px 0" },
  label: { fontSize: 13, color: "var(--dsw-alias-label-primary, #e6edf3)" },
  control: {
    boxSizing: "border-box", width: "100%", height: 34, padding: "0 12px", font: "inherit", fontSize: 13,
    border: "1px solid var(--dsw-alias-border-l2, #2a323d)", borderRadius: 8,
    background: "var(--dsw-alias-bg-layer-3, #161b22)", color: "var(--dsw-alias-label-primary, #e6edf3)",
  },
  hint: { margin: 0, fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", lineHeight: 1.5 },
  footer: { display: "flex", alignItems: "center", gap: 10, paddingTop: 12 },
  btn: { appearance: "none", cursor: "pointer", font: "inherit", fontSize: 13, padding: "5px 14px", borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #2a323d)", background: "none", color: "var(--dsw-alias-label-secondary, #9aa7b4)" },
  btnPrimary: { background: "var(--dsw-alias-label-primary, #e6edf3)", color: "var(--dsw-alias-bg-layer-3, #161b22)", borderColor: "transparent" },
  ok: { fontSize: 12, color: "var(--dsw-alias-label-success, #3fb950)" },
  fail: { fontSize: 12, color: "var(--dsw-alias-label-error, #f85149)" },
};

async function call(method, body) {
  return method === "GET" ? loadConfig() : saveConfig(body);
}

function HistoryList() {
  const [items, setItems] = useState(null);
  useEffect(() => {
    let live = true;
    loadHistory(8)
      .then((data) => { if (live) setItems(Array.isArray(data?.items) ? data.items : []); })
      .catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, []);
  if (!items) return null;
  return <div style={{ borderTop: "1px solid var(--dsw-alias-border-l2, #2a323d)", marginTop: 12, paddingTop: 10 }}>
    <span style={S.label}>最近上报</span>
    {items.length === 0
      ? <p style={{ ...S.hint, marginTop: 6 }}>还没有上报记录。提交反馈或上传日志后，这里会出现时间、标题与状态。</p>
      : <div style={{ marginTop: 6 }}>
        {items.map((item) => <div key={`${item.day}-${item.folder}`} style={{
          display: "flex", gap: 10, fontSize: 12, padding: "4px 0", color: "var(--dsw-alias-label-secondary, #9aa7b4)",
        }}>
          <span style={{ opacity: 0.7 }}>{item.day}</span>
          <span style={{ color: "var(--dsw-alias-label-primary, #e6edf3)" }}>{item.title || item.folder}</span>
          <span>{item.kind}</span>
          <span style={{ fontFamily: "Consolas, monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {item.issue?.url ?? item.state}
          </span>
        </div>)}
      </div>}
  </div>;
}

export function DebugConfigCard() {
  const [form, setForm] = useState(EMPTY);
  const [hasToken, setHasToken] = useState(false);
  const [tokenSource, setTokenSource] = useState("none");
  const [credentialsAvailable, setCredentialsAvailable] = useState(false);
  const [token, setToken] = useState("");
  const [warnings, setWarnings] = useState([]);
  const [fromCredentials, setFromCredentials] = useState([]);
  const [msg, setMsg] = useState("");
  const [okMsg, setOkMsg] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    call("GET")
      .then((data) => {
        if (!live || !data) return;
        setForm({
          provider: data.provider || "none",
          repo: data.repo || "",
          branch: data.branch || "main",
          prefix: data.prefix || "debug-log",
          dir: data.dir || "",
          apiBase: data.apiBase || "",
          userName: data.userName || "",
          aiAnalysis: Boolean(data.aiAnalysis),
        });
        setHasToken(Boolean(data.hasToken));
        setTokenSource(data.tokenSource || "none");
        setCredentialsAvailable(Boolean(data.credentialsAvailable));
        setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
        setFromCredentials(Array.isArray(data.effectiveFromCredentials) ? data.effectiveFromCredentials : []);
      })
      .catch((error) => { if (live) { setMsg(String(error?.message ?? error)); setOkMsg(false); } });
    return () => { live = false; };
  }, []);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function save() {
    setBusy(true);
    setMsg("");
    try {
      const payload = {
        debugProvider: form.provider,
        debugRepo: form.repo,
        debugBranch: form.branch,
        debugPathPrefix: form.prefix,
        debugDir: form.dir,
        debugApiBase: form.apiBase,
        debugUserName: form.userName,
        debugAiAnalysis: Boolean(form.aiAnalysis),
      };
      if (token.trim()) payload.debugToken = token.trim();
      const data = await call("POST", payload);
      setHasToken(Boolean(data?.hasToken));
      setTokenSource(data?.tokenSource || "none");
      setCredentialsAvailable(Boolean(data?.credentialsAvailable));
      setWarnings(Array.isArray(data?.warnings) ? data.warnings : []);
      setFromCredentials(Array.isArray(data?.effectiveFromCredentials) ? data.effectiveFromCredentials : []);
      setToken("");
      const savedTo = data?.tokenSavedTo === "credentials" ? "，令牌已存入 DSH 凭据域"
        : data?.tokenSavedTo === "config" ? "，令牌暂存本地文件（凭据服务不可用）" : "";
      setMsg(form.provider === "none" ? `已保存：只存本地${savedTo}` : `已保存：${data.repo}@${data.branch}${savedTo}`);
      setOkMsg(true);
    } catch (error) {
      setMsg(String(error?.message ?? error));
      setOkMsg(false);
    } finally {
      setBusy(false);
    }
  }

  return <li style={S.card}>
    <h3 style={S.title}>调试日志与反馈</h3>
    <p style={S.desc}>会话头「反馈问题」按钮与「调试工作台」共用这套设置：把该会话的日志、调用链、截图推到这里的仓库；不填仓库就只存本地。</p>

    <div style={S.field}>
      <span style={S.label}>仓库类型</span>
      <select style={S.control} value={form.provider} onChange={set("provider")}>
        <option value="none">仅本地（不上传）</option>
        <option value="github">GitHub</option>
        <option value="gitee">Gitee</option>
      </select>
    </div>

    {form.provider !== "none" && <>
      <div style={S.field}>
        <span style={S.label}>仓库（owner/repo）</span>
        <input style={S.control} value={form.repo} placeholder="your-org/debug-logs" onChange={set("repo")} />
      </div>
      <div style={S.field}>
        <span style={S.label}>分支</span>
        <input style={S.control} value={form.branch} placeholder="main" onChange={set("branch")} />
      </div>
      <div style={S.field}>
        <span style={S.label}>目录前缀</span>
        <input style={S.control} value={form.prefix} placeholder="debug-log" onChange={set("prefix")} />
      </div>
      <div style={S.field}>
        <span style={S.label}>访问令牌</span>
        <input style={S.control} type="password" value={token} onChange={(event) => setToken(event.target.value)}
          placeholder={hasToken ? "已配置（留空不改）" : "仓库写权限 token"} />
        <p style={S.hint}>
          {tokenSource === "credentials"
            ? "已存入 DSH 凭据域（ref：DSH_DEBUG_LOG_TOKEN），config.json 里不再保存明文。"
            : tokenSource === "env"
              ? "当前由环境变量 DSH_DEBUG_LOG_TOKEN 提供；在这里填一次可改存到 DSH 凭据域。"
              : tokenSource === "config"
                ? "⚠ 目前仍是旧方式：明文存在本机 config.json。重新填一次并保存即可迁到 DSH 凭据域。"
                : credentialsAvailable
                  ? "保存后会写入 DSH 凭据域（ref：DSH_DEBUG_LOG_TOKEN），不回显、不写进 config.json。"
                  : "当前宿主的凭据服务不可用，只能暂存本机 config.json（0600）。"}
        </p>
      </div>
    </>}

    <div style={S.field}>
      <span style={S.label}>提交人标识</span>
      <input style={S.control} value={form.userName} placeholder="留空自动用本机公网 IP" onChange={set("userName")} />
      <p style={S.hint}>issue 正文里的「提出人」用这个值；留空时自动取公网 IP（拿不到就用局域网 IP），便于区分是谁提的。</p>
    </div>

    <div style={S.field}>
      <span style={S.label}>本地目录</span>
      <input style={S.control} value={form.dir} placeholder="$DSH_HOME" onChange={set("dir")} />
      <p style={S.hint}>日志按 &lt;日期&gt;/&lt;会话名称_session_id&gt;/ 存到这里。</p>
    </div>

    <div style={S.field}>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
        <input type="checkbox" checked={Boolean(form.aiAnalysis)}
          onChange={(event) => setForm((prev) => ({ ...prev, aiAnalysis: event.target.checked }))} />
        AI 分析（默认关闭）
      </label>
      <p style={S.hint}>
        开启后，提交反馈会异步调用 DSH 会话同一默认模型，生成「现象 / 可能原因 / 证据 / 建议排查」，上传为 analysis.md 并回到 issue 里评论。也可以只上调用链 tool-chain.md，不开 AI。
      </p>
    </div>

    {warnings.length > 0 && <div style={{
      margin: "10px 0 0", padding: "8px 10px", borderRadius: 8, fontSize: 12, lineHeight: 1.6,
      border: "1px solid rgba(210,153,34,.5)", background: "rgba(210,153,34,.12)",
      color: "var(--dsw-alias-label-primary, #e6edf3)",
    }}>
      <strong>配置不完整（不影响插件运行，只影响上传）：</strong>
      <ul style={{ margin: "4px 0 0 18px", padding: 0 }}>
        {warnings.map((warning) => <li key={warning}>{warning}</li>)}
      </ul>
      <p style={{ margin: "4px 0 0", opacity: 0.8 }}>
        也可以由分发者预置在 DSH 凭据域：DSH_DEBUG_LOG_PROVIDER / REPO / BRANCH / PREFIX / GIT_TOKEN / USER / AI。
      </p>
    </div>}

    {fromCredentials.length > 0 && <p style={{ ...S.hint, marginTop: 8 }}>
      以下项当前来自 DSH 凭据域（本机 config 未设置）：{fromCredentials.join("、")}
    </p>}

    <div style={S.footer}>
      <button type="button" style={{ ...S.btn, ...S.btnPrimary, opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={save}>
        {busy ? "保存中…" : "保存"}
      </button>
      {msg && <span style={okMsg ? S.ok : S.fail}>{msg}</span>}
    </div>

    <HistoryList />
  </li>;
}

export function apply(ctx) {
  ctx.effect(() => ctx.slots.inject("plugins.item", () => ctx.slots.register({
    name: "plugins.item",
    id: "dsh-debug-log/config",
    order: 60,
    label: "调试日志与反馈",
  }, DebugConfigCard)));
}
