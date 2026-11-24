# 本机接口的工作方式

Chrome 在普通窗口获得可选的 `nativeMessaging` 权限后，通过 `runtime.connectNative` 启动当前系统用户的通信程序。程序接受来自私有 Unix 套接字的有限命令，用 Chrome 的长度前缀 JSON 协议转发给扩展。浏览器退出时连接随之关闭。[Chrome Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)

扩展将清单保存在一条专用的动态网络规则中。`list` 读取 Chrome 当前保存的域名。增删在同一个 Web Lock 内完成读取、去重与规则替换。浏览器确认成功后，CLI 才报告已应用。一次写入中的无效域名会使整次操作失败。普通屏蔽组仍由 LeechBlock 原有逻辑处理。[Chrome 动态规则](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest)

只处理 HTTP 和 HTTPS 的主页面。域名依据 DNS 标签边界匹配，涵盖子域名。新加规则也会检查已经打开的标签页。Chrome 继续在后台执行已保存的动态规则。连接断开时新命令会返回错误。

本机程序只接受注册清单里列出的扩展 ID。套接字目录归当前用户所有，其他系统用户没有访问权限。每个 Chrome 配置有独立标识，多个配置同时连接时由调用方指定目标。
