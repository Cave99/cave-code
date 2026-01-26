'use client';

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { useState, useCallback, useEffect, useRef } from "react";
import { chatApi } from "@/shared/api";
import { ReasoningEffort } from "@/shared/lib/ai/types";

// Word-rate limiter for smooth streaming (max 80 words/second)
class WordRateLimiter {
    private queue: string[] = [];
    private isProcessing = false;
    private onWord: (word: string) => void;
    private msPerWord: number;
    private lastWordTime = 0;

    constructor(wordsPerSecond: number, onWord: (word: string) => void) {
        this.msPerWord = 1000 / wordsPerSecond;
        this.onWord = onWord;
    }

    add(text: string) {
        // Split by whitespace but keep the whitespace attached to words
        const words = text.split(/(\s+)/);
        this.queue.push(...words.filter(w => w.length > 0));
        this.process();
    }

    private async process() {
        if (this.isProcessing) return;
        this.isProcessing = true;

        while (this.queue.length > 0) {
            const word = this.queue.shift()!;
            const now = performance.now();
            const elapsed = now - this.lastWordTime;

            if (elapsed < this.msPerWord) {
                await new Promise(r => setTimeout(r, this.msPerWord - elapsed));
            }

            this.lastWordTime = performance.now();
            this.onWord(word);
        }

        this.isProcessing = false;
    }

    flush(): string {
        const remaining = this.queue.join('');
        this.queue = [];
        return remaining;
    }
}

export function useChat(conversationId?: Id<"conversations">, webSearchEnabled: boolean = false) {
    const [messages, setMessages] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [model, setModel] = useState('deepseek/deepseek-v3.2');
    const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('none');
    const abortControllerRef = useRef<AbortController | null>(null);

    const convexMessages = useQuery(api.messages.list, conversationId ? { conversationId } : "skip" as any);
    const sendMessageMutation = useMutation(api.messages.send);
    const createConversationMutation = useMutation(api.conversations.create);
    const updateConversationMutation = useMutation(api.conversations.update);

    // Sync with Convex messages - preserve optimistic messages during loading
    useEffect(() => {
        if (convexMessages) {
            // Merge: keep temp messages that aren't in Convex yet
            setMessages(prev => {
                const tempMessages = prev.filter(m =>
                    String(m._id).startsWith('temp') || String(m._id).startsWith('stopped-')
                );
                // If Convex has messages, use them but append any temp messages
                if (convexMessages.length > 0) {
                    // Check if we have a temp assistant message that should be kept
                    // Only keep it if we are still loading, to avoid it sticking around after save
                    const tempAssistant = tempMessages.find(m => m._id === 'temp');
                    if (tempAssistant && isLoading) {
                        return [...convexMessages, tempAssistant];
                    }
                    return convexMessages;
                }
                // If Convex is empty but we have temp messages, keep showing them
                if (tempMessages.length > 0 && isLoading) {
                    return tempMessages;
                }
                return convexMessages;
            });
        } else if (!conversationId) {
            // Only clear when explicitly no conversation selected
            setMessages([]);
        }
        // When conversationId exists but convexMessages is undefined (loading),
        // do nothing - keep showing current messages (including optimistic ones)
    }, [convexMessages, conversationId]);

    const sendMessage = useCallback(async (content: string, currentConvId?: Id<"conversations">) => {
        let activeId = currentConvId || conversationId;

        // Abort previous request if any
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }

        const controller = new AbortController();
        abortControllerRef.current = controller;

        setIsLoading(true);

        // Immediately show user message optimistically
        const optimisticUserMessage = {
            role: 'user' as const,
            content,
            _id: 'temp-user' as any,
            createdAt: Date.now(),
        };
        setMessages(prev => [...prev, optimisticUserMessage]);

        try {
            // 1. If no conversation, create one immediately with a placeholder title
            if (!activeId) {
                // Use a short fallback title first for instant feedback
                const fallbackTitle = content.slice(0, 30) + (content.length > 30 ? "..." : "");

                activeId = await createConversationMutation({
                    title: fallbackTitle,
                    model,
                });

                // Generate proper title in background (don't await)
                fetch('/api/generate-title', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ message: content }),
                }).then(async (response) => {
                    if (response.ok) {
                        const data = await response.json();
                        if (data.title && activeId) {
                            // Update conversation title in background
                            try {
                                await updateConversationMutation({
                                    conversationId: activeId,
                                    title: data.title,
                                });
                            } catch (e) {
                                console.warn('Title update failed:', e);
                            }
                        }
                    }
                }).catch(e => console.warn('Title generation failed:', e));
            }

            // 2. Save user message to Convex (in background, don't block)
            sendMessageMutation({
                conversationId: activeId,
                role: "user",
                content,
            }).catch(e => console.error('Failed to save user message:', e));

            // 3. Start streaming in background
            (async () => {
                let fullContent = "";
                let fullReasoning = "";
                let toolCalls: any[] = [];
                try {
                    const stream = await chatApi({
                        messages: [...messages, { role: 'user', content }],
                        model,
                        reasoning: { effort: reasoningEffort },
                        webSearchEnabled,
                    }, controller.signal);

                    const reader = stream.getReader();

                    if (reader) {
                        // Add a placeholder message for the assistant
                        setMessages(prev => [...prev, { role: 'assistant', content: '', reasoning: '', _id: 'temp' as any }]);

                        let displayedContent = "";
                        let displayedReasoning = "";

                        const updateMessage = () => {
                            setMessages(prev => {
                                const last = prev[prev.length - 1];
                                if (last && last._id === 'temp') {
                                    return [...prev.slice(0, -1), {
                                        role: 'assistant',
                                        content: displayedContent,
                                        reasoning: displayedReasoning,
                                        toolCalls: [...toolCalls],
                                        _id: 'temp' as any
                                    }];
                                }
                                return prev;
                            });
                        };

                        // Rate limiters for smooth streaming (80 words/second)
                        const contentLimiter = new WordRateLimiter(80, (word) => {
                            displayedContent += word;
                            updateMessage();
                        });

                        const reasoningLimiter = new WordRateLimiter(80, (word) => {
                            displayedReasoning += word;
                            updateMessage();
                        });

                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) break;

                            const chunk = value as any;

                            if (chunk.type === 'content') {
                                fullContent += chunk.value;
                                contentLimiter.add(chunk.value);
                            } else if (chunk.type === 'reasoning') {
                                fullReasoning += chunk.value;
                                reasoningLimiter.add(chunk.value);
                            } else if (chunk.type === 'tool_executing') {
                                // Add to toolCalls list
                                toolCalls.push({
                                    id: chunk.callId,
                                    name: chunk.name,
                                    args: chunk.arguments,
                                    status: 'searching'
                                });
                                updateMessage();
                            } else if (chunk.type === 'tool_result') {
                                // Update existing tool call with result
                                const index = toolCalls.findIndex(tc => tc.id === chunk.callId);
                                if (index !== -1) {
                                    toolCalls[index].status = 'complete';
                                    toolCalls[index].result = chunk.result;
                                }
                                updateMessage();
                            }
                        }

                        // Wait a bit for rate limiters to finish, then flush any remaining
                        await new Promise(r => setTimeout(r, 100));

                        // Ensure final content is complete
                        displayedContent = fullContent;
                        displayedReasoning = fullReasoning;

                        setMessages(prev => {
                            const last = prev[prev.length - 1];
                            if (last && last._id === 'temp') {
                                return [...prev.slice(0, -1), {
                                    role: 'assistant',
                                    content: fullContent,
                                    reasoning: fullReasoning,
                                    toolCalls: [...toolCalls],
                                    _id: 'temp' as any
                                }];
                            }
                            return prev;
                        });

                        // 4. Save final assistant message to Convex
                        await sendMessageMutation({
                            conversationId: activeId!,
                            role: "assistant",
                            content: fullContent,
                            reasoning: fullReasoning,
                            toolCalls: toolCalls.map(tc => ({
                                id: tc.id,
                                name: tc.name,
                                args: tc.args,
                                result: tc.result
                            })),
                        });
                    }
                } catch (error: any) {
                    if (error.name === 'AbortError') {
                        console.log('Request aborted, saving partial content');
                        // Save partial assistant message to Convex
                        if (fullContent || fullReasoning) {
                            await sendMessageMutation({
                                conversationId: activeId!,
                                role: "assistant",
                                content: fullContent,
                                reasoning: fullReasoning,
                                toolCalls: toolCalls.map(tc => ({
                                    id: tc.id,
                                    name: tc.name,
                                    args: tc.args,
                                    result: tc.result
                                })),
                            }).catch(e => console.error('Failed to save partial message:', e));
                        }
                        return;
                    }
                    console.error("Error sending message:", error);
                } finally {
                    if (abortControllerRef.current === controller) {
                        setIsLoading(false);
                        abortControllerRef.current = null;
                    }
                }
            })();

            return activeId;
        } catch (error: any) {
            console.error("Error starting message:", error);
            setIsLoading(false);
            abortControllerRef.current = null;
            throw error;
        }
    }, [conversationId, messages, model, reasoningEffort, createConversationMutation, sendMessageMutation, updateConversationMutation]);

    const stop = useCallback(() => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
            setIsLoading(false);

            // Finalize any temp message to prevent duplicate keys
            setMessages(prev => prev.map(msg => {
                if (msg._id === 'temp') {
                    return {
                        ...msg,
                        _id: `stopped-${Date.now()}` as any
                    };
                }
                return msg;
            }));
        }
    }, []);

    return {
        messages,
        isLoading,
        sendMessage,
        stop,
        model,
        setModel,
        reasoningEffort,
        setReasoningEffort,
    };
}
