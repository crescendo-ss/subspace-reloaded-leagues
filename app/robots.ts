import type { MetadataRoute } from 'next';
import { absoluteUrl, searchIndexingEnabled } from './seo';

export const dynamic = 'force-dynamic';
export default function robots(): MetadataRoute.Robots {
  if (!searchIndexingEnabled()) return { rules: { userAgent: '*', disallow: '/' } };
  // Account and management pages send noindex, which crawlers must be able to read.
  return {
    rules: { userAgent: '*', disallow: ['/api/', '/auth/', '/webhooks/'] },
    sitemap: absoluteUrl('/sitemap.xml'),
  };
}
