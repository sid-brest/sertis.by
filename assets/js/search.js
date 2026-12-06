/* ==========================================================================
   Поиск по сайту: лупа в шапке -> модальное окно с живой выдачей
   - индекс search-index.json подгружается лениво (и заранее — при наведении
     на лупу);
   - каждое слово запроса ищется по подстроке, слова комбинируются (И);
   - ранжирование: заголовок страницы > заголовки секций > текст;
   - индекс двуязычный: тексты хранятся парами «русский сегмент / беларускі
     сегмент» (собирается build-search-index.py), поэтому поиск идёт по обоим
     языкам, а выдача показывается на языке режима — без запросов к
     внешним сервисам перевода;
   - выдача: сниппет с подсветкой <mark>, топ-20, навигация стрелками.
   ========================================================================== */
(() => {
  "use strict";

  // Вычисляем корень сайта от URL самого скрипта (assets/js/search.js -> /),
  // чтобы поиск работал и на корневых страницах, и на вложенных URL ошибок
  const SITE_BASE = (() => {
    try {
      if (document.currentScript?.src) {
        return new URL("../../", document.currentScript.src).pathname;
      }
    } catch {
      /* fallback */
    }
    return "/";
  })();

  const INDEX_URL = `${SITE_BASE}search-index.json`;
  const MAX_WORDS = 8; // больше слов из запроса / ?find= не учитываем
  const MIN_CHARS = 2; // минимум символов для запроса
  const DEBOUNCE_MS = 60; // пауза перед поиском после ввода
  const MAX_RESULTS = 20; // максимум результатов
  const SNIPPET_MIN = 140; // сниппет добирает соседние сегменты до этой длины
  const SNIPPET_MAX = 260; // и обрезается на этой длине
  const MAX_MARKS = 300; // максимум подсвеченных вхождений на странице
  const FIND_TIMEOUT_MS = 15000; // сколько ждём перевод страницы Google Translate
  const FIND_QUIET_MS = 200; // пауза после последней правки DOM перед повторной попыткой

  let indexPromise = null; // ленивая загрузка индекса
  let pages = null; // подготовленные страницы (нормализованные поля)
  let modal = null;
  let input = null;
  let resultsEl = null;
  let statusEl = null;
  let triggerBtn = null;
  let activeIdx = -1; // подсвеченный результат (стрелки)
  let currentHits = [];
  let debounceTimer = null;

  /* ------------------------- тексты интерфейса ------------------------- */

  const UI = {
    ru: {
      minChars: `Введите запрос — минимум ${MIN_CHARS} символа.`,
      moreChars: (n) => `Ещё ${n} символ(а)…`,
      loading: "Загрузка индекса…",
      loadFail: "Не удалось загрузить индекс поиска. Попробуйте обновить страницу.",
      notFound: "Ничего не найдено.",
      emptyHtml: (q) =>
        `По запросу <strong>${escapeHtml(q)}</strong> ничего не найдено.` +
        "<br />Попробуйте другое слово или часть слова (например, «сертиф»).",
      found: (n, more) => `Найдено: ${n}${more ? " и более" : ""}`,
      placeholder: "Поиск по сайту…",
      label: "Поиск по сайту",
      clear: "Очистить запрос",
      close: "Закрыть поиск",
    },
    be: {
      minChars: `Увядзіце запыт — мінімум ${MIN_CHARS} сімвалы.`,
      moreChars: (n) => `Яшчэ ${n} сімвал(ы)…`,
      loading: "Загрузка індэкса…",
      loadFail: "Не ўдалося загрузіць індэкс пошуку. Паспрабуйце абнавіць старонку.",
      notFound: "Нічога не знойдзена.",
      emptyHtml: (q) =>
        `Па запыце <strong>${escapeHtml(q)}</strong> нічога не знойдзена.` +
        "<br />Паспрабуйце іншае слова або частку слова (напрыклад, «сертыф»).",
      found: (n, more) => `Знойдзена: ${n}${more ? " і больш" : ""}`,
      placeholder: "Пошук па сайце…",
      label: "Пошук па сайце",
      clear: "Ачысціць запыт",
      close: "Закрыць пошук",
    },
  };

  const isBeMode = () =>
    /(?:^|;\s*)googtrans=\/ru\/be(?:;|$)/.test(document.cookie);

  const ui = () => UI[isBeMode() ? "be" : "ru"];

  /* ------------------------- утилиты ------------------------- */

  const norm = (s) => s.toLowerCase().replace(/ё/g, "е");

  const ESC_MAP = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ESC_MAP[c]);

  const debounce = (fn, ms) =>
    function (...args) {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => fn.apply(this, args), ms);
    };

  const queryWords = (q) =>
    norm(q).split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);

  /* ------------------------- индекс ------------------------- */

  const makeVariant = (title, heads, segs) => {
    const starts = [];
    let pos = 0;
    for (let i = 0; i < segs.length; i++) {
      starts.push(pos);
      pos += segs[i].length + 1;
    }
    const text = segs.join(" ");
    return {
      title,
      ltitle: norm(title),
      lheads: heads.map((h) => ({ t: norm(h.t), id: h.id })),
      segs,
      ltext: norm(text),
      starts,
    };
  };

  const loadIndex = () => {
    if (!indexPromise) {
      indexPromise = fetch(INDEX_URL, { cache: "no-cache" })
        .then((resp) => {
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return resp.json();
        })
        .then((data) => {
          pages = (data.pages || []).map((p) => {
            const segs = p.segs || [];
            const heads = p.headings || [];
            const hasBe = Boolean(p.titleBe) && segs.length > 0 && segs[0].length > 1;
            return {
              url: p.url,
              ru: makeVariant(
                p.title,
                heads.map((h) => ({ t: h.t, id: h.id || "" })),
                segs.map((s) => s[0])
              ),
              be: hasBe
                ? makeVariant(
                    p.titleBe,
                    heads.map((h) => ({ t: h.b || h.t, id: h.id || "" })),
                    segs.map((s) => s[1])
                  )
                : null,
            };
          });
          return pages;
        })
        .catch((err) => {
          indexPromise = null;
          throw err;
        });
    }
    return indexPromise;
  };

  /* ------------------------- поиск ------------------------- */

  const WORD_START_RE = /[\s\-—–(«"']/;

  const wordScore = (v, w) => {
    let best = -1;
    let inTitle = false;
    let headingHit = -1;

    const pos = v.ltitle.indexOf(w);
    if (pos >= 0) {
      const startBonus = pos === 0 || WORD_START_RE.test(v.ltitle.charAt(pos - 1));
      best = startBonus ? 6 : 5;
      inTitle = true;
    }

    for (let i = 0; i < v.lheads.length; i++) {
      const hp = v.lheads[i].t.indexOf(w);
      if (hp >= 0) {
        const hStart = hp === 0 || WORD_START_RE.test(v.lheads[i].t.charAt(hp - 1));
        const hs = hStart ? 4 : 3;
        if (hs > best) {
          best = hs;
          headingHit = i;
        }
      }
    }

    if (v.ltext.indexOf(w) >= 0 && 1 > best) {
      best = 1;
      headingHit = -1;
    }

    if (best < 0) return null;
    return { score: best, heading: inTitle ? -1 : headingHit };
  };

  const scoreVariant = (v, words) => {
    let total = 0;
    let anchorHeading = -1;
    for (let j = 0; j < words.length; j++) {
      const r = wordScore(v, words[j]);
      if (!r) return null;
      total += r.score;
      if (anchorHeading < 0 && r.heading >= 0) anchorHeading = r.heading;
    }

    let density = 0;
    let from = 0;
    while (density < 5) {
      const p = v.ltext.indexOf(words[0], from);
      if (p < 0) break;
      density++;
      from = p + words[0].length;
    }
    total += density;

    return { score: total, heading: anchorHeading };
  };

  const searchWords = (words) => {
    if (!pages || !words.length) return [];

    const modeBe = isBeMode();
    const hits = [];
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const ru = scoreVariant(page.ru, words);
      const be = page.be ? scoreVariant(page.be, words) : null;
      if (!ru && !be) continue;

      let matchBe;
      if (ru && be) {
        matchBe = be.score !== ru.score ? be.score > ru.score : modeBe;
      } else {
        matchBe = Boolean(be);
      }
      const picked = matchBe ? be : ru;
      const variant = matchBe ? page.be : page.ru;

      hits.push({
        page,
        score: picked.score,
        anchor: picked.heading >= 0 ? variant.lheads[picked.heading].id : "",
        matchBe,
      });
    }

    hits.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.page.url.localeCompare(b.page.url);
    });
    return hits.slice(0, MAX_RESULTS);
  };

  /* ------------------------- выдача ------------------------- */

  const segmentAt = (starts, pos) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  const findRanges = (lower, words) => {
    const ranges = [];
    for (let i = 0; i < words.length; i++) {
      if (!words[i]) continue;
      let from = 0;
      for (;;) {
        const p = lower.indexOf(words[i], from);
        if (p < 0) break;
        ranges.push([p, p + words[i].length]);
        from = p + words[i].length;
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (let r = 0; r < ranges.length; r++) {
      const last = merged[merged.length - 1];
      if (last && ranges[r][0] <= last[1]) {
        last[1] = Math.max(last[1], ranges[r][1]);
      } else {
        merged.push(ranges[r]);
      }
    }
    return merged;
  };

  const highlight = (text, words) => {
    const ranges = findRanges(norm(text), words);
    if (!ranges.length) return escapeHtml(text);

    let out = "";
    let cursor = 0;
    for (let m = 0; m < ranges.length; m++) {
      out += escapeHtml(text.slice(cursor, ranges[m][0]));
      out += `<mark>${escapeHtml(text.slice(ranges[m][0], ranges[m][1]))}</mark>`;
      cursor = ranges[m][1];
    }
    out += escapeHtml(text.slice(cursor));
    return out;
  };

  const buildSnippet = (page, words, matchBe, showBe) => {
    const m = matchBe ? page.be : page.ru;
    const shown = showBe ? page.be : page.ru;
    let firstPos = -1;
    for (let i = 0; i < words.length; i++) {
      const p = m.ltext.indexOf(words[i]);
      if (p >= 0 && (firstPos < 0 || p < firstPos)) firstPos = p;
    }
    if (firstPos < 0) firstPos = 0;

    const si = segmentAt(m.starts, firstPos);
    let text = shown.segs[si] || "";
    for (let k = si + 1; k < shown.segs.length && text.length < SNIPPET_MIN; k++) {
      text += ` ${shown.segs[k]}`;
    }
    const cut = text.length > SNIPPET_MAX;
    if (cut) text = text.slice(0, SNIPPET_MAX);

    const body = matchBe === showBe ? highlight(text, words) : escapeHtml(text);
    return (si > 0 ? "…" : "") + body + (cut ? "…" : "");
  };

  const setStatus = (text) => {
    if (statusEl) statusEl.textContent = text;
  };

  const render = (query) => {
    const words = queryWords(query);
    const t = ui();
    const showBe = isBeMode();

    if (!pages) {
      setStatus(t.loading);
      return;
    }

    if (!words.length) {
      currentHits = [];
      resultsEl.innerHTML = "";
      setStatus(t.minChars);
      return;
    }

    currentHits = searchWords(words);
    activeIdx = -1;
    input.removeAttribute("aria-activedescendant");

    if (!currentHits.length) {
      resultsEl.innerHTML = `<li class="search-modal__empty">${t.emptyHtml(query)}</li>`;
      setStatus(t.notFound);
      return;
    }

    const html = [];
    for (let i = 0; i < currentHits.length; i++) {
      const hit = currentHits[i];
      const page = hit.page;
      const showPageBe = showBe && Boolean(page.be);
      const shown = showPageBe ? page.be : page.ru;
      const href =
        `${SITE_BASE}${page.url}?find=${encodeURIComponent(words.join(" "))}` +
        (hit.anchor ? `&sec=${encodeURIComponent(hit.anchor)}` : "");
      const title =
        hit.matchBe === showPageBe
          ? highlight(shown.title, words)
          : escapeHtml(shown.title);
      html.push(
        `<li class="search-result" role="option" id="search-result-${i}">` +
          `<a class="search-result__link" href="${escapeHtml(href)}">` +
          `<span class="search-result__title">${title}</span>` +
          `<span class="search-result__url">${escapeHtml(page.url + (hit.anchor ? `#${hit.anchor}` : ""))}</span>` +
          `<span class="search-result__snippet">${buildSnippet(page, words, hit.matchBe, showPageBe)}</span>` +
          "</a></li>"
      );
    }
    resultsEl.innerHTML = html.join("");
    setStatus(t.found(currentHits.length, currentHits.length === MAX_RESULTS));
    resultsEl.scrollTop = 0;
  };

  /* ------------------------- модалка ------------------------- */

  const buildModal = () => {
    if (modal) return modal;

    modal = document.createElement("div");
    modal.className = "search-modal notranslate";
    modal.setAttribute("translate", "no");
    modal.id = "searchModal";
    modal.setAttribute("aria-hidden", "true");
    modal.innerHTML =
      '<div class="search-modal__backdrop" data-search-close></div>' +
      '<div class="search-modal__dialog" role="dialog" aria-modal="true">' +
      '<div class="search-modal__bar">' +
      '<i class="bi bi-search search-modal__icon" aria-hidden="true"></i>' +
      '<input type="text" class="search-modal__input" id="searchInput" ' +
      'autocomplete="off" spellcheck="false" aria-controls="searchResults" />' +
      '<button type="button" class="search-modal__clear" id="searchClear" hidden>' +
      '<i class="bi bi-trash3" aria-hidden="true"></i></button>' +
      '<button type="button" class="search-modal__close" data-search-close>' +
      '<i class="bi bi-x-lg" aria-hidden="true"></i></button>' +
      "</div>" +
      '<div class="search-modal__status" id="searchStatus" role="status" aria-live="polite"></div>' +
      '<ul class="search-modal__results" id="searchResults" role="listbox"></ul>' +
      "</div>";
    document.body.appendChild(modal);

    input = modal.querySelector("#searchInput");
    statusEl = modal.querySelector("#searchStatus");
    resultsEl = modal.querySelector("#searchResults");

    modal.addEventListener("click", (e) => {
      if (e.target.closest("[data-search-close]")) closeModal();
    });

    input.addEventListener(
      "input",
      debounce(() => {
        const q = input.value;
        const len = norm(q).length;
        if (len < MIN_CHARS) {
          currentHits = [];
          resultsEl.innerHTML = "";
          setStatus(len ? ui().moreChars(MIN_CHARS - len) : ui().minChars);
          return;
        }
        render(q);
      }, DEBOUNCE_MS)
    );

    input.addEventListener("keydown", onInputKey);
    modal.addEventListener("keydown", trapTab);

    const clearBtn = modal.querySelector("#searchClear");
    input.addEventListener("input", () => {
      clearBtn.hidden = !input.value;
    });
    clearBtn.addEventListener("click", () => {
      input.value = "";
      clearBtn.hidden = true;
      currentHits = [];
      resultsEl.innerHTML = "";
      setStatus(ui().minChars);
      input.focus();
    });

    return modal;
  };

  const applyUiLang = () => {
    const t = ui();
    input.placeholder = t.placeholder;
    input.setAttribute("aria-label", t.label);
    modal.querySelector(".search-modal__dialog").setAttribute("aria-label", t.label);
    modal.querySelector("#searchClear").setAttribute("aria-label", t.clear);
    modal.querySelector(".search-modal__close").setAttribute("aria-label", t.close);
  };

  const showCurrentQuery = () => {
    if (norm(input.value).length >= MIN_CHARS) render(input.value);
    else setStatus(ui().minChars);
  };

  const openModal = () => {
    buildModal();
    applyUiLang();
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    if (triggerBtn) triggerBtn.setAttribute("aria-expanded", "true");
    document.body.style.overflow = "hidden";
    input.focus();
    input.select();
    if (!pages) {
      setStatus(ui().loading);
      loadIndex().then(showCurrentQuery, () => {
        setStatus(ui().loadFail);
      });
    } else {
      showCurrentQuery();
    }
  };

  const closeModal = () => {
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    if (triggerBtn) triggerBtn.setAttribute("aria-expanded", "false");
    document.body.style.overflow = "";
    if (triggerBtn) triggerBtn.focus();
  };

  const isOpen = () => Boolean(modal && modal.classList.contains("is-open"));

  /* ------------------------- клавиатура ------------------------- */

  const moveActive = (delta) => {
    const items = resultsEl.querySelectorAll(".search-result");
    if (!items.length) return;
    if (activeIdx >= 0 && items[activeIdx]) {
      items[activeIdx].classList.remove("is-active");
      items[activeIdx].removeAttribute("aria-selected");
    }
    activeIdx = (activeIdx + delta + items.length) % items.length;
    const el = items[activeIdx];
    el.classList.add("is-active");
    el.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", el.id);
    el.scrollIntoView({ block: "nearest" });
  };

  const trapTab = (e) => {
    if (e.key !== "Tab") return;
    const focusable = Array.from(
      modal.querySelectorAll("input, button, a[href]")
    ).filter((el) => !el.hidden && !el.disabled);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const openActive = () => {
    const items = resultsEl.querySelectorAll(".search-result__link");
    const target = items[activeIdx >= 0 ? activeIdx : 0];
    if (target) {
      window.location.href = target.getAttribute("href");
    }
  };

  const onInputKey = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      openActive();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeModal();
    }
  };

  /* ------------------------- диплинк ?find= ------------------------- */

  const scrollToMark = (el) => {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const marks = document.querySelectorAll("mark.search-hit");
    marks.forEach((m) => m.classList.add("is-pulse"));
    setTimeout(() => {
      marks.forEach((m) => m.classList.remove("is-pulse"));
    }, 3000);
  };

  const markAllMatches = (words) => {
    const main = document.querySelector("main");
    if (!main) return null;

    const nodes = [];
    const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        const tag = p.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") {
          return NodeFilter.FILTER_REJECT;
        }
        if (p.closest("mark.search-hit")) return NodeFilter.FILTER_REJECT;
        if (!node.nodeValue || !node.nodeValue.trim()) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    while (walk.nextNode()) nodes.push(walk.currentNode);

    const lowerJoined = norm(nodes.map((n) => n.nodeValue).join(" "));
    for (let i = 0; i < words.length; i++) {
      if (lowerJoined.indexOf(words[i]) < 0) return null;
    }

    const created = [];
    let count = 0;
    for (let n = 0; n < nodes.length && count < MAX_MARKS; n++) {
      const node = nodes[n];
      const text = node.nodeValue;
      const ranges = findRanges(norm(text), words);
      if (!ranges.length) continue;

      const frag = document.createDocumentFragment();
      let cursor = 0;
      for (let r = 0; r < ranges.length && count < MAX_MARKS; r++) {
        if (ranges[r][0] > cursor) {
          frag.appendChild(document.createTextNode(text.slice(cursor, ranges[r][0])));
        }
        const wrap = document.createElement("mark");
        wrap.className = "search-hit";
        wrap.textContent = text.slice(ranges[r][0], ranges[r][1]);
        frag.appendChild(wrap);
        created.push(wrap);
        cursor = ranges[r][1];
        count++;
      }
      if (cursor < text.length) {
        frag.appendChild(document.createTextNode(text.slice(cursor)));
      }
      node.parentNode.replaceChild(frag, node);
    }
    if (!created.length) return null;
    const visible = created.filter((m) => m.getClientRects().length > 0);
    return visible.length ? visible[0] : created[0];
  };

  const initFind = () => {
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return;
    }
    const find = (params.get("find") || "").trim();
    const sec = params.get("sec") || "";
    if (!find && !sec) return;

    if ("scrollRestoration" in history) history.scrollRestoration = "manual";

    const words = queryWords(find);
    let found = false;
    let secScrolled = false;

    const scrollToSec = () => {
      if (!sec || secScrolled) return;
      const el = document.getElementById(sec);
      if (el) {
        secScrolled = true;
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };

    const tryWords = (list) => {
      if (found) return true;
      const marked = markAllMatches(list);
      if (marked) {
        found = true;
        scrollToMark(marked);
        return true;
      }
      return false;
    };

    if (words.length && tryWords(words)) return;
    scrollToSec();
    if (!words.length) return;

    const main = document.querySelector("main");
    if (!main || !("MutationObserver" in window)) return;

    let quietTimer = null;
    let giveUpTimer = null;
    const stop = () => {
      observer.disconnect();
      clearTimeout(quietTimer);
      clearTimeout(giveUpTimer);
    };
    const observer = new MutationObserver(() => {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => {
        if (tryWords(words)) stop();
      }, FIND_QUIET_MS);
    });

    observer.observe(main, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    giveUpTimer = setTimeout(stop, FIND_TIMEOUT_MS);
  };

  /* ------------------------- инициализация ------------------------- */

  const init = () => {
    triggerBtn = document.getElementById("headerSearchBtn");

    initFind();

    if (!triggerBtn) return;

    ["pointerenter", "focus", "touchstart"].forEach((evt) => {
      triggerBtn.addEventListener(
        evt,
        () => {
          loadIndex().catch(() => {});
        },
        { once: true, passive: true }
      );
    });

    triggerBtn.addEventListener("click", () => {
      if (isOpen()) closeModal();
      else openModal();
    });

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        if (!isOpen()) openModal();
        else input.focus();
        return;
      }
      if (e.key === "Escape" && isOpen()) {
        e.preventDefault();
        closeModal();
      }
      if (
        e.key === "/" &&
        !isOpen() &&
        !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || "").toUpperCase()) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        openModal();
      }
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
