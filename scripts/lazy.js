// Cookieless aggregate pageviews (no cookies/PII; runs unconditionally on prod).
import('./utils/cf-analytics.js').then(({ default: cfAnalytics }) => cfAnalytics());
// Google Analytics, Clarity and New Relic are managed by consent.js.
import('./utils/consent.js').then(({ default: initConsent }) => initConsent());
