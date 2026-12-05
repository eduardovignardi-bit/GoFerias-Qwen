import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/login', '/dashboard', '/admin'],
    },
    sitemap: 'https://www.goferias.com.br/sitemap.xml',
  };
}
