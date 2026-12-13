import worksLogos from '../../assets/worksLogo/worksData';

/**
 * Expandable Announcement / Release Banner Configuration.
 * Add new project launches here and set `active: true` on the banner you want to feature.
 * When multiple banners have `active: true`, the banner smoothly morphs between them every 4 seconds.
 * When the user dismisses the active announcement banner, the fallback quote banner is shown.
 */
export const bannerData = [
  {
    id: 'barstile-v1',
    active: true,
    version: 'B1',
    logo: worksLogos.barstile,
    title: 'Barstile 1.2.2',
    subtitle: 'is now released publicly!',
    ctaText: 'Visit Barstile',
    ctaUrl: 'https://barstile.pages.dev',
  },
  {
    id: 'easterite-v1',
    active: true,
    version: '',
    logo: worksLogos.easterite,
    title: 'Easterite 0.1.0',
    subtitle: 'Use Easterite Now!',
    ctaText: 'Visit Easterite',
    ctaUrl: 'https://easterite.pages.dev',
  }, 
  {
    id: 'gemin-v1',
    active: true,
    version: '',
    logo: worksLogos.gemin,
    title: 'Gemin',
    subtitle: 'Tune your agent with Gemin!',
    ctaText: 'Visit Gemin',
    ctaUrl: 'https://github.com/gozajpeg/gemin',
  }
];

export const fallbackBannerQuote =
  'Built for what your business actually needs.';

export function getActiveBanners() {
  return bannerData.filter((item) => item.active);
}

