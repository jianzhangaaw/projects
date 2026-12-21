#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""对照原始 PDF 核对三份站内文档页：原句是否都进了页面，以及章节 / 表格结构是否对上。

用法：
    python tools/site_checks/verify_content.py
    python tools/site_checks/verify_content.py --report ../content-check.txt

依赖：Python 3.10+ 和 pypdf（见同目录 requirements.txt）。
页面、PDF 与期望的章节数 / 表格行数 / 有意改写都配置在同目录 targets.json。
退出码 0 = 通过；1 = 有句子未命中或结构不符；2 = 参数 / 依赖问题。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from html.parser import HTMLParser
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_ROOT = HERE.parents[1]
TARGETS = json.loads((HERE / "targets.json").read_text(encoding="utf-8"))

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
# 纯装饰 / 重复的编号、隐藏表格 caption 不算正文。比较时跳过它们，才能拿 PDF 原句直接对齐。
SKIP_CLASSES = {"no", "flow-no", "chapter-tag"}


class VisibleText(HTMLParser):
    """取页面可见文字；只在 <body> 内取，跳过 script/style、caption 和纯装饰编号。"""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip_stack: list[str] = []
        self.in_body = False

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        classes = set((attributes.get("class") or "").split())
        if tag == "body":
            self.in_body = True
            return
        if self.in_body and (tag in ("script", "style", "caption") or classes & SKIP_CLASSES):
            self.skip_stack.append(tag)

    def handle_endtag(self, tag):
        if not self.in_body or tag in VOID:
            return
        if self.skip_stack and self.skip_stack[-1] == tag:
            self.skip_stack.pop()
        if tag == "body":
            self.in_body = False

    def handle_data(self, data):
        if self.in_body and not self.skip_stack:
            self.parts.append(data)


def norm(text: str) -> str:
    """NFKC 统一全半角与兼容字符，去掉全部空白，便于忽略换行和标签边界。"""
    text = unicodedata.normalize("NFKC", text).replace("\u200b", "").replace("\ufeff", "")
    return re.sub(r"\s+", "", text)


def strip_pdf_chrome(text: str) -> str:
    """去掉每页页眉 / 页脚这类版式装饰，它们本来就不是要搬进网页的正文。"""
    lines = []
    for line in text.splitlines():
        if line.startswith("===== PAGE"):
            continue
        if "PRODUCT CASE" in line and "2026.12" in line:
            continue
        if "AI 产品设计作品集" in line and "概念方案" in line:
            continue
        lines.append(line)
    return "\n".join(lines)


def sentences(normalized: str) -> list[str]:
    parts = re.split(r"(?<=[。！？?!])", normalized)
    return [part for part in parts if len(part) >= 3]


def extract_pdf_text(path: Path) -> str:
    from pypdf import PdfReader

    reader = PdfReader(str(path))
    return "\n".join((page.extract_text() or "") for page in reader.pages)


def visible_text(html: str) -> str:
    parser = VisibleText()
    parser.feed(html)
    return norm("".join(parser.parts))


def h1_text(html: str) -> str:
    match = re.search(r"<h1\b[^>]*>(.*?)</h1>", html, re.S)
    if not match:
        return ""
    return norm(re.sub(r"<[^>]+>", "", match.group(1)))


def check_one(root: Path, doc: dict, lines: list[str]) -> bool:
    html_path = root / "site" / doc["html"]
    pdf_path = root / "site" / doc["pdf"]
    ok = True

    def say(message: str = "") -> None:
        lines.append(message)

    def fail(message: str) -> None:
        nonlocal ok
        ok = False
        say("  FAIL: " + message)

    if not html_path.is_file():
        fail(f"缺少页面 {html_path}")
        return False
    if not pdf_path.is_file():
        fail(f"缺少原始 PDF {pdf_path}")
        return False

    source = html_path.read_text(encoding="utf-8")
    html_norm = visible_text(source)
    # 首屏副标题补了“概念方案 2026.12”，它属于版式信息，不是 PDF 正文；比较时去掉这个尾注。
    # 箭头在网页里是 CSS 伪元素（不在 DOM 文字里），PDF 提取文本里有，统一去掉再比。
    html_norm = html_norm.replace("·概念方案2026.12", "").replace("→", "")

    pdf_norm = norm(strip_pdf_chrome(extract_pdf_text(pdf_path))).replace("→", "")
    for rewrite in doc.get("rewrites", []):
        if len(rewrite) != 2:
            fail(f"targets.json 的 rewrites 需为 [原文, 新文] 两元组: {rewrite!r}")
            continue
        old, new = norm(rewrite[0]), norm(rewrite[1])
        count = pdf_norm.count(old)
        if count == 0:
            fail(f"rewrites 里的原文在 PDF 中找不到: {rewrite[0]!r}")
            continue
        if new not in html_norm:
            fail(f"改写后的文案不在页面里: {rewrite[1]!r}")
            continue
        pdf_norm = pdf_norm.replace(old, new)
        say(f"  登记的有意改写（{count} 处）：{rewrite[0]} → {rewrite[1]}")

    all_sentences = sentences(pdf_norm)
    missing = [s for s in all_sentences if s not in html_norm]
    say(f"PDF 正文句子 {len(all_sentences)} 句；网页命中 {len(all_sentences) - len(missing)} 句；未命中 {len(missing)} 句")
    for sentence in missing:
        say("  MISSING: " + sentence[:800])
    if missing:
        ok = False

    if h1_text(source) != norm(doc["h1"]):
        fail(f"h1 不一致：期望 {doc['h1']!r}，实际 {h1_text(source)!r}")
    sections = re.findall(r'<section class="sec"', source)
    if len(sections) != doc["sections"]:
        fail(f"章节数 {len(sections)}，期望 {doc['sections']}")
    toc_links = re.findall(r'<li><a href="#[^"]+"', source)
    if len(toc_links) != doc["toc_items"]:
        fail(f"目录链接数 {len(toc_links)}，期望 {doc['toc_items']}")
    ids = re.findall(r'\bid="([^"]+)"', source)
    duplicates = sorted({i for i in ids if ids.count(i) > 1})
    if duplicates:
        fail(f"重复 id: {duplicates}")
    rows = [len(re.findall(r"<tr>", body)) for body in re.findall(r"<tbody>(.*?)</tbody>", source, re.S)]
    if rows != doc["table_rows"]:
        fail(f"表格数据行数 {rows}，期望 {doc['table_rows']}")
    say(f"  h1「{h1_text(source)}」；章节 {len(sections)}；目录 {len(toc_links)}；表格数据行 {rows}")
    return ok


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=str(DEFAULT_ROOT), help="仓库根目录（默认：脚本上上级目录）")
    parser.add_argument("--report", help="把文本报告另存为 UTF-8 文件")
    args = parser.parse_args()
    root = Path(args.root).resolve()

    try:
        import pypdf  # noqa: F401
    except ImportError:
        print("缺少 pypdf。请先运行：python -m pip install -r tools/site_checks/requirements.txt", file=sys.stderr)
        return 2

    lines: list[str] = []
    all_ok = True
    for doc in TARGETS["docs"]:
        lines.append(f"== {doc['html']} ==")
        try:
            passed = check_one(root, doc, lines)
        except Exception as error:  # 缺文件、PDF 损坏等：明确记失败，不吞。
            lines.append(f"  FAIL: {type(error).__name__}: {error}")
            passed = False
        if not passed:
            all_ok = False
        lines.append("")
    lines.append("RESULT: " + ("PASS" if all_ok else "CHECK MISMATCHES ABOVE"))
    output = "\n".join(lines)
    print(output)
    if args.report:
        report_path = Path(args.report)
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(output + "\n", encoding="utf-8")
        print("report: " + str(report_path))
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
