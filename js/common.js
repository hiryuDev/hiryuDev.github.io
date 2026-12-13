/* =========================================================
   共通ヘルパー（index.html / work.html で使用）
   ========================================================= */
(function () {
  'use strict';

  const ICONS = 'images/icons.svg';

  /** 要素を作る。文字列の子は textContent として入るので HTML は混入しない */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  /** <svg><use href="images/icons.svg#id"></svg> */
  function icon(id, cls) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    if (cls) svg.setAttribute('class', cls);
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', `${ICONS}#${id}`);
    svg.append(use);
    return svg;
  }

  /** JSON を読む（GitHub Pages のキャッシュで古いデータが出ないよう no-cache） */
  async function loadJSON(path) {
    const res = await fetch(path, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${path} を読み込めませんでした (${res.status})`);
    return res.json();
  }

  async function loadData() {
    const [site, works] = await Promise.all([
      loadJSON('data/site.json'),
      loadJSON('data/works.json'),
    ]);
    return { site, works: Array.isArray(works) ? works : [] };
  }

  /** 公開設定の作品だけ（published が false のものは除く） */
  function publishedWorks(works) {
    return works.filter((w) => w && w.id && w.published !== false);
  }

  /** http(s)・mailto・相対パスだけ許可する */
  function safeUrl(url) {
    if (!url) return '';
    const s = String(url).trim();
    if (/^(https?:|mailto:)/i.test(s)) return s;
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return ''; // javascript: などは捨てる
    return s;
  }

  function isExternal(url) { return /^https?:/i.test(url); }

  /** YouTube の URL から動画IDを取り出す */
  function youtubeId(url) {
    if (!url) return null;
    const m = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
    return m ? m[1] : null;
  }

  /** "a.b.c" の形でオブジェクトの値を取る */
  function pick(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }

  /** data-bind="profile.name" の要素に値を流し込む（改行は CSS の pre-line でそのまま出る） */
  function bindText(root, data) {
    root.querySelectorAll('[data-bind]').forEach((el) => {
      const v = pick(data, el.dataset.bind);
      if (v === undefined) return; // データに無い項目は HTML に書いた初期の文章のまま
      el.textContent = v == null ? '' : String(v);
    });
  }

  function tagList(items) {
    if (!items || !items.length) return null;
    return h('ul', { class: 'tags' }, items.map((t) => h('li', { text: t })));
  }

  /** 差し替えが終わったら文章を表示する */
  function revealText() { document.documentElement.classList.remove('is-loading'); }

  /** 作品のAI使用情報を整理して返す。{ none: true } / { uses: [...] } / null（未記入） */
  function aiInfo(w) {
    const ai = (w && w.ai) || {};
    const uses = (ai.uses || []).filter((u) => u && (u.area || u.tool || u.detail));
    if (uses.length) return { uses, areas: [...new Set(uses.map((u) => u.area).filter(Boolean))] };
    if (ai.none) return { none: true };
    return null;
  }

  /**
   * 作品の分類（作品一覧のタブ）。増やすときはここと js/admin.js の PLATFORMS の両方に足す。
   * id は保存される値、label は画面に出る名前。
   */
  const PLATFORMS = [
    { id: 'switch', label: 'Switch' },
    { id: 'unityroom', label: 'unityroom' },
    { id: 'directx', label: 'DirectX' },
  ];
  function platformsOf(w) {
    const ids = Array.isArray(w && w.platforms) ? w.platforms : [];
    return PLATFORMS.filter((p) => ids.includes(p.id));
  }
  function platformTags(w) {
    const ps = platformsOf(w);
    if (!ps.length) return null;
    return h('ul', { class: 'platforms', 'aria-label': '分類' }, ps.map((p) => h('li', { class: `platform platform--${p.id}`, text: p.label })));
  }

  /** 遊べるURLがあれば「○○で遊ぶ」ボタンを作る */
  function playButton(w, small) {
    const url = safeUrl(w && w.playUrl);
    if (!url) return null;
    const where = /unityroom\.com/i.test(url) ? 'unityroomで遊ぶ' : /itch\.io/i.test(url) ? 'itch.ioで遊ぶ' : 'ブラウザで遊ぶ';
    return h('a', { class: `play-button${small ? ' play-button--small' : ''}`, href: url, target: '_blank', rel: 'noopener' },
      icon('i-play', 'play-button__icon'), h('span', { text: where }));
  }

  /* ---------- サムネイル：画像・GIF・動画（mp4 / webm） ---------- */
  const isVideo = (src) => /\.(mp4|webm)(\?|#|$)/i.test(src || '');

  // 動画のサムネは、画面に見えている間だけ再生する（重さ対策）
  const videoIO = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      const v = en.target;
      if (en.isIntersecting && !reducedMotion()) { const p = v.play(); if (p && p.catch) p.catch(() => {}); } else v.pause();
    });
  }, { rootMargin: '100px' }) : null;

  /**
   * 16:9 でない画像・GIF・動画（正方形のGIFなど）は、切り取らずに全体を見せる。
   * 作品ページの大きな枠は、元の縦横比に合わせて枠の形を変え、元の2倍より大きくは引き伸ばさない。
   */
  function fitToRatio(el, w, h) {
    if (!w || !h || Math.abs(w / h - 16 / 9) < 0.06) return;
    el.classList.add('is-fit');
    const box = el.closest('.video');
    if (box) {
      box.classList.add('video--fit');
      box.style.aspectRatio = `${w} / ${h}`;
      box.style.maxWidth = `${w * 2 + 20}px`;
    }
  }

  /** サムネイル用の要素を作る。動画なら音なし・ループ・自動再生（動きを減らす設定では止めたまま） */
  function thumbMedia(src, alt) {
    if (isVideo(src)) {
      const v = h('video', { src, muted: true, loop: true, playsinline: true, preload: 'metadata', 'aria-label': alt || null });
      v.muted = true; // 自動再生には muted の指定が必要
      v.addEventListener('loadedmetadata', () => fitToRatio(v, v.videoWidth, v.videoHeight));
      if (videoIO) videoIO.observe(v);
      return v;
    }
    const img = h('img', { src, alt: alt || '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('load', () => fitToRatio(img, img.naturalWidth, img.naturalHeight));
    return img;
  }

  /** 作品の状態（完成・プロトタイプなど）をスタンプとして作る */
  function stageStamp(w) {
    const v = w && typeof w.stage === 'string' ? w.stage.trim() : '';
    if (!v) return null;
    return h('span', { class: `stamp${/完成|リリース/.test(v) ? ' stamp--done' : ''}`, text: v });
  }

  function reducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  window.Log = { h, icon, loadData, publishedWorks, safeUrl, isExternal, youtubeId, pick, bindText, tagList, reducedMotion, revealText, aiInfo, stageStamp, PLATFORMS, platformsOf, platformTags, playButton, isVideo, thumbMedia };
})();
