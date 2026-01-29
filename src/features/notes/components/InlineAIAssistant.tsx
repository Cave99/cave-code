'use client';

import { Editor } from '@tiptap/react';
import { useState, useEffect, useRef, useCallback } from 'react';
import { Sparkles, X, Loader2, Check, Replace, CornerDownLeft } from 'lucide-react';
import { createPortal } from 'react-dom';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Plugin, PluginKey } from '@tiptap/pm/state';

interface InlineAIAssistantProps {
    editor: Editor;
    isOpen: boolean;
    onClose: () => void;
    initialPosition?: { top: number; left: number } | null;
}

type AIState = 'idle' | 'streaming' | 'complete' | 'error';

export function InlineAIAssistant({ editor, isOpen, onClose, initialPosition }: InlineAIAssistantProps) {
    const [position, setPosition,] = useState<{ top: number; left: number } | null>(initialPosition || null);
    const [prompt, setPrompt] = useState('');
    const [streamedContent, setStreamedContent] = useState('');
    const [aiState, setAiState] = useState<AIState>('idle');
    const [error, setError] = useState<string | null>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const abortControllerRef = useRef<AbortController | null>(null);
    const selectionRef = useRef<{ from: number; to: number } | null>(null);
    const highlightPluginKeyRef = useRef<PluginKey | null>(null);

    // Calculate position based on editor selection
    const updatePosition = useCallback(() => {
        if (!editor || !isOpen) return;

        const { from, to, empty } = editor.state.selection;
        const view = editor.view;

        // Get coordinates - use selection if exists, otherwise use cursor position
        let coords;
        if (!empty && from !== to) {
            const start = view.coordsAtPos(from);
            const end = view.coordsAtPos(to);
            // Use the bottom (bottom of the lowest line) of the selection
            coords = {
                top: Math.max(start.bottom, end.bottom),
                left: (start.left + end.left) / 2,
            };
        } else {
            const single = view.coordsAtPos(from);
            coords = {
                top: single.bottom,
                left: single.left,
            };
        }

        // Position below the selection/cursor with padding
        setPosition({
            top: coords.top + 12,
            left: coords.left,
        });
    }, [editor, isOpen]);

    // Update position when opened or selection changes
    useEffect(() => {
        if (isOpen) {
            updatePosition();
        }
    }, [isOpen, updatePosition]);

    // Listen for selection updates while open
    useEffect(() => {
        if (!isOpen || !editor) return;

        editor.on('selectionUpdate', updatePosition);
        editor.on('update', updatePosition);

        return () => {
            editor.off('selectionUpdate', updatePosition);
            editor.off('update', updatePosition);
        };
    }, [isOpen, editor, updatePosition]);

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
                    handleInsert();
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
                // Don't close if clicking inside the editor
                const editorElement = editor?.view?.dom;
                if (editorElement && !editorElement.contains(e.target as Node)) {
                    handleClose();
                }
            }
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isOpen, editor]);

    // Remove highlight callback (defined early to avoid reference issues)
    const removeHighlight = useCallback(() => {
        if (!editor) return;

        // Unregister the highlight plugin using its key
        if (highlightPluginKeyRef.current) {
            editor.unregisterPlugin(highlightPluginKeyRef.current);
            highlightPluginKeyRef.current = null;
        }

        // Remove data attribute
        const dom = editor.view.dom;
        dom.removeAttribute('data-ai-active');
    }, [editor]);

    // Apply highlight using TipTap decoration plugin
    const applyHighlight = useCallback((from: number, to: number) => {
        if (!editor) return;

        // Remove any existing highlight first
        removeHighlight();

        // Create a plugin key for this highlight instance
        const highlightKey = new PluginKey('aiHighlight');
        highlightPluginKeyRef.current = highlightKey;

        // Create a decoration plugin that applies the highlight
        const highlightPlugin = new Plugin({
            key: highlightKey,
            state: {
                init() {
                    return DecorationSet.create(editor.state.doc, [
                        Decoration.inline(from, to, {
                            class: 'ai-highlight',
                        }),
                    ]);
                },
                apply(tr, set) {
                    // Adjust decorations when document changes
                    set = set.map(tr.mapping, tr.doc);
                    return set;
                },
            },
            props: {
                decorations(state) {
                    return this.getState(state);
                },
            },
        });

        // Register the plugin temporarily
        editor.registerPlugin(highlightPlugin);

        // Add data attribute for additional styling
        const dom = editor.view.dom;
        dom.setAttribute('data-ai-active', 'true');
    }, [editor, removeHighlight]);

    // Cleanup abort controller on unmount
    useEffect(() => {
        return () => {
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
            }
            // Clean up highlight on unmount
            removeHighlight();
        };
    }, [removeHighlight]);

    // Apply/remove highlight when AI assistant opens/closes
    useEffect(() => {
        if (!editor) return;

        if (isOpen) {
            // Save selection and apply highlight
            const { from, to, empty } = editor.state.selection;
            if (!empty && from !== to) {
                selectionRef.current = { from, to };
                applyHighlight(from, to);
            }
        } else {
            // Remove highlight when closing
            removeHighlight();
            selectionRef.current = null;
        }
    }, [isOpen, editor, applyHighlight, removeHighlight]);

    const handleSubmit = async () => {
        if (!prompt.trim() || !editor) return;

        setAiState('streaming');
        setStreamedContent('');
        setError(null);

        const noteContent = editor.getHTML();
        const { from, to, empty } = editor.state.selection;
        const selectedText = empty ? '' : editor.state.doc.textBetween(from, to);

        abortControllerRef.current = new AbortController();

        try {
            const response = await fetch('/api/notes/ai-assist', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    noteContent,
                    selectedText,
                    userPrompt: prompt,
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

    const handleInsert = () => {
        if (!editor || !streamedContent) return;

        // Insert after the current selection
        const { to } = editor.state.selection;
        editor.chain().focus().insertContentAt(to, streamedContent).run();

        handleClose();
    };

    const handleReplace = () => {
        if (!editor || !streamedContent) return;

        // Replace the selected text
        const { from, to } = editor.state.selection;
        if (from !== to) {
            editor.chain().focus().insertContentAt({ from, to }, streamedContent).run();
        } else {
            // If no selection, insert at cursor
            editor.chain().focus().insertContent(streamedContent).run();
        }

        handleClose();
    };

    const handleClose = () => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }
        // Remove highlight before closing
        removeHighlight();
        selectionRef.current = null;
        setPrompt('');
        setStreamedContent('');
        setAiState('idle');
        setError(null);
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

    if (!isOpen || !position) {
        return null;
    }

    // Inject highlight styles
    const highlightStyles = (
        <style>{`
            /* AI Selection Highlight Styles - Applied via Decoration */
            .ai-highlight {
                background: linear-gradient(135deg, rgba(168, 85, 247, 0.35) 0%, rgba(139, 92, 246, 0.35) 100%) !important;
                border-radius: 3px;
                transition: all 0.2s ease;
            }
            
            /* Also enhance the native selection while AI is active */
            .ProseMirror[data-ai-active="true"] ::selection {
                background: rgba(168, 85, 247, 0.5) !important;
            }
            
            .ProseMirror[data-ai-active="true"] ::-moz-selection {
                background: rgba(168, 85, 247, 0.5) !important;
            }

            /* Light theme adjustments */
            .light .ai-highlight {
                background: linear-gradient(135deg, rgba(168, 85, 247, 0.25) 0%, rgba(139, 92, 246, 0.25) 100%) !important;
            }
            
            .light .ProseMirror[data-ai-active="true"] ::selection {
                background: rgba(168, 85, 247, 0.4) !important;
            }
        `}</style>
    );

    const container = (
        <div
            ref={containerRef}
            className="fixed z-[100] w-[400px] glass-panel rounded-xl shadow-2xl border border-border animate-scale-in"
            style={{
                top: position.top,
                left: position.left,
                transform: 'translateX(-50%)',
            }}
        >
            {/* Header */}
            <div className="flex items-center justify-between px-3 py-2 border-b border-border/50">
                <div className="flex items-center gap-2 text-muted">
                    <Sparkles className="w-4 h-4 text-purple-400" />
                    <span className="text-xs font-medium">AI Assistant</span>
                </div>
                <button
                    onClick={handleClose}
                    className="p-1 hover:bg-surface-hover rounded-md transition-colors"
                >
                    <X className="w-3.5 h-3.5 text-muted" />
                </button>
            </div>

            {/* Content */}
            <div className="p-3">
                {aiState === 'idle' ? (
                    <textarea
                        ref={inputRef}
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        onKeyDown={handleInputKeyDown}
                        placeholder="Ask AI to write, edit, or expand..."
                        className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500/50 resize-none"
                        rows={2}
                    />
                ) : aiState === 'streaming' ? (
                    <div className="min-h-[60px] max-h-[200px] overflow-y-auto custom-scrollbar bg-surface/30 rounded-lg px-3 py-2">
                        <p className="text-sm text-foreground whitespace-pre-wrap">
                            {streamedContent || <Loader2 className="w-4 h-4 animate-spin text-purple-400" />}
                        </p>
                    </div>
                ) : aiState === 'complete' ? (
                    <div className="min-h-[60px] max-h-[200px] overflow-y-auto custom-scrollbar bg-surface/30 rounded-lg px-3 py-2">
                        <p className="text-sm text-foreground whitespace-pre-wrap">{streamedContent}</p>
                    </div>
                ) : (
                    <div className="min-h-[60px] flex items-center justify-center">
                        <p className="text-sm text-destructive">{error}</p>
                    </div>
                )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between px-3 py-2 border-t border-border/50 bg-surface/20 rounded-b-xl">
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
                        <>
                            <button
                                onClick={handleReplace}
                                className="px-2.5 py-1.5 bg-surface hover:bg-surface-hover text-foreground text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 border border-border"
                            >
                                <Replace className="w-3 h-3" />
                                Replace
                            </button>
                            <button
                                onClick={handleInsert}
                                className="px-2.5 py-1.5 bg-purple-500 hover:bg-purple-600 text-white text-xs font-medium rounded-md transition-colors flex items-center gap-1.5"
                            >
                                <CornerDownLeft className="w-3 h-3" />
                                Insert
                            </button>
                        </>
                    ) : null}
                </div>
            </div>
        </div>
    );

    return (
        <>
            {createPortal(highlightStyles, document.head)}
            {createPortal(container, document.body)}
        </>
    );
}
