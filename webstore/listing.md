# Chrome 商店商品资料

商品名称与摘要由安装包的本地化清单提供。本分支免费，分发方式为公开。商品主页使用本分支源码仓库。隐私政策使用下方公开链接。[项目主页](https://github.com/fangchenghao/LeechBlockNG-chrome) · [隐私政策](https://github.com/fangchenghao/LeechBlockNG-chrome/blob/master/PRIVACY.md)

## 商店图片

商店图标为 128 × 128 像素，小型宣传图为 440 × 280 像素。宣传图通用于所有语言。[商店图标](../icons/focus128.png) · [小型宣传图](promo-440x280.png)

每种语言各有两张 1280 × 800 的实际界面截图，依次展示屏蔽页和动作库。

| 语言 | 屏蔽页 | 动作库 |
| --- | --- | --- |
| 简体中文 | [屏蔽页](screenshots/zh-CN-blocked.png) | [动作库](screenshots/zh-CN-library.png) |
| English | [Blocked page](screenshots/en-US-blocked.png) | [Action library](screenshots/en-US-library.png) |

## 简体中文商品介绍

打开分心的网站时，给自己一个可以马上开始的选择。专注动作库可以按时段或使用时长屏蔽指定网站，并在屏蔽页显示自己挑选的一件或两件事。

- 给工作日、周末或指定网站设定不同的屏蔽组、时间表和例外。
- 在「工作桌前」和「在家有琴」之间切换，为每个场景各选一个主项和一个备选。例如翻到书签读两页、写下一个研究问题，或换上跑鞋。
- 给练琴等动作绑定自己的本机音频。点击屏蔽页上的播放按钮即可听，随时可以暂停。
- 可选的本机命令行支持 agent 管理独立的全天域名清单，需要另外安装通信程序，并在扩展设置中启用。

扩展在浏览器中匹配网址、来源页面和使用时间。启用关键词规则时，可以按你的设置检查标题或正文。动作和录音保存在当前设备。可选的 Chrome 同步、远程规则及自定义外部屏蔽页按你的设置工作。

本项目是 fangchenghao 独立维护的 LeechBlock NG 开源分支。原项目作者为 James Anderson。

## English listing

When a distracting site is blocked, choose something you can start immediately. Focus Actions applies site schedules and time limits and shows up to two activities you picked for your current setting.

- Set different schedules, time budgets and exceptions for groups of sites.
- Pick a main activity and an alternative for your desk or for practicing at home. Each activity can have a first step, such as reading two pages or writing down a research question.
- Attach your own local audio to an activity and play or pause it on the blocked page.
- An optional local CLI lets an agent manage a separate all-day domain list. It requires a separately installed native host and permission in the extension’s settings.

The extension matches URLs, referrers and time spent in the browser. If you enable keyword rules, it checks the page title or text according to your settings. Activities and recordings are stored on the device. Optional Chrome sync, remote lists and external blocking pages follow your configuration.

Focus Actions is an independent open-source fork of LeechBlock NG maintained by fangchenghao. The original project was created by James Anderson.

## 隐私表单与权限用途

单一用途为按用户规则减少分心网站的使用，并在拦截后帮助用户回到自己选择的活动。后台的数据披露应说明浏览活动、网站内容及用户主动输入的动作、访问口令和录音的具体处理方式，以及用户主动选择的数据传输。逐项与公开隐私政策和后台当时显示的定义核对。

| 权限 | 提交说明 |
| --- | --- |
| 全部网站访问和内容脚本 | 对用户选择的任意网站匹配网址、来源和关键词，在页面显示计时提醒或应用屏蔽。 |
| `tabs` | 判断标签页是否活动，统计时间，并将命中的页面切换至屏蔽页。 |
| `webNavigation` | 在主页面导航时检查规则，也检查浏览器恢复的页面。 |
| `storage` | 保存屏蔽设置、计时统计及本机连接标识，支持用户主动选择的 Chrome 同步。 |
| `unlimitedStorage` | 保存用户选取的本机录音等扩展数据。录音大小取决于用户选择的文件。 |
| `declarativeNetRequestWithHostAccess` | 为本机命令行清单安装主页面重定向规则。 |
| `offscreen`、`alarms` | 在扩展后台完成屏蔽计时、定期检查，并在已授权的本机连接中断后重连。 |
| `contextMenus` | 从浏览器菜单添加待屏蔽的网站，打开屏蔽、统计或设置操作。 |
| `history`（可选） | 仅在用户开启相关功能后，把被屏蔽的网址加入 Chrome 历史记录。 |
| `nativeMessaging`（可选） | 与用户另行安装的本机程序通信，允许本机 agent 查询和修改独立的全天域名清单。 |

扩展的可执行代码和 jQuery 库随 ZIP 提供。可选远程规则读取站点列表文本。本机命令行工具为单独安装的开源组件。[本机工具与安装说明](../agent-harness/cli_anything/leechblock/README.md)

## 给审核人员的测试说明

常规功能无需登录。打开设置，在屏蔽组 1 输入 `example.org`，选择「全天」和当天星期，保存后访问该域名。屏蔽页会出现动作卡片。打开动作库调整场景或替换备选，再回到原标签页。编辑练琴动作，可以选择一份本机音频并在屏蔽页播放。可选 CLI 的安装及核对命令见上面的本机工具说明。
