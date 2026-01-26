module.exports = [
"[externals]/next/dist/compiled/next-server/app-route-turbo.runtime.dev.js [external] (next/dist/compiled/next-server/app-route-turbo.runtime.dev.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/compiled/next-server/app-route-turbo.runtime.dev.js", () => require("next/dist/compiled/next-server/app-route-turbo.runtime.dev.js"));

module.exports = mod;
}),
"[externals]/next/dist/compiled/@opentelemetry/api [external] (next/dist/compiled/@opentelemetry/api, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/compiled/@opentelemetry/api", () => require("next/dist/compiled/@opentelemetry/api"));

module.exports = mod;
}),
"[externals]/next/dist/compiled/next-server/app-page-turbo.runtime.dev.js [external] (next/dist/compiled/next-server/app-page-turbo.runtime.dev.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/compiled/next-server/app-page-turbo.runtime.dev.js", () => require("next/dist/compiled/next-server/app-page-turbo.runtime.dev.js"));

module.exports = mod;
}),
"[externals]/next/dist/server/app-render/work-unit-async-storage.external.js [external] (next/dist/server/app-render/work-unit-async-storage.external.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/server/app-render/work-unit-async-storage.external.js", () => require("next/dist/server/app-render/work-unit-async-storage.external.js"));

module.exports = mod;
}),
"[externals]/next/dist/server/app-render/work-async-storage.external.js [external] (next/dist/server/app-render/work-async-storage.external.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/server/app-render/work-async-storage.external.js", () => require("next/dist/server/app-render/work-async-storage.external.js"));

module.exports = mod;
}),
"[externals]/next/dist/shared/lib/no-fallback-error.external.js [external] (next/dist/shared/lib/no-fallback-error.external.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/shared/lib/no-fallback-error.external.js", () => require("next/dist/shared/lib/no-fallback-error.external.js"));

module.exports = mod;
}),
"[project]/src/lib/ai/config.ts [app-route] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "AI_CONFIG",
    ()=>AI_CONFIG
]);
const AI_CONFIG = {
    defaultModel: 'deepseek/deepseek-v3.2',
    openRouterApiKey: process.env.OPENROUTER_API_KEY,
    tavilyApiKey: process.env.TAVILY_API_KEY
};
if (!AI_CONFIG.openRouterApiKey) {
    console.warn('Missing OPENROUTER_API_KEY environment variable');
}
}),
"[project]/src/lib/ai/client.ts [app-route] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "convertToolsToOpenRouter",
    ()=>convertToolsToOpenRouter,
    "createChatStream",
    ()=>createChatStream,
    "createChatStreamWithToolResults",
    ()=>createChatStreamWithToolResults
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$config$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/lib/ai/config.ts [app-route] (ecmascript)");
;
function convertToolsToOpenRouter(tools) {
    return tools.map((tool)=>({
            type: 'function',
            function: {
                name: tool.name,
                description: tool.description,
                parameters: {
                    type: 'object',
                    properties: tool.inputSchema?.properties || {},
                    required: tool.inputSchema?.required || []
                }
            }
        }));
}
async function createChatStream(request) {
    const { messages, model, reasoning, tools } = request;
    // Ensure messages are valid
    if (!messages || !Array.isArray(messages)) {
        throw new Error('Invalid messages format');
    }
    // Build the request body
    const requestBody = {
        model: model || __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$config$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["AI_CONFIG"].defaultModel,
        messages,
        stream: true
    };
    // Add tools if provided
    if (tools && tools.length > 0) {
        requestBody.tools = tools;
    }
    // Add reasoning config if provided
    if (reasoning && reasoning.effort) {
        if (reasoning.effort === 'none') {
            requestBody.reasoning = {
                exclude: true
            };
        } else {
            requestBody.reasoning = {
                effort: reasoning.effort,
                exclude: reasoning.exclude ?? false
            };
        }
    }
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$config$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["AI_CONFIG"].openRouterApiKey}`,
            'HTTP-Referer': 'https://cave-code.app',
            'X-Title': 'Cave Code',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(requestBody)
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
        async start (controller) {
            const body = response.body;
            if (!body) {
                controller.error(new Error('No response body'));
                return;
            }
            const reader = body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            // Track tool calls in progress
            let currentToolCalls = {};
            let toolCallInProgress = false;
            let toolCallsComplete = false;
            try {
                while(true){
                    const { done, value } = await reader.read();
                    if (done) break;
                    const chunk = decoder.decode(value, {
                        stream: true
                    });
                    buffer += chunk;
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';
                    for (const line of lines){
                        const trimmed = line.trim();
                        if (!trimmed.startsWith('data: ')) continue;
                        const data = trimmed.slice(6);
                        if (data === '[DONE]') {
                            // Check if we need to signal tool calls are complete
                            if (toolCallInProgress && !toolCallsComplete) {
                                toolCallsComplete = true;
                                const event = JSON.stringify({
                                    type: 'tool_calls_complete'
                                });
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
                                const event = JSON.stringify({
                                    type: 'reasoning',
                                    value: delta.reasoning
                                });
                                controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                            }
                            // Handle content
                            if (delta.content) {
                                const event = JSON.stringify({
                                    type: 'content',
                                    value: delta.content
                                });
                                controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                            }
                            // Handle tool_calls
                            if (delta.tool_calls && delta.tool_calls.length > 0) {
                                toolCallInProgress = true;
                                for (const toolCall of delta.tool_calls){
                                    const index = toolCall.index;
                                    // Use the index as a temporary key for tracking
                                    const trackingKey = `idx_${index}`;
                                    if (!currentToolCalls[trackingKey]) {
                                        currentToolCalls[trackingKey] = {
                                            id: '',
                                            type: 'function',
                                            function: {
                                                name: '',
                                                arguments: ''
                                            }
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
                    const event = JSON.stringify({
                        type: 'tool_calls',
                        calls: toolCallList
                    });
                    controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                }
            } catch (error) {
                if (!error.message?.includes('Controller is already closed')) {
                    console.error('Stream parsing error:', error);
                }
            }
            try {
                controller.close();
            } catch (e) {
            // Ignore close errors
            }
        }
    });
}
async function createChatStreamWithToolResults(messages, model, reasoning, toolCalls, toolResults) {
    // Build updated messages array with tool calls and results
    const updatedMessages = [
        ...messages
    ];
    // Add assistant message with tool calls
    const toolCallContent = {
        role: 'assistant',
        content: null,
        tool_calls: toolCalls.map((tc)=>({
                id: tc.id,
                type: 'function',
                function: {
                    name: tc.function.name,
                    arguments: tc.function.arguments
                }
            }))
    };
    updatedMessages.push(toolCallContent);
    // Add tool result messages
    for (const result of toolResults){
        updatedMessages.push({
            role: 'tool',
            content: result.result,
            tool_call_id: result.callId
        });
    }
    // Build request body
    const requestBody = {
        model: model || __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$config$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["AI_CONFIG"].defaultModel,
        messages: updatedMessages,
        stream: true
    };
    // Add reasoning config if provided
    if (reasoning && reasoning.effort) {
        if (reasoning.effort === 'none') {
            requestBody.reasoning = {
                exclude: true
            };
        } else {
            requestBody.reasoning = {
                effort: reasoning.effort,
                exclude: reasoning.exclude ?? false
            };
        }
    }
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$config$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["AI_CONFIG"].openRouterApiKey}`,
            'HTTP-Referer': 'https://cave-code.app',
            'X-Title': 'Cave Code',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(requestBody)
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
        async start (controller) {
            const body = response.body;
            if (!body) {
                controller.error(new Error('No response body'));
                return;
            }
            const reader = body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            try {
                while(true){
                    const { done, value } = await reader.read();
                    if (done) break;
                    const chunk = decoder.decode(value, {
                        stream: true
                    });
                    buffer += chunk;
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';
                    for (const line of lines){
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
                                const event = JSON.stringify({
                                    type: 'reasoning',
                                    value: delta.reasoning
                                });
                                controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                            }
                            // Handle content
                            if (delta.content) {
                                const event = JSON.stringify({
                                    type: 'content',
                                    value: delta.content
                                });
                                controller.enqueue(new TextEncoder().encode(`data: ${event}\n`));
                            }
                        } catch (e) {
                        // Ignore parse errors
                        }
                    }
                }
            } catch (error) {
                if (!error.message?.includes('Controller is already closed')) {
                    console.error('Stream parsing error:', error);
                }
            }
            try {
                controller.close();
            } catch (e) {
            // Ignore close errors
            }
        }
    });
}
}),
"[project]/src/lib/ai/mcp-client.ts [app-route] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "MCPClient",
    ()=>TavilyClient,
    "convertToolsToOpenRouter",
    ()=>convertToolsToOpenRouter,
    "getMCPClient",
    ()=>getMCPClient
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$config$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/lib/ai/config.ts [app-route] (ecmascript)");
;
// Tavily search tool definition for OpenRouter
const TAVILY_SEARCH_TOOL = {
    type: 'function',
    function: {
        name: 'tavily_search',
        description: 'Search the web for current information using Tavily. Use this to find recent news, facts, or information about any topic.',
        parameters: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description: 'The search query to execute'
                }
            },
            required: [
                'query'
            ]
        }
    }
};
class TavilyClient {
    tavilyApiKey;
    initialized = false;
    constructor(){
        this.tavilyApiKey = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$config$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["AI_CONFIG"].tavilyApiKey || process.env.TAVILY_API_KEY || '';
    }
    async initialize() {
        if (this.initialized) return;
        if (!this.tavilyApiKey) {
            console.warn('[Tavily] API key not configured - search will not be available');
            return;
        }
        console.log('[Tavily] Client initialized with direct REST API');
        this.initialized = true;
    }
    getTools() {
        if (!this.tavilyApiKey) return [];
        return [
            TAVILY_SEARCH_TOOL
        ];
    }
    isInitialized() {
        return this.initialized;
    }
    async callTool(name, args) {
        if (name !== 'tavily_search') {
            throw new Error(`Unknown tool: ${name}`);
        }
        const query = args.query;
        if (!query) {
            throw new Error('Missing required argument: query');
        }
        console.log(`[Tavily] Searching for: "${query}"`);
        const startTime = Date.now();
        try {
            const response = await fetch('https://api.tavily.com/search', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.tavilyApiKey}`
                },
                body: JSON.stringify({
                    query,
                    search_depth: 'basic',
                    include_answer: true,
                    max_results: 5
                })
            });
            if (!response.ok) {
                const errorText = await response.text();
                console.error(`[Tavily] API error: ${response.status} - ${errorText}`);
                throw new Error(`Tavily API error: ${response.statusText}`);
            }
            const data = await response.json();
            console.log(`[Tavily] Search completed in ${Date.now() - startTime}ms`);
            // Format the results for the LLM
            let resultText = '';
            if (data.answer) {
                resultText += `**Answer:** ${data.answer}\n\n`;
            }
            if (data.results && data.results.length > 0) {
                resultText += '**Sources:**\n';
                for (const result of data.results.slice(0, 5)){
                    resultText += `- [${result.title}](${result.url}): ${result.content?.slice(0, 200)}...\n`;
                }
            }
            return resultText || 'No results found.';
        } catch (error) {
            console.error(`[Tavily] Search failed:`, error);
            throw error;
        }
    }
    async close() {
        this.initialized = false;
    }
}
// Singleton instance
let tavilyClient = null;
function getMCPClient() {
    if (!tavilyClient) {
        tavilyClient = new TavilyClient();
    }
    return tavilyClient;
}
;
function convertToolsToOpenRouter(tools) {
    return tools;
}
}),
"[project]/src/app/api/chat/route.ts [app-route] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "POST",
    ()=>POST
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$client$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/lib/ai/client.ts [app-route] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$mcp$2d$client$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/lib/ai/mcp-client.ts [app-route] (ecmascript)");
;
;
async function POST(req) {
    try {
        const { messages, model, reasoning, webSearchEnabled } = await req.json();
        if (!messages || !Array.isArray(messages)) {
            return new Response('Invalid messages', {
                status: 400
            });
        }
        const startTime = Date.now();
        console.log(`[API] Starting chat request for model: ${model}`);
        // Initialize MCP client (always, so it's available for tool execution)
        const mcpClient = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$mcp$2d$client$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["getMCPClient"])();
        console.log(`[API] Initializing MCP client...`);
        const mcpStartTime = Date.now();
        await mcpClient.initialize();
        console.log(`[API] MCP client initialized in ${Date.now() - mcpStartTime}ms`);
        let tools;
        // Only include tools if web search is enabled
        if (webSearchEnabled) {
            const mcpTools = mcpClient.getTools();
            tools = mcpTools.length > 0 ? (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$mcp$2d$client$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["convertToolsToOpenRouter"])(mcpTools) : undefined;
        }
        // Create the initial stream
        const aiRequest = {
            messages: messages,
            model,
            reasoning,
            tools
        };
        const stream = await (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$client$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["createChatStream"])(aiRequest);
        // Create a transform stream that handles tool calls
        const transformStream = new TransformStream({
            async start (controller) {
                const reader = stream.getReader();
                const encoder = new TextEncoder();
                const decoder = new TextDecoder();
                let buffer = '';
                let pendingToolCalls = [];
                try {
                    while(true){
                        const { done, value } = await reader.read();
                        if (done) break;
                        const chunk = decoder.decode(value, {
                            stream: true
                        });
                        buffer += chunk;
                        const lines = buffer.split('\n');
                        buffer = lines.pop() || '';
                        for (const line of lines){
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
                                    for (const toolCall of pendingToolCalls){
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
                                                result: typeof result === 'string' ? result : JSON.stringify(result)
                                            };
                                            controller.enqueue(encoder.encode(`data: ${JSON.stringify(resultEvent)}\n`));
                                            toolResults.push({
                                                callId: toolCall.id,
                                                name: toolCall.function.name,
                                                result: typeof result === 'string' ? result : JSON.stringify(result)
                                            });
                                        } catch (error) {
                                            console.error('Tool execution error:', error);
                                            const errorEvent = {
                                                type: 'tool_result',
                                                callId: toolCall.id,
                                                name: toolCall.function.name,
                                                result: `Error: ${error.message}`
                                            };
                                            controller.enqueue(encoder.encode(`data: ${JSON.stringify(errorEvent)}\n`));
                                            toolResults.push({
                                                callId: toolCall.id,
                                                name: toolCall.function.name,
                                                result: `Error: ${error.message}`
                                            });
                                        }
                                    }
                                    // Make a follow-up request with tool results
                                    console.log(`[API] Tool call IDs received:`, pendingToolCalls.map((tc)=>tc.id));
                                    const updatedMessages = [
                                        ...messages
                                    ];
                                    // Add the assistant's tool call message
                                    updatedMessages.push({
                                        role: 'assistant',
                                        content: null,
                                        tool_calls: pendingToolCalls.map((tc)=>({
                                                id: tc.id,
                                                type: 'function',
                                                function: {
                                                    name: tc.function.name,
                                                    arguments: tc.function.arguments
                                                }
                                            }))
                                    });
                                    // Add tool result messages
                                    for (const result of toolResults){
                                        updatedMessages.push({
                                            role: 'tool',
                                            content: result.result,
                                            tool_call_id: result.callId
                                        });
                                    }
                                    // Create a new stream with the updated messages
                                    const followUpStream = await (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$lib$2f$ai$2f$client$2e$ts__$5b$app$2d$route$5d$__$28$ecmascript$29$__["createChatStreamWithToolResults"])(updatedMessages, model || 'deepseek/deepseek-v3.2', reasoning, pendingToolCalls, toolResults);
                                    const followUpReader = followUpStream.getReader();
                                    let followUpDone = false;
                                    while(!followUpDone){
                                        const { done: fdone, value: fvalue } = await followUpReader.read();
                                        if (fdone) {
                                            followUpDone = true;
                                            break;
                                        }
                                        const fchunk = decoder.decode(fvalue, {
                                            stream: true
                                        });
                                        buffer += fchunk;
                                        const flines = buffer.split('\n');
                                        buffer = flines.pop() || '';
                                        for (const fline of flines){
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
                } catch (error) {
                    console.error('Stream processing error:', error);
                    if (!error.message?.includes('Controller is already closed')) {
                        const errorEvent = {
                            type: 'error',
                            message: error.message
                        };
                        controller.enqueue(encoder.encode(`data: ${JSON.stringify(errorEvent)}\n`));
                    }
                }
                controller.terminate();
            }
        });
        return new Response(transformStream.readable, {
            headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'X-Accel-Buffering': 'no'
            }
        });
    } catch (error) {
        console.error('Chat API Error:', error);
        return new Response(error.message || 'Internal Server Error', {
            status: 500
        });
    }
}
}),
];

//# sourceMappingURL=%5Broot-of-the-server%5D__d8d84df7._.js.map