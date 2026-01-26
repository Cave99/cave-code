
export const AI_CONFIG = {
    defaultModel: 'deepseek/deepseek-v3.2', // Fallback model
    openRouterApiKey: process.env.OPENROUTER_API_KEY,
    tavilyApiKey: process.env.TAVILY_API_KEY,
};

if (!AI_CONFIG.openRouterApiKey) {
    console.warn('Missing OPENROUTER_API_KEY environment variable');
}
