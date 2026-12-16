// Google Analytics, Clarity and New Relic load from consent.js, only after the visitor accepts.
import('./utils/consent.js').then(({ default: initConsent }) => initConsent());
