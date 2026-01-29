'use client';

import { Editor } from '@tiptap/react';
import { useState, useEffect, useRef } from 'react';
import {
    Heading1,
    Heading2,
    Heading3,
    List,
    ListOrdered,
    Quote,
    Code,
    Text,
    CheckSquare,
    Table,
    Trash2,
    Plus,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    ArrowDown,
} from 'lucide-react';

interface BlockMenuProps {
    editor: Editor;
    position: { top: number; left: number };
    onClose: () => void;
}

interface CommandItem {
    title: string;
    description: string;
    icon: React.ElementType;
    command: () => void;
    keywords: string[];
}

export function BlockMenu({ editor, position, onClose }: BlockMenuProps) {
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [filter, setFilter] = useState('');
    const menuRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const allCommands: CommandItem[] = [
        {
            title: 'Text',
            description: 'Just start writing with plain text',
            icon: Text,
            command: () => {
                editor.chain().focus().setParagraph().run();
                onClose();
            },
            keywords: ['text', 'paragraph', 'p'],
        },
        {
            title: 'Heading 1',
            description: 'Big section heading',
            icon: Heading1,
            command: () => {
                editor.chain().focus().setHeading({ level: 1 }).run();
                onClose();
            },
            keywords: ['heading', 'h1', 'title', 'header'],
        },
        {
            title: 'Heading 2',
            description: 'Medium section heading',
            icon: Heading2,
            command: () => {
                editor.chain().focus().setHeading({ level: 2 }).run();
                onClose();
            },
            keywords: ['heading', 'h2', 'subtitle'],
        },
        {
            title: 'Heading 3',
            description: 'Small section heading',
            icon: Heading3,
            command: () => {
                editor.chain().focus().setHeading({ level: 3 }).run();
                onClose();
            },
            keywords: ['heading', 'h3'],
        },
        {
            title: 'Bullet List',
            description: 'Create a simple bullet list',
            icon: List,
            command: () => {
                editor.chain().focus().toggleBulletList().run();
                onClose();
            },
            keywords: ['list', 'bullet', 'unordered', 'ul'],
        },
        {
            title: 'Numbered List',
            description: 'Create a numbered list',
            icon: ListOrdered,
            command: () => {
                editor.chain().focus().toggleOrderedList().run();
                onClose();
            },
            keywords: ['list', 'numbered', 'ordered', 'ol'],
        },
        {
            title: 'Task List',
            description: 'Create a list with checkboxes',
            icon: CheckSquare,
            command: () => {
                editor.chain().focus().toggleTaskList().run();
                onClose();
            },
            keywords: ['task', 'checkbox', 'todo', 'check'],
        },
        {
            title: 'Quote',
            description: 'Capture a quote',
            icon: Quote,
            command: () => {
                editor.chain().focus().toggleBlockquote().run();
                onClose();
            },
            keywords: ['quote', 'blockquote'],
        },
        {
            title: 'Code Block',
            description: 'Capture a code snippet',
            icon: Code,
            command: () => {
                editor.chain().focus().toggleCodeBlock().run();
                onClose();
            },
            keywords: ['code', 'snippet', 'pre'],
        },
        {
            title: 'Table',
            description: 'Insert a simple table',
            icon: Table,
            command: () => {
                editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
                onClose();
            },
            keywords: ['table', 'grid', 'spreadsheet'],
        },
    ];

    // Filter commands based on input
    const commands = filter
        ? allCommands.filter(
              (cmd) =>
                  cmd.title.toLowerCase().includes(filter.toLowerCase()) ||
                  cmd.keywords.some((kw) => kw.toLowerCase().includes(filter.toLowerCase()))
          )
        : allCommands;

    // Handle keyboard navigation
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) => (prev + 1) % commands.length);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) => (prev - 1 + commands.length) % commands.length);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (commands[selectedIndex]) {
                    commands[selectedIndex].command();
                }
            } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
            } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
                // Append to filter
                setFilter((prev) => prev + e.key);
                setSelectedIndex(0);
            } else if (e.key === 'Backspace') {
                e.preventDefault();
                setFilter((prev) => prev.slice(0, -1));
                setSelectedIndex(0);
            }
        };

        // Small delay to ensure the menu is mounted
        const timeoutId = setTimeout(() => {
            window.addEventListener('keydown', handleKeyDown);
            inputRef.current?.focus();
        }, 0);

        return () => {
            clearTimeout(timeoutId);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [commands, selectedIndex, onClose]);

    // Scroll selected item into view
    useEffect(() => {
        if (menuRef.current) {
            const selectedItem = menuRef.current.children[selectedIndex] as HTMLElement;
            if (selectedItem) {
                selectedItem.scrollIntoView({ block: 'nearest' });
            }
        }
    }, [selectedIndex]);

    return (
        <div
            className="fixed z-50 glass-panel rounded-lg shadow-xl overflow-hidden min-w-[280px] max-h-[360px] overflow-y-auto custom-scrollbar"
            style={{ top: position.top, left: position.left }}
        >
            {/* Filter input */}
            {filter && (
                <div className="px-3 py-2 border-b border-border/50">
                    <div className="flex items-center gap-2 text-sm text-muted">
                        <span className="text-blue-400">/{filter}</span>
                        <span className="text-xs">({commands.length} results)</span>
                    </div>
                </div>
            )}

            <div className="p-2" ref={menuRef}>
                <p className="text-[10px] font-semibold text-muted uppercase tracking-wider px-2 py-1.5">
                    Basic Blocks
                </p>
                {commands.map((command, index) => {
                    const Icon = command.icon;
                    const isSelected = index === selectedIndex;

                    return (
                        <button
                            key={command.title}
                            onClick={() => command.command()}
                            onMouseEnter={() => setSelectedIndex(index)}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-all duration-200 ${
                                isSelected
                                    ? 'bg-blue-500/10 text-foreground'
                                    : 'text-muted hover:bg-surface-hover hover:text-foreground'
                            }`}
                        >
                            <div
                                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                                    isSelected ? 'bg-blue-500/20' : 'bg-surface'
                                }`}
                            >
                                <Icon className="w-4 h-4" />
                            </div>
                            <div className="flex-1">
                                <p className="text-sm font-medium">{command.title}</p>
                                <p className="text-xs text-muted">{command.description}</p>
                            </div>
                        </button>
                    );
                })}

                {commands.length === 0 && (
                    <div className="px-3 py-4 text-center text-muted text-sm">
                        No commands found for "{filter}"
                    </div>
                )}
            </div>
        </div>
    );
}
