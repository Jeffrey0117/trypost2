import type { MetadataRoute } from 'next';

// The public pages (home, privacy, terms) may be crawled — Google's OAuth review reads them; the app itself not.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: ['/$', '/privacy', '/terms'], disallow: ['/dashboard', '/login', '/api'] } };
}
