import { AI_CONFIG } from './config';

// Tool definition in OpenAI format (for OpenRouter)
export interface OpenAITool {
    type: 'function';
    function: {
        name: string;
        description: string;
        parameters: {
            type: 'object';
            properties: Record<string, any>;
            required?: string[];
        };
    };
}

// Tavily search tool definition for OpenRouter
const TAVILY_SEARCH_TOOL: OpenAITool = {
    type: 'function',
    function: {
        name: 'tavily_search',
        description: 'Search the web for current information using Tavily. Use this to find recent news, facts, or information about any topic.',
        parameters: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description: 'The search query to execute',
                },
            },
            required: ['query'],
        },
    },
};

class TavilyClient {
    private tavilyApiKey: string;
    private initialized = false;

    constructor() {
        this.tavilyApiKey = AI_CONFIG.tavilyApiKey || process.env.TAVILY_API_KEY || '';
    }

    async initialize(): Promise<void> {
        if (this.initialized) return;

        if (!this.tavilyApiKey) {
            console.warn('[Tavily] API key not configured - search will not be available');
            return;
        }

        console.log('[Tavily] Client initialized with direct REST API');
        this.initialized = true;
    }

    getTools(): OpenAITool[] {
        if (!this.tavilyApiKey) return [];
        return [TAVILY_SEARCH_TOOL];
    }

    isInitialized(): boolean {
        return this.initialized;
    }

    async callTool(name: string, args: Record<string, any>): Promise<string> {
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
                    'Authorization': `Bearer ${this.tavilyApiKey}`,
                },
                body: JSON.stringify({
                    query,
                    search_depth: 'basic',
                    include_answer: true,
                    max_results: 5,
                }),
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
                for (const result of data.results.slice(0, 5)) {
                    resultText += `- [${result.title}](${result.url}): ${result.content?.slice(0, 200)}...\n`;
                }
            }

            return resultText || 'No results found.';
        } catch (error: any) {
            console.error(`[Tavily] Search failed:`, error);
            throw error;
        }
    }

    async close(): Promise<void> {
        this.initialized = false;
    }
}

// Singleton instance
let tavilyClient: TavilyClient | null = null;

export function getMCPClient(): TavilyClient {
    if (!tavilyClient) {
        tavilyClient = new TavilyClient();
    }
    return tavilyClient;
}

export { TavilyClient as MCPClient };

// Helper function to convert tools to OpenRouter format (kept for compatibility)
export function convertToolsToOpenRouter(tools: OpenAITool[]): OpenAITool[] {
    return tools;
}
