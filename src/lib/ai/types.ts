
export type Role = 'user' | 'assistant' | 'system';

export type ReasoningEffort = 'low' | 'medium' | 'high' | 'none';

export interface ReasoningConfig {
    effort?: ReasoningEffort;
    exclude?: boolean;
}

export interface Message {
    role: Role;
    content: string;
}

export interface ToolDefinition {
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

export interface ToolCall {
    id: string;
    type: 'function';
    function: {
        name: string;
        arguments: string;
    };
}

export interface AIRequest {
    messages: Message[];
    model?: string;
    temperature?: number;
    maxTokens?: number;
    tools?: ToolDefinition[];
    reasoning?: ReasoningConfig;
    webSearchEnabled?: boolean;
}

