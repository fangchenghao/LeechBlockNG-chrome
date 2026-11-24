"""Check the Chinese catalog and prevent translated labels becoming stored option values."""

import json
import re
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class PageMessages(HTMLParser):
    def __init__(self):
        super().__init__()
        self.keys = set()
        self.options_without_values = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        for attribute, key in attrs.items():
            if attribute == "data-i18n" or attribute.startswith("data-i18n-"):
                self.keys.add(key)
        if tag == "option" and "data-i18n" in attrs and "value" not in attrs:
            self.options_without_values.append(attrs["data-i18n"])


class LocalizationTests(unittest.TestCase):
    def test_page_messages_and_option_values(self):
        manifest = (ROOT / "manifest.json").read_text()
        referenced = set(re.findall(r"__MSG_(\w+)__", manifest))
        for path in (ROOT / "actions").glob("*.js"):
            referenced.update(re.findall(r'"(action[A-Z]\w+)"', path.read_text()))
        for path in ROOT.glob("*.html"):
            page = PageMessages()
            page.feed(path.read_text())
            referenced.update(page.keys)
            self.assertEqual(page.options_without_values, [], path.name)

        for locale in ("en", "zh"):
            messages = json.loads((ROOT / "_locales" / locale / "messages.json").read_text())
            available = {key for key, value in messages.items() if value["message"]}
            self.assertEqual(referenced - available, set(), locale)

    def test_substitutions_survive_translation(self):
        def tokens(message):
            return sorted(re.findall(r"\$\d+|\$\$[A-Z]", message))

        catalogs = ROOT / "_locales"
        en = json.loads((catalogs / "en" / "messages.json").read_text())
        zh = json.loads((catalogs / "zh" / "messages.json").read_text())
        for key, default in en.items():
            with self.subTest(key=key):
                self.assertEqual(tokens(default["message"]), tokens(zh[key]["message"]))


if __name__ == "__main__":
    unittest.main()
