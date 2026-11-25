# 管理 Chrome 商店版本

发布工具在开发者电脑上运行，输出 JSON。ZIP 包只包含该 Git 提交的扩展运行文件和随附许可证。默认输出到仓库旁的 `安装包/`。商店的发布设置和认证信息与浏览器里用于管理屏蔽规则的本机 CLI 分开保存。

## 首次上架及授权

1. 在开发者后台注册或选择发布者，完成 Google 要求的账号验证。用「新建商品」上传首版 ZIP，在商品详情、隐私、分发中填写资料，选择 **Public**，提交审核。本项目的隐私政策、商品描述、权限理由和审核测试说明均在此仓库。商店 API v2 以已有商品为操作对象。[开发者后台](https://chrome.google.com/webstore/devconsole) · [商品资料](listing.md) · [官方发布流程](https://developer.chrome.com/docs/webstore/publish/)
2. 在 Google Cloud 项目中启用 Chrome Web Store API，创建专用服务账号。到商店开发者后台的账号设置，将该服务账号的邮箱关联到自己的发布者。Google 将权限授予整个发布者，后台已有服务账号时先核对其用途。[服务账号官方说明](https://developer.chrome.com/docs/webstore/service-accounts)
3. 从发布者设置取 **Publisher ID**，从这件商品的 **Package** 页取 **Item ID**。本机开发版的 ID 与商店商品分属不同安装渠道。[API 使用说明](https://developer.chrome.com/docs/webstore/using-api?hl=en)

**本机持久配置。** 工具支持 Google Application Default Credentials，包括已配置的工作负载身份。也可以把 Google 下载的服务账号 JSON 保存在只有自己可读的目录，在下面的命令中通过 `--credentials-file` 指定其路径。配置只把目标编号和文件路径写入 Git 的本机元数据目录。后续命令通过 Google 认证库换取短期令牌。商店密钥不进入扩展、公开 Git 历史或聊天。

```sh
uv run webstore/release.py configure --publisher-id PUBLISHER_ID --item-id ITEM_ID --credentials-file /path/outside/checkout/service-account.json
uv run webstore/release.py status
```

使用已配置的 Google 默认凭据时，省略 `--credentials-file`。在 CI 中可通过 `CWS_PUBLISHER_ID` 和 `CWS_ITEM_ID` 指定目标，通过 `GOOGLE_APPLICATION_CREDENTIALS` 提供凭据，或通过 `CWS_ACCESS_TOKEN` 注入由受信身份签发的短期令牌。写操作需要 `https://www.googleapis.com/auth/chromewebstore` 范围。纯打包只需 Git 和 Python 3.10 以上。带认证的命令示例使用 uv 在独立环境中加载 Google 认证库。

## 日常发布

从仓库根目录运行。发布新版前递增 `manifest.json` 的 `version` 并提交对应源码。默认打包 `HEAD`，也可加上 `--ref` 指定提交或标签。

| 想做的事 | 命令 |
| --- | --- |
| 生成 ZIP，查看版本、提交和 SHA-256 | `python3 webstore/release.py build` |
| 上传版本为商店草稿 | `uv run webstore/release.py upload` |
| 上传并提审，审核通过后等待手动发布 | `uv run webstore/release.py upload --submit staged` |
| 上传并提审，通过后按后台的分发设置发布 | `uv run webstore/release.py upload --submit auto` |
| 单独提交当前草稿审核 | `uv run webstore/release.py submit` |
| 单独提交当前草稿并在通过后发布 | `uv run webstore/release.py submit --mode auto` |
| 查询上传、审核和上线状态 | `uv run webstore/release.py status` |
| 上线已经审核通过的指定版本 | `uv run webstore/release.py publish-staged --version 1.8.0.4` |
| 撤回本次提交 | `uv run webstore/release.py cancel` |

上传命令会等待异步上传结果，成功后才执行同一命令中的提审。网络中断或超时时，先查询商店状态。若 ZIP 已经上传而提审失败，处理后台提示后单独运行 `submit`。这条命令针对商店中当时的草稿，同一商品跨机器和后台操作时需协调操作顺序。

`PENDING_REVIEW` 表示 Google 正在审核。`STAGED` 表示审核已通过、等待发布。`PUBLISHED` 表示已发布，分发渠道和实际版本可从 `publishedItemRevisionStatus.distributionChannels` 核对。审核拒绝、警告和下架的详细原因可在开发者后台查看。可见性和商品详情由开发者后台管理。[API 状态字段](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/fetchStatus) · [提审和发布方式](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/publish)
