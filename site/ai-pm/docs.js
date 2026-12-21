/* 文档页：滚动时高亮目录里的当前章节；点击目录后，高亮停在被点的那一节。
   关闭 JS 时锚点仍然可用，只是没有高亮。 */
(function () {
  'use strict';

  var links = Array.prototype.slice.call(document.querySelectorAll('.toc a[href^="#"]'));
  var entries = links.map(function (link) {
    return { link: link, id: decodeURIComponent(link.hash.slice(1)) };
  }).filter(function (entry) { return !!document.getElementById(entry.id); });

  if (!entries.length) return;

  var ticking = false;
  var lockedId = null; // 用户刚点过或从带 hash 的链接进来：先听他点的，滚轮/触摸/按键后再交还给滚动位置。

  function hasId(id) {
    return entries.some(function (entry) { return entry.id === id; });
  }

  function setActive(id) {
    entries.forEach(function (entry) {
      var active = entry.id === id;
      entry.link.classList.toggle('is-active', active);
      if (active) entry.link.setAttribute('aria-current', 'location');
      else entry.link.removeAttribute('aria-current');
    });
  }

  function update() {
    ticking = false;
    if (lockedId) return;
    var scrollTop = window.scrollY || window.pageYOffset || 0;
    var documentHeight = Math.max(
      document.documentElement.scrollHeight || 0,
      document.body ? document.body.scrollHeight : 0
    );
    var current = '';

    if (window.innerHeight + scrollTop >= documentHeight - 2) {
      // 到文末时，最后几节无法滚到视口顶部，直接高亮最后一节。
      current = entries[entries.length - 1].id;
    } else {
      // 锚点跳转会把标题放在视口顶部下方约 26px；探测线取 110px。
      var probe = scrollTop + 110;
      entries.forEach(function (entry) {
        var top = document.getElementById(entry.id).getBoundingClientRect().top + scrollTop;
        if (top <= probe) current = entry.id;
      });
    }
    setActive(current);
  }

  function requestUpdate() {
    if (ticking || lockedId) return;
    ticking = true;
    window.requestAnimationFrame(update);
  }

  function lockTo(id) {
    if (!hasId(id)) return;
    lockedId = id;
    setActive(id);
  }

  function release() {
    if (!lockedId) return;
    lockedId = null;
    requestUpdate();
  }

  links.forEach(function (link) {
    link.addEventListener('click', function () {
      lockTo(decodeURIComponent(link.hash.slice(1)));
    });
  });

  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', function () { release(); requestUpdate(); });
  window.addEventListener('wheel', release, { passive: true });
  window.addEventListener('touchstart', release, { passive: true });
  window.addEventListener('keydown', release, true);
  document.addEventListener('pointerdown', function (event) {
    if (lockedId && event.target && event.target.closest && !event.target.closest('.toc')) release();
  });

  window.addEventListener('hashchange', function () {
    var id = '';
    try { id = decodeURIComponent(window.location.hash.slice(1)); } catch (_) {}
    if (hasId(id)) lockTo(id);
    else release();
  });

  var initial = '';
  try { initial = decodeURIComponent(window.location.hash.slice(1)); } catch (_) {}
  if (hasId(initial)) lockTo(initial);
  else update();
})();
