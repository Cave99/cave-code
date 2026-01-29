'use client';

import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table';
import { TableCell } from '@tiptap/extension-table';
import { TableHeader } from '@tiptap/extension-table';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { createLowlight, all } from 'lowlight';
import { useCallback, useEffect, useState, useRef } from 'react';
import { useNote } from '@/features/notes/hooks';
import { Id } from '@/convex/_generated/dataModel';
import { SaveStatus } from './SaveStatus';
import { NoteTitle } from './NoteTitle';
import { EditorToolbar } from './EditorToolbar';
import { BlockMenu } from './BlockMenu';
import { FloatingToolbar } from './FloatingToolbar';
import { TableToolbar } from './TableToolbar';
import { InlineAIAssistant } from './InlineAIAssistant';
import { DocumentAIAssistant } from './DocumentAIAssistant';
import { Tag, X, Plus } from 'lucide-react';

interface NoteEditorProps {
    noteId: Id<'notes'>;
}

const lowlight = createLowlight(all);

export function NoteEditor({ noteId }: NoteEditorProps) {
    const { note, saveNote, isSaving } = useNote(noteId);
    const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
    const [showBlockMenu, setShowBlockMenu] = useState(false);
    const [blockMenuPosition, setBlockMenuPosition] = useState({ top: 0, left: 0 });
    const [tags, setTags] = useState<string[]>([]);
    const [newTag, setNewTag] = useState('');
    const [isAddingTag, setIsAddingTag] = useState(false);
    const [showInlineAI, setShowInlineAI] = useState(false);
    const [showDocumentAI, setShowDocumentAI] = useState(false);
    const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const lastSavedContentRef = useRef<string>('');
    const editorRef = useRef<HTMLDivElement>(null);
    const hasInitializedRef = useRef<boolean>(false);
    const tagInputRef = useRef<HTMLInputElement>(null);

    const editor = useEditor({
        immediatelyRender: false,
        extensions: [
            StarterKit.configure({
                heading: {
                    levels: [1, 2, 3],
                },
                bulletList: {
                    keepMarks: true,
                    keepAttributes: false,
                },
                orderedList: {
                    keepMarks: true,
                    keepAttributes: false,
                },
                codeBlock: false, // Disable default code block, use CodeBlockLowlight instead
            }),
            Placeholder.configure({
                placeholder: ({ node }) => {
                    if (node.type.name === 'heading') {
                        return 'Heading';
                    }
                    return "Type '/' for commands or start writing...";
                },
            }),
            TaskList,
            TaskItem.configure({
                nested: true,
            }),
            Table.configure({
                resizable: true,
            }),
            TableRow,
            TableCell,
            TableHeader,
            CodeBlockLowlight.configure({
                lowlight,
            }),
        ],
        content: note?.content || '',
        editorProps: {
            attributes: {
                class: 'prose prose-invert prose-sm max-w-none focus:outline-none min-h-[300px]',
            },
            handleKeyDown: (view, event) => {
                // Handle slash command for block menu
                if (event.key === '/') {
                    const { from } = view.state.selection;
                    const pos = view.coordsAtPos(from);
                    setBlockMenuPosition({ top: pos.bottom, left: pos.left });
                    setShowBlockMenu(true);
                } else if (event.key === 'Escape' && showBlockMenu) {
                    setShowBlockMenu(false);
                } else if (showBlockMenu && (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter')) {
                    // Let the block menu handle these keys
                    return false;
                } else if (showBlockMenu && event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') {
                    // Hide block menu on any other key
                    setShowBlockMenu(false);
                }
                return false;
            },
        },
        onUpdate: ({ editor }) => {
            const content = editor.getHTML();
            if (content !== lastSavedContentRef.current) {
                setSaveStatus('unsaved');
                debouncedSave(content);
            }
        },
    });

    // Initialize editor content and tags only once when note first loads
    useEffect(() => {
        if (editor && note && !hasInitializedRef.current) {
            editor.commands.setContent(note.content || '');
            lastSavedContentRef.current = note.content || '';
            setTags(note.tags || []);
            setSaveStatus('saved');
            hasInitializedRef.current = true;
        }
    }, [editor, note]);

    // Reset initialization when noteId changes
    useEffect(() => {
        hasInitializedRef.current = false;
    }, [noteId]);

    // Debounced save function (500ms)
    const debouncedSave = useCallback((content: string, noteTags?: string[]) => {
        if (saveTimeoutRef.current) {
            clearTimeout(saveTimeoutRef.current);
        }

        setSaveStatus('saving');
        
        saveTimeoutRef.current = setTimeout(async () => {
            try {
                await saveNote({ content, tags: noteTags ?? tags });
                lastSavedContentRef.current = content;
                setSaveStatus('saved');
            } catch (error) {
                console.error('Failed to save note:', error);
                setSaveStatus('unsaved');
            }
        }, 500);
    }, [saveNote, tags]);

    // Cleanup timeout on unmount
    useEffect(() => {
        return () => {
            if (saveTimeoutRef.current) {
                clearTimeout(saveTimeoutRef.current);
            }
        };
    }, []);

    // Manual save on Cmd+S and AI assistant on Cmd+I
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 's') {
                e.preventDefault();
                if (editor && saveStatus === 'unsaved') {
                    const content = editor.getHTML();
                    if (saveTimeoutRef.current) {
                        clearTimeout(saveTimeoutRef.current);
                    }
                    setSaveStatus('saving');
                    saveNote({ content, tags }).then(() => {
                        lastSavedContentRef.current = content;
                        setSaveStatus('saved');
                    });
                }
            }

            // Cmd+I to open Document AI assistant
            if ((e.metaKey || e.ctrlKey) && e.key === 'i') {
                e.preventDefault();
                if (editor) {
                    setShowDocumentAI(true);
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [editor, saveNote, saveStatus, tags]);

    // Focus tag input when adding tag
    useEffect(() => {
        if (isAddingTag && tagInputRef.current) {
            tagInputRef.current.focus();
        }
    }, [isAddingTag]);

    const handleAddTag = () => {
        if (newTag.trim() && !tags.includes(newTag.trim())) {
            const updatedTags = [...tags, newTag.trim()];
            setTags(updatedTags);
            setNewTag('');
            setIsAddingTag(false);
            
            // Save tags immediately
            if (editor) {
                const content = editor.getHTML();
                debouncedSave(content, updatedTags);
            }
        }
    };

    const handleRemoveTag = (tagToRemove: string) => {
        const updatedTags = tags.filter(tag => tag !== tagToRemove);
        setTags(updatedTags);
        
        // Save tags immediately
        if (editor) {
            const content = editor.getHTML();
            debouncedSave(content, updatedTags);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleAddTag();
        } else if (e.key === 'Escape') {
            setIsAddingTag(false);
            setNewTag('');
        }
    };

    if (!editor) {
        return null;
    }

    return (
        <div className="flex flex-col h-full">
            {/* Header with title and save status */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-border/50">
                <NoteTitle noteId={noteId} />
                <SaveStatus status={saveStatus} />
            </div>

            {/* Tags Section - Between title and toolbar */}
            <div className="px-6 py-2 border-b border-border/30 bg-surface/10">
                <div className="flex flex-wrap items-center gap-2">
                    {tags.map((tag) => (
                        <span
                            key={tag}
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-500/10 text-purple-600 text-xs rounded-md border border-purple-500/20"
                        >
                            {tag}
                            <button
                                onClick={() => handleRemoveTag(tag)}
                                className="p-0.5 hover:bg-purple-500/20 rounded transition-colors"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    ))}
                    
                    {isAddingTag ? (
                        <input
                            ref={tagInputRef}
                            type="text"
                            value={newTag}
                            onChange={(e) => setNewTag(e.target.value)}
                            onKeyDown={handleKeyDown}
                            onBlur={() => {
                                if (newTag.trim()) {
                                    handleAddTag();
                                } else {
                                    setIsAddingTag(false);
                                }
                            }}
                            placeholder="Add tag..."
                            className="px-2 py-0.5 bg-background border border-border rounded-md text-xs text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500/50 w-24"
                        />
                    ) : (
                        <button
                            onClick={() => setIsAddingTag(true)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-xs text-muted hover:text-foreground hover:bg-surface rounded-md border border-dashed border-border hover:border-muted transition-all"
                        >
                            <Plus className="w-3 h-3" />
                            Add tag
                        </button>
                    )}
                </div>
            </div>

            {/* Document AI Assistant - appears between tags and toolbar */}
            {showDocumentAI && (
                <div className="px-6 py-3 border-b border-border/30 bg-surface/5">
                    <DocumentAIAssistant
                        editor={editor}
                        isOpen={showDocumentAI}
                        onClose={() => setShowDocumentAI(false)}
                        existingTags={tags}
                        onApplyTags={(newTags) => {
                            const updatedTags = Array.from(new Set([...tags, ...newTags]));
                            setTags(updatedTags);
                            if (editor) {
                                const content = editor.getHTML();
                                debouncedSave(content, updatedTags);
                            }
                        }}
                    />
                </div>
            )}

            {/* Fixed Toolbar */}
            <div className="px-6 py-2 border-b border-border/30 bg-surface/20">
                <EditorToolbar editor={editor} />
            </div>

            {/* Editor content */}
            <div className="flex-1 overflow-y-auto custom-scrollbar relative" ref={editorRef}>
                <div className="max-w-4xl mx-auto px-6 py-8">
                    {/* Block Menu */}
                    {showBlockMenu && editor && (
                        <BlockMenu
                            editor={editor}
                            position={blockMenuPosition}
                            onClose={() => setShowBlockMenu(false)}
                        />
                    )}

                    {/* Floating Toolbar - appears on text selection */}
                    <FloatingToolbar 
                        editor={editor} 
                        onOpenAIAssistant={() => setShowInlineAI(true)}
                    />

                    {/* Inline AI Assistant */}
                    <InlineAIAssistant
                        editor={editor}
                        isOpen={showInlineAI}
                        onClose={() => setShowInlineAI(false)}
                    />

                    {/* Table Toolbar - appears when in table */}
                    <TableToolbar editor={editor} />

                    {/* Editor */}
                    <EditorContent editor={editor} />
                </div>
            </div>
        </div>
    );
}
