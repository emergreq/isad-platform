import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelChat } from '../server/model.js';

test('LLM telemetry records success, errors and timeouts', async () => {
    const env = {
        LLM_PROVIDER: 'openai_compatible',
        LLM_API_KEY: 'test-secret',
        LLM_MODEL: 'test-qwen',
        LLM_BASE_URL: 'https://example.invalid/v1'
    };

    const previous = Object.fromEntries(
        Object.keys(env).map(key => [key, process.env[key]])
    );

    const logs = [];
    const originalInfo = console.info;

    Object.assign(process.env, env);
    console.info = line => logs.push(JSON.parse(line));

    const messages = [
        { role: 'user', content: 'private-test-question' }
    ];

    try {
        // Успешный ответ
        const answer = await modelChat({
            messages,
            fetchImpl: async () => new Response(JSON.stringify({
                choices: [{
                    message: { content: 'private-test-answer' }
                }],
                usage: {
                    prompt_tokens: 100,
                    completion_tokens: 50,
                    total_tokens: 150
                }
            }))
        });

        assert.equal(answer, 'private-test-answer');
        assert.equal(logs[0].status, 'success');
        assert.equal(logs[0].total_tokens, 150);
        assert.equal(logs[0].http_status, 200);

        // Ошибка API
        await assert.rejects(modelChat({
            messages,
            fetchImpl: async () => new Response('', {
                status: 429
            })
        }));

        assert.equal(logs[1].status, 'error');
        assert.equal(logs[1].http_status, 429);

        // Таймаут
        await assert.rejects(modelChat({
            messages,
            fetchImpl: async () => {
                throw new DOMException('Timeout', 'TimeoutError');
            }
        }));

        assert.equal(logs[2].status, 'error');
        assert.equal(logs[2].error_code, 'timeout');
        assert.equal(logs[2].total_tokens, null);

        // Проверка отсутствия утечки данных
        assert.equal(logs.length, 3);

        const output = JSON.stringify(logs);

        for (const secret of [
            'test-secret',
            'private-test-question',
            'private-test-answer'
        ]) {
            assert.ok(!output.includes(secret));
        }

    } finally {
        console.info = originalInfo;

        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
});
