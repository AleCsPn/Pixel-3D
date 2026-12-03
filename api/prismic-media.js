export const config = { runtime: 'edge' };

export default async function handler(request) {
    const requestUrl = new URL(request.url);
    const path = requestUrl.searchParams.get('path');
    const segments = path ? path.split('/') : [];
    const invalidPath = !path
        || path.length > 1024
        || path.startsWith('/')
        || path.includes('\\')
        || /[\u0000-\u001f\u007f]/.test(path)
        || path.includes('://')
        || segments.some((segment) => !segment || segment === '.' || segment === '..');

    if (invalidPath) {
        return new Response('Invalid media path.', { status: 400 });
    }

    const encodedPath = segments.map((segment) => encodeURIComponent(segment).replace(/[!'()*]/g, (character) => {
        return '%' + character.charCodeAt(0).toString(16).toUpperCase();
    })).join('/');
    const upstreamUrl = new URL('https://prismic-io.s3.amazonaws.com/bgzzld2u/' + encodedPath);
    if (upstreamUrl.origin !== 'https://prismic-io.s3.amazonaws.com' || !upstreamUrl.pathname.startsWith('/bgzzld2u/')) {
        return new Response('Invalid media path.', { status: 400 });
    }

    let upstream;

    try {
        upstream = await fetch(upstreamUrl.href, { redirect: 'follow' });
    } catch (error) {
        console.error('Prismic media upstream request failed.', error);
        return new Response('Unable to fetch Prismic media.', { status: 502 });
    }

    const headers = new Headers({
        'Content-Type': upstream.headers.get('Content-Type') || 'application/octet-stream',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=86400'
    });

    if (!upstream.ok) {
        return new Response(upstream.body, { status: upstream.status, headers });
    }

    return new Response(upstream.body, { status: 200, headers });
}
