# 专注动作库（LeechBlock NG 分支）

这是 LeechBlock NG 的个人开发分支。Chrome 界面语言为简体中文时，设置、统计、强制锁定、临时解锁、规则诊断和右键菜单会显示中文。[上游 Chrome 项目](https://github.com/proginosko/LeechBlockNG-chrome)

本分支由 fangchenghao 独立维护。动作库支持为不同场景选择下一件事，本机 CLI 支持管理全天屏蔽清单。[隐私政策](PRIVACY.md) · [商店发布命令](webstore/README.md)

## 在桌面 Chrome 中使用

1. 克隆此仓库，或下载并解压 GitHub 上的 ZIP 文件。
2. 打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」。
3. 选择包含 `manifest.json` 的仓库目录，打开扩展的「设置」开始配置。

要沿用原版规则，可在原版的通用设置中导出文本文件，在中文版的「通用设置 → 导出与导入」中导入，然后点击「保存设置」。

本地开发时，在此目录执行 `git pull --ff-only` 获取更新，再到 `chrome://extensions` 点击本扩展的「重新加载」。更新前已打开的网页需要刷新一次，才能用上新版网页脚本。商店安装的扩展按各自的扩展 ID 接收更新。[Chrome 更新说明](https://developer.chrome.com/docs/webstore/update)

更改界面文字后，可运行 `python3 tests/test_localization.py` 检查翻译键、变量占位符和下拉选项的存储值。

## 给屏蔽页选动作

在内置屏蔽页或「设置 → 通用设置」点击「打开动作库」。可以添加自己的动作、写下第一步，再选它在当前场景的位置。每个场景最多显示一个主项和一个备选，替换下来的动作仍在库里。屏蔽页底部可以切换场景，插件会记住上次的选择。

首次使用时，「在家有琴」显示看书和练小提琴，「工作桌前」显示科研和看书。跑步 3000 米也已收入库。点击练琴卡片的「绑定练习录音」，选择自己电脑上的帕格尼尼选段或其他音频并保存。以后点击「播放录音」即可在屏蔽页听，也可以随时暂停。

动作、组合和录音保存在当前浏览器配置中。普通屏蔽组与本机 CLI 的全天屏蔽页共用这份动作库。

## 工作日全天屏蔽，周末限时放行

在同一个屏蔽组的「何时屏蔽」里点「全天」，勾选周一至周日，再开启「按星期分别设置时段」。周一到周五沿用默认时段，周六和周日改为「仅在指定时段放行」，分别填写想开放的时间并保存。例如周六填 `18:00-20:00`，周日填 `10:00-11:00,19:00-20:00`。到了结束时间，这个屏蔽组恢复拦截。要让已打开的网页也在结束时被拦截，可勾选「满足屏蔽条件时立即拦截已经打开的页面」。

每天也可以单独选择要屏蔽的时段。未勾选的日期跳过该组的时段和时长限制。其他屏蔽组和本机 CLI 全天清单会独立生效。

## 让本机 agent 管理全天屏蔽

1.8.0.2 新增可选的本机 CLI。安装后，在「通用设置 → 本机命令行」点「启用本机 CLI」，允许当前系统用户的程序管理一份独立的全天屏蔽清单。每条域名规则同时覆盖子域名。添加后可用 `check` 核对，原有屏蔽组仍按各自的时间和例外规则生效。[安装与使用](agent-harness/cli_anything/leechblock/README.md)

```sh
leechblock --json block bilibili.com
leechblock --json check live.bilibili.com
leechblock --json list
leechblock --json unblock bilibili.com
```

## 上游项目

[![Awesome Humane Tech](https://raw.githubusercontent.com/humanetech-community/awesome-humane-tech/main/humane-tech-badge.svg?sanitize=true)](https://github.com/humanetech-community/awesome-humane-tech)

LeechBlock NG (Next Generation) is a simple productivity tool designed to block those time-wasting sites that can suck the life out of your working day. All you need to do is specify which sites to block and when to block them.

**Author:** James Anderson

**Contributors:** Dario Kolac (graphics) & Robert Gützkow (graphics)

本分支在 `jquery-ui/` 中附带运行界面所需的 jQuery UI 1.14.2、jQuery 3.7.1 和相应许可证。[jQuery UI 官方发行包](https://jqueryui.com/resources/download/jquery-ui-1.14.2.zip)

**Policy on PRs:** I'm happy to consider PRs, but unless they're relatively simple (e.g., bug fixes or UI tweaks) it will take me some time to review and test them, and even then I may decide not to approve them. Please understand that LeechBlock is just a hobby for me, and I have very little time even to develop my own code, never mind other people's code! If you want to fork LeechBlock and release your own version, you're more than welcome.
