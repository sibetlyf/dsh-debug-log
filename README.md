# dsh-debug-log

DeepSeek Harness 的**会话调试日志与问题反馈**插件，独立于任何业务插件（例如 PPT）：

- **一键反馈**：会话头「反馈问题」按钮，把本会话日志、调用链、截图打包成 issue 推到 Git 仓库（Gitee / GitHub），没配仓库就只存本地。
- **调试工作台**：会话内一个独立面板，分「报告 / 配置 / 历史」三块——看调用链统计与失败调用、改配置、翻最近上报记录。
- **默认配置写在 patch 里**：`cordis.patch.yml` 中本插件那一行的 `config` 就是分发默认值；不需要凭据服务。
- **可选结合其它插件**：会话里出现 PPT 工具调用（或宿主提供 `pptDebugExtras`）时，自动把「改稿时间线」和「交付记录」放进反馈包；没有就不传。

## 安装

从私有镜像源安装（推荐）：

```bash
dsh plugin --profile web add @cmjt/dsh-debug-log
```

或本地 tgz：

```bash
npm pack            # 产出 cmjt-dsh-debug-log-0.1.0.tgz
dsh plugin add ./cmjt-dsh-debug-log-0.1.0.tgz
```

安装后 `dsh web` 重启一次，会话头出现「反馈问题」，会话视图多一个「调试工作台」，设置页出现「调试日志与反馈」。

## 配置（patch 优先）

优先级：**`cordis.patch.yml` 本行 config > `config.json` > 环境变量 > 内置默认**。

分发默认值写在 dsh 的 `cordis.patch.yml` 里（本插件那一行）：

```yaml
- insert:
    - id: debug-log
      name: dsh-debug-log
      config:
        debugProvider: gitee
        debugRepo: your-org/debug-logs
        debugBranch: master
        debugPathPrefix: debug-log
        debugToken: <仓库写权限 token>
        debugAiAnalysis: false
```

工作台/设置卡片里保存的值写入本机 `$DSH_HOME/debug-log/config.json`（0600），只覆盖本机，不动 patch。

| 字段 | 环境变量 | 默认 |
|---|---|---|
| 仓库类型 `debugProvider` | `DSH_DEBUG_LOG_PROVIDER` | `none` |
| 仓库 `debugRepo` | `DSH_DEBUG_LOG_REPO` | 空 |
| 分支 `debugBranch` | `DSH_DEBUG_LOG_BRANCH` | `main` |
| 路径前缀 `debugPathPrefix` | `DSH_DEBUG_LOG_PREFIX` | `debug-log` |
| 令牌 `debugToken` | `DSH_DEBUG_LOG_TOKEN` | 空 |
| 提出人 `debugUserName` | `DSH_DEBUG_LOG_USER` | 公网 IP |
| AI 分析 `debugAiAnalysis` | `DSH_DEBUG_LOG_AI=1` | 关闭 |
| 本地目录 `debugDir` | `DSH_DEBUG_LOG_DIR` | `$DSH_HOME` |

缺项只在设置卡片里给黄条提示（不影响插件运行），提交时会降级为「只存本地」。

## 宿主路由

| 路由 | 作用 |
|---|---|
| `POST /api/debug-log-issue` | 提交反馈（描述 + 类型 + 可选截图），建 issue 并上传 `feedback.zip` |
| `GET/POST /api/debug-log-config` | 读取 / 保存配置（token 不回显） |
| `GET/POST /api/debug-log-shot` | 截 DSH 窗口图，供 UI 类问题附证据 |
| `GET /api/debug-log-report?sessionId=` | 本会话调用链统计、失败调用、可选时间线与交付记录 |
| `GET /api/debug-log-history?limit=` | 本机最近上报记录（本地归档目录） |

## 与 PPT 插件的关系

- 本插件不依赖 PPT：没有 PPT 时，反馈只带日志、调用链、截图；
- 有 PPT 痕迹时（`write_outline` / `update_pages` / `export_deck` 等工具调用），额外打包 `timeline.md`（改稿时间线）与 `deliveries.json`（交付记录，读 `$DSH_HOME/ppt-workflow/deliveries.json`）。

## 测试

```bash
npm test
```
