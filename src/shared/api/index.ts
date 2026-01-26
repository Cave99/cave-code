
import { AIRequest } from '../lib/ai/types';

interface StreamChunk {
    type: 'content' | 'reasoning' | 'tool_executing' | 'tool_result';
    value: string;
    callId?: string;
    name?: string;
    result?: string;
}

export async function chatApi(request: AIRequest, signal?: AbortSignal): Promise<ReadableStream<StreamChunk>> {
    const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal,
    });

    if (!response.ok) {
        throw new Error(`API Error: ${response.statusText}`);
    }

    if (!response.body) {
        throw new Error('No response body');
    }

    // Transform the raw byte stream into parsed JSON objects
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    return new ReadableStream<StreamChunk>({
        async pull(controller) {
            const { done, value } = await reader.read();

            if (done) {
                // Process any remaining buffer content
                if (buffer.trim()) {
                    try {
                        const parsed = JSON.parse(buffer.trim());
                        controller.enqueue(parsed);
                    } catch (e) {
                        // Ignore parse errors for incomplete data
                    }
                }
                controller.close();
                return;
            }

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || ''; // Keep incomplete line in buffer

            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || !trimmed.startsWith('data: ')) continue;

                const data = trimmed.slice(6);
                if (data === '[DONE]') continue;

                try {
                    const parsed = JSON.parse(data);
                    controller.enqueue(parsed);
                } catch (e) {
                    console.warn('Failed to parse stream chunk:', data);
                }
            }
        },
        cancel() {
            reader.cancel();
        }
    });
}
