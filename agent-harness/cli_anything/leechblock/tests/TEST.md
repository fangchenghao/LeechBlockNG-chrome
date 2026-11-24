# 本机 CLI 的测试计划

## 单元测试

检查本机消息帧的长度、截断和 Unicode 编码、注册文件只允许指定扩展、连接目录权限和无连接时的退出状态。

## 集成测试

使用已安装的 CLI 和独立的 Chrome for Testing 配置。测试程序在临时配置登记 Native Messaging Host，并给测试扩展预授本机通信权限。覆盖查询、预演、重复提交、并发修改、主域与子域匹配、真正的页面跳转、相似域名放行、撤销、重启持久化。测试域名通过本机 HTTP 服务提供内容。日用浏览器不参与测试。

## 验证结果

2026-11-24 在 macOS arm64、Chrome for Testing 158.0.8127.88 上验证。设置 `CLI_ANYTHING_FORCE_INSTALLED=1` 后从仓库根目录运行 pytest。测试还核实了撤销命令行条目后普通屏蔽组依然能拦截同一域名。Linux 尚未实机验证。

```text
============================= test session starts ==============================
platform darwin -- Python 3.14.7, pytest-9.2.0, pluggy-1.7.0 -- <项目目录>/.leechblock-cli/bin/python
rootdir: <项目目录>/LeechBlockNG-chrome/agent-harness
collecting ... collected 7 items

agent-harness/cli_anything/leechblock/tests/test_core.py::test_frame_round_trip PASSED [ 14%]
agent-harness/cli_anything/leechblock/tests/test_core.py::test_rejects_partial_and_oversized_frames PASSED [ 28%]
agent-harness/cli_anything/leechblock/tests/test_core.py::test_manifest_is_private_and_exact PASSED [ 42%]
agent-harness/cli_anything/leechblock/tests/test_core.py::test_refuses_public_socket_directory PASSED [ 57%]
agent-harness/cli_anything/leechblock/tests/test_core.py::test_multiple_profiles_require_selection PASSED [ 71%]
agent-harness/cli_anything/leechblock/tests/test_full_e2e.py::TestCLISubprocess::test_offline PASSED [ 85%]
agent-harness/cli_anything/leechblock/tests/test_full_e2e.py::TestCLISubprocess::test_chrome_rules PASSED [100%]

============================== 7 passed in 6.34s ===============================
```
