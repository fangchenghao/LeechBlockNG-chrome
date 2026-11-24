"""Human and JSON command lines for the extension's all-day list."""

import json
import shlex
import sys
from pathlib import Path

import click

from . import core


def emit(ctx, result):
    if ctx.obj["json"]:
        click.echo(json.dumps(result, ensure_ascii=False))
    elif "domains" in result or "profiles" in result:
        values = result.get("domains", result.get("profiles"))
        click.echo("\n".join(values) if values else "（空）")
    elif "blockedByAgent" in result:
        rule = ", ".join(result["matched"]) or "无匹配规则"
        click.echo(f"{result['domain']} · {rule}")
    elif "changed" in result:
        action = "预演" if result["dryRun"] else "已应用"
        click.echo(f"{action} · 变动 {len(result['changed'])} 项 · 清单共 {result['count']} 项")
    elif "connected" in result:
        click.echo(f"已连接 · LeechBlock {result['version']} · {result['profile']} · {result['count']} 个域名")
    else:
        click.echo(result["manifest"])


def remote(ctx, op, **fields):
    emit(ctx, core.request({"op": op, **fields}, ctx.obj["profile"]))


@click.group(invoke_without_command=True)
@click.option("--json", "as_json", is_flag=True, help="输出可供 agent 解析的 JSON。")
@click.option("--profile", help="选择 profiles 返回的 Chrome 配置标识。")
@click.pass_context
def cli(ctx, as_json, profile):
    """管理 LeechBlock 的本机全天屏蔽清单。"""
    ctx.ensure_object(dict)
    ctx.obj.update(json=as_json, profile=profile)
    if ctx.invoked_subcommand is None:
        if sys.stdin.isatty() and not as_json:
            ctx.invoke(repl)
        else:
            ctx.invoke(status)


@cli.command()
@click.pass_context
def profiles(ctx):
    """列出已启用本机连接的 Chrome 配置。"""
    emit(ctx, {"profiles": core.profiles()})


@cli.command()
@click.pass_context
def status(ctx):
    """核对扩展版本、当前连接和域名数量。"""
    remote(ctx, "status")


@cli.command("list")
@click.pass_context
def list_domains(ctx):
    """列出本机 CLI 管理的域名。"""
    remote(ctx, "list")


@cli.command()
@click.argument("domains", nargs=-1, required=True)
@click.option("--dry-run", is_flag=True, help="预演此次修改。")
@click.pass_context
def block(ctx, domains, dry_run):
    """全天屏蔽域名及其子域名。"""
    remote(ctx, "block", domains=list(domains), dryRun=dry_run)


@cli.command()
@click.argument("domains", nargs=-1, required=True)
@click.option("--dry-run", is_flag=True, help="预演此次修改。")
@click.pass_context
def unblock(ctx, domains, dry_run):
    """从本机 CLI 清单移除指定的域名。"""
    remote(ctx, "unblock", domains=list(domains), dryRun=dry_run)


@cli.command()
@click.argument("domain")
@click.pass_context
def check(ctx, domain):
    """查询这个主机名匹配的本机 CLI 规则。"""
    remote(ctx, "check", domain=domain)


@cli.command("install-host")
@click.option("--extension-id", required=True, help="Chrome 扩展详情中显示的 32 位 ID。")
@click.option("--user-data-dir", type=click.Path(path_type=Path), help="Chrome 用户数据目录。")
@click.pass_context
def install_host(ctx, extension_id, user_data_dir):
    """为指定的扩展注册本机通信程序。"""
    path = core.install_host(extension_id, user_data_dir or core.chrome_dir())
    emit(ctx, {"manifest": str(path)})


@cli.command()
@click.pass_context
def repl(ctx):
    """交互式输入命令，输入 exit 退出。"""
    from .utils.repl_skin import ReplSkin

    skin = ReplSkin("leechblock", history_file=str(core.runtime_dir() / "repl-history"))
    skin.print_banner()
    session = skin.create_prompt_session()
    while True:
        try:
            line = skin.get_input(session)
            if line is None or line.strip() in ("exit", "quit"):
                break
            args = shlex.split(line)
            if not args or args == ["repl"]:
                continue
            if args == ["help"]:
                args = ["--help"]
            prefix = ["--profile", ctx.obj["profile"]] if ctx.obj["profile"] else []
            if ctx.obj["json"]:
                prefix.append("--json")
            cli.main(args=prefix + args, standalone_mode=False)
        except (EOFError, KeyboardInterrupt):
            break
        except (ValueError, OSError, core.BridgeError, click.ClickException) as error:
            skin.error(str(error))
    skin.print_goodbye()


def main():
    try:
        cli.main(standalone_mode=False)
    except (core.BridgeError, OSError, ValueError, click.ClickException) as error:
        message = error.format_message() if isinstance(error, click.ClickException) else str(error)
        if "--json" in sys.argv[1:]:
            click.echo(json.dumps({"error": message}, ensure_ascii=False))
        else:
            click.echo(message, err=True)
        raise SystemExit(error.exit_code if isinstance(error, click.ClickException) else 1)


if __name__ == "__main__":
    main()
