"use client";

import { api } from "@/convex/_generated/api";
import { Plus, FileText, Trash2, Settings, X, Home, BookOpen, Search, Tag, Archive, MoreVertical, Edit2, Check, ChevronDown, ChevronRight, Filter } from "lucide-react";
import { UserButton } from "@clerk/nextjs";
import { Id } from "@/convex/_generated/dataModel";
import Link from "next/link";
import { useState, useRef, useEffect } from "react";
import { useMutation, useQuery } from "convex/react";

interface NotesSidebarProps {
    currentNoteId?: Id<"notes">;
    currentNotebookId?: Id<"notebooks">;
    currentTag?: string;
    showExplorer?: boolean;
    onNoteSelect: (id: Id<"notes"> | undefined) => void;
    onNotebookSelect: (id: Id<"notebooks"> | undefined) => void;
    onTagSelect: (tag: string | undefined) => void;
    onShowExplorer?: () => void;
    onDeleteNote: (id: Id<"notes">) => void;
    onSettingsClick: () => void;
    onCreateNote: () => void;
    onCreateNotebook: () => void;
    searchQuery: string;
    onSearchChange: (query: string) => void;
    isOpen?: boolean;
    onClose?: () => void;
}

const NOTEBOOK_COLORS = [
    "#3b82f6", // blue
    "#10b981", // green
    "#f59e0b", // amber
    "#ef4444", // red
    "#8b5cf6", // violet
    "#ec4899", // pink
    "#06b6d4", // cyan
    "#84cc16", // lime
];

export function NotesSidebar({
    currentNoteId,
    currentNotebookId,
    currentTag,
    showExplorer,
    onNoteSelect,
    onNotebookSelect,
    onTagSelect,
    onShowExplorer,
    onDeleteNote,
    onSettingsClick,
    onCreateNote,
    onCreateNotebook,
    searchQuery,
    onSearchChange,
    isOpen = true,
    onClose,
}: NotesSidebarProps) {
    const notes = useQuery(api.notes.listNotes, {});
    const notebooks = useQuery(api.notes.listNotebooks);
    const allTags = useQuery(api.notes.getAllTags);

    const updateNotebook = useMutation(api.notes.updateNotebook);
    const deleteNotebook = useMutation(api.notes.deleteNotebook);

    const [editingNotebook, setEditingNotebook] = useState<Id<"notebooks"> | null>(null);
    const [editNotebookName, setEditNotebookName] = useState("");
    const [showArchived, setShowArchived] = useState(false);
    const [showTagsSection, setShowTagsSection] = useState(true);
    const [showNotebooksSection, setShowNotebooksSection] = useState(true);
    const [notebookMenuOpen, setNotebookMenuOpen] = useState<Id<"notebooks"> | null>(null);
    const [showColorPicker, setShowColorPicker] = useState<Id<"notebooks"> | null>(null);
    const editInputRef = useRef<HTMLInputElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    // Focus input when editing starts
    useEffect(() => {
        if (editingNotebook && editInputRef.current) {
            editInputRef.current.focus();
            editInputRef.current.select();
        }
    }, [editingNotebook]);

    // Close menu when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                setNotebookMenuOpen(null);
                setShowColorPicker(null);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // Filter notes by search, notebook, tag, and archive status
    const filteredNotes = notes?.filter((note: { _id: Id<"notes">; title: string; content: string; tags?: string[]; isArchived?: boolean; notebookId?: Id<"notebooks">; updatedAt: number }) => {
        // Archive filter
        if (showArchived && !note.isArchived) return false;
        if (!showArchived && note.isArchived) return false;

        // Search filter
        if (searchQuery) {
            const query = searchQuery.toLowerCase();
            const matchesSearch = (
                note.title.toLowerCase().includes(query) ||
                note.content.toLowerCase().includes(query) ||
                note.tags?.some(tag => tag.toLowerCase().includes(query))
            );
            if (!matchesSearch) return false;
        }

        // Notebook filter
        if (currentNotebookId) {
            if (note.notebookId !== currentNotebookId) return false;
        }

        // Tag filter
        if (currentTag) {
            if (!note.tags?.includes(currentTag)) return false;
        }

        return true;
    });

    // Group notes by date
    const groupedNotes = filteredNotes?.reduce((groups: Record<string, typeof filteredNotes>, note: typeof filteredNotes[0]) => {
        const date = new Date(note.updatedAt);
        const now = new Date();
        const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));

        let label = 'Older';
        if (diffDays === 0 && date.getDate() === now.getDate()) label = 'Today';
        else if (diffDays === 1 || (diffDays === 0 && date.getDate() !== now.getDate())) label = 'Yesterday';
        else if (diffDays < 7) label = 'Previous 7 Days';

        if (!groups[label]) groups[label] = [];
        groups[label].push(note);
        return groups;
    }, {} as Record<string, typeof filteredNotes>);

    const groupOrder = ['Today', 'Yesterday', 'Previous 7 Days', 'Older'];

    const handleStartEdit = (notebook: { _id: Id<"notebooks">; name: string }) => {
        setEditingNotebook(notebook._id);
        setEditNotebookName(notebook.name);
        setNotebookMenuOpen(null);
    };

    const handleSaveEdit = async (notebookId: Id<"notebooks">) => {
        if (editNotebookName.trim()) {
            await updateNotebook({ notebookId, name: editNotebookName.trim() });
        }
        setEditingNotebook(null);
        setEditNotebookName("");
    };

    const handleDeleteNotebook = async (notebookId: Id<"notebooks">) => {
        if (confirm("Are you sure you want to delete this notebook? Notes will be moved to uncategorized.")) {
            await deleteNotebook({ notebookId });
            if (currentNotebookId === notebookId) {
                onNotebookSelect(undefined);
            }
        }
        setNotebookMenuOpen(null);
    };

    const handleColorChange = async (notebookId: Id<"notebooks">, color: string) => {
        await updateNotebook({ notebookId, color });
        setShowColorPicker(null);
        setNotebookMenuOpen(null);
    };

    const activeFilterCount = (currentNotebookId ? 1 : 0) + (currentTag ? 1 : 0) + (searchQuery ? 1 : 0);

    return (
        <>
            {isOpen && (
                <div className="fixed md:relative inset-0 z-50 md:z-auto md:block">
                    <div className="absolute md:relative inset-0 bg-background/80 md:bg-transparent backdrop-blur-sm md:backdrop-blur-none" onClick={onClose} />
                    <div className="absolute md:relative left-0 top-0 bottom-0 w-[320px] h-full flex flex-col bg-background/50 border-r border-border backdrop-blur-xl transition-all duration-300 transform md:transform-none">
                        {onClose && (
                            <button
                                onClick={onClose}
                                className="md:hidden absolute top-4 right-4 p-2 hover:bg-surface-hover rounded-lg transition-colors z-10"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        )}

                        {/* Header */}
                        <div className="p-4 border-b border-border">
                            <Link
                                href="/home"
                                className="group flex items-center gap-3 px-3 py-2 bg-surface hover:bg-surface-hover border border-border rounded-xl text-foreground/80 font-medium transition-all duration-300 mb-3"
                            >
                                <div className="w-8 h-8 rounded-lg bg-blue-600/10 flex items-center justify-center group-hover:bg-blue-600/20 transition-colors">
                                    <Home className="w-4 h-4 text-blue-500" />
                                </div>
                                <span className="text-sm">Back to Home</span>
                            </Link>

                            <button
                                onClick={onCreateNote}
                                className="group w-full flex items-center gap-3 px-3 py-2.5 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 rounded-xl text-blue-600 font-medium transition-all duration-300"
                            >
                                <div className="w-8 h-8 rounded-lg bg-blue-500/20 flex items-center justify-center">
                                    <Plus className="w-4 h-4 text-blue-500" />
                                </div>
                                <span className="text-sm">New Note</span>
                            </button>
                        </div>

                        {/* Search */}
                        <div className="px-4 py-3">
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                                <input
                                    type="text"
                                    placeholder="Search notes..."
                                    value={searchQuery}
                                    onChange={(e) => onSearchChange(e.target.value)}
                                    className="w-full pl-10 pr-4 py-2 bg-surface/50 border border-border rounded-xl text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500/50 transition-all"
                                />
                                {searchQuery && (
                                    <button
                                        onClick={() => onSearchChange("")}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 hover:bg-surface-hover rounded transition-colors"
                                    >
                                        <X className="w-3 h-3 text-muted" />
                                    </button>
                                )}
                            </div>

                            {/* Active Filters */}
                            {activeFilterCount > 0 && (
                                <div className="flex items-center gap-2 mt-2 flex-wrap">
                                    {currentNotebookId && (
                                        <span className="inline-flex items-center gap-1 px-2 py-1 bg-blue-500/10 text-blue-600 text-xs rounded-lg">
                                            <BookOpen className="w-3 h-3" />
                                            {notebooks?.find((n: { _id: Id<"notebooks">; name: string }) => n._id === currentNotebookId)?.name || 'Notebook'}
                                            <button
                                                onClick={() => onNotebookSelect(undefined)}
                                                className="hover:text-blue-800"
                                            >
                                                <X className="w-3 h-3" />
                                            </button>
                                        </span>
                                    )}
                                    {currentTag && (
                                        <span className="inline-flex items-center gap-1 px-2 py-1 bg-purple-500/10 text-purple-600 text-xs rounded-lg">
                                            <Tag className="w-3 h-3" />
                                            {currentTag}
                                            <button
                                                onClick={() => onTagSelect(undefined)}
                                                className="hover:text-purple-800"
                                            >
                                                <X className="w-3 h-3" />
                                            </button>
                                        </span>
                                    )}
                                    <button
                                        onClick={() => {
                                            onNotebookSelect(undefined);
                                            onTagSelect(undefined);
                                            onSearchChange("");
                                        }}
                                        className="text-xs text-muted hover:text-foreground transition-colors"
                                    >
                                        Clear all
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Notebooks Section */}
                        <div className="px-4 pb-2">
                            <div
                                className="flex items-center justify-between w-full mb-2 group cursor-pointer"
                                onClick={() => setShowNotebooksSection(!showNotebooksSection)}
                            >
                                <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">Notebooks</span>
                                <div className="flex items-center gap-1">
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onCreateNotebook();
                                        }}
                                        className="p-1 hover:bg-surface-hover rounded-md transition-colors opacity-0 group-hover:opacity-100"
                                    >
                                        <Plus className="w-3.5 h-3.5 text-muted" />
                                    </button>
                                    {showNotebooksSection ? (
                                        <ChevronDown className="w-3.5 h-3.5 text-muted" />
                                    ) : (
                                        <ChevronRight className="w-3.5 h-3.5 text-muted" />
                                    )}
                                </div>
                            </div>

                            {showNotebooksSection && (
                                <div className="space-y-0.5">
                                <button
                                    onClick={() => {
                                        onShowExplorer?.();
                                    }}
                                    className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all duration-200 ${showExplorer
                                            ? 'bg-blue-500/10 text-blue-600'
                                            : 'text-muted hover:bg-surface hover:text-foreground'
                                        }`}
                                >
                                    <FileText className="w-4 h-4" />
                                    <span>All Notes</span>
                                    <span className="ml-auto text-xs text-muted">{notes ? notes.length : 0}</span>
                                </button>

                                    {notebooks?.map((notebook: { _id: Id<"notebooks">; name: string; color?: string }) => (
                                        <div key={notebook._id} className="relative group">
                                            {editingNotebook === notebook._id ? (
                                                <div className="flex items-center gap-2 px-3 py-2">
                                                    <div
                                                        className="w-3 h-3 rounded-full flex-shrink-0"
                                                        style={{ backgroundColor: notebook.color || '#6b7280' }}
                                                    />
                                                    <input
                                                        ref={editInputRef}
                                                        type="text"
                                                        value={editNotebookName}
                                                        onChange={(e) => setEditNotebookName(e.target.value)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') {
                                                                handleSaveEdit(notebook._id);
                                                            } else if (e.key === 'Escape') {
                                                                setEditingNotebook(null);
                                                            }
                                                        }}
                                                        onBlur={() => handleSaveEdit(notebook._id)}
                                                        className="flex-1 bg-surface border border-border rounded px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                                    />
                                                </div>
                                            ) : (
                                                <div
                                                    onClick={() => {
                                                        onNotebookSelect(notebook._id);
                                                        onTagSelect(undefined);
                                                    }}
                                                    className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all duration-200 cursor-pointer ${currentNotebookId === notebook._id && !currentTag && !showExplorer
                                                            ? 'bg-blue-500/10 text-blue-600'
                                                            : 'text-muted hover:bg-surface hover:text-foreground'
                                                        }`}
                                                >
                                                    <div
                                                        className="w-3 h-3 rounded-full flex-shrink-0"
                                                        style={{ backgroundColor: notebook.color || '#6b7280' }}
                                                    />
                                                    <span className="truncate flex-1 text-left">{notebook.name}</span>

                                                    {/* Notebook Menu */}
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setNotebookMenuOpen(notebookMenuOpen === notebook._id ? null : notebook._id);
                                                        }}
                                                        className="opacity-0 group-hover:opacity-100 p-1 hover:bg-surface-hover rounded transition-all"
                                                    >
                                                        <MoreVertical className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            )}

                                            {/* Dropdown Menu */}
                                            {notebookMenuOpen === notebook._id && (
                                                <div
                                                    ref={menuRef}
                                                    className="absolute right-0 top-full mt-1 w-40 bg-surface border border-border rounded-lg shadow-lg z-50 py-1"
                                                >
                                                    <button
                                                        onClick={() => handleStartEdit(notebook)}
                                                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-muted hover:bg-surface-hover hover:text-foreground transition-colors"
                                                    >
                                                        <Edit2 className="w-3.5 h-3.5" />
                                                        Rename
                                                    </button>
                                                    <button
                                                        onClick={() => setShowColorPicker(showColorPicker === notebook._id ? null : notebook._id)}
                                                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-muted hover:bg-surface-hover hover:text-foreground transition-colors"
                                                    >
                                                        <div
                                                            className="w-3.5 h-3.5 rounded-full border border-border"
                                                            style={{ backgroundColor: notebook.color || '#6b7280' }}
                                                        />
                                                        Change Color
                                                    </button>
                                                    <div className="border-t border-border my-1" />
                                                    <button
                                                        onClick={() => handleDeleteNotebook(notebook._id)}
                                                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-500 hover:bg-red-500/10 transition-colors"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                        Delete
                                                    </button>
                                                </div>
                                            )}

                                            {/* Color Picker */}
                                            {showColorPicker === notebook._id && (
                                                <div className="absolute right-0 top-full mt-1 w-40 bg-surface border border-border rounded-lg shadow-lg z-50 p-2">
                                                    <div className="grid grid-cols-4 gap-1">
                                                        {NOTEBOOK_COLORS.map((color) => (
                                                            <button
                                                                key={color}
                                                                onClick={() => handleColorChange(notebook._id, color)}
                                                                className="w-8 h-8 rounded-lg transition-transform hover:scale-110"
                                                                style={{ backgroundColor: color }}
                                                            />
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Tags Section */}
                        {allTags && allTags.length > 0 && (
                            <div className="px-4 pb-2">
                                <button
                                    onClick={() => setShowTagsSection(!showTagsSection)}
                                    className="flex items-center justify-between w-full mb-2"
                                >
                                    <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">Tags</span>
                                    {showTagsSection ? (
                                        <ChevronDown className="w-3.5 h-3.5 text-muted" />
                                    ) : (
                                        <ChevronRight className="w-3.5 h-3.5 text-muted" />
                                    )}
                                </button>

                                {showTagsSection && (
                                    <div className="flex flex-wrap gap-1.5">
                                        {allTags.map((tag: string) => (
                                            <button
                                                key={tag}
                                        onClick={() => {
                                            onTagSelect(currentTag === tag ? undefined : tag);
                                            onNotebookSelect(undefined);
                                        }}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs transition-all duration-200 ${currentTag === tag && !showExplorer
                                                ? 'bg-purple-500/20 text-purple-600 border border-purple-500/30'
                                                : 'bg-surface hover:bg-surface-hover text-muted hover:text-foreground border border-border'
                                            }`}
                                            >
                                                <Tag className="w-3 h-3" />
                                                {tag}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Notes List */}
                        <div className="flex-1 overflow-y-auto px-4 py-2 custom-scrollbar">
                            {!filteredNotes || filteredNotes.length === 0 ? (
                                <div className="flex flex-col items-center justify-center mt-10 text-center">
                                    <div className="w-12 h-12 bg-surface/50 rounded-2xl flex items-center justify-center mb-3 border border-border">
                                        <FileText className="w-5 h-5 text-muted/50" />
                                    </div>
                                    <p className="text-sm text-muted/50">
                                        {searchQuery || currentNotebookId || currentTag
                                            ? 'No notes match your filters'
                                            : 'No notes yet'}
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {groupOrder.map((group) => {
                                        const groupNotes = groupedNotes?.[group];
                                        if (!groupNotes || groupNotes.length === 0) return null;

                                        return (
                                            <div key={group}>
                                                <h3 className="text-[11px] font-semibold text-muted uppercase tracking-wider px-2 mb-2 opacity-70">
                                                    {group}
                                                </h3>
                                                <div className="space-y-1">
                                                    {groupNotes.map((note: typeof groupNotes[0]) => (
                                                        <div
                                                            key={note._id}
                                                            className={`group relative flex flex-col gap-1 px-3 py-2.5 rounded-lg cursor-pointer transition-all duration-200 ${currentNoteId === note._id
                                                                    ? 'bg-blue-500/10 text-blue-600'
                                                                    : 'text-muted hover:bg-surface hover:text-foreground'
                                                                }`}
                                                            onClick={() => onNoteSelect(note._id)}
                                                        >
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-sm font-medium truncate flex-1">
                                                                    {note.title || 'Untitled'}
                                                                </span>
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        onDeleteNote(note._id);
                                                                    }}
                                                                    className="opacity-0 group-hover:opacity-100 p-1 hover:text-red-400 hover:bg-red-400/10 rounded-md transition-all"
                                                                >
                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                </button>
                                                            </div>

                                                            {/* Note Preview */}
                                                            <p className="text-xs text-muted/70 line-clamp-2">
                                                                {note.content?.replace(/<[^>]*>/g, '').substring(0, 100) || 'No content'}
                                                            </p>

                                                            {/* Tags */}
                                                            {note.tags && note.tags.length > 0 && (
                                                                <div className="flex items-center gap-1 flex-wrap mt-1">
                                                                    {note.tags.slice(0, 3).map((tag: string) => (
                                                                        <span
                                                                            key={tag}
                                                                            className="text-[10px] px-1.5 py-0.5 bg-surface rounded-md text-muted"
                                                                        >
                                                                            {tag}
                                                                        </span>
                                                                    ))}
                                                                    {note.tags.length > 3 && (
                                                                        <span className="text-[10px] text-muted">+{note.tags.length - 3}</span>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Bottom Section */}
                        <div className="p-3 mt-auto border-t border-border bg-background/30">
                            <div className="flex items-center justify-between gap-2 mb-2">
                                <button
                                    onClick={() => setShowArchived(!showArchived)}
                                    className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all ${showArchived ? 'bg-surface text-foreground' : 'text-muted hover:bg-surface'
                                        }`}
                                >
                                    <Archive className="w-4 h-4" />
                                    <span>Archived</span>
                                </button>
                            </div>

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
            )}
        </>
    );
}
