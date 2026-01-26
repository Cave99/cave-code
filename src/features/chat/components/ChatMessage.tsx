'use client';

import { User, Bot, Search, Check } from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';

// Helper to format time (e.g., 10:30 AM)
const formatTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
    });
};

interface ChatMessageProps {
    role: 'user' | 'assistant';
    content: string;
    createdAt?: number;
    reasoning?: string;
    isStreaming?: boolean;
    toolCalls?: Array<{
        id: string;
        name: string;
        args: string;
        status?: 'searching' | 'complete';
        result?: string;
    }>;
}

export function ChatMessage({ role, content, createdAt, reasoning, isStreaming, toolCalls }: ChatMessageProps) {
    const isAssistant = role === 'assistant';

    return (
        <div className={`flex w-full mb-6 ${isAssistant ? 'justify-start' : 'justify-end'}`}>
            <div className={`flex max-w-[80%] md:max-w-[70%] gap-3 ${isAssistant ? 'flex-row' : 'flex-row-reverse'}`}>

                {/* Avatar */}
                <div className="shrink-0 flex flex-col justify-end pb-1">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 
                        ${isAssistant
                            ? `bg-surface border border-border ${isStreaming ? 'animate-pulse-glow border-blue-500/50' : ''}`
                            : 'bg-blue-600/20 text-blue-400 hidden'
                        }`}>
                        {isAssistant ? (
                            <Bot className={`w-5 h-5 ${isStreaming ? 'text-blue-400' : 'text-neutral-400'}`} />
                        ) : (
                            <User className="w-5 h-5" />
                        )}
                    </div>
                </div>

                {/* Message Bubble */}
                <div className={`relative group flex flex-col ${isAssistant ? 'items-start' : 'items-end'}`}>
                    {/* Name */}
                    {isAssistant && (
                        <div className="flex items-center gap-2 mb-1 pl-1">
                            <span className="text-[10px] font-medium text-muted uppercase tracking-wider opacity-0 group-hover:opacity-100 transition-opacity">
                                OpenCode Assistant
                            </span>
                            {isStreaming && (
                                <span className="text-[10px] text-blue-400 animate-pulse font-medium">
                                    Generating...
                                </span>
                            )}
                        </div>
                    )}

                    <div className={`relative px-5 py-3.5 shadow-sm text-[15px] leading-relaxed overflow-hidden flex flex-col gap-2
                        ${isAssistant
                            ? 'bg-surface/40 backdrop-blur-md border border-border rounded-2xl rounded-tl-sm text-foreground'
                            : 'bg-blue-600 text-white rounded-2xl rounded-tr-sm'
                        }`}>

                        {/* Tool Calls (Search) */}
                        {isAssistant && toolCalls && toolCalls.length > 0 && (
                            <div className="flex flex-col gap-2 mb-1">
                                {toolCalls.map((tc) => {
                                    let query = '';
                                    try {
                                        const args = JSON.parse(tc.args || '{}');
                                        query = args.query || args.prompt || args.q || tc.name;
                                    } catch (e) {
                                        query = tc.name;
                                    }
                                    const isComplete = tc.status === 'complete' || !!tc.result;

                                    return (
                                        <details key={tc.id} className="group/search" open={!isComplete}>
                                            <summary className="flex flex-col gap-1.5 p-2.5 rounded-xl bg-surface/50 border border-border animate-in fade-in slide-in-from-left-2 duration-300 cursor-pointer list-none">
                                                <div className="flex items-center justify-between gap-3">
                                                    <div className="flex items-center gap-2">
                                                        <div className={`p-1.5 rounded-lg ${isComplete ? 'bg-green-500/10 text-green-400' : 'bg-blue-500/10 text-blue-400'}`}>
                                                            {isComplete ? <Check className="w-3.5 h-3.5" /> : <Search className="w-3.5 h-3.5 animate-pulse" />}
                                                        </div>
                                                        <span className="text-xs font-medium text-foreground/80">
                                                            {isComplete ? 'Search complete' : 'Searching...'}
                                                        </span>
                                                        {isComplete && (
                                                            <span className="text-[10px] text-muted/50 group-open/search:hidden">
                                                                (click to expand)
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="pl-9 pr-2 border-l border-border ml-3.5">
                                                    <p className="text-[11px] text-muted/70 line-clamp-1 italic font-mono leading-tight">
                                                        "{query}"
                                                    </p>
                                                </div>
                                            </summary>
                                            {isComplete && tc.result && (
                                                <div className="mt-2 ml-4 pl-4 border-l-2 border-green-500/20 text-xs text-muted/80 max-h-48 overflow-y-auto custom-scrollbar">
                                                    <div className="prose prose-invert prose-xs max-w-none whitespace-pre-wrap">
                                                        {tc.result}
                                                    </div>
                                                </div>
                                            )}
                                        </details>
                                    );
                                })}
                            </div>
                        )}

                        {/* Reasoning Block */}
                        {isAssistant && reasoning && (
                            <div className="mb-2">
                                <details className="group/reasoning" open={isStreaming}>
                                    <summary className="cursor-pointer list-none text-xs font-medium text-muted hover:text-foreground transition-colors flex items-center gap-2 select-none">
                                        <div className="flex items-center gap-1 opacity-70 group-hover/reasoning:opacity-100 transition-opacity">
                                            <span>Thought Process</span>
                                            {isStreaming && (
                                                <span className="text-[10px] text-blue-400 animate-pulse font-normal">
                                                    (Thinking...)
                                                </span>
                                            )}
                                        </div>
                                    </summary>
                                    <div className="mt-2 pl-3 border-l-2 border-border text-xs text-muted/80 whitespace-pre-wrap animate-slide-up">
                                        {reasoning}
                                    </div>
                                </details>
                            </div>
                        )}

                        <div className={`prose prose-invert prose-sm max-w-none 
                            ${isAssistant ? '' : 'prose-headings:text-white prose-p:text-white prose-strong:text-white prose-code:text-white/90'}
                            ${isStreaming ? 'streaming-text' : ''}`}>
                            <MarkdownRenderer content={content} />
                            {isStreaming && (
                                <span className="inline-block w-1.5 h-4 bg-blue-400 ml-1 animate-pulse rounded-full align-middle" />
                            )}
                        </div>
                    </div>

                    {/* Timestamp */}
                    <div className={`flex items-center gap-2 mt-1 px-1 opacity-0 group-hover:opacity-100 transition-opacity duration-300
                        ${isAssistant ? 'flex-row' : 'flex-row-reverse'}`}>
                        <span className="text-[10px] text-muted">
                            {formatTime(createdAt || Date.now())}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
}
