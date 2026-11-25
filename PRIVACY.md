# 专注动作库隐私政策

适用于 fangchenghao 维护的「专注动作库（LeechBlock NG 分支）」。更新于 2026 年 11 月 25 日。

**网站屏蔽。** 扩展在浏览器中读取标签页网址、来源页面、活动状态与使用时间，用来执行你设置的规则，并按屏蔽组统计时间。配置关键词后，扩展会在本机检查页面标题，以及你选择检查的正文。可选的历史记录功能会把被屏蔽的网址写入 Chrome 历史记录。

**设置和动作库。** 屏蔽清单、时段、时间限额、统计和你设置的扩展访问口令默认保存在当前浏览器配置中。动作名称、第一步、场景组合及你主动选择的录音副本保存在本机扩展数据库中。点击播放时从这份副本读取音频。

**你选择的数据传输。**

- 开启 Chrome 同步存储、自动备份到同步存储，或主动导出到同步存储时，相应配置会交给 Chrome 同步服务。配置可能包含域名、关键词和扩展访问口令。使用同步存储作为主存储时，使用时间统计也写入该存储。动作库和录音保存在本机。
- 填写远程网站清单地址时，扩展会向该地址请求规则。地址可以包含你配置的屏蔽组编号和时间戳。使用自定义外部屏蔽页时，你选择的模板可以把原始网址、屏蔽组编号或匹配的关键词交给该页面。接收方也能看到普通网络请求附带的信息，例如 IP 地址。
- 单独安装本机通信程序并启用 CLI 后，同一操作系统账号下的程序可以通过本机连接查询或修改独立的全天域名清单。连接使用浏览器配置的随机标识。关闭连接后，已保存的规则继续生效。

**用途和保留。** 浏览数据仅用于上述屏蔽、计时和用户选择的功能。扩展没有开发者运营的数据收集服务器、广告或分析 SDK。维护者不出售用户数据，也不将其用于广告或授信。扩展对用户数据的使用遵守 Chrome 应用商店的用户数据政策及有限使用要求。[Chrome 应用商店用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/user-data)

**管理和删除。** 可以在设置中修改或删除规则，在统计页重置统计，在动作库中删除动作或移除录音。本地数据会持续保留，直到你删除数据或卸载扩展。已导出的文件、Chrome 历史记录、同步副本和单独安装的本机程序可分别在相应位置管理。有关隐私的问题可通过商店商品详情中列出的开发者联系方式提出。[项目源码](https://github.com/fangchenghao/LeechBlockNG-chrome)

## Privacy policy in English

This policy covers Focus Actions, an independent LeechBlock NG fork maintained by fangchenghao. Updated November 25, 2026.

**Blocking.** The extension uses tab URLs, referrers, tab activity and time spent to apply your rules and calculate time statistics per block set. When you configure keyword rules, it checks page titles and, if selected, page text on your device. An optional permission lets it add blocked URLs to Chrome history.

**Settings and actions.** Block lists, schedules, time limits, statistics and extension access passwords are stored in your browser profile by default. Action names, first steps, scenario assignments and copies of audio files you select are stored in the extension’s local database. The player reads the local recording on request.

**Transfers you control.** Using Chrome sync storage, backing up to sync storage or exporting to it sends the corresponding settings to Chrome’s sync service. Settings can include domains, keywords and extension access passwords. When sync storage is your primary store, timing statistics use that storage too. Actions and recordings stay on the device. If you configure a remote block list, its server receives the download request, including any set number or timestamp in the URL template. A custom external blocking page can receive the original URL, set number or matched keyword if your template includes them. Those servers receive ordinary connection information, including the IP address. If you install the separate native host and enable the CLI, software running as your operating-system user can query or edit the separate all-day domain list through a local connection. The connection uses a random profile identifier.

**Use and retention.** The extension uses browsing data for blocking, timing and the features you select. It has no developer-operated collection server, advertising or analytics SDK. The maintainer does not sell user data or use it for advertising or credit decisions. Use of user data follows the Chrome Web Store User Data Policy, including its Limited Use requirements. [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data)

**Your controls.** You can edit or delete rules, reset statistics, remove a recording or delete an action. Local extension data is retained until deleted or the extension is uninstalled. Manage exported files, Chrome history, sync copies and the separately installed native host in their respective locations. For privacy questions, use the developer contact shown on the store listing. [Source code](https://github.com/fangchenghao/LeechBlockNG-chrome)
