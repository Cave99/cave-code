import { NextRequest } from 'next/server';
import { createChatStream, createChatStreamWithToolResults } from '@/shared/lib/ai/client';
import { createStreamingResponse } from '@/shared/lib/ai/utils';
import { AIRequest, Message, ToolCall } from '@/shared/lib/ai/types';
import { getMCPClient, convertToolsToOpenRouter } from '@/shared/lib/ai/mcp-client';

export async function POST(req: NextRequest) {
    try {
        const { messages, model, reasoning, webSearchEnabled } = await req.json() as AIRequest;

        if (!messages || !Array.isArray(messages)) {
            return new Response('Invalid messages', { status: 400 });
        }

        const startTime = Date.now();
        console.log(`[API] Starting chat request for model: ${model}`);

        // Initialize MCP client (always, so it's available for tool execution)
        const mcpClient = getMCPClient();
        console.log(`[API] Initializing MCP client...`);
        const mcpStartTime = Date.now();
        await mcpClient.initialize();
        console.log(`[API] MCP client initialized in ${Date.now() - mcpStartTime}ms`);

        let tools: any[] | undefined;

        // Only include tools if web search is enabled
        if (webSearchEnabled) {
            const mcpTools = mcpClient.getTools();
            tools = mcpTools.length > 0 ? convertToolsToOpenRouter(mcpTools) : undefined;
        }

        // Create the initial stream
        const aiRequest: AIRequest = {
            messages: messages as Message[],
            model,
            reasoning,
            tools,
        };

        const stream = await createChatStream(aiRequest);

        // Create a transform stream that handles tool calls
        const transformStream = new TransformStream({
            async start(controller) {
                const reader = stream.getReader();
                const encoder = new TextEncoder();
                const decoder = new TextDecoder();

                let buffer = '';
                let pendingToolCalls: ToolCall[] = [];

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

                            try {
                                const event = JSON.parse(data);

                                // Don't pass through tool_calls event to frontend (we handle it internally)
                                // Only pass through content/reasoning events if no tool calls pending
                                if (event.type === 'tool_calls' && event.calls && event.calls.length > 0) {
                                    pendingToolCalls = event.calls;

                                    // Execute each tool
                                    const toolResults = [];
                                    for (const toolCall of pendingToolCalls) {
                                        try {
                                            const args = JSON.parse(toolCall.function.arguments || '{}');

                                            // Signal starting tool execution
                                            console.log(`[API] Executing tool: ${toolCall.function.name} with args: ${toolCall.function.arguments}`);
                                            const toolStartTime = Date.now();
                                            const startEvent = {
                                                type: 'tool_executing',
                                                callId: toolCall.id,
                                                name: toolCall.function.name,
                                                arguments: toolCall.function.arguments
                                            };
                                            controller.enqueue(encoder.encode(`data: ${JSON.stringify(startEvent)}\n`));

                                            const result = await mcpClient.callTool(toolCall.function.name, args);
                                            console.log(`[API] Tool ${toolCall.function.name} finished in ${Date.now() - toolStartTime}ms`);

                                            const resultEvent = {
                                                type: 'tool_result',
                                                callId: toolCall.id,
                                                name: toolCall.function.name,
                                                result: typeof result === 'string' ? result : JSON.stringify(result),
                                            };
                                            controller.enqueue(encoder.encode(`data: ${JSON.stringify(resultEvent)}\n`));

                                            toolResults.push({
                                                callId: toolCall.id,
                                                name: toolCall.function.name,
                                                result: typeof result === 'string' ? result : JSON.stringify(result),
                                            });
                                        } catch (error: any) {
                                            console.error('Tool execution error:', error);
                                            const errorEvent = {
                                                type: 'tool_result',
                                                callId: toolCall.id,
                                                name: toolCall.function.name,
                                                result: `Error: ${error.message}`,
                                            };
                                            controller.enqueue(encoder.encode(`data: ${JSON.stringify(errorEvent)}\n`));

                                            toolResults.push({
                                                callId: toolCall.id,
                                                name: toolCall.function.name,
                                                result: `Error: ${error.message}`,
                                            });
                                        }
                                    }

                                    // Make a follow-up request with tool results
                                    console.log(`[API] Tool call IDs received:`, pendingToolCalls.map(tc => tc.id));
                                    const updatedMessages: Message[] = [...(messages as Message[])];

                                    // Add the assistant's tool call message
                                    updatedMessages.push({
                                        role: 'assistant',
                                        content: null,
                                        tool_calls: pendingToolCalls.map(tc => ({
                                            id: tc.id,
                                            type: 'function',
                                            function: {
                                                name: tc.function.name,
                                                arguments: tc.function.arguments,
                                            },
                                        })),
                                    } as any);

                                    // Add tool result messages
                                    for (const result of toolResults) {
                                        updatedMessages.push({
                                            role: 'tool',
                                            content: result.result,
                                            tool_call_id: result.callId,
                                        } as any);
                                    }

                                    // Create a new stream with the updated messages
                                    const followUpStream = await createChatStreamWithToolResults(
                                        updatedMessages,
                                        model || 'deepseek/deepseek-v3.2',
                                        reasoning,
                                        pendingToolCalls,
                                        toolResults
                                    );

                                    const followUpReader = followUpStream.getReader();
                                    let followUpDone = false;

                                    while (!followUpDone) {
                                        const { done: fdone, value: fvalue } = await followUpReader.read();
                                        if (fdone) {
                                            followUpDone = true;
                                            break;
                                        }

                                        const fchunk = decoder.decode(fvalue, { stream: true });
                                        buffer += fchunk;

                                        const flines = buffer.split('\n');
                                        buffer = flines.pop() || '';

                                        for (const fline of flines) {
                                            const ftrimmed = fline.trim();
                                            if (!ftrimmed.startsWith('data: ')) continue;

                                            const fdata = ftrimmed.slice(6);
                                            if (fdata === '[DONE]') continue;

                                            try {
                                                const fevent = JSON.parse(fdata);
                                                controller.enqueue(encoder.encode(`data: ${JSON.stringify(fevent)}\n`));
                                            } catch (e) {
                                                // Ignore parse errors
                                            }
                                        }
                                    }

                                    // Clear pending tool calls after processing
                                    pendingToolCalls = [];
                                } else {
                                    // Pass through content/reasoning events normally
                                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n`));
                                }
                            } catch (e) {
                                // Not JSON, pass through as-is or ignore
                                if (trimmed !== '[DONE]') {
                                    // controller.enqueue(encoder.encode(line + '\n'));
                                }
                            }
                        }
                    }
                } catch (error: any) {
                    console.error('Stream processing error:', error);
                    if (!error.message?.includes('Controller is already closed')) {
                        const errorEvent = { type: 'error', message: error.message };
                        controller.enqueue(encoder.encode(`data: ${JSON.stringify(errorEvent)}\n`));
                    }
                }

                controller.terminate();
            },
        });

        return new Response(transformStream.readable, {
            headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'X-Accel-Buffering': 'no',
            },
        });

    } catch (error: any) {
        console.error('Chat API Error:', error);
        return new Response(error.message || 'Internal Server Error', { status: 500 });
    }
}
