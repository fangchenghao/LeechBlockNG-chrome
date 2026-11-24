# LeechBlock 本机 CLI

需要 Python 3.10 以上、macOS 或 Linux 桌面版 Chrome，以及该分支的 1.8.0.2 或更新版本。从扩展源码根目录运行以下命令，把 Python 环境放在扩展目录旁边。

```sh
python3 -m venv ../.leechblock-cli
../.leechblock-cli/bin/python -m pip install ./agent-harness
source ../.leechblock-cli/bin/activate
leechblock install-host --extension-id 扩展ID
```

在 `chrome://extensions` 查看已安装扩展的 ID，替换上面的「扩展ID」。本机注册只允许这个 ID。使用自定义 Chrome 用户数据目录时，给 `install-host` 加上 `--user-data-dir 路径`。Chrome 使用注册目录中的独立通信程序，Python 工程可以放在「文稿」中。

在 Chrome 重新加载扩展，进入「通用设置 → 本机命令行」，点击「启用本机 CLI」并允许 Chrome 的权限请求。看到「已连接」即可运行命令。Chrome 使用已有网页的访问许可拦截主页面，勾选的原有屏蔽组继续独立运行。

```sh
leechblock status
leechblock block bilibili.com youtube.com youku.com
leechblock check live.bilibili.com
leechblock list
leechblock unblock bilibili.com
```

域名自动覆盖子域名。命令行清单每天全天生效。启用连接后，当前操作系统账号下的本机程序可以管理这份清单。可在同一设置页逐项移除规则或断开连接。断开后，Chrome 继续执行已保存的规则。

自动化脚本可将 `--json` 放在子命令前。`block` 和 `unblock` 接受 `--dry-run`。输入 `leechblock` 可在终端中交互使用。`leechblock profiles` 会列出已连接的浏览器配置，多个配置同时在线时，用 `--profile 标识` 指定目标。需要卸载本机通信程序时，先断开连接，再移除 `install-host` 输出的注册文件及旁边同名的 `.pyz`。

## 验证

在上面的 Python 环境中安装 `pytest`，把 `LEECHBLOCK_TEST_CHROME` 指向 Chrome for Testing 可执行文件。从仓库根目录运行 `CLI_ANYTHING_FORCE_INSTALLED=1 python -m pytest agent-harness/cli_anything/leechblock/tests`。浏览器测试在独立配置和本机测试站点中进行。

交互终端外观使用 CLI-Anything 的 ReplSkin，附带 Apache 2.0 许可证。[CLI-Anything](https://github.com/HKUDS/CLI-Anything)
