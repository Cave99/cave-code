'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { useNote } from '@/features/notes/hooks';
import { Id } from '@/convex/_generated/dataModel';

interface NoteTitleProps {
    noteId: Id<'notes'>;
}

export function NoteTitle({ noteId }: NoteTitleProps) {
    const { note, saveNote } = useNote(noteId);
    const [title, setTitle] = useState(note?.title || '');
    const [isEditing, setIsEditing] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    // Update title when note changes
    useEffect(() => {
        if (note && !isEditing) {
            setTitle(note.title);
        }
    }, [note, isEditing]);

    // Focus input when editing starts
    useEffect(() => {
        if (isEditing && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [isEditing]);

    const handleSave = useCallback(async () => {
        if (title.trim() !== note?.title) {
            await saveNote({ title: title.trim() || 'Untitled Note' });
        }
        setIsEditing(false);
    }, [title, note?.title, saveNote]);

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            handleSave();
        } else if (e.key === 'Escape') {
            setTitle(note?.title || '');
            setIsEditing(false);
        }
    };

    if (isEditing) {
        return (
            <input
                ref={inputRef}
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={handleSave}
                onKeyDown={handleKeyDown}
                className="text-xl font-semibold bg-transparent border-b-2 border-blue-500 focus:outline-none text-foreground w-full max-w-md"
                placeholder="Note title"
            />
        );
    }

    return (
        <h1
            onClick={() => setIsEditing(true)}
            className="text-xl font-semibold text-foreground cursor-pointer hover:text-blue-400 transition-colors w-full max-w-md truncate"
            title="Click to edit title"
        >
            {note?.title || 'Untitled Note'}
        </h1>
    );
}
