/**
 * CookieConsent + Google Consent Mode v2
 * @see https://cookieconsent.orestbida.com/advanced/google-consent-mode.html
 */
import * as CookieConsent from "/js/cookieconsent.esm.js";

const CAT_NECESSARY = "necessary";
const CAT_ANALYTICS = "analytics";
const CAT_ADVERTISEMENT = "advertisement";

const SERVICE_AD_STORAGE = "ad_storage";
const SERVICE_AD_USER_DATA = "ad_user_data";
const SERVICE_AD_PERSONALIZATION = "ad_personalization";
const SERVICE_ANALYTICS_STORAGE = "analytics_storage";
const SERVICE_POSTHOG = "posthog";

window.dataLayer = window.dataLayer || [];
function gtag() {
  window.dataLayer.push(arguments);
}

function analyticsGranted() {
  if (typeof CookieConsent.acceptedCategory === "function") {
    return CookieConsent.acceptedCategory(CAT_ANALYTICS);
  }
  return CookieConsent.acceptedService(
    SERVICE_ANALYTICS_STORAGE,
    CAT_ANALYTICS
  );
}

function ensureGa4Config() {
  const id =
    window.ZYFLOW_ANALYTICS && window.ZYFLOW_ANALYTICS.ga4MeasurementId;
  if (!id || !analyticsGranted()) return;
  if (document.querySelector(`script[src*="gtag/js?id=${id}"]`)) return;
  gtag("config", id);
}

/**
 * Google's own off switch. Without it, a Google Analytics that is already running answers a
 * withdrawal with cookieless pings: later clicks and leaving the page would still be sent.
 */
function switchGa4() {
  const id =
    window.ZYFLOW_ANALYTICS && window.ZYFLOW_ANALYTICS.ga4MeasurementId;
  if (id) window[`ga-disable-${id}`] = !analyticsGranted();
}

function updateGtagConsent() {
  // Before the update below: Google Analytics reacts to that one at once.
  switchGa4();
  gtag("consent", "update", {
    [SERVICE_ANALYTICS_STORAGE]: analyticsGranted() ? "granted" : "denied",
    [SERVICE_AD_STORAGE]: CookieConsent.acceptedService(
      SERVICE_AD_STORAGE,
      CAT_ADVERTISEMENT
    )
      ? "granted"
      : "denied",
    [SERVICE_AD_USER_DATA]: CookieConsent.acceptedService(
      SERVICE_AD_USER_DATA,
      CAT_ADVERTISEMENT
    )
      ? "granted"
      : "denied",
    [SERVICE_AD_PERSONALIZATION]: CookieConsent.acceptedService(
      SERVICE_AD_PERSONALIZATION,
      CAT_ADVERTISEMENT
    )
      ? "granted"
      : "denied",
  });
  // The answer is in the queue above; only now may Tag Manager load.
  if (analyticsGranted() || advertisingGranted()) window.ZyflowTagManager.load();
  // If GTM's Google Tag stayed blocked after consent, load GA4 directly.
  window.ZyflowTagManager.whenReady(() => window.setTimeout(ensureGa4Config, 750));
  if (window.ZyflowAnalytics) window.ZyflowAnalytics.setAdConsent(advertisingGranted());
  syncPosthogConsent();
  clearLeftovers();
}

function advertisingGranted() {
  return CookieConsent.acceptedCategory(CAT_ADVERTISEMENT);
}

/** What the tools keep in the browser, per category. Cookies and storage keys alike. */
const LEFTOVERS = {
  [CAT_ANALYTICS]: /^(ph_|__ph_)/,
  [CAT_ADVERTISEMENT]: /^(__obref$|__oppref$|_fbp$|_fbc$|oaiq|lastExternalReferrer)/,
};

/**
 * After a No or a withdrawal, removes what the tools left behind. The banner's autoClear
 * only knows cookies, and a tool that was running can write once more while the page
 * closes, so this also runs on every later page with a No.
 */
function clearLeftovers() {
  // Meta's pixel reports clicks by itself, so a running one must be told. It is never told
  // "grant" again on this page: it keeps the clicks made during the No and would send them
  // all. After a new Yes it starts afresh on the next page. OpenAI's pixel is not told: it
  // remembers a refusal for good, and GTM already sends it nothing without this category.
  if (!advertisingGranted() && typeof window.fbq === "function") {
    window.fbq("consent", "revoke");
  }

  const domains = ["", location.hostname, sharedCookieDomain].filter(
    (domain, i, all) => i === 0 || (domain && all.indexOf(domain) === i)
  );
  for (const category of [CAT_ANALYTICS, CAT_ADVERTISEMENT]) {
    if (CookieConsent.acceptedCategory(category)) continue;
    const pattern = LEFTOVERS[category];
    for (const part of document.cookie.split(/;\s*/)) {
      const name = part.split("=")[0];
      if (!pattern.test(name)) continue;
      for (const domain of domains) {
        document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT${domain ? `; domain=${domain}` : ""}`;
      }
    }
    for (const store of ["localStorage", "sessionStorage"]) {
      try {
        Object.keys(window[store])
          .filter((key) => pattern.test(key))
          .forEach((key) => window[store].removeItem(key));
      } catch (_) {
        // Storage is blocked: nothing is stored there either.
      }
    }
  }
}

function syncPosthogConsent() {
  if (!window.ZyflowPosthog) return;
  if (analyticsGranted()) {
    window.ZyflowPosthog.grant();
  } else {
    window.ZyflowPosthog.withdraw();
  }
}

function siteLocale() {
  const lang = (document.documentElement.lang || "en").slice(0, 2).toLowerCase();
  if (lang === "sl") return "sl";
  // German exists only on guide pages; the policies they link to are English.
  if (lang === "de") return "de";
  if (location.pathname === "/sl" || location.pathname.startsWith("/sl/")) return "sl";
  return "en";
}

/**
 * One answer for all Zyflow sites: same cookie name, revision and categories on
 * zyflow.eu, the partner portal and the planner. The helper is defined inline in
 * components/head.html (it also decides whether GTM may load early). Contract:
 * _notes/b2b-build-maps/cookie-shared-spec.md.
 */
const cookieAnswer = window.ZyflowCookieAnswer;
if (!cookieAnswer) {
  throw new Error("cookieconsent-config.js needs the cookie-answer block of head.html");
}
// Old answers (saved per site) are removed before the library reads the cookie.
cookieAnswer.migrate();
// ".zyflow.eu" on zyflow.eu hosts; nothing on localhost and previews.
const sharedCookieDomain = cookieAnswer.domainFor(location.hostname);

const cookiePolicyPath = siteLocale() === "sl" ? "/sl/legal-pages/cookie-policy" : "/legal-pages/cookie-policy";
const privacyPolicyPath = siteLocale() === "sl" ? "/sl/legal-pages/privacy-policy" : "/legal-pages/privacy-policy";

CookieConsent.run({
  mode: "opt-in",
  autoShow: true,
  hideFromBots: true,
  revision: cookieAnswer.revision,

  cookie: {
    name: cookieAnswer.name,
    ...(sharedCookieDomain ? { domain: sharedCookieDomain } : {}),
    path: "/",
    sameSite: "Lax",
    expiresAfterDays: 182,
  },

  guiOptions: {
    consentModal: {
      layout: "bar inline",
      position: "bottom",
      equalWeightButtons: true,
      flipButtons: false,
    },
    preferencesModal: {
      layout: "box",
      equalWeightButtons: true,
      flipButtons: false,
    },
  },

  onFirstConsent: () => {
    updateGtagConsent();
  },
  onConsent: () => {
    updateGtagConsent();
  },
  onChange: () => {
    updateGtagConsent();
  },

  categories: {
    [CAT_NECESSARY]: {
      enabled: true,
      readOnly: true,
    },
    [CAT_ANALYTICS]: {
      autoClear: {
        cookies: [
          { name: /^_ga/ },
          { name: "_gid" },
          { name: /^_ga_/ },
          { name: /^ph_/ },
          { name: /^phc_/ },
        ],
      },
      services: {
        [SERVICE_ANALYTICS_STORAGE]: {
          label: "Google Analytics (GA4)",
        },
        [SERVICE_POSTHOG]: {
          label: "PostHog (product analytics)",
        },
      },
    },
    [CAT_ADVERTISEMENT]: {
      autoClear: {
        cookies: [
          { name: /^_fbp/ },
          { name: /^_fbc/ },
          { name: /^fr$/ },
          { name: "__obref" },
          { name: "__oppref" },
        ],
      },
      services: {
        [SERVICE_AD_STORAGE]: {
          label: "Advertising storage (Meta, ChatGPT Ads, Google Ads)",
        },
        [SERVICE_AD_USER_DATA]: {
          label: "Ad user data",
        },
        [SERVICE_AD_PERSONALIZATION]: {
          label: "Ad personalization",
        },
      },
    },
  },

  language: {
    default: siteLocale(),
    translations: {
      en: {
        consentModal: {
          title: "We use cookies",
          description:
            "We use essential cookies to run zyflow.eu and optional analytics and advertising cookies to understand traffic and measure campaigns. Optional cookies are set only after you choose.",
          acceptAllBtn: "Accept all",
          acceptNecessaryBtn: "Reject optional",
          showPreferencesBtn: "Manage preferences",
          footer: `<a href="${privacyPolicyPath}">Privacy Policy</a><a href="${cookiePolicyPath}">Cookie Policy</a>`,
        },
        preferencesModal: {
          title: "Cookie preferences",
          acceptAllBtn: "Accept all",
          acceptNecessaryBtn: "Reject optional",
          savePreferencesBtn: "Save preferences",
          closeIconLabel: "Close",
          serviceCounterLabel: "Service|Services",
          sections: [
            {
              title: "Your choices",
              description:
                "Essential cookies keep the site working. Analytics and advertising cookies help us improve Zyflow and measure ads. You can change your mind anytime via Cookie preferences in the footer.",
            },
            {
              title: "Strictly necessary",
              description:
                "Required for security, load balancing, and remembering this consent choice. These cannot be turned off.",
              linkedCategory: CAT_NECESSARY,
            },
            {
              title: "Analytics",
              description:
                "Google Analytics 4 (via Google Tag Manager) and PostHog help us understand how visitors use the site — pages viewed, traffic sources, and key actions such as app store clicks and contact form submissions. PostHog loads only after you accept this category. Session recording is off on the marketing site.",
              linkedCategory: CAT_ANALYTICS,
              cookieTable: {
                headers: {
                  name: "Name",
                  domain: "Service",
                  description: "Description",
                  expiration: "Expiration",
                },
                body: [
                  {
                    name: "_ga / _ga_*",
                    domain: "Google Analytics",
                    description: "Distinguishes users for analytics",
                    expiration: "Up to 2 years",
                  },
                  {
                    name: "_gid",
                    domain: "Google Analytics",
                    description: "Distinguishes users for 24 hours",
                    expiration: "24 hours",
                  },
                  {
                    name: "ph_*_posthog",
                    domain: "PostHog",
                    description:
                      "Anonymous visitor id shared across *.zyflow.eu",
                    expiration: "Up to 1 year",
                  },
                ],
              },
            },
            {
              title: "Advertising",
              description:
                "Used for Meta (Facebook) Pixel, ChatGPT Ads measurement, and similar ad platforms so we can measure campaigns and improve relevance. Loaded only through Google Tag Manager after you opt in.",
              linkedCategory: CAT_ADVERTISEMENT,
            },
            {
              title: "More information",
              description: `Read our <a href="${cookiePolicyPath}">Cookie Policy</a> and <a href="${privacyPolicyPath}">Privacy Policy</a>, or email <a href="mailto:legal@zyflow.eu">legal@zyflow.eu</a>.`,
            },
          ],
        },
      },
      sl: {
        consentModal: {
          title: "Uporabljamo piškotke",
          description:
            "Nujne piškotke uporabljamo za delovanje zyflow.eu, neobvezne pa za analitiko in oglaševanje. Neobvezni piškotki se nastavijo šele po vaši izbiri.",
          acceptAllBtn: "Sprejmi vse",
          acceptNecessaryBtn: "Zavrni neobvezne",
          showPreferencesBtn: "Upravljaj nastavitve",
          footer: `<a href="${privacyPolicyPath}">Politika zasebnosti</a><a href="${cookiePolicyPath}">Politika piškotkov</a>`,
        },
        preferencesModal: {
          title: "Nastavitve piškotkov",
          acceptAllBtn: "Sprejmi vse",
          acceptNecessaryBtn: "Zavrni neobvezne",
          savePreferencesBtn: "Shrani nastavitve",
          closeIconLabel: "Zapri",
          serviceCounterLabel: "Storitev|Storitve",
          sections: [
            {
              title: "Vaše izbire",
              description:
                "Nujni piškotki omogočajo delovanje strani. Analitični in oglaševalski piškotki nam pomagajo izboljšati Zyflow in meriti kampanje. Izbire lahko kadarkoli spremenite prek povezave v nogi strani.",
            },
            {
              title: "Nujno potrebni",
              description:
                "Potrebni za varnost, delovanje in shranjevanje te privolitve. Teh ni mogoče izklopiti.",
              linkedCategory: CAT_NECESSARY,
            },
            {
              title: "Analitika",
              description:
                "Google Analytics 4 (prek Google Tag Managerja) in PostHog nam pomagata razumeti uporabo strani — oglede, vire prometa in ključna dejanja, npr. klike na trgovino z aplikacijo. PostHog se naloži šele po sprejemu te kategorije. Snemanje sej na spletni strani je izklopljeno.",
              linkedCategory: CAT_ANALYTICS,
            },
            {
              title: "Oglaševanje",
              description:
                "Za Meta (Facebook) Pixel, merjenje ChatGPT Ads in podobne platforme, da merimo kampanje. Naložijo se samo prek GTM po privolitvi.",
              linkedCategory: CAT_ADVERTISEMENT,
            },
            {
              title: "Več informacij",
              description: `Preberite <a href="${cookiePolicyPath}">Politiko piškotkov</a> in <a href="${privacyPolicyPath}">Politiko zasebnosti</a> ali pišite na <a href="mailto:legal@zyflow.eu">legal@zyflow.eu</a>.`,
            },
          ],
        },
      },
      de: {
        consentModal: {
          title: "Wir verwenden Cookies",
          description:
            "Wir nutzen notwendige Cookies, damit zyflow.eu funktioniert, und optionale Analyse- und Werbe-Cookies, um Besuche zu verstehen und Kampagnen zu messen. Optionale Cookies setzen wir erst nach deiner Wahl.",
          acceptAllBtn: "Alle akzeptieren",
          acceptNecessaryBtn: "Optionale ablehnen",
          showPreferencesBtn: "Einstellungen verwalten",
          footer: `<a href="${privacyPolicyPath}">Datenschutzerklärung (EN)</a><a href="${cookiePolicyPath}">Cookie-Richtlinie (EN)</a>`,
        },
        preferencesModal: {
          title: "Cookie-Einstellungen",
          acceptAllBtn: "Alle akzeptieren",
          acceptNecessaryBtn: "Optionale ablehnen",
          savePreferencesBtn: "Einstellungen speichern",
          closeIconLabel: "Schließen",
          serviceCounterLabel: "Dienst|Dienste",
          sections: [
            {
              title: "Deine Wahl",
              description:
                "Notwendige Cookies halten die Seite am Laufen. Analyse- und Werbe-Cookies helfen uns, Zyflow zu verbessern und Anzeigen zu messen. Du kannst deine Wahl jederzeit über die Cookie-Einstellungen in der Fußzeile ändern.",
            },
            {
              title: "Unbedingt erforderlich",
              description:
                "Nötig für Sicherheit, Lastverteilung und das Speichern dieser Einwilligung. Diese Cookies lassen sich nicht abschalten.",
              linkedCategory: CAT_NECESSARY,
            },
            {
              title: "Analyse",
              description:
                "Google Analytics 4 (über Google Tag Manager) und PostHog helfen uns zu verstehen, wie die Seite genutzt wird: aufgerufene Seiten, Besuchsquellen und wichtige Aktionen wie Klicks zum App Store und Kontaktanfragen. PostHog lädt erst, wenn du diese Kategorie akzeptierst. Sitzungsaufzeichnungen sind auf der Website ausgeschaltet.",
              linkedCategory: CAT_ANALYTICS,
            },
            {
              title: "Werbung",
              description:
                "Für Meta (Facebook) Pixel, die Messung von ChatGPT Ads und ähnliche Werbeplattformen, damit wir Kampagnen messen können. Wird nur nach deiner Zustimmung über Google Tag Manager geladen.",
              linkedCategory: CAT_ADVERTISEMENT,
            },
            {
              title: "Mehr Informationen",
              description: `Lies unsere <a href="${cookiePolicyPath}">Cookie-Richtlinie</a> und <a href="${privacyPolicyPath}">Datenschutzerklärung</a> (auf Englisch) oder schreib an <a href="mailto:legal@zyflow.eu">legal@zyflow.eu</a>.`,
            },
          ],
        },
      },
    },
  },
});
