'use client';

import { Editor } from '@tiptap/react';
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
    Undo,
    Redo,
} from 'lucide-react';

interface EditorToolbarProps {
    editor: Editor;
}

export function EditorToolbar({ editor }: EditorToolbarProps) {
    if (!editor) {
        return null;
    }

    const toolbarButtons = [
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
        { type: 'divider' as const },
        {
            icon: Heading1,
            action: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
            isActive: editor.isActive('heading', { level: 1 }),
            title: 'Heading 1',
        },
        {
            icon: Heading2,
            action: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
            isActive: editor.isActive('heading', { level: 2 }),
            title: 'Heading 2',
        },
        {
            icon: Heading3,
            action: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
            isActive: editor.isActive('heading', { level: 3 }),
            title: 'Heading 3',
        },
        { type: 'divider' as const },
        {
            icon: List,
            action: () => editor.chain().focus().toggleBulletList().run(),
            isActive: editor.isActive('bulletList'),
            title: 'Bullet List',
        },
        {
            icon: ListOrdered,
            action: () => editor.chain().focus().toggleOrderedList().run(),
            isActive: editor.isActive('orderedList'),
            title: 'Numbered List',
        },
        {
            icon: Quote,
            action: () => editor.chain().focus().toggleBlockquote().run(),
            isActive: editor.isActive('blockquote'),
            title: 'Quote',
        },
        {
            icon: Code,
            action: () => editor.chain().focus().toggleCodeBlock().run(),
            isActive: editor.isActive('codeBlock'),
            title: 'Code Block',
        },
        {
            icon: CheckSquare,
            action: () => editor.chain().focus().toggleTaskList().run(),
            isActive: editor.isActive('taskList'),
            title: 'Task List',
        },
        {
            icon: Table,
            action: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
            isActive: editor.isActive('table'),
            title: 'Table',
        },
        { type: 'divider' as const },
        {
            icon: Undo,
            action: () => editor.chain().focus().undo().run(),
            isActive: false,
            title: 'Undo',
        },
        {
            icon: Redo,
            action: () => editor.chain().focus().redo().run(),
            isActive: false,
            title: 'Redo',
        },
    ];

    return (
        <div className="flex items-center gap-0.5 p-1.5">
            {toolbarButtons.map((button, index) => {
                if (button.type === 'divider') {
                    return (
                        <div
                            key={`divider-${index}`}
                            className="w-px h-5 bg-border mx-1"
                        />
                    );
                }

                const Icon = button.icon;
                return (
                    <button
                        key={button.title}
                        onClick={button.action}
                        className={`p-1.5 rounded-md transition-all duration-200 ${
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
        </div>
    );
}
