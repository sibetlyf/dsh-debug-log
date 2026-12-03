/**
 * 会话头「上传日志」按钮：把本会话日志一键存到本地并推到配置的 Git 仓库。
 * 与「反馈问题」（建 issue）分开：这里只管日志归档。
 * 上传耗时，点击后交给后台任务，会话头进度环显示结果。
 */
import { useState } from "react";
import { Button } from "@deepseek-ai/dsh-client-ui-primitives";
import { startJob } from "./jobs.js";
import { uploadSessionLog } from "./transport.mjs";

export function UploadLogButton({ sessionId }) {
  const [note, setNote] = useState("");

  if (!sessionId) return null;

  function run() {
    setNote("后台处理中…");
    startJob({
      label: "上传日志",
      run: () => uploadSessionLog(sessionId),
      successText: (data) => {
        const state = data?.cloud?.state;
        if (state === "uploaded") {
          const count = data?.artifacts?.count;
          return count ? `已上传（含 ${count} 个制品）` : "已上传";
        }
        return `已存本地：${data?.cloud?.message ?? "未配置仓库"}`;
      },
    });
    setTimeout(() => setNote(""), 2500);
  }

  return <Button className="dsh-debug-log-upload" type="button" variant="ghost" size="sm"
    style={{ fontSize: 12 }}
    title="把本会话日志存到本地并上传到配置的 Git 仓库"
    onClick={run}>
    {note || "上传日志"}
  </Button>;
}
