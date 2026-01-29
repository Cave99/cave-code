'use client';

import { Editor } from '@tiptap/react';
import { useState, useEffect, useRef } from 'react';
import {
    Bold,
    Italic,
    Strikethrough,
    Heading1,
    Heading2,
    Heading3,
    List,
    ListOrdered,
    Quote,
    Code,
    CheckSquare,
    Table,
    Trash2,
    Plus,
    Sparkles,
} from 'lucide-react';
import { createPortal } from 'react-dom';

interface FloatingToolbarProps {
    editor: Editor;
    onOpenAIAssistant?: () => void;
}

interface ToolbarButton {
    icon: React.ElementType;
    action: () => void;
    isActive: boolean;
    title: string;
}

export function FloatingToolbar({ editor, onOpenAIAssistant }: FloatingToolbarProps) {
    const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
    const [isVisible, setIsVisible] = useState(false);
    const toolbarRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const updatePosition = () => {
            if (!editor) {
                setIsVisible(false);
                return;
            }

            const { from, to, empty } = editor.state.selection;
            
            // Only show toolbar when text is selected (not empty selection)
            if (empty || from === to) {
                setIsVisible(false);
                return;
            }

            // Get coordinates of the selection
            const view = editor.view;
            const start = view.coordsAtPos(from);
            const end = view.coordsAtPos(to);
            
            // Calculate center position above the selection
            const selectionCenterX = (start.left + end.left) / 2;
            const selectionTop = Math.min(start.top, end.top);
            
            // Position toolbar above the selection
            const toolbarHeight = 48;
            const offset = 12;
            
            setPosition({
                top: selectionTop - toolbarHeight - offset,
                left: selectionCenterX,
            });
            setIsVisible(true);
        };

        // Update position on selection change
        editor.on('selectionUpdate', updatePosition);
        editor.on('update', updatePosition);
        
        // Also update on scroll
        const handleScroll = () => {
            if (isVisible) {
                updatePosition();
            }
        };
        
        window.addEventListener('scroll', handleScroll, true);
        
        return () => {
            editor.off('selectionUpdate', updatePosition);
            editor.off('update', updatePosition);
            window.removeEventListener('scroll', handleScroll, true);
        };
    }, [editor, isVisible]);

    // Hide toolbar when clicking outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
                // Don't hide if clicking inside the editor
                const editorElement = editor?.view?.dom;
                if (editorElement && !editorElement.contains(e.target as Node)) {
                    setIsVisible(false);
                }
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [editor]);

    if (!isVisible || !position) {
        return null;
    }

    const buttons: ToolbarButton[] = [
        {
            icon: Bold,
            action: () => editor.chain().focus().toggleBold().run(),
            isActive: editor.isActive('bold'),
            title: 'Bold',
        },
        {
            icon: Italic,
            action: () => editor.chain().focus().toggleItalic().run(),
            isActive: editor.isActive('italic'),
            title: 'Italic',
        },
        {
            icon: Strikethrough,
            action: () => editor.chain().focus().toggleStrike().run(),
            isActive: editor.isActive('strike'),
            title: 'Strikethrough',
        },
        {
            icon: Code,
            action: () => editor.chain().focus().toggleCode().run(),
            isActive: editor.isActive('code'),
            title: 'Inline Code',
        },
    ];

    const handleAIButtonClick = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        onOpenAIAssistant?.();
    };

    const toolbar = (
        <div
            ref={toolbarRef}
            className="fixed z-50 glass-panel rounded-lg shadow-xl px-2 py-1.5 flex items-center gap-0.5 animate-scale-in"
            style={{
                top: position.top,
                left: position.left,
                transform: 'translateX(-50%)',
            }}
        >
            {buttons.map((button) => {
                const Icon = button.icon;
                return (
                    <button
                        key={button.title}
                        onClick={(e) => {
                            e.preventDefault();
                            button.action();
                        }}
                        onMouseDown={(e) => e.preventDefault()}
                        className={`p-2 rounded-md transition-all duration-200 ${
                            button.isActive
                                ? 'bg-blue-500/20 text-blue-400'
                                : 'text-muted hover:text-foreground hover:bg-surface-hover'
                        }`}
                        title={button.title}
                    >
                        <Icon className="w-4 h-4" />
                    </button>
                );
            })}

            {/* Divider */}
            <div className="w-px h-6 bg-border mx-1" />

            {/* AI Button */}
            {onOpenAIAssistant && (
                <button
                    onClick={handleAIButtonClick}
                    onMouseDown={(e) => e.preventDefault()}
                    className="p-2 rounded-md transition-all duration-200 text-purple-400 hover:text-purple-300 hover:bg-purple-500/10"
                    title="Ask AI (Cmd+I)"
                >
                    <Sparkles className="w-4 h-4" />
                </button>
            )}
        </div>
    );

    return createPortal(toolbar, document.body);
}
