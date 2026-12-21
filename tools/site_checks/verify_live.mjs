#!/usr/bin/env node
// 部署后在线验收：GitHub Pages 实际返回的字节要和 git HEAD 里的站点产物一致，
// 首页三张卡片、项目详情页的设计资料链接都要指向 HTML，原 PDF 仍可回退下载。
//
// 用法（默认仓库与线上地址来自 targets.json，通常直接跑即可）：
//   node tools/site_checks/verify_live.mjs
//   node tools/site_checks/verify_live.mjs --base https://example.github.io/projects/
//   node tools/site_checks/verify_live.mjs --repo D:\path\to\projects
//
// 无 npm 依赖；需要 git 命令可用。退出码 0 = 通过，1 = 有检查未通过。
// 部署尚未结束时线上还是旧内容，此时失败是正常的：等 Pages 工作流完成后再跑。

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '../..');
const TARGETS = JSON.parse(fs.readFileSync(path.join(HERE, 'targets.json'), 'utf8'));
const USAGE = `用法: node tools/site_checks/verify_live.mjs [选项]

  --base <url>    线上站点根地址（默认 targets.json 的 site_base）
  --repo <dir>    仓库根目录（默认本脚本所在仓库，用于 git show HEAD:…）
  -h, --help      显示帮助

先本地提交并推送，再等 Pages 部署成功，然后运行。`;
let repo = DEFAULT_ROOT;
let base = TARGETS.site_base;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--base') base = argv[++i];
  else if (argv[i] === '--repo') repo = path.resolve(argv[++i]);
  else if (argv[i] === '-h' || argv[i] === '--help') { console.log(USAGE); process.exit(0); }
  else { console.error('不认识的参数: ' + argv[i]); console.error(USAGE); process.exit(2); }
}
if (!base.endsWith('/')) base += '/';
const tag = '?livecheck=' + Date.now();
const lf = (text) => text.replace(/\r\n/g, '\n');
const stripTags = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

let ok = true;
function check(name, pass, detail = '') {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!pass) ok = false;
}
async function get(relative) {
  const url = new URL(relative.replace(/^\//, ''), base).href + tag;
  const res = await fetch(url, { headers: { 'user-agent': 'site-checks-verify-live', 'cache-control': 'no-cache' } });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, buf, text: buf.toString('utf-8'), url: res.url };
}
function gitBlob(rel) {
  return execFileSync('git', ['-C', repo, 'show', 'HEAD:site/' + rel]).toString('utf-8');
}

// 1) 页面与共享资源：线上字节 == git HEAD 里的字节（忽略本地 autocrlf 的 CRLF 差异）。
const tracked = [...TARGETS.docs.map((d) => d.html), TARGETS.index_page, ...TARGETS.shared_assets];
for (const rel of tracked) {
  const live = await get(rel);
  const local = lf(gitBlob(rel));
  const same = live.status === 200 && lf(live.text) === local;
  check('live == git HEAD  ' + rel, same, `HTTP ${live.status}, ${live.buf.length} bytes, equal=${same}`);
}

// 2) 每份文档：线上 HTML 的标题确实是预期标题；原 PDF 仍可下载（看 %PDF- 魔数，不看扩展名）。
for (const doc of TARGETS.docs) {
  const live = await get(doc.html);
  const h1 = live.text.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/);
  check('live h1  ' + doc.html, live.status === 200 && !!h1 && stripTags(h1[1]) === doc.h1, `HTTP ${live.status}`);
  const pdf = await get(doc.pdf);
  check('fallback pdf  ' + doc.pdf, pdf.status === 200 && pdf.buf.subarray(0, 5).toString() === '%PDF-', `HTTP ${pdf.status}, ${pdf.buf.length} bytes`);
}

// 3) 首页三张卡片：href 指向 HTML，不残留旧 PDF 卡片链接；完整报告 Case.pdf 不受影响。
const indexHtml = gitBlob(TARGETS.index_page);
const docBases = TARGETS.docs.map((d) => path.posix.basename(d.html));
const pdfBases = TARGETS.docs.map((d) => path.posix.basename(d.pdf));
check('live index -> html cards', docBases.every((f) => indexHtml.includes('href="' + f + '"')), docBases.join(', '));
check('live index -> no old pdf card href', pdfBases.every((f) => !indexHtml.includes('href="' + f + '"')), 'no direct pdf card link');
check('live index keeps Case.pdf', indexHtml.includes('href="Case.pdf"'));

// 4) 部署时由 README 生成的 08 项目详情页（不在 git 里，只能在线看）：设计资料链接应是 HTML。
const detail = await get(TARGETS.project_detail);
check('live project detail 200', detail.status === 200, `HTTP ${detail.status}`);
check('live project detail -> html docs', docBases.every((f) => detail.text.includes('ai-pm/' + f)), docBases.join(', '));
check('live project detail no old pdf doc links', pdfBases.every((f) => !detail.text.includes('ai-pm/' + f)), 'none');

// 5) 顶层入口顺便探活。
const home = await get('');
check('live home 200', home.status === 200, `HTTP ${home.status}, ${home.buf.length} bytes`);
const archive = await get('archive.html');
check('live archive 200', archive.status === 200, `HTTP ${archive.status}`);

console.log('LIVE RESULT: ' + (ok ? 'PASS' : 'FAIL'));
process.exit(ok ? 0 : 1);
