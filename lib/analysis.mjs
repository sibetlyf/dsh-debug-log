/**
 * 反馈的 AI 排查建议：用 DSH 内置模型（与会话同一个默认模型）读描述 + 调用链，
 * 产出一份「现象 / 可能原因 / 证据 / 建议排查步骤」的 markdown。
 *
 * 默认关闭，由设置里的「AI 分析」开关打开；失败只记录原因，不影响 issue 本身。
 */

function routeOf(ctx) {
  try {
    const adm = ctx?.get?.("agentDefaultModel");
    const selection = adm && typeof adm.currentSelection === "function" ? adm.currentSelection() : null;
    if (selection?.provider && selection?.model) return { provider: selection.provider, model: selection.model };
  } catch { /* 没有默认模型就交给 llm.stream 自己选 */ }
  return null;
}

const SYSTEM = [
  "你是 DSH PPT 插件的问题定位助手。输入是一次用户反馈：问题描述、问题类型、调用链摘要（工具名、参数摘要、成功/失败、返回摘要）。",
  "输出中文 markdown，严格四段，简洁可执行：## 现象、## 可能原因（按可能性排序，最多 3 条）、## 证据（引用调用链里的具体工具与步骤）、## 建议排查步骤（编号，最多 4 条）。",
  "只依据给定材料推断；材料不足时明确说「证据不足」，不要编造日志、文件内容或结论。不超过 400 字。",
].join("\n");

export async function analyzeIssue({ ctx, description, kind, toolChain, version, timeoutMs = 120_000 }) {
  const llm = ctx?.get?.("llm");
  if (!llm || typeof llm.stream !== "function") throw new Error("当前环境没有可用的模型服务（ctx.llm）");

  let createUserMessage;
  let BlockAssembler;
  try {
    ({ createUserMessage, BlockAssembler } = await import("@deepseek-ai/dsh-llm"));
  } catch {
    throw new Error("无法加载 @deepseek-ai/dsh-llm，AI 分析不可用");
  }

  const prompt = [
    `问题类型：${kind === "ui" ? "UI 问题" : "流程问题"}`,
    `插件版本：${version}`,
    "",
    "问题描述：",
    description,
    "",
    "调用链摘要：",
    toolChain || "（无）",
  ].join("\n");

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(new Error("分析超时")), timeoutMs) : null;
  try {
    const options = {
      messages: [createUserMessage({ content: [{ type: "text", text: prompt }] })],
      system: SYSTEM,
      maxTokens: 1200,
      ...(routeOf(ctx) ?? {}),
      ...(controller ? { signal: controller.signal } : {}),
    };
    const assembler = new BlockAssembler();
    for await (const chunk of llm.stream(options)) assembler.push(chunk);
    const finish = assembler.finish;
    if (finish && finish.kind === "error") throw new Error(finish.error?.message ?? "模型返回错误");
    const text = assembler.blocks().filter((block) => block.type === "text").map((block) => block.text).join("\n").trim();
    if (!text) throw new Error("模型没有返回内容");
    return text;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
