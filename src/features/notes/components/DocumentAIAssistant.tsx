'use client';

import { Editor } from '@tiptap/react';
import { useState, useEffect, useRef, useCallback } from 'react';
import { Sparkles, X, Loader2, Check, Copy, CornerDownLeft, AlignVerticalSpaceAround, Compass, FileText, Lightbulb, Tags, Plus } from 'lucide-react';


interface DocumentAIAssistantProps {
    editor: Editor;
    isOpen: boolean;
    onClose: () => void;
    existingTags: string[];
    onApplyTags: (tags: string[]) => void;
}

type AIState = 'idle' | 'streaming' | 'complete' | 'error';

type QuickAction = {
    id: string;
    label: string;
    icon: React.ReactNode;
    prompt: string;
};

const QUICK_ACTIONS: QuickAction[] = [
    {
        id: 'explore',
        label: 'Explore',
        icon: <Compass className="w-3.5 h-3.5" />,
        prompt: 'Based on this note, what are some interesting topics, concepts, or areas within this field that would be valuable to explore next? Suggest specific things to research, learn about, or dive deeper into.',
    },
    {
        id: 'summarise',
        label: 'Summarise',
        icon: <FileText className="w-3.5 h-3.5" />,
        prompt: 'Provide a clear and concise summary of this note. Capture the main points, key takeaways, and essential information.',
    },
    {
        id: 'related',
        label: 'Related Ideas',
        icon: <Lightbulb className="w-3.5 h-3.5" />,
        prompt: 'What related ideas, concepts, resources (books, articles, videos, courses), or connections would complement this note? Suggest practical next steps or resources to explore.',
    },
    {
        id: 'autotag',
        label: 'Auto-tag',
        icon: <Tags className="w-3.5 h-3.5" />,
        prompt: 'Analyze this note and generate 1-10 relevant tags that describe its content. Return ONLY a comma-separated list of tags (no explanations, no numbering, no markdown). Tags should be lowercase, concise, and descriptive.',
    },
];

export function DocumentAIAssistant({ editor, isOpen, onClose, existingTags, onApplyTags }: DocumentAIAssistantProps) {
    const [prompt, setPrompt] = useState('');
    const [streamedContent, setStreamedContent] = useState('');
    const [aiState, setAiState] = useState<AIState>('idle');
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [activeQuickAction, setActiveQuickAction] = useState<string | null>(null);
    const [generatedTags, setGeneratedTags] = useState<string[]>([]);
    const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const abortControllerRef = useRef<AbortController | null>(null);

    // Focus input when opened
    useEffect(() => {
        if (isOpen && inputRef.current) {
            inputRef.current.focus();
        }
    }, [isOpen]);

    // Handle keyboard shortcuts
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (!isOpen) return;

            if (e.key === 'Escape') {
                e.preventDefault();
                handleClose();
            }

            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                if (aiState === 'idle') {
                    handleSubmit();
                } else if (aiState === 'complete') {
                    handleAppend();
                }
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, aiState, prompt, streamedContent]);

    // Close when clicking outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                handleClose();
            }
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isOpen]);

    // Cleanup abort controller on unmount
    useEffect(() => {
        return () => {
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
            }
        };
    }, []);

    const handleSubmit = async () => {
        // Delegate to handleSubmitWithPrompt with the current prompt
        await handleSubmitWithPrompt(prompt, false);
    };

    const handleCopy = async () => {
        if (!streamedContent) return;
        
        try {
            await navigator.clipboard.writeText(streamedContent);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch (err) {
            console.error('Failed to copy:', err);
        }
    };

    const handleAppend = () => {
        if (!editor || !streamedContent) return;

        // Append at the end of the document
        const endPos = editor.state.doc.content.size;
        editor.chain().focus().insertContentAt(endPos, '\n\n' + streamedContent).run();

        handleClose();
    };

    const parseTagsFromResponse = (response: string): string[] => {
        // Split by comma and clean up
        return response
            .split(/[,\n]/)
            .map(tag => tag.trim().toLowerCase())
            .filter(tag => tag.length > 0)
            .filter(tag => !tag.match(/^\d+\./)) // Remove numbered prefixes like "1. tag"
            .map(tag => tag.replace(/^[-•*]\s*/, '')) // Remove bullet points
            .filter((tag, index, arr) => arr.indexOf(tag) === index) // Remove duplicates
            .slice(0, 10); // Max 10 tags
    };

    const handleQuickAction = (action: QuickAction) => {
        setActiveQuickAction(action.id);
        setPrompt(action.label);
        setGeneratedTags([]);
        setSelectedTags(new Set());
        // Auto-submit the quick action
        handleSubmitWithPrompt(action.prompt, action.id === 'autotag');
    };

    const toggleTag = (tag: string) => {
        const newSelected = new Set(selectedTags);
        if (newSelected.has(tag)) {
            newSelected.delete(tag);
        } else {
            newSelected.add(tag);
        }
        setSelectedTags(newSelected);
    };

    const handleApplyTags = () => {
        const tagsToApply = Array.from(selectedTags);
        if (tagsToApply.length > 0) {
            onApplyTags(tagsToApply);
            handleClose();
        }
    };

    const handleSubmitWithPrompt = async (userPrompt: string, isTagging = false) => {
        if (!userPrompt.trim() || !editor) return;

        setAiState('streaming');
        setStreamedContent('');
        setError(null);
        setCopied(false);
        setGeneratedTags([]);
        setSelectedTags(new Set());

        const noteContent = editor.getHTML();
        const noteText = editor.state.doc.textContent;

        abortControllerRef.current = new AbortController();

        try {
            const response = await fetch('/api/notes/ai-assist', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    noteContent,
                    selectedText: noteText,
                    userPrompt,
                }),
                signal: abortControllerRef.current.signal,
            });

            if (!response.ok) {
                throw new Error(`API error: ${response.statusText}`);
            }

            const reader = response.body?.getReader();
            if (!reader) {
                throw new Error('No response body');
            }

            const decoder = new TextDecoder();
            let buffer = '';
            let fullContent = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed.startsWith('data: ')) continue;

                    const data = trimmed.slice(6);
                    if (data === '[DONE]') continue;

                    try {
                        const event = JSON.parse(data);
                        if (event.type === 'content' && event.value) {
                            fullContent += event.value;
                            setStreamedContent(fullContent);
                        }
                    } catch (e) {
                        // Ignore parse errors
                    }
                }
            }

            setAiState('complete');
        } catch (err: any) {
            if (err.name !== 'AbortError') {
                setError(err.message || 'Failed to get AI response');
                setAiState('error');
            }
        }
    };

    const handleClose = () => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }
        setPrompt('');
        setStreamedContent('');
        setAiState('idle');
        setError(null);
        setCopied(false);
        setActiveQuickAction(null);
        setGeneratedTags([]);
        setSelectedTags(new Set());
        onClose();
    };

    const handleInputKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (aiState === 'idle' && prompt.trim()) {
                handleSubmit();
            }
        }
    };

    if (!isOpen) {
        return null;
    }

    const container = (
        <div
            ref={containerRef}
            className="w-full glass-panel rounded-xl shadow-2xl border border-border animate-scale-in"
        >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border/50">
                <div className="flex items-center gap-2 text-muted">
                    <AlignVerticalSpaceAround className="w-4 h-4 text-purple-400" />
                    <span className="text-xs font-medium">Document AI</span>
                    <span className="text-[10px] text-muted/60 ml-2">Works with entire note</span>
                </div>
                <button
                    onClick={handleClose}
                    className="p-1 hover:bg-surface-hover rounded-md transition-colors"
                >
                    <X className="w-3.5 h-3.5 text-muted" />
                </button>
            </div>

            {/* Quick Actions - Only show in idle state */}
            {aiState === 'idle' && (
                <div className="px-4 pt-3 pb-2">
                    <div className="flex items-center gap-2">
                        {QUICK_ACTIONS.map((action) => (
                            <button
                                key={action.id}
                                onClick={() => handleQuickAction(action)}
                                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors border ${
                                    activeQuickAction === action.id
                                        ? 'bg-purple-500/20 text-purple-400 border-purple-500/30'
                                        : 'bg-surface/50 text-muted hover:text-foreground hover:bg-surface border-border'
                                }`}
                            >
                                {action.icon}
                                {action.label}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Content */}
            <div className="p-4 pt-2">
                {aiState === 'idle' ? (
                    <textarea
                        ref={inputRef}
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        onKeyDown={handleInputKeyDown}
                        placeholder="Ask AI about your entire note, or choose a quick action above..."
                        className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500/50 resize-none"
                        rows={2}
                    />
                ) : aiState === 'streaming' ? (
                    <div className="min-h-[100px] max-h-[300px] overflow-y-auto custom-scrollbar bg-surface/30 rounded-lg px-3 py-2">
                        <p className="text-sm text-foreground whitespace-pre-wrap">
                            {streamedContent || <Loader2 className="w-4 h-4 animate-spin text-purple-400" />}
                        </p>
                    </div>
                ) : aiState === 'complete' ? (
                    activeQuickAction === 'autotag' && generatedTags.length > 0 ? (
                        // Tag selection UI
                        <div className="min-h-[100px] max-h-[300px] overflow-y-auto custom-scrollbar">
                            <p className="text-xs text-muted mb-3">Select tags to add to this note:</p>
                            <div className="flex flex-wrap gap-2">
                                {generatedTags.map((tag) => (
                                    <button
                                        key={tag}
                                        onClick={() => toggleTag(tag)}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors border ${
                                            selectedTags.has(tag)
                                                ? 'bg-purple-500/20 text-purple-400 border-purple-500/40'
                                                : 'bg-surface text-muted border-border hover:text-foreground'
                                        }`}
                                    >
                                        {selectedTags.has(tag) ? (
                                            <Check className="w-3 h-3" />
                                        ) : (
                                            <Plus className="w-3 h-3" />
                                        )}
                                        {tag}
                                    </button>
                                ))}
                            </div>
                            {existingTags.length > 0 && (
                                <p className="text-[10px] text-muted/60 mt-3">
                                    Existing tags: {existingTags.join(', ')}
                                </p>
                            )}
                        </div>
                    ) : (
                        <div className="min-h-[100px] max-h-[300px] overflow-y-auto custom-scrollbar bg-surface/30 rounded-lg px-3 py-2">
                            <p className="text-sm text-foreground whitespace-pre-wrap">{streamedContent}</p>
                        </div>
                    )
                ) : (
                    <div className="min-h-[100px] flex items-center justify-center">
                        <p className="text-sm text-destructive">{error}</p>
                    </div>
                )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between px-4 py-3 border-t border-border/50 bg-surface/20 rounded-b-xl">
                <div className="text-[10px] text-muted">
                    {aiState === 'idle' && (
                        <span>Press <kbd className="px-1 py-0.5 bg-surface rounded text-[9px]">Enter</kbd> to send</span>
                    )}
                    {aiState === 'streaming' && (
                        <span className="flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Generating...
                        </span>
                    )}
                    {aiState === 'complete' && (
                        <span className="flex items-center gap-1 text-green-400">
                            <Check className="w-3 h-3" />
                            Complete
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-2">
                    {aiState === 'idle' ? (
                        <button
                            onClick={handleSubmit}
                            disabled={!prompt.trim()}
                            className="px-3 py-1.5 bg-purple-500 hover:bg-purple-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium rounded-md transition-colors flex items-center gap-1.5"
                        >
                            <Sparkles className="w-3 h-3" />
                            Generate
                        </button>
                    ) : aiState === 'complete' ? (
                        activeQuickAction === 'autotag' && generatedTags.length > 0 ? (
                            // Tag mode buttons
                            <>
                                <button
                                    onClick={handleClose}
                                    className="px-2.5 py-1.5 bg-surface hover:bg-surface-hover text-muted text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 border border-border"
                                >
                                    <X className="w-3 h-3" />
                                    Cancel
                                </button>
                                <button
                                    onClick={handleApplyTags}
                                    disabled={selectedTags.size === 0}
                                    className="px-2.5 py-1.5 bg-purple-500 hover:bg-purple-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium rounded-md transition-colors flex items-center gap-1.5"
                                >
                                    <Tags className="w-3 h-3" />
                                    Apply {selectedTags.size > 0 && `(${selectedTags.size})`}
                                </button>
                            </>
                        ) : (
                            // Normal mode buttons
                            <>
                                <button
                                    onClick={handleCopy}
                                    className="px-2.5 py-1.5 bg-surface hover:bg-surface-hover text-foreground text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 border border-border"
                                >
                                    {copied ? <Check className="w-3 h-3 text-green-400" /> : <Copy className="w-3 h-3" />}
                                    {copied ? 'Copied' : 'Copy'}
                                </button>
                                <button
                                    onClick={handleAppend}
                                    className="px-2.5 py-1.5 bg-purple-500 hover:bg-purple-600 text-white text-xs font-medium rounded-md transition-colors flex items-center gap-1.5"
                                >
                                    <CornerDownLeft className="w-3 h-3" />
                                    Append
                                </button>
                            </>
                        )
                    ) : null}
                </div>
            </div>
        </div>
    );

    return container;
}
