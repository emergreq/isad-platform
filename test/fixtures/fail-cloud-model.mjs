const originalFetch = globalThis.fetch;

globalThis.fetch = async (input, options) => {
    const url = new URL(input.url ?? input);

    if (url.hostname === 'example.invalid') {
        return new Response('', { status: 503 });
    }

    return originalFetch(input, options);
};
