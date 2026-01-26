import { AI_CONFIG } from './config';
import { AIRequest, Message, ToolDefinition, ToolCall } from './types';

// Helper to convert MCP tools to OpenRouter format
export function convertToolsToOpenRouter(tools: any[]): any[] {
    return tools.map(tool => ({
        type: 'function',
        function: {
            name: tool.name,
            description: tool.description,
            parameters: {
                type: 'object',
                properties: tool.inputSchema?.properties || {},
                required: tool.inputSchema?.required || [],
            },
        },
    }));
}

export async function createChatStream(request: AIRequest): Promise<ReadableStream> {
    const { messages, model, reasoning, tools } = request;

    // Ensure messages are valid
    if (!messages || !Array.isArray(messages)) {
        throw new Error('Invalid messages format');
    }

    // Build the request body
    const requestBody: Record<string, any> = {
        model: model || AI_CONFIG.defaultModel,
        messages,
        stream: true,
    };

    // Add tools if provided
    if (tools && tools.length > 0) {
        requestBody.tools = tools;
    }

    // Add reasoning config if provided
    if (reasoning && reasoning.effort) {
        if (reasoning.effort === 'none') {
            requestBody.reasoning = { exclude: true };
        } else {
            requestBody.reasoning = {
                effort: reasoning.effort,
                exclude: reasoning.exclude ?? false,
            };
        }
    }

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${AI_CONFIG.openRouterApiKey}`,
            'HTTP-Referer': 'https://cave-code.app',
            'X-Title': 'Cave Code',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenRouter API error: ${response.statusText} - ${errorText}`);
    }

    if (!response.body) {
        throw new Error('No response body');
    }

    // Create a ReadableStream that parses SSE
    return new ReadableStream({
        async start(controller) {
            const body = response.body;
            if (!body) {
                controller.error(new Error('No response body'));
                return;
            }
            const reader = body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            // Track tool calls in progress
            let currentToolCalls: Record<string, ToolCall> = {};
            let toolCallInProgress = false;
            let toolCallsComplete = false;

            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    const chunk = decoder.decode(value, { stream: true });
                    buffer += chunk;

                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';

                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed.startsWith('data: ')) continue;

                        const data = trimmed.slice(6);
                        if (data === '[DONE]') {
                            // Check if we need to signal tool calls are complete
                            if (toolCallInProgress && !toolCallsComplete) {
                                toolCallsComplete = true;
                                const event = JSON.stringify({ type: 'tool_calls_complete' });
                                controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                            }
                            continue;
                        }

                        try {
                            const json = JSON.parse(data);
                            const delta = json.choices?.[0]?.delta;

                            if (!delta) continue;

                            // Handle reasoning (legacy)
                            if (delta.reasoning) {
                                const event = JSON.stringify({ type: 'reasoning', value: delta.reasoning });
                                controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                            }

                            // Handle content
                            if (delta.content) {
                                const event = JSON.stringify({ type: 'content', value: delta.content });
                                controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                            }

                            // Handle tool_calls
                            if (delta.tool_calls && delta.tool_calls.length > 0) {
                                toolCallInProgress = true;

                                for (const toolCall of delta.tool_calls) {
                                    const index = toolCall.index;
                                    // Use the index as a temporary key for tracking
                                    const trackingKey = `idx_${index}`;

                                    if (!currentToolCalls[trackingKey]) {
                                        currentToolCalls[trackingKey] = {
                                            id: '', // Will be filled in when we receive the ID
                                            type: 'function',
                                            function: { name: '', arguments: '' },
                                        };
                                    }

                                    // The real ID comes in the first delta for each tool call
                                    if (toolCall.id) {
                                        currentToolCalls[trackingKey].id = toolCall.id;
                                    }

                                    if (toolCall.function?.name) {
                                        currentToolCalls[trackingKey].function.name = toolCall.function.name;
                                    }

                                    if (toolCall.function?.arguments) {
                                        currentToolCalls[trackingKey].function.arguments += toolCall.function.arguments;
                                    }
                                }
                            }
                        } catch (e) {
                            console.warn('Error parsing JSON:', e);
                        }
                    }
                }

                // After stream ends, if we have tool calls, yield them
                const toolCallList = Object.values(currentToolCalls);
                if (toolCallList.length > 0) {
                    const event = JSON.stringify({ type: 'tool_calls', calls: toolCallList });
                    controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                }
            } catch (error: any) {
                if (!error.message?.includes('Controller is already closed')) {
                    console.error('Stream parsing error:', error);
                }
            }

            try {
                controller.close();
            } catch (e) {
                // Ignore close errors
            }
        },
    });
}

// Make a request that includes tool results and returns a stream
export async function createChatStreamWithToolResults(
    messages: Message[],
    model: string,
    reasoning: any,
    toolCalls: ToolCall[],
    toolResults: Array<{ callId: string; name: string; result: string }>
): Promise<ReadableStream> {
    // Build updated messages array with tool calls and results
    const updatedMessages: Message[] = [...messages];

    // Add assistant message with tool calls
    const toolCallContent = {
        role: 'assistant' as const,
        content: null,
        tool_calls: toolCalls.map(tc => ({
            id: tc.id,
            type: 'function' as const,
            function: {
                name: tc.function.name,
                arguments: tc.function.arguments,
            },
        })),
    };
    updatedMessages.push(toolCallContent as any);

    // Add tool result messages
    for (const result of toolResults) {
        updatedMessages.push({
            role: 'tool' as const,
            content: result.result,
            tool_call_id: result.callId,
        } as any);
    }

    // Build request body
    const requestBody: Record<string, any> = {
        model: model || AI_CONFIG.defaultModel,
        messages: updatedMessages,
        stream: true,
    };

    // Add reasoning config if provided
    if (reasoning && reasoning.effort) {
        if (reasoning.effort === 'none') {
            requestBody.reasoning = { exclude: true };
        } else {
            requestBody.reasoning = {
                effort: reasoning.effort,
                exclude: reasoning.exclude ?? false,
            };
        }
    }

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${AI_CONFIG.openRouterApiKey}`,
            'HTTP-Referer': 'https://cave-code.app',
            'X-Title': 'Cave Code',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenRouter API error: ${response.statusText} - ${errorText}`);
    }

    if (!response.body) {
        throw new Error('No response body');
    }

    // Return a ReadableStream that just passes through content
    return new ReadableStream({
        async start(controller) {
            const body = response.body;
            if (!body) {
                controller.error(new Error('No response body'));
                return;
            }
            const reader = body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    const chunk = decoder.decode(value, { stream: true });
                    buffer += chunk;

                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';

                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed.startsWith('data: ')) continue;

                        const data = trimmed.slice(6);
                        if (data === '[DONE]') continue;

                        try {
                            const json = JSON.parse(data);
                            const delta = json.choices?.[0]?.delta;

                            if (!delta) continue;

                            // Handle reasoning
                            if (delta.reasoning) {
                                const event = JSON.stringify({ type: 'reasoning', value: delta.reasoning });
                                controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                            }

                            // Handle content
                            if (delta.content) {
                                const event = JSON.stringify({ type: 'content', value: delta.content });
                                controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                            }
                        } catch (e) {
                            // Ignore parse errors
                        }
                    }
                }
            } catch (error: any) {
                if (!error.message?.includes('Controller is already closed')) {
                    console.error('Stream parsing error:', error);
                }
            }

            try {
                controller.close();
            } catch (e) {
                // Ignore close errors
            }
        },
    });
}
