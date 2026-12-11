import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { GET } from './prismic-media.js';

const originalFetch = globalThis.fetch;
const originalConsoleError = console.error;

afterEach(() => {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
});

test('proxies Prismic filenames with spaces, parentheses, accents, and punctuation', async () => {
    const requestedUrls = [];
    globalThis.fetch = async (url, options) => {
        requestedUrls.push({ url: String(url), options });
        return new Response('model-bytes', {
            status: 200,
            headers: { 'Content-Type': 'model/gltf-binary', 'Content-Length': '11' }
        });
    };

    const filenames = [
        'adT_vR4E8H_fF8S2_Spider (2).3mf',
        'Peça teste (v1).stl',
        'Peça [A+B], teste (2).glb'
    ];

    for (const filename of filenames) {
        const request = new Request('https://pixel.test/api/prismic-media?path=' + encodeURIComponent(filename));
        const response = await GET(request);

        assert.equal(response.status, 200);
        assert.equal(response.headers.get('Content-Type'), 'model/gltf-binary');
        assert.equal(response.headers.get('Content-Length'), '11');
        assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
        assert.equal(response.headers.get('Cache-Control'), 'public, max-age=86400');
        assert.equal(await response.text(), 'model-bytes');
    }

    assert.deepEqual(requestedUrls.map(({ url }) => url), [
        'https://bgzzld2u.cdn.prismic.io/bgzzld2u/adT_vR4E8H_fF8S2_Spider%20%282%29.3mf',
        'https://bgzzld2u.cdn.prismic.io/bgzzld2u/Pe%C3%A7a%20teste%20%28v1%29.stl',
        'https://bgzzld2u.cdn.prismic.io/bgzzld2u/Pe%C3%A7a%20%5BA%2BB%5D%2C%20teste%20%282%29.glb'
    ]);
    assert.ok(requestedUrls.every(({ options }) => options.redirect === 'follow'));
});

test('proxies media from the bgzzld2u Prismic CDN origin', async () => {
    let requestedUrl = '';
    globalThis.fetch = async (url) => {
        requestedUrl = String(url);
        return new Response('model-bytes', { status: 200 });
    };

    const response = await GET(new Request('https://pixel.test/api/prismic-media?path=models/model.3mf'));

    assert.equal(response.status, 200);
    assert.equal(requestedUrl, 'https://bgzzld2u.cdn.prismic.io/bgzzld2u/models/model.3mf');
    assert.equal(new URL(requestedUrl).origin, 'https://bgzzld2u.cdn.prismic.io');
    assert.ok(new URL(requestedUrl).pathname.startsWith('/bgzzld2u/'));
});

test('rejects traversal, absolute, and backslash paths without fetching upstream', async () => {
    let fetchCount = 0;
    globalThis.fetch = async () => {
        fetchCount++;
        return new Response('unexpected', { status: 200 });
    };

    const invalidPaths = [
        '',
        '../secret',
        'folder\\file.glb',
        'https://evil.test/file.glb',
        '/absolute.glb',
        'folder//file.glb',
        'folder/../file.glb',
        'folder/\u0001file.glb'
    ];

    for (const path of invalidPaths) {
        const request = new Request('https://pixel.test/api/prismic-media?path=' + encodeURIComponent(path));
        const response = await GET(request);
        assert.equal(response.status, 400, path);
    }

    assert.equal(fetchCount, 0);
});

test('returns upstream error status and content headers', async () => {
    globalThis.fetch = async () => new Response('not found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain', 'Content-Length': '9' }
    });

    const response = await GET(new Request('https://pixel.test/api/prismic-media?path=missing.stl'));

    assert.equal(response.status, 404);
    assert.equal(response.headers.get('Content-Type'), 'text/plain');
    assert.equal(response.headers.get('Content-Length'), '9');
});

test('exposes unexpected errors in a CORS-enabled 500 response', async () => {
    let loggedError;
    console.error = (error) => {
        loggedError = error;
    };
    globalThis.fetch = async () => {
        throw new Error('simulated upstream failure');
    };

    const response = await GET(new Request('https://pixel.test/api/prismic-media?path=model.stl'));

    assert.equal(response.status, 500);
    assert.equal(response.headers.get('Content-Type'), 'text/plain; charset=utf-8');
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal(await response.text(), 'Proxy error: simulated upstream failure');
    assert.equal(loggedError.message, 'simulated upstream failure');
});
