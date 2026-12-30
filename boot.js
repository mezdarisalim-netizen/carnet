"use strict";
// GitHub Pages ne permet pas d'en-têtes HTTP : refus d'affichage dans un cadre côté page.
if (window.top !== window.self) document.documentElement.hidden = true;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
navigator.storage?.persist?.();
