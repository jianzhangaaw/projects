#!/usr/bin/env node
// 文档页的真实浏览器验收：自己起本地静态服务器和无头 Chrome，不需要先手工开端口。
//
// 检查：布局是否横向溢出、锚点与本地链接、标题/章节/表格结构、桌面与窄屏的目录形态、
//       点击目录后的高亮、滚到文末的高亮、禁用 JS 后正文是否仍可读。
//
// 用法：
//   node tools/site_checks/cdp_check.mjs
//   node tools/site_checks/cdp_check.mjs --screenshots ../shots --report ../report.json
//   CHROME_PATH=/usr/bin/google-chrome node tools/site_checks/cdp_check.mjs
//
// 没有 npm 依赖（需要 Node 22+ 自带的 fetch / WebSocket），只需要本机有 Chrome 或 Edge。
// 依赖与人工检查流程见同目录 README.md。退出码 0 = 全部通过，1 = 有检查未通过。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '../..');
const TARGETS = JSON.parse(fs.readFileSync(path.join(HERE, 'targets.json'), 'utf8'));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const USAGE = `用法: node tools/site_checks/cdp_check.mjs [选项]

  --root <dir>          仓库根目录（默认：本脚本所在仓库）
  --screenshots <dir>   把全页截图写到这个目录（默认不写图）
  --report <file>       把详细结果写成 JSON（默认不写文件）
  --chrome <path>       Chrome / Chromium / Edge 的可执行文件（也可用 CHROME_PATH）
  -h, --help            显示这段帮助

检查的页面、期望的章节数/表格行数与视口都配置在同目录 targets.json。
脚本会自启本地 http://127.0.0.1:<随机端口> 和无头浏览器，结束时自动关闭。`;

function parseArgs(argv) {
  const opts = { root: DEFAULT_ROOT, screenshots: null, report: null, chrome: process.env.CHROME_PATH || '' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`参数缺少值: ${arg}`);
      return argv[++i];
    };
    if (arg === '--root') opts.root = path.resolve(value());
    else if (arg === '--screenshots') opts.screenshots = path.resolve(value());
    else if (arg === '--report') opts.report = path.resolve(value());
    else if (arg === '--chrome') opts.chrome = value();
    else if (arg === '-h' || arg === '--help') { console.log(USAGE); process.exit(0); }
    else throw new Error(`不认识的参数: ${arg}\n\n${USAGE}`);
  }
  return opts;
}

function findChrome(explicit) {
  const candidates = [];
  if (explicit) candidates.push(explicit);
  else {
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
    if (process.platform === 'win32') {
      for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]) {
        if (!base) continue;
        candidates.push(
          path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
        );
      }
    } else if (process.platform === 'darwin') {
      candidates.push(
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
      );
    } else {
      for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
        candidates.push(`/usr/bin/${name}`, `/usr/local/bin/${name}`, `/opt/google/chrome/${name}`);
      }
    }
  }
  const found = candidates.find((candidate) => candidate && fs.existsSync(candidate));
  if (!found) throw new Error('找不到 Chrome / Chromium / Edge。用 --chrome <路径> 或环境变量 CHROME_PATH 指定可执行文件。');
  return found;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startStaticServer(siteRoot) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
      catch { res.writeHead(400); res.end('bad request'); return; }
      let target = path.resolve(siteRoot, '.' + pathname);
      if (target !== siteRoot && !target.startsWith(siteRoot + path.sep)) { res.writeHead(403); res.end(); return; }
      fs.stat(target, (err, stat) => {
        if (!err && stat.isDirectory()) target = path.join(target, 'index.html');
        fs.readFile(target, (readErr, buf) => {
          if (readErr) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('not found: ' + pathname);
            return;
          }
          res.writeHead(200, {
            'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-store',
          });
          res.end(buf);
        });
      });
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// 在页面里跑的审计：只返回数据，通过/不通过的判定留在 Node 里。
const AUDIT = `(() => {
  const qa = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const txt = (el) => el ? el.innerText.replace(/\\s+/g, ' ').trim() : '';
  const ids = qa('[id]').map((el) => el.id);
  const anchors = qa('a[href^="#"]').map((a) => {
    let target = a.getAttribute('href').slice(1);
    try { target = decodeURIComponent(target); } catch (_) {}
    return { href: a.getAttribute('href'), ok: target === '' || !!document.getElementById(target) };
  });
  const wide = qa('body *').filter((el) => {
    if (el.closest('.tbl thead')) return false;
    const cs = getComputedStyle(el);
    if (cs.position === 'fixed' || cs.position === 'absolute' || cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5);
  }).slice(0, 16).map((el) => ({
    tag: el.tagName, cls: String(el.className).slice(0, 50), text: txt(el).slice(0, 32),
    right: Math.round(el.getBoundingClientRect().right),
  }));
  return {
    title: document.title,
    lang: document.documentElement.lang,
    h1: qa('h1').map((el) => txt(el)),
    description: (document.querySelector('meta[name="description"]') || {}).content || '',
    viewport: { innerWidth: window.innerWidth, innerHeight: window.innerHeight, dpr: window.devicePixelRatio },
    scroll: {
      docClientWidth: document.documentElement.clientWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      docScrollHeight: document.documentElement.scrollHeight,
    },
    wide,
    duplicateIds: Array.from(new Set(ids.filter((id, i) => ids.indexOf(id) !== i))),
    brokenAnchors: anchors.filter((a) => !a.ok),
    anchorCount: anchors.length,
    sections: qa('article .sec').map((s) => ({ id: s.id, heading: txt(s.querySelector('h3')), textLength: s.innerText.length })),
    tocLinks: qa('.toc a').map((a) => ({
      href: a.getAttribute('href'), text: txt(a),
      active: a.classList.contains('is-active'), current: a.getAttribute('aria-current'),
    })),
    tables: qa('table').map((t) => ({
      rows: t.querySelectorAll('tbody tr').length,
      display: getComputedStyle(t).display,
      firstRowDisplay: t.querySelector('tbody tr') ? getComputedStyle(t.querySelector('tbody tr')).display : '',
      thDisplay: t.querySelector('thead') ? getComputedStyle(t.querySelector('thead')).display : '',
    })),
    links: qa('a[href]').map((a) => ({ text: txt(a).slice(0, 60), href: a.getAttribute('href'), target: a.target || '', rel: a.rel || '' })),
    imgs: qa('img').map((img) => ({ src: img.getAttribute('src'), ok: img.complete && img.naturalWidth > 0 })),
    styleSheets: Array.from(document.styleSheets).map((s) => s.href ? s.href.split('/').pop() : 'inline'),
    scripts: qa('script[src]').map((s) => s.getAttribute('src')),
    tocPosition: qa('.toc').length ? getComputedStyle(qa('.toc')[0]).position : '',
    bodyBg: getComputedStyle(document.body).backgroundColor,
    h1Font: qa('h1').length ? getComputedStyle(qa('h1')[0]).fontSize : '',
  };
})()`;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const siteRoot = path.resolve(opts.root, 'site');
  if (!fs.existsSync(siteRoot)) throw new Error(`找不到站点目录: ${siteRoot}`);

  const chromePath = findChrome(opts.chrome);
  const problems = [];
  const report = { generatedAt: new Date().toISOString(), chrome: chromePath, siteRoot, checks: [], scrollSpyClick: [], scrollSpyPlain: [], noJs: [], linkChecks: [], problems };
  const addProblem = (message) => { problems.push(message); };
  let server = null, chrome = null, ws = null, userDataDir = null;
  const localLinks = new Map();
  let nextId = 1;
  const pending = new Map();
  let events = [];
  let seq = 0;

  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression, awaitPromise = false) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'unknown error';
      throw new Error('page evaluate failed: ' + detail);
    }
    return result.result.value;
  }

  // 必须确认地址已经切到新页面、文档已 complete，否则会读到上一个地址的 DOM。
  async function navigate(url) {
    events = [];
    const res = await send('Page.navigate', { url });
    if (res.errorText) throw new Error('navigate failed: ' + res.errorText + ' ' + url);
    const deadline = Date.now() + 15000;
    let ready = false;
    while (Date.now() < deadline) {
      try {
        ready = await evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`);
      } catch (_) {}
      if (ready) break;
      await sleep(50);
    }
    if (!ready) throw new Error('page did not finish loading: ' + url);
    await evaluate('document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : true', true);
    await sleep(120);
  }

  async function setViewport(vp) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.mobile,
      screenWidth: vp.width, screenHeight: vp.height,
    });
    await send('Emulation.setTouchEmulationEnabled', { enabled: vp.mobile, maxTouchPoints: vp.mobile ? 5 : 1 });
  }

  try {
    server = await startStaticServer(siteRoot);
    const origin = `http://127.0.0.1:${server.address().port}`;
    const cdpPort = await getFreePort();
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-checks-chrome-'));
    const args = [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-dev-shm-usage', `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`, 'about:blank',
    ];
    let chromeStderr = '';
    chrome = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    chrome.stderr.on('data', (chunk) => { if (chromeStderr.length < 20000) chromeStderr += String(chunk); });

    let version = null;
    const launchDeadline = Date.now() + 20000;
    while (Date.now() < launchDeadline) {
      if (chrome.exitCode !== null) throw new Error(`Chrome 提前退出（code ${chrome.exitCode}）: ${chromeStderr.slice(-1200)}`);
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
        if (res.ok) { version = await res.json(); break; }
      } catch (_) {}
      await sleep(120);
    }
    if (!version) throw new Error('Chrome 调试端口没有就绪。' + (chromeStderr ? ' ' + chromeStderr.slice(-1200) : ''));
    const tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const tab = tabs.find((t) => t.type === 'page');
    if (!tab) throw new Error('Chrome 没有可用的 page target');

    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const p = pending.get(message.id);
        if (!p) return;
        pending.delete(message.id);
        if (message.error) p.reject(new Error(JSON.stringify(message.error)));
        else p.resolve(message.result);
      } else if (message.method) {
        events.push(message);
      }
    });

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');

    console.log(`Chrome ${version.Browser || ''} @ ${origin}`);
    console.log(`static site: ${siteRoot}`);

    if (opts.screenshots) fs.mkdirSync(opts.screenshots, { recursive: true });

    const runs = [
      ...TARGETS.docs.map((doc) => ({ ...doc, doc })),
      ...TARGETS.extra_pages.map((page) => ({ ...page, doc: null })),
    ];
    for (const page of runs) {
      for (const vp of TARGETS.viewports) {
        if (page.viewports && !page.viewports.includes(vp.key)) continue;
        await setViewport(vp);
        await navigate(`${origin}/${page.html}?audit=${++seq}`);
        const audit = await evaluate(AUDIT);
        const problemsBefore = problems.length;
        const expect = (condition, message) => { if (!condition) addProblem(`${page.key}@${vp.key}: ${message}`); };
        const doc = page.doc;

        expect(audit.lang === 'zh-CN', `html lang should be zh-CN, got ${audit.lang}`);
        expect(audit.h1.length === 1, `应恰好 1 个 h1，实际 ${audit.h1.length}`);
        expect(audit.scroll.docScrollWidth <= audit.viewport.innerWidth + 1, `横向溢出：scrollWidth ${audit.scroll.docScrollWidth} > innerWidth ${audit.viewport.innerWidth}`);
        expect(audit.scroll.bodyScrollWidth <= audit.viewport.innerWidth + 1, `body 横向溢出：${audit.scroll.bodyScrollWidth}`);
        expect(audit.wide.length === 0, `有元素伸出视口: ${JSON.stringify(audit.wide)}`);
        expect(audit.duplicateIds.length === 0, `重复 id: ${audit.duplicateIds.join(', ')}`);
        expect(audit.brokenAnchors.length === 0, `锚点没有落点: ${JSON.stringify(audit.brokenAnchors)}`);
        expect(audit.imgs.every((img) => img.ok), `有图片加载失败: ${JSON.stringify(audit.imgs)}`);
        const failedEvents = events.filter((e) => e.method === 'Runtime.exceptionThrown'
          || (e.method === 'Log.entryAdded' && ['error', 'warning'].includes(e.params.entry.level))
          || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
        expect(failedEvents.length === 0, `浏览器报错: ${JSON.stringify(failedEvents).slice(0, 800)}`);

        if (doc) {
          expect(audit.h1[0] === doc.h1, `h1 不一致：期望「${doc.h1}」，实际「${audit.h1[0]}」`);
          expect(audit.sections.length === doc.sections, `章节数 ${audit.sections.length}，期望 ${doc.sections}`);
          expect(audit.tocLinks.length === doc.toc_items, `目录项 ${audit.tocLinks.length}，期望 ${doc.toc_items}`);
          expect(JSON.stringify(audit.tocLinks.map((item) => item.href)) === JSON.stringify(audit.sections.map((s) => '#' + s.id)), '目录链接和章节 id 的顺序不一致');
          expect(JSON.stringify(audit.tables.map((t) => t.rows)) === JSON.stringify(doc.table_rows), `表格数据行数 ${JSON.stringify(audit.tables.map((t) => t.rows))}，期望 ${JSON.stringify(doc.table_rows)}`);
          expect(audit.styleSheets.includes('docs.css'), `没有加载 docs.css: ${JSON.stringify(audit.styleSheets)}`);
          expect(audit.scripts.includes('docs.js'), `没有加载 docs.js: ${JSON.stringify(audit.scripts)}`);
          expect(audit.tocPosition === (vp.width > 1040 ? 'sticky' : 'static'), `目录定位在 ${vp.width}px 下为 ${audit.tocPosition || '空'}，不符合断点预期`);
          const stacked = vp.width <= 820;
          expect(audit.tables.every((t) => t.display === (stacked ? 'block' : 'table')), `表格在 ${vp.width}px 下应为 ${stacked ? '逐条卡片(block)' : '表格(table)'}`);
          if (stacked) expect(audit.tables.every((t) => t.thDisplay === 'block'), '窄屏下 thead 应为隐藏样式');
        }

        let shotFile = null;
        if (opts.screenshots && vp.screenshot) {
          const layout = await send('Page.getLayoutMetrics');
          const size = layout.cssContentSize;
          const shot = await send('Page.captureScreenshot', {
            format: 'png', captureBeyondViewport: true, fromSurface: true,
            clip: { x: 0, y: 0, width: Math.max(Math.ceil(size.width), audit.viewport.innerWidth), height: Math.ceil(size.height), scale: 1 },
          });
          shotFile = path.join(opts.screenshots, `${page.key}-${vp.key}.png`);
          fs.writeFileSync(shotFile, Buffer.from(shot.data, 'base64'));
        }

        report.checks.push({ page: page.key, viewport: vp.key, pass: problems.length === problemsBefore, problems: problems.slice(problemsBefore), metrics: { scroll: audit.scroll, font: audit.h1Font, tocPosition: audit.tocPosition }, audit, screenshot: shotFile });
        for (const link of audit.links) {
          if (/^(https?:|mailto:)/.test(link.href) || link.href.startsWith('#')) continue;
          const absolute = new URL(link.href, `${origin}/${page.html}`).href;
          if (!localLinks.has(absolute)) localLinks.set(absolute, { from: page.html, text: link.text });
        }
        console.log(`${problems.length === problemsBefore ? 'PASS' : 'FAIL'} ${page.key.padEnd(5)} ${vp.key.padStart(4)}  w=${audit.scroll.docScrollWidth}/${audit.viewport.innerWidth}  h=${audit.scroll.docScrollHeight}  wide=${audit.wide.length}  nodes=${audit.sections.length}  tables=${JSON.stringify(audit.tables.map((t) => t.rows))}${shotFile ? '  shot=' + path.basename(shotFile) : ''}`);
      }
    }

    // 首页的三张卡片应指向 HTML 文档；原 PDF 只作为页面内的下载回退，不再是卡片 href。
    const indexResult = report.checks.find((c) => c.page === 'index' && c.viewport === '1440');
    if (indexResult) {
      const hrefs = new Set(indexResult.audit.links.map((l) => l.href));
      for (const doc of TARGETS.docs) {
        const html = path.basename(doc.html);
        const pdf = path.basename(doc.pdf);
        if (!hrefs.has(html)) addProblem(`index: 首页缺少指向 ${html} 的链接`);
        if (hrefs.has(pdf)) addProblem(`index: 首页仍在直接链接 ${pdf}`);
      }
    } else {
      addProblem('index: 没有找到首页 1440px 的检查结果');
    }

    // 目录高亮：逐个点击 6 个目录项，每次等平滑滚动结束再读高亮。
    const desktop = TARGETS.viewports.find((v) => v.key === '1440') || TARGETS.viewports[0];
    await setViewport(desktop);
    for (const doc of TARGETS.docs) {
      await navigate(`${origin}/${doc.html}?spyclick=${++seq}`);
      const clicks = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const links = Array.from(document.querySelectorAll('.toc a[href^="#"]'));
        const out = [];
        for (const a of links) {
          const id = decodeURIComponent(a.hash.slice(1));
          a.click();
          await sleep(950);
          const active = document.querySelectorAll('.toc a.is-active');
          const rect = document.getElementById(id).getBoundingClientRect();
          out.push({ target: id, activeCount: active.length, activeHref: active[0] ? active[0].getAttribute('href') : null,
            current: active[0] ? active[0].getAttribute('aria-current') : null, sectionTop: Math.round(rect.top), scrollY: Math.round(window.scrollY),
            pass: active.length === 1 && active[0] === a && active[0].getAttribute('aria-current') === 'location' });
        }
        return out;
      })()`, true);
      report.scrollSpyClick.push({ page: doc.key, clicks });
      const bad = clicks.filter((c) => !c.pass);
      if (bad.length) addProblem(`${doc.key}: 点击目录后高亮不对 ${JSON.stringify(bad)}`);

      await navigate(`${origin}/${doc.html}?plain=${++seq}`);
      const plain = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const last = document.querySelector('.toc li:last-child a');
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
        await sleep(300);
        const atBottom = Array.from(document.querySelectorAll('.toc a.is-active')).map((a) => a.getAttribute('href'));
        window.scrollTo({ top: 0, behavior: 'instant' });
        await sleep(300);
        const atTop = Array.from(document.querySelectorAll('.toc a.is-active')).map((a) => a.getAttribute('href'));
        return { bottomActive: atBottom, bottomPass: atBottom.length === 1 && atBottom[0] === last.getAttribute('href'),
          topActive: atTop, topPass: atTop.length === 0 && !document.querySelector('.toc a[aria-current]') };
      })()`, true);
      report.scrollSpyPlain.push({ page: doc.key, ...plain });
      if (!plain.bottomPass || !plain.topPass) addProblem(`${doc.key}: 普通滚动的高亮不对 ${JSON.stringify(plain)}`);
    }
    console.log(`scrollspy click: ${report.scrollSpyClick.reduce((n, x) => n + x.clicks.filter((c) => c.pass).length, 0)}/${report.scrollSpyClick.reduce((n, x) => n + x.clicks.length, 0)}`);
    console.log(`scrollspy plain: ${report.scrollSpyPlain.filter((x) => x.bottomPass && x.topPass).length}/${report.scrollSpyPlain.length}`);

    // 关闭页面 JavaScript 后再打开：正文、目录和 PDF 回退必须仍是纯 HTML 可用。
    await send('Emulation.setScriptExecutionDisabled', { value: true });
    for (const doc of TARGETS.docs) {
      await navigate(`${origin}/${doc.html}?nojs=${++seq}`);
      const fallback = await evaluate(`(() => ({
        h1: document.querySelector('h1')?.innerText.replace(/\\s+/g, ' '),
        sections: document.querySelectorAll('article .sec').length,
        tables: document.querySelectorAll('article table').length,
        articleChars: document.querySelector('article.paper')?.innerText.length || 0,
        tocLinks: document.querySelectorAll('.toc a').length,
        jsOnlyActive: document.querySelectorAll('.toc a.is-active').length,
        pdfLink: document.querySelector('.download')?.getAttribute('href'),
        anchorsOk: Array.from(document.querySelectorAll('.toc a[href^="#"]')).every((a) => !!document.getElementById(a.hash.slice(1))),
      }))()`);
      const pass = fallback.h1 === doc.h1 && fallback.sections === doc.sections && fallback.tocLinks === doc.toc_items
        && fallback.articleChars > 500 && fallback.jsOnlyActive === 0 && fallback.pdfLink === path.basename(doc.pdf) && fallback.anchorsOk;
      report.noJs.push({ page: doc.key, pass, ...fallback });
      if (!pass) addProblem(`${doc.key}: 禁用 JS 后回退不完整 ${JSON.stringify(fallback)}`);
    }
    await send('Emulation.setScriptExecutionDisabled', { value: false });
    console.log(`no-JS fallback: ${report.noJs.filter((x) => x.pass).length}/${report.noJs.length}`);

    // 本地链接逐条 GET，不只看 href 写没写。
    for (const [url, info] of [...localLinks.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      let record;
      try {
        const res = await fetch(url);
        const bytes = (await res.arrayBuffer()).byteLength;
        record = { url, ...info, status: res.status, bytes, ok: res.ok };
      } catch (error) {
        record = { url, ...info, status: 0, ok: false, error: String(error) };
      }
      report.linkChecks.push(record);
      if (!record.ok) addProblem(`${info.from}: 本地链接 ${url} -> ${record.status} ${record.error || ''}`);
    }
    console.log(`local links: ${report.linkChecks.filter((l) => l.ok).length}/${report.linkChecks.length}`);

    const ok = problems.length === 0;
    if (!ok) {
      console.log('FAILURES:');
      for (const message of problems) console.log(' - ' + message);
    }
    if (opts.report) {
      fs.mkdirSync(path.dirname(opts.report), { recursive: true });
      fs.writeFileSync(opts.report, JSON.stringify(report, null, 2), 'utf8');
      console.log('report: ' + opts.report);
    }
    if (opts.screenshots) console.log('screenshots: ' + opts.screenshots);
    console.log('RESULT: ' + (ok ? 'PASS' : 'FAIL'));
    process.exitCode = ok ? 0 : 1;
  } finally {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try { send('Browser.close').catch(() => {}); } catch (_) {}
      await sleep(300);
      try { ws.close(); } catch (_) {}
    }
    if (chrome && chrome.exitCode === null) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
      else chrome.kill('SIGKILL');
    }
    if (server) await new Promise((resolve) => server.close(resolve));
    if (userDataDir) {
      for (let i = 0; i < 5; i++) {
        try { fs.rmSync(userDataDir, { recursive: true, force: true }); break; } catch (_) { await sleep(150); }
      }
    }
  }
}

main().catch((error) => {
  console.error('ERROR: ' + (error && error.stack ? error.stack : String(error)));
  process.exitCode = 1;
});
