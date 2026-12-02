# dsh-debug-log

DeepSeek Harness 的**会话调试日志与问题反馈**插件，独立于任何业务插件（例如 PPT）：

- **一键反馈**：会话头「反馈问题」按钮，把本会话日志、调用链、截图打包成 issue 推到 Git 仓库（Gitee / GitHub），没配仓库就只存本地。
- **调试工作台**：会话内一个独立面板，分「报告 / 配置 / 历史」三块——看调用链统计与失败调用、改配置、翻最近上报记录。
- **双重配置**：行配置 / `config.json` 优先，缺项自动回落到 DSH 凭据域 refs，最后使用默认值；缺项只提示，不影响插件运行。
- **可选结合其它插件**：检测到 `pptDebugExtras` 服务（由 PPT 插件提供）时，自动把「改稿时间线」和「交付记录」放进反馈包；没有就不传。

## 安装

```bash
npm pack            # 产出 dsh-debug-log-0.1.0.tgz
dsh plugin add ./dsh-debug-log-0.1.0.tgz
```

安装后 `dsh web` 重启一次，会话头出现「反馈问题」，会话视图多一个「调试工作台」，设置页出现「调试日志与反馈」。

## 配置

优先级：**行配置 > `config.json` > 环境变量 > DSH 凭据域 refs > 默认**。

| 字段 | 环境变量 | 凭据 ref | 默认 |
|---|---|---|---|
| 仓库类型 | `DSH_DEBUG_LOG_PROVIDER` | `DSH_DEBUG_LOG_PROVIDER` | `none` |
| 仓库 | `DSH_DEBUG_LOG_REPO` | `DSH_DEBUG_LOG_REPO` | 空 |
| 分支 | `DSH_DEBUG_LOG_BRANCH` | `DSH_DEBUG_LOG_BRANCH` | `main` |
| 路径前缀 | `DSH_DEBUG_LOG_PREFIX` | `DSH_DEBUG_LOG_PREFIX` | `debug-log` |
| 令牌 | `DSH_DEBUG_LOG_TOKEN` | `DSH_DEBUG_LOG_TOKEN` | 空 |
| 提出人 | `DSH_DEBUG_LOG_USER` | `DSH_DEBUG_LOG_USER` | 公网 IP |
| AI 分析 | `DSH_DEBUG_LOG_AI=1` | `DSH_DEBUG_LOG_AI` | 关闭 |
| 本地目录 | `DSH_DEBUG_LOG_DIR` | — | `$DSH_HOME` |

旧名（`PPT_DEBUG_*`、`PPT_DEBUG_GIT_TOKEN`）仍可读，写入一律用新名。

分发者可以只在 `.credentials.yaml` 里预置默认，用户一端零配置即可上报：

```yaml
refs:
  DSH_DEBUG_LOG_PROVIDER: gitee
  DSH_DEBUG_LOG_REPO: your-org/debug-logs
  DSH_DEBUG_LOG_BRANCH: master
  DSH_DEBUG_LOG_PREFIX: debug-log
  DSH_DEBUG_LOG_TOKEN: <仓库写权限 token>
```

## 宿主路由

| 路由 | 作用 |
|---|---|
| `POST /api/debug-log-issue` | 提交反馈（描述 + 类型 + 可选截图），建 issue 并上传 `feedback.zip` |
| `GET/POST /api/debug-log-config` | 读取 / 保存配置（token 只写凭据域，不回显） |
| `GET/POST /api/debug-log-shot` | 截 DSH 窗口图，供 UI 类问题附证据 |
| `GET /api/debug-log-report?sessionId=` | 本会话调用链统计、失败调用、可选时间线与交付记录 |
| `GET /api/debug-log-history?limit=` | 本机最近上报记录（本地归档目录） |

## 与 PPT 插件的关系

- 本插件不依赖 PPT：没有 PPT 时，反馈只带日志、调用链、截图；
- 装了 PPT 插件后，PPT 侧 `ctx.provide("pptDebugExtras", ...)` 提供 `timeline()` / `deliveries()`，本插件自动把它们打进 `feedback.zip`（`timeline.md`、`deliveries.json`）。

## 测试

```bash
npm test
```
