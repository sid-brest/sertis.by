/* ==========================================================================
   Согласие на cookie и условная загрузка аналитики
   - технические cookie (язык, выбор в этом окне) нужны для работы сайта и
     согласия не требуют;
   - аналитика (Яндекс.Метрика) загружается ТОЛЬКО после нажатия «Принять»;
   - выбор хранится 365 дней (localStorage + cookie);
   - передумать можно в любой момент: ссылка «Настройки cookie» в подвале.
   ========================================================================== */
(() => {
  "use strict";

  const METRIKA_ID = 68353321;
  const CHOICE_KEY = "cookieConsentChoice"; // "accepted" | "declined"
  const CHOICE_DAYS = 365;

  const isBeMode = () =>
    /(?:^|;\s*)googtrans=\/ru\/be(?:;|$)/.test(document.cookie);

  const UI = {
    ru: {
      ariaLabel: "Использование файлов cookie",
      text:
        "Сайт использует файлы cookie. Технические нужны для его работы, " +
        "аналитические (Яндекс.Метрика) включаются только с вашего согласия.",
      accept: "Принять",
      decline: "Отказаться",
      settings: "Настройки cookie",
    },
    be: {
      ariaLabel: "Выкарыстанне файлаў cookie",
      text:
        "Сайт выкарыстоўвае файлы cookie. Тэхнічныя патрэбны для яго работы, " +
        "аналітычныя (Яндэкс.Метрыка) ўключаюцца толькі з вашай згоды.",
      accept: "Прыняць",
      decline: "Адмовіцца",
      settings: "Налады cookie",
    },
  };

  const ui = () => UI[isBeMode() ? "be" : "ru"];

  const isLocalHost =
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1" ||
    location.hostname === "[::1]" ||
    location.hostname === "";

  /* ------------------------- выбор пользователя ------------------------- */

  const readChoice = () => {
    try {
      const stored = localStorage.getItem(CHOICE_KEY);
      if (stored === "accepted" || stored === "declined") return stored;
    } catch {
      /* localStorage недоступен (приватный режим) — смотрим cookie */
    }
    const m = document.cookie.match(
      /(?:^|;\s*)cookieConsentChoice=(accepted|declined)(?:;|$)/
    );
    return m ? m[1] : null;
  };

  const saveChoice = (choice) => {
    try {
      localStorage.setItem(CHOICE_KEY, choice);
      localStorage.setItem("cookieConsentMade", "true");
    } catch {
      /* без localStorage остаётся cookie */
    }
    const expires = new Date(
      Date.now() + CHOICE_DAYS * 24 * 60 * 60 * 1000
    ).toUTCString();
    const secure = location.protocol === "https:" ? "; Secure" : "";
    const tail = `; expires=${expires}; path=/; SameSite=Lax${secure}`;
    document.cookie = `${CHOICE_KEY}=${choice}${tail}`;
    if (!isLocalHost) {
      document.cookie = `${CHOICE_KEY}=${choice}${tail}; domain=${location.hostname}`;
    }
  };

  /* ------------------------- Яндекс.Метрика ------------------------- */

  let metrikaLoaded = false;

  const loadMetrika = () => {
    if (metrikaLoaded) return;
    metrikaLoaded = true;

    window.ym =
      window.ym ||
      function () {
        (window.ym.a = window.ym.a || []).push(arguments);
      };
    window.ym.l = Date.now();

    const script = document.createElement("script");
    script.async = true;
    script.src = "https://mc.yandex.ru/metrika/tag.js";
    document.head.appendChild(script);

    window.ym(METRIKA_ID, "init", {
      clickmap: true,
      trackLinks: true,
      accurateTrackBounce: true,
    });
  };

  // Отзыв согласия: удаляем cookie счётчика (_ym*, _ym_uid и т.п.)
  const clearMetrikaCookies = () => {
    const names = document.cookie
      .split(";")
      .map((c) => c.split("=")[0].trim())
      .filter(Boolean);
    const host = location.hostname;
    const parts = host.split(".");
    const domains = ["", host];
    if (parts.length > 2) domains.push(parts.slice(-2).join("."));
    const secure = location.protocol === "https:" ? "; Secure" : "";

    for (const name of names) {
      if (!name.startsWith("_ym") && name !== "yandexuid" && name !== "ymex") {
        continue;
      }
      for (const d of domains) {
        document.cookie =
          `${name}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; SameSite=Lax${secure}` +
          (d ? `; domain=${d}` : "");
      }
    }
  };

  /* ------------------------- баннер ------------------------- */

  let banner = null;

  const hideBanner = () => {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  };

  const choose = (choice) => {
    const previous = readChoice();
    saveChoice(choice);
    hideBanner();
    if (choice === "accepted") {
      loadMetrika();
    } else if (previous === "accepted") {
      clearMetrikaCookies();
      location.reload();
    }
  };

  const showBanner = () => {
    if (banner) return;
    const t = ui();

    banner = document.createElement("div");
    banner.className = "cookie-banner notranslate";
    banner.setAttribute("translate", "no");
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-label", t.ariaLabel);

    const text = document.createElement("p");
    text.className = "cookie-banner__text";
    text.textContent = t.text;

    const buttons = document.createElement("div");
    buttons.className = "cookie-banner__buttons";

    const acceptBtn = document.createElement("button");
    acceptBtn.type = "button";
    acceptBtn.className = "cookie-banner__btn cookie-banner__btn--accept";
    acceptBtn.dataset.cookieChoice = "accepted";
    acceptBtn.textContent = t.accept;

    const declineBtn = document.createElement("button");
    declineBtn.type = "button";
    declineBtn.className = "cookie-banner__btn cookie-banner__btn--decline";
    declineBtn.dataset.cookieChoice = "declined";
    declineBtn.textContent = t.decline;

    buttons.append(acceptBtn, declineBtn);
    banner.append(text, buttons);

    banner.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cookie-choice]");
      if (btn) choose(btn.dataset.cookieChoice);
    });

    document.body.appendChild(banner);
  };

  // Ссылка «Настройки cookie» в подвале: вернуть баннер и передумать
  const addSettingsLink = () => {
    const host =
      document.querySelector("#footer .credits") ||
      document.querySelector("#footer .container:last-child") ||
      document.getElementById("footer");
    if (!host || host.querySelector(".cookie-settings-link")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cookie-settings-link notranslate";
    btn.setAttribute("translate", "no");
    btn.textContent = ui().settings;
    btn.addEventListener("click", showBanner);
    host.appendChild(btn);
  };

  /* ------------------------- запуск ------------------------- */

  const init = () => {
    addSettingsLink();
    const choice = readChoice();
    if (choice === "accepted") loadMetrika();
    else if (choice === null) showBanner();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
