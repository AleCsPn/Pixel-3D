export const config = { runtime: 'edge' };

export default async function handler(request) {
    const requestUrl = new URL(request.url);
    const path = requestUrl.searchParams.get('path');
    const invalidPath = !path
        || path.length > 1024
        || path.includes('..')
        || path.startsWith('/')
        || path.includes('\\')
        || /[\u0000-\u001f\u007f?#%:]/.test(path)
        || path.split('/').some((segment) => !segment || segment === '.');

    if (invalidPath) {
        return new Response('Invalid media path.', { status: 400 });
    }

    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const upstreamUrl = 'https://prismic-io.s3.amazonaws.com/bgzzld2u/' + encodedPath;
    let upstream;

    try {
        upstream = await fetch(upstreamUrl, { redirect: 'follow' });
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
