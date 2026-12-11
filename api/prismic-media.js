export async function GET(request) {
    try {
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

        const upstream = await fetch(upstreamUrl.href, { redirect: 'follow' });
        const headers = new Headers({
            'Content-Type': upstream.headers.get('Content-Type') || 'application/octet-stream',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=86400'
        });
        const contentLength = upstream.headers.get('Content-Length');
        if (contentLength) headers.set('Content-Length', contentLength);

        if (!upstream.ok) {
            return new Response(upstream.body, { status: upstream.status, headers });
        }

        return new Response(upstream.body, { status: 200, headers });
    } catch (error) {
        console.error(error);
        return new Response('Proxy error: ' + (error?.message || String(error)), {
            status: 500,
            headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'Access-Control-Allow-Origin': '*'
            }
        });
    }
}
