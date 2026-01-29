import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Plus, MessageSquare, Trash2, Settings, ChevronRight, X, Home, FileText } from "lucide-react";
import { UserButton } from "@clerk/nextjs";
import { Id } from "@/convex/_generated/dataModel";
import Link from "next/link";

interface ChatSidebarProps {
    currentConversationId?: Id<"conversations">;
    onConversationSelect: (id: Id<"conversations"> | undefined) => void;
    onDeleteConversation: (id: Id<"conversations">) => void;
    onSettingsClick: () => void;
    isOpen?: boolean;
    onClose?: () => void;
}

export function ChatSidebar({ currentConversationId, onConversationSelect, onDeleteConversation, onSettingsClick, isOpen = true, onClose }: ChatSidebarProps) {
    const conversations = useQuery(api.conversations.list);

    // Group conversations by date
    const groupedConversations = conversations?.reduce((groups: Record<string, typeof conversations>, conv: typeof conversations[0]) => {
        const date = new Date(conv._creationTime);
        const now = new Date();
        const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));

        let label = 'Older';
        if (diffDays === 0 && date.getDate() === now.getDate()) label = 'Today';
        else if (diffDays === 1 || (diffDays === 0 && date.getDate() !== now.getDate())) label = 'Yesterday';
        else if (diffDays < 7) label = 'Previous 7 Days';

        if (!groups[label]) groups[label] = [];
        groups[label].push(conv);
        return groups;
    }, {} as Record<string, typeof conversations>);

    const groupOrder = ['Today', 'Yesterday', 'Previous 7 Days', 'Older'];

    return (
        <>
            {isOpen && (
                <div className="fixed md:relative inset-0 z-50 md:z-auto md:block">
                    <div className="absolute md:relative inset-0 bg-background/80 md:bg-transparent backdrop-blur-sm md:backdrop-blur-none" onClick={onClose} />
                    <div className="absolute md:relative left-0 top-0 bottom-0 w-[280px] h-full flex flex-col bg-background/50 border-r border-border backdrop-blur-xl transition-all duration-300 transform md:transform-none">
                        {onClose && (
                            <button
                                onClick={onClose}
                                className="md:hidden absolute top-4 right-4 p-2 hover:bg-surface-hover rounded-lg transition-colors z-10"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        )}
                        {/* Navigation */}
                        <div className="p-3 space-y-2">
                            <Link
                                href="/home"
                                className="group w-full flex items-center gap-3 px-4 py-3 bg-surface hover:bg-surface-hover border border-border rounded-xl text-foreground/80 font-medium transition-all duration-300"
                            >
                                <div className="w-8 h-8 rounded-lg bg-blue-600/10 flex items-center justify-center group-hover:bg-blue-600/20 transition-colors">
                                    <Home className="w-5 h-5 text-blue-500" />
                                </div>
                                <span>Back to Home</span>
                            </Link>

                            <button
                                onClick={() => onConversationSelect(undefined)}
                                className="group w-full flex items-center gap-3 px-4 py-3 bg-surface hover:bg-surface-hover border border-border rounded-xl text-foreground/80 font-medium transition-all duration-300 shadow-sm hover:shadow-md hover:border-foreground/10 active:scale-[0.98]"
                            >
                                <div className="w-8 h-8 rounded-lg bg-blue-600/10 flex items-center justify-center group-hover:bg-blue-600/20 transition-colors">
                                    <Plus className="w-5 h-5 text-blue-500 group-hover:rotate-90 transition-transform duration-500" />
                                </div>
                                <span>New Chat</span>
                            </button>

                            <Link
                                href="/notes"
                                className="group w-full flex items-center gap-3 px-4 py-3 bg-surface hover:bg-surface-hover border border-border rounded-xl text-foreground/80 font-medium transition-all duration-300"
                            >
                                <div className="w-8 h-8 rounded-lg bg-emerald-600/10 flex items-center justify-center group-hover:bg-emerald-600/20 transition-colors">
                                    <FileText className="w-5 h-5 text-emerald-500" />
                                </div>
                                <span>Notes</span>
                            </Link>
                        </div>

                        {/* Conversations List */}
                        <div className="flex-1 overflow-y-auto px-3 py-2 custom-scrollbar">
                            {conversations?.length === 0 ? (
                                <div className="flex flex-col items-center justify-center mt-20 text-center px-4 opacity-0 animate-fade-in fade-in-delay-longer">
                                    <div className="w-12 h-12 bg-surface/50 rounded-2xl flex items-center justify-center mb-3 border border-border">
                                        <MessageSquare className="w-5 h-5 text-muted/50" />
                                    </div>
                                    <p className="text-sm text-muted/50">No conversations yet.</p>
                                </div>
                            ) : (
                                <div className="space-y-6">
                                    {groupOrder.map((group) => {
                                        const groupConvs = groupedConversations?.[group];
                                        if (!groupConvs || groupConvs.length === 0) return null;

                                        return (
                                            <div key={group} className="animate-slide-up">
                                                <h3 className="text-[11px] font-semibold text-muted uppercase tracking-wider px-3 mb-2 opacity-70">
                                                    {group}
                                                </h3>
                                                <div className="space-y-0.5">
                                                    {groupConvs.map((conv: typeof groupConvs[0]) => (
                                                        <div
                                                            key={conv._id}
                                                            className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer transition-all duration-200
                                                                ${currentConversationId === conv._id
                                                                    ? 'bg-blue-500/10 text-blue-600 dark:bg-blue-900/40 dark:text-blue-100'
                                                                    : 'text-muted hover:bg-surface hover:text-foreground'
                                                                }`}
                                                            onClick={() => onConversationSelect(conv._id)}
                                                        >
                                                            {currentConversationId === conv._id && (
                                                                <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-blue-500 rounded-r-full shadow-[0_0_10px_rgba(59,130,246,0.5)]" />
                                                            )}

                                                            <span className="text-sm truncate flex-1 relative z-10 transition-transform group-hover:translate-x-1">
                                                                {conv.title}
                                                            </span>

                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    onDeleteConversation(conv._id);
                                                                }}
                                                                className="opacity-0 group-hover:opacity-100 p-1.5 hover:text-red-400 hover:bg-red-400/10 rounded-md transition-all"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Bottom Section: User & Settings */}
                        <div className="p-3 mt-auto border-t border-border bg-background/30">
                            <div className="flex items-center justify-between gap-2 px-1">
                                <div
                                    className="flex items-center gap-3 p-2 rounded-xl hover:bg-surface/50 transition-colors w-full cursor-pointer group"
                                    onClick={onSettingsClick}
                                >
                                    <UserButton
                                        appearance={{
                                            elements: {
                                                userButtonAvatarBox: "w-8 h-8 rounded-lg ring-2 ring-white/5",
                                                userButtonPopoverCard: "bg-surface border border-border",
                                                userButtonPopoverActionButtonText: "text-muted",
                                                userButtonPopoverFooter: "hidden"
                                            }
                                        }}
                                    />
                                    <div className="flex flex-col overflow-hidden">
                                        <span className="text-xs font-semibold text-muted dark:text-white group-hover:text-blue-400 transition-colors">Account</span>
                                        <span className="text-[10px] text-muted truncate">Manage profile</span>
                                    </div>
                                    <Settings className="w-4 h-4 text-muted ml-auto group-hover:rotate-90 transition-transform" />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
