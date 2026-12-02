/**
 * 会话头「上传日志」按钮：把本会话日志一键存到本地并推到配置的 Git 仓库。
 * 与「反馈问题」（建 issue）分开：这里只管日志归档。
 */
import { useState } from "react";
import { Button } from "@deepseek-ai/dsh-client-ui-primitives";
import { uploadSessionLog } from "./transport.mjs";

const BTN = { fontSize: 12 };

export function UploadLogButton({ sessionId }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [ok, setOk] = useState(true);

  if (!sessionId) return null;

  async function run() {
    setBusy(true);
    setNote("");
    try {
      const data = await uploadSessionLog(sessionId);
      const state = data?.cloud?.state;
      if (state === "uploaded") {
        setOk(true);
        const count = data?.artifacts?.count;
        setNote(count ? `已上传（含 ${count} 个制品）` : "已上传");
      } else if (state === "local-only") {
        setOk(false);
        setNote(`已存本地（${data?.cloud?.message ?? "未配置仓库"}）`);
      } else {
        setOk(false);
        setNote(String(data?.cloud?.message ?? state ?? "已完成"));
      }
    } catch (error) {
      setOk(false);
      setNote(String(error?.message ?? error));
    } finally {
      setBusy(false);
    }
  }

  return <Button className="dsh-debug-log-upload" type="button" variant="ghost" size="sm"
    style={{ ...BTN, color: busy ? undefined : ok ? undefined : "var(--dsw-alias-label-error, #f85149)" }}
    title="把本会话日志存到本地并上传到配置的 Git 仓库"
    disabled={busy}
    onClick={run}>
    {busy ? "上传中…" : note || "上传日志"}
  </Button>;
}
