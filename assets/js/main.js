(() => {
  "use strict";

  const mainScriptSrc =
    document.currentScript && document.currentScript.src
      ? document.currentScript.src
      : "";

  /* ------------------------- HTTPS редирект (только продакшен) ------------------------- */
  const isLocalHost =
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1" ||
    location.hostname === "[::1]" ||
    location.hostname === "";
  if (location.protocol === "http:" && !isLocalHost) {
    location.replace(location.href.replace(/^http:/, "https:"));
    return;
  }

  /* ------------------------- Вспомогательные функции ------------------------- */
  const isBeMode = () =>
    /(?:^|;\s*)googtrans=\/ru\/be(?:;|$)/.test(document.cookie);

  const cookieFlags = () =>
    "; path=/; SameSite=Lax" + (location.protocol === "https:" ? "; Secure" : "");

  const setLangCookie = (name, value) => {
    const flags = cookieFlags();
    document.cookie = `${name}=${value}${flags}`;
    if (!isLocalHost) {
      document.cookie = `${name}=${value}${flags}; domain=${location.hostname}`;
    }
  };

  const clearLangCookie = (name) => {
    const expired = "; expires=Thu, 01 Jan 1970 00:00:00 UTC" + cookieFlags();
    document.cookie = `${name}=${expired}`;
    if (!isLocalHost) {
      document.cookie = `${name}=${expired}; domain=${location.hostname}`;
    }
  };

  /* ------------------------- Тема оформления (устройство / выбор пользователя) ------------------------- */
  const THEME_KEY = "sertis_theme";

  const readSavedTheme = () => {
    try {
      const stored = localStorage.getItem(THEME_KEY);
      if (stored === "dark" || stored === "light") return stored;
    } catch {
      /* localStorage недоступен — пробуем cookie */
    }
    const m = document.cookie.match(
      /(?:^|;\s*)sertis_theme=(dark|light)(?:;|$)/
    );
    return m ? m[1] : null;
  };

  const saveTheme = (theme) => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* остаётся cookie */
    }
    const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString();
    const tail = `; expires=${expires}` + cookieFlags();
    document.cookie = `${THEME_KEY}=${theme}${tail}`;
    if (!isLocalHost) {
      document.cookie = `${THEME_KEY}=${theme}${tail}; domain=${location.hostname}`;
    }
  };

  const getSystemTheme = () =>
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";

  const initTheme = () => {
    const be = isBeMode();
    const labels = be
      ? {
          toDark: "Уключыць цёмную тэму",
          toLight: "Уключыць светлую тэму",
        }
      : {
          toDark: "Включить тёмную тему",
          toLight: "Включить светлую тему",
        };

    let btn = document.getElementById("headerThemeBtn");
    if (!btn) {
      const anchor =
        document.getElementById("headerSearchBtn") ||
        document.getElementById("langSwitcher");
      if (anchor && anchor.parentNode) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.id = "headerThemeBtn";
        btn.className = "header-theme-btn notranslate";
        btn.setAttribute("translate", "no");
        btn.innerHTML =
          '<i class="bi bi-moon-stars theme-icon-moon" aria-hidden="true"></i>' +
          '<i class="bi bi-sun theme-icon-sun" aria-hidden="true"></i>';
        if (anchor.id === "headerSearchBtn") {
          anchor.insertAdjacentElement("afterend", btn);
        } else {
          anchor.insertAdjacentElement("beforebegin", btn);
        }
      }
    }

    const applyTheme = (theme) => {
      document.documentElement.setAttribute("data-theme", theme);
      if (btn) {
        const isDark = theme === "dark";
        const label = isDark ? labels.toLight : labels.toDark;
        btn.setAttribute("aria-pressed", String(isDark));
        btn.setAttribute("aria-label", label);
        btn.setAttribute("title", label);
      }
    };

    const initial = readSavedTheme() || getSystemTheme();
    applyTheme(initial);

    if (btn) {
      btn.addEventListener("click", () => {
        const current =
          document.documentElement.getAttribute("data-theme") === "dark"
            ? "dark"
            : "light";
        const next = current === "dark" ? "light" : "dark";
        saveTheme(next);
        applyTheme(next);
      });
    }

    // Если пользователь ещё не выбирал тему вручную — реагируем на смену темы устройства
    if (window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const onSystemChange = (e) => {
        if (!readSavedTheme()) {
          applyTheme(e.matches ? "dark" : "light");
        }
      };
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", onSystemChange);
      } else if (typeof mq.addListener === "function") {
        mq.addListener(onSystemChange);
      }
    }
  };

  /* ------------------------- Google Translate (только в BE-режиме) ------------------------- */
  window.googleTranslateElementInit = () => {
    if (window.google?.translate?.TranslateElement) {
      new window.google.translate.TranslateElement(
        { pageLanguage: "ru", includedLanguages: "be", autoDisplay: false },
        "google_translate_element"
      );
    }
  };

  const setLang = (lang) => {
    if (lang !== "ru" && lang !== "be") return;
    if (lang === "ru") {
      clearLangCookie("googtrans");
    } else {
      setLangCookie("googtrans", "/ru/be");
    }
    try {
      localStorage.setItem("sertis_lang", lang);
    } catch {
      /* localStorage недоступен */
    }
    location.reload();
  };
  window.setLang = setLang;

  const initLanguage = () => {
    const be = isBeMode();

    const btnRu = document.getElementById("btnRu");
    const btnBe = document.getElementById("btnBe");
    if (btnRu && btnBe) {
      btnRu.classList.toggle("active", !be);
      btnRu.setAttribute("aria-pressed", String(!be));
      btnBe.classList.toggle("active", be);
      btnBe.setAttribute("aria-pressed", String(be));

      btnRu.addEventListener("click", () => setLang("ru"));
      btnBe.addEventListener("click", () => setLang("be"));
    }

    if (be && !document.getElementById("gt-script")) {
      const s = document.createElement("script");
      s.id = "gt-script";
      s.src =
        "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
      s.async = true;
      document.head.appendChild(s);
    }
  };

  /* ------------------------- Шапка и кнопка «Наверх» ------------------------- */
  const initScrollUi = () => {
    const header = document.getElementById("header");
    const backtotop = document.querySelector(".back-to-top");
    if (!header && !backtotop) return;

    let ticking = false;
    const update = () => {
      const scrolled = window.scrollY > 100;
      if (header) header.classList.toggle("header-scrolled", scrolled);
      if (backtotop) backtotop.classList.toggle("active", scrolled);
      ticking = false;
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });

    if (backtotop) {
      backtotop.addEventListener("click", (e) => {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
  };

  /* ------------------------- Навигация и «Связь с нами» ------------------------- */
  const initNavigation = () => {
    const navbar = document.getElementById("navbar");
    const toggleBtn = document.querySelector(".mobile-nav-toggle");
    const contactMenu = document.getElementById("options-menu");
    const contactToggle = document.querySelector("[data-contact-toggle]");

    const closeContactMenu = () => {
      if (!contactMenu) return;
      contactMenu.classList.remove("is-open");
      if (contactToggle) contactToggle.setAttribute("aria-expanded", "false");
    };

    const closeMobileNav = () => {
      if (!navbar || !navbar.classList.contains("navbar-mobile")) return;
      navbar.classList.remove("navbar-mobile");
      if (toggleBtn) {
        toggleBtn.classList.add("bi-list");
        toggleBtn.classList.remove("bi-x");
        toggleBtn.setAttribute("aria-expanded", "false");
      }
      closeContactMenu();
    };

    if (toggleBtn && navbar) {
      const toggleMobile = () => {
        const isOpen = navbar.classList.toggle("navbar-mobile");
        toggleBtn.classList.toggle("bi-list", !isOpen);
        toggleBtn.classList.toggle("bi-x", isOpen);
        toggleBtn.setAttribute("aria-expanded", String(isOpen));
      };

      toggleBtn.addEventListener("click", toggleMobile);
      toggleBtn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleMobile();
        }
      });
    }

    if (contactToggle && contactMenu) {
      contactToggle.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isOpen = contactMenu.classList.toggle("is-open");
        contactToggle.setAttribute("aria-expanded", String(isOpen));
      });
    }

    document.querySelectorAll(".navbar .dropdown > a").forEach((link) => {
      if (link.hasAttribute("data-contact-toggle")) return;
      link.addEventListener("click", (e) => {
        if (navbar && navbar.classList.contains("navbar-mobile")) {
          const submenu = link.nextElementSibling;
          if (submenu) {
            e.preventDefault();
            submenu.classList.toggle("dropdown-active");
          }
        } else if (link.getAttribute("href") === "#") {
          e.preventDefault();
        }
      });
    });

    document.addEventListener("click", (e) => {
      if (contactMenu && contactMenu.classList.contains("is-open")) {
        if (!e.target.closest("#options-menu") && !e.target.closest("[data-contact-toggle]")) {
          closeContactMenu();
        }
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeContactMenu();
        closeMobileNav();
      }
    });
  };

  /* ------------------------- Индикаторы слайдера (index.html) ------------------------- */
  const initHeroCarousel = () => {
    const indicators = document.getElementById("hero-carousel-indicators");
    const items = document.querySelectorAll("#heroCarousel .carousel-item");
    if (!indicators || !items.length) return;

    const frag = document.createDocumentFragment();
    items.forEach((_, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-bs-target", "#heroCarousel");
      btn.setAttribute("data-bs-slide-to", String(index));
      btn.setAttribute("aria-label", `Слайд ${index + 1}`);
      if (index === 0) {
        btn.className = "active";
        btn.setAttribute("aria-current", "true");
      }
      frag.appendChild(btn);
    });
    indicators.replaceChildren(frag);
  };

  /* ------------------------- Анимация счётчиков (index.html) ------------------------- */
  const initCounters = () => {
    const section = document.querySelector(".row.skills-content");
    if (!section) return;

    const counters = section.querySelectorAll(".counter[data-target]");
    if (!counters.length) return;

    const formatNumber = (n) =>
      Math.floor(n)
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, " ");

    const showFinal = () => {
      counters.forEach((el) => {
        const target = parseInt(el.getAttribute("data-target") || "0", 10);
        el.textContent = `${formatNumber(target)}+`;
      });
    };

    const reducedMotion =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion || !("IntersectionObserver" in window)) {
      showFinal();
      return;
    }

    const duration = 600;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const start = performance.now();
          const targets = Array.from(counters, (el) => ({
            el,
            target: parseInt(el.getAttribute("data-target") || "0", 10),
          }));

          const step = (now) => {
            const progress = Math.min((now - start) / duration, 1);
            for (const { el, target } of targets) {
              el.textContent =
                progress < 1
                  ? formatNumber(target * progress)
                  : `${formatNumber(target)}+`;
            }
            if (progress < 1) {
              requestAnimationFrame(step);
            }
          };

          requestAnimationFrame(step);
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.35 }
    );

    observer.observe(section);
  };

  /* ------------------------- Скрытие недоступных изображений ------------------------- */
  const initImageFallbacks = () => {
    document.querySelectorAll("img[data-hide-on-error]").forEach((img) => {
      if (img.complete && img.naturalWidth === 0) {
        img.style.display = "none";
        return;
      }
      img.addEventListener(
        "error",
        () => {
          img.style.display = "none";
        },
        { once: true }
      );
    });
  };

  /* ------------------------- Зимний снег (1 декабря — 28/29 февраля) ------------------------- */
  const isWinterSeason = (date = new Date()) => {
    const month = date.getMonth(); // 0 = январь, 1 = февраль, 11 = декабрь
    return month === 11 || month === 0 || month === 1;
  };

  const initWinterSnow = () => {
    let forced = null;
    try {
      const param = new URLSearchParams(location.search).get("snow");
      if (param === "1" || param === "on") forced = true;
      else if (param === "0" || param === "off") forced = false;
    } catch {
      /* URLSearchParams недоступен */
    }

    if (forced === false || (forced !== true && !isWinterSeason())) return;

    if (document.getElementById("winter-snow-script")) return;

    let snowSrc = "assets/js/snow.js";
    if (mainScriptSrc) {
      try {
        snowSrc = new URL("snow.js", mainScriptSrc).href;
      } catch {
        /* оставляем относительный путь */
      }
    }

    const script = document.createElement("script");
    script.id = "winter-snow-script";
    script.src = snowSrc;
    script.defer = true;
    document.head.appendChild(script);
  };

  /* ------------------------- Автообновление года в футере ------------------------- */
  const initCopyrightYear = () => {
    const startYear = 2023;
    const yearText = String(Math.max(startYear, new Date().getFullYear()));

    const targets = document.querySelectorAll("[data-copyright-year]");
    if (targets.length) {
      targets.forEach((el) => {
        el.textContent = yearText;
      });
      return;
    }

    const copyright = document.querySelector("#footer .copyright, .copyright");
    if (!copyright) return;
    const walker = document.createTreeWalker(copyright, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (/\b2023\s*[-–—]\s*\d{4}\b/.test(node.nodeValue)) {
        node.nodeValue = node.nodeValue.replace(
          /\b(2023\s*[-–—]\s*)\d{4}\b/,
          `$1${yearText}`
        );
      }
    }
  };

  /* ------------------------- Запуск ------------------------- */
  const init = () => {
    initTheme();
    initLanguage();
    initScrollUi();
    initNavigation();
    initHeroCarousel();
    initCounters();
    initImageFallbacks();
    initWinterSnow();
    initCopyrightYear();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
