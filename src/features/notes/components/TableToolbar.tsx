'use client';

import { Editor } from '@tiptap/react';
import { useState, useEffect, useRef } from 'react';
import {
    Trash2,
    Plus,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    ArrowDown,
} from 'lucide-react';
import { createPortal } from 'react-dom';

interface TableToolbarProps {
    editor: Editor;
}

export function TableToolbar({ editor }: TableToolbarProps) {
    const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
    const [isVisible, setIsVisible] = useState(false);
    const toolbarRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const updatePosition = () => {
            if (!editor) {
                setIsVisible(false);
                return;
            }

            // Only show toolbar when inside a table
            if (!editor.isActive('table')) {
                setIsVisible(false);
                return;
            }

            const { from } = editor.state.selection;
            const view = editor.view;
            const coords = view.coordsAtPos(from);
            
            // Position toolbar above the table cell
            const toolbarHeight = 40;
            const offset = 8;
            
            setPosition({
                top: coords.top - toolbarHeight - offset,
                left: coords.left,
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

    if (!isVisible || !position) {
        return null;
    }

    const toolbar = (
        <div
            ref={toolbarRef}
            className="fixed z-50 glass-panel rounded-lg shadow-xl px-2 py-1.5 flex items-center gap-0.5 animate-scale-in"
            style={{
                top: position.top,
                left: position.left,
            }}
        >
            <button
                onClick={(e) => {
                    e.preventDefault();
                    editor.chain().focus().addColumnBefore().run();
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="p-2 rounded-md transition-all duration-200 text-muted hover:text-foreground hover:bg-surface-hover"
                title="Add column before"
            >
                <ArrowLeft className="w-4 h-4" />
            </button>
            <button
                onClick={(e) => {
                    e.preventDefault();
                    editor.chain().focus().addColumnAfter().run();
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="p-2 rounded-md transition-all duration-200 text-muted hover:text-foreground hover:bg-surface-hover"
                title="Add column after"
            >
                <ArrowRight className="w-4 h-4" />
            </button>
            <button
                onClick={(e) => {
                    e.preventDefault();
                    editor.chain().focus().addRowBefore().run();
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="p-2 rounded-md transition-all duration-200 text-muted hover:text-foreground hover:bg-surface-hover"
                title="Add row before"
            >
                <ArrowUp className="w-4 h-4" />
            </button>
            <button
                onClick={(e) => {
                    e.preventDefault();
                    editor.chain().focus().addRowAfter().run();
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="p-2 rounded-md transition-all duration-200 text-muted hover:text-foreground hover:bg-surface-hover"
                title="Add row after"
            >
                <ArrowDown className="w-4 h-4" />
            </button>
            
            <div className="w-px h-5 bg-border mx-1" />
            
            <button
                onClick={(e) => {
                    e.preventDefault();
                    editor.chain().focus().deleteColumn().run();
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="p-2 rounded-md transition-all duration-200 text-muted hover:text-red-400 hover:bg-red-500/10"
                title="Delete column"
            >
                <Trash2 className="w-4 h-4" />
            </button>
            <button
                onClick={(e) => {
                    e.preventDefault();
                    editor.chain().focus().deleteRow().run();
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="p-2 rounded-md transition-all duration-200 text-muted hover:text-red-400 hover:bg-red-500/10"
                title="Delete row"
            >
                <Trash2 className="w-4 h-4" />
            </button>
            <button
                onClick={(e) => {
                    e.preventDefault();
                    editor.chain().focus().deleteTable().run();
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="p-2 rounded-md transition-all duration-200 text-muted hover:text-red-400 hover:bg-red-500/10"
                title="Delete table"
            >
                <Trash2 className="w-4 h-4" />
            </button>
        </div>
    );

    return createPortal(toolbar, document.body);
}
