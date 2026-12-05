import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/imovel/'],
      disallow: ['/admin', '/anfitriao', '/login', '/dashboard'],
    },
    sitemap: 'https://www.goferias.com.br/sitemap.xml',
  };
}
