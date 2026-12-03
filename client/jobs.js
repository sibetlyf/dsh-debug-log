/**
 * 后台任务：反馈提交 / 日志上传这类耗时动作放到这里跑，界面只显示一个小进度环。
 * 关掉弹窗不会中断任务（Promise 继续在页面里跑），完成后保留结果直到用户看过或超时。
 */
const listeners = new Set();
const jobs = new Map();
let seq = 0;

function emit() {
  for (const listener of listeners) {
    try { listener(list()); } catch { /* 单个订阅出错不影响其它 */ }
  }
}

export function subscribe(listener) {
  listeners.add(listener);
  listener(list());
  return () => listeners.delete(listener);
}

export function list() {
  return [...jobs.values()].sort((a, b) => a.startedAt - b.startedAt);
}

export function running() {
  return list().filter((job) => job.state === "running");
}

/** 进度只在 0..90 之间“模拟推进”，真正完成时跳到 100，避免假装知道服务端进度。 */
function scheduleAdvance(id) {
  const timer = setInterval(() => {
    const job = jobs.get(id);
    if (!job || job.state !== "running") { clearInterval(timer); return; }
    const remaining = 90 - job.progress;
    if (remaining <= 0) return;
    job.progress = Math.min(90, job.progress + Math.max(1, Math.round(remaining * 0.12)));
    emit();
  }, 600);
  return timer;
}

/**
 * @param {object} args
 * @param {string} args.label 显示名，例如「反馈问题」
 * @param {() => Promise<any>} args.run 真正的工作
 * @param {(result:any) => string} [args.successText]
 */
export function startJob({ label, run, successText }) {
  seq += 1;
  const id = `job-${Date.now()}-${seq}`;
  const job = {
    id, label, progress: 4, state: "running", startedAt: Date.now(),
    finishedAt: 0, result: null, error: "", text: "",
  };
  jobs.set(id, job);
  emit();
  const timer = scheduleAdvance(id);

  Promise.resolve()
    .then(run)
    .then((result) => {
      clearInterval(timer);
      job.progress = 100;
      job.state = "done";
      job.finishedAt = Date.now();
      job.result = result ?? null;
      job.text = successText ? successText(job.result) : "已完成";
      emit();
      setTimeout(() => dismiss(id), 15000);
    })
    .catch((error) => {
      clearInterval(timer);
      job.progress = 100;
      job.state = "failed";
      job.finishedAt = Date.now();
      job.error = String(error?.message ?? error);
      emit();
      setTimeout(() => dismiss(id), 30000);
    });

  return id;
}

export function dismiss(id) {
  jobs.delete(id);
  emit();
}
