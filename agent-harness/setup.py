from setuptools import find_namespace_packages, setup

setup(
    name="cli-anything-leechblock",
    version="1.0.0",
    python_requires=">=3.10",
    packages=find_namespace_packages(include=["cli_anything.*"]),
    package_data={"cli_anything.leechblock": ["skills/SKILL.md", "utils/LICENSE-cli-anything"]},
    install_requires=["click>=8.1,<9", "prompt-toolkit>=3,<4"],
    entry_points={"console_scripts": [
        "leechblock=cli_anything.leechblock.leechblock_cli:main",
        "cli-anything-leechblock=cli_anything.leechblock.leechblock_cli:main",
    ]},
)
