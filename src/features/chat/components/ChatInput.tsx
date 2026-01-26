'use client';

import { Send, Loader2, Brain, ChevronDown, Globe } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { ModelSelector, MODELS } from './ModelSelector';
import { ReasoningEffort } from '@/shared/lib/ai/types';

interface ChatInputProps {
    onSend: (message: string) => void;
    isLoading: boolean;
    selectedModel: string;
    onModelChange: (modelId: string) => void;
    reasoningEffort: ReasoningEffort;
    onReasoningChange: (effort: ReasoningEffort) => void;
    webSearchEnabled: boolean;
    onWebSearchChange: (enabled: boolean) => void;
    onStop?: () => void;
}

const EFFORT_LABELS: Record<ReasoningEffort, string> = {
    'none': 'Off',
    'low': 'Low',
    'medium': 'Medium',
    'high': 'High'
};

export function ChatInput({
    onSend,
    isLoading,
    selectedModel,
    onModelChange,
    reasoningEffort,
    onReasoningChange,
    webSearchEnabled,
    onWebSearchChange,
    onStop
}: ChatInputProps) {
    const [input, setInput] = useState('');
    const [isFocused, setIsFocused] = useState(false);
    const [showReasoningMenu, setShowReasoningMenu] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const currentModel = MODELS.find(m => m.id === selectedModel);
    const supportsReasoning = currentModel?.supportsReasoning ?? false;

    const handleSubmit = (e?: React.FormEvent) => {
        e?.preventDefault();
        if (input.trim() && !isLoading) {
            onSend(input.trim());
            setInput('');
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSubmit();
        }
    };

    useEffect(() => {
        if (textareaRef.current) {
            textareaRef.current.style.height = 'auto';
            textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
        }
    }, [input]);

    // Reset reasoning to 'none' if the selected model doesn't support it
    useEffect(() => {
        if (!supportsReasoning && reasoningEffort !== 'none') {
            onReasoningChange('none');
        }
    }, [selectedModel, supportsReasoning, reasoningEffort, onReasoningChange]);

    return (
        <div className="relative w-full shrink-0">
            {/* Gradient Fade Mask */}
            <div className="absolute bottom-full left-0 right-0 h-10 bg-gradient-to-t from-background to-transparent pointer-events-none" />

            <div className="p-4 bg-background/80 backdrop-blur-xl border-t border-border">
                <div className="max-w-3xl mx-auto flex flex-col gap-3">
                    <div className="flex items-center justify-between px-1 gap-2">
                        <div className="flex items-center gap-2">
                            <ModelSelector selectedModel={selectedModel} onSelect={onModelChange} />

                            {/* Reasoning Toggle */}
                            {supportsReasoning && (
                                <div className="relative">
                                    <button
                                        onClick={() => setShowReasoningMenu(!showReasoningMenu)}
                                        className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-all duration-200
                                            ${reasoningEffort !== 'none'
                                                ? 'bg-purple-500/10 text-purple-400 border-purple-500/20 hover:bg-purple-500/15'
                                                : 'bg-surface/50 text-muted border-border hover:bg-surface hover:text-foreground'
                                            }`}
                                    >
                                        <Brain className="w-3.5 h-3.5" />
                                        <span>{reasoningEffort !== 'none' ? EFFORT_LABELS[reasoningEffort] : 'Think'}</span>
                                        <ChevronDown className={`w-3 h-3 transition-transform ${showReasoningMenu ? 'rotate-180' : ''}`} />
                                    </button>

                                    {showReasoningMenu && (
                                        <>
                                            <div className="fixed inset-0 z-10" onClick={() => setShowReasoningMenu(false)} />
                                            <div className="absolute bottom-full mb-2 left-0 w-36 bg-background/95 backdrop-blur-xl border border-border rounded-lg shadow-xl z-20 overflow-hidden animate-scale-in origin-bottom-left">
                                                <div className="p-1">
                                                    {(['none', 'low', 'medium', 'high'] as ReasoningEffort[]).map((effort) => (
                                                        <button
                                                            key={effort}
                                                            onClick={() => {
                                                                onReasoningChange(effort);
                                                                setShowReasoningMenu(false);
                                                            }}
                                                            className={`w-full flex items-center justify-between px-3 py-2 text-xs rounded-md transition-colors
                                                                ${reasoningEffort === effort
                                                                    ? 'bg-purple-500/10 text-purple-400'
                                                                    : 'text-muted hover:bg-surface hover:text-foreground'
                                                                }`}
                                                        >
                                                            <span>{EFFORT_LABELS[effort]}</span>
                                                            {effort !== 'none' && (
                                                                <div className="flex gap-0.5">
                                                                    {[1, 2, 3].map((i) => (
                                                                        <div
                                                                            key={i}
                                                                            className={`w-1.5 h-1.5 rounded-full transition-colors
                                                                                ${(effort === 'low' && i <= 1) ||
                                                                                    (effort === 'medium' && i <= 2) ||
                                                                                    (effort === 'high' && i <= 3)
                                                                                    ? 'bg-purple-500'
                                                                                    : 'bg-muted'
                                                                                }`}
                                                                        />
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>
                            )}

                            {/* Web Search Toggle */}
                            <div className="relative group">
                                <button
                                    onClick={() => onWebSearchChange(!webSearchEnabled)}
                                    className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-all duration-200
                                        ${webSearchEnabled
                                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/15'
                                            : 'bg-surface/50 text-muted border-border hover:bg-surface hover:text-foreground'
                                        }`}
                                >
                                    <Globe className={`w-3.5 h-3.5 ${webSearchEnabled ? 'animate-pulse' : ''}`} />
                                    <span>Search</span>
                                </button>
                                {/* Tooltip */}
                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2 py-1 bg-surface/90 backdrop-blur-xl border border-border rounded text-[10px] text-muted whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                                    ~$0.001 per search (Tavily)
                                </div>
                            </div>
                        </div>
                        <span className="text-[10px] text-muted hidden sm:block">
                            Enter to send, Shift + Enter for new line
                        </span>
                    </div>

                    <form
                        onSubmit={handleSubmit}
                        className={`relative flex items-end gap-2 bg-surface/50 border rounded-2xl p-2 transition-all duration-300
                            ${isFocused ? 'border-blue-500/50 shadow-[0_0_20px_-5px_rgba(59,130,246,0.3)]' : 'border-border hover:border-foreground/10'}
                        `}
                    >
                        <textarea
                            ref={textareaRef}
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={handleKeyDown}
                            onFocus={() => setIsFocused(true)}
                            onBlur={() => setIsFocused(false)}
                            placeholder="Send a message..."
                            className="flex-1 bg-transparent border-none focus:ring-0 text-foreground placeholder-neutral-500 resize-none py-3 px-4 min-h-[52px] max-h-[200px] leading-relaxed"
                            rows={1}
                        />
                        <button
                            type={isLoading ? "button" : "submit"}
                            onClick={(e) => {
                                if (isLoading) {
                                    e.preventDefault();
                                    onStop?.();
                                }
                            }}
                            disabled={!input.trim() && !isLoading}
                            className={`p-3 rounded-xl transition-all duration-300 shrink-0 mb-0.5
                                ${(!input.trim() && !isLoading)
                                    ? 'bg-surface text-muted cursor-not-allowed'
                                    : isLoading
                                        ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20 shadow-lg shadow-red-900/10'
                                        : 'bg-blue-600 text-white hover:bg-blue-500 active:scale-95 shadow-lg shadow-blue-900/20'
                                }`}
                        >
                            {isLoading ? (
                                <div className="relative w-5 h-5 flex items-center justify-center group-hover:scale-110 transition-transform">
                                    <span className="absolute inset-0 border-2 border-current rounded-full opacity-20" />
                                    <span className="absolute inset-0 border-t-2 border-current rounded-full animate-spin" />
                                    <div className="w-2 h-2 bg-current rounded-sm transition-opacity opacity-0 group-hover:opacity-100 absolute" />
                                    <div className="w-2 h-2 bg-current rounded-sm opacity-100 group-hover:opacity-0 transition-opacity absolute" />
                                </div>
                            ) : (
                                <Send className={`w-5 h-5 ${input.trim() ? 'translate-x-0.5' : ''} transition-transform`} />
                            )}
                        </button>
                    </form>
                    <p className="text-[10px] text-center text-muted pt-1">
                        OpenRouter AI can make mistakes. Check important info.
                    </p>
                </div>
            </div>
        </div>
    );
}

