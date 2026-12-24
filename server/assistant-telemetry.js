import {randomUUID} from 'node:crypto';

export function assistantRequestId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    ? value : randomUUID();
}

export function logAssistant(requestId, stage, started, details = {}) {
  console.info(JSON.stringify({
    event: 'assistant', request_id: requestId, stage,
    timestamp: new Date().toISOString(), elapsed_ms: Date.now() - started,
    ...details,
  }));
}

export function modelFailureCode(error) {
  if (error?.code === 'empty_model_answer')
    return 'empty_model_answer';
  return error?.name === 'TimeoutError' || error?.name === 'AbortError'
    ? 'timeout' : 'model_error';
}
