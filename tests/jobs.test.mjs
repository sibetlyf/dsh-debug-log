import test from "node:test";
import assert from "node:assert/strict";
import { dismiss, list, startJob } from "../client/jobs.js";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("后台任务：完成后进度 100、状态 done，并保留结果", async () => {
  const id = startJob({
    label: "提交反馈",
    run: async () => ({ issue: { url: "https://example.test/1" } }),
    successText: (result) => `已提交 ${result.issue.url}`,
  });
  const running = list().find((job) => job.id === id);
  assert.equal(running.state, "running");
  assert.ok(running.progress > 0 && running.progress < 100);

  await wait(20);
  const done = list().find((job) => job.id === id);
  assert.equal(done.state, "done");
  assert.equal(done.progress, 100);
  assert.match(done.text, /已提交/u);
  dismiss(id);
  assert.equal(list().length, 0);
});

test("后台任务：失败时保留错误原因，不抛出", async () => {
  const id = startJob({ label: "上传日志", run: async () => { throw new Error("HTTP 400 文件新建失败"); } });
  await wait(20);
  const failed = list().find((job) => job.id === id);
  assert.equal(failed.state, "failed");
  assert.match(failed.error, /400/u);
  dismiss(id);
});
