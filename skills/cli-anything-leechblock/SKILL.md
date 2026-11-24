---
name: cli-anything-leechblock
description: 在用户授权的本机 Chrome 中，通过 leechblock CLI 添加、撤销或核对全天屏蔽域名。适用于 LeechBlock NG 中文分支的独立命令行清单。
---

# 管理 Chrome 全天屏蔽清单

运行 `leechblock --json status` 确认扩展在线。若已连接多个 Chrome 配置，用 `leechblock --json profiles` 列出，再将 `--profile 标识` 写在子命令前。

```sh
leechblock --json list
leechblock --json block bilibili.com youtube.com youku.com --dry-run
leechblock --json block bilibili.com youtube.com youku.com
leechblock --json check live.bilibili.com
leechblock --json unblock bilibili.com
```

传入完整域名。`block` 包含该域名及其子域名，每天全天生效。`unblock` 移除列出的条目。若另有父域名规则或普通屏蔽组限制，网页仍可能被拦截。`check` 的 `blockedByAgent` 和 `matched` 描述命令行清单的匹配结果。

写入后可用 `list` 或 `check` 核对。重复命令具有幂等性，`changed` 为空表示清单已经满足要求。命令失败返回非零退出码，JSON 包含 `error`。连接中断时核对结果后再试。

普通窗口中，扩展「通用设置 → 本机命令行」负责授权。首次安装运行 `leechblock install-host --extension-id 扩展ID`，然后由用户点击「启用本机 CLI」。规则保存在 Chrome，断开命令行后仍然生效。
