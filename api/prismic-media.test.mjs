import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import handler from './prismic-media.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = originalFetch;
});

test('proxies Prismic filenames with spaces, parentheses, accents, and punctuation', async () => {
    const requestedUrls = [];
    globalThis.fetch = async (url, options) => {
        requestedUrls.push({ url: String(url), options });
        return new Response('model-bytes', {
            status: 200,
            headers: { 'Content-Type': 'model/gltf-binary' }
        });
    };

    const filenames = [
        'adT_vR4E8H_fF8S2_Spider (2).3mf',
        'Peça teste (v1).stl',
        'Peça [A+B], teste (2).glb'
    ];

    for (const filename of filenames) {
        const request = new Request('https://pixel.test/api/prismic-media?path=' + encodeURIComponent(filename));
        const response = await handler(request);

        assert.equal(response.status, 200);
        assert.equal(response.headers.get('Content-Type'), 'model/gltf-binary');
        assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
        assert.equal(response.headers.get('Cache-Control'), 'public, max-age=86400');
        assert.equal(await response.text(), 'model-bytes');
    }

    assert.deepEqual(requestedUrls.map(({ url }) => url), [
        'https://prismic-io.s3.amazonaws.com/bgzzld2u/adT_vR4E8H_fF8S2_Spider%20%282%29.3mf',
        'https://prismic-io.s3.amazonaws.com/bgzzld2u/Pe%C3%A7a%20teste%20%28v1%29.stl',
        'https://prismic-io.s3.amazonaws.com/bgzzld2u/Pe%C3%A7a%20%5BA%2BB%5D%2C%20teste%20%282%29.glb'
    ]);
    assert.ok(requestedUrls.every(({ options }) => options.redirect === 'follow'));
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
        const response = await handler(request);
        assert.equal(response.status, 400, path);
    }

    assert.equal(fetchCount, 0);
});
