'use client';

import { useState, useRef, useEffect } from 'react';
import { ChatSidebar } from '@/features/chat/components/ChatSidebar';
import { ChatInput } from '@/features/chat/components/ChatInput';
import { ChatMessage } from '@/features/chat/components/ChatMessage';
import { SettingsModal } from '@/features/settings/components/SettingsModal';
import { useChat } from '@/features/chat/hooks/useChat';
import { useSettings } from '@/features/settings/hooks/useSettings';
import { useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { Id } from '@/convex/_generated/dataModel';
import { Bot, MessageSquare, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

export default function ChatPage() {
    const [currentConversationId, setCurrentConversationId] = useState<Id<"conversations">>();
    const [webSearchEnabled, setWebSearchEnabled] = useState(false);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const { settings, updateSettings } = useSettings();
    const { messages, isLoading, sendMessage, stop, model, setModel, reasoningEffort, setReasoningEffort } = useChat(currentConversationId, webSearchEnabled);
    const removeConversation = useMutation(api.conversations.remove);

    // Apply default model from settings when starting a new conversation
    useEffect(() => {
        if (!currentConversationId && settings.defaultModel && model !== settings.defaultModel) {
            setModel(settings.defaultModel);
        }
    }, [currentConversationId, settings.defaultModel, model, setModel]);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleSend = async (content: string) => {
        const activeId = await sendMessage(content, currentConversationId);
        if (activeId && !currentConversationId) {
            setCurrentConversationId(activeId);
        }
    };

    const handleDelete = async (id: Id<"conversations">) => {
        await removeConversation({ conversationId: id });
        if (currentConversationId === id) {
            setCurrentConversationId(undefined);
        }
    };

    // Helper to format date for separators
    const formatDate = (timestamp: number) => {
        const date = new Date(timestamp);
        const now = new Date();
        const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));

        if (diffDays === 0 && date.getDate() === now.getDate()) return 'Today';
        if (diffDays === 1 || (diffDays === 0 && date.getDate() !== now.getDate())) return 'Yesterday';
        if (diffDays < 7) return date.toLocaleDateString('en-US', { weekday: 'long' });
        return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    };

    // Group messages by date
    let lastDate = '';

    return (
        <div className="flex h-screen bg-background text-foreground overflow-hidden font-sans">
            <ChatSidebar
                currentConversationId={currentConversationId}
                onConversationSelect={(id) => {
                    setCurrentConversationId(id);
                    setIsSidebarOpen(false);
                }}
                onDeleteConversation={handleDelete}
                onSettingsClick={() => setIsSettingsOpen(true)}
                isOpen={isSidebarOpen}
                onClose={() => setIsSidebarOpen(false)}
            />

            <SettingsModal
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                settings={settings}
                onUpdateSettings={updateSettings}
            />

            <main className="flex-1 flex flex-col relative w-full h-full transition-all duration-300">
                <button
                    onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                    className="md:hidden fixed top-4 left-4 z-40 p-2 bg-surface/80 backdrop-blur-xl border border-border rounded-lg hover:bg-surface-hover transition-colors"
                >
                    {isSidebarOpen ? <PanelLeftClose className="w-5 h-5" /> : <PanelLeftOpen className="w-5 h-5" />}
                </button>

                <div className="flex-1 overflow-y-auto custom-scrollbar">
                    {messages.length > 0 ? (
                        <div className="max-w-3xl mx-auto px-4 py-8 w-full flex flex-col">
                            {messages.map((message, i) => {
                                const messageDate = formatDate(message.createdAt || message._creationTime || Date.now());
                                const showDateSeparator = messageDate !== lastDate;
                                lastDate = messageDate;

                                return (
                                    <div key={message._id || i}>
                                        {showDateSeparator && (
                                            <div className="flex items-center justify-center my-8">
                                                <div className="bg-surface/60 backdrop-blur-sm px-3 py-1 rounded-full border border-border">
                                                    <span className="text-[11px] font-medium text-muted uppercase tracking-wider">
                                                        {messageDate}
                                                    </span>
                                                </div>
                                            </div>
                                        )}
                                        <ChatMessage
                                            role={message.role}
                                            content={message.content}
                                            reasoning={message.reasoning}
                                            toolCalls={message.toolCalls}
                                            createdAt={message.createdAt || message._creationTime || Date.now()}
                                            isStreaming={message._id === 'temp'}
                                        />
                                    </div>
                                );
                            })}
                            <div ref={messagesEndRef} className="h-4" />
                        </div>
                    ) : (
                        <div className="h-full flex flex-col items-center justify-center text-center px-4 animate-fade-in">
                            <div className="relative mb-6 md:mb-8 group">
                                <div className="absolute inset-0 bg-blue-500/20 blur-3xl rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-1000" />
                                <div className="w-16 h-16 md:w-20 md:h-20 bg-surface/50 backdrop-blur-xl border border-white/10 rounded-2xl md:rounded-3xl flex items-center justify-center shadow-xl relative z-10 mx-auto">
                                    <Bot className="w-8 h-8 md:w-10 md:h-10 text-blue-500 drop-shadow-md" />
                                </div>
                            </div>

                            <h1 className="text-2xl md:text-3xl lg:text-4xl font-bold bg-gradient-to-br from-white via-white to-white/50 bg-clip-text text-transparent mb-3 md:mb-4 tracking-tight">
                                Welcome to Cave Code
                            </h1>
                            <p className="text-sm md:text-base text-muted max-w-md leading-relaxed mb-8 md:mb-12">
                                Your advanced AI workspace. Select a model and start building something specific.
                            </p>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 w-full max-w-2xl px-4">
                                {[
                                    { text: "Explain Next.js Route Handlers", icon: "⚡" },
                                    { text: "Write a Tailwind glow effect", icon: "🎨" },
                                    { text: "OpenRouter API best practices", icon: "🔌" },
                                    { text: "Build a streaming text hook", icon: "🎣" }
                                ].map((hint) => (
                                    <button
                                        key={hint.text}
                                        onClick={() => handleSend(hint.text)}
                                        className="group p-4 md:p-5 bg-surface/30 hover:bg-surface/50 border border-border hover:border-blue-500/20 rounded-xl md:rounded-2xl text-left transition-all duration-300 hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0"
                                    >
                                        <div className="flex items-center gap-3 mb-2">
                                            <span className="text-xl">{hint.icon}</span>
                                        </div>
                                        <span className="text-sm text-muted font-medium group-hover:text-foreground transition-colors">
                                            {hint.text}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                <ChatInput
                    onSend={handleSend}
                    isLoading={isLoading}
                    selectedModel={model}
                    onModelChange={setModel}
                    reasoningEffort={reasoningEffort}
                    onReasoningChange={setReasoningEffort}
                    webSearchEnabled={webSearchEnabled}
                    onWebSearchChange={setWebSearchEnabled}
                    onStop={stop}
                />
            </main>
        </div>
    );
}
