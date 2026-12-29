import { expect } from '@esm-bundle/chai';
import {
  cookieDomain,
  detectConsentMode,
  getStoredConsent,
  isBot,
} from '../../scripts/utils/consent.js';
import { CONSENT_COPY, copyFor } from '../../scripts/utils/consent-copy.js';
import initCloudflareAnalytics from '../../scripts/utils/cf-analytics.js';

describe('consent, localized copy & cookieless analytics', () => {
  describe('cookieDomain', () => {
    it('shares consent across apex and subdomains of arborydigital.com', () => {
      expect(cookieDomain('blog.arborydigital.com')).to.equal('.arborydigital.com');
      expect(cookieDomain('arborydigital.com')).to.equal('.arborydigital.com');
    });

    it('leaves domain unset on preview and localhost hosts', () => {
      expect(cookieDomain('localhost')).to.be.undefined;
      expect(cookieDomain('main--arbory-da--arbory-digital-inc.aem.page')).to.be.undefined;
    });
  });

  describe('getStoredConsent', () => {
    it('returns valid revision 2 consent even when shadowed by a stale revision 1 cookie', () => {
      const stale = encodeURIComponent(JSON.stringify({
        categories: ['necessary'],
        revision: 1,
        expirationTime: Date.now() + 60000,
      }));
      const fresh = encodeURIComponent(JSON.stringify({
        categories: ['necessary', 'analytics', 'replay'],
        revision: 2,
        expirationTime: Date.now() + 60000,
      }));
      const parsed = getStoredConsent(`arbory_cc=${stale}; arbory_cc=${fresh}`);
      expect(parsed).to.not.be.null;
      expect(parsed.categories).to.deep.equal(['necessary', 'analytics', 'replay']);
    });

    it('rejects expired cookies', () => {
      const expired = encodeURIComponent(JSON.stringify({
        categories: ['necessary', 'analytics'],
        revision: 2,
        expirationTime: Date.now() - 1000,
      }));
      expect(getStoredConsent(`arbory_cc=${expired}`)).to.be.null;
    });
  });

  describe('detectConsentMode', () => {
    const humanNav = { userAgent: 'Mozilla/5.0 Chrome/159.0', webdriver: false };

    it('returns opt-out only when /consent-region sends x-consent-mode: opt-out', async () => {
      const mockFetch = async () => ({
        ok: true,
        headers: new Headers({ 'x-consent-mode': 'opt-out' }),
      });
      expect(await detectConsentMode(mockFetch, humanNav)).to.equal('opt-out');
    });

    it('fails closed to opt-in on opt-in header, 404, network error, GPC, or bot', async () => {
      const optInFetch = async () => ({
        ok: true,
        headers: new Headers({ 'x-consent-mode': 'opt-in' }),
      });
      const notFoundFetch = async () => ({ ok: false, status: 404, headers: new Headers() });
      const failFetch = async () => { throw new Error('offline'); };

      expect(await detectConsentMode(optInFetch, humanNav)).to.equal('opt-in');
      expect(await detectConsentMode(notFoundFetch, humanNav)).to.equal('opt-in');
      expect(await detectConsentMode(failFetch, humanNav)).to.equal('opt-in');
      expect(await detectConsentMode(optInFetch, { ...humanNav, globalPrivacyControl: true })).to.equal('opt-in');
      expect(await detectConsentMode(optInFetch, { userAgent: 'Bytespider', webdriver: false })).to.equal('opt-in');
      expect(isBot({ userAgent: 'Mozilla/5.0', webdriver: true })).to.be.true;
    });
  });

  describe('localized consent copy', () => {
    it('provides separated analytics and replay titles/descriptions in all 11 languages', () => {
      Object.keys(CONSENT_COPY).forEach((lang) => {
        const { copy } = copyFor(lang);
        expect(copy.analyticsTitle, `${lang} analyticsTitle`).to.be.a('string').and.not.be.empty;
        expect(copy.analytics, `${lang} analytics`).to.be.a('string').and.not.be.empty;
        expect(copy.replayTitle, `${lang} replayTitle`).to.be.a('string').and.not.be.empty;
        expect(copy.replay, `${lang} replay`).to.be.a('string').and.not.be.empty;
      });
    });
  });

  describe('initCloudflareAnalytics', () => {
    afterEach(() => {
      document.querySelectorAll('script[src*="cloudflareinsights"]').forEach((s) => s.remove());
    });

    it('no-ops when token is empty or hostname is not production', () => {
      expect(initCloudflareAnalytics('', 'blog.arborydigital.com')).to.be.false;
      expect(initCloudflareAnalytics('abc123', 'main--arbory-da--arbory-digital-inc.aem.page')).to.be.false;
    });

    it('injects the cookieless beacon once on blog.arborydigital.com when token is set', () => {
      expect(initCloudflareAnalytics('blog-token', 'blog.arborydigital.com')).to.be.true;
      expect(initCloudflareAnalytics('blog-token', 'blog.arborydigital.com')).to.be.false;
      const script = document.querySelector('script[src="https://static.cloudflareinsights.com/beacon.min.js"]');
      expect(script).to.not.be.null;
      expect(JSON.parse(script.dataset.cfBeacon)).to.deep.equal({ token: 'blog-token' });
    });
  });
});
